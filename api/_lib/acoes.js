// 🗒 HISTÓRICO DE AÇÕES DO PAINEL em linhas próprias (R296, 2026-12-06).
// Antes: `logAcao` (public/js/15-alertas.js) empilhava o evento em `cfg.auditoria` (as 300 últimas do time) e regravava a CONFIGURAÇÃO INTEIRA —
// e, como as entradas não têm `id`, a mescla de três vias da config (`cfgMescla3`) apagava as ações de quem gravou primeiro. Agora cada evento
// vai para uma linha por pessoa e dia, em `jirainsight_config` (NUNCA na cfg: ela desce inteira para o navegador de todo o time).
//
// FORMATO v1:
//   id   = `acoes_<AAAA-MM-DD>_<accountId>`   (dia = dia de São Paulo do evento)
//   data = { v:1, dia, a, nome, n, corte?:true, ev:[ { i, q, acao, t?, de?, para?, motivo?, ok } ] }
//     i     = id do evento gerado no navegador (8–16 de [A-Za-z0-9]) — idempotência: reenviar o mesmo evento não duplica
//     q     = ISO do evento; o servidor aceita [agora − 7 dias, agora + 5 min]; fora disso usa `agora`
//     acao  = nome da ação (≤ 40; letras/dígitos/espaço/_ . : - — as ações antigas têm acento e espaço, ex. "responder-menção")
//     t ≤ 30 · de/para ≤ 120 · motivo ≤ 200 · ok = boolean (padrão true)
//     n     = total de eventos do dia (continua contando depois do teto); `ev` guarda no máximo ACOES_MAX_DIA = 400 (os mais novos; corte:true)
//     a/nome vêm da IDENTIDADE conferida no servidor, nunca do corpo do pedido.
//   Retenção ACOES_DIAS = 180: poda 1× por instância quente, sem segurar a resposta.
//   Gravação = lê a linha, junta por `i`, INSERT (ignore-duplicates) ou PATCH condicional ao `updated_at` lido, até 3 tentativas — duas abas
//   da mesma pessoa gravando juntas entram as duas.
//
// Rotas (api/config.js › acoesRota, sem função nova):
//   POST ?acoes=1 {evs:[≤ 50]}                         → { ok, gravadas, dias }
//   GET  ?acoes=1&de=&ate=[&a=]                        → { ok, de, ate, ev:[…evento + a + nome], truncado }   (padrão: 7 dias; máx. 92)
//   GET  ?acoes=1&conta=1&de=&ate=                     → { ok, de, ate, porPessoa:{[a]:{nome,n}}, total }     (máx. 180 dias)
//   Identidade obrigatória (token do Jira OU sessão do Hub) — nunca `exigeToken`: escrita em segundo plano não pode abrir o pedido de token.
//   `Cache-Control: no-store` sempre. Banco fora → 502.
export const ACOES_DEPS = { fetch: (...a) => globalThis.fetch(...a) };
const TABELA = 'jirainsight_config';
export const ACOES_MAX_DIA = 400;
export const ACOES_DIAS = 180;
export const ACOES_MAX_PEDIDO = 50;
export const ACOES_LE_DIAS = 92;
export const ACOES_LE_MAX = 2000;
export const ACOES_LINHAS_MES = 1000;
export const ACOES_CONTA_PAGINAS = 10;   // a contagem pagina (order=id + offset) até 10 mil linhas por mês; além disso devolve truncado:true
const RE_DATA = /^\d{4}-\d{2}-\d{2}$/;
export const RE_ID_ACOES = /^acoes_(\d{4}-\d{2}-\d{2})_(.+)$/;
const RE_I = /^[A-Za-z0-9]{8,16}$/;
const RE_ACAO = /^[\p{L}\p{N} _.:-]{1,40}$/u;
const JANELA_PASSADO_MS = 7 * 86400000;
const JANELA_FUTURO_MS = 5 * 60000;

const dataOk = (s) => RE_DATA.test(String(s || '')) && new Date(`${s}T12:00:00Z`).toISOString().slice(0, 10) === s;
const addDias = (iso, n) => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const diasEntre = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);
const emMs = (s) => { const t = Date.parse(String(s || '')); return Number.isFinite(t) ? t : 0; };
const corta = (v, n) => (v == null ? '' : String(v)).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);

/** Dia (AAAA-MM-DD) de São Paulo de um instante ISO. */
export function acoesDiaSP(iso) {
  const t = Date.parse(String(iso || ''));
  if (!Number.isFinite(t)) return '';
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(t));
}
export const acoesRowId = (dia, a) => `acoes_${dia}_${a}`;
export const acoesIdValida = (a) => /^[A-Za-z0-9:_.-]{1,80}$/.test(String(a || ''));

/** Normaliza os eventos do corpo: descarta o que não tem `acao` válida nem `i`, corta os campos e prende o `q` à janela aceita. PURA. */
export function acoesLimpa(evs, agoraIso) {
  const agora = emMs(agoraIso) || Date.now();
  const vistos = new Set();
  const out = [];
  (Array.isArray(evs) ? evs : []).forEach((e) => {
    if (!e || typeof e !== 'object') return;
    const i = String(e.i == null ? '' : e.i);
    const acao = corta(e.acao, 60).toLowerCase();
    if (!RE_I.test(i) || !RE_ACAO.test(acao) || vistos.has(i)) return;
    vistos.add(i);
    let q = emMs(e.q);
    if (!q || q < agora - JANELA_PASSADO_MS || q > agora + JANELA_FUTURO_MS) q = agora;
    const ev = { i, q: new Date(q).toISOString(), acao };
    const t = corta(e.t, 30); if (t) ev.t = t;
    const de = corta(e.de, 120); if (de) ev.de = de;
    const para = corta(e.para, 120); if (para) ev.para = para;
    const motivo = corta(e.motivo, 200); if (motivo) ev.motivo = motivo;
    ev.ok = e.ok !== false;
    out.push(ev);
  });
  return out;
}

/** Junta os eventos novos à linha do dia (por `i`; o existente vence), ordena por `q` desc, aplica o teto e recalcula `n`. PURA → { data, novos }. */
export function acoesMescla(data, evs, quem) {
  const d0 = (data && typeof data === 'object') ? data : {};
  const atuais = Array.isArray(d0.ev) ? d0.ev.filter((x) => x && typeof x === 'object' && x.i) : [];
  const tem = new Set(atuais.map((x) => x.i));
  const novosEv = (Array.isArray(evs) ? evs : []).filter((x) => x && !tem.has(x.i));
  const nAnt = Number.isFinite(d0.n) ? d0.n : atuais.length;
  const todos = [...atuais, ...novosEv].sort((x, y) => (x.q < y.q ? 1 : x.q > y.q ? -1 : 0));
  const corte = !!d0.corte || todos.length > ACOES_MAX_DIA;
  const ev = todos.slice(0, ACOES_MAX_DIA);
  const dia = String((quem && quem.dia) || d0.dia || (ev[0] && acoesDiaSP(ev[0].q)) || '');
  const out = { v: 1, dia, a: String((quem && quem.accountId) || d0.a || ''), nome: corta((quem && quem.nome) || d0.nome || '', 80), n: nAnt + novosEv.length, ev };
  if (corte) out.corte = true;
  return { data: out, novos: novosEv.length };
}

// ------------------------------------------------------------------------------------------------ rede
async function sb(ctx, caminho, opts) {
  return ACOES_DEPS.fetch(`${ctx.base}/rest/v1/${caminho}`, { ...(opts || {}), headers: { ...ctx.headers, ...((opts || {}).headers || {}) } });
}
async function rowsDe(r, onde) {
  if (!r.ok) throw new Error(`Supabase ${r.status} (${onde})`);
  const rows = await r.json();
  return Array.isArray(rows) ? rows : [];
}
const CONFLITO = Symbol('conflito');

async function gravaDia(ctx, dia, quem, evs) {
  const id = acoesRowId(dia, quem.accountId);
  for (let tent = 0; tent < 3; tent += 1) {
    const rows = await rowsDe(await sb(ctx, `${TABELA}?id=eq.${encodeURIComponent(id)}&select=id,data,updated_at`), 'ler');
    const atual = rows[0] || null;
    const { data, novos } = acoesMescla(atual && atual.data, evs, { ...quem, dia });
    if (!novos) return { ok: true, novos: 0 };
    const agora = new Date(Math.max(Date.now(), emMs(atual && atual.updated_at) + 1)).toISOString();
    let escrito;
    if (atual) {
      const filtro = atual.updated_at ? `&updated_at=eq.${encodeURIComponent(atual.updated_at)}` : '&updated_at=is.null';
      escrito = await rowsDe(await sb(ctx, `${TABELA}?id=eq.${encodeURIComponent(id)}${filtro}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ data, updated_at: agora }) }), 'gravar');
    } else {
      escrito = await rowsDe(await sb(ctx, `${TABELA}?on_conflict=id`, { method: 'POST', headers: { Prefer: 'return=representation,resolution=ignore-duplicates' }, body: JSON.stringify([{ id, data, updated_at: agora }]) }), 'criar');
    }
    if (escrito[0]) return { ok: true, novos };
  }
  return CONFLITO;
}

/** Grava os eventos (já limpos) agrupados por dia. quem = { accountId, nome }. → { ok, gravadas, dias } ou { ok:false, conflito:true }. Lança se o banco falha. */
export async function acoesGrava(ctx, quem, evs) {
  const porDia = {};
  (Array.isArray(evs) ? evs : []).forEach((e) => { const d = acoesDiaSP(e.q); if (d) (porDia[d] = porDia[d] || []).push(e); });
  const dias = Object.keys(porDia).sort();
  let gravadas = 0; let falhou = false;
  for (const dia of dias) {
    const r = await gravaDia(ctx, dia, quem, porDia[dia]);
    if (r === CONFLITO) { falhou = true; continue; }
    gravadas += r.novos;
  }
  if (falhou) return { ok: false, conflito: true, gravadas, dias: dias.length };
  return { ok: true, gravadas, dias: dias.length };
}

const mesesDe = (de, ate) => { const out = []; let [y, m] = de.slice(0, 7).split('-').map(Number); const fim = ate.slice(0, 7); let g = 0; while (g++ < 12) { const ym = `${y}-${String(m).padStart(2, '0')}`; if (ym > fim) break; out.push(ym); m += 1; if (m > 12) { m = 1; y += 1; } } return out; };

/** Eventos de [de, ate] (≤ 92 dias), opcionalmente de uma pessoa. Uma consulta por mês civil, em paralelo. */
export async function acoesLe(ctx, { de, ate, a } = {}) {
  if (!dataOk(de) || !dataOk(ate) || ate < de) throw new Error('Intervalo inválido.');
  if (diasEntre(de, ate) > ACOES_LE_DIAS - 1) de = addDias(ate, -(ACOES_LE_DIAS - 1));
  const meses = mesesDe(de, ate);
  let cheio = false;
  const lotes = await Promise.all(meses.map(async (ym) => {
    const pad = a ? `acoes_${ym}-*_${encodeURIComponent(a)}` : `acoes_${ym}-*`;
    const rows = await rowsDe(await sb(ctx, `${TABELA}?id=like.${pad}&select=id,data&order=id.desc&limit=${ACOES_LINHAS_MES}`), 'ler ações');
    if (rows.length >= ACOES_LINHAS_MES) cheio = true;
    return rows;
  }));
  const ev = [];
  lotes.forEach((rows) => rows.forEach((row) => {
    const m = RE_ID_ACOES.exec(String((row && row.id) || ''));
    if (!m || m[1] < de || m[1] > ate) return;
    if (a && m[2] !== a) return;
    const d = row.data;
    if (!d || typeof d !== 'object' || !Array.isArray(d.ev)) return;
    d.ev.forEach((e) => { if (e && typeof e === 'object') ev.push({ ...e, a: m[2], nome: String(d.nome || '') }); });
  }));
  ev.sort((x, y) => (x.q < y.q ? 1 : x.q > y.q ? -1 : 0));
  const truncado = cheio || ev.length > ACOES_LE_MAX;
  return { de, ate, ev: ev.slice(0, ACOES_LE_MAX), truncado };
}

/** Lê TODAS as linhas de um padrão, paginando por `order=id` + `offset` até vir menos que a página (teto ACOES_CONTA_PAGINAS). → { rows, truncado }. */
async function linhasPaginadas(ctx, base, select, onde) {
  const rows = [];
  for (let pg = 0; pg < ACOES_CONTA_PAGINAS; pg += 1) {
    const r = await rowsDe(await sb(ctx, `${base}&select=${select}&order=id&limit=${ACOES_LINHAS_MES}&offset=${pg * ACOES_LINHAS_MES}`), onde);
    rows.push(...r);
    if (r.length < ACOES_LINHAS_MES) return { rows, truncado: false };
  }
  return { rows, truncado: true };
}

/** Contagem por pessoa em [de, ate] (≤ 180 dias) sem baixar os eventos: projeta `data->n`; se o banco ignora a projeção, refaz o mês lendo `data`. Pagina; `truncado:true` se bateu no teto de páginas. */
export async function acoesConta(ctx, { de, ate } = {}) {
  if (!dataOk(de) || !dataOk(ate) || ate < de) throw new Error('Intervalo inválido.');
  if (diasEntre(de, ate) > ACOES_DIAS - 1) de = addDias(ate, -(ACOES_DIAS - 1));
  const porPessoa = {}; let total = 0; let truncado = false;
  await Promise.all(mesesDe(de, ate).map(async (ym) => {
    const base = `${TABELA}?id=like.acoes_${ym}-*`;
    let { rows, truncado: tr } = await linhasPaginadas(ctx, base, 'id,n:data->n,nome:data->>nome', 'contar ações');
    const semProjecao = rows.some((r) => r && RE_ID_ACOES.test(String(r.id || '')) && !Number.isFinite(Number(r.n)));
    if (semProjecao) {
      const l = await linhasPaginadas(ctx, base, 'id,data', 'contar ações');
      tr = l.truncado;
      rows = l.rows.map((r) => ({ id: r.id, n: r.data && r.data.n, nome: r.data && r.data.nome }));
    }
    if (tr) truncado = true;
    rows.forEach((r) => {
      const m = RE_ID_ACOES.exec(String((r && r.id) || ''));
      if (!m || m[1] < de || m[1] > ate) return;
      const n = Number(r.n); if (!Number.isFinite(n) || n <= 0) return;
      const p = (porPessoa[m[2]] = porPessoa[m[2]] || { nome: '', n: 0 });
      p.n += n; if (r.nome) p.nome = String(r.nome); total += n;
    });
  }));
  return { de, ate, porPessoa, total, ...(truncado ? { truncado: true } : {}) };
}

let _podaEm = 0;
/** Apaga as linhas com mais de ACOES_DIAS. Roda no máximo 1× por instância quente (e por hora); nunca lança. */
export async function acoesPoda(ctx, hoje) {
  if (Date.now() - _podaEm < 3600000) return { apagadas: 0, pulou: true };
  _podaEm = Date.now();
  try {
    const corte = addDias(hoje, -ACOES_DIAS);
    const rows = await rowsDe(await sb(ctx, `${TABELA}?id=like.acoes_*&select=id&limit=5000`), 'podar');
    const velhas = rows.map((r) => String(r.id || '')).filter((id) => { const m = RE_ID_ACOES.exec(id); return m && m[1] < corte; });
    for (let k = 0; k < velhas.length; k += 100) {
      const lote = velhas.slice(k, k + 100);
      const r = await sb(ctx, `${TABELA}?id=in.(${lote.map((x) => `"${x.replace(/"/g, '')}"`).join(',')})`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
      if (!r.ok) break;
    }
    return { apagadas: velhas.length };
  } catch (e) { return { apagadas: 0, erro: true }; }
}
export const acoesPodaReinicia = () => { _podaEm = 0; };

/**
 * O miolo das rotas (a casca em api/config.js só confere a identidade). → { status, corpo }.
 *   { metodo, query, corpo, quem:{accountId, nome}, ctx:{base, headers}, hoje, agora? }
 */
export async function acoesAtende({ metodo, query, corpo, quem, ctx, hoje, agora }) {
  const q = query || {};
  try {
    if (metodo === 'POST') {
      if (!quem || !acoesIdValida(quem.accountId)) return { status: 401, corpo: { ok: false, erro: 'Sem accountId no Jira.' } };
      const evs = corpo && corpo.evs;
      if (!Array.isArray(evs)) return { status: 400, corpo: { ok: false, erro: 'Envie {evs:[…]}.' } };
      if (evs.length > ACOES_MAX_PEDIDO) return { status: 400, corpo: { ok: false, erro: `Máximo de ${ACOES_MAX_PEDIDO} eventos por pedido.` } };
      const limpos = acoesLimpa(evs, agora || new Date().toISOString());
      if (!limpos.length) return { status: 200, corpo: { ok: true, gravadas: 0 } };
      const r = await acoesGrava(ctx, { accountId: quem.accountId, nome: quem.nome }, limpos);
      acoesPoda(ctx, hoje);
      if (!r.ok) return { status: 409, corpo: { ok: false, conflito: true, erro: 'Outra gravação ao mesmo tempo — tente de novo.', gravadas: r.gravadas } };
      return { status: 200, corpo: { ok: true, gravadas: r.gravadas, dias: r.dias } };
    }
    if (metodo !== 'GET') return { status: 405, corpo: { ok: false, erro: 'Use GET ou POST' } };
    const ate = dataOk(q.ate) ? String(q.ate) : hoje;
    if (q.conta) {
      const de = dataOk(q.de) ? String(q.de) : addDias(ate, -29);
      if (ate < de) return { status: 400, corpo: { ok: false, erro: 'Intervalo inválido.' } };
      const r = await acoesConta(ctx, { de, ate });
      return { status: 200, corpo: { ok: true, ...r } };
    }
    const de = dataOk(q.de) ? String(q.de) : addDias(ate, -6);
    if (ate < de) return { status: 400, corpo: { ok: false, erro: 'Intervalo inválido.' } };
    const a = q.a ? String(q.a) : '';
    if (a && !acoesIdValida(a)) return { status: 400, corpo: { ok: false, erro: 'Pessoa inválida.' } };
    const r = await acoesLe(ctx, { de, ate, a });
    return { status: 200, corpo: { ok: true, ...r } };
  } catch (e) {
    return { status: 502, corpo: { ok: false, erro: `Não consegui acessar o banco: ${String(e && e.message ? e.message : e).slice(0, 200)}` } };
  }
}
