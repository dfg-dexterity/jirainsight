// 🪪 Identidade de workflow do GitHub Actions (OIDC) — fonte ÚNICA da conferência.
//
// Para que serve: outro app da Dexterity (ex.: a Configuração TRM) publica as novidades dele no canal
// "Avisos Gerais" pelo `POST /api/teams {aviso}`. Antes, só entrava quem tinha o CRON_SECRET do Hub — um
// segredo que abre também as rotinas agendadas, e que teria de ser copiado para cada repositório.
// Aqui o workflow se identifica pelo token que o PRÓPRIO GitHub assina para aquela execução: não há
// segredo guardado em lugar nenhum, e o token só vale para o aviso (ver `api/teams.js`).
//
// O que é conferido, nesta ordem (qualquer falha = recusado):
//   1. formato JWT, `alg` RS256 (nunca none/HS*) e `kid`;
//   2. assinatura pela chave pública do GitHub (JWKS em cache de 6 h; kid desconhecido relê no máximo 1×/min);
//   3. `iss` = GH_OIDC_ISS e `aud` = GH_OIDC_AUD (um token pedido para outro destino não serve aqui);
//   4. `exp`/`nbf` (folga de 60 s);
//   5. `repository` na lista permitida, `repository_owner_id` = o dono esperado (o NOME de uma conta pode
//      ser reaproveitado por outra pessoa; o id não), `ref` = refs/heads/main, `event_name` ∈ push ·
//      workflow_dispatch e `job_workflow_ref` = o workflow de novidades daquele repositório, na main
//      (`<dono>/<repo>/.github/workflows/novidades-teams.yml@refs/heads/main`) — só ESSE workflow, e só o
//      código que já está na main. Outro workflow do mesmo repositório, mesmo com `id-token`, não entra.
//      As claims têm de ser texto (e `exp` número): lista ou objeto no lugar é recusado.
//
// Chaves do GitHub: uma leitura em voo por vez; se a releitura falha e há uma cópia antiga, vale a antiga;
// sem cópia nenhuma, a falha não é repetida por 15 s (um Bearer inventado não vira martelo no GitHub).
//
// Configuração (todas opcionais):
//   AVISOS_OIDC_REPOS    lista `dono/repo` separada por vírgula (padrão: REPOS_PADRAO); `nenhum` desliga.
//   AVISOS_OIDC_DONO_ID  id numérico da conta dona dos repositórios (padrão: DONO_ID_PADRAO).
//
// Resposta: { ok:true, repo, ref, evento, execucao } | { ok:false, motivo, assinado }.
// `assinado:true` = o token É do GitHub (assinatura, emissor e destino conferem) e foi recusado por outra
// regra — só nesse caso quem chama pode devolver o `motivo` (ajuda o dono do workflow sem dar pista a estranhos).
// Exceção: `sem-chaves` (o Hub não conseguiu ler as chaves do GitHub) pode ser dito a qualquer um — não revela nada do token.
import crypto from 'node:crypto';

export const GH_OIDC_ISS = 'https://token.actions.githubusercontent.com';
export const GH_OIDC_AUD = 'dexterity-hub-avisos';
const JWKS_URL = `${GH_OIDC_ISS}/.well-known/jwks`;
const JWKS_TTL_MS = 6 * 3600 * 1000;
const JWKS_REFAZ_MIN_MS = 60 * 1000;
const JWKS_TEMPO_MS = 4000;
const FOLGA_RELOGIO_S = 60;
const TOKEN_MAX = 8192;                       // um token do GitHub tem ~1,5 KB; acima disto nem é lido
const REPOS_PADRAO = 'dfg-dexterity/sapimg';
const DONO_ID_PADRAO = '217345959';           // conta dfg-dexterity
const REF_ACEITA = 'refs/heads/main';
const EVENTOS_ACEITOS = new Set(['push', 'workflow_dispatch']);
const WORKFLOW_ACEITO = '.github/workflows/novidades-teams.yml';   // o mesmo nome de arquivo em todo app que avisa
const JWKS_FALHA_MIN_MS = 15 * 1000;
const RE_REPO = /^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9._-]+$/;

export const GH_OIDC_DEPS = { fetch: (...a) => fetch(...a), agora: () => Date.now() };

export function ghOidcCfg() {
  const bruto = String(process.env.AVISOS_OIDC_REPOS || '').trim() || REPOS_PADRAO;
  const repos = /^(nenhum|off|0)$/i.test(bruto) ? [] : bruto.split(',').map((s) => s.trim().toLowerCase()).filter((s) => RE_REPO.test(s));
  const donoId = String(process.env.AVISOS_OIDC_DONO_ID || '').trim() || DONO_ID_PADRAO;
  return { repos, donoId, ativo: repos.length > 0 };
}

let _jwks = null;        // { em, keys }
let _jwksEmVoo = null;   // uma leitura por vez (10 pedidos a frio = 1 ida ao GitHub)
let _jwksFalhaEm = 0;    // última leitura que falhou
function carregaJwks() {
  if (_jwksEmVoo) return _jwksEmVoo;
  _jwksEmVoo = (async () => {
    try {
      const r = await GH_OIDC_DEPS.fetch(JWKS_URL, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(JWKS_TEMPO_MS) });
      if (!r.ok) throw new Error(`JWKS ${r.status}`);
      const j = await r.json();
      const keys = Array.isArray(j && j.keys) ? j.keys : [];
      if (!keys.length) throw new Error('JWKS vazio');
      _jwks = { em: GH_OIDC_DEPS.agora(), keys }; _jwksFalhaEm = 0;
      return keys;
    } catch (e) { _jwksFalhaEm = GH_OIDC_DEPS.agora(); throw e; } finally { _jwksEmVoo = null; }
  })();
  return _jwksEmVoo;
}
const podeTentar = () => !_jwksFalhaEm || GH_OIDC_DEPS.agora() - _jwksFalhaEm >= JWKS_FALHA_MIN_MS;
async function chaveDe(kid) {
  const c = _jwks; const agora = GH_OIDC_DEPS.agora();
  let keys = c ? c.keys : null;
  const vencido = !c || agora - c.em >= JWKS_TTL_MS;
  let fresco = false;
  if (vencido) {
    if (podeTentar()) { try { keys = await carregaJwks(); fresco = true; } catch (e) { if (!keys) throw e; } }   // releitura falhou: vale a cópia antiga
    else if (!keys) throw new Error('JWKS indisponível');
  }
  let k = keys.find((x) => x && x.kid === kid);
  // kid que não está na cópia: o GitHub pode ter girado as chaves — relê, no máximo 1×/min (e nunca logo depois de uma falha)
  if (!k && !fresco && c && agora - c.em >= JWKS_REFAZ_MIN_MS && podeTentar()) {
    try { keys = await carregaJwks(); k = keys.find((x) => x && x.kid === kid); } catch (e) { /* segue sem a chave */ }
  }
  return (k && k.kty === 'RSA' && k.use !== 'enc') ? k : null;
}
export function ghOidcLimpaCache() { _jwks = null; _jwksEmVoo = null; _jwksFalhaEm = 0; }

const dec = (s) => JSON.parse(Buffer.from(String(s), 'base64url').toString('utf8'));
const NAO = (motivo, assinado = false) => ({ ok: false, motivo, assinado });

// Tira o "Bearer " do cabeçalho; devolve '' quando o que veio não tem cara de JWT (3 partes em base64url).
export function ghOidcDoBearer(auth) {
  const m = /^Bearer\s+([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/.exec(String(auth || ''));
  return m && m[1].length <= TOKEN_MAX ? m[1] : '';
}

export async function ghOidcValida(token) {
  const cfg = ghOidcCfg();
  if (!cfg.ativo) return NAO('desligado');
  const t = String(token || '');
  if (!t || t.length > TOKEN_MAX) return NAO('malformado');
  const partes = t.split('.');
  if (partes.length !== 3 || !partes[2]) return NAO('malformado');
  let h; let c;
  try { h = dec(partes[0]); c = dec(partes[1]); } catch (e) { return NAO('ilegivel'); }
  if (!h || typeof h !== 'object' || h.alg !== 'RS256' || !h.kid) return NAO('algoritmo');
  if (!c || typeof c !== 'object' || Array.isArray(c)) return NAO('ilegivel');
  let jwk;
  try { jwk = await chaveDe(String(h.kid)); } catch (e) { return NAO('sem-chaves'); }
  if (!jwk) return NAO('chave-desconhecida');
  let ok = false;
  try {
    const pub = crypto.createPublicKey({ key: jwk, format: 'jwk' });
    ok = crypto.verify('RSA-SHA256', Buffer.from(`${partes[0]}.${partes[1]}`), pub, Buffer.from(partes[2], 'base64url'));
  } catch (e) { ok = false; }
  if (!ok) return NAO('assinatura');
  if (c.iss !== GH_OIDC_ISS) return NAO('emissor');
  if (c.aud !== GH_OIDC_AUD) return NAO('destino');
  // Daqui para baixo o token É do GitHub e foi pedido para este destino: o motivo pode ser dito a quem chamou.
  const agora = Math.floor(GH_OIDC_DEPS.agora() / 1000);
  if (typeof c.exp !== 'number' || !Number.isFinite(c.exp) || agora > c.exp + FOLGA_RELOGIO_S) return NAO('expirado', true);
  if (c.nbf !== undefined && !(typeof c.nbf === 'number' && agora >= c.nbf - FOLGA_RELOGIO_S)) return NAO('ainda-nao-vale', true);
  const txt = (v) => (typeof v === 'string' ? v : '');
  const repo = txt(c.repository).toLowerCase();
  if (!repo || !cfg.repos.includes(repo)) return NAO('repositorio-nao-permitido', true);
  if (!txt(c.repository_owner_id) || c.repository_owner_id !== cfg.donoId) return NAO('dono-nao-confere', true);
  if (c.ref !== REF_ACEITA) return NAO('fora-da-main', true);
  if (!EVENTOS_ACEITOS.has(txt(c.event_name))) return NAO('evento-nao-aceito', true);
  if (txt(c.job_workflow_ref).toLowerCase() !== `${repo}/${WORKFLOW_ACEITO}@${REF_ACEITA}`) return NAO('workflow-nao-permitido', true);
  return { ok: true, repo, ref: c.ref, evento: c.event_name, execucao: txt(c.run_id) };
}
