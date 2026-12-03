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
