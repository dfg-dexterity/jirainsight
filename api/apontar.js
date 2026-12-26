// /api/apontar — apontamento de horas (worklog) e convites de reunião em grupo.
//
// A API do Jira atribui o worklog sempre ao usuário autenticado, por isso cada
// pessoa usa o SEU e-mail + token de API (guardados só no navegador dela e
// repassados por requisição; nada é persistido aqui). O Clockwork lê os worklogs
// nativos do Jira, então o apontamento aparece nos relatórios também.
//
// Para reuniões que valem para várias pessoas existe o CONVITE: quem organizou
// dispara um convite (ticket + tempo + dia + pessoas); cada convidado confirma
// com 1 clique no painel e o worklog é criado com o token DELE. Os convites
// ficam na tabela `jirainsight_convites` do Supabase (mesmo projeto da config).
//
// Modo direto (opcional, desligado por padrão): com CLOCKWORK_ESCRITA=1 e
// CLOCKWORK_API_TOKEN configurados, o servidor TENTA criar o worklog dos
// convidados direto via API do Clockwork (que aceita autor explícito). Se o
// Clockwork recusar, o convite fica pendente normalmente (fallback automático).
//
// Rotas:
//   GET  ?convites=1&accountId=X                          -> convites pendentes da pessoa
//   POST { validar:true, email, token }                   -> confirma credenciais (GET /myself, em cache de 10 min)
//   POST { issue, segundos, inicio, hora?, comentario?, email, token } -> cria o worklog próprio
//          (hora = 'HH:MM' em São Paulo, opcional — o 📞 Call tracking manda o início real da ligação;
//           sem ela o worklog nasce às 09:00, como sempre)
//   POST { convidar:true, issue, segundos, inicio, hora?, comentario?, pessoas:[{accountId,nome,segundos?}],
//          avisarTeams?, email, token }                   -> cria convites (e aponta o do organizador)
//          (`segundos` geral = tempo da reunião e FALLBACK; `pessoas[i].segundos` é opcional — tempo daquela pessoa, 1 min–24 h,
//           validado por pessoa ANTES de qualquer escrita (400 com `pessoa`); ausente = o geral. Resposta: `porPessoa:true` e
//           `proprio.segundos` = o que foi lançado para quem pediu. Tela que convida manda os dois.)
//          (hora = 'HH:MM' da reunião: o worklog do organizador e, ao confirmar, o de cada convidado nascem nela;
//           a coluna `hora` de jirainsight_convites é opcional — sem ela tudo segue às 09:00 e a resposta diz horaGuardada:false)
//   POST { confirmarConvite:id, email, token }            -> confirma um convite (cria o worklog)
//   POST { recusarConvite:id, email, token }              -> recusa um convite
//   POST { estornar:{uid, itens:[{id, seg, hora[, dia]}]}, email, token } -> ⏱ APAGA os MEUS worklogs de uma reunião registrada como não
//          realizada (R363). `seg` e `hora` = o que a pessoa VIU na lista: diferente do que está no Jira = `mudou`, não apaga.
//          -> {ok:true, k, dia, feitos:[{id,dia,seg,ini,hora,com}], ja:[id], falhas:[{id,codigo,erro}], guardado[, desfeito]} | {ok:false, codigo, erro}
//          (o ÚNICO caminho do Hub que apaga worklog; a regra está no cabeçalho de api/_lib/agenda.js)
//   POST { relancar:{uid, id[, mesmo][, semVis]}, email, token } -> recria um estornado, da cópia guardada por 30 dias (api/_lib/agendaHoras.js)
//          -> {ok:true, worklogId, k, dia, hora, segundos} | {ok:false, codigo, erro[, igual]}   (`mesmo` = apesar de já haver um igual;
//          `semVis` = sem a restrição de quem vê, quando o Jira não a aceita de volta)
import { randomUUID } from 'node:crypto';
import { jiraBase, cacheClear, json, jiraUsuariosAtivos } from './_lib/util.js';
import { notificaPessoas } from './_lib/notifica.js';
import { identidade, sessaoDoPedido, credJira, respostaTokenInvalido } from './_lib/sessao.js';
import { comMarca, medeResposta } from './_lib/marcas.js';
import { semRespostaErro, semRespostaStatus } from './_lib/envio.js';
import { travaCrua, travaAvisados, travaDisponivel, uidOk } from './_lib/agenda.js';
import { aghWorklog, aghDias, aghGuardaCopia, aghRegistraEstorno, aghDesfeita, aghRelanca } from './_lib/agendaHoras.js';   // ⏱ horas de reunião não realizada (R363)

const RE_ISSUE = /^[A-Za-z][A-Za-z0-9_]*-\d+$/;
const RE_DATA = /^\d{4}-\d{2}-\d{2}$/;
const RE_HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const MIN_SEG = 60;            // 1 minuto
const MAX_SEG = 24 * 3600;     // 24 horas por lançamento
const MAX_PESSOAS = 100;       // por convite
const CONVITE_DIAS = 21;       // convites mais velhos que isso não aparecem mais
const CONVITE_PARALELO = 4;    // pessoas de um convite em voo ao mesmo tempo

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

// ---------------- Supabase (mesmo armazenamento da config compartilhada) ----------------
const TABELA = 'jirainsight_convites';
function sb() {
  const base = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const key = process.env.SUPABASE_ANON_KEY || '';
  if (!base || !key) return null;
  return { base, headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' } };
}
async function sbSelect(s, query) {
  const r = await fetch(`${s.base}/rest/v1/${TABELA}?${query}`, { headers: s.headers });
  if (!r.ok) throw new Error(`Supabase ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.json();
}
// 🕘 A coluna `hora` de jirainsight_convites pode NÃO existir ainda (supabase/migrations/20261207_convites_hora.sql é aplicada à mão):
// PostgREST responde 400 PGRST204 no insert e 42703 no select. O código então repete SEM a coluna e lembra por 10 min (depois tenta
// de novo — é assim que o servidor percebe o SQL aplicado).
const HORA_MEMO_MS = 10 * 60 * 1000;
// Só é "coluna ausente" com o CÓDIGO do PostgREST/Postgres E a palavra hora (um 23502/23514 que ecoa "1 hora extra" não arma o memo).
const RE_COLUNA_HORA = { test: (t) => /PGRST204|42703/.test(String(t)) && /\bhora\b/i.test(String(t)) };
let _semHoraAte = 0;
export function convitesHoraMemoZera() { _semHoraAte = 0; }
async function sbInsertConvites(s, rows, { ret = false } = {}) {
  const querHora = rows.some((r) => r && r.hora);
  const post = async (rs) => fetch(`${s.base}/rest/v1/${TABELA}`, {
    method: 'POST', headers: { ...s.headers, Prefer: ret ? 'return=representation' : 'return=minimal' }, body: JSON.stringify(rs),
  });
  const semHora = (rs) => rs.map((r) => { const o = { ...r }; delete o.hora; return o; });
  let r; let guardada = false;
  if (querHora && Date.now() < _semHoraAte) r = await post(semHora(rows));
  else {
    r = await post(rows);
    if (!r.ok && querHora) {
      const t = await r.text();
      if (!RE_COLUNA_HORA.test(t)) throw new Error(`Supabase ${r.status}: ${t.slice(0, 200)}`);
      _semHoraAte = Date.now() + HORA_MEMO_MS;
      r = await post(semHora(rows));
    } else guardada = querHora && r.ok;
  }
  if (!r.ok) throw new Error(`Supabase ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const lin = ret ? await r.json().catch(() => []) : [];
  return { rows: Array.isArray(lin) ? lin : [], horaGuardada: guardada };
}
async function sbUpdate(s, id, patch) {
  const r = await fetch(`${s.base}/rest/v1/${TABELA}?id=eq.${encodeURIComponent(id)}`, {
    method: 'PATCH', headers: { ...s.headers, Prefer: 'return=minimal' },
    body: JSON.stringify({ ...patch, updated_at: new Date().toISOString() }),
  });
  if (!r.ok) throw new Error(`Supabase ${r.status}: ${(await r.text()).slice(0, 200)}`);
}

// ---------------- Jira: worklog (a identidade mora em api/_lib/sessao.js) ----------------
async function criaWorklog(base, headers, { issue, segundos, inicio, comentario, hora, visibilidade }) {
  const corpo = {
    timeSpentSeconds: segundos,
    // 09:00 no fuso de São Paulo — o dia é o que importa para o timesheet. Quem sabe a hora
    // de verdade (a ligação do 📞 Call tracking) manda `hora` e o worklog nasce nela.
    started: `${inicio}T${RE_HORA.test(hora || '') ? hora : '09:00'}:00.000-0300`,
  };
  if (comentario) {
    corpo.comment = {
      type: 'doc',
      version: 1,
      content: [{ type: 'paragraph', content: [{ type: 'text', text: comentario }] }],
    };
  }
  if (visibilidade) corpo.visibility = visibilidade;   // só o ↩ relançar manda: a restrição de quem vê que o apontamento tinha
  // 🏷 a marca de `horas`+`listas` sai EM PARALELO com a escrita (api/_lib/marcas.js): a latência é a do Jira, não a soma.
  const r = await comMarca(['horas', 'listas'], fetch(`${base}/rest/api/3/issue/${encodeURIComponent(issue)}/worklog`, {
    method: 'POST', headers, body: JSON.stringify(corpo),
  }));
  if (r.status === 401 || r.status === 403) {
    // 401 = token vencido/revogado (o painel pede o token de novo e repete); 403 = sem permissão no projeto (segue como sempre)
    return { ok: false, erro: 'Sem permissão — token inválido/expirado ou sem acesso ao projeto.', ...(r.status === 401 ? { tokenInvalido: true } : {}) };
  }
  if (r.status === 404) {
    return { ok: false, erro: `Ticket ${issue} não encontrado (ou sem permissão de visualizar).` };
  }
  if (!r.ok) {
    return { ok: false, erro: `Jira ${r.status}: ${(await r.text()).slice(0, 300)}` };
  }
  const wl = await r.json();
  return { ok: true, worklogId: String(wl.id || '') };
}

// Modo direto via Clockwork (opt-in por env; payload melhor-esforço — se a API
// recusar, o convite segue pendente e o detalhe da recusa volta no diagnóstico).
async function clockworkDireto({ issue, segundos, inicio, comentario, accountId, hora }) {
  const token = process.env.CLOCKWORK_API_TOKEN || '';
  if (process.env.CLOCKWORK_ESCRITA !== '1' || !token) return null;
  try {
    const r = await comMarca(['horas', 'listas'], fetch('https://api.clockwork.report/v1/worklogs', {
      method: 'POST',
      headers: { Authorization: `Token ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        issue_key: issue,
        time_spent_seconds: segundos,
        started: `${inicio}T${RE_HORA.test(hora || '') ? hora : '09:00'}:00.000-0300`,
        comment: comentario || '',
        author: { accountId },
      }),
    }));
    if (r.ok) {
      const d = await r.json().catch(() => ({}));
      return { ok: true, worklogId: String(d.id || '') };
    }
    return { ok: false, erro: `Clockwork ${r.status}: ${(await r.text()).slice(0, 200)}` };
  } catch (e) {
    return { ok: false, erro: `Clockwork: ${String(e.message || e).slice(0, 200)}` };
  }
}

// Formata segundos como 1h30 / 2h / 45m (os avisos do Teams e do push usam a mesma régua).
export function fmtSeg(segundos) {
  const h = Math.floor(segundos / 3600), m = Math.round((segundos % 3600) / 60);
  return h && m ? `${h}h${String(m).padStart(2, '0')}` : (h ? `${h}h` : `${m}m`);
}

// Normaliza as pessoas de um convite: dedup por accountId (vale a 1ª), teto MAX_PESSOAS e o tempo de cada uma
// (`segundos` da pessoa quando vem; senão o geral). Tempo da pessoa fora de MIN_SEG..MAX_SEG = erro com o nome — o chamador
// recusa o pedido ANTES de escrever qualquer coisa. PURA.
export function convitePessoas(lista, segGeral) {
  const vistos = new Set();
  const pessoas = [];
  for (const p of (Array.isArray(lista) ? lista : [])) {
    const accountId = String((p && p.accountId) || '').trim();
    if (!accountId || accountId.length >= 200 || vistos.has(accountId)) continue;
    vistos.add(accountId);
    const nome = String((p && p.nome) || '').trim();
    const email = String((p && p.email) || '').trim().toLowerCase().slice(0, 200);
    let segundos = segGeral;
    const bruto = p ? p.segundos : undefined;
    if (bruto !== undefined && bruto !== null && bruto !== '') {
      const n = Math.round(Number(bruto));
      if (!Number.isFinite(n) || n < MIN_SEG || n > MAX_SEG) {
        return { erro: `Tempo inválido para ${nome || accountId} (mínimo 1m, máximo 24h).`, pessoa: accountId };
      }
      segundos = n;
    }
    pessoas.push({ accountId, nome, email, segundos });
  }
  if (!pessoas.length) return { erro: 'Selecione pelo menos uma pessoa.' };
  if (pessoas.length > MAX_PESSOAS) return { erro: `Máximo de ${MAX_PESSOAS} pessoas por convite.` };
  return { pessoas };
}

// Aviso no canal do Teams (mesmo webhook do ranking diário). Retorna o status para
// o organizador saber se foi enviado / não está configurado / falhou.
async function avisaTeams(req, { issue, resumo, inicio, convidados, criadoPor }) {
  const webhook = process.env.TEAMS_WEBHOOK_URL || '';
  if (!webhook) return 'nao-configurado';
  const iguais = convidados.every((c) => c.segundos === convidados[0].segundos);
  const tempo = iguais ? fmtSeg(convidados[0].segundos) : '';
  const lista = iguais ? convidados.map((c) => c.nome || c.accountId).join(', ')
    : convidados.map((c) => `${c.nome || c.accountId} (${fmtSeg(c.segundos)})`).join(', ');
  const dia = `${inicio.slice(8, 10)}/${inicio.slice(5, 7)}`;
  const painel = `https://${(req.headers && req.headers.host) || 'jirainsight.vercel.app'}/?v=apontar`;
  const cartao = {
    type: 'message',
    attachments: [{
      contentType: 'application/vnd.microsoft.card.adaptive',
      content: {
        $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
        type: 'AdaptiveCard', version: '1.4', msteams: { width: 'Full' },
        body: [
          { type: 'TextBlock', size: 'Medium', weight: 'Bolder', text: `👥 Apontamento de reunião — ${issue}` },
          { type: 'TextBlock', wrap: true, text: `**${criadoPor}** convidou a apontar ${iguais ? `**${tempo}** ` : ''}(${dia}) em **${issue}**${resumo ? ` — ${resumo}` : ''}.` },
          { type: 'TextBlock', wrap: true, isSubtle: true, text: `Convidados: ${lista}` },
          { type: 'TextBlock', wrap: true, text: `[Abrir o painel e confirmar com 1 clique](${painel})` },
        ],
      },
    }],
  };
  try {
    const r = await fetch(webhook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cartao) });
    if (r.status >= 200 && r.status < 300) return 'enviado';
    return `erro Teams ${r.status}: ${(await r.text()).slice(0, 150)}`;
  } catch (e) { return `erro Teams: ${String(e && e.message ? e.message : e).slice(0, 150)}`; }
}

// Aviso INDIVIDUAL no Teams (chat privado, em vez do canal): um POST por pessoa para o
// fluxo do Power Automate configurado em TEAMS_DM_WEBHOOK_URL, com o E-MAIL da pessoa no
// corpo — o fluxo envia a mensagem 1:1 via Flow bot ("Postar mensagem em um chat",
// destinatário = triggerBody()?['email']; a mensagem pode usar 'texto' ou o 'cartao'
// adaptativo). `mensagemDe(p)` devolve o corpo daquela pessoa ({titulo, texto, cartao, …}).
// Quem estiver sem e-mail é completado pelo cadastro do Jira (conta de serviço); se ainda
// faltar, fica de fora e a resposta informa. É o ÚNICO caminho de mensagem direta do
// painel: os convites de reunião (abaixo) e o 📊 relatório semanal (api/teams.js, a
// mensagem de cada gerente de projeto) passam por aqui — por isso é exportado.
// Devolve null quando TEAMS_DM_WEBHOOK_URL não está configurada (usa-se o canal).
export async function avisaTeamsDM(pendentes, mensagemDe) {
  const webhook = process.env.TEAMS_DM_WEBHOOK_URL || '';
  if (!webhook) return null;

  // Completa e-mails que faltarem pelo cadastro de usuários do Jira.
  if (pendentes.some((p) => !p.email)) {
    try {
      const ativos = await jiraUsuariosAtivos();
      pendentes.forEach((p) => {
        if (!p.email && ativos[p.accountId] && ativos[p.accountId].email) {
          p.email = String(ativos[p.accountId].email).toLowerCase();
        }
      });
    } catch (e) { /* segue com os e-mails que já vieram do painel */ }
  }

  const RE_EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
  let enviados = 0; const semEmail = []; const falhas = []; const falhasIds = []; const semRespostaIds = [];
  const enviaUm = async (p) => {
    if (!p.email || !RE_EMAIL.test(p.email)) { semEmail.push(p.nome || p.accountId); return; }
    const corpo = { email: p.email, nome: p.nome || '', ...(mensagemDe(p) || {}) };
    try {
      const r = await fetch(webhook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo), signal: AbortSignal.timeout(4500) });   // teto: o webhook lento não segura a resposta (o catch registra o abort)
      if (r.status >= 200 && r.status < 300) enviados += 1;
      else { falhas.push(`${p.nome || p.email}: HTTP ${r.status}`); if (p.accountId) { falhasIds.push(String(p.accountId)); if (semRespostaStatus(r.status)) semRespostaIds.push(String(p.accountId)); } }
    } catch (e) { falhas.push(`${p.nome || p.email}: ${String(e && e.message ? e.message : e).slice(0, 80)}`); if (p.accountId) { falhasIds.push(String(p.accountId)); if (semRespostaErro(e)) semRespostaIds.push(String(p.accountId)); } }
  };
  // 5 avisos por vez (eram um a um em série: uma reunião grande segurava a resposta por vários segundos)
  for (let i = 0; i < pendentes.length; i += 5) await Promise.allSettled(pendentes.slice(i, i + 5).map(enviaUm));
  // `falhasIds`: os accountIds sem confirmação de entrega. `semRespostaIds` ⊂ falhasIds: os que ficaram SEM RESPOSTA e podem ter recebido — quem repete envio
  // (cron) repete só falhasIds − semRespostaIds (api/_lib/envio.js).
  return { enviados, total: pendentes.length, semEmail, falhas: falhas.slice(0, 5), falhasIds, ...(semRespostaIds.length ? { semRespostaIds } : {}) };
}
// Convite de reunião no chat de cada convidado (o texto é o mesmo para todos, salvo o tempo, que é o de cada pessoa).
async function avisaTeamsIndividual(req, { issue, resumo, segundos, inicio, pendentes, criadoPor }) {
  const dia = `${inicio.slice(8, 10)}/${inicio.slice(5, 7)}`;
  const painel = `https://${(req.headers && req.headers.host) || 'jirainsight.vercel.app'}/?v=apontar`;
  const titulo = `👥 Convite de apontamento — ${issue}`;
  const tempoDe = (p) => fmtSeg((p && p.segundos) || segundos);   // cada pessoa recebe o tempo DELA
  // 🔔 Teams DM + Web Push (iPad) pelo ponto único; o push leva só "<quem> convidou você a apontar <tempo> em <ISSUE>" (sem o resumo do ticket).
  return notificaPessoas(pendentes, (p) => {
    const texto = `**${criadoPor}** convidou você a apontar **${tempoDe(p)}** (${dia}) na reunião **${issue}**${resumo ? ` — ${resumo}` : ''}.\n\n[Abrir o painel e confirmar com 1 clique](${painel})`;
    return {
    issue, titulo, texto,
    cartao: {
      type: 'message',
      attachments: [{
        contentType: 'application/vnd.microsoft.card.adaptive',
        content: {
          $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
          type: 'AdaptiveCard', version: '1.4',
          body: [
            { type: 'TextBlock', size: 'Medium', weight: 'Bolder', text: titulo },
            { type: 'TextBlock', wrap: true, text: texto },
          ],
        },
      }],
    },
  }; }, {
    tipo: 'convites',
    push: (p) => ({ titulo: '👥 Convite de apontamento', corpo: `${criadoPor} convidou você a apontar ${tempoDe(p)} em ${issue}`, url: '/?v=apontar', tag: `convite-${issue}` }),
  }).then((r) => r.teams);   // o chamador segue recebendo o retorno do avisaTeamsDM (null sem webhook)
}

// ---------------- GET: convites pendentes da pessoa ----------------
// 🤖 O SELECT dos pendentes é UM só: o GET do painel e o bot do Teams (api/_lib/botHoras.js) leem por aqui.
export async function convitesPendentesDe(accountId, { dias = CONVITE_DIAS } = {}) {
  const s = sb();
  if (!s) return null;
  const corte = new Date(Date.now() - dias * 86400000).toISOString();
  const monta = (campos) => new URLSearchParams({
    select: campos,
    account_id: `eq.${accountId}`,
    status: 'eq.pendente',
    created_at: `gte.${corte}`,
    order: 'created_at.desc',
    limit: '50',
  }).toString();
  const base = 'id,issue,resumo,segundos,inicio,comentario,criado_por,criado_por_nome,created_at';
  if (Date.now() < _semHoraAte) return sbSelect(s, monta(base));
  try { return await sbSelect(s, monta(`${base},hora`)); } catch (e) {
    if (!RE_COLUNA_HORA.test(String((e && e.message) || e))) throw e;
    _semHoraAte = Date.now() + HORA_MEMO_MS;
    return sbSelect(s, monta(base));
  }
}

// 🤖 Convite PARA SI MESMO criado pelo bot do Teams: a linha é a mesma de um convite de reunião, endereçada a quem pediu; a pessoa
// confirma com 1 clique no 📥 Inbox e o worklog sai no usuário DELA (token dela, trava do planejamento). O servidor nunca grava
// worklog por aqui e nunca guarda o token de ninguém.
export const CONVITE_ORIGEM_BOT = 'bot:teams';
export async function conviteProprio({ accountId, nome, issue, resumo, segundos, inicio, comentario, hora }) {
  const s = sb();
  if (!s) return { ok: false, erro: 'Sem a configuração compartilhada (Supabase) não consigo guardar o pedido.' };
  const k = String(issue || '').trim().toUpperCase();
  const seg = Math.round(Number(segundos) || 0);
  if (!accountId || !RE_ISSUE.test(k) || !(seg >= MIN_SEG && seg <= MAX_SEG) || !RE_DATA.test(String(inicio || ''))) return { ok: false, erro: 'Pedido inválido.' };
  const row = {
    grupo: randomUUID(), issue: k, resumo: String(resumo || '').slice(0, 300), segundos: seg, inicio: String(inicio),
    comentario: String(comentario || '').slice(0, 300), criado_por: CONVITE_ORIGEM_BOT, criado_por_nome: 'Bot do Teams',
    account_id: String(accountId), nome: String(nome || ''), status: 'pendente', worklog_id: '', erro: '',
    ...(RE_HORA.test(String(hora || '')) ? { hora: String(hora) } : {}),
  };
  let id = '';
  try {
    const ins = await sbInsertConvites(s, [row], { ret: true });
    id = String((ins.rows[0] && ins.rows[0].id) || '');
    if (!id) {   // o banco não devolveu a linha: busca pelo grupo (único) para o bot poder apontar o botão para ELA
      const achadas = await sbSelect(s, `grupo=eq.${encodeURIComponent(row.grupo)}&select=id&limit=1`).catch(() => []);
      id = String((achadas && achadas[0] && achadas[0].id) || '');
    }
  } catch (e) { return { ok: false, erro: String((e && e.message) || e).slice(0, 200) }; }
  return { ok: true, grupo: row.grupo, id };
}

// 🤖 "✕ Desistir" do cartão do bot (R117): recusa o pedido de horas que o BOT criou para a própria pessoa. Só mexe em convite da pessoa
// (account_id), criado pelo bot e ainda pendente (a escrita é condicional ao status: um "✓ Apontar" no mesmo instante vence).
// `ver` só lê. → { ok, estado:'pendente'|'cancelado'|'feito'|'nao', issue?, segundos?, inicio?, hora? } (ok:false = o banco não respondeu).
export async function conviteRecusaBot(id, accountId, { ver = false } = {}) {
  const s = sb();
  const cid = String(id || '').trim();
  if (!s) return { ok: false, estado: 'nao', erro: 'Sem a configuração compartilhada (Supabase).' };
  if (!/^[A-Za-z0-9-]{1,64}$/.test(cid) || !accountId) return { ok: true, estado: 'nao' };
  const le = async () => (await sbSelect(s, `id=eq.${encodeURIComponent(cid)}&select=id,issue,segundos,inicio,account_id,criado_por,status`))[0] || null;
  try {
    let cv = await le();
    if (!cv || cv.account_id !== String(accountId) || cv.criado_por !== CONVITE_ORIGEM_BOT) return { ok: true, estado: 'nao' };
    const info = { issue: cv.issue, segundos: cv.segundos, inicio: cv.inicio };
    if (cv.status === 'confirmado') return { ok: true, estado: 'feito', ...info };
    if (cv.status === 'recusado') return { ok: true, estado: 'cancelado', ...info };
    if (cv.status !== 'pendente') return { ok: true, estado: 'nao' };
    if (ver) return { ok: true, estado: 'pendente', ...info };
    const r = await fetch(`${s.base}/rest/v1/${TABELA}?id=eq.${encodeURIComponent(cid)}&status=eq.pendente`, {
      method: 'PATCH', headers: { ...s.headers, Prefer: 'return=representation' },
      body: JSON.stringify({ status: 'recusado', updated_at: new Date().toISOString() }),
    });
    if (!r.ok) throw new Error(`Supabase ${r.status}`);
    const lin = await r.json().catch(() => []);
    if (Array.isArray(lin) && lin.length) return { ok: true, estado: 'cancelado', ...info };
    cv = await le();   // perdeu a corrida: alguém confirmou ou recusou no meio
    return { ok: true, estado: cv && cv.status === 'confirmado' ? 'feito' : 'cancelado', ...info };
  } catch (e) { return { ok: false, estado: 'nao', erro: String((e && e.message) || e).slice(0, 200) }; }
}

// 🚫 Reunião que NÃO aconteceu (GitHub #266): os convites PENDENTES daquele ticket naquele dia viram recusados (a coluna `inicio` é
// AAAA-MM-DD, a mesma do pedido). Confirmados (worklog já lançado) nunca mudam. Nunca lança — falha vira {erro}.
// → {cancelados:n} | {cancelados:0, erro}
export async function convitesCancelaDe({ issue, inicio, titulo }) {
  const s = sb();
  const k = String(issue || '').trim().toUpperCase();
  if (!s) return { cancelados: 0, erro: 'Sem a configuração compartilhada (Supabase).' };
  if (!RE_ISSUE.test(k) || !RE_DATA.test(String(inicio || ''))) return { cancelados: 0, erro: 'Pedido inválido.' };
  // O MESMO texto que o 📝 (agConfirma) e a automação (agAutoHoras) gravam: `Reunião: ${título}`.slice(0,200). Convite avulso (📨) do mesmo
  // ticket e dia, de outra reunião, e o pedido do bot do Teams ("aponte…") não são desta reunião e ficam como estão.
  if (!String(titulo || '').trim()) return { cancelados: 0 };   // aparado só para testar vazio: o texto gravado pelo navegador NÃO é aparado
  const coment = `Reunião: ${String(titulo)}`.slice(0, 200);
  try {
    const r = await fetch(`${s.base}/rest/v1/${TABELA}?issue=eq.${encodeURIComponent(k)}&inicio=eq.${encodeURIComponent(String(inicio))}&status=eq.pendente&comentario=eq.${encodeURIComponent(coment)}&criado_por=neq.${encodeURIComponent(CONVITE_ORIGEM_BOT)}`, {
      method: 'PATCH', headers: { ...s.headers, Prefer: 'return=representation' },
      body: JSON.stringify({ status: 'recusado', erro: 'reunião não realizada', updated_at: new Date().toISOString() }),
    });
    if (!r.ok) throw new Error(`Supabase ${r.status}: ${(await r.text().catch(() => '')).slice(0, 160)}`);
    const lin = await r.json().catch(() => []);
    return { cancelados: Array.isArray(lin) ? lin.length : 0 };
  } catch (e) { return { cancelados: 0, erro: String((e && e.message) || e).slice(0, 200) }; }
}

async function listarConvites(req, res) {
  const accountId = String((req.query && req.query.accountId) || '').trim();
  if (!accountId) return json(res, 400, { erro: 'Informe o accountId.' });
  const rows = await convitesPendentesDe(accountId);
  if (rows === null) return json(res, 200, { ok: true, convites: [], configurado: false });
  return json(res, 200, {
    ok: true,
    configurado: true,
    convites: rows.map((r) => ({
      id: r.id, issue: r.issue, resumo: r.resumo || '', segundos: r.segundos,
      inicio: r.inicio, hora: r.hora || '', comentario: r.comentario || '',
      criadoPor: r.criado_por_nome || '', criadoEm: r.created_at,
      origem: r.criado_por === CONVITE_ORIGEM_BOT ? 'bot' : '',
    })),
  });
}

// ---------------- POST { convidar }: cria convites do grupo ----------------
async function criarConvites(req, res, b, base, headers, me) {
  const s = sb();
  if (!s) return json(res, 200, { ok: false, erro: 'Convites exigem a configuração compartilhada (Supabase) — fale com quem administra o painel.' });

  const issue = String(b.issue || '').trim().toUpperCase();
  const segundos = Math.round(Number(b.segundos) || 0);
  const inicio = String(b.inicio || '').trim();
  const comentario = String(b.comentario || '').trim();
  const hora = String(b.hora || '').trim();
  if (!RE_ISSUE.test(issue)) return json(res, 400, { erro: 'Ticket inválido.' });
  if (!(segundos >= MIN_SEG && segundos <= MAX_SEG)) {
    return json(res, 400, { erro: 'Tempo inválido (mínimo 1m, máximo 24h por lançamento).' });
  }
  if (!RE_DATA.test(inicio)) return json(res, 400, { erro: 'Data inválida.' });
  if (hora && !RE_HORA.test(hora)) return json(res, 400, { erro: 'Hora inválida (use HH:MM).' });

  // Pessoas: dedup por accountId, até MAX_PESSOAS, cada uma com o SEU tempo (email = para o aviso individual no Teams).
  // Validado por pessoa ANTES de qualquer chamada ao Jira/Supabase — nada sai pela metade.
  const pp = convitePessoas(b.pessoas, segundos);
  if (pp.erro) return json(res, 400, { erro: pp.erro, ...(pp.pessoa ? { pessoa: pp.pessoa } : {}) });
  const pessoas = pp.pessoas;

  // Confere o ticket (com o token do organizador) e pega o resumo para o convite.
  const ri = await fetch(`${base}/rest/api/3/issue/${encodeURIComponent(issue)}?fields=summary`, { headers });
  if (ri.status === 404) return json(res, 200, { ok: false, erro: `Ticket ${issue} não encontrado (ou sem permissão de visualizar).` });
  if (ri.status === 401) return respostaTokenInvalido(res, `Jira 401: ${(await ri.text()).slice(0, 200)}`);
  if (!ri.ok) return json(res, 200, { ok: false, erro: `Jira ${ri.status}: ${(await ri.text()).slice(0, 200)}` });
  const resumo = (((await ri.json()).fields || {}).summary || '').slice(0, 300);

  const grupo = randomUUID();
  const comum = {
    grupo, issue, resumo, inicio, comentario,
    criado_por: me.accountId, criado_por_nome: me.nome || me.email,
    ...(hora ? { hora } : {}),
  };

  // 🚀 pessoas EM PARALELO (no máximo 4 em voo; eram uma a uma em série) — a ORDEM das linhas, dos pendentes e do primeiro erro
  // do Clockwork é a do pedido: cada pessoa devolve o seu resultado e a junção abaixo é sequencial.
  const trata = async (p) => {
    const row = { ...comum, segundos: p.segundos, account_id: p.accountId, nome: p.nome, status: 'pendente', worklog_id: '', erro: '' };
    if (p.accountId === me.accountId) {
      // O organizador aponta o dele na hora, com o próprio token.
      const proprio = await criaWorklog(base, headers, { issue, segundos: p.segundos, inicio, comentario, hora });
      if (proprio.ok) { row.status = 'confirmado'; row.worklog_id = proprio.worklogId; }
      else row.erro = proprio.erro.slice(0, 300);
      return { row, proprio };
    }
    const d = await clockworkDireto({ issue, segundos: p.segundos, inicio, comentario, accountId: p.accountId, hora });
    let direto = false; let erroDir = '';
    if (d && d.ok) { row.status = 'direto'; row.worklog_id = d.worklogId; direto = true; }
    else if (d && !d.ok) { row.erro = d.erro.slice(0, 300); erroDir = d.erro; }
    return { row, direto, erroDir, pendente: row.status === 'pendente' ? { accountId: p.accountId, nome: p.nome, email: p.email, segundos: p.segundos } : null };
  };
  const resultados = new Array(pessoas.length);
  let proximo = 0;
  const trabalhador = async () => { while (proximo < pessoas.length) { const i = proximo; proximo += 1; resultados[i] = await trata(pessoas[i]); } };
  await Promise.all(Array.from({ length: Math.min(CONVITE_PARALELO, pessoas.length) }, trabalhador));

  let proprio = null;        // resultado do apontamento do organizador
  let proprioSeg = 0;        // tempo lançado para o organizador (o da linha DELE)
  let diretos = 0;           // worklogs criados via Clockwork (modo direto)
  let erroDireto = '';       // primeira recusa do Clockwork (diagnóstico)
  const rows = [];
  const pendentes = [];        // {accountId, nome, email, segundos} — quem precisa ser avisado (segundos = o tempo DA PESSOA)
  for (const x of resultados) {
    rows.push(x.row);
    if (x.proprio) { proprio = x.proprio; proprioSeg = x.row.segundos; }
    if (x.direto) diretos += 1;
    if (x.erroDir && !erroDireto) erroDireto = x.erroDir;
    if (x.pendente) pendentes.push(x.pendente);
  }

  // Aviso no Teams: com TEAMS_DM_WEBHOOK_URL configurada, cada convidado recebe uma
  // MENSAGEM INDIVIDUAL (chat privado) — nada vai para o canal compartilhado. Sem
  // ela, mantém o aviso único no canal (TEAMS_WEBHOOK_URL). Se NINGUÉM puder receber
  // individualmente (sem e-mail/falhas), o aviso cai para o canal para não se perder.
  let teams = 'nao-tentado';
  let teamsInfo = null;
  const avisaTudo = async () => {
    if (b.avisarTeams === false) { teams = 'desligado'; return; }
    if (!pendentes.length) return;
    const criadoPor = me.nome || me.email;
    teamsInfo = await avisaTeamsIndividual(req, { issue, resumo, segundos, inicio, pendentes, criadoPor });
    if (teamsInfo) {
      teams = `individual:${teamsInfo.enviados}/${teamsInfo.total}`;
      if (!teamsInfo.enviados) {
        teamsInfo.fallbackCanal = await avisaTeams(req, { issue, resumo, inicio, convidados: pendentes, criadoPor });
      }
    } else {
      teams = await avisaTeams(req, { issue, resumo, inicio, convidados: pendentes, criadoPor });
    }
  };
  // O insert no Supabase e o aviso no Teams andam JUNTOS (o aviso era esperado DEPOIS do insert: somava os dois). Se o insert
  // falha, o erro é o de sempre (500 com a mensagem do Supabase) — o aviso, que já saiu, só deixa o convidado sem o que confirmar
  // até o organizador repetir (mesmo teto de 4,5 s por webhook).
  const [ins, tm] = await Promise.allSettled([sbInsertConvites(s, rows), avisaTudo()]);
  if ((proprio && proprio.ok) || diretos) { cacheClear('tempo:'); cacheClear('venc:'); }
  if (ins.status === 'rejected') throw ins.reason;
  if (tm.status === 'rejected') throw tm.reason;

  return json(res, 200, {
    ok: true,
    grupo,
    ...(hora ? { horaGuardada: !!ins.value.horaGuardada } : {}),
    issue,
    total: pessoas.length,
    pendentes: pendentes.length,
    diretos,
    teams,
    ...(teamsInfo ? { teamsInfo } : {}),
    porPessoa: true,
    proprio: proprio ? { ok: proprio.ok, erro: proprio.ok ? '' : proprio.erro, segundos: proprioSeg } : null,
    ...(erroDireto ? { erroDireto } : {}),
  });
}

// ---------------- POST { confirmarConvite | recusarConvite } ----------------
async function respondeConvite(req, res, b, base, headers, me) {
  const s = sb();
  if (!s) return json(res, 200, { ok: false, erro: 'Convites exigem a configuração compartilhada (Supabase).' });
  const id = String(b.confirmarConvite || b.recusarConvite || '').trim();
  const confirmar = !!b.confirmarConvite;
  if (!id) return json(res, 400, { erro: 'Convite inválido.' });

  const rows = await sbSelect(s, `id=eq.${encodeURIComponent(id)}&select=*`);
  const cv = rows && rows[0];
  if (!cv) return json(res, 200, { ok: false, erro: 'Convite não encontrado.' });
  if (cv.account_id !== me.accountId) return json(res, 200, { ok: false, erro: 'Este convite é de outra pessoa.' });
  if (cv.status !== 'pendente') return json(res, 200, { ok: true, ja: true, status: cv.status });

  if (!confirmar) {
    await sbUpdate(s, id, { status: 'recusado' });
    return json(res, 200, { ok: true, status: 'recusado' });
  }

  const wl = await criaWorklog(base, headers, {
    issue: cv.issue, segundos: cv.segundos, inicio: cv.inicio, comentario: cv.comentario || '', hora: cv.hora || '',
  });
  if (!wl.ok) {
    if (wl.tokenInvalido) return respostaTokenInvalido(res, wl.erro);   // token vencido: o convite segue pendente, sem marcar erro
    await sbUpdate(s, id, { erro: wl.erro.slice(0, 300) });
    return json(res, 200, { ok: false, erro: wl.erro });
  }
  await sbUpdate(s, id, { status: 'confirmado', worklog_id: wl.worklogId, erro: '' });
  cacheClear('tempo:');
  cacheClear('venc:');
  return json(res, 200, { ok: true, status: 'confirmado', issue: cv.issue, segundos: cv.segundos, inicio: cv.inicio });
}

// ---------------- POST { estornar | relancar }: ⏱ horas de reunião não realizada (R363) ----------------
const ESTORNO_MAX = 20;             // worklogs por pedido
const ESTORNO_ORC_MS = 20 * 1000;   // depois disto não começa outro (a função tem 60 s)
const ESTORNO_PRAZO_MS = 10 * 1000; // cada chamada ao Jira
// Uma chamada ao Jira que nunca lança: status 0 = sem resposta (rede ou prazo).
async function jiraPede(url, headers, metodo = 'GET') {
  try {
    const r = await fetch(url, { method: metodo, headers, signal: AbortSignal.timeout(ESTORNO_PRAZO_MS) });
    const texto = await r.text();
    let corpo = null; try { corpo = JSON.parse(texto); } catch (e) { /* 204, 401 e páginas de erro não são JSON */ }
    return { status: r.status, corpo, texto };
  } catch (e) { return { status: 0, corpo: null, texto: '' }; }
}
// Por que o Jira recusou apagar: falta de permissão ou uma regra do ticket (ex.: status em que o fluxo não deixa editar).
function recusaDoJira(r) {
  const c = r.corpo || {}; const msg = [...(Array.isArray(c.errorMessages) ? c.errorMessages : []), ...Object.values(c.errors && typeof c.errors === 'object' ? c.errors : {})].map(String).join(' ') || String(r.texto || '');
  const fluxo = /edit[aá]vel|editable|workflow/i.test(msg);
  return { codigo: !fluxo && (r.status === 403 || /permiss/i.test(msg)) ? 'permissao' : 'recusa', erro: `Jira ${r.status}: ${msg.slice(0, 300)}` };
}
// O worklog é mesmo do ticket? (o `issueId` dele é o id do ticket da trava; sem esse campo, o endereço `self` diz)
const doTicket = (w, issueId) => !!(w && issueId) && (w.issueId != null ? String(w.issueId) === issueId : new RegExp(`/issue/${issueId}/worklog/`).test(String(w.self || '')));

async function estornaHoras(res, { uid, itens }, base, headers, me) {
  const t0 = Date.now();
  const nao = (codigo, erro, extra) => json(res, 200, { ok: false, codigo, erro, ...extra });
  const NAO_VALE = 'O registro de que esta reunião não aconteceu foi desfeito — nada mais foi apagado.';
  const leTrava = async () => { try { return ((await travaCrua(uid)) || {}).data || {}; } catch (e) { return { falhou: true }; } };
  const trava = await leTrava();
  if (trava.falhou) return nao('banco', 'Não consegui conferir o registro desta reunião — nada foi apagado. Tente de novo.');
  if (!trava.canc) return nao('nao-cancelada', 'Só dá para estornar por aqui enquanto a reunião está registrada como não realizada.');
  if (trava.estado !== 'ok' || !trava.k || !RE_DATA.test(trava.dia || '')) return nao('sem-ticket', 'Esta reunião não tem ticket ligado.');
  const { k } = trava; const dias = aghDias(trava); const doIssue = `${base}/rest/api/3/issue/${encodeURIComponent(k)}`;
  const ti = await jiraPede(`${doIssue}?fields=summary`, headers);
  if (ti.status === 401) return respostaTokenInvalido(res);
  const issueId = String((ti.corpo && ti.corpo.id) || '');
  if (ti.status !== 200 || !issueId) return nao('jira', ti.status === 404 ? `Ticket ${k} não encontrado (ou sem permissão de visualizar).` : `Não consegui abrir o ticket ${k} no Jira — nada foi apagado. Tente de novo.`);

  const feitos = []; const ja = []; const falhas = []; const recusados = [];
  let parou = false; let avisada = [trava.est, trava.canc.av && trava.canc.av.accs].every((l) => Array.isArray(l) && l.includes(me.accountId));
  const falhou = (id, codigo, erro, para) => { falhas.push({ id, codigo, erro }); if (para) parou = true; };
  for (const visto of itens) {   // em série: cada um é conferido imediatamente antes de ser apagado
    const { id } = visto;
    if (parou || Date.now() - t0 > ESTORNO_ORC_MS) { falhou(id, 'nao-tentado', 'Não chegou a ser tentado — atualize a lista e estorne o que faltou.'); continue; }
    const urlWl = `${doIssue}/worklog/${id}`;
    const g = await jiraPede(urlWl, headers);
    if (g.status === 401) {
      if (!feitos.length) return respostaTokenInvalido(res);   // nada foi apagado neste pedido: o painel pede o token e repete
      falhou(id, 'token', 'O Jira deixou de aceitar o seu token no meio.', true); continue;
    }
    if (g.status === 404) { ja.push(id); continue; }
    if (g.status === 403) { falhou(id, 'permissao', recusaDoJira(g).erro); continue; }
    if (g.status !== 200) { falhou(id, 'jira', 'O Jira não respondeu ao conferir este apontamento — ele não foi apagado.', true); continue; }
    const w = aghWorklog(g.corpo);
    if (w.id !== id || !doTicket(g.corpo, issueId)) { falhou(id, 'outro-ticket', `Este apontamento não é do ticket ${k}.`); continue; }
    if (!w.acc || w.acc !== me.accountId) { falhou(id, 'nao-e-seu', 'Este apontamento é de outra pessoa.'); continue; }
    if (!dias.includes(w.dia)) { falhou(id, 'outro-dia', 'Este apontamento não é do dia da reunião.'); continue; }
    if (w.seg !== visto.seg || w.hora !== visto.hora || (visto.dia && w.dia !== visto.dia)) { falhou(id, 'mudou', `Este apontamento mudou no Jira depois da lista: agora é ${w.hora}, ${fmtSeg(w.seg)}. Não foi apagado.`); continue; }
    // A cópia vem ANTES do DELETE: sem ela guardada, não apaga.
    try { await aghGuardaCopia(me.accountId, uid, trava, w); } catch (e) { falhou(id, 'banco', 'Não consegui guardar a cópia para relançar — este não foi apagado.', true); continue; }
    if (!avisada) { avisada = true; try { await travaAvisados(uid, [me.accountId], { estornou: true }); } catch (e) { /* só serve para avisar esta pessoa se o registro for desfeito */ } }
    // O registro é relido por ÚLTIMO, colado no DELETE: desfeito nesse meio-tempo = não apaga.
    const agora = await leTrava(); const vale = !agora.falhou && agora.canc && agora.estado === 'ok' && agora.k === k && aghDias(agora).includes(w.dia);
    if (!vale) { recusados.push(id); falhou(id, agora.falhou ? 'banco' : 'nao-cancelada', agora.falhou ? 'Não consegui conferir o registro da reunião — este não foi apagado.' : NAO_VALE, true); continue; }
    const d = await comMarca(['horas', 'listas'], jiraPede(`${urlWl}?adjustEstimate=leave&notifyUsers=false`, headers, 'DELETE'));
    const copia = { id, dia: w.dia, seg: w.seg, ini: w.ini, hora: w.hora, com: w.com };
    if (d.status >= 200 && d.status < 300) feitos.push(copia);
    else if (d.status === 404) ja.push(id);   // outro aparelho apagou entre a conferência e o DELETE
    else if (d.status === 0 || d.status >= 500) {
      if ((await jiraPede(urlWl, headers)).status === 404) { feitos.push(copia); parou = true; }   // apagou, só não respondeu
      else falhou(id, 'incerto', 'O Jira não respondeu — não sei se este foi apagado.', true);
    } else {
      recusados.push(id);
      if (d.status === 401) {
        if (!feitos.length) { await aghRegistraEstorno(me.accountId, uid, { recusados }).catch(() => {}); return respostaTokenInvalido(res); }
        falhou(id, 'token', 'O Jira deixou de aceitar o seu token no meio.', true);
      } else if (d.status === 429) falhou(id, 'jira', 'O Jira pediu para esperar — este não foi apagado; tente de novo em instantes.', true);
      else { const m = recusaDoJira(d); falhou(id, m.codigo, m.erro); }
    }
  }
  if (feitos.length || falhas.some((f) => f.codigo === 'incerto')) { cacheClear('tempo:'); cacheClear('venc:'); }
  const [reg] = await Promise.allSettled([
    aghRegistraEstorno(me.accountId, uid, { feitos: feitos.map((f) => f.id), ja, recusados }),
    convitesEstornados(k, me.accountId, feitos.map((f) => f.id)),
  ]);
  // Desfeito enquanto eu apagava: quem desfez passou pela minha linha antes de a cópia estar confirmada. A reunião voltou a valer para mim também.
  let desfeito = false;
  if (feitos.length) { const fim = await leTrava(); desfeito = !fim.falhou && !fim.canc; if (desfeito) await aghDesfeita(me.accountId, uid).catch(() => {}); }
  const saida = { k, dia: trava.canc.dia || trava.dia, feitos, ja, falhas, guardado: reg.status === 'fulfilled', ...(desfeito ? { desfeito: true } : {}) };
  const semTentar = ['banco', 'nao-cancelada', 'jira', 'nao-tentado'];
  if (!feitos.length && !ja.length && falhas.every((f) => semTentar.includes(f.codigo))) return nao(falhas[0].codigo, falhas[0].erro, saida);
  return json(res, 200, { ok: true, ...saida });
}
// O convite cujo worklog foi estornado deixa de contar como confirmado ('recusado' já existe na tabela; o motivo vai no `erro`).
async function convitesEstornados(issue, accountId, ids) {
  const s = sb();
  if (!s || !ids.length) return;
  const r = await fetch(`${s.base}/rest/v1/${TABELA}?issue=eq.${encodeURIComponent(issue)}&account_id=eq.${encodeURIComponent(accountId)}&worklog_id=in.(${ids.join(',')})&status=in.(confirmado,direto)`, {
    method: 'PATCH', headers: { ...s.headers, Prefer: 'return=minimal' },
    body: JSON.stringify({ status: 'recusado', erro: 'horas estornadas (reunião não realizada)', updated_at: new Date().toISOString() }),
  });
  if (!r.ok) throw new Error(`Supabase ${r.status}`);
}
async function relancaHoras(res, { uid, id, mesmo, semVis }, base, headers, me) {
  const r = await aghRelanca({ acc: me.accountId, uid, id, mesmo, semVis,
    cria: async (x) => { const wl = await criaWorklog(base, headers, x); return !wl.ok && /^Jira 5\d\d/.test(wl.erro) ? { ...wl, incerto: true } : wl; } });
  if (r.tokenInvalido) return respostaTokenInvalido(res, r.erro);   // o Jira recusou antes de criar e a reivindicação foi solta: pode repetir
  if (r.ok) { cacheClear('tempo:'); cacheClear('venc:'); }
  return json(res, 200, r);
}

export default async function handler(req, res) {
  medeResposta(res);   // Server-Timing: total
  try {
    if (req.method === 'GET') {
      if (req.query && req.query.convites === '1') return await listarConvites(req, res);
      return json(res, 405, { erro: 'Use POST' });
    }
    if (req.method !== 'POST') return json(res, 405, { erro: 'Use POST' });
    const b = await lerBody(req);
    // Identidade (2026-11-28): token do Jira (e-mail + token) OU a sessão do Hub (login com a Microsoft). A sessão só IDENTIFICA:
    // para gravar no Jira (apontar, convidar, confirmar) o app ainda pede o token → 401 {ok:false, precisaToken:true}.
    // Sem nenhuma das duas, a resposta é a de sempre.
    if (!credJira(req, b) && !sessaoDoPedido(req)) return json(res, 400, { erro: 'Informe seu e-mail do Jira e o token de API.' });
    const base = jiraBase();
    const falha = (id) => (id.precisaToken
      ? json(res, 401, { ok: false, erro: id.erro, precisaToken: true, ...(id.tokenInvalido ? { tokenInvalido: true } : {}) })
      : json(res, id.semCredencial ? 400 : (id.status || 401), id.semCredencial ? { erro: 'Informe seu e-mail do Jira e o token de API.' } : { ok: false, erro: id.erro }));

    // ---- Modo validação: identifica a pessoa (e prova que o token funciona) ----
    if (b.validar) {
      if (!credJira(req, b)) return json(res, 400, { erro: 'Informe seu e-mail do Jira e o token de API.' });   // a sessão sozinha não prova o token
      const me = await identidade(req, b);
      if (!me.ok || me.via !== 'jira') return json(res, 200, { ok: false, erro: (me.ok ? 'Credenciais inválidas — confira o e-mail e o token.' : me.erro) });
      return json(res, 200, { ok: true, accountId: me.accountId, nome: me.nome || me.email, email: me.email });
    }

    // ---- ⏱ Horas de reunião não realizada: estornar as próprias / relançar (R363) ----
    if (b.estornar || b.relancar) {
      const alvo = b.estornar || b.relancar;
      // o que apagar vem com o que a pessoa viu (tempo e hora): pedido sem isso não apaga nada
      const itens = (b.estornar ? (Array.isArray(alvo.itens) ? alvo.itens : []) : [alvo]).map((x) => ({ id: String((x && x.id) || ''), seg: x && x.seg, hora: String((x && x.hora) || ''), dia: String((x && x.dia) || '') }));
      const formato = itens.length > 0 && itens.length <= ESTORNO_MAX && new Set(itens.map((x) => x.id)).size === itens.length && itens.every((x) => /^\d{1,20}$/.test(x.id))
        && (!b.estornar || itens.every((x) => Number.isInteger(x.seg) && x.seg >= 0 && RE_HORA.test(x.hora) && (!x.dia || RE_DATA.test(x.dia))));
      if (!uidOk(alvo.uid) || !formato) return json(res, 400, { erro: 'Pedido inválido.' });
      if (!travaDisponivel()) return json(res, 200, { ok: false, codigo: 'banco', erro: 'Isto exige a configuração compartilhada (Supabase) — fale com quem administra o painel.' });
      const id = await identidade(req, b, { exigeToken: true });   // com /myself: o accountId é o que prova de quem é o worklog
      if (!id.ok && !id.precisaToken && !id.semCredencial && id.status === 401) return respostaTokenInvalido(res, id.erro);
      if (!id.ok || !id.accountId) return id.precisaToken || id.semCredencial ? falha(id) : json(res, 200, { ok: false, codigo: 'jira', erro: id.erro || 'Não consegui confirmar a sua conta no Jira.' });
      const headers = { Authorization: id.auth, Accept: 'application/json', 'Content-Type': 'application/json' };
      if (b.estornar) return await estornaHoras(res, { uid: alvo.uid, itens }, base, headers, id);
      return await relancaHoras(res, { uid: alvo.uid, id: itens[0].id, mesmo: !!alvo.mesmo, semVis: !!alvo.semVis }, base, headers, id);
    }

    // ---- Convites de reunião (criar / confirmar / recusar) ----
    if (b.convidar || b.confirmarConvite || b.recusarConvite) {
      const recusa = !b.convidar && !b.confirmarConvite;   // recusar não grava no Jira: a identidade basta
      const id = await identidade(req, b, { exigeToken: !recusa });
      // token que o /myself recusou (401): vencido/revogado — o painel pede de novo (S5). Outras falhas (Jira fora do ar…) seguem como sempre.
      if (!id.ok && !recusa && !id.precisaToken && !id.semCredencial && id.status === 401) return respostaTokenInvalido(res, id.erro);
      if (!id.ok) return recusa || id.precisaToken || id.semCredencial ? falha(id) : json(res, 200, { ok: false, erro: id.erro });
      const me = { ok: true, accountId: id.accountId || '', nome: id.nome || '', email: id.email || '' };
      const headers = id.auth ? { Authorization: id.auth, Accept: 'application/json', 'Content-Type': 'application/json' } : null;
      if (b.convidar) return await criarConvites(req, res, b, base, headers, me);
      return await respondeConvite(req, res, b, base, headers, me);
    }

    // ---- Modo apontamento próprio ----
    const issue = String(b.issue || '').trim().toUpperCase();
    const segundos = Math.round(Number(b.segundos) || 0);
    const inicio = String(b.inicio || '').trim();
    const comentario = String(b.comentario || '').trim();
    const hora = String(b.hora || '').trim();
    if (!RE_ISSUE.test(issue)) return json(res, 400, { erro: 'Ticket inválido.' });
    if (!(segundos >= MIN_SEG && segundos <= MAX_SEG)) {
      return json(res, 400, { erro: 'Tempo inválido (mínimo 1m, máximo 24h por lançamento).' });
    }
    if (!RE_DATA.test(inicio)) return json(res, 400, { erro: 'Data inválida.' });
    if (hora && !RE_HORA.test(hora)) return json(res, 400, { erro: 'Hora inválida (use HH:MM).' });

    // A própria escrita no Jira prova o token: nenhuma ida extra ao /myself (regra de desempenho da `identidade`).
    const id = await identidade(req, b, { exigeToken: true, semConferir: true });
    if (!id.ok) return falha(id);
    const headers = { Authorization: id.auth, Accept: 'application/json', 'Content-Type': 'application/json' };

    const wl = await criaWorklog(base, headers, { issue, segundos, inicio, comentario, hora });
    if (!wl.ok) return wl.tokenInvalido ? respostaTokenInvalido(res, wl.erro) : json(res, 200, { ok: false, erro: wl.erro });

    // O dado mudou: derruba os caches desta instância para refletir mais rápido.
    cacheClear('tempo:');
    cacheClear('venc:');

    return json(res, 200, { ok: true, worklogId: wl.worklogId, issue, segundos, inicio });
  } catch (err) {
    return json(res, 500, { erro: String(err && err.message ? err.message : err) });
  }
}
