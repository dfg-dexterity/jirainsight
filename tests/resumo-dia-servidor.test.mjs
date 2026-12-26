// 📰 Resumo do dia (R317) — a rota REAL POST /api/config?resumodia=1 com Supabase, Jira e Teams falsos em memória. Relógio fixo, nada de rede.
// A lib entra por import dinâmico: no código de antes dela cada teste falha sozinho.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/config.js';
import { cacheClear } from '../api/_lib/util.js';
import { marcasZeraMemo } from '../api/_lib/marcas.js';
import { criaSbFalso } from './sb-falso.mjs';
import { DIA, AGORA, PESSOAS, WORKLOGS, TICKETS, BLOQUEIOS, PAINEL, TEXTO_TIME, TEXTO_TIME_SEM_NOMES, cfg, issue } from './resumo-dia-falso.mjs';

const rd = await import('../api/_lib/resumoDia.js').catch(() => null);
const SB = 'https://sb.falso'; const JIRA = 'https://jira.falso';
const CANAL = { gestores: 'https://teams.falso/gestores', time: 'https://teams.falso/time', eu: 'https://teams.falso/dm' };
Object.assign(process.env, { SUPABASE_URL: SB, SUPABASE_ANON_KEY: 'k', JIRA_BASE_URL: JIRA, JIRA_EMAIL: 'svc@exemplo.invalid', JIRA_API_TOKEN: 'svc' });

let sb; let jqls; let envios; let teams; let jira; let lidas;
beforeEach(() => {
  Object.assign(process.env, { TEAMS_BOT_SECRET: 'segredo-de-teste', TEAMS_GESTORES_WEBHOOK_URL: CANAL.gestores, TEAMS_WEBHOOK_URL: CANAL.time, TEAMS_DM_WEBHOOK_URL: CANAL.eu });
  delete process.env.HUB_SEGREDO; delete process.env.CRON_SECRET;
  cacheClear('rdg:'); marcasZeraMemo();
  sb = criaSbFalso({ base: SB }); sb.poe('default', cfg(), '2026-12-17T10:00:00.000Z');
  jqls = []; envios = []; lidas = [];
  teams = async () => ({ status: 202, text: async () => '' });
  jira = (jql) => {
    if (jql.startsWith('key in')) return TICKETS.filter((t) => jql.includes(`"${t.k}"`));
    const m = /project in \(([^)]*)\)/.exec(jql); return TICKETS.filter((t) => t.statCat !== 'done' && ((t.venc && t.venc <= DIA) || !t.respId) && (!m || m[1].includes(`"${t.p}"`)));
  };
  const resp = (status, corpo) => ({ ok: status < 300, status, headers: { get: () => null }, json: async () => corpo, text: async () => JSON.stringify(corpo) });
  globalThis.fetch = async (url, o = {}) => {
    const u = String(url);
    if (u.startsWith(SB)) return sb.fetch(url, o);
    if (u.startsWith('https://teams.falso/')) { envios.push({ url: u, corpo: JSON.parse(o.body) }); return teams(u); }
    if (u === `${JIRA}/rest/api/3/myself`) {
      const email = Buffer.from(o.headers.Authorization.slice(6), 'base64').toString().split(':')[0];
      const a = Object.keys(PESSOAS).find((x) => PESSOAS[x].email === email);
      return a ? resp(200, { accountId: a, emailAddress: email, displayName: PESSOAS[a].nome }) : resp(401, {});
    }
    if (u === `${JIRA}/rest/api/3/search/jql`) {
      const { jql } = JSON.parse(o.body); jqls.push(jql);
      const r = await jira(jql); return Array.isArray(r) ? resp(200, { issues: r.map(issue), isLast: true }) : resp(r.status, r.corpo);
    }
    throw new Error(`rede não prevista no teste: ${u}`);
  };
  if (!rd) return;
  rd.rdgPodaReinicia();
  Object.assign(rd.RDG_DEPS, { agora: () => AGORA, usuarios: async () => PESSOAS, bloqueios: async () => ({ itens: BLOQUEIOS, meta: {} }),
    worklogs: async (de, ate) => { lidas.push([de, ate]); return { worklogs: WORKLOGS.filter((w) => w.d.slice(0, 10) >= de), pessoas: PESSOAS, truncado: false }; } });
});

async function pede(corpo, { quem = 'ana', metodo = 'POST' } = {}) {
  const r = { status: 0, corpo: null, cab: {} };
  const res = { headersSent: false, set statusCode(s) { r.status = s; }, setHeader: (k, v) => { r.cab[k] = v; }, end: (t) => { r.corpo = JSON.parse(t); } };
  const p = quem && PESSOAS[`conta-${quem}`];
  await handler({ method: metodo, query: { resumodia: '1' }, body: corpo, headers: { host: PAINEL.slice(8), ...(p ? { 'x-jira-email': p.email, 'x-jira-token': 't' } : {}) } }, res);
  return r;
}
const previa = async (o, opc) => { const r = await pede({ acao: 'previa', ...o }, opc); assert.equal(r.status, 200, JSON.stringify(r.corpo)); return r.corpo; };
const publica = (p, destino, o, opc) => pede({ acao: 'publicar', resumo: p.resumo, sel: p.sel, destino, rid: 'pedido00001', ...o }, opc);
const marca = () => ((sb.rows.get(`rdg_${DIA}`) || {}).data || {}).envios || [];
const textoDe = (e) => e.corpo.attachments[0].content.body.map((b) => b.text).join('\n');

// ---------------------------------------------------------------------------------------------------------------- rota e prévia
test('F1 a prévia responde o resumo e não grava a config do time (sem o ramo, o POST cairia no "salvar config")', async () => {
  const antes = JSON.stringify(sb.rows.get('default'));
  const r = await pede({ acao: 'previa' });
  assert.ok(r.corpo.resumo, JSON.stringify(r.corpo));
  assert.equal(JSON.stringify(sb.rows.get('default')), antes);
  assert.ok(!sb.chamadas.some((c) => c.metodo !== 'GET'));
  assert.equal(r.cab['Cache-Control'], 'no-store');
});
test('S1 identidade, método e pedido inválido', async () => {
  assert.equal((await pede({ acao: 'previa' }, { quem: null })).status, 401);
  assert.equal((await pede({}, { metodo: 'GET' })).status, 405);
  for (const c of [{}, { acao: 'outra' }, { acao: 'previa', dia: '2026-12-15' }, { acao: 'previa', projetos: ['!!'] }]) assert.equal((await pede(c)).status, 400, JSON.stringify(c));
  assert.equal(lidas.length, 0);
});
test('S2 o time inteiro: o texto exato, a assinatura e os destinos', async () => {
  const c = await previa();
  assert.equal(c.texto, TEXTO_TIME); assert.equal(c.textoSemNomes, TEXTO_TIME_SEM_NOMES);
  assert.deepEqual(rd.rdgConfere(c.resumo, c.sel, { painel: PAINEL }), { ok: true });
  assert.deepEqual(c.destinos.map((d) => [d.id, d.pode, d.nomes]), [['eu', true, true], ['gestores', true, true], ['time', true, false]]);
  assert.deepEqual([c.parcial, c.publicados, lidas, c.anterior], [false, [], [[DIA, DIA]], '2026-12-16']);
  assert.equal((await previa({ dia: 'ant' })).resumo.dia, '2026-12-16');
});
test('S3 recorte: o projeto vai na busca, as horas voltam 14 dias e só as chaves do recorte são conferidas', async () => {
  const c = await previa({ projetos: ['BETA', 'ACME'] });
  assert.deepEqual(lidas, [['2026-12-04', DIA]]);
  const abertos = jqls.find((j) => !j.startsWith('key in')); const chaves = jqls.find((j) => j.startsWith('key in'));
  assert.ok(abertos.startsWith('project in ("ACME", "BETA") AND statusCategory != Done'), abertos);
  assert.ok(chaves.includes('"ACME-52"') && !chaves.includes('COP-'), chaves);
  assert.ok(c.texto.includes('👥 Pessoas dos projetos (apontaram neles nos últimos 14 dias): 3 de 4 já apontaram hoje'));
});
test('S4 cada leitura que falha sozinha vira a frase de falha; o resumo parcial não fica no cache', async (t) => {
  t.mock.method(console, 'error', () => {});
  const falha = async () => { throw new Error('fora do ar'); };
  const { worklogs, bloqueios, usuarios } = rd.RDG_DEPS; const buscaOk = jira;
  const casos = [['worklogs', ['horas', 'semgestao']], ['usuarios', ['horas']], ['bloqueios', ['bloqueios']]];
  for (const [dep, falhas] of casos) {
    Object.assign(rd.RDG_DEPS, { worklogs, bloqueios, usuarios, [dep]: falha });
    const c = await previa(); assert.deepEqual([c.resumo.falhas, c.parcial], [falhas, true], dep);
  }
  Object.assign(rd.RDG_DEPS, { worklogs, bloqueios, usuarios: async () => ({}) }); assert.deepEqual((await previa()).resumo.falhas, ['horas'], 'elenco vazio');
  Object.assign(rd.RDG_DEPS, { worklogs, bloqueios, usuarios });
  jira = (j) => (j.startsWith('key in') ? buscaOk(j) : { status: 500, corpo: {} }); assert.deepEqual((await previa()).resumo.falhas, ['tickets']);
  jira = (j) => (j.startsWith('key in') ? { status: 500, corpo: {} } : buscaOk(j)); assert.deepEqual((await previa()).resumo.falhas, ['semgestao']);
  jira = buscaOk; assert.deepEqual((await previa()).resumo.falhas, []);
  const n = lidas.length; await previa(); assert.equal(lidas.length, n);          // completo: do cache
  await previa({ nocache: true }); assert.equal(lidas.length, n + 1);
});
test('S5 nada pôde ser lido = 502; config ilegível = 502', async (t) => {
  t.mock.method(console, 'error', () => {});
  const falha = async () => { throw new Error('fora do ar'); };
  Object.assign(rd.RDG_DEPS, { worklogs: falha, bloqueios: falha }); jira = () => ({ status: 500, corpo: {} });
  const r = await pede({ acao: 'previa' }); assert.deepEqual([r.status, r.corpo.ok], [502, false]);
  sb.falhar = (m, c) => c.includes('id=eq.default');
  assert.equal((await pede({ acao: 'previa' })).status, 502);
});
test('S6 chave que a conta não enxerga: o Jira recusa a busca inteira, e as outras ainda são lidas', async () => {
  const buscaOk = jira; const ruim = (k) => ({ status: 400, corpo: { errorMessages: [k ? `An issue with key '${k}' does not exist for field 'key'.` : 'Pedido inválido.'] } });
  jira = (j) => (j.startsWith('key in') && j.includes('"COP-90"') ? ruim('COP-90') : buscaOk(j));
  let c = await previa(); assert.deepEqual([c.resumo.semGestao.n, c.resumo.semGestao.semLeitura, jqls.filter((j) => j.startsWith('key in')).length], [2, 1, 2]);
  jira = (j) => (j.startsWith('key in') && j.includes('"COP-90"') ? ruim('') : buscaOk(j)); jqls.length = 0;   // o erro não diz qual: parte ao meio
  c = await previa({ nocache: true }); assert.deepEqual([c.resumo.semGestao.n, c.resumo.semGestao.semLeitura], [2, 1]);
  assert.ok(jqls.filter((j) => j.startsWith('key in')).length <= 9);
  // ticket que o Jira já não devolveu nas horas (projeto "—") nem é perguntado
  rd.RDG_DEPS.worklogs = async () => ({ worklogs: [...WORKLOGS, { a: 'conta-ana', p: '—', k: 'ZZZ-1', s: 60, d: DIA }], pessoas: PESSOAS }); jira = buscaOk; jqls.length = 0;
  c = await previa({ nocache: true }); assert.equal(c.resumo.semGestao.semLeitura, 1); assert.ok(!jqls.join().includes('ZZZ-1'));
});
test('S7 quem mexeu num ticket depois da leitura recebe um resumo novo, não o do cache', async () => {
  await previa(); await previa(); assert.equal(lidas.length, 1);
  sb.poe('marcas_listas', { em: Date.now() + 1 }); marcasZeraMemo();
  await previa(); assert.equal(lidas.length, 2);
});

test('S8 mudou a config que a conta usa (ausência, oculto, meta, vigência, feriado): a prévia seguinte já conta com ela', async () => {
  const casos = [{ ausencias: [{ a: 'conta-dav', de: DIA, ate: DIA }] }, { ocultos: [{ a: 'conta-dav' }] }, { metasPessoa: { 'conta-dav': 0 } }, { vigencias: { 'conta-dav': { fim: '2026-12-01' } } }, { feriadosExtra: { [DIA]: 'Feriado local' } }];
  for (const [i, c] of casos.entries()) {
    sb.poe('default', cfg()); assert.ok((await previa()).texto.includes('Davi · Elisa')); const n = lidas.length;
    await previa(); assert.equal(lidas.length, n, 'config igual: do cache');
    sb.poe('default', cfg(c)); const t = (await previa()).texto; assert.ok(!t.includes('Davi · Elisa'), `${i}: ${t.split('\n')[5]}`);
  }
  const n = lidas.length; sb.poe('default', cfg({ ...casos.at(-1), outraCoisa: 1 })); await previa(); assert.equal(lidas.length, n, 'campo que a conta não usa não derruba o cache');
});
test('S9 concluído: vale a data de resolução, depois a da mudança para concluído; sem nenhuma, conta como sem gestão', async () => {
  const base = jira; const com = async (o) => { jira = (j) => base(j).map((t) => (t.k === 'BETA-19' ? { ...t, ...o } : t)); return (await previa({ nocache: true })).texto.split('\n').find((l) => l.startsWith('• BETA-19')) || ''; };
  assert.ok((await com({ resolvido: '2026-12-10', mudou: DIA })).endsWith('concluído em 10/12'));
  assert.ok((await com({ resolvido: '', mudou: '2026-12-11' })).endsWith('concluído em 11/12'));
  assert.equal(await com({ resolvido: '', mudou: DIA }), '');   // concluído hoje: em ordem
  assert.ok((await com({ resolvido: '', mudou: '' })).endsWith('concluído, sem data'));
});

// ---------------------------------------------------------------------------------------------------------------- publicar
test('P1 "só para mim": uma mensagem direta, para o e-mail de quem pediu, com os nomes', async () => {
  const p = await previa(); const r = await publica(p, 'eu', {}, { quem: 'ana' });
  assert.equal(r.corpo.publicado, true);
  assert.deepEqual(envios.map((e) => [e.url, e.corpo.email]), [[CANAL.eu, 'ana@exemplo.invalid']]);
  assert.deepEqual(envios[0].corpo.texto.split('\n\n'), TEXTO_TIME.split('\n').filter(Boolean));
  assert.deepEqual(marca().map((x) => [x.rid, x.destino, x.rk, x.ref, x.ok, x.por]), [['pedido00001', 'eu', '*', DIA, true, 'Ana Souza']]);
});
test('P2 canal dos gestores com nomes; canal do time sem nome nenhum — e sai exatamente o que a tela mostrou', async () => {
  const p = await previa(); const linhas = (t) => t.split('\n').filter(Boolean);
  await publica(p, 'gestores', { rid: 'pedidogest1' }); await publica(p, 'time', { rid: 'pedidotime1' });
  assert.deepEqual(envios.map((e) => e.url), [CANAL.gestores, CANAL.time]);
  assert.deepEqual(linhas(textoDe(envios[0])), linhas(p.texto).slice(0, -1));
  assert.deepEqual(linhas(textoDe(envios[1])), linhas(p.textoSemNomes).slice(0, -1));
  Object.values(PESSOAS).forEach((x) => assert.ok(!JSON.stringify(envios[1].corpo).includes(x.nome.split(' ')[0]), x.nome));
});
test('P3 quem pode: consultor não publica em canal; gerente só com o recorte inteiro dele', async () => {
  const time = await previa(); const dele = await previa({ projetos: ['ACME', 'BETA'] }); const misto = await previa({ projetos: ['ACME', 'COP'] });
  for (const [p, quem] of [[time, 'cai'], [dele, 'cai'], [time, 'bru'], [misto, 'bru']]) {
    const r = await publica(p, 'time', {}, { quem }); assert.deepEqual([r.status, r.corpo.codigo], [403, 'sem-papel']);
  }
  assert.deepEqual([envios.length, marca().length], [0, 0]);
  assert.equal((await publica(dele, 'time', {}, { quem: 'bru' })).corpo.publicado, true);
  assert.equal((await publica(time, 'eu', { rid: 'pedidocaio1' }, { quem: 'cai' })).corpo.publicado, true);
});
test('P4 resumo adulterado, selo de outro resumo, prévia vencida ou sem segredo: nada sai', async () => {
  const p = await previa(); const outro = await previa({ projetos: ['ACME'] });
  const mexido = structuredClone(p); mexido.resumo.recorte = { tipo: 'proj', projetos: ['ACME'], rot: 'ACME' };
  for (const x of [mexido, { ...p, sel: outro.sel }, { ...p, sel: '' }]) assert.deepEqual([(await publica(x, 'time')).status, (await publica(x, 'time')).corpo.codigo], [400, 'assinatura']);
  rd.RDG_DEPS.agora = () => AGORA + rd.RDG_SEL_TTL_MS;
  const v = await publica(p, 'time'); assert.deepEqual([v.status, v.corpo.codigo], [409, 'vencido']);
  rd.RDG_DEPS.agora = () => AGORA; delete process.env.TEAMS_BOT_SECRET;
  assert.equal((await publica(p, 'time')).corpo.codigo, 'sem-segredo');
  assert.deepEqual([envios.length, marca().length], [0, 0]);
});
test('P5 pedido malformado = 400, nada gravado', async () => {
  const p = await previa();
  for (const o of [{ rid: 'x' }, { rid: undefined }, { destino: 'avisos' }, { destino: 'toString' }, { resumo: 'texto' }, { resumo: { ...p.resumo, lixo: 'x'.repeat(30000) } }]) {
    assert.deepEqual([(await publica(p, 'time', o)).status, envios.length, marca().length], [400, 0, 0], JSON.stringify(o).slice(0, 60));
  }
});
test('P6 o mesmo pedido repetido não publica de novo — nem em sequência, nem ao mesmo tempo', async () => {
  const p = await previa(); await publica(p, 'time');
  const r = await publica(p, 'time'); assert.deepEqual([r.corpo.ok, r.corpo.ja, r.corpo.por, envios.length], [true, true, 'Ana Souza', 1]);
  const juntos = await Promise.all([1, 2, 3].map(() => publica(p, 'gestores', { rid: 'juntos00001' })));
  assert.equal(envios.length, 2); assert.equal(juntos.filter((x) => x.corpo.publicado).length, 1);
  assert.ok(juntos.every((x) => x.corpo.publicado || x.corpo.ja || x.corpo.incerto));
});
test('P7 outro pedido para o mesmo canal, recorte e dia pergunta antes; duas pessoas ao mesmo tempo = uma publicação', async () => {
  sb.rows.get('default').data.gestores.push('conta-bru');
  const p = await previa();
  const dois = await Promise.all([publica(p, 'time', { rid: 'daanapedido' }), publica(p, 'time', { rid: 'dobrunopedido' }, { quem: 'bru' })]);
  assert.equal(envios.length, 1);
  const rep = dois.find((x) => x.status === 409); assert.equal(rep.corpo.codigo, 'repetido'); assert.match(rep.corpo.repetido.por, /Ana Souza|Bruno Lima/);
  assert.equal(marca().length, 1);
  assert.equal((await publica(p, 'time', { rid: 'denovo00001', denovo: true })).corpo.publicado, true);
  assert.equal((await publica(await previa({ projetos: ['ACME'] }), 'time', { rid: 'outrorecorte' })).corpo.publicado, true);
  for (const rid of ['paramim0001', 'paramim0002']) assert.equal((await publica(p, 'eu', { rid })).corpo.publicado, true);
  assert.equal(envios.length, 5);
  assert.deepEqual((await previa()).publicados.map((x) => [x.destino, x.rk, x.certo]), [['time', '*', true], ['time', '*', true], ['time', 'ACME', true]]);
});
test('P8 o Teams recusou (4xx): falha certa, o mesmo pedido pode tentar de novo e sai uma vez', async () => {
  const p = await previa(); teams = async () => ({ status: 400, text: async () => 'ruim' });
  const r = await publica(p, 'time'); assert.deepEqual([r.corpo.ok, r.corpo.codigo, marca()[0].ok], [false, 'teams', false]);
  assert.deepEqual((await previa()).publicados, []);
  teams = async () => ({ status: 202, text: async () => '' });
  assert.equal((await publica(p, 'time')).corpo.publicado, true);
  assert.deepEqual([envios.length, marca().length, marca()[0].ok], [2, 1, true]);
});
test('P9 sem resposta do Teams (tempo, rede ou 5xx): incerto — o mesmo pedido nunca reenvia e o próximo pergunta', async () => {
  const p = await previa(); let i = 0;
  for (const como of [async () => { throw new DOMException('tempo', 'TimeoutError'); }, async () => ({ status: 504, text: async () => '' })]) {
    for (const destino of ['time', 'eu']) {
      teams = como; envios.length = 0; i += 1; const rid = `incerto0000${i}`;
      const r = await publica(p, destino, { rid, denovo: true }); assert.deepEqual([r.status, r.corpo.ok, r.corpo.incerto], [200, false, true], destino);
      const de = await publica(p, destino, { rid }); assert.deepEqual([de.corpo.incerto, envios.length], [true, 1]);
      assert.equal(marca().find((x) => x.rid === rid).ok, null);
    }
  }
  const r = await publica(p, 'time', { rid: 'outropedido' }); assert.deepEqual([r.corpo.codigo, r.corpo.repetido.certo], ['repetido', false]);
});
test('P10 banco fora na hora de marcar: 502 e nada sai; falha só ao gravar o resultado não muda a resposta', async (t) => {
  t.mock.method(console, 'error', () => {});
  const p = await previa();
  sb.falhar = (m) => m !== 'GET';
  const r = await publica(p, 'time'); assert.deepEqual([r.status, r.corpo.codigo, envios.length], [502, 'banco', 0]);
  sb.falhar = (m) => m === 'PATCH';
  assert.equal((await publica(p, 'time')).corpo.publicado, true);
  sb.falhar = null; assert.equal((await publica(p, 'time')).corpo.incerto, true); assert.equal(envios.length, 1);
  sb.falhar = (m, c) => c.includes('rdg_'); assert.equal((await previa()).publicados, null);
});
test('P11 sem o canal dos gestores: o destino nasce desligado com o motivo, e o resto funciona', async () => {
  delete process.env.TEAMS_GESTORES_WEBHOOK_URL;
  const p = await previa(); assert.deepEqual(p.destinos.find((d) => d.id === 'gestores'), { id: 'gestores', rot: 'Canal dos gestores', nomes: true, pode: false, motivo: 'sem-webhook' });
  const r = await publica(p, 'gestores'); assert.deepEqual([r.status, r.corpo.codigo, envios.length, marca().length], [200, 'sem-webhook', 0, 0]);
  assert.equal((await publica(p, 'time')).corpo.publicado, true);
});
test('P12 repetir depois da meia-noite cai na mesma marca; guarda 30 dias', async () => {
  const p = await previa(); for (let d = 1; d <= 35; d += 1) sb.poe(`rdg_2026-${d > 30 ? '11' : '10'}-${String(((d - 1) % 30) + 1).padStart(2, '0')}`, { v: 1, envios: [] });
  await publica(p, 'time');
  assert.equal([...sb.rows.keys()].filter((k) => k.startsWith('rdg_')).length, 30); assert.ok(sb.rows.has(`rdg_${DIA}`));
  rd.RDG_DEPS.agora = () => Date.parse('2026-12-18T00:01:00-03:00'); const { sel } = rd.rdgAssina(p.resumo, { painel: PAINEL });
  assert.equal((await publica({ ...p, sel }, 'time')).corpo.ja, true); assert.equal(envios.length, 1);
});
test('P14 teto do dia: 40 "só para mim" por pessoa e 40 do time nos canais, cada um na sua conta', async () => {
  const p = await previa(); const varios = async (n, destino, ini, quem) => { let s = 0; for (let i = 0; i < n; i += 1) s = (await publica(p, destino, { rid: `${ini}${String(i).padStart(6, '0')}`, denovo: true }, { quem })).status; return s; };
  assert.equal(await varios(40, 'eu', 'caio', 'cai'), 200); assert.equal(await varios(1, 'eu', 'caiomais', 'cai'), 429);
  assert.equal(await varios(1, 'eu', 'ana', 'ana'), 200);
  assert.equal(await varios(20, 'time', 'time', 'ana') + await varios(20, 'gestores', 'gest', 'ana'), 400); assert.equal(await varios(1, 'time', 'timemais', 'ana'), 429);
  assert.equal(await varios(1, 'eu', 'anamais', 'ana'), 200); assert.equal(envios.length, 82);
  assert.ok(!/conta-|@/.test(JSON.stringify(marca())), 'a marca não guarda accountId nem e-mail');
});
test('P15 repetição sem confirmação: diz que PODE ter saído (a marca existe, a certeza não)', async () => {
  const p = await previa(); teams = async () => { throw new TypeError('rede'); }; await publica(p, 'time');
  assert.match((await publica(p, 'time')).corpo.erro, /^Este pedido pode ter saído/);
});
test('P13 nenhuma resposta traz e-mail, accountId ou o endereço de um canal', async () => {
  const p = await previa(); const tudo = [p, await previa({ projetos: ['ACME'] })];
  for (const d of ['eu', 'gestores', 'time']) tudo.push((await publica(p, d, { rid: `privado${d}` })).corpo, (await publica(p, d, { rid: `privado${d}` })).corpo, (await publica(p, d, { rid: `privadob${d}` })).corpo);
  tudo.push((await publica(p, 'time', {}, { quem: 'cai' })).corpo, (await previa()));
  const t = JSON.stringify(tudo); assert.ok(!/conta-|@|teams\.falso|R\$/.test(t), (t.match(/.{0,40}(conta-|@|teams\.falso|R\$).{0,40}/) || [])[0]);
});
