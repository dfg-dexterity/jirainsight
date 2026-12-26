// ⏲ Agendador (R004): o cron da Vercel reconhecido pelo cabeçalho, a trava do tique e o teams_estado gravado sobre a leitura fresca. Handler REAL de api/teams.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { noMundo, estadoEmDia, SEGREDO, wl } from './r004-falso.mjs';

const lib = () => import('../api/_lib/tique.js');   // preguiçoso: sem o arquivo, cada teste falha sozinho
const raiz = (f) => new URL(`../${f}`, import.meta.url);
const DIURNO = '0,30 9-23 * * 1-5';
const NOTURNO = '5,35 3-8 * * 2-6';
const T0610 = '2026-12-09T09:10:00.000Z';   // quarta, 06:10 em São Paulo
const T0945 = '2026-12-09T12:45:00.000Z';   // 09:45
const T0810 = '2026-12-09T11:10:00.000Z';   // 08:10
const vercel = (agenda = DIURNO) => ({ 'x-vercel-cron-schedule': agenda, 'user-agent': 'vercel-cron/1.0' });
const CFG = (extra) => ({ metaGlobalH: 8, teamsHora: '08:00', ...(extra || {}) });
// Ranking vencido às 06:10: hora do envio 06:00 e nenhum envio hoje.
const RANKING_VENCIDO = { agora: T0610, segredo: SEGREDO, cfg: CFG({ teamsHora: '06:00' }), estado: estadoEmDia({ ultimoEnvio: '2026-12-08' }), worklogs: [wl('A1', '2026-12-08T09:00:00-03:00', 7200)] };
const trava = (extra) => ({ v: 1, dono: 'outro', origem: 'github', noturno: false, em: '2026-12-09T09:08:00.000Z', ate: '2026-12-09T09:13:30.000Z', hist: [], ...(extra || {}) });

// ------------------------------------------------------------------------------------------------ configuração
test('vercel.json: os dois crons, 300 s para api/teams.js (antes do curinga) e o horário noturno igual ao do código', async () => {
  const v = JSON.parse(fs.readFileSync(raiz('vercel.json'), 'utf8'));
  assert.deepEqual(v.crons, [{ path: '/api/teams?cron=1', schedule: DIURNO }, { path: '/api/teams?cron=1&so=disciplina', schedule: NOTURNO }]);
  assert.equal(v.functions['api/teams.js'].maxDuration, 300);
  const chaves = Object.keys(v.functions);
  assert.ok(chaves.indexOf('api/teams.js') < chaves.indexOf('api/*.js') && chaves.indexOf('api/tempo.js') < chaves.indexOf('api/*.js'), 'o arquivo específico vem antes do curinga');
  assert.equal((await import('../api/teams.js')).CRON_NOTURNO, NOTURNO);
});
test('workflow de reserva: os mesmos horários da Vercel e a origem github nas duas chamadas agendadas', () => {
  const y = fs.readFileSync(raiz('.github/workflows/apontamento-teams.yml'), 'utf8');
  assert.deepEqual([...y.matchAll(/- cron: '([^']+)'/g)].map((x) => x[1]), [DIURNO, NOTURNO]);
  assert.ok(y.includes('?cron=1&so=disciplina&de=github"') && y.includes('?cron=1&de=github"'));
});

// ------------------------------------------------------------------------------------------------ o pedido do cron nunca vira envio manual
test('GET da Vercel SEM a query, fora da hora do ranking: responde como agendador e nada vai ao canal', () => noMundo({ agora: T0610, segredo: SEGREDO, cfg: CFG(), estado: estadoEmDia({ ultimoEnvio: '2026-12-08' }) }, async (m) => {
  const r = await m.chama({ headers: vercel() });
  assert.equal(r.status, 200); assert.equal(m.canal.length, 0);
  assert.match(r.corpo.ranking.motivo, /aguardando 08:00/); assert.equal(r.corpo.origem, 'vercel');
}));
test('o mesmo só com o user-agent do cron da Vercel (sem o cabeçalho do horário)', () => noMundo({ agora: T0610, segredo: SEGREDO, cfg: CFG(), estado: estadoEmDia({ ultimoEnvio: '2026-12-08' }) }, async (m) => {
  const r = await m.chama({ headers: { 'user-agent': 'vercel-cron/1.0' } });
  assert.equal(m.canal.length, 0); assert.ok(r.corpo.ranking); assert.equal(r.corpo.origem, 'vercel');
}));
test('query estranha do cron (cron repetido, valor vazio) também não vira envio manual', () => noMundo({ agora: T0610, segredo: SEGREDO, cfg: CFG(), estado: estadoEmDia({ ultimoEnvio: '2026-12-08' }) }, async (m) => {
  for (const query of [{ cron: ['1', '1'] }, { cron: '' }, { cron: 'true' }, { tipo: '' }]) {
    const r = await m.chama({ headers: vercel(), query });
    assert.ok(r.corpo.ranking && r.corpo.ranking.motivo, JSON.stringify(query));
  }
  assert.equal(m.canal.length, 0);
}));
test('horário noturno no cabeçalho, sem query: só a foto da disciplina e a ajuda', () => noMundo({ agora: '2026-12-09T03:05:00.000Z', segredo: SEGREDO, cfg: CFG({ teamsHora: '00:00' }), estado: estadoEmDia({ ultimoEnvio: '2026-12-08' }) }, async (m) => {
  const r = await m.chama({ headers: vercel(NOTURNO) });
  assert.deepEqual(Object.keys(r.corpo), ['disciplina', 'ajuda', 'ms', 'origem']); assert.equal(m.canal.length, 0);
}));
test('com a query inteira (o caso normal) o cabeçalho não muda nada', () => noMundo(RANKING_VENCIDO, async (m) => {
  const r = await m.chama({ query: { cron: '1' }, headers: vercel() });
  assert.equal(m.canal.length, 1); assert.equal(r.corpo.ranking.enviado, true); assert.equal(m.estado().ultimoEnvio, '2026-12-09');
}));
test('guarda: rota manual com o cabeçalho do cron continua manual', () => noMundo({ agora: T0945, segredo: SEGREDO, cfg: CFG({ lembretes: { plano: { ativo: true, hora: '09:30' } } }), estado: estadoEmDia() }, async (m) => {
  const r = await m.chama({ query: { tipo: 'lembretes', dry: '1' }, headers: vercel() });
  assert.equal(r.status, 200); assert.equal(r.corpo.qual, 'plano'); assert.equal(r.corpo.dry, true); assert.equal(m.dms.length, 0);
}));
test('guarda: cabeçalho do cron sem o segredo = 401 e nada é lido nem gravado', () => noMundo({ agora: T0610, segredo: SEGREDO, cfg: CFG(), estado: estadoEmDia() }, async (m) => {
  const r = await m.chama({ headers: vercel(), semSegredo: true });
  assert.equal(r.status, 401); assert.equal(m.sb.chamadas.length, 0); assert.equal(m.canal.length, 0);
}));
test('guarda: o disparo manual (GET sem cabeçalho de cron) segue enviando o ranking na hora', () => noMundo({ agora: T0610, segredo: SEGREDO, cfg: CFG(), estado: estadoEmDia() }, async (m) => {
  const r = await m.chama({ headers: { 'user-agent': 'curl/8' } });
  assert.equal(r.corpo.enviado, true); assert.equal(m.canal.length, 1);
}));

// ------------------------------------------------------------------------------------------------ a trava
test('dois tiques ao mesmo tempo com o ranking vencido: UM cartão; o outro responde pulado', () => noMundo({ ...RANKING_VENCIDO, cwMs: 200 }, async (m) => {
  const rs = await Promise.all([m.chama({ query: { cron: '1' }, headers: vercel() }), m.chama({ query: { cron: '1', de: 'github' } })]);
  assert.equal(m.canal.length, 1);
  assert.equal(rs.filter((r) => r.corpo.pulado === true).length, 1); assert.equal(rs.filter((r) => r.corpo.ranking && r.corpo.ranking.enviado).length, 1);
  assert.ok(rs.every((r) => r.status === 200));
}));
test('o segundo chega no meio do primeiro: pulado, dizendo desde quando e de quem é o tique', () => noMundo({ ...RANKING_VENCIDO, cwMs: 200 }, async (m) => {
  const a = m.chama({ query: { cron: '1' }, headers: vercel() });
  while (!m.cw.length) await new Promise((r) => { setTimeout(r, 5); });
  const b = await m.chama({ query: { cron: '1', de: 'github' } });
  assert.match(b.corpo.motivo, /desde 06:10 \(origem vercel\)/); assert.equal(b.corpo.origem, 'github');
  await a; assert.equal(m.canal.length, 1);
}));
test('trava viva de outro tique: nada roda e o teams_estado não é tocado; vencida: o tique roda', () => noMundo(RANKING_VENCIDO, async (m) => {
  m.sb.poe('cron_tique', trava());
  const r = await m.chama({ query: { cron: '1' } });
  assert.equal(r.corpo.pulado, true); assert.equal(m.canal.length, 0); assert.equal(m.gravacoes('teams_estado').length, 0); assert.equal(m.linha('cron_tique').dono, 'outro');
  m.sb.poe('cron_tique', trava({ ate: '2026-12-09T09:09:59.000Z' }));
  const s = await m.chama({ query: { cron: '1' } });
  assert.equal(s.corpo.ranking.enviado, true); assert.equal(m.canal.length, 1);
}));
const solta = (m) => { const t = m.linha('cron_tique'); assert.ok(t && Date.parse(t.ate) <= Date.now(), 'a trava ficou presa'); return t.hist[0]; };
test('a trava é solta no fim do tique, com o tempo de cada fase no histórico', () => noMundo(RANKING_VENCIDO, async (m) => {
  await m.chama({ query: { cron: '1' }, headers: vercel() });
  const h = solta(m);
  assert.equal(h.ok, true); assert.equal(h.origem, 'vercel'); assert.equal(typeof h.ms, 'number');
  assert.deepEqual(Object.keys(h.fases), ['disciplina', 'ajuda', 'lembretes', 'ranking', 'resumoPessoal']);
}));
test('a trava é solta quando uma fase LANÇA (Clockwork fora no ranking): 500 como sempre e o tique seguinte roda', () => noMundo({ ...RANKING_VENCIDO, cwStatus: 500 }, async (m) => {
  const r = await m.chama({ query: { cron: '1' } });
  assert.equal(r.status, 500);
  assert.equal(solta(m).ok, false);
  m.opc.cwStatus = 0;
  assert.equal((await m.chama({ query: { cron: '1' } })).corpo.ranking.enviado, true);
}));
test('a trava é solta no tique noturno, em dia não útil e com o teams_estado ilegível', async () => {
  await noMundo({ agora: '2026-12-09T03:05:00.000Z', segredo: SEGREDO, cfg: CFG(), estado: estadoEmDia() }, async (m) => {
    await m.chama({ query: { cron: '1', so: 'disciplina' } }); assert.equal(solta(m).noturno, true);
  });
  await noMundo({ agora: '2026-12-25T14:00:00.000Z', segredo: SEGREDO, cfg: CFG(), estado: estadoEmDia({ ultimaFotoDisc: '2026-12-24', discRetro: '2026-12-25' }) }, async (m) => {
    const r = await m.chama({ query: { cron: '1' } }); assert.match(r.corpo.motivo, /não é dia útil/); solta(m);
  });
  await noMundo(RANKING_VENCIDO, async (m) => {
    m.sb.falhar = (met, c) => c.includes('teams_estado');
    const r = await m.chama({ query: { cron: '1' } }); assert.match(r.corpo.motivo, /teams_estado ilegível/); assert.equal(m.canal.length, 0); solta(m);
  });
});
test('banco fora ao pegar a trava: tique pulado, nada enviado', () => noMundo(RANKING_VENCIDO, async (m) => {
  m.sb.falhar = (met, c) => c.includes('cron_tique');
  const r = await m.chama({ query: { cron: '1' } });
  assert.equal(r.status, 200); assert.equal(r.corpo.pulado, true); assert.match(r.corpo.motivo, /trava do tique/); assert.equal(m.canal.length, 0);
}));
test('guarda: sem Supabase não há trava e o tique roda como antes', () => noMundo({ agora: T0810, supabase: false }, async (m) => {
  const r = await m.chama({ query: { cron: '1' } });
  assert.equal(r.status, 200); assert.equal(r.corpo.ranking.enviado, true); assert.equal(m.canal.length, 1);
}));
test('as rotas manuais não usam a trava', () => noMundo({ ...RANKING_VENCIDO }, async (m) => {
  m.sb.poe('cron_tique', trava());
  const r = await m.chama({ query: { forcar: '1' } });
  assert.equal(r.corpo.enviado, true); assert.equal(m.gravacoes('cron_tique').length, 0);
}));

// ------------------------------------------------------------------------------------------------ a peça sozinha
const comLib = async (agora, fn) => noMundo({}, async (m) => {
  const L = await lib(); const antes = L.TIQUE_DEPS.agora; let t = Date.parse(agora);
  L.TIQUE_DEPS.agora = () => t;
  try { await fn(L, m, { base: 'https://sb.falso', headers: {} }, (ms) => { t += ms; }); } finally { L.TIQUE_DEPS.agora = antes; }
});
test('tiquePega: vale por 330 s e vence sozinha se ninguém soltar', () => comLib(T0610, async (L, m, sb, passa) => {
  const a = await L.tiquePega(sb, { origem: 'vercel' }); assert.equal(a.ok, true);
  passa(329_000); assert.equal((await L.tiquePega(sb, {})).ocupado, true);
  passa(1_000); const b = await L.tiquePega(sb, {}); assert.equal(b.ok, true); assert.notEqual(b.dono, a.dono);
  assert.equal(await L.tiqueSolta(sb, a.dono, { ms: 1, ok: true }), false, 'quem perdeu a trava não solta a do outro');
  assert.equal((await L.tiquePega(sb, {})).ocupado, true);
}));
test('tiquePega: relógio 5 s atrasado em outra instância não rouba a trava; `ate` absurdo ou ilegível não prende para sempre', () => comLib(T0610, async (L, m, sb, passa) => {
  await L.tiquePega(sb, {}); passa(-5_000); assert.equal((await L.tiquePega(sb, {})).ocupado, true);
  for (const ate of ['2099-01-01T00:00:00.000Z', 'lixo', undefined]) { m.sb.poe('cron_tique', trava({ ate })); assert.equal((await L.tiquePega(sb, {})).ok, true, String(ate)); }
}));
test('tique que ninguém soltou aparece no histórico como morto, uma vez só', () => comLib(T0610, async (L, m, sb, passa) => {
  await L.tiquePega(sb, { origem: 'vercel', noturno: true }); passa(1800_000);
  const b = await L.tiquePega(sb, { origem: 'github' }); assert.equal(b.morto, T0610);
  await L.tiqueSolta(sb, b.dono, { ms: 5, ok: true }); passa(1800_000);
  const c = await L.tiquePega(sb, {}); assert.equal(c.morto, undefined);
  const h = m.linha('cron_tique').hist; assert.equal(h.length, 2); assert.equal(h[0].ok, true); assert.deepEqual(h[1], { em: T0610, origem: 'vercel', noturno: true, ok: false, morto: true });
}));
test('dez pedidos juntos: só um pega, com e sem a linha já criada', () => comLib(T0610, async (L, m, sb, passa) => {
  for (let i = 0; i < 2; i += 1) {
    const rs = await Promise.all(Array.from({ length: 10 }, () => L.tiquePega(sb, {})));
    assert.equal(rs.filter((r) => r.ok).length, 1); assert.equal(rs.filter((r) => r.ocupado).length, 9);
    passa(L.TIQUE_TTL_MS);
  }
}));
test('tiqueSolta: guarda os últimos 60 tiques, tenta de novo se o banco falha uma vez e nunca lança', () => comLib(T0610, async (L, m, sb, passa) => {
  for (let i = 0; i < 63; i += 1) { const a = await L.tiquePega(sb, {}); assert.ok(a.ok); assert.equal(await L.tiqueSolta(sb, a.dono, { ms: i, ok: true, fases: { ranking: i } }), true); passa(1000); }
  const h = m.linha('cron_tique').hist; assert.equal(h.length, 60); assert.equal(h[0].ms, 62); assert.deepEqual(h[0].fases, { ranking: 62 });
  const b = await L.tiquePega(sb, {}); let n = 0;
  m.sb.falhar = (met) => met === 'PATCH' && (n += 1) === 1;
  assert.equal(await L.tiqueSolta(sb, b.dono, {}), true);
  const c = await L.tiquePega(sb, {}); m.sb.falhar = () => true;
  assert.equal(await L.tiqueSolta(sb, c.dono, {}), false);
}));

// ------------------------------------------------------------------------------------------------ teams_estado
test('o que outro escritor grava no teams_estado DURANTE o tique continua lá depois do carimbo', () => noMundo(RANKING_VENCIDO, async (m) => {
  const outro = () => { m.sb.poe('teams_estado', { ...m.estado(), roadmapJiraAviso: { pend: { cancelar: ['R001'] } } }); };
  m.opc.rota = (u) => { if (u.includes('clockwork')) outro(); };   // entre a leitura do estado (começo do tique) e o carimbo
  await m.chama({ query: { cron: '1' } });
  assert.equal(m.estado().ultimoEnvio, '2026-12-09');
  assert.deepEqual(m.estado().roadmapJiraAviso, { pend: { cancelar: ['R001'] } });
  assert.equal(m.estado().ultimaFotoRentab, '2026-12-08', 'os outros cursores ficam');
}));
test('guarda: carimbo recusado pelo banco vai junto na gravação seguinte do mesmo tique (o ranking não sai de novo)', () => noMundo({
  ...RANKING_VENCIDO, cfg: CFG({ teamsHora: '06:00', reuniao: { envioTeams: { ativo: true, dias: [3], hora: '06:00' } } }),
}, async (m) => {
  let n = 0;
  m.sb.falhar = (met, c) => met === 'POST' && c === 'jirainsight_config' && (n += 1) === 1;
  await m.chama({ query: { cron: '1' } });
  assert.equal(m.canal.length, 2); assert.equal(m.estado().ultimoEnvioPrioridades, '2026-12-09'); assert.equal(m.estado().ultimoEnvio, '2026-12-09');
}));

// ------------------------------------------------------------------------------------------------ medição e endereço
test('a resposta traz ms.total, ms.fases e a origem; o log tem só nome de fase e milissegundos', () => noMundo(RANKING_VENCIDO, async (m) => {
  const r = await m.chama({ query: { cron: '1', de: 'github' } });
  assert.equal(typeof r.corpo.ms.total, 'number'); assert.equal(typeof r.corpo.ms.fases.ranking, 'number'); assert.equal(r.corpo.origem, 'github');
  const cron = m.logs.filter((l) => l.startsWith('[cron]'));
  assert.ok(cron.includes('[cron] ranking começou aos 0 ms') && cron.includes('[cron] ranking levou 0 ms'));
  assert.ok(cron.every((l) => /^\[cron\] [a-zA-Z]+ (começou aos|levou) \d+ ms$/.test(l)), cron.join('\n'));
  assert.equal((await m.chama({ query: { cron: '1', de: 'x y<script>' } })).corpo.origem, 'externo');
}));
test('as mensagens do cron apontam para o endereço fixo do painel, não para o host do deployment', () => noMundo({
  agora: T0945, dm: true, cfg: CFG({ lembretes: { plano: { ativo: true, hora: '09:30' } } }), estado: estadoEmDia(),
}, async (m) => {
  await m.chama({ query: { cron: '1' }, headers: { host: 'algo-abc.vercel.app' } });
  assert.equal(m.dms.length, 3);
  assert.ok(m.dms.every((d) => d.texto.includes('(https://jirainsight.vercel.app/?v=hoje)') && !JSON.stringify(d).includes('algo-abc')), m.dms[0].texto);
}));
