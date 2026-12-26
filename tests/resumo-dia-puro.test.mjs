// 📰 Resumo do dia (R317) — cálculo, texto, cartão, assinatura e permissão (api/_lib/resumoDia.js). Relógio fixo, sem rede.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import * as rd from '../api/_lib/resumoDia.js';
import { botLinkAssina } from '../api/_lib/botLink.js';
import { DIA, AGORA, PESSOAS, WORKLOGS, TICKETS, BLOQUEIOS, PAINEL, TEXTO_TIME, TEXTO_TIME_SEM_NOMES, cfg, leituras, mapaTickets } from './resumo-dia-falso.mjs';

beforeEach(() => {
  rd.RDG_DEPS.agora = () => AGORA;
  delete process.env.HUB_SEGREDO; delete process.env.CRON_SECRET; process.env.TEAMS_BOT_SECRET = 'segredo-de-teste';
});
const nomes = (l) => l.map((x) => x.nome);
const apont = (o) => rd.rdgApont({ cfg: cfg(), pessoas: PESSOAS, autores: PESSOAS, dia: DIA, worklogs: WORKLOGS, projetos: [], ...o });
const monta = (o) => rd.rdgMonta(leituras(o));
const texto = (o, opc) => rd.rdgTexto(monta(o), { painel: PAINEL, ...opc });
const linha = (t, ini) => t.split('\n').find((l) => l.startsWith(ini));

// ---------------------------------------------------------------------------------------------------------------- A · quem apontou
test('A1 meta de cada pessoa: batida, parcial e sem apontar', () => {
  const a = apont({ cfg: cfg({ metasPessoa: { 'conta-ana': 9 } }) });
  assert.deepEqual([nomes(a.ok), nomes(a.parcial), nomes(a.vazio)], [['Bruno'], ['Ana', 'Caio'], ['Davi', 'Elisa']]);
  assert.deepEqual([a.cobrados, a.apontaram, a.seg, a.metaSeg], [5, 3, 80100, 41 * 3600]);
});
test('A2 ausente e fora da vigência saem dos cobrados e só contam em folga', () => {
  const a = apont({ cfg: cfg({ vigencias: { 'conta-eli': { fim: '2026-12-16' } } }) });
  assert.deepEqual([a.cobrados, a.folga, nomes(a.vazio)], [4, 2, ['Davi']]);
});
test('A3 oculto some (nem cobrado, nem folga) e meta 0 não é cobrada', () => {
  const a = apont({ cfg: cfg({ ocultos: [{ a: 'conta-dav', nome: 'Davi' }], metasPessoa: { 'conta-eli': 0 } }) });
  assert.deepEqual([a.cobrados, a.folga, a.vazio], [3, 2, []]);
});
test('A4 config sem meta global vale 8h (como no painel), não "ninguém é cobrado"', () => {
  const c = cfg(); delete c.metaGlobalH;
  assert.equal(apont({ cfg: c }).metaSeg, 40 * 3600);
});
test('A5 dia não útil: ninguém cobrado, e as horas lançadas aparecem em extra', () => {
  const sab = '2026-12-19';
  const a = apont({ dia: sab, worklogs: [{ a: 'conta-ana', p: 'ACME', k: 'ACME-1', s: 10800, d: `${sab}T10:00:00-03:00` }] });
  assert.deepEqual([a.cobrados, a.folga, a.extra], [0, 0, [{ nome: 'Ana', seg: 10800 }]]);
});
test('A6 recorte: só cobra quem apontou nos projetos em 14 dias; "apontou" olha qualquer projeto; as horas são só as dos projetos', () => {
  const a = apont({ projetos: ['ACME', 'BETA'] });
  assert.deepEqual([a.base, a.cobrados, a.apontaram, nomes(a.vazio), a.folga], ['proj14', 4, 3, ['Davi'], 0]);
  assert.deepEqual(a.proj, { seg: 52200, pessoas: [{ nome: 'Ana', seg: 21600 }, { nome: 'Caio', seg: 21600 }, { nome: 'Bruno', seg: 9000 }] });
  const soCop = apont({ projetos: ['COP'] });
  assert.deepEqual([nomes(soCop.ok), nomes(soCop.vazio)], [['Bruno', 'Ana'], ['Elisa']]);
});
test('A7 recorte: apontamento de 14 dias atrás ou mais não torna ninguém "pessoa do projeto"', () => {
  const w = (d) => [{ a: 'conta-dav', p: 'ACME', k: 'ACME-1', s: 3600, d }];
  assert.equal(apont({ projetos: ['ACME'], worklogs: w('2026-12-04') }).cobrados, 1);
  assert.equal(apont({ projetos: ['ACME'], worklogs: w('2026-12-03') }).cobrados, 0);
});
test('A8 homônimo de primeiro nome ganha a inicial do sobrenome (e o nome inteiro se ainda empatar)', () => {
  const f = rd.rdgNomeador(['Ana Souza', 'Ana Lima', 'Bruno Sá', 'Bruno Silva', 'Caio Reis']);
  assert.deepEqual(['Ana Souza', 'Ana Lima', 'Bruno Sá', 'Caio Reis'].map(f), ['Ana S.', 'Ana L.', 'Bruno Sá', 'Caio']);
});
test('A9 conta sem nome no Jira (nome = accountId) e nome que é um e-mail não saem no resumo', () => {
  const ps = { ...PESSOAS, '712020:abc': { nome: '712020:abc', email: '' }, 'conta-mail': { nome: 'gil.dias@exemplo.invalid', email: '' } };
  const t = JSON.stringify(monta({ pessoas: ps }));
  assert.ok(!t.includes('712020') && !t.includes('exemplo.invalid') && t.includes('sem nome') && t.includes('gil.dias'));
});

test('A10 em dia útil, as horas de quem não é cobrado vão para extra e uma linha do ⏱; o total segue só o dos cobrados', () => {
  const w = (a, h) => ({ a, k: 'ACME-1', p: 'ACME', s: h * 3600, d: DIA }); const horas = (...l) => ({ worklogs: [...WORKLOGS, ...l], pessoas: { ...PESSOAS, zeca: { nome: 'Zeca Dias' } } });
  const casos = [
    ['férias', {}, w('conta-fab', 5), 'Fábio'], ['conta fora do elenco', {}, w('zeca', 5), 'Zeca'],
    ['oculto', { ocultos: [{ a: 'conta-dav' }] }, w('conta-dav', 5), 'Davi'], ['meta 0', { metasPessoa: { 'conta-dav': 0 } }, w('conta-dav', 5), 'Davi'],
    ['fora da vigência', { vigencias: { 'conta-dav': { fim: '2026-12-01' } } }, w('conta-dav', 5), 'Davi'],
  ];
  for (const [rot, c, l, quem] of casos) {
    const o = { cfg: cfg(c), horas: horas(l) }; const r = monta(o);
    assert.deepEqual([r.apont.extra, r.apont.seg], [[{ nome: quem, seg: 18000 }], 80100], rot);
    const linhas = texto(o).split('\n\n')[1].split('\n');
    assert.ok(linhas.includes(`➕ Mais 5h lançadas por quem não é cobrado hoje (${quem})`) && linhas[0].includes('22h15 de '), `${rot}: ${linhas.join(' / ')}`);
    assert.ok(texto(o, { nomes: false }).split('\n').includes('➕ Mais 5h lançadas por quem não é cobrado hoje'), rot);
  }
  assert.ok(!texto().includes('➕'));
});
test('A11 no recorte as horas dos projetos já somam todo mundo: a linha diz quanto é de quem não é cobrado', () => {
  const o = { projetos: ['ACME', 'BETA'], horas: { worklogs: [...WORKLOGS, { a: 'conta-fab', k: 'ACME-1', p: 'ACME', s: 18000, d: DIA }, { a: 'conta-fab', k: 'COP-1', p: 'COP', s: 3600, d: DIA }], pessoas: PESSOAS } };
  const l = texto(o).split('\n'); assert.ok(l.includes('⏱ Horas de hoje nos projetos: 19h30 — Ana 6h · Caio 6h · Fábio 5h · Bruno 2h30') && l.includes('➕ Nessas horas, 5h são de quem não é cobrado hoje (Fábio)'), l.slice(2, 7).join(' / '));
  const so = texto({ pessoas: { 'conta-fab': PESSOAS['conta-fab'] }, horas: { worklogs: [{ a: 'conta-fab', k: 'ACME-1', p: 'ACME', s: 18000, d: DIA }], pessoas: PESSOAS } });
  assert.ok(so.includes('⏱ Ninguém é cobrado neste recorte hoje.\n➕ 5h lançadas por quem não é cobrado hoje (Fábio)'), so);
});

// ---------------------------------------------------------------------------------------------------------------- B · alertas
const iss = (k, venc, respId = 'x', resp = 'Ana Souza') => ({ k, p: k.split('-')[0], venc, respId, resp });
test('B1 vencido, vence hoje e sem responsável; amanhã não é alerta', () => {
  const a = rd.rdgAlertas({ hoje: DIA, issues: [iss('A-1', '2026-12-16'), iss('A-2', DIA), iss('A-3', '2026-12-18'), iss('A-4', '', '')] });
  assert.deepEqual([a.vencidos.itens, a.hoje.itens, a.semResp.itens], [[{ k: 'A-1', resp: 'Ana', dias: 1 }], [{ k: 'A-2' }], [{ k: 'A-4' }]]);
});
test('B2 o recorte filtra mesmo que a busca traga ticket de outro projeto', () => {
  const a = rd.rdgAlertas({ hoje: DIA, projetos: ['A'], issues: [iss('A-1', '2026-12-01'), iss('B-1', '2026-12-01')] });
  assert.equal(a.vencidos.n, 1);
});
test('B3 mais atrasado primeiro, no máximo 3 chaves e o n de verdade', () => {
  const a = rd.rdgAlertas({ hoje: DIA, issues: [10, 2, 9, 4, 7].map((n) => iss(`A-${n}`, `2026-12-${String(n).padStart(2, '0')}`)) });
  assert.deepEqual([a.vencidos.n, a.vencidos.itens.map((x) => x.k)], [5, ['A-2', 'A-4', 'A-7']]);
});
test('B4 bloqueios: abertos, críticos e vencidos; ilegível e impedimento sem registro contam e mostram a chave com a explicação', () => {
  const r = rd.rdgBloqueios({ hoje: DIA, itens: [...BLOQUEIOS, { k: 'X-1', p: 'X', bloqueios: [], ilegivel: 'erro' }, { k: 'X-2', p: 'X', bloqueios: [], semRegistro: true }, { k: 'X-3', p: 'X', bloqueios: [] }] });
  assert.deepEqual([r.n, r.crit, r.vencidos], [6, 1, 2]);
  assert.deepEqual(r.itens, [{ k: 'ACME-33', nivel: 'crit', vencido: true }, { k: 'COP-70', nivel: 'imp', vencido: true }, { k: 'X-1', nivel: '', vencido: false }]);
  assert.equal(rd.rdgBloqueios({ hoje: DIA, projetos: ['COP'], itens: BLOQUEIOS }).n, 2);
  const l = (it) => linha(texto({ bloqueios: { itens: [it] } }), '🚧');
  assert.equal(l({ k: 'X-2', p: 'X', bloqueios: [], semRegistro: true }), '🚧 Bloqueios abertos: 1 — X-2 (sem detalhes registrados)');
  assert.equal(l({ k: 'X-2', p: 'X', bloqueios: [], semRegistro: true, ilegivel: 'sem-evento' }), '🚧 Bloqueios abertos: 1 — X-2 (sem detalhes registrados)');
  assert.equal(l({ k: 'X-1', p: 'X', bloqueios: [], ilegivel: 'erro' }), '🚧 Bloqueios abertos: 1 — X-1 (não consegui ler)');
});

// ---------------------------------------------------------------------------------------------------------------- C · sem gestão
const sg = (t, w = [{}], extra = {}) => rd.rdgSemGestao({ dia: DIA, nome: (a) => a, tickets: t ? { 'A-1': { k: 'A-1', t: 'Título', tipo: 'Tarefa', statCat: 'indeterminate', respId: 'x', venc: '2026-12-30', resolvido: '', ...t } } : {},
  worklogs: w.map((x) => ({ a: 'ana', k: 'A-1', p: 'A', s: 3600, d: DIA, ...x })), ...extra });
const motivos = (t) => { const r = sg(t); return r.n ? r.itens[0].motivos : []; };
test('C1 cada motivo sozinho qualifica, e "sem vencimento" sozinho não', () => {
  assert.deepEqual(motivos({ statCat: 'new' }), ['afazer']);
  assert.deepEqual(motivos({ respId: '' }), ['semresp']);
  assert.deepEqual(motivos({ statCat: 'done', resolvido: '2026-12-16' }), ['concluido']);
  assert.deepEqual(motivos({ venc: '2026-12-16' }), ['vencido']);
  assert.deepEqual(motivos({ venc: '' }), []);
  assert.deepEqual(motivos({ venc: '', statCat: 'new' }), ['afazer', 'semdata']);
});
test('C2 concluído no próprio dia não qualifica, nem o que vence no próprio dia; concluído sem data nenhuma qualifica e diz isso', () => {
  assert.deepEqual(motivos({ statCat: 'done', resolvido: DIA, respId: '', venc: '2026-12-01' }), []);
  assert.deepEqual(motivos({ statCat: 'done', resolvido: '' }), ['concluido']);
  const m = mapaTickets(); m['BETA-19'] = { ...m['BETA-19'], resolvido: '' };
  assert.ok(texto({ tickets: { mapa: m } }).includes('• BETA-19 Carga de saldos — 2h15 (Ana) — concluído, sem data'));
  assert.deepEqual(motivos({ venc: DIA }), []);
});
test('C3 épico e história em "A fazer" não qualificam por isso', () => {
  assert.deepEqual(motivos({ statCat: 'new', tipo: 'Épico' }), []);
  assert.deepEqual(motivos({ statCat: 'new', tipo: 'História', respId: '' }), ['semresp']);
});
test('C4 junta por ticket, soma por pessoa e só conta o dia', () => {
  const r = sg({ statCat: 'new' }, [{ s: 1800 }, { a: 'bia', s: 7200 }, { s: 1800 }, { a: 'caio', d: '2026-12-16' }]);
  assert.deepEqual([r.n, r.seg, r.total, r.itens[0].quem], [1, 10800, 1, ['bia', 'ana']]);
});
test('C5 ticket que a busca não devolveu vai para semLeitura, nunca para "em ordem"', () => {
  assert.deepEqual([sg(null).n, sg(null).semLeitura, sg(null).total], [0, 1, 1]);
});
test('C6 ordem por horas, teto de 8 linhas com o n de verdade', () => {
  const ks = Array.from({ length: 11 }, (_, i) => `A-${i + 1}`);
  const r = rd.rdgSemGestao({ dia: DIA, tickets: Object.fromEntries(ks.map((k) => [k, { k, t: k, statCat: 'new', respId: 'x', venc: '' }])), worklogs: ks.map((k, i) => ({ a: 'x', k, s: 600 * (1 + (i % 5)), d: DIA })) });
  assert.deepEqual([r.n, r.itens.length, r.itens[0].k, r.itens[1].k], [11, 8, 'A-5', 'A-10']);
});
test('C7 título: marcação, HTML, e-mail, valor e quebra de linha saem; corte de 60 sem partir emoji', () => {
  const t = sg({ statCat: 'new', t: '**Nota** _de_ [fulano@cliente.com.br](http://x) `R$ 12.000,00`\n<img src=x> @todos' }).itens[0].t;
  assert.equal(t, 'Nota de (e-mail)(http://x) (valor) ‹img src=x› todos');
  const longo = sg({ statCat: 'new', t: `${'a'.repeat(58)}👨‍👩‍👧‍👦👨‍👩‍👧‍👦` }).itens[0].t;
  assert.equal(longo, `${'a'.repeat(58)}👨‍👩‍👧‍👦👨‍👩‍👧‍👦`);
  assert.equal(sg({ statCat: 'new', t: `${'a'.repeat(58)}👨‍👩‍👧‍👦👨‍👩‍👧‍👦b` }).itens[0].t, `${'a'.repeat(58)}👨‍👩‍👧‍👦…`);
});

// ---------------------------------------------------------------------------------------------------------------- D · texto
test('D1 time inteiro, com e sem nomes: o texto exato', () => {
  assert.equal(texto(), TEXTO_TIME);
  assert.equal(texto({}, { nomes: false }), TEXTO_TIME_SEM_NOMES);
});
test('D2 recorte por projetos: o texto exato do 1º bloco e do link', () => {
  const t = texto({ projetos: ['ACME', 'BETA'] });
  assert.ok(t.startsWith(`📰 Resumo do dia — qui 17/12 · ACME · BETA · lido às 17:42

⏱ Horas de hoje nos projetos: 14h30 — Ana 6h · Caio 6h · Bruno 2h30
👥 Pessoas dos projetos (apontaram neles nos últimos 14 dias): 3 de 4 já apontaram hoje
🔴 Ainda sem apontar hoje (em qualquer projeto): Davi

🚨 Alertas abertos agora
⏰ Vencidos: 3 — ACME-41 (Caio, 9d) · BETA-7 (Ana, 6d) · ACME-52 (sem responsável, 3d)`), t);
  assert.ok(t.endsWith(`${PAINEL}/?rdg=1&rdgp=ACME,BETA`) && !t.includes('COP-'));
  const s = texto({ projetos: ['ACME', 'BETA'] }, { nomes: false });
  assert.ok(s.includes('⏱ Horas de hoje nos projetos: 14h30\n') && s.includes('🔴 1 ainda sem apontar hoje (em qualquer projeto)'), s);
  assert.ok(texto({ projetos: ['ACME'] }).includes('👥 Pessoas do projeto (apontaram nele nos últimos 14 dias): 3 de 4 já apontaram hoje'));
});
test('D3 leitura que falhou vira a frase de falha, nunca 0', () => {
  const casos = [
    ['horas', '⏱ ⚠ Não consegui ler as horas agora — este bloco ficou de fora.'], ['pessoas', '⏱ ⚠ Não consegui ler as horas agora — este bloco ficou de fora.'],
    ['abertos', '🚨 ⚠ Não consegui ler os tickets agora — este bloco ficou de fora.'], ['bloqueios', '🚧 ⚠ Não consegui ler os bloqueios agora.'],
    ['tickets', '🕳 ⚠ Não consegui conferir os tickets que receberam horas.'], ['horas', '🕳 ⚠ Não consegui conferir os tickets que receberam horas.'],
  ];
  casos.forEach(([k, frase]) => assert.ok(texto({ [k]: null }).split('\n').includes(frase), k));
  assert.deepEqual(monta({ horas: null, abertos: null, bloqueios: null, tickets: null }).falhas, ['horas', 'tickets', 'bloqueios', 'semgestao']);
  const tudo = texto({ horas: null, abertos: null, bloqueios: null, tickets: null });
  assert.ok(!/\b0\b|Nenhum|Todo/.test(tudo), tudo);
});
test('D4 nada a dizer: sem alertas, tudo em ordem, todo mundo apontou', () => {
  const vazio = { itens: [], truncado: false };
  const todos = [...WORKLOGS, { a: 'conta-dav', k: 'COP-1', p: 'COP', s: 3600, d: DIA }, { a: 'conta-eli', k: 'COP-1', p: 'COP', s: 3600, d: DIA }];
  const ok = Object.fromEntries(Object.keys(mapaTickets()).map((k) => [k, { k, t: k, statCat: 'indeterminate', respId: 'x', venc: '' }]));
  const t = texto({ abertos: vazio, bloqueios: vazio, tickets: { mapa: ok }, horas: { worklogs: todos, pessoas: PESSOAS } });
  ['🚨 Nenhum alerta aberto agora. 🎉', '✅ Todo mundo que é cobrado hoje já lançou alguma hora.', '🕳 Todo ticket que recebeu horas hoje tem responsável, status e prazo em ordem.']
    .forEach((l) => assert.ok(t.split('\n').includes(l), l));
  const semB = texto({ abertos: vazio, bloqueios: null });
  assert.ok(!semB.includes('Nenhum alerta') && semB.includes('⏰ Nenhum ticket vencido, vencendo hoje ou sem responsável.') && semB.includes('🚧 ⚠'));
});
test('D5 ninguém lançou horas; ticket sem leitura não vira "em ordem"', () => {
  assert.ok(texto({ horas: { worklogs: [], pessoas: {} } }).includes('🕳 Nenhum ticket recebeu horas hoje.'));
  const { 'ACME-52': _a, 'BETA-19': _b, 'COP-90': _c, ...resto } = mapaTickets();
  assert.ok(texto({ tickets: { mapa: resto } }).includes('🕳 Nenhum ticket sem gestão entre os que receberam horas hoje · 3 tickets não puderam ser lidos'));
  const { 'COP-90': _d, ...sem1 } = mapaTickets();
  assert.ok(linha(texto({ tickets: { mapa: sem1 } }), '🕳').endsWith('2 tickets · 5h15 · 1 ticket não pôde ser lido'));
});
test('D6 leitura cortada pelo teto diz "contagem parcial" na linha', () => {
  const t = texto({ abertos: { itens: TICKETS.filter((x) => x.venc && x.venc < DIA), truncado: true }, horas: { worklogs: WORKLOGS, pessoas: PESSOAS, truncado: true }, bloqueios: { itens: BLOQUEIOS, truncado: true } });
  ['⏱', '⏰', '🚧', '🕳'].forEach((i) => assert.ok(linha(t, i).endsWith(' (contagem parcial)'), linha(t, i)));
});
test('D7 último dia útil: "hoje" vira a data, e os alertas seguem "agora"', () => {
  const t = texto({ dia: '2026-12-10' });
  assert.ok(t.startsWith('📰 Resumo do dia — qui 10/12 · time inteiro · lido em 17/12 às 17:42'), t);
  assert.ok(t.includes('⏱ Apontamento de 10/12: 2 de 6 já apontaram · 10h de 48h (21%)') && t.includes('em 10/12') && t.includes('🚨 Alertas abertos agora\n⏰ Vencidos: 12'));
  assert.ok(!/hoje/.test(t.replace('📅 Vencem hoje', '')), t);
});
test('D8 dia não útil e recorte em que ninguém é cobrado', () => {
  const sab = { dia: '2026-12-19', hoje: '2026-12-19', agora: Date.parse('2026-12-19T10:00:00-03:00') };
  assert.ok(texto(sab).includes('⏱ sáb 19/12 não é dia útil — ninguém é cobrado.\n'));
  const horas = { worklogs: [{ a: 'conta-ana', p: 'ACME', k: 'ACME-1', s: 10800, d: '2026-12-19' }], pessoas: PESSOAS };
  assert.ok(texto({ ...sab, horas }).includes('ninguém é cobrado. Lançadas mesmo assim: 3h (Ana).'));
  assert.ok(texto({ ...sab, horas }, { nomes: false }).includes('Lançadas mesmo assim: 3h.'));
  assert.ok(texto({ projetos: ['ZZZ'] }).includes('⏱ Horas de hoje no projeto: nenhuma\n👥 Ninguém é cobrado neste recorte hoje.'));
  assert.ok(texto({ pessoas: { 'conta-fab': PESSOAS['conta-fab'] } }).includes('\n⏱ Ninguém é cobrado neste recorte hoje.\n'));
});
test('D9 nenhum R$, @, e-mail ou accountId em nenhuma saída, com dados de fora hostis', () => {
  const ruim = { ...mapaTickets(), 'ACME-52': { ...mapaTickets()['ACME-52'], t: 'R$ 5.000 @Davi fulano@x.com conta' } };
  const r = monta({ tickets: { mapa: ruim }, pessoas: { ...PESSOAS, 'conta-dav': { nome: '@Davi *Melo*', email: 'davi@exemplo.invalid' } } });
  const tudo = [true, false].map((nomes) => rd.rdgTexto(r, { nomes, painel: PAINEL }) + JSON.stringify(rd.rdgCartao(r, { nomes, painel: PAINEL }))).join('\n') + JSON.stringify(r);
  assert.ok(!/R\$|@|conta-/.test(tudo), tudo.match(/.{0,30}(R\$|@|conta-).{0,30}/));
});
test('D10 mais de 12 nomes: corta e diz quantos faltam', () => {
  const ps = Object.fromEntries(Array.from({ length: 15 }, (_, i) => [`c${i}`, { nome: `P${String(i).padStart(2, '0')} X` }]));
  assert.ok(linha(texto({ pessoas: ps, horas: { worklogs: [], pessoas: {} } }), '🔴').endsWith('P11 · … e mais 3'));
});

// ---------------------------------------------------------------------------------------------------------------- E · cartão
const conteudo = (c) => c.attachments[0].content;
test('E1 Adaptive Card 1.4 com um bloco por seção e o botão do Hub', () => {
  const c = rd.rdgCartao(monta(), { painel: PAINEL });
  assert.deepEqual([c.type, c.attachments[0].contentType, conteudo(c).type, conteudo(c).version], ['message', 'application/vnd.microsoft.card.adaptive', 'AdaptiveCard', '1.4']);
  assert.deepEqual(conteudo(c).body.map((b) => [b.type, [...b.text][0]]), [['TextBlock', '📰'], ['TextBlock', '⏱'], ['TextBlock', '🚨'], ['TextBlock', '🕳']]);
  assert.deepEqual(conteudo(c).actions, [{ type: 'Action.OpenUrl', title: 'Abrir no Hub', url: `${PAINEL}/?rdg=1` }]);
});
test('E2 o cartão diz as mesmas linhas do texto', () => {
  [true, false].forEach((nomes) => {
    const c = conteudo(rd.rdgCartao(monta(), { nomes, painel: PAINEL })).body.flatMap((b) => b.text.split('\n\n'));
    assert.deepEqual(c, texto({}, { nomes }).split('\n').filter(Boolean).slice(0, -1));
  });
});
test('E3 sem nomes: nenhum nome de pessoa em lugar nenhum, no time e no recorte', () => {
  assert.equal(rd.RDG_NOMES.time, false);
  [[], ['ACME', 'BETA']].forEach((projetos) => {
    const r = monta({ projetos });
    const t = rd.rdgTexto(r, { nomes: false, painel: PAINEL }) + JSON.stringify(rd.rdgCartao(r, { nomes: false, painel: PAINEL }));
    Object.values(PESSOAS).forEach((p) => assert.ok(!t.includes(p.nome.split(' ')[0]), p.nome));
  });
});

test('E4 canal do time: título de ticket não sai (pode trazer nome de pessoa)', () => {
  const m = mapaTickets(); m['COP-90'] = { ...m['COP-90'], t: 'Reunião 1:1 com Davi Melo' };
  const r = monta({ tickets: { mapa: m } }); const t = rd.rdgTexto(r, { nomes: false, painel: PAINEL });
  assert.ok(t.includes('• COP-90 — 1h30 — A fazer') && !/Davi|Reunião|estoque/.test(t + JSON.stringify(rd.rdgCartao(r, { nomes: false, painel: PAINEL }))), t);
  assert.ok(rd.rdgTexto(r, { painel: PAINEL }).includes('• COP-90 Reunião 1:1 com Davi Melo — 1h30'));
});
test('E5 o botão do resumo do último dia útil abre o último dia útil', () => {
  assert.equal(conteudo(rd.rdgCartao(monta({ dia: '2026-12-16' }), { painel: PAINEL })).actions[0].url, `${PAINEL}/?rdg=1&rdgd=ant`);
  assert.ok(texto({ dia: '2026-12-16', projetos: ['ACME'] }).endsWith('/?rdg=1&rdgp=ACME&rdgd=ant'));
});

// ---------------------------------------------------------------------------------------------------------------- F · assinatura
const opc = { painel: PAINEL };
test('F1 confere o que assinou, mesmo com as chaves noutra ordem e depois de ir e voltar em JSON', () => {
  const r = monta(); const { sel, expira } = rd.rdgAssina(r, opc);
  assert.equal(expira, new Date(AGORA + rd.RDG_SEL_TTL_MS).toISOString());
  const trocado = JSON.parse(JSON.stringify(Object.fromEntries(Object.entries(r).reverse())));
  assert.deepEqual([rd.rdgConfere(r, sel, opc), rd.rdgConfere(trocado, sel, opc)], [{ ok: true }, { ok: true }]);
});
test('F2 qualquer mudança no resumo, no endereço ou na validade quebra a assinatura', () => {
  const r = monta(); const { sel } = rd.rdgAssina(r, opc); const nao = { ok: false, motivo: 'assinatura' };
  const outro = structuredClone(r); outro.apont.vazio[0].nome = 'Gil';
  const [mac, exp] = sel.split('.');
  assert.deepEqual(rd.rdgConfere(outro, sel, opc), nao);
  assert.deepEqual(rd.rdgConfere(r, sel, { painel: 'https://outro.invalid' }), nao);
  assert.deepEqual(rd.rdgConfere(r, `${mac}.${Number(exp) + 60000}`, opc), nao);
  [null, '', 'x', {}, `${mac}.`, `a.${exp}`].forEach((s) => assert.deepEqual(rd.rdgConfere(r, s, opc), nao));
  [null, 'texto', {}, { recorte: {} }, []].forEach((x) => assert.deepEqual(rd.rdgConfere(x, sel, opc), nao));
});
test('F3 passou de 20 minutos = vencido (e só vence o que conferiu)', () => {
  const r = monta(); const { sel } = rd.rdgAssina(r, opc);
  rd.RDG_DEPS.agora = () => AGORA + rd.RDG_SEL_TTL_MS;
  assert.deepEqual(rd.rdgConfere(r, sel, opc), { ok: false, motivo: 'vencido' });
  assert.equal(rd.rdgConfere({ ...r, hora: '00:00' }, sel, opc).motivo, 'assinatura');
});
test('F4 sem segredo no servidor: selo vazio e nada confere', () => {
  const { sel } = rd.rdgAssina(monta(), opc);
  delete process.env.TEAMS_BOT_SECRET;
  assert.deepEqual(rd.rdgAssina(monta(), opc), { sel: '', expira: '' });
  assert.deepEqual(rd.rdgConfere(monta(), sel, opc), { ok: false, motivo: 'sem-chave' });
});
test('F5 um token do link do bot não serve de selo', () => {
  assert.equal(rd.rdgConfere(monta(), botLinkAssina({ t: 'cv', id: 'x', a: 'y' }), opc).motivo, 'assinatura');
});

// ---------------------------------------------------------------------------------------------------------------- G · destinos
const ENV = { TEAMS_DM_WEBHOOK_URL: 'https://dm.invalid', TEAMS_WEBHOOK_URL: 'https://time.invalid', TEAMS_GESTORES_WEBHOOK_URL: 'https://gestores.invalid' };
const quem = (a) => ({ accountId: `conta-${a}`, email: PESSOAS[`conta-${a}`].email, nome: PESSOAS[`conta-${a}`].nome });
const podem = (a, projetos, extra) => rd.rdgDestinos({ cfg: cfg(), quem: quem(a), resumo: monta({ projetos }), env: ENV, ...extra }).filter((d) => d.pode).map((d) => d.id);
test('G1 consultor só para si; gestor em todos; gerente só com o recorte inteiro dele', () => {
  assert.deepEqual(podem('cai', ['ACME']), ['eu']);
  assert.deepEqual(podem('ana', []), ['eu', 'gestores', 'time']);
  assert.deepEqual(podem('bru', ['ACME', 'BETA']), ['eu', 'gestores', 'time']);
  assert.deepEqual(podem('bru', ['ACME', 'COP']), ['eu']);
  assert.deepEqual(podem('bru', []), ['eu']);
});
test('G2 motivo de cada destino desligado; sem o canal dos gestores o resto continua', () => {
  const m = (o) => Object.fromEntries(rd.rdgDestinos({ cfg: cfg(), quem: quem('ana'), resumo: monta(), env: ENV, ...o }).map((d) => [d.id, d.motivo || '']));
  assert.deepEqual(m({ env: { ...ENV, TEAMS_GESTORES_WEBHOOK_URL: '' } }), { eu: '', gestores: 'sem-webhook', time: '' });
  assert.deepEqual(m({ quem: quem('cai') }), { eu: '', gestores: 'sem-papel', time: 'sem-papel' });
  assert.deepEqual(m({ quem: { ...quem('ana'), email: '' } }), { eu: 'sem-email', gestores: '', time: '' });
  delete process.env.TEAMS_BOT_SECRET;
  assert.deepEqual(m(), { eu: 'sem-segredo', gestores: 'sem-segredo', time: 'sem-segredo' });
});
test('G3 a resposta dos destinos nunca traz o endereço do canal', () => {
  assert.ok(!JSON.stringify(rd.rdgDestinos({ cfg: cfg(), quem: quem('ana'), resumo: monta(), env: ENV })).includes('invalid'));
});

// ---------------------------------------------------------------------------------------------------------------- H · pedido
test('H1 dia: hoje ou o último dia útil; projetos: lista válida, ou erro — nunca o time inteiro por engano', () => {
  const v = (c) => rd.rdgValida(c, { hoje: '2026-12-21', cfg: cfg() });
  assert.deepEqual(v({}), { dia: '2026-12-21', projetos: [] });
  assert.deepEqual(v({ dia: '2026-12-18', projetos: ['beta', 'ACME', 'acme '] }), { dia: '2026-12-18', projetos: ['ACME', 'BETA'] });
  assert.equal(v({ dia: 'ant' }).dia, '2026-12-18');
  [{ dia: '2026-12-17' }, { dia: 'ontem' }, { projetos: ['!!'] }, { projetos: ['ACME', ''] }, { projetos: 'ACME' }, { projetos: Array.from({ length: 13 }, (_, i) => `P${i}`) }]
    .forEach((c) => assert.ok(v(c).erro, JSON.stringify(c)));
});
