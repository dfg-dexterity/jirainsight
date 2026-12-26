// ⏲ TRAVA DO TIQUE do agendador (R004, 2026-12-26): só UM `?cron=1` do api/teams.js roda por vez.
//
// Por quê: ranking, resumo IA, prioridades, relatório de sexta e bloqueios leem o cursor no começo do tique e o gravam depois do envio, sem
// condição. Dois agendadores (os `crons` da Vercel e o workflow do GitHub, que ficou de reserva) no mesmo minuto mandariam tudo em dobro. A trava
// vale para o tique inteiro: fase nova não precisa de proteção própria contra tique em dobro (lembrete por pessoa continua marcando ANTES do envio).
//
// FORMATO v1 — UMA linha `cron_tique` em jirainsight_config (nunca na cfg):
//   { v:1, dono:'<uuid>', origem:'vercel'|'github'|'externo'|…, noturno:bool, em:ISO, ate:ISO,
//     hist:[{ em, origem, noturno, ms, ok, fases:{ <nome da fase>: ms } }] }          hist = os últimos TIQUE_HIST_MAX tiques, o mais novo primeiro
//   · viva enquanto `ate` > agora; o tique que termina (bem ou mal) grava `ate` = agora. Função morta pela plataforma no meio não solta: a trava vence
//     sozinha em TIQUE_TTL_MS, que é maior que o maxDuration da função (300 s) e menor que o intervalo do agendador (30 min).
//   · `ate` ilegível ou bem mais longe que o TTL (linha mexida à mão) = vencida: a trava nunca prende para sempre.
//   · só nome de fase, origem e milissegundos — nenhum nome de pessoa, e-mail, accountId ou texto de erro.
//
// Quem perde a disputa NÃO espera: o tique inteiro é pulado e o próximo (30 min) segue. Banco fora = pulado também (sem a trava não dá para garantir
// envio único) — a mesma política do `teams_estado` ilegível.
import { randomUUID } from 'node:crypto';

export const TIQUE_DEPS = { fetch: (...a) => globalThis.fetch(...a), agora: () => Date.now() };
export const TIQUE_ID = 'cron_tique';
export const TIQUE_TTL_MS = 330_000;
export const TIQUE_HIST_MAX = 60;
const TIQUE_FOLGA_MS = 60_000;      // relógios de instâncias diferentes: a trava recém-criada por outra pode parecer um pouco mais longa que o TTL
const TIQUE_PRAZO_MS = 8000;        // por ida ao banco
const TABELA = 'jirainsight_config';

const objeto = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
const iso = (ms) => new Date(ms).toISOString();
const emMs = (s) => { const t = Date.parse(String(s || '')); return Number.isFinite(t) ? t : 0; };
const historico = (d) => (Array.isArray(d.hist) ? d.hist : []).slice(0, TIQUE_HIST_MAX);

/** A trava guardada em `data` ainda vale em `agora` (ms)? PURA. */
export function tiqueViva(data, agora) {
  const falta = emMs(objeto(data).ate) - agora;
  return falta > 0 && falta <= TIQUE_TTL_MS + TIQUE_FOLGA_MS;
}

async function pede(sb, caminho, onde, opts) {
  const o = opts || {};
  const r = await TIQUE_DEPS.fetch(`${sb.base}/rest/v1/${caminho}`, { ...o, headers: { 'Content-Type': 'application/json', ...sb.headers, ...(o.headers || {}) }, signal: AbortSignal.timeout(TIQUE_PRAZO_MS) });
  if (!r.ok) throw new Error(`Supabase ${r.status} (${onde})`);
  const rows = await r.json();
  if (!Array.isArray(rows)) throw new Error(`Supabase: resposta inesperada (${onde})`);
  return rows;
}
const le = async (sb) => (await pede(sb, `${TABELA}?id=eq.${TIQUE_ID}&select=id,data,updated_at`, 'ler a trava do tique'))[0] || null;
// Escrita condicional: INSERT que ignora duplicata, ou PATCH só se ninguém gravou desde a leitura. → true quando foi ESTE pedido que escreveu.
async function escreve(sb, atual, data, agora) {
  const updated_at = iso(Math.max(agora, emMs(atual && atual.updated_at) + 1));
  if (!atual) {
    return (await pede(sb, `${TABELA}?on_conflict=id`, 'criar a trava do tique', {
      method: 'POST', headers: { Prefer: 'return=representation,resolution=ignore-duplicates' }, body: JSON.stringify([{ id: TIQUE_ID, data, updated_at }]),
    })).length > 0;
  }
  const filtro = atual.updated_at ? `&updated_at=eq.${encodeURIComponent(atual.updated_at)}` : '&updated_at=is.null';
  return (await pede(sb, `${TABELA}?id=eq.${TIQUE_ID}${filtro}`, 'gravar a trava do tique', {
    method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ data, updated_at }),
  })).length > 0;
}

/**
 * Tenta pegar a trava. Nunca lança.
 * → { ok:true, dono } | { ok:false, ocupado:true, desde:ISO|'', origem } (outro tique em andamento) | { ok:false, erro } (banco fora)
 */
export async function tiquePega(sb, { origem = 'externo', noturno = false } = {}) {
  try {
    const atual = await le(sb);
    const agora = TIQUE_DEPS.agora();
    const d = objeto(atual && atual.data);
    if (tiqueViva(d, agora)) return { ok: false, ocupado: true, desde: String(d.em || ''), origem: String(d.origem || '') };
    const dono = randomUUID();
    const data = { v: 1, dono, origem, noturno: !!noturno, em: iso(agora), ate: iso(agora + TIQUE_TTL_MS), hist: historico(d) };
    if (await escreve(sb, atual, data, agora)) return { ok: true, dono };
    return { ok: false, ocupado: true, desde: iso(agora), origem: '' };   // outro pedido pegou entre a leitura e a escrita
  } catch (e) { return { ok: false, erro: String(e && e.message ? e.message : e).slice(0, 200) }; }
}

/** Solta a trava (só se ainda é deste `dono`) e põe o tique no histórico. Nunca lança; sem conseguir, ela vence sozinha. → true se soltou. */
export async function tiqueSolta(sb, dono, { ms = 0, ok = false, fases = {} } = {}) {
  for (let t = 0; t < 2; t += 1) {
    try {
      const atual = await le(sb);
      const d = objeto(atual && atual.data);
      if (!dono || d.dono !== dono) return false;
      const agora = TIQUE_DEPS.agora();
      const reg = { em: d.em, origem: d.origem, noturno: !!d.noturno, ms, ok: !!ok, fases };
      if (await escreve(sb, atual, { ...d, ate: iso(agora), hist: [reg, ...historico(d)].slice(0, TIQUE_HIST_MAX) }, agora)) return true;
    } catch (e) { /* segunda tentativa; depois disso, a trava vence sozinha */ }
  }
  return false;
}
