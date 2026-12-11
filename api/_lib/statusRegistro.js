// 📌 REGISTRO SEMANAL DO STATUS REPORT (2026-12-11) — "o status report da semana de 07/12 foi este", guardado para consulta depois.
// A SITUAÇÃO do projeto (`sr_<KEY>`, api/config.js) é uma linha que cada "Salvar" sobrescreve; aqui fica o REGISTRO: um por projeto e por semana
// (seg → dom), com semáforo, resumo, o que foi feito, os principais riscos, as atividades da próxima semana e os números do momento.
//
// FORMATO v1 — linhas de `jirainsight_config` (NUNCA na cfg, nunca descem pelo GET normal). O prefixo é `strep`, que NÃO casa com o
// `id=like.sr_*` da leitura em lote das situações (o `_` do LIKE é curinga: "sr" + 1 caractere) — linha nova não pode começar por `sr`.
//   id   = `strep_<KEY>_<AAAA-MM-DD>`  (a segunda-feira da semana)
//   data = { v:1, proj, sem, de, ate, em, por:{accountId,nome}, n, idem, retro?:true,
//            regs:[{em, por(nome), saude}] (≤ 20, uma por gravação, a mais nova primeiro),
//            saude:'verde'|'amarelo'|'vermelho', saudeOrigem:'manual'|'auto', saudeAuto:{saude, motivo ≤ 200},
//            resumo ≤ 1500, feito ≤ 1500,
//            riscos:[{t ≤ 300, nivel:'alto'|'medio'|'baixo', acao ≤ 300, quem ≤ 80}] (≤ 12),
//            atividades:[{t ≤ 200, quando:'AAAA-MM-DD'|'', quem ≤ 80, k?:'ACME-12'}] (≤ 20),
//            numeros:{vencidos, semana, proxima, bugs, mudos, total, horas:{plan,real}|null}   // inteiros ≥ 0 ou null (null = não informado, nunca 0) }
//   teto 24 KB (413). Sem poda: o registro é histórico.
//   id   = `strepx_<KEY>`  (índice do projeto)
//   data = { v:1, proj, ult:{sem,em,por,saude}, itens:[{sem, em, por(nome), saude, nR, nA, n}] }  (desc por `sem`, teto 1040 = 20 anos; só o ÍNDICE é cortado)
//
// Semanas ABERTAS (podem ser gravadas/refeitas) = a corrente e a anterior, segunda-feira em horário de São Paulo; registro da anterior ganha `retro:true`.
// Identidade: a mesma da situação (planAuth em api/config.js); aqui só chega `quem` já conferido. Nenhuma resposta traz accountId, e-mail ou R$.
//
// Rotas (api/config.js › srrRota, sem função nova) — todas `Cache-Control: no-store`:
//   GET  ?srreg=KEY                 → { ok, proj, abertas:[corrente, anterior], itens:[…do índice] }          (sem índice: itens:[]; registro que o índice não tem — gravação que
//                                     falhou no índice — é COMPLETADO aqui a partir das linhas `strep_<KEY>_*`, e o índice é regravado)
//   GET  ?srreg=KEY&sem=AAAA-MM-DD  → { ok, proj, sem, rev, dados }                                           (dados:null se não existe)
//   POST ?srreg=1 {acao:'registrar', proj, sem, idem, baseReg, baseSit, atualizarSituacao, dados}
//        → { ok, proj, sem, rev, dados, indice:true|false, situacao:{ok,rev,dados}|{ok:false,conflito:true}|null }
//        → { ok:true, ja:true, … }                       se o `idem` já é o do registro gravado E o conteúdo enviado é o mesmo gravado (reenvio depois de falha de rede);
//          mesmo `idem` com conteúdo DIFERENTE = a pessoa corrigiu o texto antes de reenviar: grava normalmente (sem conferir `baseReg` — o registro lido é o dela mesma)
//        → { ok:false, conflito:true, onde:'registro'|'situacao', atual:{rev,dados} }   200, NADA gravado
//        400 semana não é segunda / está fechada / dados inválidos · 413 grande demais · 401 sem identidade · 502 banco fora.
//   Ordem: valida → registro → índice → situação (sem transação no PostgREST; o pior caso é registro salvo com a situação antiga, dito em `situacao`).
export const SRR_DEPS = { fetch: (...a) => globalThis.fetch(...a), agora: () => new Date() };
const TABELA = 'jirainsight_config';
export const SRR_MAX_BYTES = 24576;
export const SRR_MAX_REGS = 20;
export const SRR_MAX_RISCOS = 12;
export const SRR_MAX_ATIVIDADES = 20;
export const SRR_IDX_MAX = 1040;
export const SRR_IDX_LIMITE = 1000;
export const RE_SRR_ID = /^strep_([A-Z][A-Z0-9_]*)_(\d{4}-\d{2}-\d{2})$/;
export const RE_SRR_IDX = /^strepx_([A-Z][A-Z0-9_]*)$/;
const RE_PROJ = /^[A-Z][A-Z0-9_]*$/;
const RE_DATA = /^\d{4}-\d{2}-\d{2}$/;
const RE_IDEM = /^[A-Za-z0-9_-]{8,64}$/;
const RE_KEY = /^[A-Z][A-Z0-9_]*-\d+$/;
const SAUDES = ['verde', 'amarelo', 'vermelho'];
const NIVEIS = ['alto', 'medio', 'baixo'];
const NUM_CHAVES = ['vencidos', 'semana', 'proxima', 'bugs', 'mudos', 'total'];

const emMs = (s) => { const t = Date.parse(String(s || '')); return Number.isFinite(t) ? t : null; };
const corta = (v, n) => (v == null ? '' : String(v)).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ').trim().slice(0, n);
const dataOk = (s) => { if (!RE_DATA.test(String(s || ''))) return false; const t = Date.parse(`${s}T12:00:00Z`); return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === s; };
const addDias = (iso, n) => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };

export const srrId = (proj, sem) => `strep_${proj}_${sem}`;
export const srrIdxId = (proj) => `strepx_${proj}`;
export const srrProjValido = (p) => RE_PROJ.test(String(p || ''));

/** Segunda-feira da semana de uma data AAAA-MM-DD ('' se a data é inválida). PURA. */
export function srrSegunda(iso) {
  if (!dataOk(iso)) return '';
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() - ((dt.getUTCDay() + 6) % 7));
  return dt.toISOString().slice(0, 10);
}
/** As semanas que ainda aceitam registro: [corrente, anterior] (segundas). `hojeSP` = dia de São Paulo. PURA. */
export function srrSemanasAbertas(hojeSP) {
  const corrente = srrSegunda(hojeSP);
  return corrente ? [corrente, addDias(corrente, -7)] : [];
}

const erro = (msg) => ({ ok: false, erro: msg });

/** JSON com as chaves em ordem alfabética (o jsonb do Postgres reordena as chaves; a comparação não pode depender da ordem). PURA. */
const canon = (v) => {
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}`;
  return JSON.stringify(v === undefined ? null : v);
};
const CAMPOS_CONTEUDO = ['saude', 'saudeOrigem', 'saudeAuto', 'resumo', 'feito', 'riscos', 'atividades', 'numeros'];
/** O conteúdo que a pessoa enviou (`lim.dados`, já limpo) é o que está gravado? PURA. */
export function srrMesmoConteudo(gravado, enviado) {
  const g = (gravado && typeof gravado === 'object') ? gravado : {};
  const e = (enviado && typeof enviado === 'object') ? enviado : {};
  return CAMPOS_CONTEUDO.every((k) => canon(g[k]) === canon(e[k]));
}

function limpaNumero(v, nome, arred) {
  if (v == null || v === '') return { v: null };
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1e6) return { erro: `Número inválido em ${nome}.` };
  if (!arred && !Number.isInteger(v)) return { erro: `Número inválido em ${nome}.` };
  return { v: arred ? Math.round(v * 100) / 100 : v };
}

/** Valida e corta os `dados` de um registro (o que a pessoa digitou + os números da tela). PURA → { ok, dados } | { ok:false, erro } (em português). */
export function srrLimpa(src) {
  const s = (src && typeof src === 'object' && !Array.isArray(src)) ? src : {};
  const saude = String(s.saude == null ? '' : s.saude);
  if (!SAUDES.includes(saude)) return erro('Semáforo inválido.');
  const saudeOrigem = s.saudeOrigem == null || s.saudeOrigem === '' ? 'manual' : String(s.saudeOrigem);
  if (saudeOrigem !== 'manual' && saudeOrigem !== 'auto') return erro('Origem do semáforo inválida.');
  const sa = (s.saudeAuto && typeof s.saudeAuto === 'object') ? s.saudeAuto : {};
  const saS = String(sa.saude == null ? '' : sa.saude);
  if (saS && !SAUDES.includes(saS)) return erro('Semáforo sugerido inválido.');
  const saudeAuto = { saude: saS, motivo: corta(sa.motivo, 200) };

  const rSrc = Array.isArray(s.riscos) ? s.riscos : [];
  if (rSrc.length > SRR_MAX_RISCOS) return erro(`Máximo de ${SRR_MAX_RISCOS} riscos.`);
  const riscos = [];
  for (const it of rSrc) {
    if (!it || typeof it !== 'object') continue;
    const t = corta(it.t, 300);
    if (!t) continue;
    const nv = it.nivel == null || it.nivel === '' ? 'medio' : String(it.nivel);
    if (!NIVEIS.includes(nv)) return erro('Nível de risco inválido (alto, médio ou baixo).');
    riscos.push({ t, nivel: nv, acao: corta(it.acao, 300), quem: corta(it.quem, 80) });
  }

  const aSrc = Array.isArray(s.atividades) ? s.atividades : [];
  if (aSrc.length > SRR_MAX_ATIVIDADES) return erro(`Máximo de ${SRR_MAX_ATIVIDADES} atividades.`);
  const atividades = [];
  for (const it of aSrc) {
    if (!it || typeof it !== 'object') continue;
    const t = corta(it.t, 200);
    if (!t) continue;
    const a = { t, quando: dataOk(String(it.quando || '')) ? String(it.quando) : '', quem: corta(it.quem, 80) };
    const k = String(it.k || '').trim().toUpperCase();
    if (RE_KEY.test(k) && k.length <= 40) a.k = k;
    atividades.push(a);
  }

  const nSrc = (s.numeros && typeof s.numeros === 'object') ? s.numeros : {};
  const numeros = {};
  for (const c of NUM_CHAVES) {
    const r = limpaNumero(nSrc[c], c, false);
    if (r.erro) return erro(r.erro);
    numeros[c] = r.v;
  }
  let horas = null;
  if (nSrc.horas && typeof nSrc.horas === 'object') {
    const p = limpaNumero(nSrc.horas.plan, 'horas planejadas', true);
    const r = limpaNumero(nSrc.horas.real, 'horas apontadas', true);
    if (p.erro) return erro(p.erro);
    if (r.erro) return erro(r.erro);
    if (p.v != null || r.v != null) horas = { plan: p.v, real: r.v };
  }
  numeros.horas = horas;

  return { ok: true, dados: { saude, saudeOrigem, saudeAuto, resumo: corta(s.resumo, 1500), feito: corta(s.feito, 1500), riscos, atividades, numeros } };
}

/** Aplica um registro ao índice do projeto (idempotente: mesma semana substitui). PURA → índice novo. */
export function srrIndiceAplica(idx, reg) {
  const i0 = (idx && typeof idx === 'object') ? idx : {};
  const itens0 = Array.isArray(i0.itens) ? i0.itens.filter((x) => x && typeof x === 'object' && RE_DATA.test(String(x.sem || ''))) : [];
  const nome = (reg.por && typeof reg.por === 'object') ? String(reg.por.nome || '') : String(reg.por || '');
  const item = { sem: reg.sem, em: reg.em, por: nome, saude: reg.saude, nR: (reg.riscos || []).length, nA: (reg.atividades || []).length, n: reg.n || 1 };
  const itens = [...itens0.filter((x) => x.sem !== reg.sem), item].sort((a, b) => (a.sem < b.sem ? 1 : a.sem > b.sem ? -1 : 0)).slice(0, SRR_IDX_MAX);
  const u = itens[0];
  return { v: 1, proj: reg.proj || String(i0.proj || ''), ult: { sem: u.sem, em: u.em, por: u.por, saude: u.saude }, itens };
}

/** Versão que sai da API: sem accountId e sem `idem`. PURA. */
export function srrPublico(reg) {
  if (!reg || typeof reg !== 'object') return null;
  const { idem, por, ...resto } = reg;
  const out = { ...resto };
  if (por && typeof por === 'object') out.por = { nome: String(por.nome || '') };
  else if (por != null) out.por = { nome: String(por) };
  return JSON.parse(JSON.stringify(out));
}

/** A situação do projeto (formato do `sr_<KEY>`, ainda sem limpar) que um registro produz. PURA. */
export function srrSituacaoDe(reg) {
  const r = (reg && typeof reg === 'object') ? reg : {};
  const nivelRot = { alto: 'ALTO', medio: 'MÉDIO', baixo: 'BAIXO' };
  const riscos = (Array.isArray(r.riscos) ? r.riscos : []).map((x) => {
    let l = `[${nivelRot[x.nivel] || 'MÉDIO'}] ${x.t}`;
    if (x.acao) l += ` — ${x.acao}`;
    if (x.quem) l += ` (${x.quem})`;
    return l;
  }).join('\n').slice(0, 1000);
  return {
    saude: r.saudeOrigem === 'manual' ? String(r.saude || '') : '',
    resumo: String(r.resumo || ''),
    proximos: (Array.isArray(r.atividades) ? r.atividades : []).slice(0, 10).map((a) => ({ t: a.t, quando: a.quando || '', quem: a.quem || '' })),
    riscos,
  };
}

// ------------------------------------------------------------------------------------------------ rede
function sb(ctx, caminho, opts) {
  return SRR_DEPS.fetch(`${ctx.base}/rest/v1/${caminho}`, { ...(opts || {}), headers: { ...ctx.headers, ...((opts || {}).headers || {}) } });
}
async function rowsDe(r, onde) {
  if (!r.ok) throw new Error(`Supabase ${r.status} (${onde})`);
  const rows = await r.json();
  return Array.isArray(rows) ? rows : [];
}
async function leLinha(ctx, id) {
  return (await rowsDe(await sb(ctx, `${TABELA}?id=eq.${encodeURIComponent(id)}&select=id,data,updated_at`), 'ler'))[0] || null;
}
const novoCarimbo = (atual) => new Date(Math.max(SRR_DEPS.agora().getTime(), (emMs(atual && atual.updated_at) || 0) + 1)).toISOString();

/** Grava (INSERT ou PATCH condicional ao updated_at lido). → linha gravada ou null (perdeu a corrida). Lança se o banco falha. */
async function gravaCond(ctx, id, atual, data) {
  const agora = novoCarimbo(atual);
  let rows;
  if (atual) {
    const filtro = atual.updated_at ? `&updated_at=eq.${encodeURIComponent(atual.updated_at)}` : '&updated_at=is.null';
    rows = await rowsDe(await sb(ctx, `${TABELA}?id=eq.${encodeURIComponent(id)}${filtro}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ data, updated_at: agora }) }), 'gravar');
  } else {
    rows = await rowsDe(await sb(ctx, `${TABELA}?on_conflict=id`, { method: 'POST', headers: { Prefer: 'return=representation,resolution=ignore-duplicates' }, body: JSON.stringify([{ id, data, updated_at: agora }]) }), 'criar');
  }
  return rows[0] ? { data: rows[0].data || data, rev: rows[0].updated_at || agora } : null;
}

/** Grava o índice (ler → aplicar → gravar condicional, 3 tentativas). Nunca lança → true/false. */
async function gravaIndice(ctx, proj, reg) {
  try {
    for (let t = 0; t < 3; t += 1) {
      const atual = await leLinha(ctx, srrIdxId(proj));
      const data = srrIndiceAplica(atual && atual.data, reg);
      if (await gravaCond(ctx, srrIdxId(proj), atual, data)) return true;
    }
  } catch (e) { /* o índice se conserta na próxima gravação */ }
  return false;
}

const resp = (status, corpo) => ({ status, corpo });
/** A situação `sr_<KEY>` sem o accountId de quem escreveu (o `?sr=` público a devolve inteira; aqui nada de accountId). */
const sitPublica = (d) => {
  if (!d || typeof d !== 'object') return null;
  const out = { ...d };
  if (out.por && typeof out.por === 'object') out.por = { nome: String(out.por.nome || '') };
  return out;
};

/** Os registros de uma semana (público) com a versão do banco. */
async function leUm(ctx, proj, sem) {
  const row = await leLinha(ctx, srrId(proj, sem));
  return { row, rev: row ? String(row.updated_at || '') : '', dados: row ? srrPublico(row.data) : null };
}

/**
 * `ja` com "atualizar a situação" marcado: o primeiro envio pode ter gravado o registro e não ter chegado à situação (ou a resposta se perdeu depois dela).
 * → situação já igual à do registro: ok sem gravar · ninguém mexeu nela desde a leitura da pessoa: grava agora · mudou: conflito (nada é sobrescrito). Nunca lança.
 */
async function situacaoDoJa(ctx, proj, reg, quem, baseSit, gravaSituacao) {
  try {
    const sit = await leLinha(ctx, `sr_${proj}`);
    const alvo = srrSituacaoDe(reg);
    const d = (sit && sit.data && typeof sit.data === 'object') ? sit.data : null;
    const igual = !!d && String(d.saude || '') === alvo.saude && String(d.resumo || '') === alvo.resumo.slice(0, 1500) && String(d.riscos || '') === alvo.riscos
      && canon((Array.isArray(d.proximos) ? d.proximos : []).map((p) => [p.t, p.quando || '', p.quem || ''])) === canon(alvo.proximos.map((p) => [String(p.t || '').slice(0, 200), p.quando || '', p.quem || '']));
    if (igual) return { ok: true, rev: String(sit.updated_at || ''), dados: sitPublica(d) };
    const inalterada = sit ? (emMs(baseSit) === emMs(sit.updated_at)) : !baseSit;
    if (!inalterada || typeof gravaSituacao !== 'function') return { ok: false, conflito: true, erro: 'A situação deste projeto foi alterada por outra pessoa — nada foi gravado nela.' };
    const r = await gravaSituacao(proj, alvo, baseSit);
    const c = r && r.corpo ? r.corpo : {};
    return c.ok ? { ok: true, rev: c.rev, dados: sitPublica(c.dados) } : { ok: false, ...(c.conflito ? { conflito: true } : {}), erro: String(c.erro || 'Não consegui atualizar a situação.') };
  } catch (e) { return { ok: false, erro: 'Não consegui atualizar a situação.' }; }
}

async function registrar(ctx, quem, b, hoje, gravaSituacao) {
  const proj = String(b.proj || '').trim().toUpperCase();
  if (!RE_PROJ.test(proj)) return resp(400, erro('Projeto inválido.'));
  const sem = String(b.sem || '');
  if (!dataOk(sem) || srrSegunda(sem) !== sem) return resp(400, erro('A semana deve ser a segunda-feira (AAAA-MM-DD).'));
  if (!srrSemanasAbertas(hoje).includes(sem)) return resp(400, erro('Semana fechada: só a semana atual e a anterior aceitam registro.'));
  const idem = b.idem == null ? '' : String(b.idem);
  if (idem && !RE_IDEM.test(idem)) return resp(400, erro('Identificador do pedido inválido.'));
  const lim = srrLimpa(b.dados);
  if (!lim.ok) return resp(400, erro(lim.erro));
  const atualizaSit = b.atualizarSituacao === true;
  const id = srrId(proj, sem);

  const atual = await leLinha(ctx, id);
  const ant = (atual && atual.data && typeof atual.data === 'object') ? atual.data : null;
  // Mesmo `idem` = o MESMO pedido reenviado depois de uma resposta perdida. Conteúdo igual → `ja` (nada a gravar); conteúdo diferente → a pessoa corrigiu o
  // texto antes de reenviar: vale o novo (o registro que está lá é o do primeiro envio dela, então `baseReg` velho não é conflito).
  const mesmoPedido = !!(ant && idem && ant.idem === idem);
  if (mesmoPedido && srrMesmoConteudo(ant, lim.dados)) {
    const situacao = atualizaSit ? await situacaoDoJa(ctx, proj, ant, quem, String(b.baseSit || ''), gravaSituacao) : null;
    return resp(200, { ok: true, ja: true, proj, sem, rev: String(atual.updated_at || ''), dados: srrPublico(ant), indice: true, situacao });
  }
  const conflitoReg = () => resp(200, { ok: false, conflito: true, onde: 'registro', erro: 'Outra pessoa registrou esta semana ao mesmo tempo — confira o registro dela.', atual: { rev: atual ? String(atual.updated_at || '') : '', dados: ant ? srrPublico(ant) : null } });
  const baseReg = String(b.baseReg || '');
  if (!mesmoPedido) {
    if (atual && atual.updated_at && emMs(baseReg) !== emMs(atual.updated_at)) return conflitoReg();
    if (!atual && baseReg) return conflitoReg();
  }

  let baseSit = String(b.baseSit || '');
  if (atualizaSit) {
    const sit = await leLinha(ctx, `sr_${proj}`);
    // A situação gravada pelo PRÓPRIO primeiro envio (depois do registro, pela mesma pessoa) não é "outra pessoa": vale a versão que está lá.
    if (mesmoPedido && sit && sit.data && sit.data.por && String(sit.data.por.accountId || '') === String(quem.accountId || '') && (emMs(sit.data.atualizadoEm) || 0) >= (emMs(ant.em) || 0)) baseSit = String(sit.updated_at || '');
    const ruim = (sit && sit.updated_at && emMs(baseSit) !== emMs(sit.updated_at)) || (!sit && baseSit);
    if (ruim) return resp(200, { ok: false, conflito: true, onde: 'situacao', erro: 'A situação deste projeto foi alterada por outra pessoa — nada foi gravado.', atual: { rev: sit ? String(sit.updated_at || '') : '', dados: sit ? sitPublica(sit.data) : null } });
  }

  const em = SRR_DEPS.agora().toISOString();
  const nome = corta(quem.nome, 80);
  const retro = sem !== srrSegunda(hoje);
  const saude = lim.dados.saude;
  const regs = [{ em, por: nome, saude }, ...((ant && Array.isArray(ant.regs)) ? ant.regs : [])].slice(0, SRR_MAX_REGS);
  const data = { v: 1, proj, sem, de: sem, ate: addDias(sem, 6), em, por: { accountId: String(quem.accountId || ''), nome }, n: ((ant && Number.isFinite(ant.n)) ? ant.n : 0) + 1, idem, ...(retro ? { retro: true } : {}), regs, ...lim.dados };
  if (!idem) delete data.idem;
  if (Buffer.byteLength(JSON.stringify(data), 'utf8') > SRR_MAX_BYTES) return resp(413, erro('Registro grande demais (máx. 24 KB).'));

  const gravado = await gravaCond(ctx, id, atual, data);
  if (!gravado) {
    const nova = await leLinha(ctx, id);
    return resp(200, { ok: false, conflito: true, onde: 'registro', erro: 'Outra pessoa registrou esta semana ao mesmo tempo — confira o registro dela.', atual: { rev: nova ? String(nova.updated_at || '') : '', dados: nova ? srrPublico(nova.data) : null } });
  }
  const regGravado = { ...data, ...(gravado.data && typeof gravado.data === 'object' ? gravado.data : {}) };
  const indice = await gravaIndice(ctx, proj, regGravado);

  let situacao = null;
  if (atualizaSit && typeof gravaSituacao === 'function') {
    try {
      const r = await gravaSituacao(proj, srrSituacaoDe(regGravado), baseSit);
      const c = r && r.corpo ? r.corpo : {};
      situacao = c.ok ? { ok: true, rev: c.rev, dados: sitPublica(c.dados) } : { ok: false, ...(c.conflito ? { conflito: true } : {}), erro: String(c.erro || 'Não consegui atualizar a situação.') };
    } catch (e) { situacao = { ok: false, erro: 'Não consegui atualizar a situação.' }; }
  }
  return resp(200, { ok: true, proj, sem, rev: gravado.rev, dados: srrPublico(regGravado), indice, situacao });
}

/**
 * Completa o índice do projeto com os registros que ele não conhece (a gravação do índice é a 2ª escrita e pode ter falhado: o `upsert` só toca a semana
 * gravada, então sozinho o índice nunca se conserta). Lista os ids `strep_<KEY>_*` (o `_` do LIKE é curinga: escapado com barra invertida; o regex confere a chave de
 * verdade — `ACME` × `ACME_X`), lê só os que faltam e regrava o índice (melhor esforço). Nunca lança → { itens, indice:true|false }.
 */
async function completaIndice(ctx, proj, idxRow) {
  const idx = (idxRow && idxRow.data && typeof idxRow.data === 'object') ? idxRow.data : null;
  const itens0 = (idx && Array.isArray(idx.itens)) ? idx.itens.filter((x) => x && typeof x === 'object' && RE_DATA.test(String(x.sem || ''))) : [];
  try {
    const padrao = `strep\\_${proj}\\_*`;
    const rows = await rowsDe(await sb(ctx, `${TABELA}?id=like.${encodeURIComponent(padrao)}&select=id&order=id.desc&limit=${SRR_IDX_LIMITE}`), 'ler registros');
    const tem = new Set(itens0.map((x) => String(x.sem)));
    const faltam = [];
    for (const r of rows) { const m = RE_SRR_ID.exec(String((r && r.id) || '')); if (m && m[1] === proj && !tem.has(m[2])) faltam.push(m[2]); }
    if (!faltam.length) return { itens: itens0 };
    let novo = idx || { v: 1, proj, itens: [] };
    for (const sem of faltam.slice(0, 60)) {
      const linha = await leLinha(ctx, srrId(proj, sem));
      if (linha && linha.data && typeof linha.data === 'object') novo = srrIndiceAplica(novo, { ...linha.data, proj, sem });
    }
    try { await gravaCond(ctx, srrIdxId(proj), idxRow, novo); } catch (e) { /* a leitura já traz o completo; o índice se conserta na próxima */ }
    return { itens: Array.isArray(novo.itens) ? novo.itens : itens0 };
  } catch (e) { return { itens: itens0 }; }
}

/**
 * Atende o `?srreg`. `quem` já vem conferido (accountId, nome). `hoje` = dia de São Paulo.
 * `gravaSituacao(proj, dadosBrutos, baseSit)` → {status, corpo} é entregue por quem chama (api/config.js › srGravaSituacao): a escrita da `sr_<KEY>` não mora aqui.
 * → { status, corpo }. Lança se o banco falha (a rota devolve 502).
 */
export async function srrAtende({ metodo, query, corpo, quem, ctx, hoje, gravaSituacao }) {
  const q = query || {};
  if (metodo === 'GET') {
    const proj = String(q.srreg || '').trim().toUpperCase();
    if (!RE_PROJ.test(proj)) return resp(400, erro('Projeto inválido.'));
    if (q.sem != null && q.sem !== '') {
      const sem = String(q.sem);
      if (!dataOk(sem) || srrSegunda(sem) !== sem) return resp(400, erro('A semana deve ser a segunda-feira (AAAA-MM-DD).'));
      const u = await leUm(ctx, proj, sem);
      return resp(200, { ok: true, proj, sem, rev: u.rev, dados: u.dados });
    }
    const idxRow = await leLinha(ctx, srrIdxId(proj));
    const { itens: todos } = await completaIndice(ctx, proj, idxRow);
    const itens = todos.filter((x) => x && typeof x === 'object').map((x) => ({ sem: String(x.sem || ''), em: String(x.em || ''), por: String(x.por || ''), saude: String(x.saude || ''), nR: Number(x.nR) || 0, nA: Number(x.nA) || 0, n: Number(x.n) || 1 }));
    return resp(200, { ok: true, proj, abertas: srrSemanasAbertas(hoje), itens });
  }
  if (metodo === 'POST') {
    const b = (corpo && typeof corpo === 'object' && !Array.isArray(corpo)) ? corpo : {};
    if (String(b.acao || '') !== 'registrar') return resp(400, erro('Ação desconhecida.'));
    return registrar(ctx, quem, b, hoje, gravaSituacao);
  }
  return resp(405, erro('Use GET ou POST'));
}

/** Para o `?srs=1`: o último registro de cada projeto, numa consulta só. → { regOk, reg:{[KEY]:{sem,em}} }. Nunca lança (falha = regOk:false). */
export async function srrUltimos(ctx) {
  const consulta = async (select) => rowsDe(await sb(ctx, `${TABELA}?id=like.strepx_*&select=${select}&order=id&limit=${SRR_IDX_LIMITE}`), 'ler índices');
  let rows;
  try {
    try { rows = await consulta('id,ult:data->ult'); } catch (e) { rows = await consulta('id,data'); }
  } catch (e) { return { regOk: false, reg: {} }; }
  const reg = {};
  for (const r of rows) {
    const m = RE_SRR_IDX.exec(String((r && r.id) || ''));
    if (!m) continue;
    const ult = (r.ult !== undefined) ? r.ult : (r.data && r.data.ult);
    if (ult && typeof ult === 'object' && RE_DATA.test(String(ult.sem || ''))) reg[m[1]] = { sem: String(ult.sem), em: String(ult.em || '') };
  }
  return { regOk: true, reg };
}
