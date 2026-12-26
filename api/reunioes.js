// Reclassificação de tickets de reunião (lista + movimentação num só endpoint, para
// caber no limite de Serverless Functions do plano Hobby da Vercel).
//
// GET  /api/reunioes?projeto=RDF        -> reuniões abertas + projetos-destino válidos
// GET  /api/reunioes?detalhe=RDF-12     -> detalhes de uma reunião (descrição + horas apontadas)
// GET  /api/reunioes?abertos=PROJ       -> tickets abertos de um projeto (para vincular)
// POST /api/reunioes { alvo, itens, ... } -> move (bulk move do Jira) com o token da pessoa
// POST /api/reunioes { taskId, ... }      -> consulta o andamento de um move
// POST /api/reunioes { vincular:1, ... }  -> vincula reunião a ticket de AMS (cria OU comenta,
//                                            worklog opcional) e EXCLUI a reunião — token da pessoa
// POST /api/reunioes { transf:'ler'|'conferir'|'destino'|…|'excluir' } -> 🔗 Transferir ticket com o histórico
//                                            inteiro, em etapas (api/_lib/transferir.js) — token da pessoa
import {
  cacheGet, cacheSetTTL, cacheClear, jiraBase, jiraSearchAll, json, configCompartilhada,
} from './_lib/util.js';
import { transferir } from './_lib/transferir.js';
import { convitesCancelaDe } from './apontar.js';   // 🚫 convites pendentes do ticket+dia viram recusados
import { identidade, sessaoDoPedido, credJira, idParaEscrever, respostaTokenInvalido } from './_lib/sessao.js';
import { comMarca, marcaToca, medeResposta, cacheLe, cacheGrava } from './_lib/marcas.js';   // 🏷 marcas de mudança entre instâncias
import {
  graphToken, uidOk, travasLer, travaReservar, travaConfirmar, travaLiberar, travaHoras, travaCancelar, travaDisponivel,
  alertasLer, alertasDispensar, achaTicketsReuniao, tituloBusca,
} from './_lib/agenda.js';
import { aghLancadas, aghMeus, aghDispensa, aghAoDesfazer } from './_lib/agendaHoras.js';   // ⏱ horas de reunião não realizada (R363)
// Reexportada para o 🌐 portal (api/_lib/portal.js), que a importava daqui antes de ela ir para api/_lib/agenda.js.
export { graphToken };

const RE_PROJ = /^[A-Za-z][A-Za-z0-9_]*$/;
const RE_ISSUE = /^[A-Za-z][A-Za-z0-9_]*-\d+$/;
const RE_REUNI = /reuni/i;
// Reuniões confirmadas como processo administrativo (label gravada pelo painel via
// /api/transicao {rotular}) saem da lista de reclassificação/vinculação.
const LABEL_ADM = 'processo-administrativo';

function authSvc() {
  const e = process.env.JIRA_EMAIL, t = process.env.JIRA_API_TOKEN;
  if (!e || !t) throw new Error('JIRA_EMAIL / JIRA_API_TOKEN não configurados');
  return 'Basic ' + Buffer.from(`${e}:${t}`).toString('base64');
}
function lerBody(req) {
  return new Promise((resolve) => {
    if (req.body !== undefined && req.body !== null) {
      if (typeof req.body === 'string') { try { return resolve(JSON.parse(req.body)); } catch (e) { return resolve({}); } }
      return resolve(req.body);
    }
    let d = '';
    req.on('data', (c) => { d += c; });
    req.on('end', () => { try { resolve(JSON.parse(d || '{}')); } catch (e) { resolve({}); } });
    req.on('error', () => resolve({}));
  });
}
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

async function projetosComTipos(base, headers) {
  const out = [];
  let startAt = 0;
  for (let p = 0; p < 12; p += 1) {
    const r = await fetch(`${base}/rest/api/3/project/search?expand=issueTypes&maxResults=50&startAt=${startAt}`, { headers });
    if (!r.ok) { const t = await r.text(); throw new Error(`Jira ${r.status}: ${t.slice(0, 200)}`); }
    const d = await r.json();
    (d.values || []).forEach((pr) => out.push(pr));
    if (d.isLast || (d.values || []).length === 0) break;
    startAt += 50;
  }
  return out;
}

// ------------------------- 📅 Agenda (Outlook / Graph) -------------------------
// POST /api/reunioes { agenda:1, email, token[, nocache] }
// Lê a agenda da PESSOA no Microsoft Graph com credenciais de APLICATIVO
// (client credentials): envs MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET —
// app do Entra ID com permissão de aplicativo Calendars.Read + consentimento
// do admin. Eventos cujo ORGANIZADOR está em AGENDA_OCULTAR (padrão
// diego@dexterityit.com.br) não aparecem.
//
// SEGURANÇA: como as credenciais do Graph enxergam o tenant inteiro, a rota SÓ
// entrega a agenda do PRÓPRIO chamador — exige o token de API do Jira da pessoa
// (mesmo mecanismo das escritas) e confere no /myself do Jira que o e-mail
// pedido é o dono do token. Validação cacheada 10 min por par e-mail+token.
function agendaDiaSP(offsetDias) {
  const d = new Date(Date.now() + offsetDias * 86400000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d);
}
// graphToken mora em api/_lib/agenda.js desde 2026-10-27 (o agendador do alerta de fim do dia também lê a agenda).
// Confere que a identidade do pedido é MESMO a dona da agenda: o par e-mail+token (via /myself do Jira, em cache de 10 min) OU a sessão do
// Hub (login com a Microsoft — o e-mail é o da sessão). O token nunca entra em cache — só um hash dele compõe a chave (em `identidade`).
// Devolve também QUEM é (accountId + nome): a 🔒 trava do ticket de reunião grava quem reservou/criou.
const RE_EMAIL_AG = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
function emailDoPedido(req, b) {
  const e = String((b && b.email) || '').trim().toLowerCase();
  if (e) return e;
  const ses = sessaoDoPedido(req);
  return ses ? String(ses.email || '').toLowerCase() : '';
}
const temIdentidade = (req, b) => !!(credJira(req, b) || sessaoDoPedido(req));
async function agendaDono(req, b, email) {
  const id = await identidade(req, { ...(b || {}), email }, {});
  if (!id.ok) return { ok: false, status: id.status || 401, erro: id.semCredencial ? 'Identifique-se (e-mail + token de API do Jira).' : 'Identificação inválida — confira o e-mail e o token de API do Jira (aba Apontar → identifique-se) ou entre com a Microsoft.' };
  const emailJira = String(id.emailJira || '').trim().toLowerCase();
  if (!emailJira || emailJira !== email) {
    return { ok: false, status: 403, erro: 'O e-mail pedido não corresponde ao dono do token — a agenda é pessoal.' };
  }
  return { ok: true, acc: String(id.accountId || ''), nome: String(id.nome || email) };
}
// Quem participa da reunião, para casar com os usuários do Jira e convidar a apontar (2026-11-24, a pedido do usuário:
// "os convites que estou mandando não estão entrando nas minhas horas apontadas"). Três defeitos da lista antiga
// (`attendees.slice(0, 20)`), vistos nos dados reais do dia 23/11:
//   1. o Graph NÃO lista o ORGANIZADOR entre os `attendees` — quem organizava a reunião ficava fora da lista: nem as
//      próprias horas (na agenda dele), nem o convite (na agenda dos colegas);
//   2. com mais de 20 convidados (reunião de cliente com 72 pessoas) o corte pegava os 20 primeiros da ordem do
//      Outlook — o time podia ficar inteiro de fora;
//   3. o mesmo endereço duas vezes ocupava duas vagas.
// Agora: organizador primeiro, depois os convidados do MESMO DOMÍNIO da caixa lida (o time, até 40), depois os demais
// até completar 20 (servem só para a contagem de externos na tela). Sem e-mail não entra.
const AGENDA_PESSOAS_TIME = 40;
const AGENDA_PESSOAS_MIN = 20;
export function agendaPessoas(e, email) {
  const dom = String(email || '').toLowerCase().split('@')[1] || '';
  const vistos = new Set(); const time = []; const fora = [];
  const add = (ea) => {
    const end = String((ea && ea.address) || '').trim().toLowerCase();
    if (!end || vistos.has(end)) return;
    vistos.add(end);
    ((dom && end.endsWith(`@${dom}`)) ? time : fora).push({ nome: String((ea && ea.name) || ''), email: end });
  };
  add(e && e.organizer && e.organizer.emailAddress);
  ((e && e.attendees) || []).filter((a) => a && a.type !== 'resource').forEach((a) => add(a.emailAddress));
  const doTime = time.slice(0, AGENDA_PESSOAS_TIME);
  return [...doTime, ...fora.slice(0, Math.max(0, AGENDA_PESSOAS_MIN - doTime.length))];
}
async function agenda(req, res, b) {
  const email = emailDoPedido(req, b);
  if (!RE_EMAIL_AG.test(email)) return json(res, 400, { erro: 'E-mail inválido.' });
  if (!temIdentidade(req, b)) return json(res, 401, { erro: 'Identifique-se (e-mail + token de API do Jira) para ver a SUA agenda.' });
  if (!process.env.MS_TENANT_ID || !process.env.MS_CLIENT_ID || !process.env.MS_CLIENT_SECRET) {
    return json(res, 200, { configurado: false,
      erro: 'Integração com o Outlook não configurada. Defina MS_TENANT_ID, MS_CLIENT_ID e MS_CLIENT_SECRET na Vercel (app do Entra ID com permissão de aplicativo Calendars.Read + consentimento do admin).' });
  }
  const dono = await agendaDono(req, b, email);
  if (!dono.ok) return json(res, dono.status, { erro: dono.erro });
  const ck = `agenda:${email}`;
  if (!(b && b.nocache)) { const c = cacheGet(ck); if (c) return json(res, 200, c); }

  const tok = await graphToken();
  // Desde a SEGUNDA da semana passada (2026-10-26, a pedido do usuário: "não está aparecendo eventos que ocorreram na
  // semana passada") — era só desde ontem. Na segunda, volta 7 dias; no domingo, 13. Até 14 dias à frente, como antes.
  const dowSP = new Date(`${agendaDiaSP(0)}T12:00:00-03:00`).getUTCDay();
  const de = agendaDiaSP(-(((dowSP + 6) % 7) + 7)); const ate = agendaDiaSP(14);
  const url = `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(email)}/calendarView`
    + `?startDateTime=${encodeURIComponent(`${de}T00:00:00-03:00`)}&endDateTime=${encodeURIComponent(`${ate}T23:59:59-03:00`)}`
    + '&$orderby=start/dateTime&$top=100&$select=id,iCalUId,subject,organizer,start,end,attendees,location,isCancelled,isAllDay,onlineMeeting,webLink,sensitivity,seriesMasterId,type';
  // Segue @odata.nextLink para agendas com mais de 100 eventos no período (teto de 10 páginas).
  const valores = [];
  let prox = url;
  for (let pag = 0; prox && pag < 10; pag++) {
    const r = await fetch(prox, { headers: { Authorization: `Bearer ${tok}`, Prefer: 'outlook.timezone="America/Sao_Paulo"', Accept: 'application/json' } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const msg = String((j.error && j.error.message) || `Graph ${r.status}`);
      return json(res, 200, { configurado: true, erro: `Falha ao ler a agenda de ${email}: ${msg.slice(0, 250)}` });
    }
    valores.push(...(j.value || []));
    prox = j['@odata.nextLink'] || '';
  }
  const ocultar = String(process.env.AGENDA_OCULTAR || 'diego@dexterityit.com.br')
    .toLowerCase().split(',').map((s) => s.trim()).filter(Boolean);
  const brutos = valores.filter((e) => !e.isCancelled);
  const orgDe = (e) => String((e.organizer && e.organizer.emailAddress && e.organizer.emailAddress.address) || '').toLowerCase();
  // AGENDA_OCULTAR corta o RUÍDO dos convites em massa na agenda dos OUTROS — mas
  // nunca na agenda do próprio organizador (senão as reuniões periódicas dele,
  // ex. a reunião diária, sumiriam da própria tela).
  const visiveis = brutos.filter((e) => orgDe(e) === email || !ocultar.includes(orgDe(e)));
  const eventos = visiveis.map((e) => ({
    id: e.id,
    // 🔒 a chave COMUM a todas as agendas (o `id` muda de convidado para convidado): é ela que trava o ticket da reunião
    uid: String(e.iCalUId || ''),
    titulo: e.subject || '(sem título)',
    inicio: String((e.start && e.start.dateTime) || '').slice(0, 16),
    fim: String((e.end && e.end.dateTime) || '').slice(0, 16),
    diaTodo: !!e.isAllDay,
    organizador: { nome: (e.organizer && e.organizer.emailAddress && e.organizer.emailAddress.name) || '', email: orgDe(e) },
    participantes: (e.attendees || []).filter((a) => a.type !== 'resource').length,
    // Quem foi convidado (para casar com os usuários do Jira e convidar a apontar).
    pessoas: agendaPessoas(e, email),
    privado: e.sensitivity === 'private' || e.sensitivity === 'confidential',
    local: (e.location && e.location.displayName) || '',
    link: (e.onlineMeeting && e.onlineMeeting.joinUrl) || e.webLink || '',
    meu: orgDe(e) === email,
    // Série recorrente: seriesMasterId agrupa TODAS as ocorrências da mesma
    // reunião periódica — é a chave das regras de criação automática.
    serie: String(e.seriesMasterId || ''),
    recorrente: e.type === 'occurrence' || e.type === 'exception' || !!e.seriesMasterId,
  }));
  return json(res, 200, cacheSetTTL(ck, {
    configurado: true, email, de, ate, eventos,
    nOcultos: brutos.length - visiveis.length, ocultarDe: ocultar,
    geradoEm: new Date().toISOString(),
  }, 5));
}

// Confere no Jira (conta de serviço) se JÁ EXISTE ticket para reuniões pendentes da
// Agenda — cobre tickets criados FORA do app. Resposta: { achados: { ["dia|título"]: {…} } }.
// POST { conferir:1, itens:[{titulo, dia}] }  (legado: titulos:[…], sem dia — frase no resumo, 90 dias)
// Procura no Jira o ticket DA MESMA REUNIÃO: mesmo resumo (com ou sem o prefixo "Reunião: ") e a
// MESMA DATA — o VENCIMENTO do ticket igual ao dia da reunião, exatamente. Pedido do usuário
// (2026-10-01 e 2026-10-02): "só sugira vincular quando existe um ticket com a mesma descrição
// para o mesmo dia; a data precisa ser exatamente a mesma". Antes a conferência era só por título
// (a ocorrência de hoje de uma recorrente casava com o ticket da semana passada) e depois aceitava
// também "criado no dia" (um ticket criado hoje para a reunião de amanhã casava com a de hoje).
// Ticket sem vencimento não casa. Devolve quem criou, para o modal sugerir o vínculo.
const RE_DIA_AG = /^\d{4}-\d{2}-\d{2}$/;
async function conferirTickets(req, res, b) {
  const porDia = Array.isArray(b.itens);
  const brutos = porDia
    ? b.itens.map((x) => ({ titulo: String((x && x.titulo) || ''), dia: String((x && x.dia) || '') })).filter((x) => x.titulo && RE_DIA_AG.test(x.dia)).slice(0, 8)
    : (Array.isArray(b.titulos) ? b.titulos.map((t) => ({ titulo: String(t || ''), dia: '' })).filter((x) => x.titulo).slice(0, 8) : []);
  const pares = [];
  const vistos = new Set();
  brutos.forEach(({ titulo, dia }) => {
    const q = tituloBusca(titulo);
    const chave = porDia ? `${dia}|${titulo}` : titulo;
    const dedup = `${dia}|${q.toLowerCase()}`;
    if (q.length >= 4 && !vistos.has(dedup)) { vistos.add(dedup); pares.push({ chave, q, dia }); }
  });
  if (!pares.length) return json(res, 200, { achados: {} });
  const ck = `agenda:conferir:${porDia ? 'd:' : ''}${pares.map((p) => `${p.dia}|${p.q}`).join('|')}`;
  if (!(b && b.nocache)) { const c = cacheGet(ck); if (c) return json(res, 200, c); }
  const achados = await achaTicketsReuniao(pares, porDia);   // o MESMO critério do alerta de fim do dia (api/_lib/agenda.js)
  return json(res, 200, cacheSetTTL(ck, { achados }, 5));
}

// ------------------------- 🔒 Trava do ticket de reunião (2026-10-27) -------------------------
// POST { agtrava:'ler'|'reservar'|'confirmar'|'liberar', email, token, … } — a lógica mora em api/_lib/agenda.js.
//   ler       { uids:[…] }                                  → { travas:{uid:{estado,k,por,em,vencida}} }
//   reservar  { uid, titulo, dia, org:{email,nome} }         → {ok,reservado,rotulo} | {ok:false, ja|criando}
//   confirmar { uid, k, titulo, dia, org }                   → {ok} | {ok:false, ja}   (ticket criado/vinculado)
//   liberar   { uid[, desvincular] }                         → {ok}  (criação falhou / ✂ desvincular)
//   horas     { uid, k[, soltar] }                           → {ok,marcado} | {ok:false, feito}  (⏱ as horas já saíram?)
//   cancelar  { uid, titulo, dia, org[, motivo][, hora] }            → {ok,cancelada,trava,convites} | {ok,ja} | {ok:false, criando}  (🚫 ESTA ocorrência não aconteceu)
//             { uid, desfazer:1 }                            → {ok,desfeita} | {ok,nada}   (qualquer pessoa identificada registra e desfaz; com a marca,
//                                                              reservar/confirmar/horas recusam com {cancelada, erro} — formato v2 no api/_lib/agenda.js)
//   lancadas  { uid[, hora][, dia][, avisar:1] }             → {ok, k, dia, dias, hora, cancelada, truncado, pessoas:[{acc,nome,eu,seg,n,avisado[,itens]}], total, aviso}
//                                                              | {ok:false, codigo, erro}   (⏱ quem tem horas no ticket da reunião naquele dia, lido na hora do
//                                                              Jira; `itens` só nos de quem pede; `avisar` = avisa uma vez quem tem horas — api/_lib/agendaHoras.js)
// Sempre com a identidade verificada no Jira (/myself): a trava grava QUEM reservou — o navegador não escolhe o nome.
async function agTrava(req, res, b) {
  const email = emailDoPedido(req, b);
  if (!RE_EMAIL_AG.test(email) || !temIdentidade(req, b)) return json(res, 401, { erro: 'Identifique-se (e-mail + token de API do Jira).' });
  const dono = await agendaDono(req, b, email);
  if (!dono.ok) return json(res, dono.status, { erro: dono.erro });
  const quem = { acc: dono.acc, nome: dono.nome };
  const acao = String(b.agtrava || '');
  if (acao === 'ler') {
    const uids = (Array.isArray(b.uids) ? b.uids : []).filter(uidOk).slice(0, 200);
    return json(res, 200, { ok: true, travas: await travasLer(uids), semTrava: !travaDisponivel(), eu: quem.acc });
  }
  const uid = String(b.uid || '');
  if (!uidOk(uid)) return json(res, 400, { erro: 'Reunião sem identificador do Outlook (iCalUId).' });
  const m = { uid, titulo: b.titulo, dia: b.dia, org: b.org || {} };
  if (acao === 'reservar') return json(res, 200, await travaReservar(m, quem));
  if (acao === 'confirmar') {
    const k = String(b.k || '').trim().toUpperCase();
    if (!RE_ISSUE.test(k)) return json(res, 400, { erro: 'Chave de ticket inválida.' });
    return json(res, 200, await travaConfirmar(m, k, quem, { migracao: !!b.migracao, tok: String(b.tok || '') }));
  }
  if (acao === 'cancelar') {   // 🚫 esta ocorrência não aconteceu (ou desfaz) — GitHub #266
    return json(res, 200, await travaCancelar(m, quem, { motivo: String(b.motivo || ''), desfazer: !!b.desfazer, hora: String(b.hora || '') }, {
      cancelaConvites: convitesCancelaDe, aoDesfazer: (x) => aghAoDesfazer({ ...x, host: (req.headers && req.headers.host) || '' }),
    }));
  }
  if (acao === 'lancadas') return json(res, 200, await aghLancadas({ uid, hora: String(b.hora || ''), dia: String(b.dia || ''), quem, avisar: !!b.avisar, host: (req.headers && req.headers.host) || '' }));
  if (acao === 'liberar') return json(res, 200, await travaLiberar(uid, quem, !!b.desvincular, String(b.tok || '')));
  if (acao === 'horas') {   // ⏱ marca (ou solta) "as horas desta reunião já saíram" — uma vez por reunião
    const k = String(b.k || '').trim().toUpperCase();
    if (!RE_ISSUE.test(k)) return json(res, 400, { erro: 'Chave de ticket inválida.' });
    return json(res, 200, await travaHoras(uid, k, quem, !!b.soltar, String(b.via || '')));
  }
  return json(res, 400, { erro: 'Ação de trava desconhecida.' });
}
// POST { agalertas:'ler'|'dispensar', email, token[, uid] } — ⏰ os alertas de fim do dia DESTA pessoa (organizador).
async function agAlertas(req, res, b) {
  const email = emailDoPedido(req, b);
  if (!RE_EMAIL_AG.test(email) || !temIdentidade(req, b)) return json(res, 401, { erro: 'Identifique-se (e-mail + token de API do Jira).' });
  const dono = await agendaDono(req, b, email);
  if (!dono.ok) return json(res, dono.status, { erro: dono.erro });
  if (b.agalertas === 'dispensar') {
    const uid = String(b.uid || '');
    if (!uidOk(uid)) return json(res, 400, { erro: 'Alerta inválido.' });
    return json(res, 200, await alertasDispensar(email, uid));
  }
  return json(res, 200, { ok: true, ...(await alertasLer(email, await configCompartilhada())) });
}

// POST { aghoras:'ler'|'dispensar', email, token[, uid] } — ⏱ as MINHAS horas de reunião não realizada (📥 Inbox): a decidir ou já estornadas.
//   ler → {ok, itens:[{uid,k,dia,dias,hora,titulo,por,em,st,seg,n,est:[…]}]} · dispensar ("Manter as horas" / ✕; `st` = o estado que a tela
//   mostrava) → {ok} | {ok:false, codigo:'mudou', item}
async function agHoras(req, res, b) {
  const email = emailDoPedido(req, b);
  if (!RE_EMAIL_AG.test(email) || !temIdentidade(req, b)) return json(res, 401, { erro: 'Identifique-se (e-mail + token de API do Jira).' });
  const dono = await agendaDono(req, b, email);
  if (!dono.ok) return json(res, dono.status, { erro: dono.erro });
  if (!travaDisponivel()) return json(res, 200, { ok: true, itens: [] });   // sem banco não existe aviso guardado
  if (b.aghoras === 'dispensar') {
    const uid = String(b.uid || '');
    if (!uidOk(uid)) return json(res, 400, { erro: 'Reunião inválida.' });
    return json(res, 200, await aghDispensa(dono.acc, uid, String(b.st || '')));
  }
  if (b.aghoras !== 'ler') return json(res, 400, { erro: 'Ação desconhecida.' });
  return json(res, 200, { ok: true, itens: await aghMeus(dono.acc) });
}

// --------------------------------- GET: listar ---------------------------------
async function listar(req, res) {
  const projeto = String((req.query && req.query.projeto) || 'RDF').trim().toUpperCase();
  if (!RE_PROJ.test(projeto)) return json(res, 400, { erro: 'Projeto inválido.' });
  const ck = `reunioes:${projeto}`;
  if (!(req.query && req.query.nocache === '1')) {
    const c = cacheGet(ck);
    if (c) return json(res, 200, c);
  }
  const base = jiraBase();
  const headers = { Authorization: authSvc(), Accept: 'application/json' };
  const projs = await projetosComTipos(base, headers);
  const src = projs.find((p) => p.key === projeto);
  if (!src) return json(res, 404, { erro: `Projeto ${projeto} não encontrado.` });

  const tiposReuni = (src.issueTypes || []).filter((t) => !t.subtask && RE_REUNI.test(t.name || ''));
  if (!tiposReuni.length) {
    return json(res, 200, cacheSetTTL(ck, {
      projeto, nome: src.name || projeto, tickets: [], alvos: [], tiposReuni: [],
      aviso: `O projeto ${projeto} não tem um tipo de issue de reunião.`,
    }, 5));
  }
  const idsTipo = tiposReuni.map((t) => t.id);
  const nomesTipo = new Set(tiposReuni.map((t) => (t.name || '').toLowerCase()));

  const { issues, truncado } = await jiraSearchAll({
    jql: `project = ${projeto} AND issuetype in (${idsTipo.join(',')}) AND statusCategory != Done AND (labels IS EMPTY OR labels != "${LABEL_ADM}") ORDER BY status ASC, created DESC`,
    fields: ['summary', 'status', 'issuetype'],
    pageSize: 100,
    maxPages: 5,
  });
  const tickets = issues.map((it) => {
    const f = it.fields || {};
    return {
      id: it.id, k: it.key, resumo: f.summary || '',
      status: (f.status && f.status.name) || '',
      tipo: (f.issuetype && f.issuetype.name) || '',
    };
  });

  const alvos = projs.filter((p) => p.key !== projeto).map((p) => {
    const tipos = {};
    (p.issueTypes || []).forEach((t) => {
      const n = (t.name || '').toLowerCase();
      if (nomesTipo.has(n)) tipos[n] = t.id;
    });
    return Object.keys(tipos).length ? { key: p.key, nome: p.name || p.key, tipos } : null;
  }).filter(Boolean).sort((a, b) => a.key.localeCompare(b.key));

  return json(res, 200, cacheSetTTL(ck, {
    projeto, nome: src.name || projeto, tickets, alvos,
    tiposReuni: tiposReuni.map((t) => ({ id: t.id, nome: t.name })), truncado,
  }, 5));
}

// --------------------------------- POST: mover ---------------------------------
async function statusTask(base, headers, taskId) {
  const r = await fetch(`${base}/rest/api/3/bulk/queue/${encodeURIComponent(taskId)}`, { headers });
  if (!r.ok) { const t = await r.text(); throw new Error(`status ${r.status}: ${t.slice(0, 200)}`); }
  return r.json();
}
async function keysDeIds(base, ids) {
  const map = {};
  let auth = null;
  try { auth = authSvc(); } catch (e) { auth = null; }
  if (!auth || !ids.length) return map;
  const headers = { Authorization: auth, Accept: 'application/json', 'Content-Type': 'application/json' };
  for (let i = 0; i < ids.length; i += 100) {
    const lote = ids.slice(i, i + 100);
    const r = await fetch(`${base}/rest/api/3/search/jql`, {
      method: 'POST', headers,
      body: JSON.stringify({ jql: `id in (${lote.join(',')})`, fields: ['summary'], maxResults: 100 }),
    });
    if (!r.ok) continue;
    const d = await r.json();
    (d.issues || []).forEach((it) => { map[String(it.id)] = { key: it.key, resumo: (it.fields && it.fields.summary) || '' }; });
  }
  return map;
}

async function mover(req, res) {
  const b = await lerBody(req);
  const id = await idParaEscrever(req, res, b, 'Identifique-se (e-mail + token de API) para mover.');
  if (!id) return;
  const base = jiraBase();
  const headers = { Authorization: id.auth, Accept: 'application/json' };

  let taskId = String(b.taskId || '').trim();

  if (!taskId) {
    const alvo = String(b.alvo || '').trim().toUpperCase();
    if (!RE_PROJ.test(alvo)) return json(res, 400, { erro: 'Projeto destino inválido.' });
    const itens = Array.isArray(b.itens) ? b.itens : [];
    if (!itens.length) return json(res, 400, { erro: 'Nenhum ticket selecionado.' });
    if (itens.length > 200) return json(res, 400, { erro: 'Máximo de 200 tickets por vez.' });

    const rp = await fetch(`${base}/rest/api/3/project/${encodeURIComponent(alvo)}`, { headers });
    if (rp.status === 401) return respostaTokenInvalido(res, 'Sem permissão — token inválido/expirado ou sem acesso ao projeto.');   // S5
    if (!rp.ok) { const t = await rp.text(); return json(res, 200, { ok: false, erro: `Destino ${alvo}: ${rp.status} ${t.slice(0, 150)}` }); }
    const pdata = await rp.json();
    const nomeParaId = {};
    (pdata.issueTypes || []).forEach((t) => { nomeParaId[(t.name || '').toLowerCase()] = t.id; });

    const grupos = {};
    const faltam = new Set();
    for (const it of itens) {
      const id = String((it && it.id) || '').trim();
      const tipoNome = String((it && it.tipo) || '').trim().toLowerCase();
      // Aceita id numérico OU chave do issue (ex.: RDF-123) — o bulk move do Jira aceita ambos.
      if (!/^\d+$/.test(id) && !RE_ISSUE.test(id)) return json(res, 400, { erro: 'Item inválido.' });
      const tId = nomeParaId[tipoNome];
      if (!tId) { faltam.add((it && it.tipo) || tipoNome); continue; }
      const chave = `${alvo},${tId}`;
      (grupos[chave] = grupos[chave] || []).push(id);
    }
    if (faltam.size) return json(res, 200, { ok: false, erro: `O projeto ${alvo} não tem o tipo: ${[...faltam].join(', ')}.` });

    const targetToSourcesMapping = {};
    Object.entries(grupos).forEach(([chave, ids]) => {
      targetToSourcesMapping[chave] = {
        inferClassificationDefaults: true,
        inferFieldDefaults: true,
        inferStatusDefaults: true,
        inferSubtaskTypeDefault: true,
        issueIdsOrKeys: ids,
      };
    });

    // 🏷 mover tickets muda as listas E o projeto das horas deles (o timesheet agrupa por projeto): toca as duas, em paralelo
    const r = await comMarca(['horas', 'listas'], fetch(`${base}/rest/api/3/bulk/issues/move`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ sendBulkNotification: false, targetToSourcesMapping }),
    }));
    if (r.status === 401) return respostaTokenInvalido(res, 'Sem permissão — precisa de "Mover itens" na origem e "Criar" no destino.');   // S5
    if (r.status === 403) {
      return json(res, 200, { ok: false, erro: 'Sem permissão — precisa de "Mover itens" na origem e "Criar" no destino.' });
    }
    const data = await r.json().catch(() => ({}));
    if (!r.ok || !data.taskId) {
      return json(res, 200, { ok: false, erro: `Jira ${r.status}: ${JSON.stringify(data).slice(0, 250)}` });
    }
    taskId = String(data.taskId);
  }

  let st = null;
  for (let i = 0; i < 10; i += 1) {
    st = await statusTask(base, headers, taskId);
    const s = (st.status || '').toUpperCase();
    if (s === 'COMPLETE' || s === 'FAILED' || s === 'CANCELLED') break;
    await delay(2500);
  }
  const s = (st && st.status || '').toUpperCase();
  if (s !== 'COMPLETE' && s !== 'FAILED' && s !== 'CANCELLED') {
    return json(res, 200, { ok: true, status: 'andamento', taskId, progresso: (st && st.progressPercent) || 0 });
  }
  if (s === 'FAILED' || s === 'CANCELLED') {
    return json(res, 200, { ok: false, status: s.toLowerCase(), taskId, erro: 'A movimentação não foi concluída no Jira.' });
  }

  const ids = (st.processedAccessibleIssues || []).map(String);
  const keys = await keysDeIds(base, ids);
  const movidos = ids.map((id) => ({ id, key: (keys[id] && keys[id].key) || id, resumo: (keys[id] && keys[id].resumo) || '' }));
  await marcaToca(['horas', 'listas']);   // a mudança acabou de valer (a marca do início pode ter ficado para trás: a fila do Jira demora)
  cacheClear('reunioes:'); cacheClear('atividade:'); cacheClear('venc:');
  return json(res, 200, {
    ok: true, status: 'completo', taskId, movidos,
    total: st.totalIssueCount || ids.length, invalidos: st.invalidOrInaccessibleIssueCount || 0,
  });
}

// ==================== Vincular reunião a ticket de AMS ====================
// ADF -> texto simples (parágrafos/bullets em linhas) e texto -> ADF.
function adfParaTexto(node) {
  if (!node || typeof node !== 'object') return '';
  if (node.type === 'text') return node.text || '';
  const filhos = (node.content || []).map(adfParaTexto);
  if (node.type === 'paragraph' || node.type === 'heading' || node.type === 'listItem') {
    return filhos.join('').trim() + '\n';
  }
  return filhos.join('');
}
function textoParaAdf(texto) {
  return {
    type: 'doc', version: 1,
    content: String(texto).split('\n').map((l) => ({ type: 'paragraph', content: l ? [{ type: 'text', text: l }] : [] })),
  };
}
const fmtH = (seg) => (Math.round((seg / 3600) * 10) / 10).toLocaleString('pt-BR') + 'h';
const fmtDataBR = (iso) => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');

// Carrega a reunião (issue + worklogs) e devolve um resumo pronto para virar descrição/comentário.
async function carregaReuniao(base, headers, key) {
  const r = await fetch(`${base}/rest/api/3/issue/${encodeURIComponent(key)}?fields=summary,description,created,reporter,status,issuetype`, { headers });
  if (r.status === 404) throw new Error(`Reunião ${key} não encontrada (ou sem permissão).`);
  if (r.status === 401) throw Object.assign(new Error('Sem permissão — token inválido/expirado ou sem acesso ao projeto.'), { status: 401 });   // S5
  if (!r.ok) { const t = await r.text(); throw new Error(`Jira ${r.status}: ${t.slice(0, 200)}`); }
  const it = await r.json();
  const f = it.fields || {};
  const rw = await fetch(`${base}/rest/api/3/issue/${encodeURIComponent(key)}/worklog?maxResults=100`, { headers });
  const wl = rw.ok ? await rw.json() : { worklogs: [] };
  const porPessoa = {};
  let totalSeg = 0;
  (wl.worklogs || []).forEach((w) => {
    const nome = (w.author && w.author.displayName) || '—';
    const s = Number(w.timeSpentSeconds) || 0;
    porPessoa[nome] = (porPessoa[nome] || 0) + s; totalSeg += s;
  });
  return {
    k: it.key, resumo: f.summary || '',
    desc: adfParaTexto(f.description).trim(),
    criado: (f.created || '').slice(0, 10),
    relator: (f.reporter && f.reporter.displayName) || '',
    tipo: (f.issuetype && f.issuetype.name) || '',
    status: (f.status && f.status.name) || '',
    horas: Object.entries(porPessoa).map(([nome, seg]) => ({ nome, seg })).sort((a, b) => b.seg - a.seg),
    totalSeg,
  };
}
// transferir=true muda o vocabulário: origem é um ticket qualquer (Gestão de
// Tickets → transferir), não uma reunião.
function textoDetalhes(m, transferir) {
  const linhas = [
    `${transferir ? 'Ticket transferido' : 'Reunião vinculada'}: ${m.k} — ${m.resumo}`,
    `Data: ${fmtDataBR(m.criado)}${m.relator ? ` · Relator: ${m.relator}` : ''}`,
  ];
  if (m.totalSeg > 0) {
    linhas.push(`Horas apontadas ${transferir ? 'no ticket original' : 'na reunião'}: ${fmtH(m.totalSeg)} (${m.horas.map((h) => `${h.nome} ${fmtH(h.seg)}`).join(' · ')})`);
  }
  if (m.desc) { linhas.push('', 'Descrição original:', m.desc); }
  linhas.push('', transferir
    ? '— Registrado pelo painel Insights (Gestão de Tickets — transferir ticket); o ticket original foi excluído.'
    : '— Registrado pelo painel Insights (Vincular Reuniões a Tickets de AMS); a reunião original foi excluída.');
  return linhas.join('\n');
}

// GET ?detalhe=KEY — detalhes da reunião (conta de serviço; leitura).
async function detalhe(req, res) {
  const key = String(req.query.detalhe || '').trim().toUpperCase();
  if (!RE_ISSUE.test(key)) return json(res, 400, { erro: 'Chave inválida.' });
  const base = jiraBase();
  const headers = { Authorization: authSvc(), Accept: 'application/json' };
  return json(res, 200, await carregaReuniao(base, headers, key));
}

// GET ?abertos=PROJ — tickets abertos do projeto destino (conta de serviço; cache curto).
async function abertos(req, res) {
  const projeto = String(req.query.abertos || '').trim().toUpperCase();
  if (!RE_PROJ.test(projeto)) return json(res, 400, { erro: 'Projeto inválido.' });
  const ck = `reuvinc:abertos:${projeto}`;
  const c = cacheGet(ck);
  if (c && !(req.query.nocache === '1')) return json(res, 200, c);
  // MESMA forma (e mesma chave de cache) que meusAbertos em api/criar.js escreve — quem chegar primeiro
  // serve o outro: por isso `cat` e `resp` vêm daqui também (o 🧾 Preciso criar meus tickets os mostra).
  const { issues, truncado } = await jiraSearchAll({
    jql: `project = ${projeto} AND statusCategory != Done ORDER BY updated DESC`,
    fields: ['summary', 'status', 'issuetype', 'assignee'], pageSize: 100, maxPages: 3,
  });
  const tickets = issues.map((it) => ({
    k: it.key, resumo: (it.fields && it.fields.summary) || '',
    status: (it.fields && it.fields.status && it.fields.status.name) || '',
    cat: (it.fields && it.fields.status && it.fields.status.statusCategory && it.fields.status.statusCategory.key) || '',
    tipo: (it.fields && it.fields.issuetype && it.fields.issuetype.name) || '',
    resp: (it.fields && it.fields.assignee && it.fields.assignee.displayName) || '',
  }));
  return json(res, 200, cacheSetTTL(ck, { projeto, tickets, truncado: !!truncado }, 3));
}

// GET ?vinc=1&escopo=meus|todos[&accountId=][&proj=] — 🔗 Vincular a tickets (2026-11-29, a pedido do usuário: "amplia essa opção
// para não somente os projetos do projeto tarefas avulsas, mas para todos os chamados"). Antes a aba listava só as REUNIÕES de UM
// projeto (`?projeto=`, padrão RDF — que segue servindo o 🔀 Reclassificar); agora: os chamados ABERTOS de TODOS os projetos e de
// QUALQUER tipo. Cada linha diz se é reunião (`reu`): a tela manda a reunião para o assistente de vincular e o resto para o
// 🔗 Transferir (que leva o histórico e as horas dos colegas como convite). Escopo: "meus" = responsável OU quem criou (o padrão
// da tela; o accountId vem do navegador, como nas outras leituras — o R291 fecha isso) · "todos" = de todo mundo. Teto de 500 (os
// atualizados mais recentemente primeiro, `truncado` avisa) — o filtro de projeto vai para a JQL para alcançar o resto. Conta de
// serviço; cache de 3 min por escopo + pessoa + projeto, conferindo a marca de `listas` (api/_lib/marcas.js).
const RE_ACC_V = /^[A-Za-z0-9:_-]{6,128}$/;
const VINC_MAX_PAGINAS = 5;   // × 100 = 500
async function vincAbertos(req, res) {
  const q = req.query || {};
  const escopo = q.escopo === 'todos' ? 'todos' : 'meus';
  const acc = String(q.accountId || '').trim();
  const proj = String(q.proj || '').trim().toUpperCase();
  if (escopo === 'meus' && !RE_ACC_V.test(acc)) return json(res, 400, { erro: 'Identifique-se para ver os seus chamados (ou escolha "Todos").' });
  if (proj && !RE_PROJ.test(proj)) return json(res, 400, { erro: 'Projeto inválido.' });
  const ctx = medeResposta(res, { tipo: 'listas' });
  const ck = `reuvinc:todos:${escopo}:${escopo === 'meus' ? acc : ''}:${proj}`;
  const cached = await cacheLe(ctx, ck, q.nocache === '1');
  if (cached) return json(res, 200, cached);
  const cond = ['statusCategory != Done', `(labels IS EMPTY OR labels != "${LABEL_ADM}")`];
  if (proj) cond.unshift(`project = ${proj}`);
  if (escopo === 'meus') cond.push(`(assignee = "${acc}" OR reporter = "${acc}")`);
  const { issues, truncado } = await jiraSearchAll({
    jql: `${cond.join(' AND ')} ORDER BY updated DESC`,
    fields: ['summary', 'status', 'issuetype', 'project', 'assignee'],
    pageSize: 100, maxPages: VINC_MAX_PAGINAS,
  });
  const tickets = issues.map((it) => {
    const f = it.fields || {};
    const tipo = (f.issuetype && f.issuetype.name) || '';
    return {
      id: it.id, k: it.key, resumo: f.summary || '',
      status: (f.status && f.status.name) || '',
      cat: (f.status && f.status.statusCategory && f.status.statusCategory.key) || '',
      tipo, reu: RE_REUNI.test(tipo), sub: !!(f.issuetype && f.issuetype.subtask),
      proj: (f.project && f.project.key) || String(it.key || '').split('-')[0],
      projNome: (f.project && f.project.name) || '',
      resp: (f.assignee && f.assignee.displayName) || '',
    };
  });
  return json(res, 200, await cacheGrava(ctx, ck, { escopo, proj, tickets, truncado: !!truncado, max: VINC_MAX_PAGINAS * 100 }, 3));
}

// POST { vincular:1 } — cria/comenta no destino, worklog opcional e EXCLUI a reunião.
async function vincular(req, res, b) {
  const id = await idParaEscrever(req, res, b, 'Identifique-se (e-mail + token de API).');
  if (!id) return;
  const transferir = !!b.transferir;          // origem é um ticket qualquer (Gestão), não uma reunião
  const reuniaoKey = String(b.reuniao || '').trim().toUpperCase();
  if (!RE_ISSUE.test(reuniaoKey)) return json(res, 400, { erro: transferir ? 'Ticket de origem inválido.' : 'Reunião inválida.' });
  const modo = b.modo === 'existente' ? 'existente' : 'criar';
  const horasSeg = Math.max(0, Math.round((Number(b.horas) || 0) * 3600));

  const base = jiraBase();
  const headers = { Authorization: id.auth, Accept: 'application/json', 'Content-Type': 'application/json' };

  // 1) Lê a origem com o token da pessoa (garante que ela enxerga/pode operar).
  let m;
  try { m = await carregaReuniao(base, headers, reuniaoKey); }
  catch (e) { if (e && e.status === 401) return respostaTokenInvalido(res, e.message); throw e; }
  const detalhes = textoDetalhes(m, transferir);

  let destinoKey = '';
  if (modo === 'criar') {
    const projeto = String(b.projeto || '').trim().toUpperCase();
    const tipoId = String(b.tipoId || '').trim();
    const resumo = String(b.resumo || '').trim().slice(0, 255)
      || (transferir ? String(m.resumo || reuniaoKey) : `Apoio funcional — ${m.resumo}`).slice(0, 255);
    if (!RE_PROJ.test(projeto)) return json(res, 400, { erro: 'Projeto destino inválido.' });
    if (!/^\d+$/.test(tipoId)) return json(res, 400, { erro: 'Tipo de ticket inválido.' });
    // 🏷 vincular cria/comenta o destino e EXCLUI a reunião (com as horas dela): toca `listas` e `horas`, em paralelo com a 1ª escrita
    const rc = await comMarca(['horas', 'listas'], fetch(`${base}/rest/api/3/issue`, {
      method: 'POST', headers,
      body: JSON.stringify({ fields: { project: { key: projeto }, issuetype: { id: tipoId }, summary: resumo, description: textoParaAdf(detalhes) } }),
    }));
    const dc = await rc.json().catch(() => ({}));
    if (rc.status === 401) return respostaTokenInvalido(res, 'Sem permissão para criar no projeto destino (token/perfil).');
    if (rc.status === 403) return json(res, 200, { ok: false, erro: 'Sem permissão para criar no projeto destino (token/perfil).' });
    if (!rc.ok || !dc.key) {
      const msgs = dc.errorMessages || (dc.errors && Object.values(dc.errors)) || [];
      return json(res, 200, { ok: false, erro: `Falha ao criar: ${(msgs.join(' ') || JSON.stringify(dc)).slice(0, 250)}` });
    }
    destinoKey = dc.key;
  } else {
    destinoKey = String(b.ticket || '').trim().toUpperCase();
    if (!RE_ISSUE.test(destinoKey)) return json(res, 400, { erro: 'Ticket destino inválido.' });
    const rc = await comMarca(['horas', 'listas'], fetch(`${base}/rest/api/3/issue/${encodeURIComponent(destinoKey)}/comment`, {
      method: 'POST', headers, body: JSON.stringify({ body: textoParaAdf(detalhes) }),
    }));
    if (rc.status === 401) return respostaTokenInvalido(res, 'Sem permissão para comentar no ticket destino.');
    if (rc.status === 403) return json(res, 200, { ok: false, erro: 'Sem permissão para comentar no ticket destino.' });
    if (!rc.ok) { const t = await rc.text(); return json(res, 200, { ok: false, erro: `Falha ao comentar: ${t.slice(0, 250)}` }); }
  }

  // 2) Worklog opcional (as horas da reunião morreriam com a exclusão).
  let worklogOk = null;
  if (b.worklog && horasSeg > 0) {
    const started = `${/^\d{4}-\d{2}-\d{2}$/.test(m.criado) ? m.criado : new Date().toISOString().slice(0, 10)}T12:00:00.000-0300`;
    const rw = await fetch(`${base}/rest/api/3/issue/${encodeURIComponent(destinoKey)}/worklog`, {
      method: 'POST', headers,
      body: JSON.stringify({ timeSpentSeconds: horasSeg, started, comment: textoParaAdf(`${transferir ? 'Transferido de' : 'Reunião'} ${m.k} — ${m.resumo}`) }),
    });
    worklogOk = rw.ok;
  }

  // 3) Exclui a reunião — só depois que o destino foi gravado com sucesso.
  const rd = await fetch(`${base}/rest/api/3/issue/${encodeURIComponent(reuniaoKey)}?deleteSubtasks=true`, { method: 'DELETE', headers });
  const excluida = rd.status === 204;

  cacheClear('reunioes:'); cacheClear('reuvinc:'); cacheClear('atividade:'); cacheClear('venc:');
  return json(res, 200, {
    ok: true, modo, destino: destinoKey, worklogOk, excluida,
    erro: excluida ? '' : `O destino foi gravado, mas a exclusão de ${reuniaoKey} falhou (Jira ${rd.status}) — provavelmente falta a permissão "Excluir itens". Exclua manualmente.`,
  });
}

// ---------------- ⏱ Duração REAL da reunião (Teams) ----------------
// POST /api/reunioes { presenca:1, email, token, joinUrl }
// Lê o relatório de presença do Teams (Graph): quanto CADA pessoa realmente
// ficou na chamada, em vez da duração agendada. Exige, além do Calendars.Read
// já usado pela agenda, a permissão de aplicativo OnlineMeetingArtifact.Read.All
// (+ política de acesso a onlineMeetings do tenant). Sem ela, a rota responde
// {ok:false, motivo:'permissao'} e o painel cai para a duração agendada — nunca
// quebra o fluxo de apontamento.
async function presenca(req, res, b) {
  const email = emailDoPedido(req, b);
  const joinUrl = String((b && b.joinUrl) || '').trim();
  if (!RE_EMAIL_AG.test(email)) return json(res, 400, { erro: 'E-mail inválido.' });
  if (!temIdentidade(req, b)) return json(res, 401, { erro: 'Identifique-se (e-mail + token de API do Jira).' });
  if (!/^https:\/\/teams\.microsoft\.com\//i.test(joinUrl)) {
    return json(res, 200, { ok: false, motivo: 'sem-link', erro: 'Esta reunião não tem link do Teams — a duração real só existe para reuniões do Teams.' });
  }
  if (!process.env.MS_TENANT_ID || !process.env.MS_CLIENT_ID || !process.env.MS_CLIENT_SECRET) {
    return json(res, 200, { ok: false, motivo: 'config', erro: 'Integração com o Microsoft Graph não configurada na Vercel.' });
  }
  const dono = await agendaDono(req, b, email);
  if (!dono.ok) return json(res, dono.status, { erro: dono.erro });

  const ck = `presenca:${email}:${joinUrl.slice(-40)}`;
  const cache = cacheGet(ck);
  if (cache && !(b && b.nocache)) return json(res, 200, cache);

  const tok = await graphToken();
  const hdr = { Authorization: `Bearer ${tok}`, Accept: 'application/json' };
  const permNeg = (r, j) => (r.status === 403 || r.status === 401)
    ? { ok: false, motivo: 'permissao',
        erro: 'O aplicativo do Graph ainda não tem permissão para ler o relatório de presença. Peça ao admin: permissão de APLICATIVO OnlineMeetingArtifact.Read.All (com consentimento) + política de acesso a onlineMeetings para este app.' }
    : { ok: false, motivo: 'graph', erro: `Graph ${r.status}: ${String((j.error && j.error.message) || '').slice(0, 200)}` };

  // 1) reunião online a partir do link de entrada
  const rM = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(email)}/onlineMeetings`
    + `?$filter=joinWebUrl%20eq%20'${encodeURIComponent(joinUrl).replace(/'/g, "%27")}'`, { headers: hdr });
  const jM = await rM.json().catch(() => ({}));
  if (!rM.ok) return json(res, 200, permNeg(rM, jM));
  const meeting = ((jM.value || [])[0]) || null;
  if (!meeting) return json(res, 200, { ok: false, motivo: 'sem-reuniao', erro: 'O Teams ainda não tem registro desta reunião (ela pode não ter acontecido ou o organizador é outro).' });

  // 2) relatório de presença mais recente da ocorrência
  const rR = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(email)}/onlineMeetings/${meeting.id}/attendanceReports?$top=5&$orderby=meetingEndDateTime%20desc`, { headers: hdr });
  const jR = await rR.json().catch(() => ({}));
  if (!rR.ok) return json(res, 200, permNeg(rR, jR));
  const rel = ((jR.value || [])[0]) || null;
  if (!rel) return json(res, 200, { ok: false, motivo: 'sem-relatorio', erro: 'A reunião ainda não gerou relatório de presença (sai alguns minutos depois do fim).' });

  // 3) registros por participante
  const rA = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(email)}/onlineMeetings/${meeting.id}/attendanceReports/${rel.id}/attendanceRecords?$top=100`, { headers: hdr });
  const jA = await rA.json().catch(() => ({}));
  if (!rA.ok) return json(res, 200, permNeg(rA, jA));
  const registros = (jA.value || []).map((x) => ({
    nome: String(x.identity && x.identity.displayName || '').slice(0, 80),
    email: String(x.emailAddress || '').toLowerCase(),
    seg: Math.max(0, Math.round(Number(x.totalAttendanceInSeconds) || 0)),
  })).filter((x) => x.seg > 0).sort((a2, b2) => b2.seg - a2.seg);
  const meu = registros.find((x) => x.email === email);
  const out = {
    ok: true,
    inicioReal: String(rel.meetingStartDateTime || ''),
    fimReal: String(rel.meetingEndDateTime || ''),
    // duração da REUNIÃO = maior permanência registrada (normalmente o organizador)
    duracaoSeg: registros.length ? registros[0].seg : 0,
    minhaSeg: meu ? meu.seg : 0,
    participantes: registros.slice(0, 30),
    total: registros.length,
  };
  return json(res, 200, cacheSetTTL(ck, out, 30));
}

export default async function handler(req, res) {
  try {
    if (req.method === 'POST') {
      const b = await lerBody(req);
      if (b.agenda) return await agenda(req, res, b);
      if (b.presenca) return await presenca(req, res, b);
      if (b.conferir) return await conferirTickets(req, res, b);
      if (b.agtrava) return await agTrava(req, res, b);
      if (b.agalertas) return await agAlertas(req, res, b);
      if (b.aghoras) return await agHoras(req, res, b);
      if (b.vincular) return await vincular(req, res, b);
      if (b.transf) return await transferir(req, res, b);
      // mover() relê o corpo; repassa o já lido para não consumir o stream duas vezes.
      req.body = b;
      return await mover(req, res);
    }
    // A agenda é pessoal: só via POST autenticado (e-mail + token da pessoa).
    if (req.query && req.query.agenda) return json(res, 405, { erro: 'Use POST com email e token para ver a sua agenda.' });
    if (req.query && req.query.detalhe) return await detalhe(req, res);
    if (req.query && req.query.abertos) return await abertos(req, res);
    if (req.query && req.query.vinc) return await vincAbertos(req, res);
    return await listar(req, res);
  } catch (err) {
    return json(res, 500, { erro: String(err && err.message ? err.message : err) });
  }
}
