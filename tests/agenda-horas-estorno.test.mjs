// ⏱ Horas de reunião não realizada (R363) — estornar e relançar (POST /api/apontar): o único caminho que apaga worklog. Handler real.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { criaMundo, ligaAvisos, UID, DIA, ANA, BETO, RELOGIO, travaId } from './agenda-horas-falso.mjs';

const lib = await import('../api/_lib/agendaHoras.js').catch(() => ({}));   // namespace: sem a lib, cada teste reprova sozinho
const { hubAssina } = await import('../api/_lib/sessao.js');
const T0 = Date.parse('2026-12-14T15:00:00Z');
let m;
beforeEach(() => { m = criaMundo(); RELOGIO.t = T0; globalThis.fetch = m.fetch; ligaAvisos(m, lib.AGH_DEPS || {}); });
const estorna = (ids, quem = ANA, o) => m.chama('apontar', { estornar: { uid: UID, itens: m.vistos(ids) } }, quem, o);
const registra = (quem = BETO, extra = {}) => m.chama('reunioes', { agtrava: 'cancelar', uid: UID, titulo: 'Copel — Status', dia: DIA, ...extra }, quem);
const desfaz = (quem = BETO) => m.chama('reunioes', { agtrava: 'cancelar', uid: UID, desfazer: 1 }, quem);
const relanca = (id, quem = ANA, o) => m.chama('apontar', { relancar: { uid: UID, id: String(id) } }, quem, o);
const lancadas = (extra = {}, quem = ANA) => m.chama('reunioes', { agtrava: 'lancadas', uid: UID, ...extra }, quem);
const meus = async (quem = ANA) => (await m.chama('reunioes', { aghoras: 'ler' }, quem)).itens;
const vivos = () => m.jira.wls.map((w) => w.id);
const codigos = (r) => (r.falhas || []).map((f) => `${f.id}:${f.codigo}`);
const posts = () => m.jira.registro.filter((r) => r.metodo === 'POST' && /worklog$/.test(r.caminho));
const noDelete = (resp) => (met) => (met === 'DELETE' ? resp : undefined);

// ------------------------------------------------------------------------------------------------ o caminho normal
test('estorna os escolhidos, com o token da pessoa, relendo cada um antes de apagar', async () => {
  m.poeTrava(); m.poeWl(1, ANA); m.poeWl(2, ANA, { hora: '15:30', seg: 5400, com: 'ajuste' }); m.poeWl(3, ANA); m.poeWl(4, BETO);
  m.poeConvite(1, ANA); m.poeConvite(4, BETO);
  const r = await estorna([1, 2]);
  assert.equal(r.status, 200); assert.equal(r.ok, true); assert.equal(r.guardado, true); assert.deepEqual(r.ja, []); assert.deepEqual(r.falhas, []);
  assert.deepEqual(r.feitos.map((f) => [f.id, f.seg, f.hora, f.com]), [['1', 3600, '14:00', 'Reunião: Copel — Status'], ['2', 5400, '15:30', 'ajuste']]);
  assert.deepEqual(vivos(), ['3', '4']);
  assert.ok(m.dels().every((d) => d.quem === ANA && /adjustEstimate=leave/.test(d.caminho)));
  const reg = m.jira.registro.map((x) => `${x.metodo} ${x.caminho.split('?')[0]}`);
  for (const id of [1, 2]) assert.ok(reg.indexOf(`GET /issue/COP-1/worklog/${id}`) < reg.indexOf(`DELETE /issue/COP-1/worklog/${id}`));
  assert.deepEqual(m.convites.map((c) => [c.worklog_id, c.status, c.erro]), [['1', 'recusado', 'horas estornadas (reunião não realizada)'], ['4', 'confirmado', '']]);
  assert.ok(m.sb.rows.get('marcas_horas')); assert.ok(m.sb.rows.get('marcas_listas'));
  const i = m.item(ANA); assert.equal(i.st, 'est'); assert.deepEqual(i.est.map((e) => [e.id, e.pre]), [['1', undefined], ['2', undefined]]);
  assert.equal(m.linha(BETO), null);
  assert.ok(m.trava().canc.av.accs.includes('acc:ana'));   // se o registro for desfeito, ela é avisada
});
test('o aviso pendente desconta o que saiu e só acaba quando sai tudo', async () => {
  m.poeTrava(); m.poeWl(1, ANA); m.poeWl(2, ANA, { seg: 1800, com: 'outro' }); await lancadas({ avisar: 1 }, BETO);
  assert.deepEqual([m.item(ANA).st, m.item(ANA).seg, m.item(ANA).n], ['pend', 5400, 2]);
  await estorna(1); assert.deepEqual([m.item(ANA).st, m.item(ANA).seg, m.item(ANA).n], ['pend', 1800, 1]);
  await estorna(2); assert.deepEqual([m.item(ANA).st, m.item(ANA).seg, m.item(ANA).n, m.item(ANA).est.length], ['est', 0, 0, 2]);
});

// ------------------------------------------------------------------------------------------------ nenhuma certeza a menos
test('nenhum DELETE: sem o 🚫, sem ticket, sem registro ou com o registro ilegível', async () => {
  m.poeWl(1, ANA);
  assert.equal((await estorna(1)).codigo, 'nao-cancelada');
  m.poeTrava({ canc: undefined }); assert.equal((await estorna(1)).codigo, 'nao-cancelada');
  m.poeTrava({ estado: 'nao' }); assert.equal((await estorna(1)).codigo, 'sem-ticket');
  m.poeTrava({ dia: '' }); assert.equal((await estorna(1)).codigo, 'sem-ticket');
  m.poeTrava(); m.sbFalha = (met, tab, q) => met === 'GET' && q.includes('agtk_');
  const r = await estorna(1); assert.equal(r.ok, false); assert.equal(r.codigo, 'banco');
  assert.equal(m.dels().length, 0); assert.deepEqual(vivos(), ['1']);
});
test('nenhum DELETE: worklog de outra pessoa, de outro dia, de outro ticket ou sem como provar o ticket', async () => {
  m.poeTrava(); m.poeWl(1, BETO); m.poeWl(2, ANA, { dia: '2026-12-11' }); m.poeWl(3, ANA, { started: '2026-12-13T00:10:00.000-0300' }); m.poeWl(4, ANA, { k: 'COP-2' }); m.poeWl(5, ANA); m.poeWl(6, ANA); m.poeWl(7, ANA);
  m.jira.falha = (met, c) => (met === 'GET' && c.endsWith('/worklog/5') ? { status: 200, corpo: { ...m.jira.wls[4], issueId: '9002' } }
    : met === 'GET' && c.endsWith('/worklog/6') ? { status: 200, corpo: { ...m.jira.wls[5], issueId: undefined } }
    : met === 'GET' && c.endsWith('/worklog/7') ? { status: 200, corpo: { ...m.jira.wls[6], author: {} } } : undefined);
  const r = await estorna([1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(codigos(r), ['1:nao-e-seu', '2:outro-dia', '3:outro-dia', '5:outro-ticket', '6:outro-ticket', '7:nao-e-seu']);
  assert.deepEqual(r.ja, ['4']);   // o Jira diz que esse id não existe NESTE ticket
  assert.equal(m.dels().length, 0); assert.equal(vivos().length, 7); assert.equal(m.item(ANA), null);
});
test('o 🚫 desfeito no meio para a fila', async () => {
  m.poeTrava(); m.poeWl(1, ANA); m.poeWl(2, ANA); m.poeWl(3, ANA);
  m.jira.falha = (met, c) => { if (met === 'DELETE') m.poeTrava({ canc: undefined }); return undefined; };
  const r = await estorna([1, 2, 3]);
  assert.deepEqual(r.feitos.map((f) => f.id), ['1']); assert.deepEqual(codigos(r), ['2:nao-cancelada', '3:nao-tentado']); assert.deepEqual(vivos(), ['2', '3']);
});
test('sem conseguir guardar a cópia, não apaga', async () => {
  m.poeTrava(); m.poeWl(1, ANA);
  m.sbFalha = (met, tab, q, corpo) => met !== 'GET' && corpo.includes('"itens"');
  const r = await estorna(1); assert.equal(r.ok, false); assert.equal(r.codigo, 'banco'); assert.equal(m.dels().length, 0); assert.deepEqual(vivos(), ['1']);
});
test('formato: uid ou itens fora do formato, sem o que a pessoa viu, repetidos ou mais de 20 = 400, sem tocar no Jira', async () => {
  m.poeTrava(); m.poeWl(1, ANA); const i = (id, o = {}) => ({ id, seg: 3600, hora: '14:00', ...o });
  for (const c of [{ uid: 'x', itens: [i('1')] }, { uid: UID, itens: [] }, { uid: UID }, { uid: UID, itens: [i('1a')] }, { uid: UID, itens: [i('../2')] }, { uid: UID, itens: Array.from({ length: 21 }, (_, n) => i(String(n + 1))) },
    { uid: UID, itens: [i('1'), i('1')] }, { uid: UID, ids: ['1'] }, { uid: UID, itens: [{ id: '1' }] }, { uid: UID, itens: [i('1', { seg: '' })] }, { uid: UID, itens: [i('1', { hora: '9h' })] }, { uid: UID, itens: [null] }]) {
    assert.equal((await m.chama('apontar', { estornar: c })).status, 400, JSON.stringify(c).slice(0, 60));
  }
  assert.equal((await m.chama('apontar', { relancar: { uid: UID, id: '' } })).status, 400);
  assert.equal(m.jira.registro.length, 0);
});

// ------------------------------------------------------------------------------------------------ recusas do Jira
test('já não existe = `ja`; permissão e regra do fluxo são ditas e a fila continua', async () => {
  m.poeTrava(); [1, 2, 3, 4].forEach((i) => m.poeWl(i, ANA));
  m.jira.falha = (met, c) => (met !== 'DELETE' ? undefined : c.includes('/1?') ? 403 : c.includes('/2?') ? { status: 400, corpo: { errorMessages: ['You do not have permission to delete this worklog'] } }
    : c.includes('/3?') ? { status: 400, corpo: { errorMessages: ['You can not edit the issue as it is in a non-editable workflow state.'] } } : undefined);
  const r = await estorna([9, 1, 2, 3, 4]);
  assert.deepEqual(r.ja, ['9']); assert.deepEqual(codigos(r), ['1:permissao', '2:permissao', '3:recusa']); assert.match(r.falhas[2].erro, /non-editable workflow/);
  assert.deepEqual(r.feitos.map((f) => f.id), ['4']); assert.deepEqual(m.item(ANA).est.map((e) => e.id), ['4']);   // a cópia do que ficou no Jira sai
});
test('Jira fora no DELETE: para a fila; a cópia fica e o Jira é consultado para saber se apagou', async () => {
  for (const f of [500, 'rede']) {
    m = criaMundo(); ligaAvisos(m, lib.AGH_DEPS); m.poeTrava(); m.poeWl(1, ANA); m.poeWl(2, ANA); m.jira.falha = noDelete(f);
    const r = await estorna([1, 2]);
    assert.deepEqual(codigos(r), ['1:incerto', '2:nao-tentado']); assert.equal(m.dels().length, 1);
    assert.equal(m.item(ANA).est[0].pre, true); assert.equal((await meus())[0].est[0].conf, false);
    assert.equal((await relanca(1)).codigo, 'existe'); assert.equal(m.item(ANA), null); assert.equal(posts().length, 0);   // continua lá: nada a relançar
  }
  m = criaMundo(); ligaAvisos(m, lib.AGH_DEPS); m.poeTrava(); m.poeWl(1, ANA); m.poeWl(2, ANA);
  m.jira.falha = (met) => { if (met !== 'DELETE') return undefined; m.jira.wls.shift(); return 'rede'; };   // apagou e a resposta se perdeu
  const r = await estorna([1, 2]);
  assert.deepEqual(r.feitos.map((f) => f.id), ['1']); assert.deepEqual(codigos(r), ['2:nao-tentado']); assert.deepEqual(vivos(), ['2']);
});
test('Jira fora na conferência: nada é apagado', async () => {
  m.poeTrava(); m.poeWl(1, ANA); m.jira.falha = (met, c) => (c.endsWith('/worklog/1') ? 503 : undefined);
  const r = await estorna(1); assert.equal(r.ok, false); assert.equal(r.codigo, 'jira'); assert.equal(m.dels().length, 0); assert.deepEqual(vivos(), ['1']);
});

// ------------------------------------------------------------------------------------------------ token
test('precisaToken só enquanto nada foi apagado neste pedido', async () => {
  m.poeTrava(); m.poeWl(1, ANA); m.poeWl(2, ANA); m.poeWl(3, ANA);
  let r = await estorna(1, ANA, { token: 'vencido' }); assert.equal(r.status, 401); assert.equal(r.precisaToken, true); assert.equal(r.tokenInvalido, true);
  m.jira.falha = noDelete(401);
  r = await estorna([1, 2]); assert.equal(r.status, 401); assert.equal(r.precisaToken, true); assert.equal(m.item(ANA), null); assert.equal(m.dels().length, 1);
  let n = 0; m.jira.falha = (met) => (met === 'DELETE' && ++n === 2 ? 401 : undefined);
  r = await estorna([1, 2, 3]);
  assert.equal(r.status, 200); assert.equal(r.precisaToken, undefined); assert.deepEqual(r.feitos.map((f) => f.id), ['1']); assert.deepEqual(codigos(r), ['2:token', '3:nao-tentado']);
  assert.deepEqual(vivos(), ['2', '3']);
});
test('a sessão do Hub sem token não apaga nem recria: pede o token', async () => {
  m.poeTrava(); m.poeWl(1, ANA);
  const { sessao } = hubAssina({ accountId: 'acc:ana', email: ANA, nome: 'Ana Souza' }); const o = { headers: { authorization: `Bearer ${sessao}` } };
  for (const f of [() => estorna(1, null, o), () => relanca(1, null, o)]) { const r = await f(); assert.equal(r.status, 401); assert.equal(r.precisaToken, true); }
  assert.equal((await estorna(1, null)).status, 400);
  assert.equal(m.dels().length, 0);
});

// ------------------------------------------------------------------------------------------------ banco caindo no meio
test('banco cai depois do DELETE: a resposta diz e nada se perde — a cópia já estava guardada', async () => {
  m.poeTrava(); m.poeWl(1, ANA); let caiu = false;
  m.jira.falha = (met) => { if (met === 'DELETE') caiu = true; return undefined; }; m.sbFalha = () => caiu;
  const r = await estorna(1);
  assert.equal(r.ok, true); assert.equal(r.guardado, false); assert.equal(r.feitos[0].seg, 3600); assert.equal(r.feitos[0].com, 'Reunião: Copel — Status');
  m.sbFalha = null; m.jira.falha = null;
  const l = await meus(); assert.deepEqual([l[0].est[0].id, l[0].est[0].seg, l[0].est[0].rl], ['1', 3600, false]);
  const v = await relanca(1); assert.equal(v.ok, true); assert.equal(m.jira.wls.length, 1);
});
test('dois aparelhos ao mesmo tempo: um DELETE vale, a cópia fica, relançar cria um só', async () => {
  m.poeTrava(); m.poeWl(1, ANA);
  const [a, b] = await Promise.all([estorna(1), estorna(1)]);
  assert.equal(a.feitos.length + b.feitos.length, 1); assert.equal(a.ja.length + b.ja.length, 1);
  assert.equal(m.item(ANA).est.length, 1); assert.equal(m.item(ANA).est[0].pre, undefined);
  const rs = await Promise.all([relanca(1), relanca(1), relanca(1)]);
  assert.equal(rs.filter((r) => r.ok).length, 1); assert.ok(rs.filter((r) => !r.ok).every((r) => r.codigo === 'ja')); assert.equal(posts().length, 1); assert.equal(m.jira.wls.length, 1);
});

// ------------------------------------------------------------------------------------------------ relançar
test('relançar devolve o mesmo dia, hora, tempo e comentário, uma vez, mesmo com o 🚫 desfeito e sem a trava', async () => {
  m.poeTrava(); m.poeWl(1, ANA, { hora: '08:45', seg: 5400, com: `Reunião: Copel — Status ${'x'.repeat(400)}` }); await estorna(1);
  m.sb.rows.delete(travaId(UID));
  const r = await relanca(1);
  assert.deepEqual([r.ok, r.k, r.dia, r.segundos], [true, 'COP-1', DIA, 5400]);
  const w = m.jira.wls[0]; assert.deepEqual([w.id, w.started, w.timeSpentSeconds, w.author.accountId], [r.worklogId, `${DIA}T08:45:00.000-0300`, 5400, 'acc:ana']);
  assert.equal(w.comment.content[0].content[0].text.length, `Reunião: Copel — Status ${'x'.repeat(400)}`.length);
  assert.equal((await relanca(1)).codigo, 'ja'); assert.equal(posts().length, 1); assert.deepEqual(await meus(), []);
});
test('relançar: sem cópia, cópia de outra pessoa ou com mais de 30 dias', async () => {
  m.poeTrava(); m.poeWl(1, ANA); await estorna(1);
  assert.equal((await relanca(2)).codigo, 'sem-registro'); assert.equal((await relanca(1, BETO)).codigo, 'sem-registro');
  RELOGIO.t = T0 + 31 * 86400000; assert.equal((await relanca(1)).codigo, 'sem-registro'); assert.deepEqual(await meus(), []);
  m.sbFalha = () => true; assert.equal((await relanca(1)).codigo, 'banco'); assert.equal(posts().length, 0);
});
test('relançar: recusa certa do Jira solta a cópia; token recusado antes de criar pede o token', async () => {
  m.poeTrava(); m.poeWl(1, ANA); await estorna(1);
  m.jira.falha = (met) => (met === 'POST' ? 400 : undefined);
  let r = await relanca(1); assert.equal(r.codigo, 'jira'); assert.match(r.erro, /Jira 400/);
  m.jira.falha = (met) => (met === 'POST' ? 401 : undefined);
  r = await relanca(1); assert.equal(r.status, 401); assert.equal(r.precisaToken, true);
  m.jira.falha = null; assert.equal((await relanca(1)).ok, true); assert.equal(m.jira.wls.length, 1);
});
test('relançar sem resposta: não repete às cegas — depois confere no Jira se já criou', async () => {
  for (const criou of [true, false]) {
    m = criaMundo(); RELOGIO.t = T0; ligaAvisos(m, lib.AGH_DEPS); m.poeTrava(); m.poeWl(1, ANA); await estorna(1);
    m.jira.falha = (met) => { if (met !== 'POST') return undefined; if (criou) m.poeWl(800, ANA); return 'rede'; };
    assert.equal((await relanca(1)).codigo, 'incerto'); m.jira.falha = null;
    assert.equal((await relanca(1)).codigo, 'ja'); assert.equal(posts().length, 1);   // ainda em andamento
    RELOGIO.t = T0 + 61000;
    const r = await relanca(1);
    if (criou) { assert.equal(r.codigo, 'ja'); assert.equal(posts().length, 1); } else { assert.equal(r.ok, true); assert.equal(posts().length, 2); }
    assert.equal(m.jira.wls.length, 1); assert.equal((await relanca(1)).codigo, 'ja');
  }
});

// ------------------------------------------------------------------------------------------------ guarda
test('guarda: apontar, convidar e confirmar convite respondem como sempre', async () => {
  const r = await m.chama('apontar', { issue: 'COP-1', segundos: 3600, inicio: DIA, hora: '14:00', comentario: 'x' });
  assert.deepEqual(Object.keys(r).sort(), ['inicio', 'issue', 'ok', 'segundos', 'status', 'worklogId']);
  const c = await m.chama('apontar', { convidar: true, issue: 'COP-1', segundos: 3600, inicio: DIA, comentario: 'Reunião: X', avisarTeams: false, pessoas: [{ accountId: 'acc:ana', nome: 'Ana' }, { accountId: 'acc:beto', nome: 'Beto' }] });
  assert.equal(c.ok, true); assert.equal(c.proprio.ok, true); assert.equal(c.pendentes, 1);
  const cv = m.convites.find((x) => x.account_id === 'acc:beto'); assert.equal((await m.chama('apontar', { confirmarConvite: cv.id }, BETO)).ok, true);
  assert.equal(cv.status, 'confirmado'); assert.equal(m.dels().length, 0);
});
