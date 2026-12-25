// 🔗 Links assinados do bot do Teams (R117 + R308) — os botões "✅ Criar" / "✕ Cancelar" da prévia de ticket e o "✕ Desistir" do pedido de horas.
//
// O cartão do bot é publicado pelo fluxo do Power Automate, que só entende Action.OpenUrl: cada botão é um LINK que abre /bot.html, uma
// página estática do Hub que confirma ou cancela sozinha (com um aviso e 2 s para desistir). Nada aqui grava no Jira e nada guarda token:
// o link só prova "este pedido é desta pessoa e ainda vale".
//
// FORMATO v1 (token) = base64url(JSON) + '.' + base64url(HMAC-SHA256(corpo, chave))
//   JSON = { t:'pv', k:<hash da chave da pessoa: botLinkChaveHash>, n:<nonce 16 hex>, ac:'confirmar'|'cancelar', exp:<ms> }   prévia de ticket
//        | { t:'cv', id:<id do convite>, a:<accountId>, exp:<ms> }                       pedido de horas do bot (só cancelar; ver)
//   via:'chat' (opcional, ASSINADO; R334) = token de um botão que responde no próprio chat (Action.Submit, api/_lib/botClique.js):
//        { t:'pv', k, n, ac, via:'chat', exp } | { t:'cv', id, ah:<hash da conta: botLinkChaveHash(accountId)>, ac:'cancelar', via:'chat', exp }
//        Token COM via:'chat' só vale na rota do clique ({botclique}) e token SEM `via` só vale na do navegador ({botlink}): o `data` do botão é
//        legível por quem inspeciona a mensagem do canal, e no navegador ninguém confere quem está clicando.
//   A AÇÃO VALE A DO TOKEN (`ac`; no `cv` sempre cancelar): o servidor trata pedido de ação diferente da do token como `ver`, então o `a=` do
//   fragmento da URL não escolhe nada. `k` é sha256(chave) em hex (16): a chave é o e-mail da pessoa e a URL é legível (base64url, sem cifra).
//   chave = sha256('bot-link|' + (HUB_SEGREDO || TEAMS_BOT_SECRET || CRON_SECRET)); sem nenhum dos três botLinkChave() = null e os cartões
//           saem SEM botões (a confirmação por "sim" continua valendo).
//   vale 30 min (BOT_LINK_TTL_MS); uso único por construção: a prévia é reivindicada com escrita condicional (api/teams.js › botPendReivindica).
//   URL  = <painel>/bot.html#t=<token>&a=<confirmar|cancelar> — no FRAGMENTO: não vai a log de servidor nem ao Referer. Só um POST muda algo;
//          abrir o link (GET) nunca confirma.
import crypto from 'node:crypto';

export const BOT_LINK_TTL_MS = 30 * 60 * 1000;
const TIPOS = new Set(['pv', 'cv']);
const b64 = (buf) => Buffer.from(buf).toString('base64url');

/** A chave de assinatura (Buffer) ou null quando nenhum segredo está definido. Lida a cada chamada (a env pode mudar em teste). */
export function botLinkChave() {
  const seg = process.env.HUB_SEGREDO || process.env.TEAMS_BOT_SECRET || process.env.CRON_SECRET || '';
  return seg ? crypto.createHash('sha256').update(`bot-link|${seg}`).digest() : null;
}

const hmac = (chave, corpo) => crypto.createHmac('sha256', chave).update(corpo).digest();

/** Assina o objeto (acrescenta `exp`). Sem chave devolve ''. */
export function botLinkAssina(obj, { ttlMs = BOT_LINK_TTL_MS } = {}) {
  const chave = botLinkChave();
  if (!chave || !obj || typeof obj !== 'object') return '';
  const corpo = b64(JSON.stringify({ ...obj, exp: Date.now() + ttlMs }));
  return `${corpo}.${b64(hmac(chave, corpo))}`;
}

/**
 * Lê o token dizendo POR QUE não vale. → { ok:true, o } | { ok:false, motivo:'sem-chave'|'formato'|'assinatura'|'tipo'|'vencido', o? }
 * (`o` só acompanha 'vencido': ali a assinatura conferiu).
 */
export function botLinkLe(tok) {
  const nao = (motivo) => ({ ok: false, motivo });
  const chave = botLinkChave();
  if (!chave) return nao('sem-chave');
  if (typeof tok !== 'string' || tok.length > 2000) return nao('formato');
  const partes = tok.split('.');
  if (partes.length !== 2 || !partes[0] || !partes[1]) return nao('formato');
  let esperado; let dado;
  try { esperado = hmac(chave, partes[0]); dado = Buffer.from(partes[1], 'base64url'); } catch (e) { return nao('formato'); }
  if (dado.length !== esperado.length || !crypto.timingSafeEqual(dado, esperado)) return nao('assinatura');
  let o;
  try { o = JSON.parse(Buffer.from(partes[0], 'base64url').toString('utf8')); } catch (e) { return nao('formato'); }
  if (!o || typeof o !== 'object' || !TIPOS.has(o.t)) return nao('tipo');
  if (!(Number(o.exp) > Date.now())) return { ok: false, motivo: 'vencido', o };
  return { ok: true, o };
}

/** O objeto do token, ou null (sem chave, formato errado, assinatura que não confere, vencido, tipo desconhecido). */
export function botLinkVerifica(tok) { const r = botLinkLe(tok); return r.ok ? r.o : null; }

/** Hash curto (16 hex): da chave da pessoa no teams_bot (no lugar do e-mail) e, no token de chat, do accountId. */
export function botLinkChaveHash(chave) { return crypto.createHash('sha256').update(String(chave || '')).digest('hex').slice(0, 16); }

/** O link do botão. `acao` ∈ confirmar | cancelar. */
export function botLinkUrl(painel, tok, acao) {
  return `${String(painel || '').replace(/\/+$/, '')}/bot.html#t=${tok}&a=${acao}`;
}
