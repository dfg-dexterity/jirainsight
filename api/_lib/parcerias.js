// 🤝 Parceiros → Contrato → Projeto → Timesheet: o REALIZADO por dia, profissional e projeto do contrato (2026-11-29).
//
// FORMATO v1 (linha em `jirainsight_config`, NUNCA na `cfg` — o GET normal só devolve `default`):
//   id   = `pcr_<contratoId>_<AAAA-MM>`            uma linha por contrato e MÊS CIVIL do dia
//   data = { v:1, cid, ym, cel:{ "<frenteId>|<pid>|<AAAA-MM-DD>": { h, o, por, em, obs? } } }
//     pid = accountId do Jira da pessoa do time, ou `rc:<rec.id>` (recurso de nome livre — só gestor lança)
//     h   = horas (0 a 24, múltiplos de 0,25 — arredonda); h:null APAGA a célula
//     o   = origem: man (digitado) · lote · prev (copiado do previsto) · jira (trazido dos worklogs) · plan (planilha do parceiro)
//     por = accountId de quem gravou · em = ISO do servidor · obs = nota curta (≤ 200)
//   A linha nunca guarda R$, valor-hora, e-mail ou nome. Gravação = patch POR CÉLULA no servidor: lê a linha, aplica, grava
//   condicional ao `updated_at` lido (INSERT quando não existe), até 3 tentativas — duas pessoas lançando ao mesmo tempo
//   nunca viram conflito para o usuário.
//
// Regras de integridade (as mesmas mensagens servem à tela — `pcGradeValida`):
//   1 dia fora de [c.inicio, c.fim] (fim vazio = sem prazo) → recusa            5 dia futuro (hoje em America/Sao_Paulo) → recusa
//   2 projeto (frente) inexistente no contrato → recusa                         6 fim de semana/feriado: permitido, sem aviso
//   3 pessoa sem NENHUM trecho no projeto → recusa; dia fora dos trechos → ACEITA com aviso
//   4 0 ≤ h ≤ 24; Σ da pessoa no dia (todos os projetos do contrato: gravado + lote) > 24 → recusa, > 12 → aviso
//   7 ciclo de faturamento com ✔ apuração fechada (c.apur[ym][frente] existe e não é parcial) → só gestor/admin
//   Permissão: célula de `p === accountId` do chamador sempre; de outra pessoa ou `rc:*` → gestor/admin/negócio.
//
// 🧹 ÓRFÃOS (R299, 2026-12-06) — horas lançadas que a grade já não enxerga (projeto removido do contrato, recurso removido da equipe ou
// pessoa sem trecho no projeto). Quem pode (gestor/admin/negócio) as MOVE para outro projeto/pessoa alocados ou as APAGA:
//   • a célula movida mantém h, o e obs; ganha por/em de quem moveu e `de:"<fid>|<pid>"` (de onde veio). Mover NUNCA soma sobre um dia que o
//     destino já tem (essas ficam órfãs: ficam[].codigo = 'ocupado'); fora da vigência, Σ do dia > 24 e ciclo apurado (sem gestor/admin)
//     também ficam. Pré-apuração (`pre`) não fecha o ciclo (parcApurFechada).
//   • apagar guarda ANTES uma cópia na lixeira: linha `pcrx_<contratoId>` = { v:1, ops:[ { em, por, f, p, cel:{ "<f>|<p>|<dia>": célula } } ] }
//     — as últimas 30 operações e ~2000 células (uma operação sozinha pode passar disso, até 6000; acima o apagar é recusado).
//     Falhou a lixeira = nada é apagado (502). Sem tela de restaurar (R300).
//   • a apuração `c.apur` (na cfg) NÃO muda quando as horas mudam: o resultado diz `apurados` e a tela manda reapurar.
//   • `lancar`/parcValidaCels NÃO mudam: continuam recusando frente inexistente e pessoa sem trecho.
import { pcPeriodo, pcYmSoma } from './rentab.js';

export const PARC_DEPS = { fetch: (...a) => globalThis.fetch(...a) };
const TABELA = 'jirainsight_config';
export const PARC_MAX_CELS = 400;
export const PARC_MAX_DIAS = 124;
export const PARC_ORIGENS = ['man', 'lote', 'prev', 'jira', 'plan'];
const RE_DATA = /^\d{4}-\d{2}-\d{2}$/;
const RE_ID = /^[A-Za-z0-9_-]{1,80}$/;

export const parcRowId = (cid, ym) => `pcr_${cid}_${String(ym).slice(0, 7)}`;
export const parcChave = (f, p, d) => `${f}|${p}|${d}`;
const dataOk = (s) => RE_DATA.test(String(s || '')) && !Number.isNaN(Date.parse(`${s}T12:00:00Z`)) && new Date(`${s}T12:00:00Z`).toISOString().slice(0, 10) === s;
export const parcIdValido = (cid) => RE_ID.test(String(cid || ''));
export const parcDataValida = dataOk;
const addDias = (iso, n) => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
export const parcDiasEntre = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);
const arredonda = (h) => Math.round(h * 4) / 4;

/** Papel → o que a pessoa pode: `todos` (célula alheia, rc:*) = gestor/admin/negócio; `apurado` (ciclo fechado) = gestor/admin. */
export function parcPapel(papeis) {
  const ps = Array.isArray(papeis) ? papeis : [];
  return { todos: ps.some((p) => ['gestor', 'admin', 'negocio'].includes(p)), apurado: ps.some((p) => ['gestor', 'admin'].includes(p)) };
}

/** Meses civis AAAA-MM cobertos por [de, ate]. */
export function parcMeses(de, ate) {
  const out = []; let ym = de.slice(0, 7); let g = 0;
  while (ym <= ate.slice(0, 7) && g++ < 12) { out.push(ym); ym = pcYmSoma(ym, 1); }
  return out;
}
export const parcContratoDe = (cfg, cid) => (Array.isArray(cfg && cfg.parcerias) ? cfg.parcerias : []).find((c) => c && typeof c === 'object' && c.id === cid) || null;
const equipe = (c) => (Array.isArray(c && c.equipe) ? c.equipe : []).filter((r) => r && typeof r === 'object');
const regras = (r) => (Array.isArray(r && r.regras) ? r.regras : []).filter((x) => x && typeof x === 'object');
/** O recurso da equipe a que o pid se refere (accountId → rec.a; `rc:<id>` → rec.id). */
export function parcRecDoPid(c, pid) {
  if (String(pid).startsWith('rc:')) { const id = String(pid).slice(3); return equipe(c).find((r) => r.id === id) || null; }
  return equipe(c).find((r) => r.a && r.a === pid) || null;
}
/** Período de faturamento (AAAA-MM do FECHAMENTO) a que o dia pertence — porte do pcYmDaData do 16b. */
export function parcCicloDe(c, d) {
  let ym = d.slice(0, 7);
  const fecha = pcPeriodo(c, ym).fim;
  if (d > fecha) ym = pcYmSoma(ym, 1); else if (d < pcPeriodo(c, ym).ini) ym = pcYmSoma(ym, -1);
  return ym;
}
export function parcApurFechada(c, f, d) {
  const ap = c && c.apur && typeof c.apur === 'object' ? c.apur : null; if (!ap) return false;
  const m = ap[parcCicloDe(c, d)]; const x = m && m[f];
  return !!(x && typeof x === 'object' && Number.isFinite(Number(x.h)) && Number(x.h) >= 0 && !x.parcial && !x.pre);
}

const rec = (motivo, codigo, x) => ({ f: x.f, p: x.p, d: x.d, motivo, codigo });

/**
 * Valida o lote contra a cfg. quem = { accountId, todos, apurado }. `gravado` = mapa chave → {h} do que JÁ está nas linhas (para o Σ do dia).
 * Devolve { ok, cels (as aceitas, normalizadas), recusadas:[{f,p,d,motivo,codigo}], avisos:[{f,p,d,motivo}] }. Nunca lança.
 */
export function parcValidaCels(cfg, quem, cels, hoje, gravado) {
  const recusadas = []; const avisos = []; const aceitas = new Map();
  const c = quem && quem.contrato ? quem.contrato : null;
  const contrato = c || (quem && quem.cid ? parcContratoDe(cfg, quem.cid) : null);
  const q = quem || {};
  const lista = Array.isArray(cels) ? cels : [];
  const ultima = new Map();                                    // a última da mesma chave vale
  for (const x of lista) {
    const f = String((x && x.f) || ''); const p = String((x && x.p) || ''); const d = String((x && x.d) || '').slice(0, 10);
    ultima.set(parcChave(f, p, d), { ...(x || {}), f, p, d });
  }
  const frentes = new Set((Array.isArray(contrato && contrato.frentes) ? contrato.frentes : []).filter((f) => f && f.id).map((f) => f.id));
  for (const x of ultima.values()) {
    const { f, p, d } = x;
    if (!f || !p || !dataOk(d)) { recusadas.push(rec('Célula inválida (projeto, pessoa ou dia).', 'invalida', x)); continue; }
    if (!contrato) { recusadas.push(rec('Contrato não encontrado.', 'contrato', x)); continue; }
    if (p !== q.accountId && !q.todos) { recusadas.push(rec('Sem permissão: você só lança as suas próprias horas.', 'permissao', x)); continue; }
    if (!frentes.has(f)) { recusadas.push(rec('O projeto não existe neste contrato.', 'frente', x)); continue; }
    const apaga = x.h === null;
    const reco = parcRecDoPid(contrato, p);
    if (!apaga) {
      if (!reco) { recusadas.push(rec('Aloque a pessoa no projeto primeiro.', 'alocacao', x)); continue; }
      if (!regras(reco).some((r) => r.fr === f)) { recusadas.push(rec('Aloque a pessoa no projeto primeiro.', 'alocacao', x)); continue; }
    }
    if (!apaga) {
      if (dataOk(contrato.inicio) && d < contrato.inicio) { recusadas.push(rec('Fora da vigência do contrato.', 'vigencia', x)); continue; }
      if (dataOk(contrato.fim) && d > contrato.fim) { recusadas.push(rec('Fora da vigência do contrato.', 'vigencia', x)); continue; }
      if (dataOk(hoje) && d > hoje) { recusadas.push(rec('Realizado em dia futuro não pode ser lançado.', 'futuro', x)); continue; }
    }
    if (parcApurFechada(contrato, f, d) && !q.apurado) { recusadas.push(rec('O ciclo já foi apurado: só gestor ou admin altera o realizado dele.', 'apurado', x)); continue; }
    if (apaga) { aceitas.set(parcChave(f, p, d), { f, p, d, h: null, o: 'man' }); continue; }
    const hn = typeof x.h === 'number' ? x.h : (typeof x.h === 'string' && x.h.trim() !== '' ? Number(x.h.replace(',', '.')) : NaN);
    if (!Number.isFinite(hn) || hn < 0 || hn > 24) { recusadas.push(rec('Horas inválidas: use de 0 a 24.', 'horas', x)); continue; }
    const obs = String(x.obs == null ? '' : x.obs).trim().slice(0, 200);
    aceitas.set(parcChave(f, p, d), { f, p, d, h: arredonda(hn), o: PARC_ORIGENS.includes(x.o) ? x.o : 'man', ...(obs ? { obs } : {}) });
    if (reco && !regras(reco).some((r) => r.fr === f && dataOk(r.de) && dataOk(r.ate) && r.de <= d && d <= r.ate)) {
      avisos.push({ f, p, d, motivo: 'Fora do período alocado da pessoa neste projeto.' });
    }
  }
  // Σ do dia por pessoa (todos os projetos do contrato): o que já está gravado (menos as chaves deste lote) + o lote
  const porDia = new Map();
  const soma = (p, d, h) => { const k = `${p}|${d}`; porDia.set(k, (porDia.get(k) || 0) + h); };
  const mapaG = gravado && typeof gravado === 'object' ? gravado : {};
  for (const k of Object.keys(mapaG)) {
    if (aceitas.has(k) || ultima.has(k)) continue;
    const [, p, d] = k.split('|'); const h = Number(mapaG[k] && mapaG[k].h);
    if (p && d && Number.isFinite(h)) soma(p, d, h);
  }
  for (const x of aceitas.values()) if (x.h !== null) soma(x.p, x.d, x.h);
  for (const [k, v] of [...aceitas.entries()]) {
    if (v.h === null) continue;
    const tot = porDia.get(`${v.p}|${v.d}`) || 0;
    if (tot > 24) { aceitas.delete(k); recusadas.push(rec('A soma do dia desta pessoa passa de 24 h.', 'soma', v)); }
  }
  for (const v of aceitas.values()) {
    if (v.h === null) continue;
    const tot = porDia.get(`${v.p}|${v.d}`) || 0;
    if (tot > 12 && !avisos.some((a) => a.p === v.p && a.d === v.d && /12 h/.test(a.motivo))) avisos.push({ f: v.f, p: v.p, d: v.d, motivo: 'A soma do dia desta pessoa passa de 12 h — confira.' });
  }
  return { ok: recusadas.length === 0, cels: [...aceitas.values()], recusadas, avisos };
}

/**
 * Aplica células JÁ validadas a UMA linha (pura). Só entram as do mês da linha. Devolve { row, cel:{chave:valor|null}, mudou }.
 * `quem` = { accountId }. h:null apaga (cel[chave] = null).
 */
export function parcAplica(row, cels, quem, agora) {
  const base = row && typeof row === 'object' ? row : {};
  const cel = { ...((base.cel && typeof base.cel === 'object') ? base.cel : {}) };
  const saiu = {};
  const ym = base.ym;
  for (const x of Array.isArray(cels) ? cels : []) {
    if (!x || !x.f || !x.p || !dataOk(x.d)) continue;
    if (ym && x.d.slice(0, 7) !== ym) continue;
    const k = parcChave(x.f, x.p, x.d);
    if (x.h === null) { delete cel[k]; saiu[k] = null; continue; }
    const v = { h: arredonda(Number(x.h)), o: PARC_ORIGENS.includes(x.o) ? x.o : 'man', por: String((quem && quem.accountId) || ''), em: agora };
    if (x.obs) v.obs = String(x.obs).slice(0, 200);
    cel[k] = v; saiu[k] = v;
  }
  return { row: { v: 1, cid: base.cid, ym, cel }, cel: saiu, mudou: Object.keys(saiu).length > 0 };
}

// ------------------------------------------------------------------------------------------------ rede
async function sb(ctx, caminho, opts) {
  return PARC_DEPS.fetch(`${ctx.base}/rest/v1/${caminho}`, { ...(opts || {}), headers: { ...ctx.headers, ...((opts || {}).headers || {}) } });
}
async function lerLinha(ctx, id) {
  const r = await sb(ctx, `${TABELA}?id=eq.${encodeURIComponent(id)}&select=id,data,updated_at`);
  if (!r.ok) throw new Error(`Supabase ${r.status}`);
  const rows = await r.json();
  return (Array.isArray(rows) && rows[0]) || null;
}
const emMs = (s) => { const t = Date.parse(String(s || '')); return Number.isFinite(t) ? t : 0; };
const CONFLITO = Symbol('conflito');

async function escreveLinha(ctx, id, ym, cid, atual, cels, quem) {
  const ant = emMs(atual && atual.updated_at);
  const agora = new Date(Math.max(Date.now(), ant + 1)).toISOString();
  const r0 = (atual && atual.data && typeof atual.data === 'object') ? atual.data : { v: 1, cid, ym, cel: {} };
  const { row, cel, mudou } = parcAplica({ ...r0, cid, ym }, cels, quem, agora);
  if (!mudou) return { cel, updated_at: atual ? atual.updated_at : '' };
  if (atual) {
    const filtro = atual.updated_at ? `&updated_at=eq.${encodeURIComponent(atual.updated_at)}` : '&updated_at=is.null';
    const r = await sb(ctx, `${TABELA}?id=eq.${encodeURIComponent(id)}${filtro}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ data: row, updated_at: agora }) });
    if (!r.ok) throw new Error(`Supabase ${r.status}`);
    const rows = await r.json();
    if (!Array.isArray(rows) || !rows[0]) return CONFLITO;
  } else {
    const r = await sb(ctx, `${TABELA}?on_conflict=id`, { method: 'POST', headers: { Prefer: 'return=representation,resolution=ignore-duplicates' }, body: JSON.stringify([{ id, data: row, updated_at: agora }]) });
    if (!r.ok) throw new Error(`Supabase ${r.status}`);
    const rows = await r.json();
    if (!Array.isArray(rows) || !rows[0]) return CONFLITO;
  }
  return { cel, updated_at: agora };
}

/**
 * Lê → valida (com o Σ do dia do que já está gravado) → aplica → grava por linha (mês civil), até 3 tentativas.
 * quem = { accountId, todos, apurado }. Devolve { ok, cel, recusadas, avisos, rev } ou { ok:false, conflito:true } depois de 3 conflitos.
 * Lança só quando o Supabase falha (a rota responde 502).
 */
export async function parcGrava(ctx, cfg, cid, quem, cels, hoje) {
  const contrato = parcContratoDe(cfg, cid);
  if (!contrato) return { ok: false, naoAchou: true };
  const meses = [...new Set((Array.isArray(cels) ? cels : []).map((x) => String((x && x.d) || '').slice(0, 7)).filter((m) => /^\d{4}-\d{2}$/.test(m)))];
  for (let tent = 0; tent < 3; tent += 1) {
    const linhas = {};
    await Promise.all(meses.map(async (ym) => { linhas[ym] = await lerLinha(ctx, parcRowId(cid, ym)); }));
    const gravado = {};
    meses.forEach((ym) => { const cl = linhas[ym] && linhas[ym].data && linhas[ym].data.cel; if (cl && typeof cl === 'object') Object.assign(gravado, cl); });
    const v = parcValidaCels(cfg, { ...quem, cid, contrato }, cels, hoje, gravado);
    const porMes = {};
    v.cels.forEach((x) => { const ym = x.d.slice(0, 7); (porMes[ym] = porMes[ym] || []).push(x); });
    const cel = {}; const rev = {}; let conflito = false;
    for (const ym of Object.keys(porMes)) {
      const r = await escreveLinha(ctx, parcRowId(cid, ym), ym, cid, linhas[ym], porMes[ym], quem);
      if (r === CONFLITO) { conflito = true; break; }
      Object.assign(cel, r.cel); rev[ym] = r.updated_at;
    }
    if (conflito) continue;
    return { ok: true, cel, recusadas: v.recusadas, avisos: v.avisos, rev };
  }
  return { ok: false, conflito: true };
}

/** Lê as linhas dos meses cobertos por [de, ate] (≤ 124 dias) e devolve só as células do intervalo. */
export async function parcLe(ctx, cid, de, ate) {
  if (!parcIdValido(cid) || !dataOk(de) || !dataOk(ate) || ate < de || parcDiasEntre(de, ate) > PARC_MAX_DIAS) throw new Error('Intervalo inválido (até 124 dias).');
  const meses = parcMeses(de, ate);
  const linhas = await Promise.all(meses.map((ym) => lerLinha(ctx, parcRowId(cid, ym))));
  const cel = {}; const rev = {};
  linhas.forEach((l, i) => {
    if (!l) return;
    rev[meses[i]] = l.updated_at || '';
    const cl = l.data && l.data.cel;
    if (!cl || typeof cl !== 'object') return;
    Object.keys(cl).forEach((k) => { const d = k.split('|')[2]; if (d && d >= de && d <= ate) cel[k] = cl[k]; });
  });
  return { cel, rev };
}

/** As MINHAS células (pid = accountId) em todos os contratos em que tenho recurso. Chaves "<cid>|<fid>|<pid>|<dia>". */
export async function parcMeus(ctx, cfg, accountId, de, ate) {
  const contratos = (Array.isArray(cfg && cfg.parcerias) ? cfg.parcerias : []).filter((c) => c && typeof c === 'object' && c.id && parcIdValido(c.id) && parcRecDoPid(c, accountId));
  const cel = {};
  const lidos = await Promise.all(contratos.map((c) => parcLe(ctx, c.id, de, ate)));
  lidos.forEach((l, i) => {
    Object.keys(l.cel).forEach((k) => { if (k.split('|')[1] === accountId) cel[`${contratos[i].id}|${k}`] = l.cel[k]; });
  });
  return { cel, contratos: contratos.map((c) => c.id) };
}
export { addDias as parcAddDias };

// ================================================================================================ 🧹 órfãos (R299)
export const PARC_ORFAS_OPS = 30;
export const PARC_ORFAS_CELS = 2000;
export const PARC_ORFAS_MAX_OP = 6000;
export const parcLixeiraId = (cid) => `pcrx_${cid}`;
const arred2 = (n) => Math.round(n * 100) / 100;
const celH = (v) => { const n = Number(v && typeof v === 'object' ? v.h : v); return Number.isFinite(n) ? n : 0; };
const frentesDe = (c) => new Set((Array.isArray(c && c.frentes) ? c.frentes : []).filter((f) => f && f.id).map((f) => f.id));
/** Por que a célula (projeto f, pessoa p) está órfã — 'frente' | 'pessoa' | 'aloc' — ou '' quando está sã. */
function motivoOrfa(c, f, p, frentes) {
  if (!frentes.has(f)) return 'frente';
  const reco = parcRecDoPid(c, p);
  if (!reco) return 'pessoa';
  if (!regras(reco).some((r) => r.fr === f)) return 'aloc';
  return '';
}
const partesChave = (k) => { const a = String(k).split('|'); return { f: a[0] || '', p: a[1] || '', d: a[2] || '' }; };

/** Os grupos (projeto × pessoa) com horas órfãs. `cel` = mapa chave → célula de TODOS os meses (pura). */
export function parcOrfas(c, cel) {
  const frentes = frentesDe(c); const grupos = new Map();
  Object.keys(cel && typeof cel === 'object' ? cel : {}).forEach((k) => {
    const { f, p, d } = partesChave(k);
    if (!f || !p || !dataOk(d)) return;
    const motivo = motivoOrfa(c, f, p, frentes); if (!motivo) return;
    const gk = `${f}|${p}`;
    const g = grupos.get(gk) || { f, p, motivo, n: 0, h: 0, de: d, ate: d, meses: [], apurados: 0 };
    g.n += 1; g.h += celH(cel[k]);
    if (d < g.de) g.de = d;
    if (d > g.ate) g.ate = d;
    const ym = d.slice(0, 7); if (!g.meses.includes(ym)) g.meses.push(ym);
    if (motivo !== 'frente' && parcApurFechada(c, f, d)) g.apurados += 1;
    grupos.set(gk, g);
  });
  return [...grupos.values()].map((g) => ({ ...g, h: arred2(g.h), meses: g.meses.sort() })).sort((a, b) => (a.f + a.p).localeCompare(b.f + b.p));
}

/** Lê TODAS as linhas pcr_<cid>_AAAA-MM do contrato (≤ 240 meses). Só o id EXATO vale: o `_` do LIKE é curinga e um contrato pode ser prefixo de outro. */
export async function parcLeTudo(ctx, cid) {
  if (!parcIdValido(cid)) throw new Error('Contrato inválido.');
  const r = await sb(ctx, `${TABELA}?id=like.${encodeURIComponent(`pcr_${cid}_*`)}&select=id,data,updated_at&limit=240`);
  if (!r.ok) throw new Error(`Supabase ${r.status}`);
  const rows = await r.json();
  const re = new RegExp(`^pcr_${String(cid).replace(/[^A-Za-z0-9_-]/g, '\\$&')}_(\\d{4}-\\d{2})$`);
  const linhas = {};
  (Array.isArray(rows) ? rows : []).forEach((l) => { const m = l && re.exec(String(l.id || '')); if (m) linhas[m[1]] = { id: l.id, data: l.data, updated_at: l.updated_at }; });
  return { linhas };
}

/**
 * O que um mover/apagar faria AGORA (pura). op = { de:{f,p}, para?:{f,p} } (sem `para` = apagar). quem = { accountId, todos, apurado }.
 * Devolve { vao:[chaves de origem], ficam:[{d,codigo,motivo}], h, apurados, n (as células do grupo de origem), erro? }.
 * `hoje` fica reservado (mover não cria dia novo: não há regra de futuro).
 */
export function parcOrfasPlano(c, cel, op, quem, hoje) {
  const vazio = (codigo, motivo) => ({ vao: [], ficam: [], h: 0, apurados: 0, n: 0, erro: { codigo, motivo } });
  const q = quem || {}; void hoje;
  if (!q.todos) return vazio('permissao', 'Só gestor, admin ou negócio movem ou apagam horas órfãs.');
  const de = op && op.de; const para = op && op.para ? op.para : null;
  if (!de || !de.f || !de.p) return vazio('invalida', 'Informe o projeto e a pessoa de origem.');
  const mapa = cel && typeof cel === 'object' ? cel : {};
  const orf = parcOrfas(c, mapa).find((o) => o.f === de.f && o.p === de.p);
  if (!orf) return vazio('nao-orfa', 'Esses lançamentos já não estão órfãos — releia a lista.');
  const frentes = frentesDe(c);
  if (para) {
    if (!para.f || !para.p || !frentes.has(para.f)) return vazio('destino', 'O projeto de destino não existe neste contrato.');
    if (para.f === de.f && para.p === de.p) return vazio('igual', 'O destino é o mesmo da origem.');
    const reco = parcRecDoPid(c, para.p);
    if (!reco || !regras(reco).some((r) => r.fr === para.f)) return vazio('alocacao', 'A pessoa de destino não está alocada nesse projeto — aloque primeiro.');
  }
  const soma = new Map();
  Object.keys(mapa).forEach((k) => { const x = partesChave(k); if (x.p && dataOk(x.d)) soma.set(`${x.p}|${x.d}`, (soma.get(`${x.p}|${x.d}`) || 0) + celH(mapa[k])); });
  const vao = []; const ficam = []; let h = 0; let apurados = 0;
  const origem = Object.keys(mapa).filter((k) => { const x = partesChave(k); return x.f === de.f && x.p === de.p && dataOk(x.d); }).sort();
  const origemExiste = frentes.has(de.f);
  for (const k of origem) {
    const d = partesChave(k).d; const hh = celH(mapa[k]);
    const fecOrig = origemExiste && parcApurFechada(c, de.f, d);
    if (para) {
      const kd = parcChave(para.f, para.p, d);
      if (kd in mapa) { ficam.push({ d, codigo: 'ocupado', motivo: 'O destino já tem horas neste dia.' }); continue; }
      if ((dataOk(c.inicio) && d < c.inicio) || (dataOk(c.fim) && d > c.fim)) { ficam.push({ d, codigo: 'vigencia', motivo: 'Fora da vigência do contrato.' }); continue; }
      const base = (soma.get(`${para.p}|${d}`) || 0) - (para.p === de.p ? hh : 0);
      if (arred2(base + hh) > 24) { ficam.push({ d, codigo: 'soma', motivo: 'A soma do dia da pessoa de destino passaria de 24 h.' }); continue; }
      const fecDest = parcApurFechada(c, para.f, d);
      if ((fecOrig || fecDest) && !q.apurado) { ficam.push({ d, codigo: 'apurado', motivo: 'Ciclo já apurado: só gestor ou admin.' }); continue; }
      if (fecOrig || fecDest) apurados += 1;
    } else {
      if (fecOrig && !q.apurado) { ficam.push({ d, codigo: 'apurado', motivo: 'Ciclo já apurado: só gestor ou admin.' }); continue; }
      if (fecOrig) apurados += 1;
    }
    vao.push(k); h += hh;
  }
  return { vao, ficam, h: arred2(h), apurados, n: orf.n };
}

/** Grava `data` na linha: INSERT quando não existe, senão PATCH condicional ao `updated_at` lido. CONFLITO quando outro gravou no meio. */
async function gravaCondicional(ctx, id, atual, data) {
  const agora = new Date(Math.max(Date.now(), emMs(atual && atual.updated_at) + 1)).toISOString();
  if (atual) {
    const filtro = atual.updated_at ? `&updated_at=eq.${encodeURIComponent(atual.updated_at)}` : '&updated_at=is.null';
    const r = await sb(ctx, `${TABELA}?id=eq.${encodeURIComponent(id)}${filtro}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ data, updated_at: agora }) });
    if (!r.ok) throw new Error(`Supabase ${r.status}`);
    const rows = await r.json();
    return (Array.isArray(rows) && rows[0]) ? { updated_at: agora } : CONFLITO;
  }
  const r = await sb(ctx, `${TABELA}?on_conflict=id`, { method: 'POST', headers: { Prefer: 'return=representation,resolution=ignore-duplicates' }, body: JSON.stringify([{ id, data, updated_at: agora }]) });
  if (!r.ok) throw new Error(`Supabase ${r.status}`);
  const rows = await r.json();
  return (Array.isArray(rows) && rows[0]) ? { updated_at: agora } : CONFLITO;
}

/** Acrescenta uma operação à lixeira do contrato (últimas 30 operações / 2000 células). Lança se não conseguir — quem chama NÃO apaga. */
async function parcLixeiraGuarda(ctx, cid, op) {
  const id = parcLixeiraId(cid);
  for (let t = 0; t < 3; t += 1) {
    const atual = await lerLinha(ctx, id);
    const ops0 = atual && atual.data && Array.isArray(atual.data.ops) ? atual.data.ops.filter((x) => x && typeof x === 'object') : [];
    const ops = [...ops0, op];
    while (ops.length > PARC_ORFAS_OPS) ops.shift();
    const tot = () => ops.reduce((s, x) => s + Object.keys(x.cel || {}).length, 0);
    while (tot() > PARC_ORFAS_CELS && ops.length > 1) ops.shift();
    const r = await gravaCondicional(ctx, id, atual, { v: 1, ops });
    if (r !== CONFLITO) return;
  }
  throw new Error('Não consegui guardar a cópia na lixeira (conflito) — nada foi apagado.');
}

/**
 * Mover/apagar (ou só a prévia, com op.dry). op = { acao:'mover'|'apagar', de:{f,p}, para?:{f,p}, n, dry? }; `n` = o nº de células do grupo que a pessoa viu
 * (diferente = { ok:false, mudou:true } sem gravar). Não é atômico entre meses: repetir é seguro (o que já foi não é mais órfão).
 * Devolve { ok, movidas|apagadas, h, ficam, apurados, meses } | { ok:false, naoAchou|erro:{codigo,motivo}|mudou|conflito }. Lança só quando o Supabase falha.
 */
export async function parcOrfasExecuta(ctx, cfg, cid, op, quem, hoje) {
  const c = parcContratoDe(cfg, cid); if (!c) return { ok: false, naoAchou: true };
  const apagar = !(op && op.acao === 'mover');
  const o = { de: op && op.de, para: apagar ? null : (op && op.para) };
  if (!(op && op.dry) && !(Number.isInteger(op && op.n) && op.n >= 0)) return { ok: false, erro: { codigo: 'invalida', motivo: 'Informe quantas células você viu (n).' } };   // sem `n` a conferência "mudou" seria pulada
  const chaveN = apagar ? 'apagadas' : 'movidas';
  const feito = { n: 0, h: 0, apurados: 0, meses: [] };
  const salvas = new Set(); let plano = null;
  const fim = () => ({ ok: true, [chaveN]: feito.n, h: arred2(feito.h), ficam: plano.ficam, apurados: feito.apurados, meses: feito.meses.sort() });
  for (let tent = 0; tent < 3; tent += 1) {
    const { linhas } = await parcLeTudo(ctx, cid);
    const cel = {};
    Object.keys(linhas).forEach((ym) => { const cl = linhas[ym].data && linhas[ym].data.cel; if (cl && typeof cl === 'object') Object.assign(cel, cl); });
    plano = parcOrfasPlano(c, cel, o, quem, hoje);
    if (plano.erro) { if (tent > 0 && plano.erro.codigo === 'nao-orfa') return fim(); return { ok: false, erro: plano.erro }; }   // depois de uma volta parcial, "já não é órfã" = terminou
    if (tent === 0 && op && op.n != null && Number(op.n) !== plano.n) return { ok: false, mudou: true, n: plano.n };
    if (op && op.dry) return { ok: true, dry: true, vao: plano.vao.length, h: plano.h, ficam: plano.ficam, apurados: plano.apurados, n: plano.n };
    if (!plano.vao.length) return fim();
    const porMes = {};
    plano.vao.forEach((k) => { const ym = partesChave(k).d.slice(0, 7); (porMes[ym] = porMes[ym] || []).push(k); });
    if (apagar) {
      const novas = plano.vao.filter((k) => !salvas.has(k));
      if (novas.length > PARC_ORFAS_MAX_OP) return { ok: false, erro: { codigo: 'grande', motivo: `São ${novas.length} células de uma vez — acima do limite de ${PARC_ORFAS_MAX_OP}. Fale com o suporte.` } };
      if (novas.length) {
        const copia = {}; novas.forEach((k) => { copia[k] = cel[k]; });
        await parcLixeiraGuarda(ctx, cid, { em: new Date().toISOString(), por: String(quem.accountId || ''), f: o.de.f, p: o.de.p, cel: copia });
        novas.forEach((k) => salvas.add(k));
      }
    }
    let conflito = false;
    for (const ym of Object.keys(porMes).sort()) {
      const linha = linhas[ym];
      const agora = new Date().toISOString();
      const nova = { ...((linha.data && linha.data.cel) || {}) };
      let hMes = 0; let apMes = 0;
      porMes[ym].forEach((k) => {
        const v = nova[k]; const d = partesChave(k).d; hMes += celH(v);
        if ((frentesDe(c).has(o.de.f) && parcApurFechada(c, o.de.f, d)) || (o.para && parcApurFechada(c, o.para.f, d))) apMes += 1;
        delete nova[k];
        if (o.para) nova[parcChave(o.para.f, o.para.p, d)] = { h: celH(v), o: PARC_ORIGENS.includes(v && v.o) ? v.o : 'man', ...(v && v.obs ? { obs: String(v.obs).slice(0, 200) } : {}), por: String(quem.accountId || ''), em: agora, de: `${o.de.f}|${o.de.p}` };
      });
      const r = await gravaCondicional(ctx, linha.id, { updated_at: linha.updated_at }, { v: 1, cid, ym, cel: nova });
      if (r === CONFLITO) { conflito = true; break; }
      feito.n += porMes[ym].length; feito.h += hMes; feito.apurados += apMes; if (!feito.meses.includes(ym)) feito.meses.push(ym);
    }
    if (!conflito) return fim();
  }
  // Conflito 3× depois de outros meses já gravados: diz o que já foi feito (repetir continua seguro — o que foi não é mais órfão).
  return { ok: false, conflito: true, ...(feito.n ? { parcial: { [chaveN]: feito.n, h: arred2(feito.h), meses: feito.meses.slice().sort() } } : {}) };
}
