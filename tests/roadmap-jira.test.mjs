// Testes da lib do roadmap → Jira (api/_lib/roadmapJira.js) contra o Jira falso por HTTP (tests/jira-falso.mjs). Nada de rede externa.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as rj from '../api/_lib/roadmapJira.js';   // namespace: um export que faltar reprova só o teste que o usa
import { criaJiraFalso, transicoesDe, CAMPO_MOTIVO } from './jira-falso.mjs';

let jira;

before(async () => {
  jira = await criaJiraFalso();
  process.env.JIRA_BASE_URL = jira.base;
  process.env.JIRA_EMAIL = 'teste@exemplo.invalid';
  process.env.JIRA_API_TOKEN = 'token-ficticio';
});
after(async () => { await jira.fecha(); });
beforeEach(() => {
  for (const k of Object.keys(rj.RJ_DEPS)) delete rj.RJ_DEPS[k];
  rj.RJ_DEPS.pausa = async () => {};
  rj.RJ_DEPS.timeoutMs = 2000;
});

// ---------------------------------------------------------------------------------------------------------------------------------
// Apoio
// ---------------------------------------------------------------------------------------------------------------------------------
const item = (id, s = 'planejado') => ({ id, s, t: `Item ${id}`, d: `Descrição do ${id}` });
const ADF = { type: 'doc', version: 1, content: [{ type: 'rule' }] };
// História já adotada (a propriedade bate com o item): só o status/rótulo geram ação.
function historia(id, status, extra = {}) {
  const it = item(id);
  return jira.semeia({
    status, labels: ['dexterity-hub', 'roadmap', `roadmap-${id}`, ...(extra.rotulos || [])], summary: rj.rjResumoDe(it), description: ADF,
    prop: { h: rj.rjHashDesc(it.d), r: rj.rjHashResumo(rj.rjResumoDe(it)) }, resolution: extra.resolucao ? { name: extra.resolucao } : null,
  });
}
// forcar: com poucas histórias no falso, uma saída já passa dos 20% do freio
const roda = (itens, saidas = []) => rj.rjSincroniza(itens, { saidas, forcar: true });
const outro = item('R900');   // item sem relação com o caso (o array do app nunca é vazio)
const semeiaOutro = () => historia('R900', 'A fazer');
const pedidos = (metodo, re) => jira.estado.registro.filter((p) => p.metodo === metodo && re.test(p.caminho));
const transicoesFeitas = (key) => pedidos('POST', new RegExp(`/issue/${key}/transitions$`));
const textoAdf = (adf) => (adf && adf.content || []).flatMap((p) => p.content || []).map((c) => c.text).join('\n');

// ---------------------------------------------------------------------------------------------------------------------------------
// 1. rjEscolheTransicao (listas reais do fluxo novo e do antigo)
// ---------------------------------------------------------------------------------------------------------------------------------
const ESCOLHAS = [
  ['NOVO', 'A fazer', 'andamento', '11'],
  ['NOVO', 'A fazer', 'cancelar', '101'],
  ['NOVO', 'A fazer', 'concluir', null],
  ['NOVO', 'Em andamento', 'concluir', '51'],
  ['NOVO', 'Em andamento', 'andamento', null],
  ['NOVO', 'Em Validação', 'concluir', '31'],
  ['NOVO', 'Aguardando retorno', 'concluir', null],
  ['NOVO', 'Concluído', 'reabrir', '81'],
  ['NOVO', 'Cancelado', 'reabrir', '91'],
  ['ANTIGO', 'A fazer', 'andamento', '21'],
  ['ANTIGO', 'Fazendo', 'concluir', '41'],
  ['ANTIGO', 'A fazer', 'cancelar', null],
  ['ANTIGO', 'Feito', 'reabrir', '11'],
];
for (const [fluxo, status, destino, esperado] of ESCOLHAS) {
  test(`rjEscolheTransicao: fluxo ${fluxo}, de "${status}" para ${destino} → ${esperado ?? 'nenhuma'}`, () => {
    const t = rj.rjEscolheTransicao(transicoesDe(fluxo, status), destino);
    assert.equal(t ? t.id : null, esperado);
  });
}
test('rjEscolheTransicao: transição com isAvailable:false é ignorada', () => {
  const lista = transicoesDe('NOVO', 'A fazer').map((t) => (t.id === '101' ? { ...t, isAvailable: false } : t));
  assert.equal(rj.rjEscolheTransicao(lista, 'cancelar'), null);
});
test('rjEscolheTransicao: sem "Iniciar", em andamento não vira "Aguardando retorno" (nunca adivinha pelo que sobrou)', () => {
  const lista = transicoesDe('NOVO', 'A fazer').filter((t) => t.id !== '11');
  assert.deepEqual(lista.map((t) => t.to.name).sort(), ['Aguardando retorno', 'Cancelado']);
  assert.equal(rj.rjEscolheTransicao(lista, 'andamento'), null);
  assert.equal(rj.rjEscolheTransicao(lista, 'reabrir'), null);
});
test('rjEscolheTransicao: entrada inválida ou destino desconhecido → null', () => {
  for (const x of [undefined, null, {}, 'x', [], [null], [{}], [{ id: '1' }]]) assert.equal(rj.rjEscolheTransicao(x, 'concluir'), null);
  assert.equal(rj.rjEscolheTransicao(transicoesDe('NOVO', 'A fazer'), 'voar'), null);
});

// ---------------------------------------------------------------------------------------------------------------------------------
// 2. rjPlano
// ---------------------------------------------------------------------------------------------------------------------------------
const h = (status, statusNome, labels = []) => ({
  key: 'JI-1', id: 'R101', status, statusNome, labels, resumo: rj.rjResumoDe(item('R101')),
  prop: { h: rj.rjHashDesc(item('R101').d), r: rj.rjHashResumo(rj.rjResumoDe(item('R101'))) }, temRegua: true,
});

test('rjPlano: a transição para em andamento leva o destino, não um id', () => {
  const { acoes } = rj.rjPlano([item('R101', 'fazendo')], [h('new', 'A fazer')]);
  assert.deepEqual(acoes, [{ tipo: 'transicao', id: 'R101', key: 'JI-1', para: 'andamento' }]);
});
test('rjPlano: História em status "Cancelado" (sem rótulo) que está no array é reaberta, sem tirar rótulo', () => {
  const { acoes } = rj.rjPlano([item('R101')], [h('done', 'Cancelado')]);
  assert.deepEqual(acoes, [{ tipo: 'reabrir', id: 'R101', key: 'JI-1', rotulo: false }]);
});
test('rjPlano: Concluído com rótulo cancelado que está no array é reaberto, tirando o rótulo', () => {
  const { acoes } = rj.rjPlano([item('R101')], [h('done', 'Concluído', ['cancelado'])]);
  assert.deepEqual(acoes, [{ tipo: 'reabrir', id: 'R101', key: 'JI-1', rotulo: true }]);
});
test('rjPlano: História em "Cancelado" fora do array fica intocada', () => {
  assert.deepEqual(rj.rjPlano([item('R900')], [h('done', 'Cancelado')], ['R101']).acoes.filter((a) => a.id === 'R101'), []);
});
test('rjPlano: Concluído sem rótulo que está no array fica intocado', () => {
  assert.deepEqual(rj.rjPlano([item('R101')], [h('done', 'Concluído')]).acoes, []);
});

// ---------------------------------------------------------------------------------------------------------------------------------
// 3. entregue
// ---------------------------------------------------------------------------------------------------------------------------------
test('entregue (fluxo novo): vai para Concluído com resolução da transição e comentário', async () => {
  jira.reinicia('NOVO');
  const i = historia('R101', 'Em andamento'); semeiaOutro();
  const r = await roda([outro], ['R101']);
  assert.equal(i.status, 'Concluído');
  assert.deepEqual(i.resolution, { name: 'Done' });
  assert.equal(pedidos('PUT', new RegExp(`/issue/${i.key}$`)).length, 0, 'nenhuma chamada de resolução é necessária');
  assert.equal(textoAdf(i.comentarios[0]), rj.RJ_COM_SAIDA);
  assert.equal(r.contagens.entregue, 1);
  assert.equal(r.ok, true);
});
test('entregue (fluxo antigo): vai para Feito com resolução e comentário', async () => {
  jira.reinicia('ANTIGO');
  const i = historia('R101', 'Fazendo'); semeiaOutro();
  const r = await roda([outro], ['R101']);
  assert.equal(i.status, 'Feito');
  assert.deepEqual(i.resolution, { name: 'Done' });
  assert.equal(textoAdf(i.comentarios[0]), rj.RJ_COM_SAIDA);
  assert.equal(r.contagens.entregue, 1);
  assert.equal(r.avisos.semResolucao, 0);
});

// ---------------------------------------------------------------------------------------------------------------------------------
// 4 a 7. cancelar
// ---------------------------------------------------------------------------------------------------------------------------------
test('cancelar (fluxo novo): vai para Cancelado com o motivo, comentário e sem o rótulo', async () => {
  jira.reinicia('NOVO');
  const i = historia('R101', 'A fazer'); semeiaOutro();
  const r = await roda([outro], ['R101']);
  assert.equal(i.status, 'Cancelado');
  assert.ok(!i.labels.includes('cancelado'), 'o rótulo cancelado não é posto');
  const [t] = transicoesFeitas(i.key);
  assert.equal(textoAdf(t.corpo.fields[CAMPO_MOTIVO]), rj.RJ_COM_CANCELA);
  assert.equal(t.corpo.fields[CAMPO_MOTIVO].type, 'doc');
  assert.equal(pedidos('PUT', new RegExp(`/issue/${i.key}$`)).length, 0, 'nem rótulo nem resolução');
  assert.equal(textoAdf(i.comentarios[0]), rj.RJ_COM_CANCELA);
  assert.equal(r.contagens.cancelar, 1);
  assert.equal(r.avisos.semMotivo, 0);
});
test('cancelar (fluxo antigo): Feito + "Won\'t Do" + rótulo posto só DEPOIS da transição', async () => {
  jira.reinicia('ANTIGO');
  const i = historia('R101', 'A fazer'); semeiaOutro();
  const r = await roda([outro], ['R101']);
  assert.equal(i.status, 'Feito');
  assert.deepEqual(i.resolution, { name: "Won't Do" });
  assert.ok(i.labels.includes('cancelado'));
  const reg = jira.estado.registro;
  const iTr = reg.findIndex((p) => p.metodo === 'POST' && p.caminho.endsWith(`/${i.key}/transitions`));
  const iRot = reg.findIndex((p) => p.metodo === 'PUT' && p.caminho.endsWith(`/issue/${i.key}`) && p.corpo.update && p.corpo.update.labels);
  assert.ok(iTr >= 0 && iRot > iTr, `o PUT do rótulo (${iRot}) vem depois do POST da transição (${iTr})`);
  assert.equal(textoAdf(i.comentarios[0]), rj.RJ_COM_CANCELA);
  assert.equal(r.contagens.cancelar, 1);
});
test('cancelar sem transição: só aviso, nada é escrito na História e as outras ações seguem', async () => {
  jira.reinicia('SEM_SAIDA');
  const alvo = historia('R101', 'A fazer'); const vizinha = historia('R102', 'A fazer');
  const r = await roda([item('R102', 'fazendo')], ['R101']);
  assert.equal(r.avisos.semTransicao, 1);
  assert.equal(r.contagens.erros, 0);
  assert.equal(r.ok, true);
  assert.deepEqual(r.ids.semTransicao, ['R101']);
  assert.equal(r.ids.cancelar, undefined);
  assert.equal(r.contagens.cancelar, 0);
  assert.equal(alvo.status, 'A fazer');
  assert.ok(!alvo.labels.includes('cancelado'));
  assert.equal(alvo.comentarios.length, 0);
  assert.equal(jira.estado.registro.filter((p) => p.metodo !== 'GET' && p.caminho.includes(`/issue/${alvo.key}`)).length, 0);
  assert.equal(vizinha.status, 'Em andamento');
  assert.equal(r.contagens.transicao, 1);
});
test('cancelar com o motivo recusado (400): repete sem o campo e cancela, com aviso', async () => {
  jira.reinicia('NOVO');
  jira.estado.recusaMotivo = true;
  const i = historia('R101', 'A fazer'); semeiaOutro();
  const r = await roda([outro], ['R101']);
  assert.equal(i.status, 'Cancelado');
  assert.equal(r.avisos.semMotivo, 1);
  assert.equal(r.contagens.erros, 0);
  assert.equal(r.contagens.cancelar, 1);
  const tr = transicoesFeitas(i.key);
  assert.equal(tr.length, 2);
  assert.equal(tr[1].corpo.fields, undefined);
});

// ---------------------------------------------------------------------------------------------------------------------------------
// 8 e 9. em andamento
// ---------------------------------------------------------------------------------------------------------------------------------
test('transição (fluxo novo): vai para Em andamento, nunca para Aguardando retorno', async () => {
  jira.reinicia('NOVO');
  const i = historia('R101', 'A fazer');
  const r = await roda([item('R101', 'fazendo')]);
  assert.equal(i.status, 'Em andamento');
  assert.equal(r.contagens.transicao, 1);
  assert.equal(r.contagens.erros, 0);
});
test('transição (fluxo antigo): vai para Fazendo, nunca para Em análise', async () => {
  jira.reinicia('ANTIGO');
  const i = historia('R101', 'A fazer');
  const r = await roda([item('R101', 'fazendo')]);
  assert.equal(i.status, 'Fazendo');
  assert.equal(r.contagens.transicao, 1);
});
test('criar + fazendo (fluxo novo): cria e deixa Em andamento', async () => {
  jira.reinicia('NOVO');
  const r = await roda([item('R101', 'fazendo')]);
  const i = jira.estado.issues.get(r.criadas.R101);
  assert.equal(i.status, 'Em andamento');
  assert.equal(r.contagens.criar, 1);
  assert.equal(r.avisos.semTransicao, 0);
});

// ---------------------------------------------------------------------------------------------------------------------------------
// 10. reabrir
// ---------------------------------------------------------------------------------------------------------------------------------
test('reabrir (fluxo novo): de Cancelado volta para A fazer com a resolução limpa', async () => {
  jira.reinicia('NOVO');
  const i = historia('R101', 'Cancelado', { resolucao: "Won't Do" });
  const r = await roda([item('R101')]);
  assert.equal(i.status, 'A fazer');
  assert.equal(i.resolution, null);
  assert.equal(r.contagens.reabrir, 1);
  assert.equal(r.avisos.reabertaEmAndamento, 0);
  assert.equal(pedidos('PUT', new RegExp(`/issue/${i.key}$`)).filter((p) => p.corpo.update).length, 0, 'não havia rótulo para tirar');
  assert.equal(textoAdf(i.comentarios[0]), rj.RJ_COM_REABRE);
});
test('reabrir (fluxo antigo): de Feito com rótulo volta para A fazer, sem rótulo e sem resolução', async () => {
  jira.reinicia('ANTIGO');
  const i = historia('R101', 'Feito', { rotulos: ['cancelado'], resolucao: "Won't Do" });
  const r = await roda([item('R101')]);
  assert.equal(i.status, 'A fazer');
  assert.ok(!i.labels.includes('cancelado'));
  assert.equal(i.resolution, null);
  assert.equal(r.contagens.reabrir, 1);
});
test('reabrir (fluxo novo): cancelada à moda antiga volta Em andamento e a transição seguinte não vira aviso', async () => {
  jira.reinicia('NOVO');
  const i = historia('R101', 'Concluído', { rotulos: ['cancelado'], resolucao: "Won't Do" });
  const r = await roda([item('R101', 'fazendo')]);
  assert.equal(i.status, 'Em andamento');
  assert.ok(!i.labels.includes('cancelado'));
  assert.equal(i.resolution, null);
  assert.equal(r.avisos.reabertaEmAndamento, 1);
  assert.equal(r.avisos.semTransicao, 0);
  assert.equal(r.contagens.reabrir, 1);
  assert.equal(r.contagens.transicao, 1);
  assert.equal(r.contagens.erros, 0);
  assert.equal(transicoesFeitas(i.key).length, 1, 'a transição seguinte não chama o Jira');
});

test('reabrir sem transição: um aviso por História e o resto do plano dela espera (nada é escrito numa História encerrada)', async () => {
  jira.reinicia('SEM_SAIDA');
  const a = historia('R101', 'Cancelado'); const b = historia('R102', 'Cancelado');
  const r = await roda([item('R101', 'fazendo'), item('R102', 'avaliacao')]);   // plano: reabrir + transicao · reabrir + rótulo em-avaliacao
  assert.equal(r.avisos.semTransicao, 2);
  assert.deepEqual(r.ids.semTransicao, ['R101', 'R102']);
  assert.equal(r.contagens.erros, 0);
  assert.equal(r.ok, true);
  assert.deepEqual([r.contagens.reabrir, r.contagens.transicao, r.contagens.rotulo], [0, 0, 0]);
  assert.equal(a.status, 'Cancelado');
  assert.ok(!b.labels.includes('em-avaliacao'));
  assert.equal(jira.estado.registro.filter((p) => p.metodo !== 'GET' && p.caminho.includes('/issue/')).length, 0, 'nenhuma escrita');
});
test('reabrir (fluxo novo): cancelada à moda antiga que volta Em andamento não ganha o rótulo em-avaliacao', async () => {
  jira.reinicia('NOVO');
  const i = historia('R101', 'Concluído', { rotulos: ['cancelado'], resolucao: "Won't Do" });
  const r = await roda([item('R101', 'avaliacao')]);   // plano: reabrir + rótulo em-avaliacao (o plano não sabe onde a reabertura cai)
  assert.equal(i.status, 'Em andamento');
  assert.ok(!i.labels.includes('cancelado'));
  assert.ok(!i.labels.includes('em-avaliacao'), 'em-avaliacao é só de quem ainda não começou');
  assert.equal(r.contagens.reabrir, 1);
  assert.equal(r.contagens.rotulo, 0);
  assert.equal(r.avisos.semTransicao, 0);
  assert.equal(r.contagens.erros, 0);
});

// ---------------------------------------------------------------------------------------------------------------------------------
// 11. entregue sem transição
// ---------------------------------------------------------------------------------------------------------------------------------
test('entregue sem transição (Aguardando retorno): aviso, sem erro e sem comentário', async () => {
  jira.reinicia('NOVO');
  const i = historia('R101', 'Aguardando retorno'); semeiaOutro();
  const r = await roda([outro], ['R101']);
  assert.equal(i.status, 'Aguardando retorno');
  assert.equal(r.avisos.semTransicao, 1);
  assert.deepEqual(r.ids.semTransicao, ['R101']);
  assert.equal(r.ids.entregue, undefined);
  assert.equal(r.contagens.entregue, 0);
  assert.equal(r.contagens.erros, 0);
  assert.equal(r.ok, true);
  assert.equal(i.comentarios.length, 0);
});

// ---------------------------------------------------------------------------------------------------------------------------------
// 12. orçamento
// ---------------------------------------------------------------------------------------------------------------------------------
test('orçamento: o pior caso declarado de todo tipo cabe no orçamento da função', () => {
  const tipos = Object.keys(rj.rjContagens([])).filter((t) => t !== 'erros');
  for (const t of tipos) {
    assert.ok(rj.RJ_PIOR_CHAMADAS[t] >= 1, `${t} sem pior caso declarado`);
    assert.ok(rj.RJ_PIOR_CHAMADAS[t] * rj.RJ_TIMEOUT_MS <= rj.RJ_ORCAMENTO_MS, `${t} não cabe no orçamento`);
  }
});
// Roda UMA ação e compara o número real de requisições com o declarado.
async function conta(acao, esperado) {
  jira.estado.registro.length = 0;
  const r = await rj.rjAplica([acao], {});
  const n = jira.estado.registro.length;
  assert.equal(r.contagens[acao.tipo], 1, `${acao.tipo} não foi concluída`);
  assert.equal(n, esperado, `${acao.tipo}: ${n} requisições`);
  assert.ok(n <= rj.RJ_PIOR_CHAMADAS[acao.tipo], `${acao.tipo}: ${n} > declarado ${rj.RJ_PIOR_CHAMADAS && rj.RJ_PIOR_CHAMADAS[acao.tipo]}`);
  return r;
}
test('orçamento: cancelar no fluxo antigo com as duas resoluções recusadas faz 6 chamadas', async () => {
  jira.reinicia('ANTIGO'); jira.estado.recusaResolucao = true;
  const i = historia('R101', 'A fazer');
  const r = await conta({ tipo: 'cancelar', id: 'R101', key: i.key }, 6);
  assert.equal(r.avisos.semResolucao, 1);
  assert.equal(i.status, 'Feito');
});
test('orçamento: entregue no fluxo antigo com as duas resoluções recusadas faz 6 chamadas', async () => {
  jira.reinicia('ANTIGO'); jira.estado.recusaResolucao = true;
  const i = historia('R101', 'Fazendo');
  const r = await conta({ tipo: 'entregue', id: 'R101', key: i.key }, 6);
  assert.equal(r.avisos.semResolucao, 1);
  assert.equal(i.status, 'Feito');
});
test('orçamento: reabrir com rótulo faz 5 chamadas', async () => {
  jira.reinicia('NOVO');
  const i = historia('R101', 'Concluído', { rotulos: ['cancelado'] });
  await conta({ tipo: 'reabrir', id: 'R101', key: i.key, rotulo: true }, 5);
  assert.equal(i.status, 'Em andamento');
});
test('orçamento: criar + fazendo faz 4 chamadas', async () => {
  jira.reinicia('NOVO');
  await conta({ tipo: 'criar', id: 'R101', item: item('R101', 'fazendo') }, 4);
  assert.equal([...jira.estado.issues.values()][0].status, 'Em andamento');
});
test('orçamento: cancelar no fluxo novo com o motivo recusado faz 4 chamadas', async () => {
  jira.reinicia('NOVO'); jira.estado.recusaMotivo = true;
  const i = historia('R101', 'A fazer');
  await conta({ tipo: 'cancelar', id: 'R101', key: i.key }, 4);
  assert.equal(i.status, 'Cancelado');
});

// ---------------------------------------------------------------------------------------------------------------------------------
// 13. falhas do Jira no meio do caminho, telas diferentes e corte pelo orçamento (revisão independente de 2026-12-25)
// ---------------------------------------------------------------------------------------------------------------------------------
test('rjEscolheTransicao: cancelar só aceita destino encerrado (um "Cancelamento solicitado" em andamento não serve)', () => {
  const pedido = { id: '7', to: { name: 'Cancelamento solicitado', statusCategory: { key: 'indeterminate' } } };
  const lista = [pedido, ...transicoesDe('NOVO', 'A fazer')];
  assert.equal(rj.rjEscolheTransicao(lista, 'cancelar').id, '101');
  assert.equal(rj.rjEscolheTransicao([pedido], 'cancelar'), null);
});
test('rjPlano: as saídas vêm primeiro (só existem na rodada do deploy; o resto o plano refaz em qualquer rodada)', () => {
  const s = { ...h('indeterminate', 'Em andamento'), key: 'JI-2', id: 'R102' }; const c = { ...h('new', 'A fazer'), key: 'JI-3', id: 'R103' };
  const { acoes } = rj.rjPlano([item('R101', 'fazendo'), item('R104')], [h('new', 'A fazer'), s, c], ['R102', 'R103']);
  assert.deepEqual(acoes.map((a) => `${a.tipo} ${a.id}`), ['entregue R102', 'cancelar R103', 'transicao R101', 'criar R104']);
});
test('orçamento: saída que não cabe mais é adiada sozinha, sem segurar as outras ações', async () => {
  jira.reinicia('NOVO');
  rj.RJ_DEPS.timeoutMs = rj.RJ_TIMEOUT_MS;
  const i = historia('R101', 'Em andamento');
  const acoes = [{ tipo: 'entregue', id: 'R101', key: i.key }, { tipo: 'criar', id: 'R102', item: item('R102') }];
  const r = await rj.rjAplica(acoes, {}, { t0: Date.now() - 10000 });   // 10 s já gastos: 6 × 8 s não cabe em 55 s, 4 × 8 s cabe
  assert.equal(i.status, 'Em andamento');
  assert.equal(r.avisos.adiadas, 1);
  assert.deepEqual([r.contagens.entregue, r.contagens.criar], [0, 1]);
});
test('orçamento: as adiadas somam a saída que não coube e o resto cortado', async () => {
  jira.reinicia('NOVO');
  rj.RJ_DEPS.timeoutMs = rj.RJ_TIMEOUT_MS;
  const i = historia('R101', 'Em andamento');
  const criar = (id) => ({ tipo: 'criar', id, item: item(id) });
  const r = await rj.rjAplica([{ tipo: 'entregue', id: 'R101', key: i.key }, criar('R102'), criar('R103')], {}, { t0: Date.now() - 30000 });
  assert.equal(r.avisos.adiadas, 3);
  assert.equal(jira.estado.registro.length, 0);
});
test('reabrir que falha (HTTP 500): erro no item e o resto do plano daquela História espera', async () => {
  jira.reinicia('NOVO');
  const i = historia('R101', 'Cancelado', { resolucao: "Won't Do" }); const vizinha = historia('R102', 'A fazer');
  jira.estado.intercepta = (m, c) => (m === 'GET' && c.endsWith(`/${i.key}/transitions`) ? [500, {}] : null);
  const r = await roda([{ ...item('R101', 'avaliacao'), t: 'Título novo' }, item('R102', 'fazendo')]);   // reabrir + rótulo + resumo · transicao
  assert.equal(r.contagens.erros, 1);
  assert.deepEqual(r.ids.erros, [{ id: 'R101', tipo: 'reabrir', status: 500 }]);
  assert.equal(jira.estado.registro.filter((p) => p.metodo !== 'GET' && p.caminho.includes(`/issue/${i.key}`)).length, 0, 'nada é escrito na História encerrada');
  assert.equal(r.avisos.semTransicao, 0);
  assert.equal(vizinha.status, 'Em andamento', 'as outras Histórias seguem');
});
test('reabrir com a retirada do rótulo recusada: a reabertura vale (contada e comentada) e o rótulo vira aviso', async () => {
  jira.reinicia('NOVO');
  const i = historia('R101', 'Concluído', { rotulos: ['cancelado'], resolucao: "Won't Do" });
  jira.estado.intercepta = (m, c, corpo) => (m === 'PUT' && corpo.update && corpo.update.labels ? [500, {}] : null);
  const r = await roda([item('R101')]);
  assert.equal(i.status, 'Em andamento');
  assert.equal(r.contagens.erros, 0);
  assert.deepEqual(r.ids.reabrir, ['R101']);
  assert.equal(r.avisos.semTirarRotulo, 1);
  assert.equal(textoAdf(i.comentarios[0]), rj.RJ_COM_REABRE);
  jira.estado.intercepta = null;
  const r2 = await roda([item('R101')]);   // rodada seguinte: rótulo solto em História aberta
  assert.ok(!i.labels.includes('cancelado'));
  assert.equal(r2.contagens.rotulo, 1);
});
test('cancelar: a tela da transição sem o campo do motivo cancela sem mandar campo nenhum', async () => {
  jira.reinicia('NOVO');
  const i = historia('R101', 'A fazer'); semeiaOutro();
  jira.estado.intercepta = (m, c) => (m === 'GET' && c.endsWith(`/${i.key}/transitions`) ? [200, { transitions: transicoesDe('NOVO', 'A fazer') }] : null);
  const r = await roda([outro], ['R101']);
  assert.equal(i.status, 'Cancelado');
  const tr = transicoesFeitas(i.key);
  assert.equal(tr.length, 1);
  assert.equal(tr[0].corpo.fields, undefined);
  assert.equal(r.avisos.semMotivo, 0);
});
test('cancelar: o campo do motivo com outro id é achado pelo nome', async () => {
  jira.reinicia('NOVO');
  const i = historia('R101', 'A fazer'); semeiaOutro();
  const lista = [{ id: '101', to: { name: 'Cancelado', statusCategory: { key: 'done' } }, fields: { customfield_1: { name: 'Outro' }, customfield_2: { name: 'Motivo do cancelamento' } } }];
  jira.estado.intercepta = (m, c) => (c.endsWith(`/${i.key}/transitions`) ? (m === 'GET' ? [200, { transitions: lista }] : [204, null]) : null);
  await roda([outro], ['R101']);
  assert.deepEqual(Object.keys(transicoesFeitas(i.key)[0].corpo.fields), ['customfield_2']);
});
test('cancelar: falha que não é 400 não repete sem o motivo; vira erro e nada mais é escrito', async () => {
  jira.reinicia('NOVO');
  const i = historia('R101', 'A fazer'); semeiaOutro();
  jira.estado.intercepta = (m, c) => (m === 'POST' && c.endsWith(`/${i.key}/transitions`) ? [500, {}] : null);
  const r = await roda([outro], ['R101']);
  assert.equal(transicoesFeitas(i.key).length, 1);
  assert.equal(r.contagens.erros, 1);
  assert.equal(r.contagens.cancelar, 0);
  assert.equal(i.comentarios.length, 0);
  assert.ok(!i.labels.includes('cancelado'));
});
test('cancelar (fluxo antigo) com a transição recusada: sem o rótulo cancelado', async () => {
  jira.reinicia('ANTIGO');
  const i = historia('R101', 'A fazer'); semeiaOutro();
  jira.estado.intercepta = (m, c) => (m === 'POST' && c.endsWith(`/${i.key}/transitions`) ? [400, {}] : null);
  const r = await roda([outro], ['R101']);
  assert.equal(i.status, 'A fazer');
  assert.ok(!i.labels.includes('cancelado'), 'era o defeito do código antigo');
  assert.equal(r.contagens.erros, 1);
});
test('criar + fazendo sem "Iniciar": a História é criada (e contada) e só a ida para em andamento vira aviso', async () => {
  jira.reinicia('NOVO');
  jira.estado.intercepta = (m, c) => (m === 'GET' && c.endsWith('/transitions') ? [200, { transitions: [] }] : null);
  const r = await roda([item('R101', 'fazendo')]);
  assert.equal(jira.estado.issues.get(r.criadas.R101).status, 'A fazer');
  assert.equal(r.contagens.criar, 1);
  assert.deepEqual(r.ids.semTransicao, ['R101']);
  assert.equal(r.ok, true);
});
test('aviso do Teams (R243): sem transição não entra na mensagem', () => {
  const ev = rj.rjEventosDe({ contagens: rj.rjContagens([]), ids: { semTransicao: ['R101'] }, avisos: { semTransicao: 1 }, chaves: { R101: 'JI-1' } });
  assert.equal(rj.rjAvisoTem(ev), false);
});

// ---------------------------------------------------------------------------------------------------------------------------------
// 14. rota real com dry=1
// ---------------------------------------------------------------------------------------------------------------------------------
test('rota POST ?tipo=roadmap-jira&dry=1: contagens do plano e nenhuma escrita', async () => {
  jira.reinicia('NOVO');
  process.env.CRON_SECRET = 'segredo-de-teste';
  const { default: handler } = await import('../api/teams.js');
  historia('R102', 'A fazer');                  // transicao
  historia('R103', 'Em andamento');             // entregue
  historia('R104', 'A fazer');                  // cancelar
  historia('R105', 'Cancelado');                // reabrir
  for (let n = 0; n < 8; n += 1) historia(`R${200 + n}`, 'Concluído');   // volume: 2 saídas ficam abaixo do freio de 20%
  const corpo = { itens: [item('R101'), item('R102', 'fazendo'), item('R105')], saidas: ['R103', 'R104'] };
  const req = { method: 'POST', query: { tipo: 'roadmap-jira', dry: '1' }, headers: { authorization: 'Bearer segredo-de-teste' }, body: corpo };
  let saida = '';
  const res = { statusCode: 0, setHeader() {}, end(s) { saida = s; } };
  try { await handler(req, res); } finally { delete process.env.CRON_SECRET; }
  const j = JSON.parse(saida);
  assert.equal(res.statusCode, 200, saida);
  assert.equal(j.ok, true);
  assert.equal(j.dry, true);
  assert.deepEqual(j.contagens, { criar: 1, transicao: 1, rotulo: 0, resumo: 0, desc: 0, adotar: 0, entregue: 1, cancelar: 1, reabrir: 1, erros: 0 });
  assert.deepEqual(jira.estado.registro.map((p) => `${p.metodo} ${p.caminho}`), ['POST /rest/api/3/search/jql']);
});

// ---------------------------------------------------------------------------------------------------------------------------------
// 15. sem id de transição fixo
// ---------------------------------------------------------------------------------------------------------------------------------
test('a lib não tem mais tabela de ids de transição (RJ_TR)', () => {
  const fonte = fs.readFileSync(new URL('../api/_lib/roadmapJira.js', import.meta.url), 'utf8');
  assert.ok(!/\bRJ_TR\b/.test(fonte));
});
