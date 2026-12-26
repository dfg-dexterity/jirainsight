// ⏱ Horas de reunião não realizada (R363) — achados da revisão independente (servidor). Cada teste reprovava antes da correção.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { criaMundo, ligaAvisos, UID, DIA, ANA, BETO, CAIO, RELOGIO, adf } from './agenda-horas-falso.mjs';
const lib = await import('../api/_lib/agendaHoras.js').catch(() => ({}));
const T0 = Date.parse('2026-12-14T15:00:00Z'); let m;
beforeEach(() => { m = criaMundo(); RELOGIO.t = T0; globalThis.fetch = m.fetch; ligaAvisos(m, lib.AGH_DEPS || {}); });
const R = (c, q = ANA) => m.chama('reunioes', c, q);
const lancadas = (x = {}, q = ANA) => R({ agtrava: 'lancadas', uid: UID, ...x }, q);
const estorna = (ids, q = ANA) => m.chama('apontar', { estornar: { uid: UID, itens: m.vistos(ids) } }, q);
const relanca = (id, o = {}) => m.chama('apontar', { relancar: { uid: UID, id: String(id), ...o } });
const desfaz = (q = BETO) => R({ agtrava: 'cancelar', uid: UID, desfazer: 1 }, q);
const registra = (x = {}, q = BETO) => R({ agtrava: 'cancelar', uid: UID, titulo: 'Copel — Status', dia: DIA, ...x }, q);
const meus = async (q = ANA) => (await R({ aghoras: 'ler' }, q)).itens;
const dispensa = (st, q = ANA) => R({ aghoras: 'dispensar', uid: UID, ...(st ? { st } : {}) }, q);
const certs = (r) => r.pessoas.find((p) => p.eu).itens.map((i) => `${i.dia.slice(8)} ${i.hora} ${i.cert}`);
const posts = () => m.jira.registro.filter((r) => r.metodo === 'POST' && /worklog$/.test(r.caminho));
const duas = () => { m.poeWl(1, ANA, { hora: '09:00' }); m.poeWl(2, ANA, { hora: '16:00' }); };

// ------------------------------------------------------------------------------------------------ A1 · duas reuniões iguais no dia
test('A1 a hora da ocorrência fica no registro e no item: aberta pelo Inbox (sem hora), a outra não vem marcada', async () => {
  m.poeTrava({ canc: undefined }); duas(); m.poeConvite(1, ANA, { hora: '09:00' }); m.poeConvite(2, ANA, { hora: '16:00' });
  await registra({ hora: '16:00' }); assert.equal(m.trava().canc.hora, '16:00');
  assert.deepEqual(certs(await lancadas()), ['12 09:00 candidato', '12 16:00 certo']);
  await lancadas({ avisar: 1 }, BETO); assert.equal((await meus())[0].hora, '16:00');
});
test('A1 registro sem hora: a primeira leitura feita pela Agenda completa; a hora já gravada não é trocada', async () => {
  m.poeTrava(); duas();
  await lancadas({ hora: '16:00' }, BETO); assert.equal(m.trava().canc.hora, '16:00');
  await lancadas({ hora: '09:00' }, CAIO); assert.equal(m.trava().canc.hora, '16:00');
  assert.deepEqual(certs(await lancadas()), ['12 09:00 duvida', '12 16:00 provavel']);
});
test('A1 sem hora conhecida, iguais em horas diferentes nascem em dúvida — pelos meus lançamentos ou pelos convites do dia', async () => {
  m.poeTrava(); duas(); m.poeWl(3, ANA, { com: 'outro' }); m.poeConvite(1, ANA); m.poeConvite(2, ANA);
  assert.deepEqual(certs(await lancadas()), ['12 09:00 duvida', '12 14:00 candidato', '12 16:00 duvida']);
  m = criaMundo(); ligaAvisos(m, lib.AGH_DEPS); m.poeTrava(); m.poeWl(1, ANA, { hora: '09:00' }); m.poeConvite(1, ANA, { hora: '09:00' }); m.poeConvite(8, BETO, { hora: '16:00' });
  assert.deepEqual(certs(await lancadas()), ['12 09:00 duvida']);   // só apontei uma, mas houve duas
});
test('A1 hora conhecida e lançamento noutra hora, sem convite que diga: dúvida; às 09:00 (hora padrão) continua marcado', async () => {
  m.poeTrava(); m.poeWl(1, ANA, { hora: '11:00' }); assert.deepEqual(certs(await lancadas({ hora: '16:00' })), ['12 11:00 duvida']);
  m = criaMundo(); ligaAvisos(m, lib.AGH_DEPS); m.poeTrava(); m.poeWl(1, ANA, { hora: '09:00' }); assert.deepEqual(certs(await lancadas({ hora: '16:00' })), ['12 09:00 provavel']);
});

// ------------------------------------------------------------------------------------------------ A2 · cópia com o próprio ticket e dia
test('A2 a cópia volta ao ticket e ao dia de onde saiu, mesmo com a reunião religada a outro ticket', async () => {
  m.poeTrava(); m.poeWl(1, ANA); await lancadas({ avisar: 1 }, BETO); await estorna(1); await desfaz();
  await R({ agtrava: 'liberar', uid: UID, desvincular: 1 }, BETO); await R({ agtrava: 'confirmar', uid: UID, k: 'COP-2', titulo: 'Copel — Status', dia: '2026-12-13' }, BETO);
  m.poeWl(2, ANA, { k: 'COP-2', dia: '2026-12-13' }); await registra({ dia: '2026-12-13' }); await lancadas({ avisar: 1 }, BETO);
  const i = (await meus())[0]; assert.deepEqual([i.k, i.dia, i.est[0].k, i.est[0].dia], ['COP-2', '2026-12-13', 'COP-1', DIA]);
  const r = await relanca(1); assert.deepEqual([r.ok, r.k, r.dia], [true, 'COP-1', DIA]); assert.match(posts()[0].caminho, /COP-1/); assert.match(posts()[0].corpo.started, /^2026-12-12T14:00/);
});
test('A2 cópia antiga, sem ticket e dia próprios, guarda os da época quando o item muda', async () => {
  m.poeTrava({ k: 'COP-2', dia: '2026-12-13' }); m.poeWl(2, ANA, { k: 'COP-2', dia: '2026-12-13' });
  m.sb.poe('aghr_acc:ana', { v: 1, itens: [{ uid: UID, k: 'COP-1', dia: DIA, titulo: 'x', por: {}, em: '2026-12-13T12:00:00.000Z', st: 'est', seg: 0, n: 0, est: [{ id: '50', seg: 3600, ini: `${DIA}T14:00:00.000-0300`, hora: '14:00', com: 'x', em: '2026-12-13T12:00:00.000Z' }] }] });
  await lancadas({ avisar: 1 }, BETO); assert.equal(m.item(ANA).k, 'COP-2');
  const r = await relanca(50); assert.deepEqual([r.ok, r.k, r.dia], [true, 'COP-1', DIA]);
});

// ------------------------------------------------------------------------------------------------ A3 · dispensar
test('A3 "Manter as horas" de tela desatualizada: nada muda e a resposta traz o item de agora', async () => {
  m.poeTrava(); m.poeWl(1, ANA); m.poeWl(2, ANA, { com: 'outro' }); await lancadas({ avisar: 1 }, BETO); RELOGIO.t += 3600000; await estorna(1); await desfaz();
  const r = await dispensa('pend'); assert.equal(r.ok, false); assert.equal(r.codigo, 'mudou'); assert.equal(r.item.st, 'desfeita'); assert.equal(m.item(ANA).st, 'desfeita');
  assert.equal((await relanca(1)).ok, true);
});
test('A3 dispensar nunca apaga cópia dentro do prazo — nem com o estado certo, nem sem dizer o estado', async () => {
  for (const st of ['desfeita', '']) {
    m = criaMundo(); ligaAvisos(m, lib.AGH_DEPS); m.poeTrava(); m.poeWl(1, ANA); await estorna(1); await desfaz();
    assert.equal((await dispensa(st)).ok, true); const i = (await meus())[0]; assert.deepEqual([i.st, i.est.length], ['est', 1]);
    assert.equal((await relanca(1)).ok, true); assert.deepEqual(await meus(), []);
  }
});

// ------------------------------------------------------------------------------------------------ M1 · relançar com um igual no Jira
test('M1 já apontei de novo por conta própria: relançar não cria um segundo sem eu confirmar', async () => {
  m.poeTrava(); m.poeWl(1, ANA); await estorna(1); await desfaz(); m.poeWl(9, ANA, { com: 'lancei de novo' });
  const r = await relanca(1); assert.deepEqual([r.ok, r.codigo, r.igual], [false, 'ja', true]); assert.match(r.erro, /COP-1.*12\/12 14:00.*1h/); assert.equal(posts().length, 0);
  assert.equal((await relanca(1, { mesmo: 1 })).ok, true); assert.equal(m.jira.wls.length, 2);
});
test('M1 não confunde: igual que já existia, de outra pessoa, de outra hora ou tempo, e a outra cópia já relançada', async () => {
  m.poeTrava(); m.poeWl(1, ANA); m.poeWl(2, ANA); m.poeWl(4, ANA); RELOGIO.t += 3600000; await estorna([1, 2]); m.poeWl(5, BETO); m.poeWl(6, ANA, { hora: '15:00' }); m.poeWl(7, ANA, { seg: 1800 });
  assert.equal((await relanca(1)).ok, true); assert.equal((await relanca(2)).ok, true); assert.equal(posts().length, 2);
});
test('M1 sem conseguir ler o Jira, não relança', async () => {
  m.poeTrava(); m.poeWl(1, ANA); await estorna(1); m.jira.falha = (met, c) => (/worklog\?/.test(c) ? 500 : undefined);
  assert.equal((await relanca(1)).codigo, 'jira'); assert.equal(posts().length, 0);
});

// ------------------------------------------------------------------------------------------------ M2 · registrada de novo
test('M2 registrada de novo: quem já tinha estornado deixa de ler "voltou a valer"; desfeita outra vez, é avisado outra vez', async () => {
  m.poeTrava(); m.poeWl(1, ANA); await lancadas({ avisar: 1 }, BETO); await estorna(1); m.avisos.length = 0;
  await desfaz(); assert.equal(m.avisos.length, 1); assert.equal((await meus())[0].st, 'desfeita');
  await registra(); assert.equal((await meus())[0].st, 'est'); assert.equal(m.item(ANA).st, 'est');
  await desfaz(); assert.equal(m.avisos.length, 2); assert.equal((await meus())[0].st, 'desfeita');
});
test('M2 registro desfeito sem o aviso ter alcançado a pessoa: não ficam horas "a decidir"', async () => {
  m.poeTrava(); m.poeWl(1, ANA); await lancadas({ avisar: 1 }, BETO); m.sbFalha = (met, tab, q) => q.includes('aghr_'); await desfaz(); m.sbFalha = null;
  assert.equal(m.item(ANA).st, 'pend'); assert.deepEqual(await meus(), []);
});

// ------------------------------------------------------------------------------------------------ M3 · copia sem confirmação
test('M3 estorno sem resposta: a leitura seguinte, se já não traz o apontamento, confirma a cópia; nunca tira uma', async () => {
  m.poeTrava(); m.poeWl(1, ANA); await lancadas({ avisar: 1 }, BETO);
  m.jira.falha = (met) => (met === 'DELETE' ? 500 : undefined); assert.equal((await estorna(1)).falhas[0].codigo, 'incerto'); m.jira.falha = null;
  await lancadas(); assert.equal(m.item(ANA).est[0].pre, true);          // continua no Jira: a cópia fica como está
  m.jira.wls.length = 0; await lancadas(); const i = m.item(ANA); assert.deepEqual([i.est[0].pre, i.st, i.n], [undefined, 'est', 0]);
});

// ------------------------------------------------------------------------------------------------ M4 · reunião remarcada
test('M4 remarcada depois de ter ticket: lê e estorna nos dois dias', async () => {
  m.poeTrava({ canc: undefined, dia: '2026-12-10' }); m.poeWl(1, ANA); m.poeConvite(1, ANA); m.poeWl(2, BETO, { dia: '2026-12-10' });
  const antes = await lancadas({ dia: DIA }); assert.deepEqual(antes.dias, ['2026-12-10', DIA]); assert.equal(antes.total.n, 2);   // antes de registrar já mostra
  await registra(); assert.equal(m.trava().canc.dia, DIA); assert.equal(m.trava().dia, '2026-12-10');
  const r = await lancadas({ avisar: 1 }, CAIO); assert.deepEqual([r.dia, r.pessoas.length, r.aviso.novos], [DIA, 2, 2]);
  assert.match(m.avisos.find((a) => a.acc === 'acc:beto').texto, /de 12\/12 não aconteceu\. Você tem \*\*1h\*\* no ticket COP-1 em 10\/12/); assert.match(m.avisos.find((a) => a.acc === 'acc:ana').texto, /nesse dia/);
  assert.deepEqual((await estorna(2, BETO)).feitos.map((f) => f.dia), ['2026-12-10']); assert.deepEqual((await estorna(1)).feitos.map((f) => f.dia), [DIA]);
});
test('M4 iguais nos dois dias: dúvida; um terceiro dia nunca é apagado; mesmo dia não grava nada a mais', async () => {
  m.poeTrava({ dia: '2026-12-10' }); m.poeWl(1, ANA); m.poeWl(2, ANA, { dia: '2026-12-10' }); m.poeWl(3, ANA, { dia: '2026-12-11' });
  assert.deepEqual(certs(await lancadas({ dia: DIA, hora: '14:00' })), ['10 14:00 duvida', '12 14:00 duvida']);
  assert.equal((await estorna(3)).falhas[0].codigo, 'outro-dia'); assert.equal(m.dels().length, 0);
  m.poeTrava(); await lancadas({ dia: DIA }); assert.equal('dia' in m.trava().canc, false);
});

// ------------------------------------------------------------------------------------------------ M5 · mudou depois da lista
test('M5 tempo, hora ou dia diferentes do que a pessoa viu: `mudou`, sem apagar; os outros seguem', async () => {
  m.poeTrava(); [1, 2, 3, 4].forEach((i) => m.poeWl(i, ANA)); const vistos = m.vistos([1, 2, 3, 4]); vistos[2].dia = '2026-12-10';
  m.jira.wls[0].timeSpentSeconds = 21600; m.jira.wls[0].comment = adf('Trabalho do dia inteiro'); m.jira.wls[1].started = `${DIA}T10:00:00.000-0300`;
  const r = await m.chama('apontar', { estornar: { uid: UID, itens: vistos } });
  assert.deepEqual(r.falhas.map((f) => `${f.id}:${f.codigo}`), ['1:mudou', '2:mudou', '3:mudou']); assert.match(r.falhas[0].erro, /14:00, 6h/); assert.deepEqual(r.feitos.map((f) => f.id), ['4']); assert.equal(m.jira.wls.length, 3);
});

// ------------------------------------------------------------------------------------------------ M6 · quem não pôde ser avisado
test('M6 sem Inbox nem Teams: não aparece como avisado e o próximo 📣 alcança a pessoa, uma vez', async () => {
  m.poeTrava(); m.poeWl(2, BETO); m.poeWl(3, CAIO); const n = lib.AGH_DEPS.notifica;
  lib.AGH_DEPS.notifica = async (p, ...x) => { const r = await n(p.filter((y) => y.accountId === 'acc:caio'), ...x); return { ...r, teams: { ...r.teams, falhasIds: ['acc:beto'] } }; };
  m.sbFalha = (met, tab, q, corpo) => met === 'POST' && corpo.includes('aghr_acc:beto');
  const a = await lancadas({ avisar: 1 }); assert.deepEqual(a.aviso, { novos: 1, ja: 0, falhas: 1 }); assert.deepEqual(a.pessoas.map((p) => [p.nome, p.avisado]), [['Beto Lima', false], ['Caio Dias', true]]);
  assert.deepEqual(m.trava().canc.av.accs, ['acc:caio']); assert.equal((await lancadas()).pessoas[0].avisado, false);
  m.sbFalha = null; lib.AGH_DEPS.notifica = n; const b = await lancadas({ avisar: 1 }); assert.deepEqual(b.aviso, { novos: 1, ja: 1, falhas: 0 });
  assert.deepEqual(m.avisos.map((x) => x.acc).sort(), ['acc:beto', 'acc:caio']); assert.equal((await lancadas({ avisar: 1 })).aviso.novos, 0); assert.equal(m.avisos.length, 2);
});

// ------------------------------------------------------------------------------------------------ M7, P9 · desfazer
test('M7 desfazer com o Teams parado responde em menos de 5 s', async () => {
  m.poeTrava(); m.poeWl(1, ANA); await estorna(1); lib.AGH_DEPS.notifica = () => new Promise(() => {}); const t = Date.now();
  assert.equal((await desfaz()).desfeita, true); assert.ok(Date.now() - t < 5000); assert.equal(m.item(ANA).st, 'desfeita');
});
test('P9 desfeito durante o estorno: para, e o que já saiu vira "relance" para a pessoa', async () => {
  for (const quando of ['GET /worklog/2', 'DELETE /worklog/1']) {
    m = criaMundo(); ligaAvisos(m, lib.AGH_DEPS); m.poeTrava(); m.poeWl(1, ANA); m.poeWl(2, ANA); await lancadas({ avisar: 1 }, BETO); let p;
    m.jira.falha = (met, c) => { if (!p && `${met} ${c.replace('/issue/COP-1', '').split('?')[0]}` === quando) p = desfaz(); return undefined; };
    const r = await estorna([1, 2]); await p;
    assert.equal(r.desfeito, true, quando); assert.deepEqual(r.feitos.map((f) => f.id), ['1'], quando); assert.equal(m.item(ANA).st, 'desfeita', quando); assert.deepEqual(m.item(ANA).est.map((e) => e.id), ['1'], quando);
  }
});

// ------------------------------------------------------------------------------------------------ P7 · quem vê o apontamento
test('P7 a restrição de quem vê volta com o relançamento; se o Jira não a aceita, diz antes de abrir para todos', async () => {
  m.poeTrava(); m.poeWl(1, ANA); m.jira.wls[0].visibility = { type: 'role', value: 'Administrators', identifier: 'Administrators' }; await estorna(1);
  m.jira.falha = (met, c, q) => (met === 'POST' && m.jira.registro.at(-1).corpo.visibility ? { status: 400, corpo: { errors: { visibility: 'papel inválido' } } } : undefined);
  const r = await relanca(1); assert.equal(r.codigo, 'visibilidade'); assert.match(r.erro, /“Administrators”/); assert.equal(m.jira.wls.length, 0);
  m.jira.falha = null; assert.equal((await relanca(1)).ok, true); assert.deepEqual(m.jira.wls[0].visibility, { type: 'role', value: 'Administrators', identifier: 'Administrators' });
  m = criaMundo(); ligaAvisos(m, lib.AGH_DEPS); m.poeTrava(); m.poeWl(1, ANA); m.jira.wls[0].visibility = { type: 'group', value: 'g' }; await estorna(1); assert.equal((await relanca(1, { semVis: 1 })).ok, true); assert.equal(m.jira.wls[0].visibility, undefined);
});
