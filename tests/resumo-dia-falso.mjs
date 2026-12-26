// Dados falsos do 📰 Resumo do dia (R317): seis pessoas, a quinta-feira 17/12/2026 às 17:42 e três projetos. Usados pelos testes puros, pelos do
// servidor e pela fixture da tela. Nada aqui é real.
export const DIA = '2026-12-17';
export const AGORA = Date.parse('2026-12-17T17:42:00-03:00');
export const PESSOAS = {
  'conta-ana': { nome: 'Ana Souza', email: 'ana@exemplo.invalid' }, 'conta-bru': { nome: 'Bruno Lima', email: 'bruno@exemplo.invalid' },
  'conta-cai': { nome: 'Caio Reis', email: 'caio@exemplo.invalid' }, 'conta-dav': { nome: 'Davi Melo', email: 'davi@exemplo.invalid' },
  'conta-eli': { nome: 'Elisa Prado', email: 'elisa@exemplo.invalid' }, 'conta-fab': { nome: 'Fábio Nunes', email: 'fabio@exemplo.invalid' },
};
export const cfg = (extra) => ({ metaGlobalH: 8, ocultos: [], gestores: ['conta-ana'], projGerentes: { ACME: ['conta-bru'], BETA: ['conta-bru'] },
  ausencias: [{ a: 'conta-fab', de: '2026-12-14', ate: '2026-12-18' }], ...(extra || {}) });

const wl = (a, k, h, d = DIA) => ({ a: `conta-${a}`, k, p: k.split('-')[0], s: Math.round(h * 3600), d: `${d}T09:00:00.000-0300`, t: 'Tarefa', f: 1, e: '' });
/** 22h15 no dia (Ana 8h, Bruno 8h15, Caio 6h); 14h30 delas em ACME e BETA. Davi apontou em ACME uma semana antes, Elisa só em COP. */
export const WORKLOGS = [
  wl('ana', 'BETA-19', 2.25), wl('ana', 'ACME-1', 3.75), wl('ana', 'COP-1', 2),
  wl('bru', 'ACME-52', 1), wl('bru', 'BETA-2', 1.5), wl('bru', 'COP-90', 1.5), wl('bru', 'COP-1', 4.25),
  wl('cai', 'ACME-52', 2), wl('cai', 'ACME-1', 4),
  wl('dav', 'ACME-1', 5, '2026-12-10'), wl('eli', 'COP-1', 5, '2026-12-10'),
];
const tk = (k, o) => ({ k, p: k.split('-')[0], t: `Atividade ${k}`, tipo: 'Tarefa', statCat: 'indeterminate', respId: 'conta-ana', resp: 'Ana Souza', venc: '2026-12-30', resolvido: '', ...o });
const sem = { respId: '', resp: '' };
/** Todos os tickets do Jira falso, como estão "agora". */
export const TICKETS = [
  tk('ACME-1'), tk('BETA-2'), tk('COP-1'),
  tk('ACME-52', { t: 'Ajuste do relatório de estoque', statCat: 'new', venc: '2026-12-14', ...sem }),
  tk('BETA-19', { t: 'Carga de saldos', statCat: 'done', resolvido: '2026-12-10', venc: '2026-12-09' }),
  tk('COP-90', { t: 'Dúvida sobre a NF de serviço', statCat: 'new', venc: '', ...sem }),
  tk('ACME-41', { venc: '2026-12-08', respId: 'conta-cai', resp: 'Caio Reis' }), tk('BETA-7', { venc: '2026-12-11' }),
  ...[61, 62, 63, 64, 65].map((n) => tk(`COP-${n}`, { venc: '2026-12-15' })), ...[66, 67, 68, 69].map((n) => tk(`COP-${n}`, { venc: '2026-12-16' })),
  tk('ACME-60', { venc: DIA }), tk('BETA-12', { venc: DIA }), tk('COP-88', { venc: DIA }),
  ...[91, 92, 93].map((n) => tk(`COP-${n}`, { venc: '', ...sem })),
];
export const abertos = () => TICKETS.filter((t) => t.statCat !== 'done' && ((t.venc && t.venc <= DIA) || !t.respId));
export const mapaTickets = () => Object.fromEntries(TICKETS.map((t) => [t.k, t]));

const bq = (id, nivel, prazo) => ({ id, st: 'aberto', nivel, prazo, texto: 'x', abertoEm: '2026-12-10T10:00:00Z', abertoDia: '2026-12-10', quem: null, hist: [] });
export const BLOQUEIOS = [
  { k: 'ACME-33', p: 'ACME', bloqueios: [bq('aaaa', 'crit', '2026-12-16')] }, { k: 'COP-70', p: 'COP', bloqueios: [bq('bbbb', 'imp', '2026-12-15')] },
  { k: 'COP-71', p: 'COP', bloqueios: [bq('cccc', 'imp', '2026-12-20')] }, { k: 'BETA-5', p: 'BETA', bloqueios: [bq('dddd', 'cien', '')] },
];
/** As leituras prontas para rdgMonta. */
export const leituras = (extra) => ({ cfg: cfg(), dia: DIA, hoje: DIA, projetos: [], agora: AGORA, pessoas: PESSOAS,
  horas: { worklogs: WORKLOGS, pessoas: PESSOAS, truncado: false }, abertos: { itens: abertos(), truncado: false },
  tickets: { mapa: mapaTickets(), truncado: false }, bloqueios: { itens: BLOQUEIOS, truncado: false }, ...(extra || {}) });
/** O ticket no formato da busca do Jira. */
export const issue = (t) => ({ key: t.k, fields: { summary: t.t, duedate: t.venc || null, assignee: t.respId ? { accountId: t.respId, displayName: t.resp } : null,
  status: { name: t.statCat, statusCategory: { key: t.statCat } }, project: { key: t.p }, issuetype: { name: t.tipo },
  resolutiondate: t.resolvido ? `${t.resolvido}T15:00:00.000-0300` : null } });

export const PAINEL = 'https://hub.exemplo.invalid';
export const TEXTO_TIME = `📰 Resumo do dia — qui 17/12 · time inteiro · lido às 17:42

⏱ Apontamento de hoje: 3 de 5 já apontaram · 22h15 de 40h (56%)
✅ Meta batida (2): Bruno 8h15 · Ana 8h
🟡 Parcial (1): Caio 6h de 8h
🔴 Ainda sem apontar (2): Davi · Elisa
⚪ Não cobrados hoje: 1

🚨 Alertas abertos agora
⏰ Vencidos: 12 — ACME-41 (Caio, 9d) · BETA-7 (Ana, 6d) · ACME-52 (sem responsável, 3d) · +9
📅 Vencem hoje: 3 — ACME-60 · BETA-12 · COP-88
👤 Sem responsável: 5 — ACME-52 · COP-90 · COP-91 · +2
🚧 Bloqueios abertos: 4 (1 crítico · 2 com prazo vencido) — ACME-33 🔴 · COP-70 ⏰

🕳 Receberam horas hoje e estão sem gestão: 3 tickets · 6h45
• ACME-52 Ajuste do relatório de estoque — 3h (Caio, Bruno) — A fazer · sem responsável · vencido há 3d
• BETA-19 Carga de saldos — 2h15 (Ana) — concluído em 10/12
• COP-90 Dúvida sobre a NF de serviço — 1h30 (Bruno) — A fazer · sem responsável · sem vencimento

Abrir no Hub: ${PAINEL}/?rdg=1`;
export const TEXTO_TIME_SEM_NOMES = `📰 Resumo do dia — qui 17/12 · time inteiro · lido às 17:42

⏱ Apontamento de hoje: 3 de 5 já apontaram · 22h15 de 40h (56%)
✅ 2 bateram a meta · 🟡 1 parcial · 🔴 2 ainda sem apontar
⚪ Não cobrados hoje: 1

🚨 Alertas abertos agora
⏰ Vencidos: 12 — ACME-41 (9d) · BETA-7 (6d) · ACME-52 (sem responsável, 3d) · +9
📅 Vencem hoje: 3 — ACME-60 · BETA-12 · COP-88
👤 Sem responsável: 5 — ACME-52 · COP-90 · COP-91 · +2
🚧 Bloqueios abertos: 4 (1 crítico · 2 com prazo vencido) — ACME-33 🔴 · COP-70 ⏰

🕳 Receberam horas hoje e estão sem gestão: 3 tickets · 6h45
• ACME-52 Ajuste do relatório de estoque — 3h — A fazer · sem responsável · vencido há 3d
• BETA-19 Carga de saldos — 2h15 — concluído em 10/12
• COP-90 Dúvida sobre a NF de serviço — 1h30 — A fazer · sem responsável · sem vencimento

Abrir no Hub: ${PAINEL}/?rdg=1`;
