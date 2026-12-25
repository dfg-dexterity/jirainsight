// Marcas de mudança ENTRE instâncias (2026-11-28, "gravar mais rápido"): substitui o `nocache=1` de 21 min / 6 min que o painel
// mandava depois de cada escrita.
//
// O problema: cada função da Vercel tem o seu cache em memória (util.js) — o `cacheClear` de quem gravou não alcança as outras
// instâncias, então o painel passou a pedir `nocache=1` por 21 min depois de lançar horas e 6 min depois de mudar um ticket, e
// quem aponta o dia inteiro vivia sem cache (a leitura mais cara do sistema: Clockwork paginado + Jira). A saída: quem ESCREVE
// deixa uma marca com a hora (Supabase, visível a todas as instâncias) e quem LÊ confere se o seu cache nasceu depois dela.
//
// Formato v1 — DUAS linhas em `jirainsight_config` (nunca na `cfg`; o GET normal só devolve `id=default`):
//     marcas_horas   {em: <ms>}   worklog criado/movido/apagado
//     marcas_listas  {em: <ms>}   ticket criado/editado/movido/transicionado/excluído (e, por tabela, toda mudança de horas)
// Por que duas linhas e não uma `{horas, listas}`: o upsert do Supabase troca a coluna `data` INTEIRA — tocar `listas` apagaria
// `horas` (e vice-versa) sem uma leitura antes, e ler antes soma uma ida ao caminho da escrita. Cada tipo na sua linha, um
// único POST em lote (`on_conflict=id`), nunca lê, nunca apaga o outro. A leitura traz as duas numa consulta só (`id=in.(…)`).
//
// Regras:
//   • `marcaToca` NUNCA lança e tem teto de 1,5 s; roda EM PARALELO com a escrita no Jira (`comMarca` / `Promise.all`).
//   • `marcasLe` guarda o resultado 3 s em memória (e compartilha a leitura em voo); falha → { ok:false } e o chamador serve o
//     cache como sempre (sem o cabeçalho `X-JI-Marcas`).
//   • Dentro da folga, o cache criado depois da marca vale só por `MARCA_PROVISORIO` (20 s / 5 s) — ver a constante.
//   • Cache só vale (pelo TTL inteiro) se foi criado DEPOIS de `marca + folga` — a folga cobre o atraso do Clockwork (horas, 90 s) e do índice de
//     busca do Jira (listas, 15 s). Marca a mais só custa uma releitura; marca a menos seria dado velho: na dúvida, toca.
//   • `X-JI-Marcas: 1` na resposta = "este servidor confere as marcas": o painel então dispensa o `nocache` (01-nucleo.js).
//   • Leituras iguais ao mesmo tempo na mesma instância = UMA (`cacheOuCalcula`, promessa em voo por chave). Quem chega depois só pega
//     carona numa leitura que já lhe serviria se estivesse no cache — a mesma regra das marcas, pelo instante em que ela começou.
//   • `Server-Timing` (medição de produção para a próxima rodada) sai pelo mesmo gancho (`medeResposta`).
import { cacheGetMeta, cacheSet, cacheSetTTL } from './util.js';
import { lerEnv, novoMedidor, orcamento } from './rede.js';

export const MARCA_FOLGA = { horas: 90_000, listas: 15_000 };
// Dentro da folga, o cache criado DEPOIS da marca vale por este tempo curto (revisão): a marca é do TIME inteiro — sem isto, toda
// leitura de qualquer pessoa nos 90 s depois de cada lançamento iria ao Clockwork (com o time apontando o dia todo, o cache quase
// não existiria). Com isto, é no máximo uma releitura por chave e instância a cada 20 s (horas) / 5 s (listas) enquanto a folga dura.
export const MARCA_PROVISORIO = { horas: 20_000, listas: 5_000 };
export const MARCA_TETO_MS = 1500;
export const MARCA_DEPS = { agora: () => Date.now() };   // relógio da regra do provisório, trocável em teste
const IDS = { horas: 'marcas_horas', listas: 'marcas_listas' };
const TABELA = 'jirainsight_config';
const MEMO_MS = 3000;
const LONGA_MS = 10_000;   // escrita que demorou isto: a marca do começo ficou velha — toca de novo no fim

function sb() {
  const base = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const key = process.env.SUPABASE_ANON_KEY || '';
  return base && key ? { base, headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' } } : null;
}
// Corrida contra o teto: devolve null (e aborta o pedido) em vez de esperar.
async function comTeto(fazer, ms = MARCA_TETO_MS) {
  const ctl = new AbortController(); let t;
  try {
    return await Promise.race([
      fazer(ctl.signal),
      new Promise((res) => { t = setTimeout(() => { ctl.abort(); res(null); }, ms); }),
    ]);
  } finally { clearTimeout(t); }
}

// ------------------------------------------------------------------------------------------------ leitura
let _memo = null;      // { em, v }
let _emVoo = null;     // leitura em andamento (compartilhada)
export function marcasZeraMemo() { _memo = null; _emVoo = null; }

export async function marcasLe() {
  if (_memo && Date.now() - _memo.em < MEMO_MS) return _memo.v;
  if (_emVoo) return _emVoo;
  const p = (async () => {
    let v = { ok: false };
    try {
      const s = sb();
      if (s) {
        const r = await comTeto((signal) => fetch(`${s.base}/rest/v1/${TABELA}?id=in.(${IDS.horas},${IDS.listas})&select=id,data`, { headers: s.headers, signal }));
        if (r && r.ok) {
          const rows = await r.json().catch(() => null);
          if (Array.isArray(rows)) {
            const ms = (id) => { const x = rows.find((y) => y && y.id === id); return Number(x && x.data && x.data.em) || 0; };
            v = { ok: true, horas: ms(IDS.horas), listas: ms(IDS.listas) };
          }
        }
      }
    } catch (e) { v = { ok: false }; }
    return v;
  })();
  _emVoo = p;
  try { const v = await p; _memo = { em: Date.now(), v }; return v; }
  finally { if (_emVoo === p) _emVoo = null; }
}

// criadoEm >= marca + folga (marca 0 = nunca houve escrita registrada).
export function cacheValeDepoisDaMarca(criadoEmMs, marcaMs, folgaMs) {
  const m = Number(marcaMs) || 0;
  if (!m) return true;
  return Number(criadoEmMs) >= m + (Number(folgaMs) || 0);
}

// ------------------------------------------------------------------------------------------------ escrita
// tipos: 'horas' | 'listas' | ['horas','listas']. Nunca lança.
export async function marcaToca(tipos) {
  try {
    const s = sb();
    if (!s) return false;
    const lista = [...new Set((Array.isArray(tipos) ? tipos : [tipos]).filter((t) => IDS[t]))];
    if (!lista.length) return false;
    const agora = Date.now();
    const rows = lista.map((t) => ({ id: IDS[t], data: { em: agora }, updated_at: new Date(agora).toISOString() }));
    _memo = null;   // a próxima leitura desta instância já enxerga a marca
    const r = await comTeto((signal) => fetch(`${s.base}/rest/v1/${TABELA}?on_conflict=id`, {
      method: 'POST', headers: { ...s.headers, Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(rows), signal,
    }));
    _memo = null;
    return !!(r && r.ok);
  } catch (e) { return false; }
}

// A escrita (uma Promise já em andamento) e a marca andam JUNTAS: a latência é a da mais lenta, não a soma.
// Escrita longa (> 10 s): toca de novo no fim, para a marca não ficar mais velha que o dado.
export async function comMarca(tipos, escrita) {
  const t0 = Date.now();
  const [r] = await Promise.all([escrita, marcaToca(tipos)]);
  if (Date.now() - t0 > LONGA_MS) await marcaToca(tipos);
  return r;
}

// ------------------------------------------------------------------------------------------------ medição / cabeçalhos
// Gancho em res.end: `Server-Timing: total;dur=<ms>[, cache;desc="hit|miss|marca|voo"][, cw;dur=<ms somados>;desc="n=<pedidos>"][, jira;…]`
// e `X-JI-Marcas: 1`. Não mexe no json() do util. `cw`/`jira` = os pedidos que ESTE pedido fez às origens (quem pegou carona não fez nenhum).
export function medeResposta(res, { tipo } = {}) {
  const ctx = { t0: Date.now(), tipo: tipo || null, cache: '', marcasOk: false, marcasP: null, med: novoMedidor() };
  if (tipo) { ctx.marcasP = marcasLe().then((m) => { ctx.m = m; return m; }, () => ({ ok: false })); }
  const fim = res.end;
  res.end = function fimMedido(...a) {
    try {
      if (!res.headersSent) {
        const partes = [`total;dur=${Date.now() - ctx.t0}`];
        if (ctx.cache) partes.push(`cache;desc="${ctx.cache}"`);
        for (const [nome, c] of Object.entries(ctx.med)) if (c.n > 0) partes.push(`${nome};dur=${Math.round(c.ms)};desc="n=${c.n}"`);
        res.setHeader('Server-Timing', partes.join(', '));
        if (ctx.marcasOk) res.setHeader('X-JI-Marcas', '1');
      }
    } catch (e) { /* medição nunca derruba a resposta */ }
    return fim.apply(this, a);
  };
  return ctx;
}

// O `ctl` que a rota passa às leituras: orçamento contado do INÍCIO do pedido (variável ausente ou 0 = padrão) e o medidor do Server-Timing.
export const ctlDaRota = (ctx, variavel, padraoMs) => ({ orc: orcamento(lerEnv(variavel, padraoMs) || padraoMs, ctx.t0), med: ctx.med });

// Dado lido a partir de `em` serve para este pedido? Marca ilegível = serve, como sempre. `m` = o resultado de ctx.marcasP.
function serveDepoisDaMarca(ctx, m, em) {
  if (!m || !m.ok) return true;
  const marca = m[ctx.tipo];
  return cacheValeDepoisDaMarca(em, marca, MARCA_FOLGA[ctx.tipo])
    || (em >= marca && MARCA_DEPS.agora() - em < MARCA_PROVISORIO[ctx.tipo]);
}

// Lê o cache conferindo a marca do tipo. nocache → null (e `miss`). Uma leitura de marcas por pedido (a de `medeResposta`).
export async function cacheLe(ctx, ck, nocache) {
  if (nocache) { ctx.cache = 'miss'; return null; }
  const e = cacheGetMeta(ck);
  if (!e) { ctx.cache = 'miss'; return null; }
  const m = await ctx.marcasP;
  if (m && m.ok) ctx.marcasOk = true;
  if (!serveDepoisDaMarca(ctx, m, e.em)) { ctx.cache = 'marca'; return null; }
  ctx.cache = 'hit';
  return e.v;
}
// Grava o cache com o instante em que o PEDIDO começou (conservador: uma leitura longa não "rejuvenesce" o dado) e fecha o
// estado do cabeçalho X-JI-Marcas. `minutos` ausente = TTL padrão do util. Se o cache já tem uma leitura que começou DEPOIS desta
// (um ↻ que terminou antes), ela fica: o pedido recebe o que leu, mas não troca o dado novo pelo velho.
export async function cacheGrava(ctx, ck, payload, minutos) {
  const m = await ctx.marcasP;
  if (m && m.ok) ctx.marcasOk = true;
  const atual = cacheGetMeta(ck);
  if (atual && atual.em > ctx.t0) return payload;
  return minutos ? cacheSetTTL(ck, payload, minutos, ctx.t0) : cacheSet(ck, payload, ctx.t0);
}

// ------------------------------------------------------------------------------------------------ cache + promessa em voo
const _voos = new Map();   // chave do cache → { t0, p }: a leitura em andamento mais recente (t0 = início do pedido que a fez)
export function voosZera() { _voos.clear(); }   // só para teste

// O payload do cache, de uma leitura igual em andamento, ou de `calcula()` (que então vai para o cache e serve de carona).
//   • nocache: nunca pega carona, mas a leitura dele passa a ser a que dá carona aos pedidos normais seguintes.
//   • Falha: nada entra no cache e todos os que esperavam recebem o mesmo erro.
//   • Entre conferir (cache e mapa) e registrar a promessa NÃO pode haver await: dois pedidos passariam juntos.
export async function cacheOuCalcula(ctx, ck, nocache, calcula, minutos) {
  ctx.cache = 'miss';
  if (!nocache && (cacheGetMeta(ck) || _voos.has(ck))) {
    const m = await ctx.marcasP;   // só espera pelas marcas quando há algo a conferir
    if (m && m.ok) ctx.marcasOk = true;
    const e = cacheGetMeta(ck);
    if (e && serveDepoisDaMarca(ctx, m, e.em)) { ctx.cache = 'hit'; return e.v; }
    const voo = _voos.get(ck);
    if (voo && serveDepoisDaMarca(ctx, m, voo.t0)) { ctx.cache = 'voo'; return voo.p; }
    if (e) ctx.cache = 'marca';
  }
  const voo = { t0: ctx.t0, p: (async () => cacheGrava(ctx, ck, await calcula(), minutos))() };
  _voos.set(ck, voo);
  const sai = () => { if (_voos.get(ck) === voo) _voos.delete(ck); };
  voo.p.then(sai, sai);   // também é o tratador da rejeição
  return voo.p;
}
