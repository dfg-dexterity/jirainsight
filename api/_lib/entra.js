// Login com a Microsoft (Entra ID) — troca do code e validação do id_token (2026-11-28).
//
// Fluxo (cliente confidencial, plataforma "Web" no app do Entra que já serve ao Graph): o navegador faz o authorize com PKCE
// e `response_mode=fragment`; o servidor troca o `code` aqui (client_secret + code_verifier) e CONFERE o id_token por
// inteiro — nada que vem do navegador é aceito sem a assinatura da Microsoft. Sem dependência: node:crypto.
//
// Variáveis: **ENTRA_LOGIN=1 liga** (sem ela o botão não aparece — só depois de registrar a URI de redirecionamento no app do Entra);
// ENTRA_TENANT_ID / ENTRA_CLIENT_ID / ENTRA_CLIENT_SECRET (padrão: as do Graph, MS_*), ENTRA_REDIRECTS (lista, vírgula; padrão
// https://jirainsight.vercel.app/), ENTRA_AUTORIDADE (só para teste).
// O segredo do cliente NUNCA sai daqui: nem em `entraCfg`, nem em mensagem de erro.
import crypto from 'node:crypto';

export const ENTRA_DEPS = { fetch: (...a) => fetch(...a), agora: () => Date.now() };   // trocáveis em teste

const AUTORIDADE_PADRAO = 'https://login.microsoftonline.com';
const REDIRECT_PADRAO = 'https://jirainsight.vercel.app/';
const JWKS_TTL_MS = 6 * 3600 * 1000;
const FOLGA_RELOGIO_S = 300;
const RE_TENANT = /^[A-Za-z0-9][A-Za-z0-9.-]*$/;
const RE_GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const JWKS_REFAZ_MIN_MS = 60 * 1000;   // kid desconhecido: no máximo 1 releitura do JWKS por minuto (um kid inventado não vira martelo na Microsoft)

const env = (...nomes) => { for (const n of nomes) { const v = String(process.env[n] || '').trim(); if (v) return v; } return ''; };
const segredoCliente = () => env('ENTRA_CLIENT_SECRET', 'MS_CLIENT_SECRET');

export function entraCfg() {
  const tenant = env('ENTRA_TENANT_ID', 'MS_TENANT_ID'); const clientId = env('ENTRA_CLIENT_ID', 'MS_CLIENT_ID');
  const autoridade = (env('ENTRA_AUTORIDADE') || AUTORIDADE_PADRAO).replace(/\/+$/, '');
  const redirects = (env('ENTRA_REDIRECTS') || REDIRECT_PADRAO).split(',').map((s) => s.trim()).filter(Boolean);
  // LIGADO SÓ com ENTRA_LOGIN=1 (revisão): as MS_* do Graph já existem na Vercel — se bastassem, o botão apareceria para o time
  // inteiro ANTES de a URI de redirecionamento estar registrada no app do Entra, e todo clique terminaria no erro AADSTS50011.
  const ativo = process.env.ENTRA_LOGIN === '1' && RE_TENANT.test(tenant) && !!clientId && !!segredoCliente();
  return { ativo, tenant, clientId, autoridade, redirects };
}

// Allowlist exata. localhost/127.0.0.1 (qualquer porta) só quando ENTRA_AUTORIDADE está definida: é o Entra falso dos testes.
export function entraRedirectOk(uri) {
  const u = String(uri || '').trim(); if (!u) return false;
  const cfg = entraCfg();
  if (cfg.redirects.includes(u)) return true;
  return !!env('ENTRA_AUTORIDADE') && /^http:\/\/(localhost|127\.0\.0\.1):\d{2,5}(\/[^\s?#]*)?$/.test(u);
}

// Troca o code pelo id_token. Erros devolvem só o CÓDIGO do erro da Microsoft (sem error_description, que pode trazer rastros).
export async function entraTroca({ code, verifier, redirect }) {
  const cfg = entraCfg();
  if (!cfg.ativo) return { ok: false, status: 503, erro: 'O login com a Microsoft não está configurado.' };
  try {
    const r = await ENTRA_DEPS.fetch(`${cfg.autoridade}/${cfg.tenant}/oauth2/v2.0/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({
        client_id: cfg.clientId, client_secret: segredoCliente(), grant_type: 'authorization_code',
        code: String(code), redirect_uri: String(redirect), code_verifier: String(verifier), scope: 'openid profile email',
      }).toString(),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.id_token) {
      const cod = /^[a-z_]{3,40}$/.test(String(j.error || '')) ? ` (${j.error})` : '';
      return { ok: false, status: 401, erro: `A Microsoft não aceitou o login${cod}. Tente entrar de novo.` };
    }
    return { ok: true, id_token: String(j.id_token) };
  } catch (e) { return { ok: false, status: 502, erro: 'Não consegui falar com a Microsoft agora — tente de novo.' }; }
}

// ---- JWKS (cache de 6 h por autoridade+tenant; refaz 1× quando o kid não existe — rotação de chaves) ----
const _jwks = new Map();   // chave → { em, keys }
async function carregaJwks(cfg) {
  const r = await ENTRA_DEPS.fetch(`${cfg.autoridade}/${cfg.tenant}/discovery/v2.0/keys`, { headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error(`JWKS ${r.status}`);
  const j = await r.json();
  const keys = Array.isArray(j.keys) ? j.keys : [];
  _jwks.set(`${cfg.autoridade}|${cfg.tenant}`, { em: ENTRA_DEPS.agora(), keys });
  return keys;
}
async function chaveDe(cfg, kid) {
  const ck = `${cfg.autoridade}|${cfg.tenant}`;
  const c = _jwks.get(ck);
  let keys = c && ENTRA_DEPS.agora() - c.em < JWKS_TTL_MS ? c.keys : null; let fresco = false;
  if (!keys) { keys = await carregaJwks(cfg); fresco = true; }
  let k = keys.find((x) => x && x.kid === kid);
  if (!k && !fresco && ENTRA_DEPS.agora() - c.em >= JWKS_REFAZ_MIN_MS) { keys = await carregaJwks(cfg); k = keys.find((x) => x && x.kid === kid); }
  return (k && k.kty === 'RSA' && k.use !== 'enc') ? k : null;
}

// O emissor (iss) e o diretório (tid) esperados. As chaves de assinatura da Microsoft são COMUNS a todos os diretórios: é o
// par iss + tid que prova que o token é do NOSSO. Com o tenant configurado como GUID, os dois saem dele; configurado como
// domínio (contoso.onmicrosoft.com), o iss do token traz o GUID — aí o emissor vem do documento de descoberta (cache de 6 h).
const _emissor = new Map();   // chave → { em, iss, tid }
async function emissorDe(cfg) {
  if (RE_GUID.test(cfg.tenant)) return { iss: `${cfg.autoridade}/${cfg.tenant}/v2.0`, tid: cfg.tenant.toLowerCase() };
  const ck = `${cfg.autoridade}|${cfg.tenant}`;
  const c = _emissor.get(ck);
  if (c && Date.now() - c.em < JWKS_TTL_MS) return c;
  const r = await ENTRA_DEPS.fetch(`${cfg.autoridade}/${cfg.tenant}/v2.0/.well-known/openid-configuration`, { headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error(`descoberta ${r.status}`);
  const j = await r.json();
  const iss = String((j && j.issuer) || '');
  const m = /^(.+)\/([0-9a-f-]{36})\/v2\.0$/i.exec(iss);
  if (!m || m[1] !== cfg.autoridade || !RE_GUID.test(m[2])) throw new Error('descoberta sem emissor de diretório único');
  const v = { em: Date.now(), iss, tid: m[2].toLowerCase() };
  _emissor.set(ck, v);
  return v;
}
export function entraLimpaCache() { _jwks.clear(); _emissor.clear(); }

const dec = (s) => JSON.parse(Buffer.from(String(s), 'base64url').toString('utf8'));
const ERRO = (erro) => ({ ok: false, erro });

// Valida o id_token: alg RS256 (nunca none/HS*), assinatura pelo JWKS, iss/aud/tid, exp/nbf (folga de 5 min) e nonce.
export async function entraValidaIdToken(idToken, { nonce } = {}) {
  const cfg = entraCfg();
  if (!cfg.ativo) return ERRO('O login com a Microsoft não está configurado.');
  const partes = String(idToken || '').split('.');
  if (partes.length !== 3 || !partes[2]) return ERRO('Token da Microsoft malformado.');
  let h; let c;
  try { h = dec(partes[0]); c = dec(partes[1]); } catch (e) { return ERRO('Token da Microsoft ilegível.'); }
  if (!h || h.alg !== 'RS256' || !h.kid) return ERRO('Token da Microsoft com algoritmo não aceito.');
  if (!nonce) return ERRO('Pedido sem nonce.');
  let jwk;
  try { jwk = await chaveDe(cfg, String(h.kid)); } catch (e) { return ERRO('Não consegui obter as chaves da Microsoft agora — tente de novo.'); }
  if (!jwk) return ERRO('Chave de assinatura desconhecida.');
  let ok = false;
  try {
    const pub = crypto.createPublicKey({ key: jwk, format: 'jwk' });
    ok = crypto.verify('RSA-SHA256', Buffer.from(`${partes[0]}.${partes[1]}`), pub, Buffer.from(partes[2], 'base64url'));
  } catch (e) { ok = false; }
  if (!ok) return ERRO('Assinatura do token da Microsoft inválida.');
  if (!c || typeof c !== 'object') return ERRO('Token da Microsoft ilegível.');
  let em;
  try { em = await emissorDe(cfg); } catch (e) { return ERRO('Não consegui conferir o diretório da Microsoft agora — tente de novo.'); }
  if (c.iss !== em.iss) return ERRO('Token da Microsoft de outro emissor.');
  if (c.aud !== cfg.clientId) return ERRO('Token da Microsoft de outro aplicativo.');
  if (String(c.tid || '').toLowerCase() !== em.tid) return ERRO('Token da Microsoft de outro diretório.');
  const agora = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(Number(c.exp)) || agora > Number(c.exp) + FOLGA_RELOGIO_S) return ERRO('Token da Microsoft expirado.');
  if (c.nbf !== undefined && agora < Number(c.nbf) - FOLGA_RELOGIO_S) return ERRO('Token da Microsoft ainda não é válido.');
  if (String(c.nonce || '') !== String(nonce)) return ERRO('Token da Microsoft não é deste pedido de login.');
  const email = String(c.email || c.preferred_username || '').trim().toLowerCase();
  if (!email.includes('@')) return ERRO('O token da Microsoft não traz um e-mail.');
  return { ok: true, email, nome: String(c.name || ''), oid: String(c.oid || '') };
}
