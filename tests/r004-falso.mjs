// Mundo falso do agendador e dos lembretes (R004): o handler REAL de api/teams.js / api/config.js com Supabase, Jira, Clockwork e Teams em memória.
// Nada de rede: qualquer endereço que não seja dos falsos é registrado em `mundo.fora` e recebe 404.
import { mock } from 'node:test';
import { criaSbFalso } from './sb-falso.mjs';

export const SB = 'https://sb.falso';
export const CANAL = 'https://teams.falso/canal';
export const DM = 'https://teams.falso/dm';
export const GESTORES = 'https://teams.falso/gestores';
export const SEGREDO = 'segredo-de-teste';
export const PESSOAS = {
  A1: { nome: 'Ana Souza', email: 'ana@exemplo.invalid' }, A2: { nome: 'Bia Lima', email: 'bia@exemplo.invalid' }, A3: { nome: 'Caio Reis', email: 'caio@exemplo.invalid' },
};
const LIMPAS = ['CRON_SECRET', 'TEAMS_BOT_SECRET', 'TEAMS_DM_WEBHOOK_URL', 'TEAMS_GESTORES_WEBHOOK_URL', 'TEAMS_AVISOS_WEBHOOK_URL', 'ANTHROPIC_API_KEY', 'NOTION_TOKEN', 'ODOO_URL', 'ODOO_DB',
  'ODOO_LOGIN', 'ODOO_API_KEY', 'MS_TENANT_ID', 'MS_CLIENT_ID', 'MS_CLIENT_SECRET', 'VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'AGENDA_ALERTA_HORA', 'CLOCKWORK_PAGINA', 'CLOCKWORK_PARALELO'];

export const resp = (status, corpo) => ({ ok: status >= 200 && status < 300, status, headers: { get: () => null }, json: async () => corpo, text: async () => (typeof corpo === 'string' ? corpo : JSON.stringify(corpo)) });
const espera = (ms) => new Promise((r) => { setTimeout(r, ms); });

/** Um apontamento no formato do Clockwork. `quando` = ISO com o fuso de São Paulo. */
export const wl = (a, quando, seg, k = 'COPEL-1') => ({ id: `${a}|${quando}|${seg}|${k}`, author: { accountId: a }, started: quando, timeSpentSeconds: seg, issue: { id: k, key: k } });

/**
 * opc: { agora:ISO (relógio fixo), cfg, estado (teams_estado), segredo, supabase:false, dm:true, gestores:true, worklogs:[], pessoas, convites:[linhas de jirainsight_convites] }
 * → { sb, canal, gestores, dms, fora, opc, chama(req), relogio(iso), estado(), linha(id), restaura() }. `opc` pode mudar no meio: cwMs (atraso), cwStatus,
 * aoReceberCartao(corpo), rota(url, o) → resposta | undefined (vence as rotas de baixo), e o que o Teams responde: dmStatus, canalStatus, gestoresStatus = um status
 * HTTP, 'sem-resposta' (o prazo estoura), 'pendura' (só acaba com o `signal` do pedido), 'recusada' (nem conecta) ou uma função (corpo) → um desses.
 */
export function criaMundo(opc = {}) {
  const antes = { env: { ...process.env }, fetch: globalThis.fetch, log: console.log };
  LIMPAS.forEach((k) => { delete process.env[k]; });
  Object.assign(process.env, { SUPABASE_URL: SB, SUPABASE_ANON_KEY: 'k', JIRA_BASE_URL: 'https://jira.falso', JIRA_EMAIL: 'svc@exemplo.invalid', JIRA_API_TOKEN: 'svc',
    CLOCKWORK_API_TOKEN: 'cw', TEAMS_WEBHOOK_URL: CANAL });
  if (opc.supabase === false) { delete process.env.SUPABASE_URL; delete process.env.SUPABASE_ANON_KEY; }
  if (opc.segredo) process.env.CRON_SECRET = opc.segredo;
  if (opc.dm) process.env.TEAMS_DM_WEBHOOK_URL = DM;
  if (opc.gestores) process.env.TEAMS_GESTORES_WEBHOOK_URL = GESTORES;
  const sb = criaSbFalso({ base: SB });
  const m = { sb, canal: [], gestores: [], dms: [], fora: [], cw: [], logs: [], opc };
  // O PostgREST aceita um objeto solto no POST; o falso comum só entende lista.
  const sbFetch = (url, o) => {
    if (String(url).includes('/rest/v1/jirainsight_convites')) {
      const de = new URL(url).searchParams.get('account_id');
      return resp(200, (opc.convites || []).filter((c) => de === `eq.${c.account_id}`));
    }
    const c = o && o.method === 'POST' && o.body ? JSON.parse(o.body) : null;
    return sb.fetch(url, c && !Array.isArray(c) ? { ...o, body: JSON.stringify([c]) } : o);
  };
  if (opc.cfg) sb.poe('default', opc.cfg);
  if (opc.estado) sb.poe('teams_estado', opc.estado);
  globalThis.fetch = async (url, o) => {
    const u = String(url);
    if (u.startsWith(SB)) return sbFetch(u, o);
    const especial = opc.rota ? await opc.rota(u, o) : undefined;
    if (especial) return especial;
    if (u === CANAL || u === DM || u === GESTORES) {
      const corpo = JSON.parse(o.body); const qual = { [CANAL]: 'canal', [DM]: 'dm', [GESTORES]: 'gestores' }[u];
      (qual === 'dm' ? m.dms : m[qual]).push({ ...corpo, quando: new Date().toISOString() });
      if (u === CANAL && opc.aoReceberCartao) await opc.aoReceberCartao(corpo);
      const r = opc[`${qual}Status`]; const st = (typeof r === 'function' ? r(corpo) : r) || 200;
      if (st === 'sem-resposta') throw Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });
      if (st === 'recusada') throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
      if (st === 'pendura') return new Promise((_, falha) => { if (o.signal) o.signal.addEventListener('abort', () => falha(o.signal.reason)); });
      return resp(st, '');
    }
    if (u.startsWith('https://api.clockwork.report/')) {
      const p = new URL(u).searchParams;
      m.cw.push({ de: p.get('starting_at'), ate: p.get('ending_at'), em: Date.now() });
      if (opc.cwMs) await espera(opc.cwMs);
      if (opc.cwStatus) return resp(opc.cwStatus, 'fora do ar');
      if (Number(p.get('offset')) > 0) return resp(200, []);
      return resp(200, (opc.worklogs || []).filter((w) => w.started.slice(0, 10) >= p.get('starting_at') && w.started.slice(0, 10) <= p.get('ending_at')));
    }
    if (u.includes('/rest/api/3/users/search')) {
      return resp(200, Object.entries(opc.pessoas || PESSOAS).map(([accountId, x]) => ({ accountId, accountType: 'atlassian', active: true, displayName: x.nome, emailAddress: x.email })));
    }
    if (u.endsWith('/rest/api/3/myself')) {   // o e-mail da credencial diz quem é
      const email = Buffer.from(String(o.headers.Authorization).replace(/^Basic /, ''), 'base64').toString().split(':')[0];
      const eu = Object.entries(opc.pessoas || PESSOAS).find(([, x]) => x.email === email);
      return eu ? resp(200, { accountId: eu[0], emailAddress: email, displayName: eu[1].nome, active: true }) : resp(401, {});
    }
    if (u.includes('approximate-count')) return resp(200, { count: 3 });
    if (u.includes('/rest/api/3/search')) return resp(200, { issues: [], total: 0 });
    m.fora.push(u);
    return resp(404, {});
  };
  console.log = (...a) => { m.logs.push(a.join(' ')); };
  if (opc.agora) mock.timers.enable({ apis: ['Date'], now: new Date(opc.agora) });

  m.relogio = (iso) => mock.timers.setTime(Date.parse(iso));
  m.linha = (id) => { const r = sb.rows.get(id); return r ? r.data : null; };
  m.estado = () => m.linha('teams_estado') || {};
  m.gravacoes = (id) => sb.chamadas.filter((c) => c.metodo !== 'GET' && (c.caminho.includes(id) || JSON.stringify(c.corpo || '').includes(`"id":"${id}"`)));
  /** { query, headers, metodo, corpo, arquivo:'teams'|'config', semSegredo } → { status, corpo } */
  m.chama = async ({ query = {}, headers = {}, metodo = 'GET', corpo, arquivo = 'teams', semSegredo } = {}) => {
    const { default: handler } = await import(`../api/${arquivo}.js`);
    const auth = opc.segredo && !semSegredo ? { authorization: `Bearer ${opc.segredo}` } : {};
    const req = { method: metodo, headers: { host: 'jirainsight.vercel.app', ...auth, ...headers }, query, body: corpo || {} };
    const res = { statusCode: 200, headersSent: false, cab: {}, setHeader(k, v) { this.cab[String(k).toLowerCase()] = v; }, getHeader(k) { return this.cab[String(k).toLowerCase()]; }, end(t) { this.texto = t; this.headersSent = true; } };
    await handler(req, res);
    return { status: res.statusCode, corpo: res.texto ? JSON.parse(res.texto) : null };
  };
  m.restaura = () => {
    if (opc.agora) mock.timers.reset();
    globalThis.fetch = antes.fetch; console.log = antes.log;
    Object.keys(process.env).forEach((k) => { if (!(k in antes.env)) delete process.env[k]; });
    Object.assign(process.env, antes.env);
  };
  return m;
}
/** Roda `fn(mundo)` e desfaz tudo no fim, passe ou não. */
export async function noMundo(opc, fn) {
  const m = criaMundo(opc);
  try { return await fn(m); } finally { m.restaura(); }
}

/** Cursores de um dia em que nada mais tem o que fazer (as fases respondem "em dia"). Quarta 09/12/2026. */
export const estadoEmDia = (extra) => ({
  ultimoEnvio: '2026-12-09', ultimaFotoDisc: '2026-12-08', discRetro: '2026-12-09', ultimaSincAjuda: '2026-12-09', ultimaFotoRentab: '2026-12-08', ultimaSincCustos: '2026-12-09',
  ultimaEscalaBloq: '2026-12-09', ultimoAlertaAgenda: '2026-12-09', ultimaFotoSemanal: '2026-12-07', ultimoEnvioSemanal: '2026-12-07', ultimaFotoKpi: '2026-12-09', ...(extra || {}),
});
