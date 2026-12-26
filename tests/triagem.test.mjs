// 🧟 Fila de triagem (R319): regras puras de api/_lib/triagem.js, a leitura ?triagem=1 e a escrita {triagem} pelos handlers REAIS, contra o Jira
// falso por HTTP (tests/triagem-falso.mjs) e o Supabase falso (tests/sb-falso.mjs). Relógio fixo (sexta, 25/12/2026, 15h em São Paulo), sem rede externa.
import { test, before, after, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { criaJiraTriagem, transicoesDe, doc, paragrafo, DESCR, interpretaJql } from './triagem-falso.mjs';
import { criaSbFalso } from './sb-falso.mjs';

const AGORA = Date.parse('2026-12-25T15:00:00-03:00');
mock.timers.enable({ apis: ['Date'], now: AGORA });
const HOJE = '2026-12-25';
const trg = await import('../api/_lib/triagem.js').catch(() => ({}));
const { bqParseComentario } = await import('../api/_lib/bloqueios.js');
const { fatSiglaDe } = await import('../api/_lib/kpi.js');
const { cacheClear } = await import('../api/_lib/util.js');
const { marcasZeraMemo, voosZera } = await import('../api/_lib/marcas.js');
const vencimentos = (await import('../api/vencimentos.js')).default;
const transicao = (await import('../api/transicao.js')).default;

let jira; let sb; const fetchReal = globalThis.fetch;
before(async () => {
  jira = await criaJiraTriagem();
  Object.assign(process.env, { JIRA_BASE_URL: jira.base, JIRA_EMAIL: 'servico@exemplo.invalid', JIRA_API_TOKEN: 'ficticio', SUPABASE_URL: 'https://sb.falso', SUPABASE_ANON_KEY: 'ficticia' });
  globalThis.fetch = (u, o) => (String(u).startsWith('https://sb.falso') ? sb.fetch(u, o) : fetchReal(u, o));
});
after(async () => { globalThis.fetch = fetchReal; await jira.fecha(); mock.timers.reset(); });
beforeEach(() => {
  jira.reinicia(); sb = criaSbFalso(); cacheClear(''); marcasZeraMemo(); voosZera();
  delete process.env.TRIAGEM_DIAS; delete process.env.TRIAGEM_IGNORA_DIAS;
  jira.estado.eu = { accountId: 'acc-gestor', emailAddress: 'gestor@exemplo.invalid', displayName: 'Gabi Gestora' };
  cfg({ gestores: ['acc-gestor'] });
  for (const k of Object.keys(trg.TRG_DEPS || {})) delete trg.TRG_DEPS[k];
  if (trg.TRG_DEPS) trg.TRG_DEPS.espera = async () => {};
  if (trg.trgZera) trg.trgZera(); mock.timers.setTime(AGORA);
});
const cfg = (data) => sb.rows.set('default', { id: 'default', data, updated_at: '2026-12-25T00:00:00Z' });

async function chama(handler, { method = 'GET', query = {}, body } = {}) {
  let texto = ''; const h = {};
  const res = { statusCode: 200, headersSent: false, setHeader: (k, v) => { h[k.toLowerCase()] = v; }, getHeader: (k) => h[k.toLowerCase()], end: (t) => { texto = t || ''; } };
  await handler({ method, query, body, headers: { host: 'x' } }, res);
  return { status: res.statusCode, corpo: texto ? JSON.parse(texto) : null, headers: h };
}
const le = (query = {}) => chama(vencimentos, { query: { triagem: '1', ...query } });
const envia = (issue, triagem) => chama(transicao, { method: 'POST', body: { issue, triagem, email: 'gestor@exemplo.invalid', token: 'da-pessoa' } });
const T = (key, x) => jira.semeia({ key, ...x });
const escritas = () => jira.estado.registro.filter((p) => p.metodo !== 'GET' && !p.caminho.endsWith('/search/jql'));
const FIM = { acao: 'encerrar', destino: 'concluir', texto: 'Entregue em outro ticket.' };
const passos = () => jira.estado.registro.map((p) => `${p.metodo} ${p.caminho.replace('/rest/api/3', '').replace(/\/issue\/[^/]+/, '/issue')}`);
const textoDe = (adf) => adf.content.map((p) => p.content.map((c) => c.text).join('')).join('\n');

// ================================================================================================================ regras puras
test('trgDeLabels: motivo, revisão, vencida no próprio dia, dois motivos, desconhecido e só a revisão', () => {
  const d = (l) => trg.trgDeLabels(l, HOJE);
  assert.equal(d(['cliente', 'triagem-outro']), null);
  assert.equal(d(['triagem-revisar-2026-12-01']), null);
  assert.equal(d(undefined), null);
  assert.deepEqual(d(['x', 'triagem-despriorizado', 'triagem-revisar-2027-01-15']), { m: 'despriorizado', rev: '2027-01-15', vencida: false, multi: false });
  assert.equal(d(['triagem-fantasma', 'triagem-revisar-2026-12-25']).vencida, true);
  assert.deepEqual(d(['triagem-fantasma']), { m: 'fantasma', rev: '', vencida: false, multi: false });
  assert.deepEqual(d(['triagem-backlog', 'triagem-esquecido', 'triagem-revisar-2027-02-30']), { m: 'esquecido', rev: '', vencida: false, multi: true });
  assert.equal(d(['triagem-backlog', 'triagem-revisar-2027-03-01', 'triagem-revisar-2027-02-01']).rev, '2027-02-01');
});

test('trgJqlSemMudanca: a forma conferida no Jira real e os casos de borda do dia ignorado', () => {
  const j = trg.trgJqlSemMudanca;
  assert.equal(j(30, HOJE, []), 'created <= "2026-11-25" AND NOT status changed AFTER "2026-11-25"');
  assert.equal(j(30, HOJE, ['2026-12-21']), 'created <= "2026-11-25" AND NOT status changed DURING ("2026-11-25", "2026-12-20 23:59") AND NOT status changed AFTER "2026-12-22"');
  assert.equal(j(30, HOJE, ['2026-10-01', '2027-01-05', 'lixo']), j(30, HOJE, []));
  assert.equal(j(30, HOJE, ['2026-12-21', '2026-12-01', '2026-12-21']), 'created <= "2026-11-25" AND NOT status changed DURING ("2026-11-25", "2026-11-30 23:59") AND NOT status changed DURING ("2026-12-02", "2026-12-20 23:59") AND NOT status changed AFTER "2026-12-22"');
  assert.equal(j(30, HOJE, ['2026-12-20', '2026-12-21']), 'created <= "2026-11-25" AND NOT status changed DURING ("2026-11-25", "2026-12-19 23:59") AND NOT status changed AFTER "2026-12-22"');
  assert.equal(j(30, HOJE, ['2026-11-25']), 'created <= "2026-11-25" AND NOT status changed AFTER "2026-11-26"');
  assert.equal(j(30, HOJE, [HOJE]), 'created <= "2026-11-25" AND NOT status changed DURING ("2026-11-25", "2026-12-24 23:59")');
  for (const s of [j(30, HOJE, ['2026-12-21']), j(180, HOJE, ['2026-12-21', HOJE])]) assert.doesNotThrow(() => interpretaJql(s));
});

test('TRIAGEM_IGNORA_DIAS soma ao padrão (acrescentar um dia não perde 21/12) e TRIAGEM_DIAS troca; valor inválido = o padrão', () => {
  assert.deepEqual(trg.trgIgnora(), ['2026-12-21']);
  process.env.TRIAGEM_IGNORA_DIAS = '2026-12-21, 2026-12-20'; assert.deepEqual(trg.trgIgnora(), ['2026-12-20', '2026-12-21']);
  process.env.TRIAGEM_IGNORA_DIAS = '2027-03-01'; assert.deepEqual(trg.trgIgnora(), ['2026-12-21', '2027-03-01']);
  process.env.TRIAGEM_IGNORA_DIAS = 'ontem'; assert.deepEqual(trg.trgIgnora(), ['2026-12-21']);
  process.env.TRIAGEM_IGNORA_DIAS = 'nenhum'; assert.deepEqual(trg.trgIgnora(), []);
  assert.equal(trg.trgDias('7'), 30); assert.equal(trg.trgDias('90'), 90);
  process.env.TRIAGEM_DIAS = '180'; assert.equal(trg.trgDias(undefined), 180); assert.equal(trg.trgDias('30'), 30);
});

test('trgDescLen: vazia, só o modelo e texto de verdade', () => {
  const n = trg.trgDescLen;
  assert.equal(n(null), 0);
  const titulo = { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Descrição do que precisa ser entregue no projeto' }] };
  assert.equal(n(doc(titulo, 'Contexto:', 'Critério de aceite:  ', '', '-')), 0);
  assert.equal(n(doc(titulo, 'Contexto:', 'Ajustar   o  relatório')), 'Ajustar o relatório'.length);
  assert.ok(n(DESCR) >= 40);
  assert.equal(n({ type: 'doc', content: [{ type: 'bulletList', content: [{ type: 'listItem', content: [paragrafo('primeiro item')] }] }] }), 13);
});

test('trgDescLen: só um cartão de link (inline, em bloco ou incorporado) já é descrição, mesmo com endereço curto', () => {
  for (const type of ['blockCard', 'embedCard']) for (const url of ['https://x.co/ab', 'https://exemplo.invalid/wiki/spaces/X/pages/123/Especificacao-funcional']) {
    assert.ok(trg.trgDescLen(doc({ type, attrs: { url } })) >= trg.TRG_DESC_MIN, `${type} ${url}`);
  }
  assert.ok(trg.trgDescLen(doc({ type: 'paragraph', content: [{ type: 'inlineCard', attrs: { url: 'https://x.co/ab' } }] })) >= trg.TRG_DESC_MIN);
  assert.equal(trg.trgDescLen(doc({ type: 'paragraph', content: [] })), 0);
});

test('sinais, sugestão, entra na fila e fora da cobrança', () => {
  const t = (x) => { const y = { respId: 'a', descLen: 80, stFaixa: 0, statCat: 'indeterminate', tg: null, ...x }; y.sinais = trg.trgSinais(y); return y; };
  assert.deepEqual(t({}).sinais, []);
  assert.deepEqual(t({ respId: '', descLen: 39, stFaixa: 90, tg: { m: 'fantasma', rev: HOJE, vencida: true } }).sinais, ['sem-resp', 'sem-desc', 'st-parado', 'revisao']);
  assert.equal(trg.trgSugere(t({ descLen: 0, stFaixa: 30 })), 'fantasma');
  assert.equal(trg.trgSugere(t({ stFaixa: 30, statCat: 'new' })), 'backlog');
  assert.equal(trg.trgSugere(t({ stFaixa: 30 })), 'esquecido');
  assert.equal(trg.trgSugere(t({ respId: '' })), '');
  assert.equal(trg.trgNaFila(t({})), false);
  assert.equal(trg.trgNaFila(t({ respId: '' })), true);
  assert.equal(trg.trgNaFila(t({ respId: '', tg: { m: 'backlog', rev: '2027-01-01', vencida: false } })), false);
  assert.equal(trg.trgNaFila(t({ tg: { m: 'backlog', rev: '2026-12-01', vencida: true } })), true);
  const f = (m, rev) => trg.trgForaDaCobranca(m ? { m, rev } : null, HOJE);
  assert.deepEqual([f('despriorizado', '2026-12-26'), f('backlog', '2027-01-01'), f('despriorizado', HOJE), f('backlog', ''), f('fantasma', '2027-01-01'), f('esquecido', '2027-01-01'), f(null)],
    [true, true, false, false, false, false, false]);
});

test('trgAdmin: tipo, rótulo e categoria do projeto — e a sigla bate com a do servidor dos KPIs', () => {
  const a = (t, cat, nome, labels) => trg.trgAdmin({ t, labels }, cat, nome);
  for (const t of ['Tarefas ADM - Não Faturavel', 'Reunião', 'Rotina', 'Ausência', 'Férias', 'Meeting']) assert.equal(a(t), true, t);
  for (const t of ['Tarefa', 'Bug', 'Subtarefa', 'História', 'Administração de usuários']) assert.equal(a(t), false, t);
  assert.equal(a('Tarefa', '', '', ['processo-administrativo']), true);
  const cats = ['ITPR | Interno - Tarefas, Processos e Rotinas', 'Interno - Tarefas, Processos e Rotinas', 'ARQ | Arquivado', 'Projetos arquivados', 'Dexterity - AMS', 'PAMS | Parceria - AMS',
    'Interno - Melhorias internas', 'Interno - Produtos e aceleradores', 'DEF | Dexterity - Escopo fechado', 'Sem categoria', ''];
  for (const c of cats) assert.equal(a('Tarefa', c, 'Projeto X'), ['ITPR', 'ARQ'].includes(fatSiglaDe(c, 'Projeto X')), c);
  assert.equal(a('Tarefa', 'Sem categoria', 'ITPR | Rotinas do time'), true);
});

test('trgEscolheTransicao: concluir nunca cancela, cancelar só com o destino, fluxo sem saída = null', () => {
  const e = (fluxo, st, d) => { const t = trg.trgEscolheTransicao(trg.trgTransicoes(transicoesDe(fluxo, st)), d); return t && t.id; };
  assert.equal(e('NOVO', 'Em andamento', 'concluir'), '51');
  assert.equal(e('NOVO', 'Em Validação', 'concluir'), '31');
  assert.equal(e('NOVO', 'A fazer', 'cancelar'), '101');
  assert.equal(e('SEM_CONCLUIR', 'Em andamento', 'concluir'), null);
  assert.equal(e('SO_CONCLUIR', 'A fazer', 'cancelar'), null);
  const cop = [{ id: '2', nome: 'Cancelar Reunião', para: 'Cancelado', categoria: 'done' }, { id: '9', nome: 'Recusar', para: 'Recusado', categoria: 'done' }, { id: '3', nome: 'Participar da Reunião', para: 'Feito', categoria: 'done' }];
  assert.equal(trg.trgEscolheTransicao(cop, 'concluir').id, '3'); assert.equal(trg.trgEscolheTransicao(cop, 'cancelar').id, '2');
  assert.equal(trg.trgEscolheTransicao(cop, 'outro'), null);
});

test('trgEscolheTransicao: só conclui sozinho num status de nome claramente de conclusão; o resto é escolha da pessoa', () => {
  const tr = (id, nome, para) => ({ id, nome, para, categoria: 'done' }); const e = (l, d = 'concluir') => { const t = trg.trgEscolheTransicao(l, d); return t && t.id; };
  assert.equal(e([tr('1', 'Não será feito', 'Não será feito'), tr('2', 'Concluir', 'Concluído')]), '2');
  assert.equal(e([tr('9', 'Duplicado', 'Duplicado'), tr('2', 'Encerrar', 'Encerrado')]), '2');
  assert.equal(e([tr('1', 'Feito', 'Feito'), tr('2', 'Concluir sem validação', 'Concluído')]), '2');
  for (const s of ['Concluído', 'Concluída', 'CONCLUIDO', 'Itens concluídos', 'Feito', 'Done', 'Encerrado', 'Finalizada', 'Resolvido', 'Fechado', 'Closed']) assert.equal(e([tr('7', 'Avançar', s)]), '7', s);
  for (const s of ['Reprovado', 'Não será feito', 'Não concluído', 'Duplicado', 'Rejeitado', 'Cancelado', 'Ganha', 'Perdida', 'No ar', 'Arquivado', "Won't Do", 'Not done', 'Efeito']) assert.equal(e([tr('7', 'Avançar', s)]), null, s);
  for (const n of ['Cancelar', 'Reprovar', 'Marcar como duplicado']) assert.equal(e([tr('7', n, 'Concluído')]), null, n);
  assert.equal(e([tr('7', 'Concluir', 'Ganha')]), null);                                  // quem manda é o status, não o nome do botão
  assert.equal(e([tr('7', 'Cancelar', 'Concluído')], 'cancelar'), null); assert.equal(e([tr('7', 'Cancelar', 'Cancelada')], 'cancelar'), '7');
});

test('trgLabelsDesejadas: só mexe nos rótulos desta função; `triagem-*` de outro uso não é tocado', () => {
  const d = trg.trgLabelsDesejadas;
  const l = ['cliente', 'triagem-fantasma', 'triagem-revisar-2026-12-01', 'Triagem-x', 'faturado'];
  assert.deepEqual(d(l, { m: 'backlog', rev: '2027-01-15' }), { add: ['triagem-backlog', 'triagem-revisar-2027-01-15'], remove: ['triagem-fantasma', 'triagem-revisar-2026-12-01'] });
  assert.deepEqual(d(l, null), { add: [], remove: ['triagem-fantasma', 'triagem-revisar-2026-12-01'] });
  assert.deepEqual(d(['a', 'triagem-backlog', 'triagem-revisar-2027-01-15'], { m: 'backlog', rev: '2027-01-15' }), { add: [], remove: [] });
  const alheios = ['triagem', 'triagem-n1', 'triagem-comercial', 'triagem-revisar', 'triagem-revisar-amanha', 'triagem-fantasmas'];
  assert.deepEqual(d(alheios, null), { add: [], remove: [] }); assert.deepEqual(d(alheios, { m: 'backlog', rev: '2027-01-15' }).remove, []);
});

test('trgValida: o que é aceito e o que é recusado', () => {
  const ok = (a, d) => { const r = trg.trgValida(a, d, HOJE); assert.equal(r.ok, true, r.erro); return r.dados; };
  const nao = (a, d) => assert.equal(trg.trgValida(a, d, HOJE).ok, false, JSON.stringify([a, d]));
  assert.equal(ok('classificar', { motivo: 'fantasma' }).revisar, '2027-01-24');
  assert.equal(ok('classificar', { motivo: 'backlog' }).revisar, '2027-03-25');
  assert.equal(ok('classificar', { motivo: 'despriorizado', revisar: '2027-06-23', texto: ' o cliente pausou ' }).texto, 'o cliente pausou');
  for (const d of [{}, { motivo: 'outro' }, { motivo: 'fantasma', revisar: HOJE }, { motivo: 'fantasma', revisar: '2027-06-24' }, { motivo: 'fantasma', revisar: '2027-02-30' },
    { motivo: 'despriorizado' }, { motivo: 'despriorizado', texto: 'abc' }, { motivo: 'fantasma', texto: 'x'.repeat(501) }, { motivo: 'fantasma', texto: {} }, { motivo: 'fantasma', base: 'x' }]) nao('classificar', d);
  assert.deepEqual(ok('encerrar', { destino: 'concluir', texto: 'feito em outro ticket', transitionId: 51 }), { texto: 'feito em outro ticket', destino: 'concluir', transitionId: '51', lote: false });
  for (const d of [{ texto: 'feito agora' }, { destino: 'concluir' }, { destino: 'apagar', texto: 'feito agora' }, { destino: 'concluir', texto: 'feito agora', transitionId: '5;1' }]) nao('encerrar', d);
  nao('apagar', {}); ok('limpar', { base: null }); ok('conferir', null);
});

test('comentário: marcador, data e texto; não é evento de bloqueio nem de status report', () => {
  const adf = trg.trgMontaADF({ acao: 'classificar', motivo: 'despriorizado', revisar: '2027-01-15', texto: '⛔ Bloqueio · 🔴 Crítico · #b7k2\no cliente pausou' });
  assert.equal(textoDe(adf), '🧟 Triagem · ⏸ Despriorizado\nRevisar em: 15/01/2027\n\n⛔ Bloqueio · 🔴 Crítico · #b7k2\no cliente pausou');
  assert.equal(textoDe(trg.trgMontaADF({ acao: 'encerrar', revisar: '2027-01-15', texto: 'duplicado' })), '🧟 Triagem · ✅ Encerrado\n\nduplicado');
  for (const m of trg.TRG_MOTIVOS) {
    const c = trg.trgMontaADF({ acao: 'classificar', motivo: m.m, revisar: '2027-01-15', texto: 'bloqueio do cliente' });
    assert.equal(bqParseComentario({ id: '1', body: c, created: '2026-12-25T10:00:00.000-0300' }), null, m.m);
    assert.ok(!/\ufe0f/.test(trg.trgMarcador('classificar', m.m)) && !/^📋 Status report/.test(trg.trgMarcador('classificar', m.m)));
  }
  assert.equal(bqParseComentario({ id: '1', body: trg.trgMontaADF({ acao: 'encerrar', texto: 'desbloqueado' }) }), null);
});

test('tela = servidor: motivos, sinais, sugestão, fila e fora da cobrança (bloco <trg-puras> do 20i-triagem.js)', () => {
  const src = fs.readFileSync(new URL('../public/js/20i-triagem.js', import.meta.url), 'utf8');
  const bloco = /\/\/ <trg-puras>[^\n]*\n([\s\S]*?)\/\/ <\/trg-puras>/.exec(src)[1];
  const tela = vm.runInNewContext(`${bloco}\n({ TRG_MOT, trgForaCobrancaEm, trgRecalcula, trgMais })`);
  assert.deepEqual(JSON.parse(JSON.stringify(tela.TRG_MOT.map(({ m, ic, rot, rev }) => [m, ic, rot, rev]))), trg.TRG_MOTIVOS.map((x) => [x.m, x.ic, x.rot, x.revPadrao]));
  assert.equal(tela.trgMais('2026-12-25', 180), trg.trgMais('2026-12-25', 180));
  let n = 0;
  for (const m of [null, ...trg.TRG_MOTIVOS.map((x) => x.m)]) for (const rev of ['', '2026-12-01', HOJE, '2026-12-26', '2027-03-01']) {
    const tg = m ? { m, rev, vencida: !!rev && rev <= HOJE } : null;
    assert.equal(tela.trgForaCobrancaEm(tg, HOJE), trg.trgForaDaCobranca(tg, HOJE), `${m} ${rev}`);
    for (const respId of ['', 'a']) for (const descLen of [0, 39, 40]) for (const stFaixa of [0, 90]) for (const statCat of ['new', 'indeterminate']) {
      const t = { respId, descLen, stFaixa, statCat, tg }; const s = { ...t, sinais: trg.trgSinais(t) };
      const r = JSON.parse(JSON.stringify(tela.trgRecalcula({ ...t }))); n += 1;
      assert.deepEqual([r.sinais, r.naFila, r.sug], [s.sinais, trg.trgNaFila(s), tg ? '' : trg.trgSugere(s)], JSON.stringify(t));
    }
  }
  assert.equal(n, 600);
});

// ================================================================================================================ leitura
const MIGRACAO = '2026-12-21T01:31:07.000-0300';
function semeiaFila() {
  T('AAA-1', { seg: 7200, resp: null });                                                                    // sem responsável
  T('AAA-2', { seg: 90000, descr: null, mudou: ['2026-12-23T10:00:00.000-0300'] });                         // sem descrição, mexido agora
  T('AAA-3', { seg: 36000, mudou: ['2026-02-01T10:00:00.000-0300', MIGRACAO], catDesde: '2026-02-01T23:30:00.000-0300' });   // parado há 180+; a migração não conta
  T('AAA-4', { seg: 5400, mudou: ['2026-09-01T10:00:00.000-0300'], status: 'A fazer' });                    // parado há 90+
  T('AAA-5', { seg: 9000, mudou: ['2026-12-10T10:00:00.000-0300'] });                                       // em dia: fora
  T('AAA-6', { seg: 0, resp: null, descr: null });                                                          // sem horas: fora
  T('AAA-7', { seg: 99000, resp: null, status: 'Concluído' });                                              // encerrado: fora
  T('BBB-1', { seg: 50000, resp: null, tipo: 'Tarefas ADM - Não Faturavel', labels: ['x'] });               // administrativo
  T('BBB-2', { seg: 1800, labels: ['triagem-despriorizado', 'triagem-revisar-2027-01-15'], mudou: ['2026-12-23T10:00:00.000-0300'] });       // classificado, revisão no futuro
  T('BBB-3', { seg: 0, labels: ['triagem-backlog', 'triagem-revisar-2026-12-20'], mudou: ['2026-12-23T10:00:00.000-0300'] });                // revisão vencida, sem horas
  T('BBB-4', { seg: 60000, descr: null, labels: ['triagem-fantasma', 'triagem-revisar-2027-01-15'] });      // candidato E classificado
}

test('leitura: candidatos ∪ classificados, ordem por horas, sinais, faixas e contadores', async () => {
  semeiaFila();
  const r = await le(); assert.equal(r.status, 200, JSON.stringify(r.corpo));
  const { itens, meta, projetos } = r.corpo; const de = Object.fromEntries(itens.map((t) => [t.k, t]));
  assert.deepEqual(itens.map((t) => t.k), ['AAA-2', 'BBB-4', 'BBB-1', 'AAA-3', 'AAA-1', 'AAA-4', 'BBB-2', 'BBB-3']);
  assert.deepEqual([de['AAA-1'].sinais, de['AAA-2'].sinais, de['AAA-3'].sinais, de['AAA-4'].sinais, de['BBB-3'].sinais], [['sem-resp', 'st-parado'], ['sem-desc'], ['st-parado'], ['st-parado'], ['revisao']]);
  assert.deepEqual([de['AAA-3'].stFaixa, de['AAA-4'].stFaixa, de['AAA-2'].stFaixa], [180, 90, 0]);
  assert.deepEqual([de['AAA-2'].sug, de['AAA-3'].sug, de['AAA-4'].sug, de['BBB-4'].sug], ['fantasma', 'esquecido', 'backlog', '']);
  assert.equal(de['AAA-3'].catDesde, '2026-02-01');
  assert.deepEqual([de['BBB-2'].naFila, de['BBB-2'].tg], [false, { m: 'despriorizado', rev: '2027-01-15', vencida: false }]);
  assert.equal(de['BBB-3'].naFila, true); assert.equal(de['BBB-4'].naFila, false); assert.equal(de['BBB-1'].admin, true);
  assert.deepEqual(meta.fila, { n: 5, seg: 7200 + 90000 + 36000 + 5400 });
  assert.deepEqual(meta.semResp, { n: 1, seg: 7200 }); assert.equal(meta.admin, 1);
  assert.deepEqual(meta.porMotivo, { fantasma: 1, esquecido: 0, despriorizado: 1, backlog: 0 });
  assert.deepEqual(meta.porSinal, { 'sem-resp': 1, 'sem-desc': 1, 'st-parado': 3, revisao: 1 });
  assert.deepEqual([meta.dias, meta.ignora, meta.truncado, meta.fora, meta.hoje], [30, ['2026-12-21'], { cand: false, class: false, faixas: false }, { cand: 0, class: 0 }, HOJE]);
  assert.equal(projetos.AAA.nome, 'Projeto AAA');
});

test('leitura: sem o dia ignorado a migração esconde o parado (é por isso que ele existe)', async () => {
  semeiaFila(); process.env.TRIAGEM_IGNORA_DIAS = 'nenhum';
  assert.ok(!(await le()).corpo.itens.some((t) => t.k === 'AAA-3'));
});

test('leitura: dias=90 tira quem só passou de 30; dias=7 cai no padrão', async () => {
  T('AAA-1', { mudou: ['2026-11-01T10:00:00.000-0300'] }); T('AAA-2', { mudou: ['2026-05-01T10:00:00.000-0300'] });
  assert.deepEqual((await le({ dias: '90' })).corpo.itens.map((t) => [t.k, t.stFaixa]), [['AAA-2', 180]]);
  const r = await le({ dias: '7' }); assert.equal(r.corpo.meta.dias, 30); assert.equal(r.corpo.itens.length, 2);
});

test('leitura: projetos= recorta a JQL e a chave do cache; projeto inválido = 400 sem ir ao Jira', async () => {
  semeiaFila();
  assert.deepEqual([...new Set((await le({ projetos: 'bbb' })).corpo.itens.map((t) => t.p))], ['BBB']);
  assert.equal((await le()).corpo.itens.length, 8);
  const n = jira.estado.registro.length;
  assert.equal((await le({ projetos: 'a b!' })).status, 400); assert.equal(jira.estado.registro.length, n);
});

test('leitura: busca que falha = erro, nada no cache e a leitura seguinte tenta de novo', async () => {
  semeiaFila(); let n = 0;
  jira.estado.intercepta = (m, c, corpo) => (c.endsWith('/search/jql') && /labels in/.test(corpo.jql) && (n += 1) === 1 ? [500, { errorMessages: ['caiu'] }] : null);
  const r = await le(); assert.ok(r.status >= 500, String(r.status)); assert.ok(r.corpo.erro && !r.corpo.itens);
  assert.equal((await le()).corpo.itens.length, 8);
  cacheClear(''); jira.estado.intercepta = (m, c, corpo) => (/labels in/.test((corpo || {}).jql || '') ? 'cai' : null);
  assert.equal((await le()).status, 502);
});

test('leitura: descrição só com os títulos do modelo entra na fila mesmo com responsável e status recente; quem está em dia não entra', async () => {
  const ontem = ['2026-12-24T10:00:00.000-0300'];
  T('AAA-1', { mudou: ontem, descr: { type: 'doc', version: 1, content: ['Contexto:', 'Critério de aceite:'].map((x) => ({ type: 'paragraph', content: [{ type: 'text', text: x }] })) } }); T('AAA-2', { mudou: ontem });
  const { itens, meta, projetos } = (await le()).corpo;
  assert.deepEqual(itens.map((t) => [t.k, t.sinais]), [['AAA-1', ['sem-desc']]]); assert.equal(meta.fila.n, 1); assert.deepEqual(Object.keys(projetos), ['AAA']);
});

test('leitura: paginação e teto — corta os de menos horas, avisa e não deixa candidato sem sinal', async () => {
  for (let i = 1; i <= 1040; i += 1) T(`AAA-${i}`, { seg: i * 60 });
  const { itens, meta } = (await le()).corpo;
  assert.equal(itens.length, 1000); assert.deepEqual([itens[0].k, itens[999].k], ['AAA-1040', 'AAA-41']);
  assert.deepEqual(meta.truncado, { cand: true, class: false, faixas: false }); assert.equal(meta.fila.n, 1000);
  assert.deepEqual(meta.fora, { cand: 40, class: 0 });                                     // quantos ficaram de fora
  cacheClear(''); jira.estado.intercepta = (m, c) => (c.endsWith('/approximate-count') ? [500, {}] : null);
  const r = await le(); assert.equal(r.status, 200); assert.deepEqual([r.corpo.itens.length, r.corpo.meta.fora], [1000, { cand: null, class: 0 }]);   // não deu para contar ≠ zero
});

test('leitura: os já decididos não ocupam o lugar de quem falta triar (600 classificados com mais horas)', async () => {
  for (let i = 1; i <= 640; i += 1) T(`AAA-${i}`, { seg: i * 600, resp: null, labels: i > 40 ? ['x', 'triagem-backlog', 'triagem-revisar-2027-03-01'] : (i > 20 ? ['cliente'] : []) });
  const { itens, meta } = (await le()).corpo;
  assert.equal(meta.fila.n, 40); assert.equal(itens.length, 640); assert.deepEqual([meta.truncado.cand, meta.truncado.class, meta.fora], [false, false, { cand: 0, class: 0 }]);
});

test('leitura: a revisão vencida continua na fila (vem pela busca dos classificados)', async () => {
  T('AAA-1', { labels: ['triagem-despriorizado', 'triagem-revisar-2026-12-20'], resp: null });
  assert.deepEqual((await le()).corpo.itens.map((t) => [t.k, t.naFila, t.sinais]), [['AAA-1', true, ['sem-resp', 'st-parado', 'revisao']]]);
});

test('leitura feita logo depois de uma escrita não fica no cache como se fosse boa', async () => {
  T('AAA-1', { resp: null }); const buscas = () => jira.pedidos('POST', /search\/jql$/).length;
  const atrasada = () => { jira.estado.intercepta = (m, c, corpo, segue) => { if (!c.endsWith('/search/jql')) return null; const x = segue(); x[1].issues.forEach((i) => { i.fields = { ...i.fields, labels: [] }; }); return x; }; };
  const naFila = async () => ((await le()).corpo.itens.find((t) => t.k === 'AAA-1') || {}).naFila;
  for (const marcas of [true, false]) {
    cacheClear(''); marcasZeraMemo(); trg.trgZera(); jira.estado.intercepta = null; sb.falhar = marcas ? null : () => true;
    await envia('AAA-1', { acao: 'limpar' }); trg.trgZera(); mock.timers.tick(120000); cacheClear(''); marcasZeraMemo();
    assert.equal(await naFila(), true); const n0 = buscas(); await naFila(); assert.equal(buscas(), n0, 'sem escrita recente, a segunda leitura vem do cache');
    assert.equal((await envia('AAA-1', { acao: 'classificar', motivo: 'backlog' })).corpo.ok, true);
    atrasada(); mock.timers.tick(16000); marcasZeraMemo(); assert.equal(await naFila(), true);                    // a busca do Jira ainda não viu o rótulo
    jira.estado.intercepta = null; mock.timers.tick(4000); marcasZeraMemo(); assert.equal(await naFila(), false, `marcas ${marcas}`);   // a leitura velha não foi guardada
  }
});

test('leitura que falhou no meio: a tentativa seguinte só refaz a busca que faltou; escrita ou 2 minutos recomeçam do zero', async () => {
  semeiaFila(); let ruim = true; const buscas = () => jira.pedidos('POST', /search\/jql$/).length;
  jira.estado.intercepta = async (m, c, corpo) => { if (!ruim || !/ labels in/.test((corpo || {}).jql || '')) return null; await new Promise((r) => { setTimeout(r, 60); }); return [500, {}]; };
  const falha = async () => { ruim = true; assert.ok((await le({ nocache: '1' })).status >= 500); ruim = false; const n = buscas(); return async () => { const r = await le({ nocache: '1' }); assert.equal(r.corpo.itens.length, 8); return buscas() - n; }; };
  assert.equal(await (await falha())(), 1);                                                  // eram 5 buscas
  assert.equal(await (async () => { const n = buscas(); await le({ nocache: '1' }); return buscas() - n; })(), 5);   // leitura completa não deixa sobra
  let de = await falha(); mock.timers.tick(121000); assert.equal(await de(), 5);
  de = await falha(); await envia('AAA-1', { acao: 'limpar' }); assert.equal(await de(), 5);
  de = await falha(); sb.rows.set('marcas_listas', { id: 'marcas_listas', data: { em: Date.now() } }); marcasZeraMemo(); assert.equal(await de(), 5);   // escrita de outra instância
});

test('listas: ticket com dois motivos vem marcado, e classificar de novo deixa um só', async () => {
  const t = T('AAA-1', { labels: ['cliente', 'triagem-fantasma', 'triagem-revisar-2027-01-24', 'triagem-despriorizado', 'triagem-revisar-2027-03-01'] }); T('AAA-2', { labels: ['triagem-backlog', 'triagem-revisar-2027-01-24'] });
  const de = Object.fromEntries((await le()).corpo.itens.map((x) => [x.k, x.tg])); assert.deepEqual(de, { 'AAA-1': { m: 'fantasma', rev: '2027-01-24', vencida: false, multi: true }, 'AAA-2': { m: 'backlog', rev: '2027-01-24', vencida: false } });
  assert.equal((await envia('AAA-1', { acao: 'classificar', motivo: 'fantasma', revisar: '2027-01-24', base: { m: 'fantasma', rev: '2027-01-24' } })).corpo.ok, true);
  assert.deepEqual(t.labels, ['cliente', 'triagem-fantasma', 'triagem-revisar-2027-01-24']);
});

test('listas de abertos: `tg` só em quem tem rótulo de triagem, mesmo depois do 10º rótulo; o resto do ticket não muda', async () => {
  T('AAA-1', {}); T('AAA-2', { labels: [...Array(12).keys()].map((i) => `r${i}`).concat('triagem-despriorizado', 'triagem-revisar-2027-01-15') }); T('AAA-3', { labels: ['cliente'] });
  const lista = (await chama(vencimentos, { query: { ate: HOJE, incluirSemVenc: '1' } })).corpo.tickets;
  const anal = (await chama(vencimentos, { query: { analytics: '1' } })).corpo.abertos;
  for (const l of [lista, anal]) {
    assert.deepEqual(l.find((t) => t.k === 'AAA-2').tg, { m: 'despriorizado', rev: '2027-01-15', vencida: false });
    for (const k of ['AAA-1', 'AAA-3']) assert.ok(!('tg' in l.find((t) => t.k === k)), k);
  }
  assert.equal(anal.find((t) => t.k === 'AAA-2').labels.length, 10);
  assert.deepEqual(Object.keys(lista[0]), ['k', 'resumo', 'p', 't', 'tIcon', 'status', 'venc', 'respId', 'resp', 'prio', 'prioIcon', 'seg', 'up', 'est', 'pai', 'sub', 'n']);
});

// ================================================================================================================ escrita
test('classificar: troca os rótulos da triagem, não toca nos outros e, sem texto, não comenta', async () => {
  const t = T('AAA-1', { labels: ['cliente', 'triagem-esquecido', 'triagem-revisar-2026-12-01'] });
  const r = await envia('AAA-1', { acao: 'classificar', motivo: 'fantasma', base: { m: 'esquecido', rev: '2026-12-01' } });
  assert.deepEqual(r, { ...r, status: 200, corpo: { ok: true, acao: 'classificar', issue: 'AAA-1', tg: { m: 'fantasma', rev: '2027-01-24' }, comentario: null, avisos: [] } });
  assert.deepEqual(t.labels, ['cliente', 'triagem-fantasma', 'triagem-revisar-2027-01-24']); assert.equal(t.comentarios.length, 0);
  const put = jira.pedidos('PUT')[0].corpo;
  assert.deepEqual(Object.keys(put), ['update']); assert.ok(put.update.labels.every((o) => (o.add || o.remove).startsWith('triagem-') && !('set' in o)));
  assert.equal(jira.pedidos('PUT')[0].auth, `Basic ${Buffer.from('gestor@exemplo.invalid:da-pessoa').toString('base64')}`);
});

test('classificar com texto comenta uma vez; repetir = `ja`, zero escrita e zero comentário', async () => {
  const t = T('AAA-1', {}); const d = { acao: 'classificar', motivo: 'despriorizado', revisar: '2027-01-15', texto: 'O cliente pausou.' };
  assert.equal((await envia('AAA-1', d)).corpo.comentario, true);
  assert.equal(textoDe(t.comentarios[0].body), '🧟 Triagem · ⏸ Despriorizado\nRevisar em: 15/01/2027\n\nO cliente pausou.'); assert.ok(!t.comentarios[0].properties);
  jira.estado.registro.length = 0;
  const r = await envia('AAA-1', d);
  assert.deepEqual([r.corpo.ok, r.corpo.ja, r.corpo.avisos], [true, true, ['ja-sem-comentario']]); assert.equal(escritas().length, 0); assert.equal(t.comentarios.length, 1);
  // o navegador reenvia sozinho o POST cuja conexão caiu: a 2ª chegada traz a `base` de antes e NÃO é "outra pessoa"
  assert.equal((await envia('AAA-1', { ...d, base: null })).corpo.ja, true); assert.equal(escritas().length, 0);
});

test('classificar: pedido inválido = 400 sem ir ao Jira; ticket encerrado não entra', async () => {
  T('AAA-1', {}); T('AAA-2', { status: 'Concluído' });
  for (const d of [{ acao: 'classificar', motivo: 'despriorizado' }, { acao: 'classificar', motivo: 'x' }, { acao: 'apagar' }, {}]) assert.equal((await envia('AAA-1', d)).status, 400);
  assert.equal((await envia('AAA', { acao: 'conferir' })).status, 400); assert.equal(jira.estado.registro.length, 0);
  assert.equal((await envia('AAA-2', { acao: 'classificar', motivo: 'backlog' })).corpo.codigo, 'concluido'); assert.equal(escritas().length, 0);
});

test('classificar: outra pessoa decidiu antes = 409 `mudou` com o valor atual e zero escrita', async () => {
  T('AAA-1', { labels: ['triagem-backlog', 'triagem-revisar-2027-03-01'] });
  const r = await envia('AAA-1', { acao: 'classificar', motivo: 'fantasma', base: null });
  assert.equal(r.status, 409); assert.deepEqual([r.corpo.codigo, r.corpo.atual], ['mudou', { m: 'backlog', rev: '2027-03-01' }]); assert.equal(escritas().length, 0);
  assert.equal((await envia('AAA-1', { acao: 'limpar', base: { m: 'backlog', rev: '2027-04-01' } })).status, 409); assert.equal(escritas().length, 0);
});

test('classificar e encerrar: `mudou` diz o que o ticket tem agora e nunca acusa outra pessoa', async () => {
  const t = T('AAA-1', { labels: ['triagem-despriorizado', 'triagem-revisar-2027-03-01'] });
  for (const lote of [{}, { lote: true }]) for (const base of [null, { m: 'despriorizado', rev: '2027-02-01' }]) {
    const r = await envia('AAA-1', { ...FIM, ...lote, base });
    assert.deepEqual([r.status, r.corpo.codigo, r.corpo.atual], [409, 'mudou', { m: 'despriorizado', rev: '2027-03-01' }]); assert.ok(!/outra pessoa/i.test(r.corpo.erro));
  }
  assert.ok(!/outra pessoa/i.test((await envia('AAA-1', { acao: 'classificar', motivo: 'backlog', base: null })).corpo.erro)); assert.ok(!/outra pessoa/i.test((await envia('AAA-1', { acao: 'limpar', base: { m: 'backlog', rev: '' } })).corpo.erro));
  assert.equal(escritas().length, 0); assert.deepEqual([t.status, t.labels.length], ['Em andamento', 2]);
  assert.equal((await envia('AAA-1', { ...FIM, base: { m: 'despriorizado', rev: '2027-03-01' } })).corpo.status.nome, 'Concluído');   // mandou de novo, com o que o ticket tem
  assert.equal((await envia('AAA-1', { ...FIM, base: null })).corpo.ja, true);                                                       // repetição depois de encerrado não é `mudou`
});

test('duas pessoas classificando ao mesmo tempo: fica UM motivo, e só quem ficou recebe "feito"', async () => {
  let semente = 7; const acaso = () => { semente = (semente * 1103515245 + 12345) % 2147483648; return semente / 2147483648; };
  const pausa = (n) => new Promise((r) => { setTimeout(r, n); }); trg.TRG_DEPS.espera = () => pausa(40);
  const ANA = { acao: 'classificar', motivo: 'fantasma', revisar: '2027-04-01', base: null }; const GIL = { acao: 'classificar', motivo: 'despriorizado', texto: 'Cliente pediu para esperar.', revisar: '2027-03-01', base: null };
  for (let i = 1; i <= 24; i += 1) {
    const k = `AAA-${i}`; const t = T(k, { labels: ['cliente'] }); let lidos = 0; let solta; const juntos = new Promise((r) => { solta = r; });
    jira.estado.intercepta = async (m, c) => { if (m === 'GET' && c.endsWith(`/issue/${k}`) && lidos < 2) { lidos += 1; if (lidos === 2) solta(); await juntos; } await pausa(Math.floor(acaso() * 6)); return null; };
    const [a, g] = (await Promise.all([envia(k, ANA), envia(k, GIL)])).map((r) => r.corpo);
    const motivos = t.labels.filter((l) => !l.startsWith('triagem-revisar-') && l !== 'cliente'); assert.equal(motivos.length, 1, `${i}: ${t.labels}`); assert.equal(t.labels.length, 3, `${i}: ${t.labels}`);
    const ficou = motivos[0] === 'triagem-fantasma' ? a : g; const outro = ficou === a ? g : a;
    assert.equal(ficou.ok, true, `${i}: ${JSON.stringify(ficou)}`); if (!outro.ok) assert.deepEqual([outro.codigo, outro.atual], ['mudou', ficou.tg]);
    assert.ok(t.comentarios.length <= 1);
  }
});

test('rótulo `triagem-*` de outro uso sobrevive a classificar, limpar e encerrar', async () => {
  const t = [1, 2, 3, 4].map((i) => T(`AAA-${i}`, { labels: ['triagem-comercial', ...(i === 2 ? ['triagem-fantasma', 'triagem-revisar-2027-01-10'] : [])] }));
  await envia('AAA-1', { acao: 'classificar', motivo: 'fantasma', base: null }); await envia('AAA-2', { acao: 'limpar', base: { m: 'fantasma', rev: '2027-01-10' } }); await envia('AAA-3', FIM);
  const r = await envia('AAA-4', { acao: 'limpar', base: null });
  assert.deepEqual(t.map((x) => x.labels), [['triagem-comercial', 'triagem-fantasma', 'triagem-revisar-2027-01-24'], ['triagem-comercial'], ['triagem-comercial'], ['triagem-comercial']]); assert.equal(r.corpo.ja, true);
});

test('comentário em projeto AMS sai como nota interna; categoria ilegível = não comenta e avisa', async () => {
  const d = { acao: 'classificar', motivo: 'fantasma', texto: 'sem retorno' };
  const t = T('AMS-1', {}); jira.estado.projetos.AMS = { nome: 'Acme AMS', categoria: 'Dexterity - AMS' };
  const r = await envia('AMS-1', d); assert.equal(r.corpo.interno, true);
  assert.deepEqual(t.comentarios[0].properties, [{ key: 'sd.public.comment', value: { internal: true } }]);
  for (const [i, falha] of [[404, {}], [500, 'x'], 'cai', [200, 'não é json']].entries()) {
    cacheClear('');
    const u = T(`OUT-${i + 1}`, {}); jira.estado.intercepta = (m, c) => (c.includes('/project/') ? falha : null);
    const x = await envia(u.key, d);
    assert.deepEqual([x.corpo.ok, x.corpo.comentario, x.corpo.avisos], [true, null, ['sem-categoria']], String(falha)); assert.equal(u.comentarios.length, 0);
    assert.ok(u.labels.includes('triagem-fantasma'));
  }
});

test('rótulo: recusado, sem permissão, comentário que falha depois e resposta duvidosa', async () => {
  const d = { acao: 'classificar', motivo: 'fantasma', texto: 'sem retorno' };
  const put = (resp) => { jira.estado.intercepta = (m, c, corpo, segue) => (m === 'PUT' ? resp(segue) : null); };
  const t = T('AAA-1', {});
  put(() => [400, { errors: { labels: 'Field cannot be set' } }]);
  let r = await envia('AAA-1', d); assert.deepEqual([r.corpo.ok, r.corpo.codigo], [false, 'rotulo']); assert.match(r.corpo.erro, /Nada foi gravado/);
  put(() => [403, {}]); assert.equal((await envia('AAA-1', d)).corpo.codigo, 'permissao');
  put(() => [401, {}]); r = await envia('AAA-1', d); assert.deepEqual([r.status, r.corpo.precisaToken], [401, true]);
  assert.equal(t.comentarios.length, 0);
  jira.estado.registro.length = 0; put(() => [503, {}, { 'Retry-After': '1' }]);          // não aplicou: não afirma, não repete
  r = await envia('AAA-1', d); assert.equal(r.corpo.codigo, 'nao-confirmado'); assert.equal(jira.pedidos('PUT').length, 1); assert.equal(t.comentarios.length, 0);
  put((segue) => { segue(); return 'cai'; });                                            // aplicou e a conexão caiu: a releitura confirma
  r = await envia('AAA-1', d); assert.equal(r.corpo.ok, true); assert.equal(t.comentarios.length, 1);
  const u = T('AAA-2', {}); let n = 0;
  jira.estado.intercepta = (m, c) => (m === 'PUT' && (n += 1) === 1 ? [429, {}, { 'Retry-After': '1' }] : (m === 'POST' ? [500, {}] : null));   // 429 não executou: pode refazer
  r = await envia('AAA-2', d); assert.deepEqual([r.corpo.ok, r.corpo.comentario, r.corpo.avisos], [true, false, ['comentario-incerto']]); assert.deepEqual(u.labels[0], 'triagem-fantasma');
  assert.equal(jira.pedidos('POST', /AAA-2\/comment/).length, 1);
});

test('falha na LEITURA do ticket: nada enviado, com o código certo', async () => {
  T('AAA-1', {}); const d = { acao: 'classificar', motivo: 'fantasma' };
  const casos = [[[500, {}], 'jira-fora'], ['cai', 'rede'], [[404, {}], 'nao-encontrado'], [[403, {}], 'permissao'], [[200, { fields: {} }], 'jira-fora']];
  for (const [falha, codigo] of casos) { jira.estado.intercepta = (m) => (m === 'GET' ? falha : null); assert.equal((await envia('AAA-1', d)).corpo.codigo, codigo); }
  jira.estado.intercepta = () => [401, {}]; assert.equal((await envia('AAA-1', d)).corpo.precisaToken, true);
  assert.equal(escritas().length, 0);
});

test('limpar: tira só os rótulos da triagem, sem comentário; sem nenhum = `ja`', async () => {
  const t = T('AAA-1', { labels: ['cliente', 'triagem-backlog', 'triagem-revisar-2027-03-01'] });
  const r = await envia('AAA-1', { acao: 'limpar', base: { m: 'backlog', rev: '2027-03-01' } });
  assert.deepEqual([r.corpo.ok, r.corpo.tg, t.labels, t.comentarios.length], [true, null, ['cliente'], 0]);
  assert.equal((await envia('AAA-1', { acao: 'limpar', base: { m: 'backlog', rev: '2027-03-01' } })).corpo.ja, true);
});

test('encerrar: ordem das chamadas, status relido, comentário e rótulos', async () => {
  const t = T('AAA-1', { labels: ['cliente', 'triagem-esquecido', 'triagem-revisar-2026-12-01'] });
  const r = await envia('AAA-1', FIM);
  assert.deepEqual(r.corpo, { ok: true, acao: 'encerrar', issue: 'AAA-1', feito: true, status: { nome: 'Concluído', categoria: 'done' }, tg: null, comentario: true, avisos: [] });
  assert.deepEqual(passos(), ['GET /issue', 'GET /issue/transitions', 'POST /issue/transitions', 'GET /issue', 'GET /project/AAA', 'POST /issue/comment', 'PUT /issue']);
  assert.deepEqual([t.status, t.labels, textoDe(t.comentarios[0].body)], ['Concluído', ['cliente'], '🧟 Triagem · ✅ Encerrado\n\nEntregue em outro ticket.']);
  jira.estado.registro.length = 0;
  const de = await envia('AAA-1', FIM); assert.deepEqual([de.corpo.ja, de.corpo.status.categoria], [true, 'done']); assert.equal(escritas().length, 0); assert.equal(t.comentarios.length, 1);
  T('AAA-2', {}); assert.equal((await envia('AAA-2', { ...FIM, destino: 'cancelar' })).corpo.status.nome, 'Cancelado');
});

test('encerrar: fluxo sem o destino devolve as transições; repetir com uma delas; id fora da lista ou que não encerra = 400', async () => {
  T('AAA-1', { fluxo: 'SEM_CONCLUIR' });
  const r = await envia('AAA-1', FIM);
  assert.equal(r.corpo.codigo, 'sem-transicao'); assert.deepEqual(r.corpo.transicoes, [{ id: '101', nome: 'Cancelar', para: 'Cancelado', categoria: 'done' }]); assert.equal(escritas().length, 0);
  T('AAA-2', { fluxo: 'SEM_CONCLUIR', status: 'A fazer' });
  for (const id of ['999', '11']) { const x = await envia('AAA-2', { ...FIM, transitionId: id }); assert.equal(x.status, 400); } assert.equal(escritas().length, 0);
  assert.equal((await envia('AAA-1', { ...FIM, transitionId: '101' })).corpo.status.nome, 'Cancelado');
});

test('encerrar: proposta (Ganha/Perdida) e marketing (No ar) não são encerrados no chute — a pessoa escolhe o status', async () => {
  const pv = T('PV-1', { fluxo: 'PV' }); const mkt = T('MKT-1', { fluxo: 'MKT' });
  let r = await envia('PV-1', FIM); assert.deepEqual([r.corpo.codigo, r.corpo.transicoes.map((x) => x.para)], ['sem-transicao', ['Ganha', 'Perdida']]);
  r = await envia('MKT-1', FIM); assert.deepEqual([r.corpo.codigo, r.corpo.transicoes.map((x) => x.para)], ['sem-transicao', ['No ar']]);
  assert.equal(escritas().length, 0); assert.deepEqual([pv.status, mkt.status], ['Em andamento', 'Em andamento']);
  assert.equal((await envia('PV-1', { ...FIM, transitionId: '71' })).corpo.status.nome, 'Perdida'); assert.equal((await envia('MKT-1', { ...FIM, transitionId: '81' })).corpo.status.nome, 'No ar');
});

test('conferir com `destinos`: diz para onde o encerrar levaria, sem escrever; sem as transições não inventa', async () => {
  T('AAA-1', {}); T('PV-1', { fluxo: 'PV' }); T('AAA-2', { status: 'Concluído' });
  const d = async (k) => (await envia(k, { acao: 'conferir', destinos: true })).corpo;
  let r = await d('AAA-1'); assert.deepEqual([r.destinos.concluir.para, r.destinos.cancelar.para, r.transicoes.map((x) => x.para)], ['Concluído', 'Cancelado', ['Cancelado', 'Concluído']]);
  r = await d('PV-1'); assert.deepEqual([r.destinos, r.transicoes.map((x) => x.para)], [{ concluir: null, cancelar: null }, ['Ganha', 'Perdida']]);
  assert.ok(!('destinos' in await d('AAA-2'))); jira.estado.intercepta = (m, c) => (c.endsWith('/transitions') ? [500, {}] : null);
  r = await d('AAA-1'); assert.deepEqual([r.ok, 'destinos' in r], [true, false]); assert.equal(escritas().length, 0);
});

test('encerrar: recusa do Jira, resposta duvidosa e 401 depois da transição', async () => {
  const tr = (resp) => { jira.estado.intercepta = (m, c, corpo, segue) => (m === 'POST' && c.endsWith('/transitions') ? resp(segue) : null); };
  let t = T('AAA-1', {});
  tr(() => [400, { errorMessages: [], errors: { customfield_1: 'Informe o motivo.' } }]);
  let r = await envia('AAA-1', FIM); assert.deepEqual([r.corpo.codigo, r.corpo.erro], ['recusa', 'Informe o motivo.']);
  { const w = T('DDD-1', {}); tr(() => { w.status = 'Concluído'; w.cat = 'done'; return [400, { errorMessages: ['transição indisponível'] }]; });   // o mesmo pedido chegou duas vezes: a 2ª acha encerrado
    r = await envia('DDD-1', FIM); assert.deepEqual([r.corpo.ok, r.corpo.ja, w.comentarios.length], [true, true, 0]); }
  tr(() => [401, {}]); r = await envia('AAA-1', FIM); assert.equal(r.corpo.precisaToken, true);           // recusada: nada gravado, pode repetir
  jira.estado.registro.length = 0; tr(() => [500, {}]);
  r = await envia('AAA-1', FIM); assert.equal(r.corpo.codigo, 'nao-confirmado'); assert.equal(jira.pedidos('POST', /transitions/).length, 1); assert.equal(t.comentarios.length, 0);
  tr((segue) => { segue(); return [500, {}]; });
  r = await envia('AAA-1', FIM); assert.deepEqual([r.corpo.ok, r.corpo.status.nome, t.comentarios.length], [true, 'Concluído', 1]);
  t = T('CCC-1', { labels: ['triagem-backlog'] }); let foi = false;                                          // aceita e, a partir daí, tudo 401
  jira.estado.intercepta = (m, c) => { if (foi) return [401, {}]; if (m === 'POST' && c.endsWith('/transitions')) foi = true; return null; };
  r = await envia('CCC-1', FIM);
  assert.equal(r.status, 200); assert.ok(!r.corpo.precisaToken); assert.deepEqual([r.corpo.ok, r.corpo.status.categoria, r.corpo.status.presumido, r.corpo.comentario], [true, 'done', true, null]);
  assert.deepEqual(r.corpo.avisos, ['sem-categoria', 'sem-tirar-rotulo']); assert.deepEqual(r.corpo.tg, { m: 'backlog', rev: '' });
});

test('encerrar em lote: gestor, admin e gerente DO projeto podem; os outros não, e na dúvida ninguém', async () => {
  const lote = async (k, c, eu) => { cacheClear(''); cfg(c); jira.estado.eu = { accountId: eu, emailAddress: `${eu}@exemplo.invalid`, displayName: eu }; return envia(k, { ...FIM, lote: true }); };
  const c = { gestores: ['acc-gestor'], papeis: { 'acc-adm': ['admin'], 'acc-neg': ['negocio'] }, projGerentes: { AAA: ['acc-ger'], BBB: ['ger2@exemplo.invalid'] } };
  T('AAA-1', {}); T('BBB-1', {});
  for (const [k, eu] of [['AAA-1', 'acc-con'], ['AAA-1', 'acc-neg'], ['BBB-1', 'acc-ger'], ['AAA-1', 'ger2']]) {
    const r = await lote(k, c, eu); assert.deepEqual([r.status, r.corpo.codigo], [403, 'papel'], `${eu} em ${k}`);
  }
  assert.equal(escritas().length, 0);
  assert.equal((await lote('AAA-1', c, 'acc-ger')).corpo.ok, true); assert.equal((await lote('BBB-1', c, 'ger2')).corpo.ok, true);
  T('AAA-2', {}); assert.equal((await lote('AAA-2', c, 'acc-adm')).corpo.ok, true);
  T('AAA-3', {}); assert.equal((await lote('AAA-3', c, 'acc-gestor')).corpo.ok, true);
  // chave antiga de um ticket que mudou de projeto: vale o projeto em que ele está
  T('AAA-4', { project: 'BBB' }); assert.equal((await lote('AAA-4', c, 'acc-ger')).corpo.codigo, 'papel');
  // sem lote, qualquer pessoa encerra UM (como já podia pela mudança de status)
  T('AAA-5', {}); cfg(c); jira.estado.eu.accountId = 'acc-con'; assert.equal((await envia('AAA-5', FIM)).corpo.ok, true);
  T('AAA-6', {}); cacheClear(''); jira.estado.registro.length = 0; sb.falhar = () => true;
  const r = await envia('AAA-6', { ...FIM, lote: true }); assert.deepEqual([r.status, r.corpo.ok], [502, false]); assert.equal(escritas().length, 0);
});

test('conferir só lê; resposta traz status e classificação', async () => {
  T('AAA-1', { labels: ['triagem-backlog', 'triagem-revisar-2027-03-01'] });
  const r = await envia('AAA-1', { acao: 'conferir' });
  assert.deepEqual(r.corpo, { ok: true, status: { nome: 'Em andamento', categoria: 'indeterminate' }, tg: { m: 'backlog', rev: '2027-03-01' }, acao: 'conferir', issue: 'AAA-1' });
  assert.equal(escritas().length, 0); assert.ok(![...sb.rows.keys()].includes('marcas_listas'));
  await envia('AAA-1', { acao: 'limpar' }); assert.ok(sb.rows.has('marcas_listas'));
});

test('comentar com `interno` continua como era: AMS = nota interna, categoria que o Jira não deu = pública', async () => {
  const comenta = (k) => chama(transicao, { method: 'POST', body: { issue: k, comentar: true, interno: true, texto: 'oi', email: 'gestor@exemplo.invalid', token: 'x' } });
  T('AMS-1', {}); jira.estado.projetos.AMS = { nome: 'A', categoria: 'Parceria - AMS' };
  assert.equal((await comenta('AMS-1')).corpo.interno, true);
  const t = T('OUT-1', {}); jira.estado.intercepta = (m, c) => (c.includes('/project/') ? [500, {}] : null);
  assert.equal((await comenta('OUT-1')).corpo.ok, true); assert.ok(!t.comentarios[0].properties);
});

// ================================================================================================================ cobrança: postos de lado fora dos parados
const { contaAbertos, calculaFoto } = await import('../api/_lib/semanal.js');
const { calculaSaude } = await import('../api/_lib/kpi.js');
const tgDe = (m, rev) => ({ m, rev, vencida: rev <= HOJE });
const parado = (k, x) => ({ k, p: 'AAA', t: 'Tarefa', statCat: 'indeterminate', up: '2026-12-01T10:00:00.000-0300', venc: '', respId: 'acc-ana', est: 0, descLen: 80, ...x });
const PARADOS = [parado('AAA-1'), parado('AAA-2', { tg: tgDe('despriorizado', '2027-01-15') }), parado('AAA-3', { tg: tgDe('backlog', '2027-01-15') }), parado('AAA-4', { tg: tgDe('despriorizado', HOJE) }), parado('AAA-5', { tg: tgDe('fantasma', '2027-01-15') })];

test('fotos: ⏸/📦 com a revisão no futuro não contam como parado; vencida, 👻 e sem rótulo contam', () => {
  const c = contaAbertos(PARADOS, HOJE, 5); assert.equal(c.parados, 3); assert.equal(c.n, 5); assert.equal(c.semVenc, 5);
  assert.equal(contaAbertos(PARADOS, '2027-01-15', 5).parados, 5);                       // no dia da revisão voltam a contar
  const foto = calculaFoto({ seg: '2026-12-21', fotoEm: '2026-12-25T18:00:00Z', cfg: {}, abertos: PARADOS, usuarios: { 'acc-ana': { nome: 'Ana' } }, projetosCat: { AAA: { nome: 'A', categoria: '' } }, parado: 5 });
  assert.deepEqual([foto.time.parados, foto.projetos.AAA.parados, foto.projetos.AAA.porPessoa['acc-ana'].parados, foto.pessoas['acc-ana'].parados], [3, 3, 3, 3]);
  assert.ok(!JSON.stringify(foto).includes('"tg"'));                                     // o formato da foto não muda
});

test('KPIs: a saúde da semana usa a mesma conta', () => {
  const s = calculaSaude({ abertos: PARADOS, hoje: HOJE, parado: 5 });
  assert.equal(s.parados, 3); assert.equal(s.porProj.AAA.parados, 3);
});
