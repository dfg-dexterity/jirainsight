// Mundo falso das ⏱ horas de reunião não realizada (R363): Supabase (linhas de config + jirainsight_convites) e Jira (worklogs com estado) por
// `globalThis.fetch`. Sem rede e sem depender do dia de hoje (relógio da lib em RELOGIO.t).
//   criaMundo() → m: sb (sb-falso), convites[], jira.wls[], jira.registro[] ({metodo, caminho, auth}), avisos[] (o que iria ao Teams/push)
//   m.jira.falha = (metodo, caminho, quem) => status | {status, corpo} | 'rede' | undefined   ·   m.sbFalha = (metodo, tabela, caminho) => true → 500
//   m.vistos(ids) → os `itens` do pedido de estorno como a lista os mostraria agora ({id, seg, hora})
//   m.chama(rota, corpo, quem) → {status, ...json}   (rota 'reunioes' | 'apontar', handler REAL; quem = e-mail)
import { createHash } from 'node:crypto';
import { criaSbFalso } from './sb-falso.mjs';

const SB = 'https://sb.falso'; const JIRA = 'https://jira.falso';
Object.assign(process.env, { SUPABASE_URL: SB, SUPABASE_ANON_KEY: 'k', JIRA_BASE_URL: JIRA, JIRA_EMAIL: 'svc@exemplo.invalid', JIRA_API_TOKEN: 'x', HUB_SEGREDO: 'segredo-de-teste' });
for (const v of ['TEAMS_DM_WEBHOOK_URL', 'TEAMS_WEBHOOK_URL', 'CLOCKWORK_ESCRITA', 'VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY']) delete process.env[v];

export const RELOGIO = { t: Date.parse('2026-12-14T15:00:00Z') };
export const DIA = '2026-12-12';
export const UID = `040000008200E00074C5B7101A82E008${'A'.repeat(12)}`;
export const PESSOAS = {
  'ana@dex.invalid': { accountId: 'acc:ana', displayName: 'Ana Souza' },
  'beto@dex.invalid': { accountId: 'acc:beto', displayName: 'Beto Lima' },
  'caio@dex.invalid': { accountId: 'acc:caio', displayName: 'Caio Dias' },
};
export const ANA = 'ana@dex.invalid'; export const BETO = 'beto@dex.invalid'; export const CAIO = 'caio@dex.invalid';
export const travaId = (u) => `agtk_${createHash('sha256').update(u).digest('hex').slice(0, 40)}`;
export const adf = (...pars) => ({ type: 'doc', version: 1, content: pars.map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })) });

const resp = (status, c) => ({ ok: status >= 200 && status < 300, status, headers: { get: () => null }, json: async () => { if (c === undefined) throw new SyntaxError('sem corpo'); return c; }, text: async () => (c === undefined ? '' : typeof c === 'string' ? c : JSON.stringify(c)) });

function tabelaConvites(rows) {
  const casa = (r, k, v) => (v.startsWith('eq.') ? String(r[k] ?? '') === v.slice(3) : v.startsWith('neq.') ? String(r[k] ?? '') !== v.slice(4)
    : v.startsWith('in.(') ? v.slice(4, -1).split(',').includes(String(r[k] ?? '')) : true);
  return (metodo, q, corpo) => {
    const alvo = rows.filter((r) => [...q.entries()].every(([k, v]) => ['select', 'order', 'limit'].includes(k) || casa(r, k, v)));
    if (metodo === 'PATCH') alvo.forEach((r) => Object.assign(r, corpo));
    if (metodo === 'POST') { [].concat(corpo).forEach((r, i) => rows.push({ id: `cv-${rows.length + i + 1}`, ...r })); return resp(201, []); }
    return resp(200, alvo.map((r) => ({ ...r })));
  };
}

export function criaMundo() {
  const sb = criaSbFalso({ base: SB }); const convites = []; const naTabela = tabelaConvites(convites);
  const m = { sb, convites, sbFalha: null, avisos: [], jira: { wls: [], registro: [], falha: null, issues: { 'COP-1': '9001', 'COP-2': '9002' }, seq: 500, pagina: 1000 } };
  const quemDe = (o) => { const [email, tok] = Buffer.from(String((o.headers || {}).Authorization || '').replace('Basic ', ''), 'base64').toString().split(':'); return { email, tok, p: tok === 'vencido' ? null : PESSOAS[email] }; };
  const jiraFetch = async (url, o) => {
    const u = new URL(url); const metodo = (o.method || 'GET').toUpperCase(); const caminho = u.pathname.replace('/rest/api/3', '') + u.search; const q = quemDe(o);
    const j = m.jira; j.registro.push({ metodo, caminho, quem: q.email, corpo: o.body ? JSON.parse(o.body) : null });
    await new Promise((r) => setImmediate(r));
    const f = j.falha && j.falha(metodo, caminho, q.email);
    if (f === 'rede') throw new TypeError('fetch failed');
    if (f) return typeof f === 'number' ? resp(f, { errorMessages: [`falha ${f}`] }) : resp(f.status, f.corpo);
    const servico = q.email === 'svc@exemplo.invalid';
    if (!q.p && !servico) return resp(401, 'Unauthorized');
    if (u.pathname.endsWith('/myself')) return resp(200, { ...q.p, emailAddress: q.email });
    const mm = /\/issue\/([^/?]+)(?:\/worklog(?:\/(\d+))?)?$/.exec(u.pathname);
    if (!mm) return resp(404, {});
    const [, k, id] = mm; const issueId = j.issues[k];
    if (!issueId) return resp(404, { errorMessages: ['Issue does not exist'] });
    if (!u.pathname.includes('/worklog')) return resp(200, { id: issueId, key: k, fields: { summary: 'x' } });
    if (id) {
      const w = j.wls.find((x) => x.id === id && x.issueId === issueId);
      if (!w) return resp(404, { errorMessages: ['Cannot find worklog'] });
      if (metodo === 'DELETE') { j.wls.splice(j.wls.indexOf(w), 1); return resp(204); }
      return resp(200, JSON.parse(JSON.stringify(w)));
    }
    if (metodo === 'POST') {
      const c = JSON.parse(o.body);
      const w = { id: String(++j.seq), issueId, author: { accountId: q.p.accountId, displayName: q.p.displayName }, started: c.started, created: new Date(RELOGIO.t).toISOString(), timeSpentSeconds: c.timeSpentSeconds, comment: c.comment, ...(c.visibility ? { visibility: c.visibility } : {}) };
      j.wls.push(w); return resp(201, JSON.parse(JSON.stringify(w)));
    }
    const de = Number(u.searchParams.get('startedAfter')) || -Infinity; const ate = Number(u.searchParams.get('startedBefore')) || Infinity;
    const lista = j.wls.filter((w) => { const t = Date.parse(w.started.replace(/(\d{2})(\d{2})$/, '$1:$2')); return w.issueId === issueId && (j.ignoraIntervalo || (t > de && t < ate)); });
    const ini = Number(u.searchParams.get('startAt')) || 0; const max = Math.min(j.pagina, Number(u.searchParams.get('maxResults')) || 50);
    return resp(200, { startAt: ini, maxResults: max, total: lista.length, worklogs: lista.slice(ini, ini + max) });
  };
  m.fetch = async (url, o = {}) => {
    const s = String(url);
    if (s.startsWith(JIRA)) return jiraFetch(s, o);
    if (!s.startsWith(SB)) return resp(404, {});
    const u = new URL(s); const metodo = (o.method || 'GET').toUpperCase(); const tabela = u.pathname.split('/').pop();
    if (m.sbFalha && m.sbFalha(metodo, tabela, u.search, o.body || '')) return resp(500, { message: 'falha simulada' });
    if (tabela === 'jirainsight_convites') return naTabela(metodo, u.searchParams, o.body ? JSON.parse(o.body) : null);
    // a higiene das travas antigas (updated_at=lt.) não é entendida pelo sb-falso, que apagaria tudo
    if (metodo === 'DELETE' && (u.searchParams.get('updated_at') || '').startsWith('lt.')) return resp(204, []);
    // o PostgREST aceita um objeto no POST; o sb-falso só lista
    if (metodo === 'POST' && o.body && !Array.isArray(JSON.parse(o.body))) return sb.fetch(url, { ...o, body: JSON.stringify([JSON.parse(o.body)]) });
    return sb.fetch(url, o);
  };
  m.chama = async (rota, corpo, quem = ANA, { token = 'tk', headers = {} } = {}) => {
    globalThis.fetch = m.fetch;
    const h = (await import(`../api/${rota}.js`)).default;
    const req = { method: 'POST', query: {}, headers: { host: 'hub.invalid', ...headers }, body: { ...(quem ? { email: quem, token } : {}), ...corpo } };
    const res = { headers: {}, statusCode: 0, body: '', setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(b) { this.body = b; } };
    await h(req, res);
    return { status: res.statusCode, ...(res.body ? JSON.parse(res.body) : {}) };
  };
  m.vistos = (ids) => [].concat(ids).map((id) => { const w = m.jira.wls.find((x) => x.id === String(id)); const t = w ? new Date(Date.parse(w.started.replace(/(\d{2})(\d{2})$/, '$1:$2')) - 3 * 3600000).toISOString() : ''; return { id: String(id), seg: w ? w.timeSpentSeconds : 3600, hora: w ? t.slice(11, 16) : '14:00' }; });
  m.dels = () => m.jira.registro.filter((r) => r.metodo === 'DELETE');
  m.linha = (email) => { const r = sb.rows.get(`aghr_${PESSOAS[email].accountId}`); return r ? r.data : null; };
  m.item = (email, uid = UID) => ((m.linha(email) || { itens: [] }).itens.find((i) => i.uid === uid)) || null;
  m.trava = (uid = UID) => (sb.rows.get(travaId(uid)) || {}).data;
  m.poeTrava = (extra = {}, uid = UID) => sb.poe(travaId(uid), { uid, titulo: 'Copel — Status', dia: DIA, org: { email: ANA, nome: 'Ana' }, estado: 'ok', k: 'COP-1',
    por: { acc: 'acc:ana', nome: 'Ana Souza' }, em: '2026-12-12T12:00:00.000Z', tok: '', canc: { acc: 'acc:ana', nome: 'Ana Souza', em: '2026-12-12T18:00:00.000Z', motivo: '' }, ...extra }, '2026-12-12T18:00:00.000Z');
  // worklog: quem (e-mail), hora em São Paulo, segundos, comentário
  m.poeWl = (id, quem, { hora = '14:00', dia = DIA, seg = 3600, com = 'Reunião: Copel — Status', k = 'COP-1', started } = {}) => {
    m.jira.wls.push({ id: String(id), issueId: m.jira.issues[k], author: { accountId: PESSOAS[quem].accountId, displayName: PESSOAS[quem].displayName }, started: started || `${dia}T${hora}:00.000-0300`, created: new Date(RELOGIO.t).toISOString(), timeSpentSeconds: seg, comment: com ? adf(com) : undefined });
  };
  m.poeConvite = (worklogId, quem, extra = {}) => convites.push({ id: `c${worklogId}`, issue: 'COP-1', inicio: DIA, status: 'confirmado', account_id: PESSOAS[quem].accountId, comentario: 'Reunião: Copel — Status', criado_por: 'acc:ana', worklog_id: String(worklogId), erro: '', ...extra });
  return m;
}

// `notifica` falso: registra o que iria a cada pessoa e responde como o Teams responderia.
export function ligaAvisos(m, deps, resposta = {}) {
  deps.agora = () => RELOGIO.t;
  deps.fetch = (...a) => m.fetch(...a);
  deps.notifica = async (pend, msgDe, o) => {
    pend.forEach((p) => m.avisos.push({ acc: p.accountId, tipo: o.tipo, ...msgDe(p), push: o.push(p) }));
    return { teams: { enviados: pend.length, total: pend.length, semEmail: [], falhas: [], falhasIds: [], ...resposta }, push: null };
  };
}
