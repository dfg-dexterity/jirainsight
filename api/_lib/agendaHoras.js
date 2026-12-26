// ⏱ Horas já lançadas numa reunião registrada como não realizada (R363): listar, avisar quem tem horas e guardar a cópia do que foi estornado.
// A marca 🚫 mora na trava da reunião (api/_lib/agenda.js, formato v3). Aqui só se LÊ o Jira; quem apaga (e recria) worklog é o
// api/apontar.js (`estornar`/`relancar`), com o token da própria pessoa — a regra inteira está no cabeçalho do agenda.js.
//
// COMO SE SABE QUE O WORKLOG É DAQUELA REUNIÃO (`aghClassifica`, pura) — só worklog do ticket cujo `started` cai no dia da reunião em São Paulo:
//   certo      o id dele é o `worklog_id` de um convite (confirmado/direto) DESTA reunião: mesma pessoa, comentário `Reunião: <título>`, não
//              pedido ao bot do Teams e sem hora diferente da pedida → nasce marcado
//   provavel   sem convite conhecido, mas o comentário é `Reunião: <título>` → nasce marcado
//   candidato  qualquer outro lançamento da pessoa naquele ticket e dia (inclui o que o convite diz ser de OUTRA reunião ou hora) → desmarcado
//   duvida     igual aos dois primeiros, mas há reuniões iguais em horas (ou dias) diferentes e nada prova que este é o desta → desmarcado
// A hora e o dia da ocorrência ficam no `canc` da trava; pedido sem eles (o 📥 Inbox não tem a Agenda carregada) usa os de lá.
//
// FORMATO v1 da linha `aghr_<accountId>` em `jirainsight_config` (uma por pessoa; só ela lê; nunca na `cfg`):
//   { v:1, itens:[{ uid, k, dia, dias?, hora?, titulo, por:{nome}, em,   // quem registrou o 🚫 e quando o aviso nasceu; dias = onde há horas
//       st:'pend'|'est'|'desfeita',                               // há horas a decidir · estornou · o 🚫 foi desfeito e há estorno a relançar
//       seg, n,                                                   // o que ainda está lançado, pelo que o aviso contou (informação)
//       est:[{ id, k, dia, seg, ini, hora, com, vis?, em, pre?:true, rl?:{em, id?} }] }] }   // cópias do que foi estornado
//   Cada cópia leva o PRÓPRIO ticket e dia: a reunião pode ser religada a outro ticket (ou remarcada) e a hora volta para onde saiu.
//   `vis` = a restrição de quem vê o apontamento (visibility do Jira). Nada, a não ser o prazo, apaga uma cópia ainda não relançada.
//   `pre` = a cópia foi guardada ANTES do DELETE e o resultado dele ainda não foi confirmado (a função caiu no meio, o Jira não respondeu):
//   relançar uma `pre` confere antes se o original continua no Jira. `rl` = relançado (sem `id`: reivindicado, ainda sem resposta).
//   Item sai 30 dias depois do aviso ou do último estorno (o que for mais novo). Toda escrita é condicional ao `updated_at` lido.
import { createHash } from 'node:crypto';
import { jiraBase, jiraAuthHeader, textoComentario } from './util.js';
import { pedeJson, lerEnv, emParalelo } from './rede.js';
import { travaCrua, travaAvisados, travaCompleta, travasLer, uidOk } from './agenda.js';
import { notificaPessoas } from './notifica.js';
import { fmtSeg } from '../apontar.js';

// Trocáveis em teste.
export const AGH_DEPS = {
  fetch: (...a) => fetch(...a),
  agora: () => Date.now(),
  notifica: (...a) => notificaPessoas(...a),
};

const TABELA = 'jirainsight_config';
const DIAS_GUARDA = 30;
const MAX_ITENS = 40;
const PAGINA = 1000; const MAX_PAGINAS = 5;
const COM_MAX = 2000;                  // comentário guardado na cópia (relançar devolve o texto; a formatação do Jira não volta)
const RELANCO_VOO_MS = 60000;          // relançamento reivindicado há menos disto = em andamento noutro pedido
const AVISO_TETO_MS = 15000;           // o Teams lento não segura a leitura além disto
const DESFAZER_TETO_MS = 3500;         // …e o desfazer (a pessoa está olhando o botão), menos ainda
const BOT = 'bot:teams';               // = CONVITE_ORIGEM_BOT do api/apontar.js
const RE_ACC = /^[A-Za-z0-9:_-]{1,80}$/;
const RE_HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const RE_DIA = /^\d{4}-\d{2}-\d{2}$/;
const HORA_PADRAO = '09:00';          // worklog lançado sem hora nasce às 09:00: não diz de que reunião é

const msDe = (iso) => { const t = Date.parse(String(iso || '').replace(/([+-]\d{2})(\d{2})$/, '$1:$2')); return Number.isFinite(t) ? t : NaN; };
const iso = (ms) => new Date(ms).toISOString();
const msgDe = (e) => String((e && e.message) || e).slice(0, 200);

// ---------------------------------------------------------------------------------------------- worklog do Jira
// Dia e hora em São Paulo (UTC−3 fixo) de um instante do Jira ('2026-12-12T23:30:00.000-0300'). Ilegível = dia vazio (não casa com nada).
export function aghDiaHora(quando) {
  const t = msDe(quando);
  if (Number.isNaN(t)) return { dia: '', hora: '' };
  const s = iso(t - 3 * 3600000);
  return { dia: s.slice(0, 10), hora: s.slice(11, 16) };
}
const visDe = (v) => (v && typeof v === 'object' && (v.value || v.identifier) ? Object.fromEntries(['type', 'value', 'identifier'].filter((c) => v[c]).map((c) => [c, String(v[c]).slice(0, 255)])) : null);
// Os dias em que as horas desta reunião podem estar: o da trava e, se ela foi remarcada depois de ter ticket, o da ocorrência.
export const aghDias = (trava) => [...new Set([trava && trava.dia, trava && trava.canc && trava.canc.dia])].filter((d) => RE_DIA.test(String(d || ''))).sort();
// O worklog cru do Jira no formato usado aqui e no api/apontar.js.
export function aghWorklog(w) {
  const { dia, hora } = aghDiaHora(w && w.started);
  return {
    id: String((w && w.id) || ''), acc: String((w && w.author && w.author.accountId) || ''), nome: String((w && w.author && w.author.displayName) || '').slice(0, 120),
    seg: Math.max(0, Math.round(Number(w && w.timeSpentSeconds) || 0)), ini: String((w && w.started) || ''), dia, hora, com: textoComentario(w && w.comment),
    vis: visDe(w && w.visibility), criado: String((w && w.created) || ''),
  };
}
const mesmoTexto = (a, b) => String(a || '').trim() === String(b || '').trim();

// PURA. worklogs = lista de `aghWorklog`; convites = linhas de jirainsight_convites do ticket e dia; `hora` (HH:MM da reunião) é opcional.
// → os worklogs do dia, cada um com `cert`. Na dúvida entre reuniões iguais, `duvida` (nunca marcado).
export function aghClassifica({ worklogs, convites, titulo, dia, hora }) {
  // o MESMO texto que o 📝 e a 🔁 automação gravam no convite e no worklog; pontas aparadas dos dois lados (o servidor apara ao gravar)
  const alvo = String(titulo || '').trim() ? `Reunião: ${titulo}`.slice(0, 200) : '';
  const porId = new Map();
  (convites || []).forEach((c) => { if (c && c.worklog_id && (c.status === 'confirmado' || c.status === 'direto')) porId.set(String(c.worklog_id), c); });
  // horas que os convites desta reunião (mesmo título) dizem: mais de uma = houve outra igual neste ticket e dia
  const horasConv = new Set((convites || []).filter((c) => c && alvo && c.criado_por !== BOT && mesmoTexto(c.comentario, alvo) && c.hora).map((c) => String(c.hora).slice(0, 5)));
  const lista = (worklogs || []).filter((w) => w && w.id && w.acc && dia && w.dia === dia).map((w) => {
    const c = porId.get(w.id); let hConv = '';
    let cert = alvo && mesmoTexto(w.com, alvo) ? 'provavel' : 'candidato';
    if (c && c.account_id === w.acc) {
      // há convite para este worklog: é ele quem diz de qual reunião é (o de outra reunião, hora ou do bot nunca vem marcado)
      hConv = String(c.hora || '').slice(0, 5); const outraHora = !!(hConv && hora && hConv !== hora);
      cert = alvo && c.criado_por !== BOT && mesmoTexto(c.comentario, alvo) && !outraHora ? 'certo' : 'candidato';
    }
    return { w: { ...w, cert }, hConv };
  });
  const horasDe = new Map();   // pessoa → horas dos lançamentos dela que parecem ser desta reunião
  const igual = (x) => x.w.cert === 'certo' || x.w.cert === 'provavel';
  lista.filter(igual).forEach((x) => { const s = horasDe.get(x.w.acc) || new Set(); s.add(x.hConv || x.w.hora); horasDe.set(x.w.acc, s); });
  return lista.map((x) => {
    if (!igual(x)) return x.w;
    const varias = horasDe.get(x.w.acc).size > 1; const h = x.hConv || x.w.hora;
    const duvida = hora ? h !== hora && (varias || (!x.hConv && x.w.hora !== HORA_PADRAO)) : varias || horasConv.size > 1;
    return duvida ? { ...x.w, cert: 'duvida' } : x.w;
  });
}

// Worklogs do ticket no dia, direto do Jira (conta de serviço, sem cache). Lança quando não conseguiu ler — nunca devolve lista vazia por falha.
export async function aghLeWorklogs(k, dia) {
  const de = Date.parse(`${dia}T00:00:00-03:00`);
  const base = `${jiraBase()}/rest/api/3/issue/${encodeURIComponent(k)}/worklog?startedAfter=${de - 1}&startedBefore=${de + 86400000}&maxResults=${PAGINA}`;
  const headers = { Authorization: jiraAuthHeader(), Accept: 'application/json' };
  const out = []; let lidos = 0; let truncado = false;
  for (let p = 0; ; p += 1) {
    if (p >= MAX_PAGINAS) { truncado = true; break; }
    const r = await pedeJson(`${base}&startAt=${lidos}`, { headers }, { origem: 'Jira', prazoMs: lerEnv('JIRA_PRAZO_MS', 25000) });
    if (!r.ok) throw new Error(r.status === 404 ? `Ticket ${k} não encontrado no Jira.` : `Jira ${r.status}`);
    if (!r.dados || !Array.isArray(r.dados.worklogs)) throw new Error('O Jira devolveu uma lista de apontamentos ilegível.');
    const pag = r.dados.worklogs; const total = Number(r.dados.total);
    out.push(...pag); lidos += pag.length;
    if (!pag.length || (Number.isFinite(total) ? lidos >= total : pag.length < (Number(r.dados.maxResults) || PAGINA))) break;
  }
  return { worklogs: out.map(aghWorklog).filter((w) => w.id && w.dia === dia), truncado };   // o filtro por dia vale mesmo se o Jira ignorar o intervalo
}

// ---------------------------------------------------------------------------------------------- Supabase
async function sbPede(caminho, opts = {}) {
  const base = (process.env.SUPABASE_URL || '').replace(/\/+$/, ''); const key = process.env.SUPABASE_ANON_KEY || '';
  if (!base || !key) throw new Error('Supabase não configurado');
  const r = await AGH_DEPS.fetch(`${base}/rest/v1/${caminho}`, { ...opts, headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...(opts.headers || {}) } });
  if (!r.ok && r.status !== 409) throw new Error(`Supabase ${r.status}: ${(await r.text().catch(() => '')).slice(0, 160)}`);
  return r;
}
async function linhas(caminho, opts) {
  const l = await (await sbPede(caminho, opts)).json();
  if (!Array.isArray(l)) throw new Error('Supabase: resposta ilegível');
  return l;
}
// `select=*`: a coluna `hora` é opcional (SQL aplicado à mão) e citá-la pelo nome falharia sem ela.
const leConvites = (k, dia) => linhas(`jirainsight_convites?issue=eq.${encodeURIComponent(k)}&inicio=eq.${encodeURIComponent(dia)}&status=in.(confirmado,direto)&select=*`);

// ---------------------------------------------------------------------------------------------- a linha da pessoa (aghr_)
const linhaId = (acc) => { if (!RE_ACC.test(String(acc || ''))) throw new Error('accountId inválido'); return `aghr_${acc}`; };
const itensDe = (row) => ((row && row.data && Array.isArray(row.data.itens)) ? row.data.itens : []).filter((i) => i && uidOk(i.uid)).map((i) => ({ ...i, est: Array.isArray(i.est) ? i.est : [] }));
const ondeDa = (i, e) => ({ k: e.k || i.k, dia: e.dia || aghDiaHora(e.ini).dia || i.dia });   // de onde a cópia saiu
const aRelancar = (i) => i.est.filter((e) => !(e.rl && e.rl.id));   // cópias que ainda podem ser relançadas
const quandoDe = (i) => Math.max(0, ...[i.em, ...i.est.map((e) => e.em)].map(msDe).filter((t) => !Number.isNaN(t)));
const vivo = (i, agora) => agora - quandoDe(i) <= DIAS_GUARDA * 86400000;
async function leLinha(acc) { return (await linhas(`${TABELA}?id=eq.${encodeURIComponent(linhaId(acc))}&select=id,data,updated_at`))[0] || null; }

// Lê, altera e grava a linha da pessoa. `fn(itens)` altera a lista no lugar e devolve o resultado; `false` = nada a gravar.
// Escrita condicional: INSERT quando não há linha (409 = alguém chegou antes) e PATCH pelo `updated_at` lido; corrida perdida relê.
async function muta(acc, fn) {
  for (let t = 0; t < 4; t += 1) {
    const row = await leLinha(acc);
    const itens = itensDe(row);
    const res = fn(itens);
    if (res === false) return res;
    const agora = AGH_DEPS.agora();
    const ficam = itens.filter((i) => vivo(i, agora)).sort((a, b) => (aRelancar(b).length > 0) - (aRelancar(a).length > 0) || quandoDe(b) - quandoDe(a)).slice(0, MAX_ITENS);
    const updated_at = iso(Math.max(agora, (row && msDe(row.updated_at) + 1) || 0));
    const data = { v: 1, itens: ficam };
    if (!row) {
      const r = await sbPede(TABELA, { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify([{ id: linhaId(acc), data, updated_at }]) });
      if (r.ok) return res;
    } else {
      const l = await linhas(`${TABELA}?id=eq.${encodeURIComponent(linhaId(acc))}&updated_at=eq.${encodeURIComponent(row.updated_at)}`, {
        method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ data, updated_at }) });
      if (l.length) return res;
    }
  }
  throw new Error('A sua lista mudou no meio — tente de novo.');
}

// ---------------------------------------------------------------------------------------------- mensagens
const limpaMd = (s) => String(s || '').replace(/[[\]*_`<>]/g, ' ').replace(/\s+/g, ' ').trim();   // título vem do Outlook: não pode virar link nem formatação
const primeiro = (nome) => limpaMd(nome).split(' ')[0] || 'Alguém';
const diaBR = (dia) => `${String(dia).slice(8, 10)}/${String(dia).slice(5, 7)}`;
// PURA. tipo 'aviso' (há horas a decidir) ou 'desfeita' (o 🚫 foi desfeito e a pessoa tinha estornado). `seg` = só as horas de quem recebe.
export function aghMsgs({ tipo, quem, titulo, dia, dias, k, seg, uid, host }) {
  const link = `[Abrir o 📥 Inbox](https://${host || 'jirainsight.vercel.app'}/?v=inbox)`;
  const t = limpaMd(titulo) || 'sem título'; const h = fmtSeg(seg); const d = diaBR(dia);
  const onde = Array.isArray(dias) && dias.length && String(dias) !== String(dia) ? `em ${dias.map(diaBR).join(' e ')}` : 'nesse dia';   // reunião remarcada
  const tag = `agh-${createHash('sha256').update(String(uid || '')).digest('hex').slice(0, 12)}`;
  if (tipo === 'desfeita') {
    return {
      teams: { titulo: '↩ A reunião voltou a valer', texto: `**${primeiro(quem)}** desfez o registro de "não aconteceu" da reunião **${t}** de ${d}. Você tinha estornado **${h}** do ticket ${k} — relance em 📥 Inbox › 🚫 Horas de reunião não realizada.\n\n${link}` },
      push: { titulo: '↩ A reunião voltou a valer', corpo: `Você tinha estornado ${h} de ${k} (${d}). Abra o Inbox para relançar.`, url: '/?v=inbox', tag },
    };
  }
  return {
    teams: { titulo: '🚫 Reunião não realizada: confira as suas horas', texto: `**${primeiro(quem)}** registrou que a reunião **${t}** de ${d} não aconteceu. Você tem **${h}** no ticket ${k} ${onde}.\n\nSe foi dessa reunião, estorne em 📥 Inbox › 🚫 Horas de reunião não realizada; se o tempo foi mesmo gasto, toque em "Manter as horas".\n\nNada é apagado sem a sua confirmação.\n\n${link}` },
    push: { titulo: '🚫 Reunião não realizada', corpo: `Você tem ${h} em ${k} (${d}). Abra o Inbox para estornar ou manter.`, url: '/?v=inbox', tag },
  };
}
// Teams (mensagem direta) + push, com teto. Nunca lança. → Set dos accountIds que receberam a mensagem do Teams (o push é só complemento).
async function envia(pessoas, msgDePessoa, teto = AVISO_TETO_MS) {
  if (!pessoas.length) return new Set();
  let t;
  try {
    const r = await Promise.race([
      AGH_DEPS.notifica(pessoas.map((p) => ({ accountId: p.acc, nome: p.nome || '', email: '' })), (p) => msgDePessoa(p.accountId).teams, { tipo: 'reunioes', push: (p) => msgDePessoa(p.accountId).push }),
      new Promise((ok) => { t = setTimeout(() => ok(null), teto); }),
    ]);
    const teams = r && r.teams;
    if (!teams || teams.erro) return new Set();
    const fora = new Set([...(teams.falhasIds || []), ...pessoas.filter((p) => (teams.semEmail || []).includes(p.nome || p.acc)).map((p) => p.acc)]);
    return new Set(pessoas.map((p) => p.acc).filter((a) => !fora.has(a)));
  } catch (e) { return new Set(); } finally { clearTimeout(t); }
}

// ---------------------------------------------------------------------------------------------- listar e avisar
const diaDa = (trava) => (trava.canc && trava.canc.dia) || trava.dia;   // o dia da reunião para quem lê (o da ocorrência, se ela foi remarcada)
// Avisa, UMA vez por pessoa, quem tem horas nesta reunião não realizada: marca na trava → item no 📥 Inbox → Teams + push (menos quem pediu).
// Quem não ficou nem no Inbox nem no Teams SAI da marca: não aparece como avisado e o próximo "📣 Avisar" tenta de novo.
// Nunca lança. → { novos, ja, falhas, accs }   (falhas = não pôde ser avisado; accs = quem está avisado)
export async function aghAvisa({ uid, trava, pessoas, quem, host, hora }) {
  const comHoras = (pessoas || []).filter((p) => p.seg > 0);
  try {
    const r = await travaAvisados(uid, comHoras.map((p) => p.acc));
    if (!r.ok) return { novos: 0, ja: 0, falhas: comHoras.length, accs: [] };
    const novos = comHoras.filter((p) => r.novos.includes(p.acc));
    const ja = comHoras.filter((p) => r.antes.includes(p.acc)).length;
    const por = { nome: String((trava.canc && trava.canc.nome) || '').slice(0, 120) }; const dia = diaDa(trava);
    const noInbox = await emParalelo(novos, 5, async (p) => {
      try {
        await muta(p.acc, (itens) => {
          const dados = { k: trava.k, dia, dias: p.dias, hora: hora || '', titulo: String(trava.titulo || '').slice(0, 200), por, em: iso(AGH_DEPS.agora()), st: 'pend', seg: p.seg, n: p.n };
          const i = itens.find((x) => x.uid === uid);   // a mesma reunião registrada de novo: o item volta a pedir decisão e guarda as cópias
          if (i) { i.est.forEach((e) => Object.assign(e, ondeDa(i, e))); Object.assign(i, dados); } else itens.push({ uid, ...dados, est: [] });
        });
        return true;
      } catch (e) { return false; }
    });
    const porAcc = new Map(novos.map((p) => [p.acc, p]));
    const noTeams = await envia(novos.filter((p) => p.acc !== quem.acc), (acc) => aghMsgs({ tipo: 'aviso', quem: por.nome, titulo: trava.titulo, dia, dias: porAcc.get(acc).dias, k: trava.k, seg: porAcc.get(acc).seg, uid, host }));
    const semAviso = novos.filter((p, i) => !noInbox[i] && !noTeams.has(p.acc)).map((p) => p.acc);
    if (semAviso.length) { try { await travaAvisados(uid, semAviso, { tira: true }); } catch (e) { /* o banco caiu: a resposta já diz que não foram avisados */ } }
    return { novos: novos.length - semAviso.length, ja, falhas: semAviso.length + (comHoras.length - novos.length - ja), accs: r.antes.concat(r.novos).filter((a) => !semAviso.includes(a)) };
  } catch (e) { return { novos: 0, ja: 0, falhas: comHoras.length, accs: [] }; }
}

// POST /api/reunioes {agtrava:'lancadas'} → quem tem horas no ticket da reunião naquele dia, por pessoa. `itens` (worklog a worklog, com o
// comentário) só nos de quem pede. Falha de leitura = {ok:false, codigo, erro}, nunca uma lista vazia.
//   codigo ∈ sem-trava · sem-ticket · nao-cancelada (só com `avisar`) · jira · banco
// `hora` e `dia` = os da ocorrência na Agenda de quem pede (opcionais): completam o registro que não os tem.
export async function aghLancadas({ uid, hora: horaPedida, dia: diaPedido, quem, avisar, host }) {
  let trava;
  try { trava = ((await travaCrua(uid)) || {}).data; } catch (e) { return { ok: false, codigo: 'banco', erro: 'Não consegui ler o registro desta reunião agora — tente de novo.' }; }
  if (!trava || !trava.dia) return { ok: false, codigo: 'sem-trava', erro: 'Esta reunião não tem registro no Hub.' };
  if (trava.estado !== 'ok' || !trava.k) return { ok: false, codigo: 'sem-ticket', erro: 'Esta reunião não tem ticket ligado.' };
  if (avisar && !trava.canc) return { ok: false, codigo: 'nao-cancelada', erro: 'Registre antes que a reunião não aconteceu.' };
  const hp = RE_HORA.test(String(horaPedida || '')) ? horaPedida : ''; const dp = RE_DIA.test(String(diaPedido || '')) ? diaPedido : '';
  if (trava.canc && ((hp && !trava.canc.hora) || (dp && dp !== trava.dia && !trava.canc.dia))) {
    try { trava = (await travaCompleta(uid, { hora: hp, dia: dp })) || trava; } catch (e) { /* melhor esforço: vale o que o pedido trouxe */ }
  }
  const hora = hp || (trava.canc && trava.canc.hora) || '';
  const dias = aghDias(trava); if (!trava.canc && dp && !dias.includes(dp)) dias.push(dp);   // antes de registrar: já mostra o dia novo
  const lidoEm = iso(AGH_DEPS.agora());
  const [rw, rc] = await Promise.allSettled([Promise.all(dias.map((d) => aghLeWorklogs(trava.k, d))), Promise.all(dias.map((d) => leConvites(trava.k, d)))]);
  if (rw.status === 'rejected') return { ok: false, codigo: 'jira', erro: msgDe(rw.reason) };
  if (rc.status === 'rejected') return { ok: false, codigo: 'banco', erro: 'Não consegui conferir os convites desta reunião — tente de novo.' };
  const truncado = rw.value.some((r) => r.truncado);
  const lista = dias.flatMap((d, x) => aghClassifica({ worklogs: rw.value[x].worklogs, convites: rc.value[x], titulo: trava.titulo, dia: d, hora }));
  const diasIguais = new Set(lista.filter((w) => w.acc === quem.acc && (w.cert === 'certo' || w.cert === 'provavel')).map((w) => w.dia));
  if (diasIguais.size > 1) lista.forEach((w) => { if (w.cert === 'certo' || w.cert === 'provavel') w.cert = 'duvida'; });   // iguais nos dois dias
  const porAcc = new Map();
  lista.forEach((w) => {
    const p = porAcc.get(w.acc) || { acc: w.acc, nome: w.nome, eu: w.acc === quem.acc, seg: 0, n: 0, dias: [], itens: [] };
    if (!p.dias.includes(w.dia)) p.dias.push(w.dia);
    p.seg += w.seg; p.n += 1; p.itens.push({ id: w.id, dia: w.dia, seg: w.seg, hora: w.hora, cert: w.cert, ...(w.com ? { com: w.com.slice(0, 300) } : {}) });
    porAcc.set(w.acc, p);
  });
  const pessoas = [...porAcc.values()].sort((a, b) => Number(b.eu) - Number(a.eu) || a.nome.localeCompare(b.nome, 'pt-BR'));
  let aviso = null; let avisados = (trava.canc && trava.canc.av && trava.canc.av.accs) || [];
  if (avisar) { const { accs, ...cont } = await aghAvisa({ uid, trava, pessoas, quem, host, hora }); aviso = cont; avisados = accs; }
  if (!truncado && trava.canc) await confirmaCopias(quem.acc, uid, trava.k, dias, new Set(lista.map((w) => w.id)));
  return {
    ok: true, k: trava.k, dia: trava.canc ? diaDa(trava) : (dp || trava.dia), dias, hora, titulo: trava.titulo || '', cancelada: !!trava.canc, lidoEm, truncado, eu: quem.acc,
    pessoas: pessoas.map(({ itens, dias: _d, ...p }) => ({ ...p, avisado: avisados.includes(p.acc), ...(p.eu ? { itens: itens.sort((a, b) => `${a.dia}${a.hora}`.localeCompare(`${b.dia}${b.hora}`)) } : {}) })),
    total: { seg: pessoas.reduce((t, p) => t + p.seg, 0), n: lista.length, pessoas: pessoas.length }, aviso,
  };
}

// A cópia ficou `pre` (o Jira não respondeu ao DELETE) e a leitura completa do Jira já não traz o apontamento: foi apagado. Só confirma —
// nunca tira uma cópia: o apontamento que ainda aparece pode estar sendo apagado agora por outro pedido. Melhor esforço.
async function confirmaCopias(acc, uid, k, dias, noJira) {
  try {
    const i = itensDe(await leLinha(acc)).find((x) => x.uid === uid);
    const sumiram = i ? i.est.filter((e) => { const o = ondeDa(i, e); return e.pre && !noJira.has(e.id) && o.k === k && dias.includes(o.dia); }).map((e) => e.id) : [];
    if (sumiram.length) await aghRegistraEstorno(acc, uid, { feitos: sumiram });
  } catch (e) { /* a próxima leitura confirma */ }
}

// ---------------------------------------------------------------------------------------------- 📥 Inbox
const pubItem = (i) => ({
  uid: i.uid, k: i.k, dia: i.dia, dias: Array.isArray(i.dias) && i.dias.length ? i.dias : [i.dia], hora: i.hora || '', titulo: i.titulo || '', por: (i.por && i.por.nome) || '', em: i.em, st: i.st, seg: Number(i.seg) || 0, n: Number(i.n) || 0,
  est: i.est.map((e) => ({ id: e.id, ...ondeDa(i, e), seg: e.seg, hora: e.hora || '', em: e.em, rl: !!(e.rl && e.rl.id), ...(e.pre ? { conf: false } : {}) })),
});
const pede = (i) => i.st === 'pend' || aRelancar(i).length > 0;
// O estado do item segue o registro da reunião: registrada de novo, quem já estornou não lê mais "voltou a valer"; registro desfeito não deixa
// horas "a decidir". Altera a lista no lugar → mudou? (registro ilegível ou sem linha: fica como está)
function acertaItens(itens, travas) {
  let mudou = false;
  [...itens].forEach((i) => {
    const t = travas[i.uid]; if (!t) return;
    if (i.st === 'desfeita' && t.canc) { i.st = 'est'; mudou = true; }
    if (i.st === 'pend' && !t.canc) { Object.assign(i, { st: i.est.some((e) => !e.pre && !(e.rl && e.rl.id)) ? 'desfeita' : 'est', seg: 0, n: 0 }); semSobra(itens, i); mudou = true; }
  });
  return mudou;
}
// Os itens DESTA pessoa que ainda pedem algo dela: horas a decidir ou cópia a relançar.
export async function aghMeus(acc) {
  const agora = AGH_DEPS.agora(); const itens = itensDe(await leLinha(acc)).filter((i) => vivo(i, agora));
  const uids = itens.filter((i) => i.st !== 'est').map((i) => i.uid);
  if (uids.length) {
    try { const travas = await travasLer(uids); if (acertaItens(itens, travas)) await muta(acc, (l) => acertaItens(l, travas)); } catch (e) { /* sem o registro, vale o que está guardado */ }
  }
  return itens.filter(pede).sort((a, b) => quandoDe(b) - quandoDe(a)).map(pubItem);
}
// "Manter as horas" (item pendente) ou ✕ (o 🚫 foi desfeito e a pessoa não quer relançar agora). Tira só a PENDÊNCIA: cópia a relançar fica até
// vencer. `st` = o estado que a tela mostrava; se já não é o do servidor, nada muda e a resposta traz o item de agora. Idempotente.
//   → {ok:true} | {ok:false, codigo:'mudou', item|null}
export async function aghDispensa(acc, uid, st) {
  let mudou = null;
  await muta(acc, (itens) => {
    const p = itens.findIndex((x) => x.uid === uid); const i = itens[p]; mudou = null;
    if (!i || i.st === 'est') return false;
    if (st && st !== i.st) { mudou = { ok: false, codigo: 'mudou', item: pubItem(i) }; return false; }
    if (aRelancar(i).length) Object.assign(i, { st: 'est', seg: 0, n: 0 }); else itens.splice(p, 1);
    return true;
  });
  return mudou || { ok: true };
}

// O 🚫 foi desfeito (chamada por `travaCancelar` com quem estava em `canc.av`): o pendente sai do Inbox; quem estornou é avisado UMA vez de que
// pode relançar — nada é relançado sozinho. Nunca lança.
export async function aghAoDesfazer({ uid, k, dia, titulo, accs, quem, host }) {
  const rel = new Map();
  await emParalelo(accs || [], 5, async (acc) => { try { const r = await aghDesfeita(acc, uid); if (r) rel.set(acc, r); } catch (e) { /* melhor esforço: a marca já saiu */ } });
  await envia([...rel.keys()].filter((a) => a !== quem.acc).map((acc) => ({ acc })), (acc) => aghMsgs({ tipo: 'desfeita', quem: quem.nome, titulo, dia, k: rel.get(acc).ks.join(' e ') || k, seg: rel.get(acc).seg, uid, host }), DESFAZER_TETO_MS);
}
// O item desta pessoa quando a reunião volta a valer. → {seg, ks} do que ela pode relançar (e só na primeira vez) | false
export async function aghDesfeita(acc, uid) {
  const r = await muta(acc, (itens) => {
    const p = itens.findIndex((x) => x.uid === uid); const i = itens[p];
    if (!i || i.st === 'desfeita') return false;
    const est = aRelancar(i).filter((e) => !e.pre);
    if (!est.length) {   // nada confirmado a relançar: o pendente sai (cópia sem confirmação, se houver, fica guardada)
      if (i.st !== 'pend') return false;
      Object.assign(i, { st: 'est', seg: 0, n: 0 }); semSobra(itens, i);
      return { seg: 0, ks: [] };
    }
    Object.assign(i, { st: 'desfeita', seg: 0, n: 0, em: iso(AGH_DEPS.agora()) });
    return { seg: est.reduce((t, e) => t + (Number(e.seg) || 0), 0), ks: [...new Set(est.map((e) => ondeDa(i, e).k))] };
  });
  return r && r.seg > 0 ? r : false;
}

// ---------------------------------------------------------------------------------------------- estornar e relançar (rotas no api/apontar.js)
const itemNovo = (uid, trava) => ({ uid, k: trava.k, dia: diaDa(trava), hora: (trava.canc && trava.canc.hora) || '', titulo: String(trava.titulo || '').slice(0, 200), por: { nome: String((trava.canc && trava.canc.nome) || '').slice(0, 120) },
  em: iso(AGH_DEPS.agora()), st: 'est', seg: 0, n: 0, est: [] });
const semSobra = (itens, i) => { if (i.st === 'est' && !i.est.length) itens.splice(itens.indexOf(i), 1); };   // sem horas a decidir nem cópia: nada a mostrar

// Guarda a cópia ANTES do DELETE (`pre`): se o banco ou a função cair no meio, a pessoa não perde o que foi apagado. Lança se não guardou —
// quem chama então NÃO apaga. `w` = aghWorklog.
export async function aghGuardaCopia(acc, uid, trava, w) {
  await muta(acc, (itens) => {
    let i = itens.find((x) => x.uid === uid);
    if (!i) { i = itemNovo(uid, trava); itens.push(i); }
    const copia = { id: w.id, k: trava.k, dia: w.dia, seg: w.seg, ini: w.ini, hora: w.hora, com: w.com.slice(0, COM_MAX), ...(w.vis ? { vis: w.vis } : {}), em: iso(AGH_DEPS.agora()), pre: true };
    const p = i.est.findIndex((e) => e.id === w.id);
    if (p < 0) i.est.push(copia); else if (i.est[p].pre) i.est[p] = copia; else return false;   // outro aparelho já apagou e confirmou este
    return true;
  });
}
// O resultado dos DELETEs. feitos/ja = ids que não existem mais no Jira · recusados = ids que continuam lá (a cópia sai). Os incertos não vêm:
// a cópia deles segue `pre`.
export async function aghRegistraEstorno(acc, uid, { feitos = [], ja = [], recusados = [] }) {
  await muta(acc, (itens) => {
    const i = itens.find((x) => x.uid === uid);
    if (!i) return false;
    const somem = new Set(feitos); let seg = 0; let n = 0;
    i.est.forEach((e) => { if (e.pre && (somem.has(e.id) || ja.includes(e.id))) { delete e.pre; seg += Number(e.seg) || 0; n += 1; } });
    n += ja.filter((id) => !i.est.some((e) => e.id === id)).length;   // apagado direto no Jira: não há cópia, mas deixou de estar pendente
    i.est = i.est.filter((e) => !(e.pre && recusados.includes(e.id)));
    if (i.st === 'pend') {
      i.n = Math.max(0, (Number(i.n) || 0) - n); i.seg = i.n ? Math.max(0, (Number(i.seg) || 0) - seg) : 0;
      if (!i.n) i.st = 'est';
    }
    semSobra(itens, i);
    return true;
  });
}

// Recria um apontamento estornado, uma vez por cópia em qualquer aparelho: a reivindicação (`rl`) é gravada antes de criar.
// O Jira é lido antes: apontamento igual da pessoa (ticket, dia, início e tempo) = não cria sem `mesmo` (ela pode ter apontado de novo por conta).
// `cria({issue, segundos, inicio, hora, comentario, visibilidade})` → {ok, worklogId} | {ok:false, erro[, tokenInvalido][, incerto]} (com o token
// da pessoa). `semVis` = a pessoa aceitou relançar sem a restrição de quem vê.
//   → {ok:true, worklogId, k, dia, hora, segundos} | {ok:false, codigo, erro[, igual][, tokenInvalido][, k, dia, segundos]}
//   codigo ∈ ja (com `igual`: há um igual, mas não é o relançado) · existe · visibilidade · sem-registro · jira · incerto · banco
export async function aghRelanca({ acc, uid, id, mesmo, semVis, cria }) {
  const acha = (itens) => { const i = itens.find((x) => x.uid === uid && vivo(x, AGH_DEPS.agora())); return { i, e: i && i.est.find((x) => x.id === id) }; };
  const nao = (codigo, erro, extra) => ({ ok: false, codigo, erro, ...extra });
  const confirma = (novo) => muta(acc, (itens) => { const { e } = acha(itens); if (!e) return false; e.rl = { em: iso(AGH_DEPS.agora()), id: novo || '?' }; delete e.pre; return true; });
  const banco = () => nao('banco', 'Não consegui ler a cópia guardada agora — tente de novo em instantes; ela vale 30 dias.');
  let i; let e;
  try { ({ i, e } = acha(itensDe(await leLinha(acc)))); } catch (x) { return banco(); }
  if (!e) return nao('sem-registro', 'Não há cópia guardada deste apontamento (ela vale 30 dias).');
  const { k, dia } = ondeDa(i, e); const feito = { k, dia, segundos: e.seg };
  if (e.rl && e.rl.id) return nao('ja', 'Este apontamento já foi relançado.', feito);
  const andando = () => nao('ja', 'Este apontamento está sendo relançado agora — confira em instantes.');
  if (e.rl && AGH_DEPS.agora() - msDe(e.rl.em) < RELANCO_VOO_MS) return andando();
  let wls;
  try { wls = (await aghLeWorklogs(k, dia)).worklogs; } catch (x) { return nao('jira', `Não consegui conferir no Jira como este apontamento está (${msgDe(x)}) — tente de novo.`); }
  if (wls.some((w) => w.id === id)) {
    try { await muta(acc, (itens) => { const a = acha(itens); if (!a.e) return false; a.i.est.splice(a.i.est.indexOf(a.e), 1); semSobra(itens, a.i); return true; }); } catch (x) { /* a cópia a mais sai na próxima */ }
    return nao('existe', 'Este apontamento continua no Jira — não há o que relançar.');
  }
  const conhecidos = new Set(i.est.flatMap((x) => [x.id, (x.rl && x.rl.id) || '']));   // o relançamento de OUTRA cópia igual (1h + 1h) não conta
  const jaExistia = (w) => msDe(w.criado) < msDe(e.em) - 60000;   // um igual que já estava lá quando estornei não é um segundo lançamento deste
  const iguais = wls.filter((w) => w.acc === acc && !conhecidos.has(w.id) && w.seg === e.seg && w.hora === e.hora && !jaExistia(w));
  const meu = e.rl && iguais.find((w) => mesmoTexto(w.com.slice(0, COM_MAX), e.com));   // a tentativa anterior ficou sem resposta, mas criou
  if (meu) { try { await confirma(meu.id); } catch (x) { /* a próxima leitura acha de novo */ } return nao('ja', 'Este apontamento já foi relançado.', feito); }
  if (iguais.length && !mesmo) return nao('ja', `Você já tem um apontamento igual no Jira (${k}, ${diaBR(dia)} ${e.hora}, ${fmtSeg(e.seg)}). Relançar criaria um segundo.`, { igual: true });
  const lido = (e.rl && e.rl.em) || ''; const ficha = iso(AGH_DEPS.agora());
  try {
    const minha = await muta(acc, (itens) => { const a = acha(itens); if (!a.e || ((a.e.rl && a.e.rl.em) || '') !== lido) return false; a.e.rl = { em: ficha }; return true; });
    if (!minha) return andando();
  } catch (x) { return banco(); }
  let r;
  try { r = await cria({ issue: k, segundos: e.seg, inicio: dia, hora: e.hora, comentario: e.com, ...(e.vis && !semVis ? { visibilidade: e.vis } : {}) }); } catch (x) { r = { ok: false, incerto: true }; }
  if (r.ok) {
    try { await confirma(r.worklogId); } catch (x) { /* fica reivindicado: a próxima tentativa acha o apontamento criado e não duplica */ }
    return { ok: true, worklogId: r.worklogId, k, dia, hora: e.hora, segundos: e.seg };
  }
  if (r.incerto) return nao('incerto', 'O Jira não respondeu — confira no ticket se o apontamento voltou; se não voltou, tente de novo em 1 minuto.');
  try { await muta(acc, (itens) => { const a = acha(itens); if (!a.e || !a.e.rl || a.e.rl.id || a.e.rl.em !== ficha) return false; delete a.e.rl; return true; }); } catch (x) { /* solta sozinha em 1 min */ }
  if (e.vis && !semVis && /^Jira 400/.test(String(r.erro))) return nao('visibilidade', `Este apontamento só era visível para “${e.vis.value || e.vis.identifier}” e o Jira não aceitou recriá-lo assim (${r.erro}). Sem a restrição, todos os que veem o ticket o verão.`);
  return nao('jira', r.erro, r.tokenInvalido ? { tokenInvalido: true } : {});
}
