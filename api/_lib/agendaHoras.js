// ⏱ Horas já lançadas numa reunião registrada como não realizada (R363): listar, avisar quem tem horas e guardar a cópia do que foi estornado.
// A marca 🚫 mora na trava da reunião (api/_lib/agenda.js, formato v3). Aqui só se LÊ o Jira; quem apaga (e recria) worklog é o
// api/apontar.js (`estornar`/`relancar`), com o token da própria pessoa — a regra inteira está no cabeçalho do agenda.js.
//
// COMO SE SABE QUE O WORKLOG É DAQUELA REUNIÃO (`aghClassifica`, pura) — só worklog do ticket cujo `started` cai no dia da reunião em São Paulo:
//   certo      o id dele é o `worklog_id` de um convite (confirmado/direto) DESTA reunião: mesma pessoa, comentário `Reunião: <título>`, não
//              pedido ao bot do Teams e sem hora diferente da pedida → nasce marcado
//   provavel   sem convite conhecido, mas o comentário é `Reunião: <título>` → nasce marcado
//   candidato  qualquer outro lançamento da pessoa naquele ticket e dia (inclui o que o convite diz ser de OUTRA reunião ou hora) → desmarcado
//
// FORMATO v1 da linha `aghr_<accountId>` em `jirainsight_config` (uma por pessoa; só ela lê; nunca na `cfg`):
//   { v:1, itens:[{ uid, k, dia, titulo, por:{nome}, em,           // quem registrou o 🚫 e quando o aviso nasceu
//       st:'pend'|'est'|'desfeita',                               // há horas a decidir · estornou · o 🚫 foi desfeito e há estorno a relançar
//       seg, n,                                                   // o que ainda está lançado, pelo que o aviso contou (informação)
//       est:[{ id, seg, ini, hora, com, em, pre?:true, rl?:{em, id?} }] }] }   // cópias do que foi estornado
//   `pre` = a cópia foi guardada ANTES do DELETE e o resultado dele ainda não foi confirmado (a função caiu no meio, o Jira não respondeu):
//   relançar uma `pre` confere antes se o original continua no Jira. `rl` = relançado (sem `id`: reivindicado, ainda sem resposta).
//   Item sai 30 dias depois do aviso ou do último estorno (o que for mais novo). Toda escrita é condicional ao `updated_at` lido.
import { createHash } from 'node:crypto';
import { jiraBase, jiraAuthHeader, textoComentario } from './util.js';
import { pedeJson, lerEnv, emParalelo } from './rede.js';
import { travaCrua, travaAvisados, uidOk } from './agenda.js';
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
const AVISO_TETO_MS = 15000;           // o Teams lento não segura a resposta além disto (a marca já foi gravada: ninguém é avisado de novo)
const BOT = 'bot:teams';               // = CONVITE_ORIGEM_BOT do api/apontar.js
const RE_ACC = /^[A-Za-z0-9:_-]{1,80}$/;
const RE_HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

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
// O worklog cru do Jira no formato usado aqui e no api/apontar.js.
export function aghWorklog(w) {
  const { dia, hora } = aghDiaHora(w && w.started);
  return {
    id: String((w && w.id) || ''), acc: String((w && w.author && w.author.accountId) || ''), nome: String((w && w.author && w.author.displayName) || '').slice(0, 120),
    seg: Math.max(0, Math.round(Number(w && w.timeSpentSeconds) || 0)), ini: String((w && w.started) || ''), dia, hora, com: textoComentario(w && w.comment),
  };
}
const mesmoTexto = (a, b) => String(a || '').trim() === String(b || '').trim();

// PURA. worklogs = lista de `aghWorklog`; convites = linhas de jirainsight_convites do ticket e dia; `hora` (HH:MM da reunião) é opcional.
// → os worklogs do dia, cada um com `cert`.
export function aghClassifica({ worklogs, convites, titulo, dia, hora }) {
  // o MESMO texto que o 📝 e a 🔁 automação gravam no convite e no worklog; pontas aparadas dos dois lados (o servidor apara ao gravar)
  const alvo = String(titulo || '').trim() ? `Reunião: ${titulo}`.slice(0, 200) : '';
  const porId = new Map();
  (convites || []).forEach((c) => { if (c && c.worklog_id && (c.status === 'confirmado' || c.status === 'direto')) porId.set(String(c.worklog_id), c); });
  return (worklogs || []).filter((w) => w && w.id && w.acc && dia && w.dia === dia).map((w) => {
    const c = porId.get(w.id);
    let cert = alvo && mesmoTexto(w.com, alvo) ? 'provavel' : 'candidato';
    if (c && c.account_id === w.acc) {
      // há convite para este worklog: é ele quem diz de qual reunião é (o de outra reunião, hora ou do bot nunca vem marcado)
      const outraHora = !!(c.hora && hora && String(c.hora).slice(0, 5) !== hora);
      cert = alvo && c.criado_por !== BOT && mesmoTexto(c.comentario, alvo) && !outraHora ? 'certo' : 'candidato';
    }
    return { ...w, cert };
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
export function aghMsgs({ tipo, quem, titulo, dia, k, seg, uid, host }) {
  const link = `[Abrir o 📥 Inbox](https://${host || 'jirainsight.vercel.app'}/?v=inbox)`;
  const t = limpaMd(titulo) || 'sem título'; const h = fmtSeg(seg); const d = diaBR(dia);
  const tag = `agh-${createHash('sha256').update(String(uid || '')).digest('hex').slice(0, 12)}`;
  if (tipo === 'desfeita') {
    return {
      teams: { titulo: '↩ A reunião voltou a valer', texto: `**${primeiro(quem)}** desfez o registro de "não aconteceu" da reunião **${t}** de ${d}. Você tinha estornado **${h}** do ticket ${k} — relance em 📥 Inbox › 🚫 Horas de reunião não realizada.\n\n${link}` },
      push: { titulo: '↩ A reunião voltou a valer', corpo: `Você tinha estornado ${h} de ${k} (${d}). Abra o Inbox para relançar.`, url: '/?v=inbox', tag },
    };
  }
  return {
    teams: { titulo: '🚫 Reunião não realizada: confira as suas horas', texto: `**${primeiro(quem)}** registrou que a reunião **${t}** de ${d} não aconteceu. Você tem **${h}** no ticket ${k} nesse dia.\n\nSe foi dessa reunião, estorne em 📥 Inbox › 🚫 Horas de reunião não realizada; se o tempo foi mesmo gasto, toque em "Manter as horas".\n\nNada é apagado sem a sua confirmação.\n\n${link}` },
    push: { titulo: '🚫 Reunião não realizada', corpo: `Você tem ${h} em ${k} (${d}). Abra o Inbox para estornar ou manter.`, url: '/?v=inbox', tag },
  };
}
// Teams (mensagem direta) + push, com teto. Nunca lança. → Set dos accountIds que receberam a mensagem do Teams (o push é só complemento).
async function envia(pessoas, msgDePessoa) {
  if (!pessoas.length) return new Set();
  let t;
  try {
    const r = await Promise.race([
      AGH_DEPS.notifica(pessoas.map((p) => ({ accountId: p.acc, nome: p.nome || '', email: '' })), (p) => msgDePessoa(p.accountId).teams, { tipo: 'reunioes', push: (p) => msgDePessoa(p.accountId).push }),
      new Promise((ok) => { t = setTimeout(() => ok(null), AVISO_TETO_MS); }),
    ]);
    const teams = r && r.teams;
    if (!teams || teams.erro) return new Set();
    const fora = new Set([...(teams.falhasIds || []), ...pessoas.filter((p) => (teams.semEmail || []).includes(p.nome || p.acc)).map((p) => p.acc)]);
    return new Set(pessoas.map((p) => p.acc).filter((a) => !fora.has(a)));
  } catch (e) { return new Set(); } finally { clearTimeout(t); }
}

// ---------------------------------------------------------------------------------------------- listar e avisar
// Avisa, UMA vez por pessoa, quem tem horas nesta reunião não realizada: marca na trava → item no 📥 Inbox → Teams + push (menos quem pediu).
// Nunca lança. → { novos, ja, falhas }   (falhas = não ficou nem no Inbox nem no Teams)
export async function aghAvisa({ uid, trava, pessoas, quem, host }) {
  const comHoras = (pessoas || []).filter((p) => p.seg > 0);
  try {
    const r = await travaAvisados(uid, comHoras.map((p) => p.acc));
    if (!r.ok) return { novos: 0, ja: 0, falhas: comHoras.length, accs: [] };
    const novos = comHoras.filter((p) => r.novos.includes(p.acc));
    const ja = comHoras.filter((p) => r.antes.includes(p.acc)).length;
    const por = { nome: String((trava.canc && trava.canc.nome) || '').slice(0, 120) };
    const noInbox = await emParalelo(novos, 5, async (p) => {
      try {
        await muta(p.acc, (itens) => {
          const dados = { k: trava.k, dia: trava.dia, titulo: String(trava.titulo || '').slice(0, 200), por, em: iso(AGH_DEPS.agora()), st: 'pend', seg: p.seg, n: p.n };
          const i = itens.find((x) => x.uid === uid);   // a mesma reunião registrada de novo: o item volta a pedir decisão e guarda as cópias
          if (i) Object.assign(i, dados); else itens.push({ uid, ...dados, est: [] });
        });
        return true;
      } catch (e) { return false; }
    });
    const seg = new Map(novos.map((p) => [p.acc, p.seg]));
    const noTeams = await envia(novos.filter((p) => p.acc !== quem.acc), (acc) => aghMsgs({ tipo: 'aviso', quem: por.nome, titulo: trava.titulo, dia: trava.dia, k: trava.k, seg: seg.get(acc) || 0, uid, host }));
    const falhas = novos.filter((p, i) => !noInbox[i] && !noTeams.has(p.acc)).length;
    return { novos: novos.length - falhas, ja, falhas: falhas + (comHoras.length - novos.length - ja), accs: r.antes.concat(r.novos) };
  } catch (e) { return { novos: 0, ja: 0, falhas: comHoras.length, accs: [] }; }
}

// POST /api/reunioes {agtrava:'lancadas'} → quem tem horas no ticket da reunião naquele dia, por pessoa. `itens` (worklog a worklog, com o
// comentário) só nos de quem pede. Falha de leitura = {ok:false, codigo, erro}, nunca uma lista vazia.
//   codigo ∈ sem-trava · sem-ticket · nao-cancelada (só com `avisar`) · jira · banco
export async function aghLancadas({ uid, hora, quem, avisar, host }) {
  let trava;
  try { trava = ((await travaCrua(uid)) || {}).data; } catch (e) { return { ok: false, codigo: 'banco', erro: 'Não consegui ler o registro desta reunião agora — tente de novo.' }; }
  if (!trava || !trava.dia) return { ok: false, codigo: 'sem-trava', erro: 'Esta reunião não tem registro no Hub.' };
  if (trava.estado !== 'ok' || !trava.k) return { ok: false, codigo: 'sem-ticket', erro: 'Esta reunião não tem ticket ligado.' };
  if (avisar && !trava.canc) return { ok: false, codigo: 'nao-cancelada', erro: 'Registre antes que a reunião não aconteceu.' };
  const lidoEm = iso(AGH_DEPS.agora());
  const [rw, rc] = await Promise.allSettled([aghLeWorklogs(trava.k, trava.dia), leConvites(trava.k, trava.dia)]);
  if (rw.status === 'rejected') return { ok: false, codigo: 'jira', erro: msgDe(rw.reason) };
  if (rc.status === 'rejected') return { ok: false, codigo: 'banco', erro: 'Não consegui conferir os convites desta reunião — tente de novo.' };
  const lista = aghClassifica({ worklogs: rw.value.worklogs, convites: rc.value, titulo: trava.titulo, dia: trava.dia, hora: RE_HORA.test(String(hora || '')) ? hora : '' });
  const porAcc = new Map();
  lista.forEach((w) => {
    const p = porAcc.get(w.acc) || { acc: w.acc, nome: w.nome, eu: w.acc === quem.acc, seg: 0, n: 0, itens: [] };
    p.seg += w.seg; p.n += 1; p.itens.push({ id: w.id, seg: w.seg, hora: w.hora, cert: w.cert, ...(w.com ? { com: w.com.slice(0, 300) } : {}) });
    porAcc.set(w.acc, p);
  });
  const pessoas = [...porAcc.values()].sort((a, b) => Number(b.eu) - Number(a.eu) || a.nome.localeCompare(b.nome, 'pt-BR'));
  let aviso = null; let avisados = (trava.canc && trava.canc.av && trava.canc.av.accs) || [];
  if (avisar) { const { accs, ...cont } = await aghAvisa({ uid, trava, pessoas, quem, host }); aviso = cont; if (accs.length) avisados = accs; }
  return {
    ok: true, k: trava.k, dia: trava.dia, titulo: trava.titulo || '', cancelada: !!trava.canc, lidoEm, truncado: rw.value.truncado, eu: quem.acc,
    pessoas: pessoas.map(({ itens, ...p }) => ({ ...p, avisado: avisados.includes(p.acc), ...(p.eu ? { itens: itens.sort((a, b) => a.hora.localeCompare(b.hora)) } : {}) })),
    total: { seg: pessoas.reduce((t, p) => t + p.seg, 0), n: lista.length, pessoas: pessoas.length }, aviso,
  };
}

// ---------------------------------------------------------------------------------------------- 📥 Inbox
// Os itens DESTA pessoa que ainda pedem algo dela: horas a decidir ou cópia a relançar.
export async function aghMeus(acc) {
  const agora = AGH_DEPS.agora();
  return itensDe(await leLinha(acc)).filter((i) => vivo(i, agora) && (i.st === 'pend' || aRelancar(i).length)).sort((a, b) => quandoDe(b) - quandoDe(a)).map((i) => ({
    uid: i.uid, k: i.k, dia: i.dia, titulo: i.titulo || '', por: (i.por && i.por.nome) || '', em: i.em, st: i.st, seg: Number(i.seg) || 0, n: Number(i.n) || 0,
    est: i.est.map((e) => ({ id: e.id, seg: e.seg, hora: e.hora || '', em: e.em, rl: !!(e.rl && e.rl.id), ...(e.pre ? { conf: false } : {}) })),
  }));
}
// "Manter as horas" (item pendente) ou ✕ (o 🚫 foi desfeito e a pessoa não quer relançar). Idempotente; cópia de estorno do pendente fica.
export async function aghDispensa(acc, uid) {
  await muta(acc, (itens) => {
    const p = itens.findIndex((x) => x.uid === uid); const i = itens[p];
    if (!i || i.st === 'est') return false;
    if (i.st === 'pend' && aRelancar(i).length) Object.assign(i, { st: 'est', seg: 0, n: 0 }); else itens.splice(p, 1);
    return true;
  });
  return { ok: true };
}

// O 🚫 foi desfeito (chamada por `travaCancelar` com quem estava em `canc.av`): o pendente sai do Inbox; quem estornou é avisado UMA vez de que
// pode relançar — nada é relançado sozinho. Nunca lança.
export async function aghAoDesfazer({ uid, k, dia, titulo, accs, quem, host }) {
  const seg = new Map();
  await emParalelo(accs || [], 5, async (acc) => {
    try {
      const s = await muta(acc, (itens) => {
        const p = itens.findIndex((x) => x.uid === uid); const i = itens[p];
        if (!i || i.st === 'desfeita') return false;
        const est = aRelancar(i).filter((e) => !e.pre);
        if (!est.length) {   // nada confirmado a relançar: o pendente sai (cópia sem confirmação, se houver, fica guardada)
          if (i.st !== 'pend') return false;
          if (aRelancar(i).length) Object.assign(i, { st: 'est', seg: 0, n: 0 }); else itens.splice(p, 1);
          return 0;
        }
        Object.assign(i, { st: 'desfeita', seg: 0, n: 0, em: iso(AGH_DEPS.agora()) });
        return est.reduce((t, e) => t + (Number(e.seg) || 0), 0);
      });
      if (s > 0) seg.set(acc, s);
    } catch (e) { /* melhor esforço: a marca já saiu */ }
  });
  await envia([...seg.keys()].filter((a) => a !== quem.acc).map((acc) => ({ acc })), (acc) => aghMsgs({ tipo: 'desfeita', quem: quem.nome, titulo, dia, k, seg: seg.get(acc) || 0, uid, host }));
}

// ---------------------------------------------------------------------------------------------- estornar e relançar (rotas no api/apontar.js)
const itemNovo = (uid, trava) => ({ uid, k: trava.k, dia: trava.dia, titulo: String(trava.titulo || '').slice(0, 200), por: { nome: String((trava.canc && trava.canc.nome) || '').slice(0, 120) },
  em: iso(AGH_DEPS.agora()), st: 'est', seg: 0, n: 0, est: [] });
const semSobra = (itens, i) => { if (i.st === 'est' && !i.est.length) itens.splice(itens.indexOf(i), 1); };   // sem horas a decidir nem cópia: nada a mostrar

// Guarda a cópia ANTES do DELETE (`pre`): se o banco ou a função cair no meio, a pessoa não perde o que foi apagado. Lança se não guardou —
// quem chama então NÃO apaga. `w` = aghWorklog.
export async function aghGuardaCopia(acc, uid, trava, w) {
  await muta(acc, (itens) => {
    let i = itens.find((x) => x.uid === uid);
    if (!i) { i = itemNovo(uid, trava); itens.push(i); }
    const copia = { id: w.id, seg: w.seg, ini: w.ini, hora: w.hora, com: w.com.slice(0, COM_MAX), em: iso(AGH_DEPS.agora()), pre: true };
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
// `cria({issue, segundos, inicio, hora, comentario})` → {ok, worklogId} | {ok:false, erro[, tokenInvalido][, incerto]} (com o token da pessoa).
//   → {ok:true, worklogId, k, dia, segundos} | {ok:false, codigo:'ja'|'existe'|'sem-registro'|'jira'|'incerto'|'banco'[, tokenInvalido], erro}
export async function aghRelanca({ acc, uid, id, cria }) {
  const acha = (itens) => { const i = itens.find((x) => x.uid === uid && vivo(x, AGH_DEPS.agora())); return { i, e: i && i.est.find((x) => x.id === id) }; };
  const nao = (codigo, erro, extra) => ({ ok: false, codigo, erro, ...extra });
  const confirma = (novo) => muta(acc, (itens) => { const { e } = acha(itens); if (!e) return false; e.rl = { em: iso(AGH_DEPS.agora()), id: novo || '?' }; delete e.pre; return true; });
  const banco = () => nao('banco', 'Não consegui ler a cópia guardada agora — tente de novo em instantes; ela vale 30 dias.');
  let i; let e;
  try { ({ i, e } = acha(itensDe(await leLinha(acc)))); } catch (x) { return banco(); }
  if (!e) return nao('sem-registro', 'Não há cópia guardada deste apontamento (ela vale 30 dias).');
  if (e.rl && e.rl.id) return nao('ja', 'Este apontamento já foi relançado.');
  const andando = () => nao('ja', 'Este apontamento está sendo relançado agora — confira em instantes.');
  if (e.rl && AGH_DEPS.agora() - msDe(e.rl.em) < RELANCO_VOO_MS) return andando();
  if (e.pre || e.rl) {   // o estorno ou um relançamento anterior ficou sem resposta: o Jira diz como está
    let wls;
    try { wls = (await aghLeWorklogs(i.k, i.dia)).worklogs; } catch (x) { return nao('jira', `Não consegui conferir no Jira se este apontamento ainda existe (${msgDe(x)}) — tente de novo.`); }
    if (wls.some((w) => w.id === id)) {
      try { await muta(acc, (itens) => { const a = acha(itens); if (!a.e) return false; a.i.est.splice(a.i.est.indexOf(a.e), 1); semSobra(itens, a.i); return true; }); } catch (x) { /* a cópia a mais sai na próxima */ }
      return nao('existe', 'Este apontamento continua no Jira — não há o que relançar.');
    }
    const conhecidos = new Set(i.est.flatMap((x) => [x.id, (x.rl && x.rl.id) || '']));
    const igual = e.rl && wls.find((w) => w.acc === acc && !conhecidos.has(w.id) && w.seg === e.seg && w.hora === e.hora && mesmoTexto(w.com.slice(0, COM_MAX), e.com));
    if (igual) { try { await confirma(igual.id); } catch (x) { /* a próxima leitura acha de novo */ } return nao('ja', 'Este apontamento já foi relançado.'); }
  }
  const lido = (e.rl && e.rl.em) || ''; const ficha = iso(AGH_DEPS.agora());
  try {
    const minha = await muta(acc, (itens) => { const a = acha(itens); if (!a.e || ((a.e.rl && a.e.rl.em) || '') !== lido) return false; a.e.rl = { em: ficha }; return true; });
    if (!minha) return andando();
  } catch (x) { return banco(); }
  let r;
  try { r = await cria({ issue: i.k, segundos: e.seg, inicio: i.dia, hora: e.hora, comentario: e.com }); } catch (x) { r = { ok: false, incerto: true }; }
  if (r.ok) {
    try { await confirma(r.worklogId); } catch (x) { /* fica reivindicado: a próxima tentativa acha o apontamento criado e não duplica */ }
    return { ok: true, worklogId: r.worklogId, k: i.k, dia: i.dia, segundos: e.seg };
  }
  if (r.incerto) return nao('incerto', 'O Jira não respondeu — confira no ticket se o apontamento voltou; se não voltou, tente de novo em 1 minuto.');
  try { await muta(acc, (itens) => { const a = acha(itens); if (!a.e || !a.e.rl || a.e.rl.id || a.e.rl.em !== ficha) return false; delete a.e.rl; return true; }); } catch (x) { /* solta sozinha em 1 min */ }
  return nao('jira', r.erro, r.tokenInvalido ? { tokenInvalido: true } : {});
}
