// Sessão do Hub e identidade única do servidor (2026-11-28, "Login com Microsoft Entra + token do Jira").
//
// Duas formas de a pessoa se identificar, e UMA porta para as duas — `identidade(req, corpo, opc)`:
//   • token de API do Jira (e-mail + token, no corpo ou nos headers x-jira-*) — como sempre foi;
//   • sessão do Hub (Authorization: Bearer <sessao>) — emitida no login com a Microsoft (api/_lib/entra.js). Ela
//     IDENTIFICA a pessoa; para GRAVAR no Jira o app ainda pede o token (a API do Jira só grava no nome de quem
//     tem o token), uma vez por aparelho. O token nunca é guardado aqui: só o digest do par entra no cache.
//
// Formato v1 da sessão: `<corpo>.<mac>` (base64url), corpo = {t:'hub', sub, email, nome, via, iat, exp} (exp/iat em ms),
// HMAC-SHA256 com o segredo próprio `sha256('hub-sessao|' + (HUB_SEGREDO || ENTRA_CLIENT_SECRET || MS_CLIENT_SECRET))`.
// O campo `t:'hub'` e o segredo próprio impedem que um token do portal do cliente (api/config.js › pcAssina) valha aqui
// e o contrário. Sem nenhum segredo configurado não existe sessão: `hubAssina` falha e `hubVerifica` devolve null
// (nunca um segredo fixo de reserva). Trocar o segredo derruba as sessões abertas.
import crypto from 'node:crypto';
import { jiraBase, cacheGet, cacheSetTTL, jiraUsuariosTodos, json } from './util.js';
import { entraCfg, entraRedirectOk, entraTroca, entraValidaIdToken } from './entra.js';

const SESSAO_DIAS_PADRAO = 14;
const ID_CACHE_MIN = 10;   // /myself por par e-mail+token, em minutos

function segredo() {
  const s = process.env.HUB_SEGREDO || process.env.ENTRA_CLIENT_SECRET || process.env.MS_CLIENT_SECRET || '';
  if (!s) return null;
  return crypto.createHash('sha256').update(`hub-sessao|${s}`).digest();
}
const b64u = (b) => Buffer.from(b).toString('base64url');
const mac = (corpo, chave) => crypto.createHmac('sha256', chave).update(corpo).digest('base64url');

export function hubAssina({ accountId, email, nome, via } = {}, dias) {
  const chave = segredo();
  if (!chave) throw new Error('Sessão do Hub sem segredo: defina HUB_SEGREDO (ou ENTRA_CLIENT_SECRET / MS_CLIENT_SECRET) na Vercel.');
  const dd = (dias === undefined || dias === null || dias === '') ? NaN : Number(dias);
  const d = Number.isFinite(dd) ? dd : (Number(process.env.HUB_SESSAO_DIAS) > 0 ? Number(process.env.HUB_SESSAO_DIAS) : SESSAO_DIAS_PADRAO);
  const iat = Date.now(); const exp = iat + d * 86400000;
  const corpo = b64u(JSON.stringify({
    t: 'hub', sub: String(accountId || ''), email: String(email || '').toLowerCase(), nome: String(nome || ''), via: String(via || 'entra'), iat, exp,
  }));
  return { sessao: `${corpo}.${mac(corpo, chave)}`, exp };
}

export function hubVerifica(tok) {
  const chave = segredo();
  if (!chave) return null;
  const s = String(tok || ''); const i = s.indexOf('.');
  if (i <= 0) return null;
  const corpo = s.slice(0, i); const m = s.slice(i + 1);
  const esperado = Buffer.from(mac(corpo, chave)); const dado = Buffer.from(m);
  if (dado.length !== esperado.length || !crypto.timingSafeEqual(dado, esperado)) return null;
  try {
    const p = JSON.parse(Buffer.from(corpo, 'base64url').toString('utf8'));
    return (p && p.t === 'hub' && p.sub && Number(p.exp) > Date.now()) ? p : null;
  } catch (e) { return null; }
}

// Authorization: Bearer <sessao> → payload da sessão (ou null).
export function sessaoDoPedido(req) {
  const h = String((req && req.headers && (req.headers.authorization || req.headers.Authorization)) || '');
  const m = /^Bearer\s+(\S+)$/i.exec(h.trim());
  return m ? hubVerifica(m[1]) : null;
}

const VAZIO = (t) => { const s = String(t == null ? '' : t).trim(); return !s || s === 'undefined' || s === 'null'; };
// Credencial do Jira do pedido: corpo (email + token) e, se faltar, headers x-jira-*. Token vazio / 'undefined' / 'null' = ausente.
export function credJira(req, corpo) {
  const h = (req && req.headers) || {}; const b = (corpo && typeof corpo === 'object') ? corpo : {};
  const par = (e, t) => { const email = String(e == null ? '' : e).trim(); const token = String(t == null ? '' : t).trim(); return (email.includes('@') && !VAZIO(token)) ? { email, token } : null; };
  return par(b.email, b.token) || par(h['x-jira-email'], h['x-jira-token']);
}
export const authBasic = (email, token) => 'Basic ' + Buffer.from(`${email}:${token}`).toString('base64');

// /myself com cache de 10 min por digest do par (o token nunca é guardado).
async function confereMyself({ email, token }) {
  const ck = 'id:jira:' + crypto.createHash('sha256').update(`${email}|${token}`).digest('hex').slice(0, 32);
  const c = cacheGet(ck);
  if (c) return c;
  let base;
  try { base = jiraBase(); } catch (e) { return { ok: false, status: 502, erro: 'Jira não configurado no servidor.' }; }
  try {
    const r = await fetch(`${base}/rest/api/3/myself`, { headers: { Authorization: authBasic(email, token), Accept: 'application/json' } });
    if (r.status === 401 || r.status === 403) return { ok: false, status: 401, erro: 'Credenciais do Jira inválidas.' };
    if (!r.ok) return { ok: false, status: 502, erro: `Jira ${r.status}` };
    const me = await r.json().catch(() => ({}));
    return cacheSetTTL(ck, {
      ok: true, accountId: me.accountId || '', email: me.emailAddress || email, emailJira: String(me.emailAddress || '').toLowerCase(), nome: me.displayName || '',
    }, ID_CACHE_MIN);
  } catch (e) { return { ok: false, status: 502, erro: 'Falha ao validar no Jira.' }; }
}

const MSG_PRECISA_TOKEN = 'Para gravar no Jira, informe o seu token de API (uma vez neste aparelho).';
const MSG_SEM_IDENTIDADE = 'Identifique-se (Microsoft ou e-mail + token do Jira).';

// A porta única. opc = { exigeToken?, semConferir? } — contrato completo em plano-fable.md (1.2).
//   exigeToken:  rota que GRAVA no Jira com o token da pessoa — sessão sem token → 401 {precisaToken:true}.
//   semConferir: a própria escrita já prova a credencial; com token NÃO chama o /myself (nenhuma rota de escrita ganha uma ida ao Jira).
export async function identidade(req, corpo, opc = {}) {
  const cred = credJira(req, corpo);
  const ses = sessaoDoPedido(req);
  let tokenInvalido = false;
  if (cred) {
    if (opc.semConferir) return { ok: true, via: 'jira', email: cred.email, token: cred.token, auth: authBasic(cred.email, cred.token), conferido: false };
    const v = await confereMyself(cred);
    if (v.ok) return { ok: true, via: 'jira', accountId: v.accountId, email: v.email, emailJira: v.emailJira, nome: v.nome, token: cred.token, auth: authBasic(cred.email, cred.token) };
    if (!ses) return { ok: false, status: v.status || 401, erro: v.erro };   // token recusado sem sessão para ampará-lo: erro como sempre
    tokenInvalido = v.status === 401;   // sessão válida: segue por ela (Jira fora do ar também não derruba quem já entrou)
  }
  if (ses) {
    if (opc.exigeToken) return { ok: false, status: 401, erro: MSG_PRECISA_TOKEN, precisaToken: true, ...(tokenInvalido ? { tokenInvalido: true } : {}) };
    // a sessão vale enquanto a pessoa for usuário ATIVO do Jira (a lista tem cache de 30 min em util.js)
    let u;
    try { u = (await jiraUsuariosTodos()).ativos[ses.sub]; } catch (e) { return { ok: false, status: 502, erro: 'Não consegui conferir a sua conta no Jira agora — tente de novo.' }; }
    if (!u) return { ok: false, status: 401, erro: 'Sua conta não está mais ativa no Jira — entre de novo ou fale com a Dexterity.' };
    return { ok: true, via: 'entra', accountId: ses.sub, email: ses.email, emailJira: ses.email, nome: u.nome || ses.nome || '', ...(tokenInvalido ? { tokenInvalido: true } : {}) };
  }
  return { ok: false, status: 401, erro: MSG_SEM_IDENTIDADE, semCredencial: true };
}

// S5 (2026-11-28): o Jira recusou (401) o token da pessoa numa ESCRITA — token vencido/revogado. A resposta da rota vira HTTP 401 com
// `precisaToken` + `tokenInvalido`: o painel pede o token de novo e repete o pedido. 403 (sem permissão no projeto) NÃO passa por aqui.
// `erro` = a mensagem que a rota já dava; sem chamada extra ao Jira.
// ⚠ O painel REPETE o pedido inteiro ao receber isto — então só responda assim enquanto NADA foi gravado neste pedido (revisão do
// PR #250: num lote com uma fatia já criada, repetir duplicaria os tickets). Com escrita parcial, devolva a resposta de sempre da rota.
export function respostaTokenInvalido(res, erro, extra) {
  return json(res, 401, { ...(extra && typeof extra === 'object' ? extra : {}), ok: false, erro: String(erro || 'Sem permissão — token inválido/expirado ou sem acesso ao projeto.'), precisaToken: true, tokenInvalido: true });
}

// Para as rotas que GRAVAM no Jira com o token da pessoa e já provam a credencial na própria escrita (vincular, mover, transferir):
// responde e devolve null quando não passa. Sem sessão e sem token a resposta é a de sempre (400, `msgSem`); com sessão e sem token,
// 401 {ok:false, erro, precisaToken:true} — é o que faz o app pedir o token do Jira e repetir o pedido.
export async function idParaEscrever(req, res, corpo, msgSem) {
  if (!credJira(req, corpo) && !sessaoDoPedido(req)) { json(res, 400, { erro: msgSem }); return null; }
  const id = await identidade(req, corpo, { exigeToken: true, semConferir: true });
  if (!id.ok) { json(res, id.status || 401, id.precisaToken ? { ok: false, erro: id.erro, precisaToken: true } : { erro: id.erro }); return null; }
  return id;
}

// ---------------------------------------------------------------------------------------------- login com a Microsoft
const _tentativas = new Map();   // ip → [instantes]; melhor esforço, por instância
const LOGIN_LIMITE = 10; const LOGIN_JANELA_MS = 60000;
export function entraLimiteExcedido(ip) {
  const agora = Date.now();
  const l = (_tentativas.get(ip) || []).filter((t) => agora - t < LOGIN_JANELA_MS);
  l.push(agora); _tentativas.set(ip, l);
  if (_tentativas.size > 500) for (const [k, v] of _tentativas) if (!v.some((t) => agora - t < LOGIN_JANELA_MS)) _tentativas.delete(k);
  return l.length > LOGIN_LIMITE;
}

// POST ?auth=1 {acao:'entra', code, verifier, nonce, redirect} → { status, corpo }
export async function loginEntra(b) {
  const cfg = entraCfg();
  if (!cfg.ativo) return { status: 503, corpo: { ok: false, erro: 'O login com a Microsoft não está configurado neste painel.' } };
  const code = String((b && b.code) || '').trim(); const verifier = String((b && b.verifier) || '').trim();
  const nonce = String((b && b.nonce) || '').trim(); const redirect = String((b && b.redirect) || '').trim();
  if (!code || !verifier || !nonce || !redirect) return { status: 400, corpo: { ok: false, erro: 'Pedido incompleto (code, verifier, nonce e redirect).' } };
  if (!entraRedirectOk(redirect)) return { status: 400, corpo: { ok: false, erro: 'Endereço de retorno não autorizado.' } };
  const t = await entraTroca({ code, verifier, redirect });
  if (!t.ok) return { status: t.status === 503 ? 503 : 401, corpo: { ok: false, erro: t.erro || 'A Microsoft não aceitou o login.' } };
  const v = await entraValidaIdToken(t.id_token, { nonce });
  if (!v.ok) return { status: 401, corpo: { ok: false, erro: v.erro || 'Login da Microsoft inválido.' } };
  let ativos;
  try { ativos = (await jiraUsuariosTodos()).ativos; } catch (e) { return { status: 502, corpo: { ok: false, erro: 'Não consegui consultar os usuários do Jira agora — tente de novo.' } }; }
  const acc = Object.keys(ativos).find((a) => String(ativos[a].email || '').trim().toLowerCase() === v.email);
  if (!acc) {
    return { status: 403, corpo: { ok: false, semJira: true, email: v.email, erro: `A conta Microsoft ${v.email} não corresponde a um usuário ativo do Jira. Entre com o e-mail + token de API do Jira ou fale com a Dexterity.` } };
  }
  const nome = ativos[acc].nome || v.nome || v.email;
  const { sessao, exp } = hubAssina({ accountId: acc, email: v.email, nome, via: 'entra' });
  return { status: 200, corpo: { ok: true, sessao, exp, email: v.email, nome, accountId: acc, via: 'entra' } };
}
