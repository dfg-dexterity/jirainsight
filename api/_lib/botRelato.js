// 🤖 Relato pelo chat do bot do Teams (R085, 2026-12-07) — "hoje fiz a configuração do produto no projeto Copel; ontem revisei o cadastro…".
//
// O bot só SEPARA o relato em atividades (a mesma análise do 🧾 Preciso criar meus tickets: `meusAnalisa` do api/criar.js) e devolve um cartão
// com a lista e o botão "Conferir e confirmar", que abre o painel em /?v=meustickets&mtbot=1. Nada é criado, apontado nem movido aqui: quem
// confirma é a PESSOA, no painel, com o token dela (o bot nunca grava worklog nem guarda token).
//
// FORMATO v1 da linha guardada (jirainsight_config, NUNCA na cfg):
//   id   = `botrel_<accountId>`           uma por pessoa — o relato novo substitui o anterior; vale BOT_RELATO_TTL_MS (2 h)
//   data = { v:1, em:<ISO>, dia:'AAAA-MM-DD', texto:<≤ 4000>, ia:boolean, itens:[…como o meusAnalisa devolve], avisos:[…] }
// O painel lê SÓ a linha da própria pessoa por `POST /api/criar {meus:1, doBot:1}` (botRelatoLe).
//
// INTENÇÃO (botRelatoIntent, PURA): gatilho no INÍCIO da frase (sem acento/caixa) — "hoje|ontem|anteontem [eu|nós|a gente] fiz|trabalhei|…" ou
// "relato:" / "o que fiz hoje:". Nunca casa o que é do mágico ("crie um ticket…") nem do botHoras ("aponte…", "quanto eu apontei…", "meu dia").
import { meusAnalisa } from '../criar.js';
import { addDias } from './rentab.js';

export const BOT_RELATO_TTL_MS = 2 * 60 * 60 * 1000;
const TABELA = 'jirainsight_config';
export const BOT_RELATO_DEPS = {
  meusAnalisa: (...a) => meusAnalisa(...a),
  fetch: (...a) => globalThis.fetch(...a),
  agora: () => new Date(),
};

const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const spDia = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d);
const dd = (dia) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;

const RE_FORA = /^(cri[ae]|abr[ae]|aponte|apontar|aponta|lance|lancar|lanca|registre|registrar|registra|quanto|quantas|minhas\s+horas|meu\s+dia|meu\s+apontamento|meus\s+apontamentos)\b/;
const RE_A = /^(hoje|ontem|anteontem)\b[\s,:;-]*(?:eu\s+|nos\s+|a\s+gente\s+)?(?=(?:fiz|fizemos|trabalhei|trabalhamos|atuei|participei|terminei|finalizei|conclui)\b)/;
const RE_B = /^(?:meu\s+relato|relato|o\s+que\s+(?:eu\s+)?fiz(?:\s+hoje|\s+ontem)?|fiz\s+hoje|fiz\s+ontem)\s*[:,-]\s*/;

/** @returns {null|{dia:string, texto:string}|{erro:string}} null = não é um relato (o teams.js segue o fluxo de sempre) */
export function botRelatoIntent(texto, hoje) {
  // Mesmo tamanho do original (a remoção de acento não muda o comprimento do texto NFC): o corte vale nos dois. As quebras de linha ficam
  // (o relato é "uma linha por projeto").
  const orig = String(texto || '').normalize('NFC').trim();
  const n = norm(orig);
  if (!n || RE_FORA.test(n)) return null;
  let dia = hoje; let corte = -1;
  let m = RE_A.exec(n);
  if (m) {
    corte = m[0].length;
    if (m[1] === 'ontem') dia = addDias(hoje, -1);
    else if (m[1] === 'anteontem') dia = addDias(hoje, -2);
  } else {
    m = RE_B.exec(n);
    if (!m) return null;
    corte = m[0].length;
    if (/ontem/.test(m[0])) dia = addDias(hoje, -1);
  }
  // Para a regra A o "fiz…" faz parte do texto (a análise lê o verbo); para a B o prefixo já saiu.
  const resto = orig.slice(corte).trim();
  if (resto.replace(/[^\p{L}\p{N}]/gu, '').length < 8) return { erro: 'Conte o que você fez, uma linha por projeto.' };
  return { dia, texto: resto.slice(0, 4000) };
}

// ------------------------------------------------------------------------------------------------ rede
function sbCtx() {
  const base = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const key = process.env.SUPABASE_ANON_KEY || '';
  if (!base || !key) return null;
  return { base, h: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' } };
}
const idDe = (a) => `botrel_${String(a)}`;

async function grava(accountId, data) {
  const c = sbCtx();
  if (!c) return false;
  try {
    const r = await BOT_RELATO_DEPS.fetch(`${c.base}/rest/v1/${TABELA}?on_conflict=id`, { method: 'POST',
      headers: { ...c.h, Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify([{ id: idDe(accountId), data, updated_at: new Date(BOT_RELATO_DEPS.agora()).toISOString() }]) });
    return !!r.ok;
  } catch (e) { return false; }
}

/** O relato guardado da pessoa → { ok:true, em, dia, ia, itens, avisos, texto } | { ok:false, vazio:true } (sem linha, vencido ou banco fora). */
export async function botRelatoLe(accountId) {
  const c = sbCtx();
  if (!c || !accountId) return { ok: false, vazio: true };
  try {
    const r = await BOT_RELATO_DEPS.fetch(`${c.base}/rest/v1/${TABELA}?id=eq.${encodeURIComponent(idDe(accountId))}&select=data`, { headers: c.h });
    if (!r.ok) return { ok: false, vazio: true };
    const rows = await r.json();
    const d = Array.isArray(rows) && rows[0] && rows[0].data;
    if (!d || d.v !== 1 || !Array.isArray(d.itens) || !d.itens.length) return { ok: false, vazio: true };
    const em = Date.parse(d.em);
    if (!(em > BOT_RELATO_DEPS.agora().getTime() - BOT_RELATO_TTL_MS)) return { ok: false, vazio: true };
    return { ok: true, em: d.em, dia: d.dia, ia: !!d.ia, itens: d.itens, avisos: Array.isArray(d.avisos) ? d.avisos : [], texto: String(d.texto || '') };
  } catch (e) { return { ok: false, vazio: true }; }
}

// ------------------------------------------------------------------------------------------------ cartão
const fmtSeg = (s) => { const h = Math.floor(s / 3600); const m = Math.round((s % 3600) / 60); return h ? (m ? `${h}h${String(m).padStart(2, '0')}` : `${h}h`) : `${m}m`; };
const corta = (t, n) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
const acaoPainel = (painel, caminho, titulo) => (painel ? [{ type: 'Action.OpenUrl', title: titulo, url: `${String(painel).replace(/\/+$/, '')}${caminho}` }] : []);
const cartaoErro = (titulo, ...linhas) => ({ titulo, linhas, acoes: [] });

function linhaDoItem(it) {
  const proj = it.projeto ? (it.projetoNome || it.projeto) : 'projeto?';
  const c0 = Array.isArray(it.cands) && it.cands[0];
  let alvo;
  if (it.chave) alvo = `${it.chave}`;
  else if (c0 && Number(c0.nota) >= 0.6) alvo = `${c0.k} (parece ser este)`;
  else if (it.projeto) alvo = '🆕 criar';
  else alvo = '❓ escolher';
  return `• ${corta(proj, 40)} — ${corta(it.atividade, 80)} → ${alvo}${it.tempoSeg ? ` · ⏱ ${fmtSeg(it.tempoSeg)}` : ''}${it.concluido ? ' · ✓ concluído' : ''}`;
}

/**
 * O bot do relato. @returns {Promise<null|{titulo:string,linhas:string[],acoes:object[]}>} null = não é comigo (o teams.js segue o fluxo de sempre)
 */
export async function botRelato({ texto, quem, eu, resolveEu, headersBot, baseJira, painel, hoje } = {}) {
  const deps = BOT_RELATO_DEPS;
  const dia0 = hoje || spDia(deps.agora());
  const i = botRelatoIntent(texto, dia0);
  if (!i) return null;
  if (i.erro) return cartaoErro('🤖 Não entendi o relato', i.erro, '_Exemplo:_ **hoje fiz a configuração do produto no projeto Copel; revisei o cadastro de fornecedores no projeto Acme**');
  let pessoa = eu || null;
  if (!pessoa && typeof resolveEu === 'function') { try { pessoa = await resolveEu(quem); } catch (e) { pessoa = null; } }
  if (!pessoa || !pessoa.accountId) {
    return { titulo: '🤖 Não sei quem é você no Jira', acoes: acaoPainel(painel, '/?v=meustickets', 'Abrir o painel'), linhas: [
      'Não consegui casar o seu e-mail do Teams com um usuário ativo do Jira (ou este canal não me manda o e-mail). Nada foi gravado nem lido.',
      'Abra o painel e conte o que você fez em 🧾 Preciso criar meus tickets.'] };
  }
  try {
    const r = await deps.meusAnalisa({ texto: i.texto, dia: i.dia }, baseJira, headersBot);
    const j = r && r.corpo;
    if (!j || !j.ok || !Array.isArray(j.itens) || !j.itens.length) {
      return cartaoErro('🤖 Não consegui separar o relato', String((j && j.erro) || 'Não achei nenhuma atividade no texto.').slice(0, 300),
        'Escreva uma linha por projeto, assim: **hoje fiz a configuração do produto XPTO no projeto Copel**.');
    }
    const itens = j.itens.slice(0, 25);
    const guardou = await grava(pessoa.accountId, { v: 1, em: new Date(deps.agora()).toISOString(), dia: j.dia || i.dia, texto: i.texto,
      ia: !!j.ia, itens, avisos: (j.avisos || []).slice(0, 8) });
    const total = itens.reduce((s, x) => s + (x.tempoSeg || 0), 0);
    const mostra = itens.slice(0, 10);
    const linhas = [...mostra.map(linhaDoItem)];
    if (itens.length > mostra.length) linhas.push(`… e mais ${itens.length - mostra.length} atividade(s).`);
    if (total) linhas.push(`⏱ Horas lidas no texto: **${fmtSeg(total)}**.`);
    (j.avisos || []).slice(0, 2).forEach((a) => linhas.push(`⚠ ${corta(a, 200)}`));
    linhas.push(guardou
      ? 'Nada foi criado nem apontado. Confira e confirme no painel (com o **SEU** usuário).'
      : 'Não consegui guardar a lista para o painel (banco indisponível) — cole o relato em 🧾 Preciso criar meus tickets.');
    return { titulo: `🧾 Entendi ${itens.length} atividade${itens.length > 1 ? 's' : ''} — ${j.dia === dia0 ? 'hoje' : dd(j.dia || i.dia)}`, linhas,
      acoes: guardou ? acaoPainel(painel, '/?v=meustickets&mtbot=1', 'Conferir e confirmar') : acaoPainel(painel, '/?v=meustickets', 'Abrir o painel') };
  } catch (e) {
    return cartaoErro('🤖 Não consegui agora', 'Algo falhou do meu lado. Tente de novo em instantes ou use o painel.');
  }
}
