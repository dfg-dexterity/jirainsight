// ⏱ Horas de reunião não realizada (R363) — ler e avisar: classificação, leitura do Jira, `lancadas`, `aghoras`, desfazer. Handler real.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { criaMundo, ligaAvisos, UID, DIA, ANA, BETO, CAIO, RELOGIO } from './agenda-horas-falso.mjs';

const lib = await import('../api/_lib/agendaHoras.js').catch(() => ({}));   // namespace: sem a lib, cada teste reprova sozinho
const DEPS = lib.AGH_DEPS || {};
const T0 = Date.parse('2026-12-14T15:00:00Z');
let m;
beforeEach(() => { m = criaMundo(); RELOGIO.t = T0; globalThis.fetch = m.fetch; ligaAvisos(m, DEPS); });
const lancadas = (extra = {}, quem = ANA) => m.chama('reunioes', { agtrava: 'lancadas', uid: UID, ...extra }, quem);
const eu = (r) => (r.pessoas || []).find((p) => p.eu);
const cert = (r, id) => ((eu(r) || {}).itens || []).find((i) => i.id === String(id))?.cert;

// ------------------------------------------------------------------------------------------------ classificação
test('certo: o id do worklog é o de um convite desta reunião; provável: só o comentário; candidato: o resto', async () => {
  m.poeTrava();
  m.poeWl(1, ANA); m.poeConvite(1, ANA);
  m.poeWl(2, ANA);
  m.poeWl(3, ANA, { hora: '16:00', com: 'Ajuste da carga' });
  m.poeWl(4, ANA, { hora: '17:00', com: '' });
  const r = await lancadas();
  assert.equal(r.ok, true);
  assert.deepEqual([1, 2, 3, 4].map((i) => cert(r, i)), ['certo', 'provavel', 'candidato', 'candidato']);
  assert.equal(eu(r).seg, 4 * 3600); assert.equal(eu(r).n, 4);
});
test('o que o convite diz ser de outra reunião, do bot ou de outra hora nunca vem marcado', async () => {
  m.poeTrava();
  m.poeWl(1, ANA); m.poeConvite(1, ANA, { criado_por: 'bot:teams' });
  m.poeWl(2, ANA, { com: 'Reunião: Outra' }); m.poeConvite(2, ANA, { comentario: 'Reunião: Outra' });
  m.poeWl(3, ANA); m.poeConvite(3, ANA, { hora: '09:00:00' });
  m.poeWl(4, ANA); m.poeConvite(4, ANA, { hora: '14:00' });
  m.poeWl(5, ANA); m.poeConvite(5, ANA, { status: 'pendente' });   // pendente não prova nada: vale o comentário
  const r = await lancadas({ hora: '14:00' });
  assert.deepEqual([1, 2, 3, 4, 5].map((i) => cert(r, i)), ['candidato', 'candidato', 'candidato', 'certo', 'provavel']);
  assert.equal(m.trava().canc.hora, '14:00');   // o registro sem hora aprendeu a da ocorrência…
  assert.deepEqual([3, 4].map((i) => cert(r, i)), ['candidato', 'certo']); assert.equal(cert(await lancadas(), 3), 'candidato');   // …e o pedido sem hora a usa
});
test('convite de outra pessoa e "direto" com id que não existe no Jira não provam nada', async () => {
  m.poeTrava();
  m.poeWl(1, ANA, { com: 'livre' }); m.poeConvite(1, BETO);
  m.poeConvite(77, ANA, { status: 'direto' }); m.poeWl(2, ANA);
  const r = await lancadas();
  assert.equal(cert(r, 1), 'candidato'); assert.equal(cert(r, 2), 'provavel'); assert.equal(eu(r).n, 2);
});
test('o título é cortado em 200 como no convite, e as pontas não contam', () => {
  const titulo = `${'x'.repeat(195)} fim cortado`;
  const w = { id: '1', acc: 'a', dia: DIA, com: `Reunião: ${titulo}`.slice(0, 200).trim() };
  const c = (o) => lib.aghClassifica({ worklogs: [w], convites: [], dia: DIA, ...o })[0].cert;
  assert.equal(c({ titulo }), 'provavel');
  assert.equal(c({ titulo: '' }), 'candidato');
  assert.equal(lib.aghClassifica({ worklogs: [{ ...w, com: 'Reunião: A ' }], convites: [], titulo: 'A ', dia: DIA })[0].cert, 'provavel');
});
test('o dia é o de São Paulo: 23:30 entra, 00:10 do dia seguinte e 23:50 da véspera ficam fora', async () => {
  m.poeTrava(); m.jira.ignoraIntervalo = true;   // mesmo se o Jira ignorar startedAfter/startedBefore
  m.poeWl(1, ANA, { started: '2026-12-13T02:30:00.000+0000' });
  m.poeWl(2, ANA, { started: '2026-12-13T03:10:00.000+0000' });
  m.poeWl(3, ANA, { started: '2026-12-11T23:50:00.000-0300' });
  m.poeWl(4, ANA, { started: '2026-12-12T00:00:00.000-0300' });
  const r = await lancadas();
  assert.deepEqual(eu(r).itens.map((i) => `${i.id} ${i.hora}`), ['4 00:00', '1 23:30']);
});

// ------------------------------------------------------------------------------------------------ leitura do Jira
test('lê pela conta de serviço, só o intervalo do dia, e segue as páginas', async () => {
  m.poeTrava(); m.jira.pagina = 2;
  for (let i = 1; i <= 5; i += 1) m.poeWl(i, i % 2 ? ANA : BETO);
  m.poeWl(9, ANA, { dia: '2026-12-11' });
  const r = await lancadas();
  assert.equal(r.total.n, 5); assert.equal(r.truncado, false);
  const leituras = m.jira.registro.filter((x) => /worklog\?/.test(x.caminho));
  assert.equal(leituras.length, 3); assert.ok(leituras.every((x) => x.quem === 'svc@exemplo.invalid'));
  const q = new URLSearchParams(leituras[0].caminho.split('?')[1]);
  assert.equal(Number(q.get('startedAfter')), Date.parse(`${DIA}T00:00:00-03:00`) - 1);
  assert.equal(Number(q.get('startedBefore')), Date.parse('2026-12-13T00:00:00-03:00'));
});
test('mais de 5 páginas: truncado', async () => {
  m.poeTrava(); m.jira.pagina = 1;
  for (let i = 1; i <= 7; i += 1) m.poeWl(i, ANA);
  const r = await lancadas();
  assert.equal(r.truncado, true); assert.equal(r.total.n, 5);
});
test('falha do Jira vira erro, nunca lista vazia', async () => {
  m.poeTrava(); m.poeWl(1, ANA);
  for (const f of [500, 403, 404, 'rede', { status: 200, corpo: {} }, { status: 200, corpo: undefined }]) {
    m.jira.falha = (met, c) => (/worklog\?/.test(c) ? f : undefined);
    const r = await lancadas();
    assert.equal(r.status, 200); assert.equal(r.ok, false, JSON.stringify(f)); assert.equal(r.codigo, 'jira'); assert.ok(r.erro); assert.equal(r.pessoas, undefined);
  }
  m.jira.falha = (met, c) => (/startAt=1/.test(c) ? 500 : undefined); m.jira.pagina = 1; m.poeWl(2, ANA);   // só a 2ª página falha
  assert.equal((await lancadas()).codigo, 'jira');
});
test('falha do banco vira erro (trava e convites)', async () => {
  m.poeTrava(); m.poeWl(1, ANA);
  m.sbFalha = (met, tab) => tab === 'jirainsight_convites';
  assert.equal((await lancadas()).codigo, 'banco');
  m.sbFalha = (met, tab, q) => tab === 'jirainsight_config' && q.includes('agtk_');
  assert.equal((await lancadas()).codigo, 'banco');
});

// ------------------------------------------------------------------------------------------------ rota `lancadas`
test('os itens e os comentários só vêm nos de quem pede', async () => {
  m.poeTrava(); m.poeWl(1, ANA); m.poeWl(2, BETO, { com: 'segredo do Beto' }); m.poeWl(3, BETO);
  const r = await lancadas();
  assert.deepEqual(r.pessoas.map((p) => [p.nome, p.eu, p.seg, p.n, p.avisado, !!p.itens]), [['Ana Souza', true, 3600, 1, false, true], ['Beto Lima', false, 7200, 2, false, false]]);
  assert.deepEqual(r.total, { seg: 10800, n: 3, pessoas: 2 });
  assert.ok(!JSON.stringify(r).includes('segredo do Beto'));
  assert.deepEqual([r.k, r.dia, r.titulo, r.cancelada, r.eu, r.aviso], ['COP-1', DIA, 'Copel — Status', true, 'acc:ana', null]);
});
test('antes de registrar o 🚫 a lista funciona; avisar não', async () => {
  m.poeTrava({ canc: undefined }); m.poeWl(1, BETO);
  const r = await lancadas(); assert.equal(r.ok, true); assert.equal(r.cancelada, false);
  const a = await lancadas({ avisar: 1 }); assert.equal(a.ok, false); assert.equal(a.codigo, 'nao-cancelada');
  assert.equal(m.avisos.length, 0); assert.equal(m.linha(BETO), null);
});
test('sem registro, sem ticket, uid inválido e sem identidade', async () => {
  assert.equal((await lancadas()).codigo, 'sem-trava');
  m.poeTrava({ estado: 'nao', k: 'COP-1' }); assert.equal((await lancadas()).codigo, 'sem-ticket');
  assert.equal((await m.chama('reunioes', { agtrava: 'lancadas', uid: 'x' })).status, 400);
  assert.equal((await lancadas({}, null)).status, 401);
  assert.equal(m.jira.registro.filter((x) => /worklog/.test(x.caminho)).length, 0);
});

// ------------------------------------------------------------------------------------------------ avisar
test('avisa quem tem horas, uma vez, menos quem pediu; a marca só guarda os accountIds no servidor', async () => {
  m.poeTrava(); m.poeWl(1, ANA); m.poeWl(2, BETO, { seg: 5400 }); m.poeWl(3, CAIO);
  const r = await lancadas({ avisar: 1 });
  assert.deepEqual(r.aviso, { novos: 3, ja: 0, falhas: 0 });
  assert.ok(r.pessoas.every((p) => p.avisado));
  assert.deepEqual(m.avisos.map((a) => a.acc).sort(), ['acc:beto', 'acc:caio']);
  assert.deepEqual([...m.trava().canc.av.accs].sort(), ['acc:ana', 'acc:beto', 'acc:caio']);
  const it = m.item(BETO); assert.deepEqual([it.st, it.seg, it.n, it.k, it.dia, it.por.nome], ['pend', 5400, 1, 'COP-1', DIA, 'Ana Souza']);
  assert.equal(m.item(ANA).st, 'pend');
  const b = await lancadas({ avisar: 1 }, BETO);
  assert.deepEqual(b.aviso, { novos: 0, ja: 3, falhas: 0 }); assert.equal(m.avisos.length, 2); assert.equal(m.linha(BETO).itens.length, 1);
  const ler = await m.chama('reunioes', { agtrava: 'ler', uids: [UID] });
  assert.equal(ler.travas[UID].canc.av.n, 3); assert.ok(!JSON.stringify(ler.travas[UID].canc.av).includes('acc:'));
});
test('a mensagem leva só o primeiro nome, a reunião, o ticket, o dia e as horas de quem recebe', async () => {
  m.poeTrava({ titulo: 'Status [clique](http://mau.invalid) *x*' }); m.poeWl(2, BETO, { seg: 5400 }); m.poeWl(3, CAIO, { seg: 900 });
  await lancadas({ avisar: 1 });
  const b = m.avisos.find((a) => a.acc === 'acc:beto');
  assert.match(b.texto, /\*\*Ana\*\* registrou/); assert.match(b.texto, /12\/12/); assert.match(b.texto, /1h30/); assert.match(b.texto, /COP-1/); assert.match(b.texto, /https:\/\/hub\.invalid\/\?v=inbox/);
  assert.ok(!/Souza|15m|Caio|@/.test(b.texto)); assert.ok(!b.texto.includes('](http://mau'));
  assert.equal(b.tipo, 'reunioes'); assert.equal(b.push.url, '/?v=inbox'); assert.ok(!/https?:|@|R\$|Status/.test(b.push.corpo)); assert.match(b.push.tag, /^agh-[0-9a-f]{12}$/);
});
test('dois pedidos ao mesmo tempo: cada pessoa é avisada uma vez', async () => {
  m.poeTrava(); m.poeWl(2, BETO); m.poeWl(3, CAIO);
  const [a, b] = await Promise.all([lancadas({ avisar: 1 }), lancadas({ avisar: 1 })]);
  assert.equal(a.aviso.novos + b.aviso.novos, 2); assert.equal(m.avisos.length, 2);
  assert.equal(new Set(m.avisos.map((x) => x.acc)).size, 2); assert.equal(m.linha(BETO).itens.length, 1);
});
test('a marca vem antes do envio; sem conseguir marcar ninguém é avisado', async () => {
  m.poeTrava(); m.poeWl(2, BETO);
  m.sbFalha = (met, tab) => met === 'PATCH' && tab === 'jirainsight_config';
  const r = await lancadas({ avisar: 1 });
  assert.equal(r.ok, true); assert.deepEqual(r.aviso, { novos: 0, ja: 0, falhas: 1 }); assert.equal(m.avisos.length, 0); assert.equal(m.linha(BETO), null);
});
test('conta como avisado quem ficou no Inbox mesmo sem Teams; falha só quando os dois falham', async () => {
  m.poeTrava(); m.poeWl(2, BETO); m.poeWl(3, CAIO);
  DEPS.notifica = async (p) => ({ teams: { enviados: 0, total: p.length, semEmail: [], falhas: ['x'], falhasIds: p.map((x) => x.accountId) }, push: null });
  m.sbFalha = (met, tab, q, corpo) => met === 'POST' && corpo.includes('aghr_acc:caio');
  assert.deepEqual((await lancadas({ avisar: 1 })).aviso, { novos: 1, ja: 0, falhas: 1 });
});
test('itens com mais de 30 dias saem na gravação seguinte; as linhas dos outros não são tocadas', async () => {
  m.poeTrava(); m.poeWl(2, BETO);
  m.sb.poe('aghr_acc:beto', { v: 1, itens: [{ uid: `${UID}VELHO`, k: 'COP-1', dia: '2026-11-01', titulo: 'v', por: {}, em: '2026-11-01T12:00:00.000Z', st: 'pend', seg: 1, n: 1, est: [] },
    { uid: `${UID}COPIA`, k: 'COP-1', dia: '2026-11-01', titulo: 'c', por: {}, em: '2026-11-01T12:00:00.000Z', st: 'est', seg: 0, n: 0, est: [{ id: '9', seg: 60, em: '2026-12-01T12:00:00.000Z' }] }] });
  await lancadas({ avisar: 1 });
  assert.deepEqual(m.linha(BETO).itens.map((i) => i.uid).sort(), [UID, `${UID}COPIA`].sort());
});

// ------------------------------------------------------------------------------------------------ aghoras
test('aghoras: cada um lê e dispensa só a própria linha', async () => {
  m.poeTrava(); m.poeWl(1, ANA); m.poeWl(2, BETO); await lancadas({ avisar: 1 });
  const l = await m.chama('reunioes', { aghoras: 'ler' }, BETO);
  assert.equal(l.itens.length, 1);
  assert.deepEqual(l.itens[0], { uid: UID, k: 'COP-1', dia: DIA, dias: [DIA], hora: '', titulo: 'Copel — Status', por: 'Ana Souza', em: new Date(T0).toISOString(), st: 'pend', seg: 3600, n: 1, est: [] });
  assert.equal((await m.chama('reunioes', { aghoras: 'dispensar', uid: UID }, BETO)).ok, true);
  assert.equal((await m.chama('reunioes', { aghoras: 'dispensar', uid: UID }, BETO)).ok, true);
  assert.deepEqual((await m.chama('reunioes', { aghoras: 'ler' }, BETO)).itens, []);
  assert.equal((await m.chama('reunioes', { aghoras: 'ler' }, ANA)).itens.length, 1);
  assert.deepEqual((await lancadas({ avisar: 1 })).aviso, { novos: 0, ja: 2, falhas: 0 });   // manter as horas não faz avisar de novo
});
test('aghoras: identidade, ação e uid inválidos; banco fora não vira lista vazia', async () => {
  assert.equal((await m.chama('reunioes', { aghoras: 'ler' }, null)).status, 401);
  assert.equal((await m.chama('reunioes', { aghoras: 'xyz' })).status, 400);
  assert.equal((await m.chama('reunioes', { aghoras: 'dispensar', uid: 'x' })).status, 400);
  m.sbFalha = () => true;
  const r = await m.chama('reunioes', { aghoras: 'ler' }); assert.equal(r.status, 500); assert.equal(r.itens, undefined);
});

// ------------------------------------------------------------------------------------------------ desfazer o 🚫
const est = (extra = {}) => ({ id: '50', seg: 3600, ini: `${DIA}T14:00:00.000-0300`, hora: '14:00', com: 'x', em: '2026-12-13T12:00:00.000Z', ...extra });
const itemDe = (acc, st, l) => m.sb.poe(`aghr_${acc}`, { v: 1, itens: [{ uid: UID, k: 'COP-1', dia: DIA, titulo: 'Copel — Status', por: { nome: 'Ana Souza' }, em: '2026-12-13T12:00:00.000Z', st, seg: 60, n: 1, est: l }] });
const desfaz = (quem = ANA) => m.chama('reunioes', { agtrava: 'cancelar', uid: UID, desfazer: 1 }, quem);
test('desfazer: o pendente sai do Inbox e quem estornou é avisado uma vez para relançar', async () => {
  m.poeTrava(); m.trava().canc.av = { em: 'x', accs: ['acc:ana', 'acc:beto', 'acc:caio'] };
  itemDe('acc:beto', 'pend', []); itemDe('acc:caio', 'est', [est(), est({ id: '51', rl: { em: 'x', id: '900' } })]);
  const r = await desfaz();
  assert.equal(r.desfeita, true); assert.equal(m.trava().canc, undefined);
  assert.equal(m.item(BETO), null); assert.equal(m.item(CAIO).st, 'desfeita');
  assert.deepEqual(m.avisos.map((a) => a.acc), ['acc:caio']); assert.match(m.avisos[0].texto, /tinha estornado \*\*1h\*\*/);
  assert.equal((await desfaz()).nada, true); assert.equal(m.avisos.length, 1);
  assert.equal((await m.chama('reunioes', { aghoras: 'ler' }, CAIO)).itens[0].st, 'desfeita');
  await m.chama('reunioes', { aghoras: 'dispensar', uid: UID, st: 'desfeita' }, CAIO); assert.equal(m.item(CAIO).st, 'est');   // a cópia fica até vencer
});
test('desfazer: quem desfez não recebe a mensagem, mas o item dele vira "desfeita"; falha no aviso não derruba', async () => {
  m.poeTrava(); m.trava().canc.av = { em: 'x', accs: ['acc:caio'] }; itemDe('acc:caio', 'est', [est()]);
  await desfaz(CAIO); assert.equal(m.item(CAIO).st, 'desfeita'); assert.equal(m.avisos.length, 0);
  m.poeTrava(); m.trava().canc.av = { em: 'x', accs: ['acc:caio'] };
  m.sbFalha = (met, tab, q) => q.includes('aghr_');
  const r = await desfaz(); assert.equal(r.ok, true); assert.equal(r.desfeita, true);
});
test('registrar de novo depois de desfazer avisa de novo e guarda as cópias', async () => {
  m.poeTrava(); itemDe('acc:beto', 'desfeita', [est()]); m.poeWl(2, BETO);
  await lancadas({ avisar: 1 });
  const i = m.item(BETO); assert.equal(i.st, 'pend'); assert.equal(i.est.length, 1); assert.equal(m.linha(BETO).itens.length, 1);
  await m.chama('reunioes', { aghoras: 'dispensar', uid: UID }, BETO);   // manter as horas de agora não joga fora a cópia
  assert.equal(m.item(BETO).st, 'est'); assert.equal(m.item(BETO).est.length, 1);
});

// ------------------------------------------------------------------------------------------------ o que não pode mudar
test('guarda: a resposta de registrar e desfazer o 🚫 é a de sempre, e nada disso lê ou apaga worklog', async () => {
  m.poeTrava({ canc: undefined }); m.poeWl(1, ANA); m.poeConvite(1, ANA, { status: 'pendente', worklog_id: '' });
  const r = await m.chama('reunioes', { agtrava: 'cancelar', uid: UID, titulo: 'Copel — Status', dia: DIA, motivo: 'm' });
  assert.deepEqual(Object.keys(r).sort(), ['cancelada', 'convites', 'ok', 'status', 'trava']); assert.deepEqual(r.convites, { cancelados: 1 });
  assert.deepEqual(Object.keys(r.trava.canc).sort(), ['acc', 'em', 'motivo', 'nome']);
  const d = await desfaz();
  assert.deepEqual(Object.keys(d).sort(), ['desfeita', 'ok', 'status', 'trava']); assert.equal(d.trava.k, 'COP-1'); assert.equal(d.trava.canc, null);
  assert.equal(m.jira.registro.filter((x) => /worklog/.test(x.caminho)).length, 0); assert.equal(m.jira.wls.length, 1);
});
