// 🤖 Horas pelo chat do bot do Teams (R116) — "aponte 2h no COPEL-42 ontem" e "quanto eu apontei hoje?".
//
// FORMATO v1 (os cartões saem pelo botCartao do api/teams.js: { titulo, linhas, acoes }):
//   intenção = null
//            | { tipo:'apontar',  issue:'COPEL-42', seg:7200, dia:'AAAA-MM-DD', diaRot:'ontem (01/12)', coment:'', erro:'' }
//            | { tipo:'consulta', de, ate, rot:'hoje (02/12)' | 'esta semana (30/11–02/12)' …, semana:bool, erro:'' }
//   `erro` = texto pronto para o cartão (o pedido foi entendido, mas não dá para atender).
//
// REGRAS:
//  · o bot NUNCA grava worklog e nunca guarda o token de ninguém: "aponte…" cria um CONVITE PARA SI MESMO (a mesma linha de um convite de
//    reunião, criado_por 'bot:teams', endereçada a quem pediu). A pessoa confirma com 1 toque: o botão "✓ Confirmar agora" do cartão abre o
//    painel em /?v=inbox&cvc=<id do convite> e é O APP, com o token dela e a trava do planejamento, que lança o worklog no usuário DELA
//    (api/apontar.js › conviteProprio). O botão "✕ Desistir" é um link assinado (api/_lib/botLink.js) que só recusa esse convite.
//  · só é "apontar" quando há verbo no INÍCIO + chave de ticket + tempo; sem chave a intenção é null e o texto segue para o mágico (criar ticket).
//  · "consulta" lê o Clockwork com a conta de serviço e mostra SÓ as horas de quem perguntou; nenhum valor em R$ sai daqui.
import { clockworkRaw, jiraUsuariosAtivos, configCompartilhada } from './util.js';
import { conviteProprio, convitesPendentesDe, CONVITE_ORIGEM_BOT } from '../apontar.js';
import { botLinkChave, botLinkAssina, botLinkUrl, botLinkChaveHash } from './botLink.js';
import { botCliqueAcao } from './botClique.js';
import { magicoTempoSeg, magicoTempoFmt } from '../criar.js';
import { discPublico, discEhUtil } from './disciplina.js';
import { addDias, diaSemana } from './rentab.js';
import { segundaDe, dataValida } from './semanal.js';

export const BOT_HORAS_DEPS = {
  clockworkRaw,
  conviteProprio,
  convitesPendentesDe,
  usuarios: jiraUsuariosAtivos,
  cfg: configCompartilhada,
  fetch: (...a) => globalThis.fetch(...a),
  agora: () => new Date(),
};
export const BOT_HORAS_MAX_DIAS = 30;          // até quantos dias atrás o bot aceita apontar
export const BOT_HORAS_AVISO_SEG = 12 * 3600;  // acima disso o cartão avisa
export const BOT_HORAS_DUP_MS = 10 * 60 * 1000;

const spDia = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d);
const DOW = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const SEMANA_NOMES = { domingo: 0, segunda: 1, terca: 2, quarta: 3, quinta: 4, sexta: 5, sabado: 6 };
const dd = (dia) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
const ddmmaaaa = (dia) => `${dd(dia)}/${dia.slice(0, 4)}`;
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const diasEntre = (a, b) => Math.round((Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)) - Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))) / 86400000);

const RE_VERBO = /^(aponte|apontar|aponta|lance|lancar|lanca|registre|registrar|registra)\b/;
const RE_CHAVE = /\b[a-z][a-z0-9]{1,9}-\d{1,6}\b/;
const RE_TEMPO = new RegExp('(?:'
  + '\\d+(?:[.,]\\d+)?\\s*h(?:oras?|rs?)?(?![a-z])(?:\\s*(?:e\\s*)?\\d{1,2}\\s*m(?:in(?:utos?)?)?(?![a-z])|\\d{2}(?![\\d/:]))?'
  + '|\\d+(?:[.,]\\d+)?\\s*m(?:in(?:utos?)?)?(?![a-z])'
  + '|\\d{1,2}:\\d{2}(?!\\d)'
  + '|meia hora|uma hora)');
const RE_DATA_BARRA = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?(?![\d/])/;
const RE_DIA_NUM = /\bdia (\d{1,2})\b/;
const RE_SEMANA_DIA = /\b(domingo|segunda|terca|quarta|quinta|sexta|sabado)(?:-feira)?\b/;

// "Que dia é?" a partir do texto normalizado. Devolve { dia, rot, ordem?, erro } ou { achou:false }.
function diaDoTexto(n, hoje, { consulta = false } = {}) {
  const futuro = (extra) => ({ achou: true, erro: consulta ? 'Ainda não há horas nesse dia — só olho hoje e dias passados.' : 'Não aponto em dia futuro.', ...extra });
  let m;
  let dia = ''; let rot = ''; let achou = false;
  if ((m = n.match(RE_DATA_BARRA))) {
    const D = +m[1]; const M = +m[2]; let A = m[3] ? +m[3] : +hoje.slice(0, 4);
    if (A < 100) A += 2000;
    const iso = `${A}-${String(M).padStart(2, '0')}-${String(D).padStart(2, '0')}`;
    if (!dataValida(iso)) return { achou: true, erro: `Não entendi a data ${m[0]}.` };
    dia = iso; rot = `dia ${dd(iso)}${m[3] ? `/${iso.slice(0, 4)}` : ''}`; achou = true;
  } else if ((m = n.match(RE_DIA_NUM))) {
    const D = +m[1];
    let ym = hoje.slice(0, 7);
    let iso = `${ym}-${String(D).padStart(2, '0')}`;
    if (!dataValida(iso) || iso > hoje) {
      const ant = addDias(`${ym}-01`, -1).slice(0, 7);
      iso = `${ant}-${String(D).padStart(2, '0')}`;
      if (!dataValida(iso)) return { achou: true, erro: `Não achei o dia ${D}.` };
    }
    dia = iso; rot = `dia ${dd(iso)}`; achou = true;
  } else if (/\banteontem\b/.test(n)) { dia = addDias(hoje, -2); rot = `anteontem (${dd(dia)})`; achou = true; }
  else if (/\bontem\b/.test(n)) { dia = addDias(hoje, -1); rot = `ontem (${dd(dia)})`; achou = true; }
  else if (/\bamanha\b/.test(n)) return futuro({ dia: addDias(hoje, 1) });
  else if (/\bhoje\b/.test(n)) { dia = hoje; rot = `hoje (${dd(hoje)})`; achou = true; }
  else if ((m = n.match(RE_SEMANA_DIA))) {
    const alvo = SEMANA_NOMES[m[1]];
    const volta = ((diaSemana(hoje) - alvo + 7) % 7) || 7;     // a ocorrência mais recente ANTES de hoje
    dia = addDias(hoje, -volta); rot = `${m[1] === 'terca' ? 'terça' : m[1] === 'sabado' ? 'sábado' : m[1]} (${dd(dia)})`; achou = true;
  }
  if (!achou) return { achou: false };
  if (dia > hoje) return futuro({ dia });
  return { achou: true, dia, rot };
}

/**
 * PURA. `texto` já sem a menção ao bot (botTextoLimpo); `hojeSP` = 'AAAA-MM-DD'.
 * @returns {null|object} ver o formato v1 no cabeçalho
 */
export function botHorasIntent(texto, hojeSP) {
  const t = String(texto || '').normalize('NFC').trim();
  if (!t || !dataValida(hojeSP)) return null;
  const n = norm(t);                       // mesmo comprimento de t (NFC): os índices valem nos dois
  const hoje = hojeSP;

  // ---- apontar: verbo no INÍCIO + chave + tempo ----
  if (RE_VERBO.test(n)) {
    const mk = n.match(RE_CHAVE);
    if (!mk) return null;                  // sem chave = pedido de ticket novo → segue para o mágico, como sempre
    const issue = t.slice(mk.index, mk.index + mk[0].length).toUpperCase();
    const fimK = mk.index + mk[0].length;
    const nSemK = n.slice(0, mk.index) + ' '.repeat(mk[0].length) + n.slice(fimK);
    const mt = nSemK.match(RE_TEMPO);
    if (!mt) return { tipo: 'apontar', issue, erro: 'Faltou o tempo — ex.: "aponte 1h30 no COPEL-42".' };
    const seg = magicoTempoSeg(mt[0]);
    if (!(seg >= 60 && seg <= 86400)) {
      return { tipo: 'apontar', issue, erro: 'Não entendi esse tempo — use de 1 minuto a 24h, ex.: "aponte 1h30 no COPEL-42".' };
    }
    const fimT = mt.index + mt[0].length;
    const fimMin = Math.max(fimK, fimT);
    const mascara = (s) => { let r = s; [[mk.index, fimK], [mt.index, fimT]].forEach(([a, b]) => { r = r.slice(0, a) + ' '.repeat(b - a) + r.slice(b); }); return r; };
    const nm = mascara(n);
    // comentário: entre aspas ou depois de ":" / " - " que venha DEPOIS da chave e do tempo
    let coment = ''; let corte = n.length;
    const q = t.match(/["“]([^"“”]+)["”]/);
    if (q) { coment = q[1]; corte = q.index; }
    else {
      const cand = [nm.indexOf(':', fimMin), (() => { const i = nm.indexOf(' - ', fimMin); return i; })()].filter((i) => i >= 0);
      if (cand.length) {
        const i = Math.min(...cand);
        corte = i; coment = t.slice(i + (nm[i] === ':' ? 1 : 3));
      }
    }
    coment = coment.replace(/\s+/g, ' ').trim().slice(0, 300);
    const d = diaDoTexto(nm.slice(0, corte), hoje);
    let dia = hoje; let diaRot = `hoje (${dd(hoje)})`;
    if (d.achou) {
      if (d.erro) return { tipo: 'apontar', issue, seg, dia: d.dia || '', erro: d.erro };
      dia = d.dia; diaRot = d.rot;
    }
    if (diasEntre(dia, hoje) > BOT_HORAS_MAX_DIAS) {
      return { tipo: 'apontar', issue, seg, dia, erro: `Só aponto até ${BOT_HORAS_MAX_DIAS} dias atrás — para ${ddmmaaaa(dia)} use o painel.` };
    }
    return { tipo: 'apontar', issue, seg, dia, diaRot, coment, erro: '' };
  }

  // ---- consulta: "quanto eu apontei hoje?" ----
  if (/^(cri[ae]|abr[ae])\b/.test(n)) return null;
  const ehConsulta = /^(quanto|quantas)\b.*\b(apontei|lancei|registrei)\b/.test(n)
    || /^quantas horas (eu )?(tenho|fiz|trabalhei)\b/.test(n)
    || /^(minhas horas|meu dia|meu apontamento|meus apontamentos|o que (eu )?(apontei|lancei))/.test(n);
  if (!ehConsulta) return null;
  if (/\bsemana\b/.test(n)) {
    const seg0 = segundaDe(hoje);
    if (/\b(passada|anterior)\b/.test(n)) {
      const de = addDias(seg0, -7); const ate = addDias(de, 6);
      return { tipo: 'consulta', de, ate, semana: true, rot: `semana passada (${dd(de)}–${dd(ate)})` };
    }
    return { tipo: 'consulta', de: seg0, ate: hoje, semana: true, rot: `esta semana (${dd(seg0)}–${dd(hoje)})` };
  }
  const d = diaDoTexto(n, hoje, { consulta: true });
  if (d.achou) {
    if (d.erro) return { tipo: 'consulta', de: d.dia || hoje, ate: d.dia || hoje, semana: false, rot: '', erro: d.erro };
    return { tipo: 'consulta', de: d.dia, ate: d.dia, semana: false, rot: d.rot };
  }
  return { tipo: 'consulta', de: hoje, ate: hoje, semana: false, rot: `hoje (${dd(hoje)})` };
}

// ---------------------------------------------------------------------------
const fmt = (seg) => magicoTempoFmt(Math.max(0, Math.round(seg || 0))) || '0m';
const horaTxt = (seg) => (seg ? fmt(seg) : '0h');
const exemplo = '_Exemplo:_ **aponte 1h30 no COPEL-42 ontem** · **quanto eu apontei hoje?**';

function cartaoErro(titulo, ...linhas) { return { titulo, linhas, acoes: [] }; }
const acaoPainel = (painel, v, titulo) => (painel ? [{ type: 'Action.OpenUrl', title: titulo, url: `${String(painel).replace(/\/+$/, '')}/?v=${v}` }] : []);
// Botões do pedido de horas: "✓ Confirmar agora" (abre o app já apontando para o convite) e, com segredo, "✕ Desistir" (link assinado).
// `chat` (R334) = o "✕ Desistir" responde no próprio chat; o "✓ Confirmar agora" abre o app SEMPRE (o worklog sai com o token da pessoa).
function acoesConvite(painel, id, accountId, chat) {
  if (!painel || !id) return acaoPainel(painel, 'inbox', 'Confirmar no painel');
  const raiz = String(painel).replace(/\/+$/, '');
  const acoes = [{ type: 'Action.OpenUrl', title: '✓ Confirmar agora', url: `${raiz}/?v=inbox&cvc=${encodeURIComponent(id)}` }];
  if (chat && botLinkChave()) acoes.push(botCliqueAcao('hub-desistir', '✕ Desistir', botLinkAssina({ t: 'cv', id: String(id), ah: botLinkChaveHash(accountId), ac: 'cancelar', via: 'chat' })));
  else if (botLinkChave()) acoes.push({ type: 'Action.OpenUrl', title: '✕ Desistir', url: botLinkUrl(raiz, botLinkAssina({ t: 'cv', id: String(id), a: String(accountId), ac: 'cancelar' }), 'cancelar') });
  return acoes;
}

// Os worklogs DA PESSOA no intervalo (o Clockwork já recorta em São Paulo — tz na leitura).
async function minhasHoras(deps, de, ate, accountId) {
  const brutos = await deps.clockworkRaw(de, ate);
  return (Array.isArray(brutos) ? brutos : []).filter((w) => w && w.author && w.author.accountId === accountId)
    .map((w) => ({ dia: String(w.started || '').slice(0, 10), seg: Number(w.timeSpentSeconds || 0),
      k: String((w.issue && (w.issue.key || w.issueKey)) || w.issueKey || '').toUpperCase(),
      resumo: String((w.issue && (w.issue.summary || w.issue.title)) || '') }))
    .filter((w) => w.dia >= de && w.dia <= ate);
}

async function apontar(i, { eu, headersBot, baseJira, painel, chat }, deps) {
  // (a) o ticket existe? (conta do bot — só para o resumo/status; o worklog NUNCA sai daqui)
  let resumo = ''; let concluido = false;
  try {
    const r = await deps.fetch(`${String(baseJira).replace(/\/+$/, '')}/rest/api/3/issue/${encodeURIComponent(i.issue)}?fields=summary,status`, { headers: headersBot });
    if (r.status === 404 || r.status === 403) {
      return cartaoErro('🤖 Não apontei', `Não achei o ticket **${i.issue}** (ou o bot não consegue vê-lo). Confira a chave.`);
    }
    if (!r.ok) return cartaoErro('🤖 Não apontei', 'O Jira não respondeu agora. Tente de novo em instantes ou aponte pelo painel.');
    const d = await r.json();
    const f = (d && d.fields) || {};
    resumo = String(f.summary || '').slice(0, 300);
    concluido = !!(f.status && f.status.statusCategory && f.status.statusCategory.key === 'done');
  } catch (e) { return cartaoErro('🤖 Não apontei', 'O Jira não respondeu agora. Tente de novo em instantes ou aponte pelo painel.'); }

  // (b) pendentes da pessoa: repetição do mesmo pedido e total do dia
  let pend = [];
  try { pend = (await deps.convitesPendentesDe(eu.accountId)) || []; } catch (e) { pend = []; }
  const dup = pend.find((c) => c.criado_por === CONVITE_ORIGEM_BOT && String(c.issue).toUpperCase() === i.issue && c.inicio === i.dia
    && Number(c.segundos) === i.seg && (Date.now() - new Date(c.created_at).getTime()) < BOT_HORAS_DUP_MS);
  if (dup) {
    return { titulo: `⏱ Já está no seu Inbox — ${fmt(i.seg)} em ${i.issue}`, linhas: [
      `Você já me pediu isso há pouco (${i.diaRot}). Falta só **tocar em Confirmar agora** (abre o painel e lança no SEU usuário).`], acoes: acoesConvite(painel, dup.id, eu.accountId, chat) };
  }
  let apontado = null;
  try { apontado = (await minhasHoras(deps, i.dia, i.dia, eu.accountId)).reduce((s, w) => s + w.seg, 0); } catch (e) { apontado = null; }
  const pendDia = pend.filter((c) => c.inicio === i.dia).reduce((s, c) => s + Number(c.segundos || 0), 0);
  const total = (apontado || 0) + pendDia + i.seg;
  if (total > 86400) {
    return cartaoErro('🤖 Não apontei', `Com isso o dia ${i.diaRot} passaria de **24h** (já apontado ${horaTxt(apontado || 0)} + pendente no Inbox ${horaTxt(pendDia)}). Confira o painel.`);
  }

  // (d) o convite para si mesmo — a pessoa confirma no Inbox
  const r = await deps.conviteProprio({ accountId: eu.accountId, nome: eu.nome, issue: i.issue, resumo, segundos: i.seg, inicio: i.dia, comentario: i.coment });
  if (!r || !r.ok) return cartaoErro('🤖 Não consegui guardar o pedido', 'Não consegui deixar o apontamento pronto no seu Inbox — aponte pelo painel.');

  const linhas = [
    `**${resumo || i.issue}**`,
    `📅 Dia: **${i.diaRot}**${i.coment ? ` · 💬 "${i.coment}"` : ''}`,
    'Toque em **Confirmar agora** — abre o painel e lança no **SEU** usuário (eu não guardo o seu token). Também fica no seu 📥 Inbox.',
    concluido ? '⚠ Este ticket está concluído.' : '',
    apontado === null
      ? '_Não conferi o total do dia agora._'
      : `⏳ Total do dia com este lançamento: **${fmt(total)}** (apontado ${horaTxt(apontado)}${pendDia ? ` + pendente no Inbox ${fmt(pendDia)}` : ''}).`,
    total > BOT_HORAS_AVISO_SEG ? '⚠ Esse dia passa de 12h — confira antes de confirmar.' : '',
  ].filter(Boolean);
  return { titulo: `⏱ Falta 1 clique — ${fmt(i.seg)} em ${i.issue}`, linhas, acoes: acoesConvite(painel, r.id, eu.accountId, chat) };
}

async function consultar(i, { eu, baseJira, painel }, deps) {
  let hs;
  try { hs = await minhasHoras(deps, i.de, i.ate, eu.accountId); } catch (e) {
    return cartaoErro('🤖 Não consegui ler agora', 'Não consegui ler as suas horas no Clockwork agora. Tente de novo em instantes.');
  }
  let cfg = {}; let pessoas = {};
  try { cfg = (await deps.cfg()) || {}; } catch (e) { cfg = {}; }
  try { pessoas = (await deps.usuarios()) || {}; } catch (e) { pessoas = {}; }
  const metaDe = (dia) => { const x = discPublico(cfg, pessoas, dia).find((p) => p.a === eu.accountId); return x ? x.metaSeg : 0; };
  const porDia = {}; const porTicket = {};
  hs.forEach((w) => {
    porDia[w.dia] = (porDia[w.dia] || 0) + w.seg;
    const t = (porTicket[w.k || '—'] = porTicket[w.k || '—'] || { seg: 0, resumo: w.resumo });
    t.seg += w.seg; if (!t.resumo && w.resumo) t.resumo = w.resumo;
  });
  const totalSeg = hs.reduce((s, w) => s + w.seg, 0);
  const linhas = [];
  if (!i.semana) {
    const meta = metaDe(i.de);
    linhas.push(`**Total: ${horaTxt(totalSeg)}**${meta ? ` de ${fmt(meta)} (meta do dia)` : ''}`);
  } else {
    let metaSemana = 0;
    for (let d = i.de; d <= i.ate; d = addDias(d, 1)) {
      const util = discEhUtil(d, cfg);
      if (!util && !porDia[d]) continue;
      const m = util ? metaDe(d) : 0; metaSemana += m;
      const s = porDia[d] || 0;
      linhas.push(`${DOW[diaSemana(d)]} ${dd(d)} — **${horaTxt(s)}**${m ? ` / ${fmt(m)}${s >= m ? ' ✓' : ''}` : ''}`);
    }
    linhas.push(`**Total: ${horaTxt(totalSeg)}**${metaSemana ? ` de ${fmt(metaSemana)}` : ''}`);
  }
  const tk = Object.entries(porTicket).sort((a, b) => b[1].seg - a[1].seg);
  if (tk.length) {
    linhas.push('', ...tk.slice(0, 6).map(([k, v]) => `• ${k === '—' ? k : `[${k}](${String(baseJira).replace(/\/+$/, '')}/browse/${encodeURIComponent(k)})`} — ${fmt(v.seg)}${v.resumo ? ` · ${String(v.resumo).slice(0, 70)}` : ''}`));
    if (tk.length > 6) linhas.push(`… e mais ${tk.length - 6} ticket(s).`);
  } else if (!hs.length) linhas.push('Nenhum apontamento seu nesse período.');
  try {
    const pend = (await deps.convitesPendentesDe(eu.accountId)) || [];
    if (pend.length) linhas.push('', `⏳ ${pend.length} convite(s) aguardando sua confirmação (${fmt(pend.reduce((s, c) => s + Number(c.segundos || 0), 0))}) — 📥 Inbox.`);
  } catch (e) { /* o resto do cartão vale sem isso */ }
  linhas.push('_O Clockwork pode levar alguns minutos para mostrar um lançamento novo._');
  return { titulo: `📊 Suas horas — ${i.rot}`, linhas, acoes: acaoPainel(painel, 'apontar', 'Abrir o painel') };
}

/**
 * O bot de horas. `resolveEu` (ou `eu` já resolvido) = { accountId, nome } | null — só é chamado quando há intenção de horas atendível.
 * @returns {Promise<null|{titulo:string,linhas:string[],acoes:object[]}>} null = não é comigo (o teams.js segue o fluxo de sempre)
 */
export async function botHoras({ texto, quem, eu, resolveEu, headersBot, baseJira, painel, hoje, chat } = {}) {
  const deps = BOT_HORAS_DEPS;
  const dia0 = hoje || spDia(deps.agora());
  const i = botHorasIntent(texto, dia0);
  if (!i) return null;
  if (i.erro) return cartaoErro(i.tipo === 'apontar' ? '🤖 Não apontei' : '🤖 Não consegui ler', i.erro, exemplo);
  let pessoa = eu || null;
  if (!pessoa && typeof resolveEu === 'function') { try { pessoa = await resolveEu(quem); } catch (e) { pessoa = null; } }
  if (!pessoa || !pessoa.accountId) {
    return { titulo: '🤖 Não sei quem é você no Jira', acoes: acaoPainel(painel, 'apontar', 'Abrir o painel'), linhas: [
      'Não consegui casar o seu e-mail do Teams com um usuário ativo do Jira (ou este canal não me manda o e-mail). Nada foi gravado nem lido.',
      'Use o fluxo do Teams com o seu e-mail ou aponte pelo painel.'] };
  }
  const ctx = { eu: pessoa, headersBot, baseJira, painel, chat: !!chat };
  try {
    return i.tipo === 'apontar' ? await apontar(i, ctx, deps) : await consultar(i, ctx, deps);
  } catch (e) {
    return cartaoErro('🤖 Não consegui agora', 'Algo falhou do meu lado. Tente de novo em instantes ou use o painel.');
  }
}
