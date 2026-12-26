// 📮 Nenhuma mensagem do cron se repete (R004): com 28 tiques por dia, só volta a ser tentado o que COM CERTEZA não chegou. Handler REAL de api/teams.js, tique a tique.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { noMundo, estadoEmDia, SEGREDO, wl, resp } from './r004-falso.mjs';
import { bqMontaADF, bqEscalaCalcula } from '../api/_lib/bloqueios.js';

const DIA = '2026-12-09';   // quarta
const CFG = (extra) => ({ metaGlobalH: 8, teamsHora: '08:00', ...(extra || {}) });
const hhmm = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
const sp = (dia, hora) => new Date(`${dia}T${hora}:05-03:00`).toISOString();
/** Os tiques de 30 em 30 min de `de` a `ate` (HH:MM, São Paulo), como a Vercel os dispara. → as respostas. */
async function tiques(m, dia, de, ate) {
  const min = (h) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3)); const out = [];
  for (let t = min(de); t <= min(ate); t += 30) {
    m.relogio(sp(dia, hhmm(t)));
    out.push((await m.chama({ query: { cron: '1' }, headers: { 'x-vercel-cron-schedule': '0,30 9-23 * * 1-5' } })).corpo);
  }
  return out;
}
const dmsDe = (m, nome) => m.dms.filter((d) => d.email.startsWith(nome)).length;
const primeira = (n, ruim) => { let i = 0; return () => ((i += 1) <= n ? ruim : 200); };

// ------------------------------------------------------------------------------------------------ 🚧 bloqueios
const comentario = (quem, prazo) => ({ id: '1', created: '2026-12-01T10:00:00.000-0300', author: { accountId: 'A3', displayName: 'Caio Reis' },
  body: bqMontaADF({ tipo: 'abrir', id: 'b1abc', nivel: 'crit', quem: { tipo: 'time', pessoas: quem.map((a) => ({ a, nome: a })) }, prazo, texto: 'falta acesso' }) });
const BLOQ = (extra, prazo = DIA) => ({ agora: sp(DIA, '09:00'), dm: true, cfg: CFG(), estado: estadoEmDia({ ultimaEscalaBloq: '2026-12-08' }),
  rota: (u, o) => {
    if (u.includes('/comment')) return resp(200, { comments: [comentario(['A1', 'A2'], prazo)], total: 1 });
    if (u.endsWith('/rest/api/3/field')) return resp(200, []);
    if (u.includes('/rest/api/3/search') && String((o && o.body) || '').includes('bloqueio-aberto')) {
      return resp(200, { issues: [{ key: 'COPEL-9', fields: { summary: 'x', labels: ['bloqueio-aberto'], status: { name: 'Fazendo', statusCategory: { key: 'indeterminate' } }, assignee: { accountId: 'A3' }, project: { key: 'COPEL', name: 'Copel' } } }], isLast: true });
    }
    return undefined;
  }, ...(extra || {}) });
const bia = (st) => (corpo) => (corpo.email.startsWith('bia') ? st : 200);

test('bloqueios: o fluxo recusa a Bia o dia todo → a Ana recebe UMA vez, a Bia é tentada 2 vezes e o cursor anda', () => noMundo(BLOQ({ dmStatus: bia(500) }), async (m) => {
  const rs = await tiques(m, DIA, '09:00', '20:30');
  assert.equal(dmsDe(m, 'ana'), 1); assert.equal(dmsDe(m, 'bia'), 2);
  assert.match(rs[0].bloqueios.erro, /só para quem ficou sem/); assert.match(rs[1].bloqueios.aviso, /2 tentativas hoje/); assert.match(rs[2].bloqueios.motivo, /já enviado hoje/);
  assert.equal(m.estado().ultimaEscalaBloq, DIA);
  assert.ok(!/A1|A2|Bia|Ana|@/.test(JSON.stringify(rs.map((r) => r.bloqueios))));
}));
test('bloqueios: no dia seguinte só a Bia é tentada de novo; quando chega, acabou', () => noMundo(BLOQ({ dmStatus: bia(500) }, '2026-12-10'), async (m) => {
  m.sb.poe('bloq_estado', { v: 1, esc: {}, lemb: { 'COPEL-9#b1abc': { prazo: '2026-12-10', em: DIA, falta: ['A2'] } }, tent: { A2: { d: DIA, n: 2 } }, em: 'x' });
  m.opc.dmStatus = 200;
  await tiques(m, '2026-12-10', '09:00', '12:00');
  assert.equal(dmsDe(m, 'ana'), 0); assert.equal(dmsDe(m, 'bia'), 1); assert.deepEqual(m.linha('bloq_estado').lemb['COPEL-9#b1abc'], { prazo: '2026-12-10', em: DIA });
}));
test('bloqueios: sem resposta do Teams pode ter chegado → uma mensagem para cada um e nada mais', () => noMundo(BLOQ({ dmStatus: bia('sem-resposta') }), async (m) => {
  const rs = await tiques(m, DIA, '09:00', '12:00');
  assert.equal(dmsDe(m, 'ana'), 1); assert.equal(dmsDe(m, 'bia'), 1); assert.equal(rs[0].bloqueios.semResposta, 1); assert.equal(rs[0].bloqueios.feito, true);
}));
test('bloqueios: a marca é gravada ANTES do envio; banco que recusa a marca = ninguém recebe agora, uma vez no tique seguinte', () => noMundo(BLOQ(), async (m) => {
  let marcado = null; m.opc.dmStatus = () => { marcado = marcado || JSON.stringify((m.linha('bloq_estado') || {}).lemb); return 200; };
  let n = 0; m.sb.falhar = (met, c) => met === 'POST' && c === 'jirainsight_config' && !m.linha('bloq_estado') && (n += 1) === 1;
  await tiques(m, DIA, '09:00', '09:00'); assert.equal(m.dms.length, 0);
  await tiques(m, DIA, '09:30', '12:00'); assert.equal(m.dms.length, 2); assert.match(marcado || '', /COPEL-9#b1abc/);
}));
test('bloqueios: o banco grava a marca e a resposta se perde → o aviso sai nesta rodada, uma vez para cada um', () => noMundo(BLOQ(), async (m) => {
  const f = globalThis.fetch; let n = 0;
  globalThis.fetch = async (u, o) => { const r = await f(u, o); return String(u).includes('jirainsight_config') && o && o.method === 'POST' && String(o.body).includes('bloq_estado') && (n += 1) === 1 ? resp(503, 'a resposta se perdeu') : r; };
  const rs = await tiques(m, DIA, '09:00', '10:30');
  assert.equal(n >= 1, true); assert.equal(dmsDe(m, 'ana'), 1); assert.equal(dmsDe(m, 'bia'), 1); assert.equal(rs[0].bloqueios.feito, true);
}));
test('bqEscalaCalcula: linha antiga (sem `falta`) vale para todos; quem deixou de ser destinatário sai; quem gastou as tentativas espera', () => {
  const itens = [{ k: 'COPEL-9', p: 'COPEL', respId: 'A3', bloqueios: [{ id: 'b1abc', st: 'aberto', nivel: 'crit', quem: { tipo: 'time', pessoas: [{ a: 'A1' }, { a: 'A2' }] }, prazo: DIA }] }];
  const calc = (lemb, tent) => { const r = bqEscalaCalcula({ itens, estado: { v: 1, esc: {}, lemb: { 'COPEL-9#b1abc': { prazo: DIA, em: DIA, ...lemb } }, ...(tent ? { tent } : {}) }, hoje: DIA, cfg: {}, usuarios: {} });
    return [r.lembretes.map((g) => g.para.accountId).join(), (r.novoEstado.lemb['COPEL-9#b1abc'].falta || []).join()]; };
  assert.deepEqual(calc({}), ['', '']); assert.deepEqual(calc({ falta: ['A2', 'A9'] }), ['A2', '']);
  assert.deepEqual(calc({ falta: ['A2'] }, { A2: { d: DIA, n: 2 } }), ['', 'A2']); assert.deepEqual(calc({ falta: ['A2'] }, { A2: { d: '2026-12-08', n: 2 } }), ['A2', '']);
});

// ------------------------------------------------------------------------------------------------ 📊 cartões do canal
const RANK = (extra) => ({ agora: sp(DIA, '08:00'), cfg: CFG(), estado: estadoEmDia({ ultimoEnvio: '2026-12-08' }), worklogs: [wl('A1', '2026-12-08T09:00:00-03:00', 7200)], ...(extra || {}) });
for (const st of [500, 400, 'recusada']) {
  test(`ranking: o Teams recusa (${st}) → 3 tentativas no dia, com o motivo; no dia seguinte o cartão novo sai`, () => noMundo(RANK({ canalStatus: st }), async (m) => {
    const rs = await tiques(m, DIA, '08:00', '20:30');
    assert.equal(m.canal.length, 3); assert.deepEqual(rs.slice(0, 3).map((r) => r.ranking.tentativa), [1, 2, 3]); assert.match(rs.at(-1).ranking.motivo, /recusou o cartão 3 vezes hoje/);
    assert.equal(m.estado().ultimoEnvio, '2026-12-08');
    m.opc.canalStatus = 200; await tiques(m, '2026-12-10', '08:00', '20:30');
    assert.equal(m.canal.length, 4); assert.equal(m.estado().ultimoEnvio, '2026-12-10'); assert.deepEqual(m.estado().cartoes, {});
  }));
}
test('ranking: recusado uma vez e aceito na segunda → um cartão entregue e nada mais', () => noMundo(RANK({ canalStatus: primeira(1, 503) }), async (m) => {
  await tiques(m, DIA, '08:00', '12:00'); assert.equal(m.canal.length, 2); assert.equal(m.estado().ultimoEnvio, DIA);
}));
for (const st of ['sem-resposta', 504]) {
  test(`ranking: sem confirmação (${st}) → pode ter saído: carimba, diz na resposta e no log e não repete`, () => noMundo(RANK({ canalStatus: st }), async (m) => {
    const rs = await tiques(m, DIA, '08:00', '20:30');
    assert.equal(m.canal.length, 1); assert.equal(rs[0].ranking.enviado, true); assert.equal(rs[0].ranking.semConfirmacao, true); assert.match(rs[0].ranking.motivo, /pode ter saído/);
    assert.ok(m.logs.some((l) => /\[cron\] ranking: sem resposta do Teams/.test(l))); assert.equal(m.estado().ultimoEnvio, DIA);
  }));
}
test('enviaCartao tem prazo: um Teams que nunca responde não segura o tique', async () => {
  const { CARTAO_DEPS } = await import('../api/teams.js'); assert.equal((CARTAO_DEPS || {}).prazoMs, 20000);
  CARTAO_DEPS.prazoMs = 30;
  const vivo = setInterval(() => {}, 50);   // o temporizador do prazo não segura o processo sozinho
  try { await noMundo(RANK({ canalStatus: 'pendura' }), async (m) => { const rs = await tiques(m, DIA, '08:00', '09:00'); assert.equal(m.canal.length, 1); assert.equal(rs[0].ranking.semConfirmacao, true); }); }
  finally { CARTAO_DEPS.prazoMs = 20000; clearInterval(vivo); }
});
test('prioridades: recusadas 3 vezes param; a falha não impede as fases seguintes', () => noMundo(RANK({ canalStatus: 500, estado: estadoEmDia({ ultimaEscalaBloq: '2026-12-08' }),
  cfg: CFG({ reuniao: { envioTeams: { ativo: true, dias: [3], hora: '08:00' } } }) }), async (m) => {
  const rs = await tiques(m, DIA, '08:00', '12:00'); assert.equal(m.canal.length, 3); assert.match(rs.at(-1).prioridades.motivo, /3 vezes hoje/); assert.equal(m.estado().ultimaEscalaBloq, DIA);
}));
test('carimbo: recusado uma vez pelo banco → um cartão só; recusado sempre → nada é enviado; no tique seguinte sai uma vez', () => noMundo(RANK(), async (m) => {
  let n = 0; const recusa = (ate) => { n = 0; m.sb.falhar = (met, c) => met === 'POST' && c === 'jirainsight_config' && (n += 1) <= ate; };
  recusa(99); const [r] = await tiques(m, DIA, '08:00', '08:00'); assert.equal(m.canal.length, 0); assert.match(r.ranking.motivo, /não consegui marcar o envio/);
  recusa(1); await tiques(m, DIA, '08:30', '12:00'); assert.equal(m.canal.length, 1); assert.equal(m.estado().ultimoEnvio, DIA);
}));
test('carimbo que o banco recusou no fim do tique é regravado antes de soltar a trava', () => noMundo(BLOQ(), async (m) => {
  let n = 0; m.sb.falhar = (met, c) => met === 'POST' && c === 'jirainsight_config' && !!m.linha('bloq_estado') && (n += 1) === 1;
  await tiques(m, DIA, '09:00', '09:00');
  assert.equal(m.estado().ultimaEscalaBloq, DIA); assert.ok(n >= 2);
}));

// ------------------------------------------------------------------------------------------------ 📊 relatório de sexta
const SEXTA = '2026-12-11'; const SEG = '2026-12-07';
const FOTO = { v: 1, semana: SEG, ate: SEXTA, fotoEm: `${SEXTA}T19:00:00.000Z`, parado: 5, truncado: {}, ia: 'Semana estável.', time: { plan: 0, orc: 0, real: 0, pessoas: 2, reunioes: {}, qualidade: {} },
  pessoas: { A1: { nome: 'Ana Souza', email: 'ana@exemplo.invalid' }, A2: { nome: 'Bia Lima', email: 'bia@exemplo.invalid' } },
  projetos: { COPEL: { nome: 'Copel', gerentes: ['A1', 'A2'], vencidos: 2, porPessoa: {} } } };
const SEMANAL = (extra) => ({ agora: sp(SEXTA, '16:30'), segredo: SEGREDO, dm: true, gestores: true, cfg: CFG({ relSemanal: { ativo: true, dia: 5, hora: '16:00', parado: 5 } }),
  estado: estadoEmDia({ ultimoEnvio: SEXTA, ultimaFotoDisc: '2026-12-10', discRetro: SEXTA, ultimaSincAjuda: SEXTA, ultimaFotoRentab: '2026-12-10', ultimaSincCustos: SEXTA, ultimaEscalaBloq: SEXTA, ultimoAlertaAgenda: SEXTA,
    ultimaFotoSemanal: SEG, ultimoEnvioSemanal: '2026-11-30', ultimaFotoKpi: SEXTA }), ...(extra || {}) });
const sexta = (extra, fn) => noMundo(SEMANAL(extra), async (m) => { m.sb.poe(`semanal_${SEG}`, FOTO); await fn(m, await tiques(m, SEXTA, '16:30', '20:30')); });
test('sexta: a mensagem de um gerente falha sempre → ele é tentado 1 + 2 vezes; o outro e o canal, uma', () => sexta({ dmStatus: bia(500) }, async (m, rs) => {
  assert.equal(dmsDe(m, 'ana'), 1); assert.equal(dmsDe(m, 'bia'), 3); assert.equal(m.gestores.length, 1); assert.match(rs.at(-1).semanal.motivo, /já enviado nesta semana/);
}));
test('sexta: a mensagem de um gerente fica sem resposta → não se repete', () => sexta({ dmStatus: bia('sem-resposta') }, async (m) => {
  assert.equal(dmsDe(m, 'ana'), 1); assert.equal(dmsDe(m, 'bia'), 1); assert.equal(m.gestores.length, 1);
}));
test('sexta: o canal dos gestores recusa → 3 tentativas do cartão, sem repetir as mensagens diretas', () => sexta({ gestoresStatus: 500 }, async (m, rs) => {
  assert.equal(m.gestores.length, 3); assert.equal(dmsDe(m, 'ana'), 1); assert.equal(dmsDe(m, 'bia'), 1); assert.match(rs.at(-1).semanal.motivo, /recusou o cartão 3 vezes hoje/);
}));
test('sexta: canal e mensagens recusados → tudo tem teto; quando o Teams volta, cada um recebe uma vez', async () => {
  await sexta({ gestoresStatus: 500, dmStatus: 500 }, async (m) => { assert.equal(m.gestores.length, 3); assert.equal(dmsDe(m, 'ana'), 3); assert.equal(dmsDe(m, 'bia'), 3); });
  await sexta({ gestoresStatus: primeira(1, 500), dmStatus: primeira(2, 500) }, async (m) => { assert.equal(m.gestores.length, 2); assert.equal(dmsDe(m, 'ana'), 2); assert.equal(dmsDe(m, 'bia'), 2); });
});
test('sexta: canal sem resposta → carimba e não repete; a resposta do cron não traz nome, e-mail nem accountId', async () => {
  await sexta({ gestoresStatus: 'sem-resposta', dmStatus: bia(500) }, async (m, rs) => {
    assert.equal(m.gestores.length, 1); assert.equal(rs[0].semanal.canal.semConfirmacao, true); assert.equal(rs[0].semanal.dmFalhas, 1);
    assert.ok(!/A1|A2|Bia|Ana|@/.test(JSON.stringify(rs.map((r) => r.semanal))), JSON.stringify(rs[0].semanal));
  });
});
test('sexta: banco que recusa o carimbo = nada é enviado; no tique seguinte sai uma vez', () => noMundo(SEMANAL(), async (m) => {
  m.sb.poe(`semanal_${SEG}`, FOTO); m.sb.falhar = (met, c) => met === 'POST' && c === 'jirainsight_config';
  await tiques(m, SEXTA, '16:30', '16:30'); assert.equal(m.gestores.length + m.dms.length, 0);
  m.sb.falhar = null; await tiques(m, SEXTA, '17:00', '20:30'); assert.equal(m.gestores.length, 1); assert.equal(m.dms.length, 2);
}));

// ------------------------------------------------------------------------------------------------ ⏰ lembretes no tique
test('a espera do lembrete das horas não conta no orçamento das outras fases: o relatório de sexta sai no mesmo tique', () => noMundo(SEMANAL({ agora: sp(SEXTA, '17:30'), worklogs: [wl('A1', `${SEXTA}T09:00:00-03:00`, 3600)],
  cfg: CFG({ relSemanal: { ativo: true, dia: 5, hora: '16:00', parado: 5 }, lembretes: { fim: { ativo: true, hora: '17:30', limiarH: 6 } } }) }), async (m) => {
  const { LEMB_DEPS } = await import('../api/_lib/lembretes.js'); const antes = LEMB_DEPS.espera; const esperas = [];
  LEMB_DEPS.espera = async (ms) => { esperas.push(ms); m.relogio(new Date(Date.now() + ms).toISOString()); };
  try {
    m.sb.poe(`semanal_${SEG}`, FOTO); m.sb.poe('marcas_horas', { em: Date.parse(sp(SEXTA, '17:30')) - 20_000 });
    const [r] = await tiques(m, SEXTA, '17:30', '17:30');
    assert.deepEqual(esperas, [70_000]); assert.equal(r.lembretes.fim.enviados, 3); assert.equal(r.semanal.enviado, true, r.semanal.motivo);
  } finally { LEMB_DEPS.espera = antes; }
}));
test('lembrete de planejar: Teams sem resposta não se repete no tique seguinte', () => noMundo({ agora: sp(DIA, '09:30'), dm: true, dmStatus: bia('sem-resposta'), estado: estadoEmDia(), cfg: CFG({ lembretes: { plano: { ativo: true, hora: '09:30' } } }) }, async (m) => {
  const rs = await tiques(m, DIA, '09:30', '12:00');
  assert.equal(dmsDe(m, 'ana'), 1); assert.equal(dmsDe(m, 'bia'), 1); assert.deepEqual(rs[0].lembretes.plano, { feito: true, alvos: 3, enviados: 2, falhas: 0, semResposta: 1 });
}));
