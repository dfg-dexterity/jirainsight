// 🌙 Lembrete das horas do dia (R004): quem recebe, a mensagem, a rodada (api/_lib/lembretes.js) e os caminhos reais (cron, rota manual, cartão do ranking e ?lemb=1).
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { criaSbFalso } from './sb-falso.mjs';
import { noMundo, estadoEmDia, SEGREDO, SB, PESSOAS as TIME, wl } from './r004-falso.mjs';
import { CLOCKWORK_TETO } from '../api/_lib/util.js';
import * as L from '../api/_lib/lembretes.js';   // namespace: um export que faltar reprova só o teste que o usa

const HOJE = '2026-12-09';   // quarta
const H = 3600;
const PAINEL = 'https://jirainsight.vercel.app';
const PESSOAS = {
  A1: { nome: 'Ana Souza', email: 'Ana@exemplo.invalid' }, A2: { nome: 'Bia Lima', email: 'bia@exemplo.invalid' }, A3: { nome: 'Caio Reis', email: 'caio@exemplo.invalid' },
};
const CFG = (fim, extra) => ({ metaGlobalH: 8, lembretes: { fim: { ativo: true, hora: '17:30', limiarH: 6, ...(fim || {}) } }, ...(extra || {}) });

// ------------------------------------------------------------------------------------------------ quem recebe (pura)
const alvos = (o) => L.lembFimAlvos({ cfg: CFG(), pessoas: PESSOAS, prefs: {}, estadoDia: null, hoje: HOJE, agora: '17:30', porPessoa: {}, ...(o || {}) }).map((p) => p.accountId).join(',');
const TODOS = 'A1,A2,A3';
test('alvos: time desligado, sem configuração, fim de semana, feriado nacional e feriado extra → ninguém', () => {
  assert.equal(alvos(), TODOS);
  assert.equal(alvos({ cfg: CFG({ ativo: false }) }), ''); assert.equal(alvos({ cfg: { metaGlobalH: 8 } }), '');
  assert.equal(alvos({ hoje: '2026-12-12' }), ''); assert.equal(alvos({ hoje: '2026-12-25' }), '');
  assert.equal(alvos({ cfg: CFG({}, { feriadosExtra: { [HOJE]: 'Ponte' } }) }), '');
});
test('alvos: oculto, ausente, fora da vigência, meta 0 e quem desligou ficam de fora', () => {
  assert.equal(alvos({ cfg: CFG({}, { ocultos: [{ a: 'A1' }] }) }), 'A2,A3');
  assert.equal(alvos({ cfg: CFG({}, { ausencias: [{ a: 'A2', de: HOJE, ate: HOJE }] }) }), 'A1,A3');
  assert.equal(alvos({ cfg: CFG({}, { vigencias: { A3: { fim: '2026-12-08' } } }) }), 'A1,A2');
  assert.equal(alvos({ cfg: CFG({}, { metasPessoa: { A1: 0 } }) }), 'A2,A3');
  assert.equal(alvos({ prefs: { A2: { fim: { on: false } } } }), 'A1,A3');
});
test('alvos: a janela começa na hora da pessoa (ou do time) e dura 150 min', () => {
  assert.equal(alvos({ agora: '17:29' }), ''); assert.equal(alvos({ agora: '19:59' }), TODOS); assert.equal(alvos({ agora: '20:00' }), ''); assert.equal(alvos({ agora: 'x' }), '');
  const prefs = { A1: { fim: { hora: '15:00' } }, A2: { fim: { hora: '19:00' } } };
  assert.equal(alvos({ prefs, agora: '15:00' }), 'A1'); assert.equal(alvos({ prefs, agora: '18:00' }), 'A3'); assert.equal(alvos({ prefs, agora: '20:30' }), 'A2');
});
test('alvos: marca do dia — enviada ou em andamento fora; falha com 1 tentativa volta, com 2 não; marca de OUTRO lembrete não conta', () => {
  const m = (x) => ({ estadoDia: { fim: { A1: x } } });
  assert.equal(alvos(m({ n: 1, ok: true })), 'A2,A3'); assert.equal(alvos(m({ n: 1, ok: null })), 'A2,A3');
  assert.equal(alvos(m({ n: 1, ok: false })), TODOS); assert.equal(alvos(m({ n: 2, ok: false })), 'A2,A3');
  assert.equal(alvos({ estadoDia: { plano: { A1: { n: 1, ok: true } } } }), TODOS);
});
test('alvos: limite do time com tolerância de 5 min, e nunca acima da meta do dia da pessoa', () => {
  const com = (seg, cfg, prefs) => alvos({ porPessoa: { A1: seg, A2: 99 * H, A3: 99 * H }, cfg: cfg || CFG(), prefs: prefs || {} });
  assert.equal(com(5 * H + 59 * 60), ''); assert.equal(com(5 * H + 55 * 60), ''); assert.equal(com(5 * H + 50 * 60), 'A1'); assert.equal(com(6 * H), '');
  const meta4 = CFG({}, { metasPessoa: { A1: 4 } });
  assert.equal(com(3 * H, meta4), 'A1'); assert.equal(com(4 * H, meta4), '');
  assert.deepEqual(L.lembFimAlvos({ cfg: meta4, pessoas: PESSOAS, prefs: {}, estadoDia: null, hoje: HOJE, agora: '17:30', porPessoa: { A1: 3 * H, A2: 99 * H, A3: 99 * H } })
    .map(({ email, seg, metaSeg, alvoSeg }) => ({ email, seg, metaSeg, alvoSeg })), [{ email: 'ana@exemplo.invalid', seg: 3 * H, metaSeg: 4 * H, alvoSeg: 4 * H }]);
  assert.equal(com(7 * H, CFG({ limiarH: 'meta' })), 'A1'); assert.equal(com(7 * H, CFG({ limiarH: 10 })), 'A1');
  assert.equal(com(7 * H, CFG(), { A1: { fim: { limiarH: 'meta' } } }), 'A1'); assert.equal(com(3 * H, CFG(), { A1: { fim: { limiarH: 2 } } }), '');
  assert.equal(com(3 * H, CFG(), { A1: { fim: { limiarH: '' } } }), 'A1');
});

// ------------------------------------------------------------------------------------------------ configuração e preferências
test('lembCfg: fim nasce desligado, 17:30 e 6h; hora e limite fora da lista voltam ao padrão', () => {
  assert.deepEqual(L.lembCfg({}).fim, { ativo: false, hora: '17:30', limiarH: 6 });
  assert.deepEqual(L.lembCfg({ lembretes: { fim: { ativo: true, hora: '14:30', limiarH: 99 } } }).fim, { ativo: true, hora: '17:30', limiarH: 6 });
  assert.deepEqual(L.lembCfg({ lembretes: { fim: { ativo: true, hora: '19:00', limiarH: 'meta' } } }).fim, { ativo: true, hora: '19:00', limiarH: 'meta' });
  assert.deepEqual([L.LEMB_TIPOS.fim.horas[0], L.LEMB_TIPOS.fim.horas.at(-1), L.LEMB_TIPOS.fim.horas.length], ['15:00', '19:00', 9]);
});
test('prefs: limite vazio = o do time; valor fora da lista e limite em lembrete que não tem → mensagem do 400; o patch troca só o campo mexido', () => {
  assert.deepEqual(L.lembPrefsLimpa(null).fim, { on: true, hora: '', limiarH: '' }); assert.equal(L.lembPrefsLimpa({ fim: { limiarH: '6' } }).fim.limiarH, '');
  for (const v of ['', 'meta', 1, 10]) assert.equal(L.lembPrefsErro({ fim: { limiarH: v } }), '');
  for (const v of [99, 0, '6', 5.5, null]) assert.equal(L.lembPrefsErro({ fim: { limiarH: v } }), 'Limite inválido para "fim" — use a meta ou de 1 a 10 horas (ou vazio para o do time).');
  assert.match(L.lembPrefsErro({ plano: { limiarH: 6 } }), /não tem limite/);
  assert.deepEqual(L.lembPrefsMescla({ fim: { on: false, hora: '18:00', limiarH: 4 } }, { fim: { limiarH: 'meta' } }).fim, { on: false, hora: '18:00', limiarH: 'meta' });
});

// ------------------------------------------------------------------------------------------------ a mensagem
const RODAPE = '_Se você acabou de apontar, desconsidere. Para mudar a hora, o limite ou desligar: ⚙️ Central de configurações › ⏰ Meus lembretes._';
test('mensagem: com horas, convites e o último ticket', () => {
  const m = L.lembFimMsg({ nome: 'Ana Souza', seg: 3 * H, metaSeg: 8 * H, convites: { n: 2, seg: 3 * H }, exemploK: 'COPEL-42' }, `${PAINEL}/`, HOJE, '17:30');
  assert.equal(m.teams.titulo, '🌙 Suas horas de hoje: 3h de 8h');
  assert.equal(m.teams.texto, ['Oi, Ana! Pelo que li às 17:30, você apontou **3h** de **8h** hoje — faltam **5h** para a meta do dia.',
    `📥 Você tem **2 apontamento(s) esperando a sua confirmação** (3h de hoje): [confirmar no Inbox](${PAINEL}/?v=inbox)`, `[⏱ Apontar agora](${PAINEL}/?v=apontar)`,
    '💬 Ou peça ao bot do Teams: `aponte 2h no COPEL-42` — ele deixa pronto e você confirma com 1 toque.', RODAPE].join('\n\n'));
  assert.deepEqual(m.push, { titulo: '🌙 Suas horas de hoje', corpo: 'Você tem 3h de 8h hoje.', url: '/?v=inbox', tag: `lemb-fim-${HOJE}` });
});
test('mensagem: sem nada apontado, sem nome, sem ticket recente e sem convites', () => {
  const m = L.lembFimMsg({ nome: '', seg: 0, metaSeg: 8 * H }, PAINEL, HOJE, '18:02');
  assert.equal(m.teams.titulo, '🌙 Você ainda não apontou hoje');
  assert.equal(m.teams.texto, ['Oi! Pelo que li às 18:02, você ainda não apontou nada hoje (meta do dia: **8h**).', `[⏱ Apontar agora](${PAINEL}/?v=apontar)`,
    '💬 Ou peça ao bot do Teams: `aponte 4h no ABC-123` (troque pela chave do seu ticket) — ele deixa pronto e você confirma com 1 toque.', RODAPE].join('\n\n'));
  assert.equal(m.push.corpo, 'Você ainda não apontou hoje.'); assert.equal(m.push.url, '/?v=apontar');
});
test('mensagem: o exemplo do bot é um pedido que o próprio bot entende, de 30m a 4h', async () => {
  const { botHorasIntent } = await import('../api/_lib/botHoras.js');
  for (const [falta, tempo, seg] of [[30 * 60, '30m', 1800], [59 * 60, '30m', 1800], [H, '1h', H], [100 * 60, '1h30', 5400], [2 * H, '2h', 2 * H], [7 * H, '4h', 4 * H]]) {
    const texto = L.lembFimMsg({ seg: 8 * H - falta, metaSeg: 8 * H, exemploK: 'COPEL-42' }, PAINEL, HOJE, '17:30').teams.texto;
    const pedido = /`([^`]+)`/.exec(texto)[1];
    assert.equal(pedido, `aponte ${tempo} no COPEL-42`);
    const i = botHorasIntent(pedido, HOJE); assert.equal(i.tipo, 'apontar'); assert.equal(i.seg, seg); assert.equal(i.issue, 'COPEL-42');
  }
});
test('mensagem: o exemplo do bot desconta o que já espera confirmação; sobrando menos de 30 min, a linha não sai', () => {
  const linha = (seg, convSeg) => (/💬.*/.exec(L.lembFimMsg({ seg, metaSeg: 8 * H, exemploK: 'COPEL-42', ...(convSeg === undefined ? {} : { convites: { n: 1, seg: convSeg } }) }, PAINEL, HOJE, '17:30').teams.texto) || [''])[0];
  assert.match(linha(3 * H, 3.5 * H), /`aponte 1h30 no COPEL-42`/); assert.match(linha(3 * H), /`aponte 4h no/);
  assert.equal(linha(3 * H, 5 * H), ''); assert.equal(linha(3 * H, 6 * H), ''); assert.equal(linha(3 * H, 4.6 * H), ''); assert.equal(linha(7.7 * H), '');
});
test('push: sem chave de ticket, link, e-mail nem R$', () => {
  const { push } = L.lembFimMsg({ nome: 'Ana', seg: 3 * H, metaSeg: 8 * H, convites: { n: 1, seg: H }, exemploK: 'COPEL-42' }, PAINEL, HOJE, '17:30');
  assert.ok(!/COPEL|https?:|@|R\$|Ana/.test(`${push.titulo} ${push.corpo}`));
});
test('guarda: as mensagens de planejar o dia e do resumo não mudaram (impressão digital dos textos de antes do R004)', () => {
  const textos = [L.lembPlanoMsg({ nome: 'Ana Souza', usou: false }, PAINEL, HOJE), L.lembPlanoMsg({ nome: '', usou: true }, PAINEL, HOJE), L.LEMB_MSGS.resumo({ nome: 'Ana Souza' }, PAINEL)];
  assert.equal(createHash('sha256').update(JSON.stringify(textos)).digest('hex').slice(0, 16), '22b6c33c33d2a198');   // mudou um desses textos de propósito? recalcule aqui
});

// ------------------------------------------------------------------------------------------------ a rodada
const DEPS = { ...L.LEMB_DEPS };
async function amb(opc, fn) {
  const sb = criaSbFalso({ base: SB }); const x = { sb, envios: [], leituras: [], esperas: [], opc };
  mock.timers.enable({ apis: ['Date'], now: new Date(opc.relogio || '2026-12-09T20:30:00.000Z') });   // 17:30 em São Paulo
  Object.assign(L.LEMB_DEPS, {
    fetch: sb.fetch, usuarios: async () => PESSOAS, canais: () => opc.canais || { teams: true, push: false }, marcas: async () => opc.marcas || { ok: true, horas: 0, listas: 0 },
    espera: async (ms) => { x.esperas.push(ms); x.leiturasNaEspera = x.leituras.length; },
    cw: async (de, ate) => { x.leituras.push([de, ate]); if (opc.cw instanceof Error) throw opc.cw; return opc.cw === undefined ? [] : opc.cw; },
    convites: async (a) => { if (opc.convites instanceof Error) throw opc.convites; return opc.convites === null ? null : (opc.convites || []).filter((c) => c.account_id === a); },
    notifica: async (ps, msgDe, o) => {
      ps.forEach((p) => x.envios.push({ a: p.accountId, tipo: o.tipo, teams: msgDe(p), push: o.push(p) }));
      const semRespostaIds = ps.map((p) => p.accountId).filter((a) => (opc.semResposta || []).includes(a));
      const falhasIds = ps.map((p) => p.accountId).filter((a) => (opc.falham || []).includes(a) || semRespostaIds.includes(a));
      return { teams: { enviados: ps.length - falhasIds.length, falhasIds, ...(semRespostaIds.length ? { semRespostaIds } : {}) }, push: null };
    },
  });
  L.lembPodaReinicia();
  x.roda = (o) => L.lembFimRoda({ cfg: opc.cfg || CFG(), hoje: HOJE, agora: '17:30', sb: { base: SB, headers: {} }, painel: PAINEL, ...(o || {}) });
  x.dia = () => (sb.rows.get(`lbdia_${HOJE}`) || {}).data;
  x.quem = () => x.envios.map((e) => e.a).sort().join(',');
  try { return await fn(x); } finally { mock.timers.reset(); Object.assign(L.LEMB_DEPS, DEPS); }
}
const APONTADO = [wl('A1', `${HOJE}T09:00:00-03:00`, 3 * H, 'COPEL-42'), wl('A2', `${HOJE}T09:00:00-03:00`, 7 * H, 'RDF-7')];
test('rodada: envia a quem está abaixo do limite e marca com as horas, a meta e o alvo; a 2ª rodada não envia de novo', () => amb({ cw: APONTADO }, async (x) => {
  const r = await x.roda();
  assert.deepEqual(r, { feito: true, leu: true, alvos: 2, enviados: 2, falhas: 0 }); assert.equal(x.quem(), 'A1,A3'); assert.deepEqual(x.leituras, [['2026-12-03', HOJE]]);
  const { em, ...m } = x.dia().fim.A1; assert.ok(em); assert.deepEqual(m, { n: 1, ok: true, s: 3 * H, ms: 8 * H, al: 6 * H });
  assert.equal(x.envios[0].tipo, 'lembretes'); assert.equal(x.envios.find((e) => e.a === 'A1').teams.titulo, '🌙 Suas horas de hoje: 3h de 8h');
  assert.equal((await x.roda()).alvos, 0); assert.equal(x.envios.length, 2);
}));
test('rodada: duas ao mesmo tempo → cada pessoa recebe uma vez', () => amb({ cw: APONTADO }, async (x) => {
  const rs = await Promise.all([x.roda(), x.roda()]);
  assert.equal(x.quem(), 'A1,A3'); assert.equal(rs.reduce((s, r) => s + r.enviados, 0), 2);
}));
test('rodada: falha do Teams tenta mais uma vez e para', () => amb({ cw: APONTADO, falham: ['A1'] }, async (x) => {
  assert.equal((await x.roda()).falhas, 1); assert.equal((await x.roda()).alvos, 1); assert.equal((await x.roda()).alvos, 0);
  assert.equal(x.envios.filter((e) => e.a === 'A1').length, 2); assert.equal(x.dia().fim.A1.n, 2);
}));
test('a marca `fim` sobrevive às marcas de planejar e do resumo gravadas depois no mesmo dia — e chave desconhecida também', () => amb({ cw: APONTADO }, async (x) => {
  const ctx = { base: SB, headers: {} };
  await x.roda();
  const fim = JSON.stringify(x.dia().fim);
  x.sb.poe(`lbdia_${HOJE}`, { ...x.dia(), futuro: { A1: { n: 1, ok: true } } });
  await L.lembReivindica(ctx, HOJE, 'plano', ['A1']); await L.lembConfirma(ctx, HOJE, 'plano', { A1: true });
  await L.lembReivindica(ctx, HOJE, 'resumo', ['A2'], { sem: '2026-12-07', dados: { A2: { nota: 80 } } }); await L.lembConfirma(ctx, HOJE, 'resumo', { A2: true }, { sem: '2026-12-07' });
  const d = x.dia();
  assert.equal(JSON.stringify(d.fim), fim); assert.deepEqual(d.futuro, { A1: { n: 1, ok: true } }); assert.equal(d.plano.A1.ok, true); assert.equal(d.resumo.p.A2.nota, 80);
  assert.equal((await x.roda()).alvos, 0, 'ninguém é lembrado de novo');
}));
test('leitura das horas que falha, não é lista, vem cortada ou VAZIA para o time todo: ninguém marcado, ninguém avisado, sem o texto da origem na resposta', async () => {
  const erro = new Error('Clockwork 500: {"user":"ana@exemplo.invalid"}');
  const prazo = Object.assign(new Error('tempo esgotado'), { codigo: 'prazo' });
  for (const cw of [erro, prazo, null, { erro: 'x' }, new Array(CLOCKWORK_TETO).fill(null), []]) {
    await amb({ cw }, async (x) => {
      const r = await x.roda();
      assert.equal(r.feito, false); assert.ok(r.erro); assert.ok(!/@|user/.test(r.erro), r.erro); assert.equal(x.envios.length, 0); assert.equal(x.dia(), undefined);
    });
  }
  await amb({ cw: erro }, async (x) => { assert.match((await x.roda()).erro, /Clockwork \(500\)/); x.opc.cw = APONTADO; assert.equal((await x.roda()).enviados, 2, 'o tique seguinte tenta de novo'); });
});
test('ninguém na janela: o Clockwork não é chamado', () => amb({ cw: APONTADO }, async (x) => {
  assert.deepEqual(await x.roda({ agora: '16:00' }), { feito: true, alvos: 0, enviados: 0, falhas: 0, leu: false });
  assert.equal(x.leituras.length, 0);
}));
test('quem já foi lido acima do limite sai dos candidatos: os tiques seguintes nem esperam nem leem, e ninguém vira "enviado"', () => amb({ cw: APONTADO }, async (x) => {
  await x.roda(); assert.equal(x.leituras.length, 1);
  x.opc.marcas = { ok: true, horas: Date.now() - 20_000 };
  assert.deepEqual(await x.roda({ agora: '18:00' }), { feito: true, alvos: 0, enviados: 0, falhas: 0, leu: false });
  assert.equal(x.leituras.length, 1); assert.equal(x.esperas.length, 0);
  assert.equal(x.dia().fim.A2, undefined); assert.equal(x.dia().fimLido.A2.s, 7 * H); assert.equal(x.dia().fimLido.A1, undefined);
}));
test('quem subiu o próprio limite depois de lido volta a ser candidato; a janela de cada pessoa continua valendo', () => amb({ cw: APONTADO }, async (x) => {
  await x.roda();
  x.sb.poe('lemb_A2', { v: 1, fim: { on: true, hora: '', limiarH: 'meta' } });
  assert.equal((await x.roda({ agora: '18:00' })).enviados, 1); assert.equal(x.quem(), 'A1,A2,A3'); assert.equal(x.dia().fim.A2.al, 8 * H);
}));
test('Teams sem resposta (pode ter chegado): não repete, não conta como enviado nem como falha', () => amb({ cw: APONTADO, semResposta: ['A1'] }, async (x) => {
  assert.deepEqual(await x.roda(), { feito: true, leu: true, alvos: 2, enviados: 1, falhas: 0, semResposta: 1 });
  assert.equal((await x.roda()).alvos, 0); assert.equal(x.envios.filter((e) => e.a === 'A1').length, 1); assert.equal(x.dia().fim.A1.ok, null);
}));
test('alguém apontou pelo app há 30 s: espera o que falta dos 90 s ANTES de ler; marca antiga não espera; relógio adiantado espera no máximo 90 s', async () => {
  const t = Date.parse('2026-12-09T20:30:00.000Z');
  await amb({ cw: APONTADO, marcas: { ok: true, horas: t - 30_000 } }, async (x) => { const r = await x.roda(); assert.deepEqual(x.esperas, [60_000]); assert.equal(x.leiturasNaEspera, 0); assert.equal(r.esperouMs, 60_000); });
  await amb({ cw: APONTADO, marcas: { ok: true, horas: t - 91_000 } }, async (x) => { await x.roda(); assert.deepEqual(x.esperas, []); });
  await amb({ cw: APONTADO, marcas: { ok: true, horas: t + 600_000 } }, async (x) => { await x.roda(); assert.deepEqual(x.esperas, [90_000]); });
  await amb({ cw: APONTADO, marcas: { ok: false } }, async (x) => { assert.equal((await x.roda()).enviados, 2); assert.deepEqual(x.esperas, []); });
});
test('apontamento de ontem não conta para hoje, mas dá o ticket do exemplo (o mais recente)', () => amb({
  cw: [wl('A1', '2026-12-08T16:00:00-03:00', 8 * H, 'NOVO-2'), wl('A1', '2026-12-04T09:00:00-03:00', 8 * H, 'VELHO-1'), wl('A1', '2026-12-08T18:00:00-03:00', 60, 'chave ruim`')],
}, async (x) => {
  await x.roda();
  const t = x.envios.find((e) => e.a === 'A1').teams; assert.equal(t.titulo, '🌙 Você ainda não apontou hoje'); assert.ok(t.texto.includes('`aponte 4h no NOVO-2`'));
  assert.ok(x.envios.find((e) => e.a === 'A3').teams.texto.includes('no ABC-123` (troque'));
}));
test('convites: só os de hoje entram na mensagem, não contam como horas; leitura que falha = mensagem sem a linha', async () => {
  const c = (a, inicio, segundos) => ({ account_id: a, inicio, segundos });
  await amb({ cw: APONTADO, convites: [c('A1', HOJE, 3 * H), c('A1', HOJE, 2 * H), c('A1', '2026-12-08', H)] }, async (x) => {
    await x.roda();
    assert.ok(x.envios.find((e) => e.a === 'A1').teams.texto.includes('**2 apontamento(s) esperando a sua confirmação** (5h de hoje)'));
    assert.ok(!x.envios.find((e) => e.a === 'A3').teams.texto.includes('📥')); assert.equal(x.dia().fim.A1.s, 3 * H);
  });
  for (const convites of [new Error('fora'), null]) {
    await amb({ cw: APONTADO, convites }, async (x) => { assert.equal((await x.roda()).enviados, 2); assert.ok(x.envios.every((e) => !e.teams.texto.includes('📥'))); });
  }
});
test('prévia (dry): conta, mostra o exemplo, não marca, não envia e não espera', () => amb({ cw: APONTADO, marcas: { ok: true, horas: Date.parse('2026-12-09T20:29:50.000Z') } }, async (x) => {
  const r = await x.roda({ dry: true });
  assert.equal(r.alvos, 2); assert.equal(r.dry, true); assert.match(r.previa.texto, /^Oi, Pessoa!/); assert.equal(x.envios.length, 0); assert.equal(x.dia(), undefined); assert.equal(x.esperas.length, 0);
}));
test('sem canal: ninguém é marcado; banco fora: nada sai; orçamento do tique gasto: adiado', async () => {
  await amb({ cw: APONTADO, canais: { teams: false, push: false } }, async (x) => { const r = await x.roda(); assert.equal(r.semCanal, true); assert.equal(x.dia(), undefined); assert.equal(x.leituras.length, 0); });
  await amb({ cw: APONTADO }, async (x) => { x.sb.falhar = (m) => m !== 'GET'; const r = await x.roda(); assert.equal(r.feito, false); assert.equal(x.envios.length, 0); });
  await amb({ cw: APONTADO }, async (x) => { assert.match((await x.roda({ t0: Date.now() - 21_000 })).motivo, /adiado/); });
});
test('a resposta da rodada nunca traz nome, e-mail nem accountId', () => amb({ cw: APONTADO, falham: ['A1'] }, async (x) => {
  const textos = [await x.roda(), await x.roda(), await x.roda({ dry: true })].map((r) => JSON.stringify(r));
  assert.ok(textos.every((t) => !/Ana|Bia|Caio|@|"?A[123]"?/.test(t)), textos.join('\n'));
}));

// ------------------------------------------------------------------------------------------------ caminhos reais
const T1730 = '2026-12-09T20:30:00.000Z';
const REAL = (extra) => ({ agora: T1730, dm: true, cfg: CFG(), estado: estadoEmDia(), worklogs: [wl('A1', `${HOJE}T09:00:00-03:00`, 3 * H, 'COPEL-42'), wl('A2', `${HOJE}T09:00:00-03:00`, 7 * H)], ...(extra || {}) });
test('cron às 17:30: a mensagem direta sai para quem está abaixo, com os convites de hoje e o link fixo', () => noMundo(REAL({ convites: [{ account_id: 'A1', inicio: HOJE, segundos: H }] }), async (m) => {
  const r = await m.chama({ query: { cron: '1' }, headers: { host: 'algo-abc.vercel.app' } });
  assert.deepEqual(r.corpo.lembretes.fim, { feito: true, leu: true, alvos: 2, enviados: 2, falhas: 0 }); assert.match(r.corpo.lembretes.plano.motivo, /desligado/);
  assert.deepEqual(m.dms.map((d) => d.email).sort(), ['ana@exemplo.invalid', 'caio@exemplo.invalid']);
  const ana = m.dms.find((d) => d.nome === 'Ana Souza');
  assert.ok(ana.texto.includes('Pelo que li às 17:30') && ana.texto.includes(`(1h de hoje): [confirmar no Inbox](${PAINEL}/?v=inbox)`) && !ana.texto.includes('algo-abc'));
  assert.equal((await m.chama({ query: { cron: '1' } })).corpo.lembretes.fim.alvos, 0); assert.equal(m.dms.length, 2);
}));
test('cron com o Clockwork fora: ninguém recebe, ninguém é marcado e o tique segue; no tique seguinte sai', () => noMundo(REAL({ cwStatus: 500 }), async (m) => {
  const r = await m.chama({ query: { cron: '1' } });
  assert.equal(r.status, 200); assert.equal(r.corpo.lembretes.fim.feito, false); assert.equal(m.dms.length, 0); assert.equal(m.linha(`lbdia_${HOJE}`), null); assert.ok(r.corpo.ranking);
  m.opc.cwStatus = 0; assert.equal((await m.chama({ query: { cron: '1' } })).corpo.lembretes.fim.enviados, 2);
}));
test('cron às 10:00 e às 21:35: fora da faixa, nada é lido', async () => {
  for (const agora of ['2026-12-09T13:00:00.000Z', '2026-12-10T00:35:00.000Z']) {
    await noMundo(REAL({ agora }), async (m) => { const r = await m.chama({ query: { cron: '1' } }); assert.match(r.corpo.lembretes.fim.motivo, /fora da faixa 14:30–21:30/); assert.equal(m.dms.length, 0); assert.equal(m.cw.length, 0); });
  }
});
test('rota manual: qual=fim com dry conta sem enviar; qual desconhecido (inclusive nome de método) = 400; sem confirmar = 400', () => noMundo(REAL({ segredo: SEGREDO }), async (m) => {
  const r = await m.chama({ query: { tipo: 'lembretes', qual: 'fim', dry: '1' } });
  assert.equal(r.status, 200); assert.equal(r.corpo.qual, 'fim'); assert.equal(r.corpo.alvos, 2); assert.equal(m.dms.length, 0); assert.ok(!/Ana|Caio|@/.test(JSON.stringify(r.corpo)));
  for (const qual of ['xyz', 'constructor', 'toString']) {
    const e = await m.chama({ query: { tipo: 'lembretes', qual, dry: '1' } }); assert.equal(e.status, 400); assert.equal(e.corpo.erro, 'qual inválido — use plano, fim ou resumo.');
  }
  assert.equal((await m.chama({ query: { tipo: 'lembretes', qual: 'fim' } })).status, 400);
  assert.equal((await m.chama({ query: { tipo: 'lembretes', qual: 'fim', confirmar: '1' } })).corpo.enviados, 2);
}));
const RANKING = (fim) => ({ agora: '2026-12-09T12:00:00.000Z', cfg: CFG(), estado: estadoEmDia(), worklogs: [wl('A1', '2026-12-08T09:00:00-03:00', 6 * H - 200), wl('A2', '2026-12-08T09:00:00-03:00', 2 * H)], fim });
test('cartão do ranking do dia seguinte: só a contagem, logo abaixo dos indicadores; sem envio, sem linha', () => noMundo(RANKING(), async (m) => {
  const cartao = async () => (await m.chama({ query: { dry: '1' } })).corpo.cartao.attachments[0].content.body;
  const marca = (ok, al = 6 * H) => ({ n: 1, ok, s: H, ms: 8 * H, al });
  const antes = await cartao();
  m.sb.poe('lbdia_2026-12-08', { v: 1, dia: '2026-12-08', plano: {}, fim: { A3: marca(false), A2: marca(null) } }); assert.deepEqual(await cartao(), antes);
  m.sb.poe('lbdia_2026-12-08', { v: 1, dia: '2026-12-08', plano: {}, fim: { A1: marca(true), A2: marca(true), A3: marca(false) } });
  const b = await cartao(); const i = b.findIndex((x) => String(x.text || '').startsWith('🔔'));
  assert.equal(b[i].text, '🔔 Lembrete de fim do dia: enviado a 2 pessoa(s); 1 completaram as horas depois.');
  assert.equal(b[i - 1].type, 'ColumnSet'); assert.deepEqual(b.filter((_, j) => j !== i), antes);
  m.sb.falhar = (met, c) => c.includes('lbdia_'); assert.deepEqual(await cartao(), antes, 'leitura que falha não derruba o ranking');
}));
test('?lemb=1: o GET traz tipos, time e prefs do lembrete novo; limite inválido = 400; o exemplo sai só para quem pede', () => noMundo(REAL(), async (m) => {
  const eu = { 'x-jira-email': TIME.A1.email, 'x-jira-token': 'tk' }; const lemb = (o) => m.chama({ arquivo: 'config', query: { lemb: '1' }, headers: eu, ...(o || {}) });
  const g = (await lemb()).corpo;
  assert.deepEqual(g.time.fim, { ativo: true, hora: '17:30', limiarH: 6 }); assert.deepEqual(g.time.plano, { ativo: false, hora: '09:30' }); assert.deepEqual(g.prefs.fim, { on: true, hora: '', limiarH: '' });
  assert.deepEqual(g.tipos.fim.limiar, { padrao: 6, opcoes: ['meta', 1, 2, 3, 4, 5, 6, 7, 8, 9, 10] }); assert.equal(g.tipos.plano.limiar, undefined);
  const ruim = await lemb({ metodo: 'POST', corpo: { acao: 'prefs', prefs: { fim: { limiarH: 99 } } } }); assert.equal(ruim.status, 400); assert.match(ruim.corpo.erro, /Limite inválido/);
  const bom = await lemb({ metodo: 'POST', corpo: { acao: 'prefs', prefs: { fim: { limiarH: 4 } } } }); assert.deepEqual(bom.corpo.prefs.fim, { on: true, hora: '', limiarH: 4 });
  L.lembTesteReinicia();
  const t = await lemb({ metodo: 'POST', corpo: { acao: 'testar', qual: 'fim' } });
  assert.equal(t.corpo.ok, true); assert.equal(m.dms.length, 1); assert.equal(m.dms[0].email, TIME.A1.email); assert.equal(m.dms[0].titulo, '🧪 Exemplo — 🌙 Suas horas de hoje: 3h de 8h');
}));
