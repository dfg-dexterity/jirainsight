// Jira falso da 🧟 fila de triagem (R319): HTTP de verdade em porta livre, tickets em memória e registro ORDENADO de cada requisição. A busca
// INTERPRETA a JQL (só as formas que api/_lib/triagem.js e a lista de abertos usam): forma desconhecida = 400, como o Jira.
//   ticket = { key, project, tipo, sub, resumo, status, resp:{accountId, displayName}|null, seg, descr:ADF|null, labels[], criado, up, venc, pai,
//              mudou:[ISO em SP das mudanças de status], catDesde }
import http from 'node:http';

export const paragrafo = (t) => ({ type: 'paragraph', content: t ? [{ type: 'text', text: t }] : [] });
export const doc = (...ls) => ({ type: 'doc', version: 1, content: ls.map((l) => (typeof l === 'string' ? paragrafo(l) : l)) });
export const DESCR = doc('Entregar o relatório mensal com os indicadores combinados com o cliente.');

// Fluxos: status → categoria; transições por status de origem.
export const FLUXOS = {
  NOVO: {
    status: { 'A fazer': 'new', 'Em andamento': 'indeterminate', 'Em Validação': 'indeterminate', Concluído: 'done', Cancelado: 'done' },
    t: { 11: ['Iniciar', 'Em andamento'], 21: ['Enviar para validação', 'Em Validação'], 31: ['Aprovar', 'Concluído'], 51: ['Concluir sem validação', 'Concluído'], 101: ['Cancelar', 'Cancelado'] },
    saidas: { 'A fazer': [101, 11, 51], 'Em andamento': [101, 21, 51], 'Em Validação': [101, 31], Concluído: [], Cancelado: [] },
  },
  SEM_CONCLUIR: {
    status: { 'A fazer': 'new', 'Em andamento': 'indeterminate', Concluído: 'done', Cancelado: 'done' },
    t: { 11: ['Iniciar', 'Em andamento'], 101: ['Cancelar', 'Cancelado'] },
    saidas: { 'A fazer': [11, 101], 'Em andamento': [101], Concluído: [], Cancelado: [] },
  },
  SO_CONCLUIR: {
    status: { 'A fazer': 'new', Feito: 'done' }, t: { 41: ['Feito', 'Feito'] }, saidas: { 'A fazer': [41], Feito: [] },
  },
  // os dois casos reais em que "encerrado" não quer dizer "concluído" (conferidos no Jira): propostas e marketing
  PV: {
    status: { 'Em andamento': 'indeterminate', Ganha: 'done', Perdida: 'done' }, t: { 61: ['Fechar', 'Ganha'], 71: ['Fechar como perdida', 'Perdida'] }, saidas: { 'Em andamento': [61, 71], Ganha: [], Perdida: [] },
  },
  MKT: {
    status: { 'Em andamento': 'indeterminate', 'No ar': 'done' }, t: { 81: ['Publicar', 'No ar'] }, saidas: { 'Em andamento': [81], 'No ar': [] },
  },
};
export const transicoesDe = (fluxo, status) => (FLUXOS[fluxo].saidas[status] || []).map((id) => {
  const [nome, para] = FLUXOS[fluxo].t[id];
  return { id: String(id), name: nome, isAvailable: true, to: { name: para, statusCategory: { key: FLUXOS[fluxo].status[para] } } };
});

// ------------------------------------------------------------------------------------------------------------------ JQL
// "AAAA-MM-DD[ HH:MM]" no fuso de São Paulo → ms
const ms = (s) => Date.parse(s.length === 10 ? `${s}T00:00:00-03:00` : `${s.replace(' ', 'T')}:00-03:00`);
export function interpretaJql(jql) {
  const [filtro, ordem = ''] = jql.split(/\s+ORDER BY\s+/i);
  const toks = filtro.match(/"[^"]*"|[()!,]|!=|<=|>=|[<>=]|[^\s()",<>=!]+/g).reduce((l, t) => {   // junta "!" "=" → "!="
    if (t === '=' && l[l.length - 1] === '!') l[l.length - 1] = '!='; else l.push(t);
    return l;
  }, []);
  let i = 0;
  const ve = (n = 0) => String(toks[i + n] || '').toUpperCase();
  const come = (x) => { if (ve() !== x) throw new Error(`JQL: esperava ${x}, veio ${toks[i]} em ${jql}`); i += 1; };
  const val = () => { const t = toks[i]; i += 1; return String(t).replace(/^"|"$/g, ''); };
  const lista = () => { come('('); const l = [val()]; while (ve() === ',') { i += 1; l.push(val()); } come(')'); return l; };
  const ou = () => { const l = [e()]; while (ve() === 'OR') { i += 1; l.push(e()); } return (t) => l.some((f) => f(t)); };
  const e = () => { const l = [termo()]; while (ve() === 'AND') { i += 1; l.push(termo()); } return (t) => l.every((f) => f(t)); };
  const termo = () => {
    if (ve() === 'NOT') { i += 1; const f = termo(); return (t) => !f(t); }
    if (ve() === '(') { i += 1; const f = ou(); come(')'); return f; }
    const campo = val(); const op = ve(); i += 1;
    if (campo === 'status' && op === 'CHANGED') {
      const q = ve(); i += 1;
      if (q === 'AFTER') { const a = ms(val()); return (t) => t.mudou.some((x) => Date.parse(x) > a); }
      if (q === 'DURING') { const [a, b] = lista().map(ms); return (t) => t.mudou.some((x) => Date.parse(x) >= a && Date.parse(x) <= b); }
    }
    if (campo === 'statusCategory' && op === '!=') { const v = val(); if (v === 'Done') return (t) => t.cat !== 'done'; }
    if (campo === 'timespent' && op === '>') { const v = Number(val()); return (t) => t.seg > v; }
    if (campo === 'description' && op === 'IS') { come('EMPTY'); return (t) => !t.descr; }
    if (campo === 'assignee' && op === 'IS') { come('EMPTY'); return (t) => !t.resp; }
    if (campo === 'duedate' && op === 'IS') { come('EMPTY'); return (t) => !t.venc; }
    if (campo === 'duedate' && op === '<=') { const v = val(); return (t) => !!t.venc && t.venc <= v; }
    if (campo === 'created' && op === '<=') { const a = ms(val()); return (t) => Date.parse(t.criado) <= a; }
    if (campo === 'labels' && op === 'IS') { come('EMPTY'); return (t) => !t.labels.length; }
    if (campo === 'labels' && op === 'NOT') { come('IN'); const l = lista(); return (t) => t.labels.length > 0 && !t.labels.some((x) => l.includes(x)); }   // como no Jira: quem não tem rótulo NÃO entra
    if (campo === 'labels' && op === 'IN') { const l = lista(); return (t) => t.labels.some((x) => l.includes(x)); }
    if (campo === 'project' && op === 'IN') { const l = lista(); return (t) => l.includes(t.project); }
    if (campo === 'resolution' && op === 'IS') { come('NOT'); come('EMPTY'); return () => false; }
    if (campo === 'resolved' && op === '>=') { val(); return () => false; }
    if (campo === 'statusCategory' && op === '=') { const v = val(); return (t) => v === 'Done' && t.cat === 'done'; }
    throw new Error(`JQL desconhecida: ${campo} ${op} em ${jql}`);
  };
  const f = ou();
  if (i !== toks.length) throw new Error(`JQL: sobrou "${toks.slice(i).join(' ')}" em ${jql}`);
  return { f, ordem };
}

// ------------------------------------------------------------------------------------------------------------------ servidor
export async function criaJiraTriagem() {
  const estado = {
    tickets: new Map(), registro: [], projetos: {}, eu: { accountId: 'acc-gestor', emailAddress: 'gestor@exemplo.invalid', displayName: 'Gabi Gestora' },
    fluxo: 'NOVO', pagina: 0, intercepta: null, simultaneas: 0, pico: 0,
  };
  const issueDe = (t) => ({
    id: String(10000 + Number(t.key.split('-')[1])), key: t.key,
    fields: {
      summary: t.resumo, issuetype: { name: t.tipo, subtask: !!t.sub, hierarchyLevel: t.sub ? -1 : 0 },
      status: { name: t.status, statusCategory: { key: t.cat } }, project: { key: t.project, name: (estado.projetos[t.project] || {}).nome || t.project, projectCategory: (estado.projetos[t.project] || {}).categoria ? { name: estado.projetos[t.project].categoria } : undefined },
      assignee: t.resp, priority: { name: 'Média' }, timespent: t.seg || null, updated: t.up, created: t.criado, statuscategorychangedate: t.catDesde,
      duedate: t.venc || null, parent: t.pai ? { key: t.pai, fields: {} } : undefined, labels: [...t.labels], description: t.descr, timeoriginalestimate: null,
    },
  });
  const erro = (st, m) => [st, { errorMessages: [m] }];
  function rota(metodo, url, corpo) {
    const c = url.pathname;
    if (metodo === 'POST' && c === '/rest/api/3/search/jql') {
      let q; try { q = interpretaJql(corpo.jql); } catch (e) { return erro(400, e.message); }
      let l = [...estado.tickets.values()].filter(q.f);
      if (/^timespent DESC/i.test(q.ordem)) l = l.sort((a, b) => b.seg - a.seg);
      const n = Math.min(corpo.maxResults || 50, estado.pagina || 1000); const ini = Number(corpo.nextPageToken || 0);
      const pag = l.slice(ini, ini + n).map(issueDe).map((x) => ({ ...x, fields: Object.fromEntries(Object.entries(x.fields).filter(([k]) => !corpo.fields || corpo.fields.includes(k))) }));
      return [200, { issues: pag, isLast: ini + n >= l.length, ...(ini + n < l.length ? { nextPageToken: String(ini + n) } : {}) }];
    }
    if (metodo === 'POST' && c === '/rest/api/3/search/approximate-count') { try { return [200, { count: [...estado.tickets.values()].filter(interpretaJql(corpo.jql).f).length }]; } catch (e) { return erro(400, e.message); } }
    if (c === '/rest/api/3/myself') return [200, estado.eu];
    if (c === '/rest/api/3/field') return [200, []];
    let m = /^\/rest\/api\/3\/project\/([^/]+)$/.exec(c);
    if (m) { const p = estado.projetos[m[1]]; return p ? [200, { key: m[1], name: p.nome, ...(p.categoria ? { projectCategory: { name: p.categoria } } : {}) }] : erro(404, 'projeto'); }
    m = /^\/rest\/api\/3\/issue\/([^/]+)(\/.*)?$/.exec(c);
    const t = m && estado.tickets.get(decodeURIComponent(m[1]));
    if (!t) return erro(404, 'não existe');
    const resto = m[2] || ''; const fluxo = t.fluxo || estado.fluxo;
    if (resto === '' && metodo === 'GET') return [200, issueDe(t)];
    if (resto === '' && metodo === 'PUT') {
      for (const op of (corpo.update && corpo.update.labels) || []) {
        if (op.add && !t.labels.includes(op.add)) t.labels.push(op.add);
        if (op.remove) t.labels = t.labels.filter((x) => x !== op.remove);
      }
      return [204, null];
    }
    if (resto === '/assignee' && metodo === 'PUT') { t.resp = corpo.accountId ? { accountId: corpo.accountId, displayName: estado.pessoas ? estado.pessoas[corpo.accountId] : corpo.accountId } : null; return [204, null]; }
    if (resto === '/transitions' && metodo === 'GET') return [200, { transitions: transicoesDe(fluxo, t.status) }];
    if (resto === '/transitions' && metodo === 'POST') {
      const id = Number(corpo.transition.id);
      if (!(FLUXOS[fluxo].saidas[t.status] || []).includes(id)) return erro(400, 'transição indisponível');
      [, t.status] = FLUXOS[fluxo].t[id]; t.cat = FLUXOS[fluxo].status[t.status];
      return [204, null];
    }
    if (resto === '/comment' && metodo === 'POST') { t.comentarios.push(corpo); return [201, { id: String(t.comentarios.length) }]; }
    return erro(404, 'rota');
  }
  const servidor = http.createServer((req, res) => {
    let d = ''; req.setEncoding('utf8');
    req.on('data', (x) => { d += x; });
    req.on('end', async () => {
      const url = new URL(req.url, 'http://x'); const corpo = d ? JSON.parse(d) : undefined;
      estado.registro.push({ metodo: req.method, caminho: url.pathname, corpo, auth: req.headers.authorization || '' });
      estado.simultaneas += 1; estado.pico = Math.max(estado.pico, estado.simultaneas);
      // intercepta(metodo, caminho, corpo, segue) → [status, json, cabecalhos?] | 'cai' (derruba a conexão) | null (segue); `segue()` executa e devolve a resposta normal
      const segue = () => rota(req.method, url, corpo);
      const i = estado.intercepta ? await estado.intercepta(req.method, url.pathname, corpo, segue) : null;
      estado.simultaneas -= 1;
      if (i === 'cai') { req.socket.destroy(); return; }
      const [status, j, cab] = i || segue();
      res.writeHead(status, { 'Content-Type': 'application/json', ...(cab || {}) });
      res.end(j === null || status === 204 ? '' : (typeof j === 'string' ? j : JSON.stringify(j)));
    });
  });
  await new Promise((ok) => { servidor.listen(0, '127.0.0.1', ok); });
  return {
    estado, base: `http://127.0.0.1:${servidor.address().port}`,
    reinicia() { Object.assign(estado, { fluxo: 'NOVO', pagina: 0, intercepta: null, simultaneas: 0, pico: 0, projetos: {} }); estado.tickets.clear(); estado.registro.length = 0; },
    semeia(t) {
      const x = { tipo: 'Tarefa', resumo: `Ticket ${t.key}`, status: 'Em andamento', resp: { accountId: 'acc-ana', displayName: 'Ana Alves' }, seg: 3600, descr: DESCR, labels: [],
        criado: '2026-01-10T09:00:00.000-0300', up: '2026-12-24T09:00:00.000-0300', venc: '', mudou: [], comentarios: [], ...t };
      x.project = x.project || t.key.split('-')[0]; x.cat = x.cat || FLUXOS[x.fluxo || estado.fluxo].status[x.status] || 'indeterminate'; x.catDesde = x.catDesde || x.criado;
      estado.projetos[x.project] = estado.projetos[x.project] || { nome: `Projeto ${x.project}`, categoria: 'DEF | Dexterity - Escopo fechado' };
      estado.tickets.set(x.key, x); return x;
    },
    pedidos: (metodo, re) => estado.registro.filter((p) => p.metodo === metodo && (!re || re.test(p.caminho))),
    fecha: () => new Promise((ok) => { servidor.closeAllConnections(); servidor.close(ok); }),
  };
}
