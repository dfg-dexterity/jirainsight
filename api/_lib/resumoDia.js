// 📰 RESUMO DO DIA para quem gere (R317, 2026-12-26; sugestão de Jéssica Cavalheiro, GitHub #94): um texto de ~15 linhas com quem apontou e
// quem falta, os alertas abertos agora e os tickets que receberam horas no dia e estão sem gestão — para copiar ou publicar no Teams.
// Esta lib é a fonte ÚNICA do cálculo, do texto, do cartão, da assinatura e da publicação. A 1ª parte é PURA (o relógio entra por RDG_DEPS.agora); a 2ª
// lê o Clockwork e o Jira, grava a marca do envio e publica. Rota: POST /api/config?resumodia=1 (rdgAtende; as respostas estão no fim deste cabeçalho).
//
// FORMATO v1 DO RESUMO (o que o servidor devolve, assina e recebe de volta para publicar)
//   { v:1, dia, hoje, geradoEm:ISO, hora:'HH:MM' (SP), util:bool,
//     recorte:{ tipo:'time'|'proj', projetos:[KEY], rot },
//     apont: null | { base:'time'|'proj14', cobrados, apontaram, seg, metaSeg, folga, ok:[{nome,seg}], parcial:[{nome,seg,meta}], vazio:[{nome}],
//                     proj:null|{seg, pessoas:[{nome,seg}]}, extra:[{nome,seg}], truncado },
//     alertas: null | { vencidos:{n,itens:[{k,resp,dias}]}, hoje:{n,itens:[{k}]}, semResp:{n,itens:[{k}]}, truncado },
//     bloqueios: null | { n, crit, vencidos, itens:[{k,nivel:'crit'|'imp'|'cien'|'',vencido,semReg?}], truncado },
//     semGestao: null | { n, seg, total, itens:[{k,t,seg,quem:[nome],motivos:[…],dias?,resolvido?}], semLeitura, truncado },
//     falhas:['horas'|'tickets'|'bloqueios'|'semgestao'] }
//   `null` = a leitura FALHOU (vira a frase de falha), nunca 0. `itens` já vem cortado por RDG_MAX; `n` é o total. `total` = tickets que receberam horas.
//   `extra` = horas do dia de quem não é cobrado (ausência, oculto, meta 0, fora da vigência, conta fora do elenco; em dia não útil, de todos); com recorte, só as dos projetos.
//   Nenhum accountId, e-mail ou R$: nome e título passam por `rdgLimpo`.
//
// REGRAS
//   • Cobrado = o público do ranking (discPublico) dentro da vigência. Com recorte por projeto, só quem apontou nesses projetos nos últimos 14 dias
//     (dia-13 … dia); a cobrança continua sendo a do DIA inteiro da pessoa, em qualquer projeto.
//   • Alertas = as mesmas regras de calcAlertas (15-alertas.js): vencido, vence hoje e sem responsável, sobre os tickets abertos. Sempre "agora",
//     mesmo quando o dia do resumo é o último dia útil.
//   • SEM GESTÃO = ticket com horas no dia e pelo menos um destes: "A fazer" (épico/história não contam) · sem responsável · concluído ANTES do dia ·
//     vencido antes do dia. A data do concluído é a da resolução e, sem ela, a da mudança para concluído; sem nenhuma, "concluído, sem data". "Sem vencimento" sozinho não qualifica: só aparece como etiqueta de quem já qualificou. (rdgSemGestao é a base do R267:
//     lá entram a janela da semana, a regra por tempo no status e a correção num clique.)
//   • `nomes:false` (canal do time) tira TODOS os nomes de pessoas do texto e do cartão, não só os de quem falta: quem falta também aparece como
//     responsável de ticket vencido, e a lista de quem apontou entrega, por exclusão, quem não apontou. O TÍTULO do ticket também não sai: é texto livre e
//     pode trazer o nome de alguém. Trocar a política = trocar RDG_NOMES.
//   • Texto e cartão saem da MESMA `rdgLinhas`.
//   • Assinatura (`sel`): HMAC do resumo E dos dois textos que ele gera, com validade de 20 min. O servidor só publica o que ele mesmo montou e a
//     pessoa viu; se o texto mudaria (outra versão no ar, outro endereço), a assinatura não confere e a tela pede uma prévia nova.
//   • Resumo com alguma leitura falha nunca entra no cache, e a chave do cache leva os campos da config que a conta usa (RDG_CFG).
//
// PUBLICAR (não tem volta: um pedido vira UMA publicação)
//   Marca na linha `rdg_<dia da leitura>` de jirainsight_config (nunca na config; 30 dias), gravada ANTES do envio por escrita condicional ao updated_at:
//     { v:1, dia, envios:[{ rid, em, por:<nome>, destino, rk:'*'|'KEY,KEY', ref:<dia do resumo>, q?:<hash da conta>, ok:null|true|false }] }
//     Teto do dia: 40 "só para mim" por pessoa (é para isso o `q`, que nunca sai na resposta) e, à parte, 40 do time nos canais.
//     ok:null = reivindicado e sem resultado confirmado · true = o Teams aceitou · false = certeza de que não saiu.
//   Mesmo `rid`: ok true → `ja` (nada sai) · null → `incerto` (nada sai) · false → tenta de novo na mesma linha.
//   Outro `rid` com o mesmo canal + recorte + dia e ok ≠ false → 409 `repetido`, a não ser com `denovo:true`. "Só para mim" nunca é repetido.
//   Só 4xx é falha CERTA; tempo esgotado, rede e 5xx são incertos (a mensagem pode ter saído). Banco fora = 502 e nada sai.
//
// ROTA — todas exigem identidade e respondem no-store; nenhuma devolve e-mail, accountId ou o endereço de um canal
//   {acao:'previa', dia?:'ant'|AAAA-MM-DD, projetos?, nocache?} → { ok, anterior:<último dia útil>, resumo, sel, expira, texto, textoSemNomes, destinos, publicados:null|[{em,por,destino,rk,ref,certo}], parcial }
//   {acao:'publicar', resumo, sel, destino, rid, denovo?} → { ok:true, publicado|ja:true, destino, em, por } | { ok:false, incerto:true, … } |
//       { ok:false, codigo:'pedido'|'assinatura'|'vencido'|'sem-papel'|'sem-webhook'|'sem-email'|'sem-segredo'|'repetido'|'limite'|'banco'|'teams', erro }
//   Quem não recebeu a resposta repete o MESMO pedido (mesmo rid): ou descobre que já saiu, ou publica agora, nunca as duas coisas.
import crypto from 'node:crypto';
import { jiraSearchAll, worklogsEnriquecidos, jiraUsuariosAtivos, cacheGetMeta } from './util.js';
import { cacheOuCalcula, cacheValeDepoisDaMarca, ctlDaRota, MARCA_FOLGA } from './marcas.js';
import { dentroDoOrcamento, orcamento } from './rede.js';
import { discPublico, discEhUtil, discUtilAnterior, discDiaSP, discHoraSP } from './disciplina.js';
import { papeisDe, meusProjetos, foraVigencia, metaSegDe, RE_AGRUP } from './semanal.js';
import { addDias } from './rentab.js';
import { podaPrefixo } from './rentabFoto.js';
import { bqAbertos, bqVencido, bqOrdem, bqLista } from './bloqueios.js';
import { avisaTeamsDM } from '../apontar.js';

export const RDG_V = 1;
export const RDG_MAX = { vencidos: 3, hoje: 3, semResp: 3, bloqueios: 3, semGestao: 8, nomes: 12, titulo: 60, projetos: 12, bytes: 24 * 1024 };
/** Em que destino os nomes das pessoas saem (decisão do usuário, 2026-12-26). */
export const RDG_NOMES = { eu: true, gestores: true, time: false };
export const RDG_SEL_TTL_MS = 20 * 60 * 1000;
export const RDG_JANELA_PROJ_DIAS = 14;
const RDG_ENVIOS_MAX = 40;   // por dia: de cada pessoa para si, e do time nos canais
const RDG_DIAS_MAX = 30;
/** Trocáveis em teste. */
export const RDG_DEPS = {
  agora: () => Date.now(),
  worklogs: (...a) => worklogsEnriquecidos(...a),
  busca: (...a) => jiraSearchAll(...a),
  usuarios: (...a) => jiraUsuariosAtivos(...a),
  bloqueios: (...a) => bqLista(...a),
  dm: (...a) => avisaTeamsDM(...a),
  fetch: (...a) => globalThis.fetch(...a),
};

const RE_DIA = /^\d{4}-\d{2}-\d{2}$/;
const RE_PROJ = /^[A-Z][A-Z0-9_]*$/;
const lista = (x) => (Array.isArray(x) ? x : []);

// ------------------------------------------------------------------------------------------------ texto de fora e formatos
/** Nome ou título vindo de fora: sem marcação do Teams (* _ [ ] ` @), sem HTML, sem e-mail nem valor em R$, numa linha só. */
export function rdgLimpo(s) {
  return String(s == null ? '' : s)
    .replace(/[^\s@<>()[\]]+@[^\s@<>()[\]]+\.[^\s@<>()[\]]+/g, '(e-mail)')
    .replace(/R\$\s*(\d[\d.,]*)?/gi, '(valor)')
    .replace(/[\u200b\u200c\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '')   // invisíveis e inversores de direção (o ZWJ dos emojis fica)
    .replace(/_/g, ' ').replace(/[*[\]@`]/g, '').replace(/</g, '‹').replace(/>/g, '›')
    .replace(/[\s\u0000-\u001f\u007f-\u009f]+/g, ' ').trim();
}
const graf = new Intl.Segmenter('pt-BR', { granularity: 'grapheme' });
function corta(s, n) {   // por grafema: não parte emoji composto
  const g = [...graf.segment(s)].map((x) => x.segment);
  return g.length > n ? `${g.slice(0, n - 1).join('').trimEnd()}…` : s;
}
function fmtH(seg) {
  const min = seg > 0 ? Math.max(1, Math.round(seg / 60)) : 0;
  const h = Math.floor(min / 60); const m = min % 60;
  if (h && m) return `${h}h${String(m).padStart(2, '0')}`;
  return h || !m ? `${h}h` : `${m}m`;
}
const ddmm = (d) => `${String(d).slice(8, 10)}/${String(d).slice(5, 7)}`;
const diaRot = (d) => `${['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'][new Date(`${d}T12:00:00Z`).getUTCDay()]} ${ddmm(d)}`;
const diasEntre = (de, ate) => Math.max(0, Math.round((Date.parse(`${ate}T12:00:00Z`) - Date.parse(`${de}T12:00:00Z`)) / 86400000));
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const porNome = (a, b) => a.nome.localeCompare(b.nome, 'pt-BR');
const diaDoWl = (w) => String((w && w.d) || '').slice(0, 10);   // a mesma leitura do dia da 🏠 Início (axApontResumo)

/** `(nome completo) → nome curto`: o primeiro nome; com homônimo entre os `nomes` conhecidos, primeiro nome + inicial do sobrenome. */
export function rdgNomeador(nomes) {
  const cheio = (n) => rdgLimpo(String(n || '').includes('@') ? String(n).split('@').find(Boolean) : n);
  const partes = (s) => { const p = s.split(' '); return { pri: p[0], ini: p.length > 1 ? `${p[0]} ${[...p[p.length - 1]][0]}.` : s }; };
  const todos = [...new Set(lista(nomes).map(cheio))].filter(Boolean);
  const igual = (a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base' }) === 0;
  return (nome) => {
    const s = cheio(nome); if (!s) return 'sem nome';
    const p = partes(s); const outros = todos.filter((t) => t !== s && igual(partes(t).pri, p.pri));
    if (!outros.length) return p.pri;
    return outros.some((t) => igual(partes(t).ini, p.ini)) ? s : p.ini;
  };
}
// { accountId: {nome} } → (accountId) → nome curto. Conta sem nome no Jira vem com o próprio accountId no lugar do nome: ele nunca sai.
function nomesDe(...mapas) {
  const nome = {};
  mapas.forEach((m) => Object.keys(m || {}).forEach((a) => { const n = m[a] && m[a].nome; if (!nome[a] && n && n !== a) nome[a] = String(n); }));
  const curto = rdgNomeador(Object.values(nome));
  return { de: (a) => curto(nome[a] || ''), curto };
}

// ------------------------------------------------------------------------------------------------ entrada
/** O pedido da prévia → { dia, projetos:[] (vazio = time inteiro) } ou { erro }. Recorte errado nunca vira "o time inteiro". */
export function rdgValida(corpo, { hoje, cfg }) {
  const c = corpo && typeof corpo === 'object' ? corpo : {};
  const ant = discUtilAnterior(hoje, cfg); const dia = c.dia == null || c.dia === '' ? hoje : c.dia === 'ant' ? ant : String(c.dia);
  if (dia !== hoje && dia !== ant) return { erro: 'dia: use hoje ou o último dia útil.' };
  if (c.projetos == null) return { dia, projetos: [] };
  if (!Array.isArray(c.projetos)) return { erro: 'projetos: envie uma lista de chaves.' };
  const ks = [...new Set(c.projetos.map((k) => String(k == null ? '' : k).trim().toUpperCase()))].sort();
  if (ks.some((k) => !RE_PROJ.test(k))) return { erro: 'projetos: há uma chave de projeto inválida.' };
  if (ks.length > RDG_MAX.projetos) return { erro: `projetos: escolha até ${RDG_MAX.projetos}.` };
  return { dia, projetos: ks };
}

// ------------------------------------------------------------------------------------------------ cálculo
// Sem meta global gravada vale 8h, como no painel (cfgDefaults) e no metaSegDe do semanal; o discPublico trataria como "ninguém é cobrado".
const comMeta = (cfg) => { const c = cfg || {}; return c.metaGlobalH == null ? { ...c, metaGlobalH: 8 } : c; };
/** Quem apontou e quem falta no `dia`. `worklogs` cobre dia-13 … dia quando há `projetos`; `autores` = nomes de quem apontou. */
export function rdgApont({ cfg, pessoas, autores, dia, worklogs, projetos, truncado }) {
  const c = comMeta(cfg); const ps = pessoas || {}; const wls = lista(worklogs);
  const recorte = lista(projetos).length ? new Set(projetos) : null;
  const nomes = nomesDe(ps, autores);
  const segDia = {}; const segProj = {}; const doProjeto = new Set();
  wls.forEach((w) => {
    const d = diaDoWl(w); const s = Number(w.s) || 0;
    if (recorte && recorte.has(w.p) && d <= dia && d >= addDias(dia, 1 - RDG_JANELA_PROJ_DIAS)) doProjeto.add(w.a);
    if (d !== dia) return;
    segDia[w.a] = (segDia[w.a] || 0) + s;
    if (recorte && recorte.has(w.p)) segProj[w.a] = (segProj[w.a] || 0) + s;
  });
  const util = discEhUtil(dia, c);
  const noRecorte = (a) => !recorte || doProjeto.has(a);
  const publico = util ? discPublico(c, ps, dia).filter((p) => !foraVigencia(p.a, dia, c) && noRecorte(p.a)) : [];
  const ocultos = new Set(lista(c.ocultos).map((o) => (o && o.a) || o));
  const elenco = Object.keys(ps).filter((a) => !ocultos.has(a) && noRecorte(a));
  const out = { base: recorte ? 'proj14' : 'time', cobrados: publico.length, apontaram: 0, seg: 0, metaSeg: 0, folga: util ? elenco.length - publico.length : 0,
    ok: [], parcial: [], vazio: [], proj: null, extra: [], truncado: !!truncado };
  publico.forEach(({ a }) => {
    const seg = segDia[a] || 0; const meta = metaSegDe(a, dia, c); const nome = nomes.de(a);
    out.seg += seg; out.metaSeg += meta;
    if (seg <= 0) out.vazio.push({ nome }); else if (seg >= meta) out.ok.push({ nome, seg }); else out.parcial.push({ nome, seg, meta });
  });
  out.apontaram = out.ok.length + out.parcial.length;
  const porSeg = (x, y) => y.seg - x.seg || porNome(x, y);
  out.ok.sort(porSeg); out.parcial.sort(porSeg); out.vazio.sort(porNome);
  const horasDe = (m) => Object.keys(m).filter((a) => m[a] > 0).map((a) => ({ nome: nomes.de(a), seg: m[a] })).sort(porSeg);
  if (recorte) { const l = horasDe(segProj); out.proj = { seg: l.reduce((s, x) => s + x.seg, 0), pessoas: l }; }
  const cobrado = new Set(publico.map((p) => p.a)); const noDia = recorte ? segProj : segDia;
  out.extra = horasDe(Object.fromEntries(Object.entries(noDia).filter(([a]) => !cobrado.has(a))));
  return out;
}

/** Vencidos, vencem hoje e sem responsável. `issues` = [{k,p,venc,respId,resp}] dos tickets ABERTOS; `curto` = nome curto. */
export function rdgAlertas({ issues, hoje, projetos, truncado, curto = rdgNomeador([]) }) {
  const recorte = lista(projetos).length ? new Set(projetos) : null;
  const l = lista(issues).filter((t) => t && t.k && (!recorte || recorte.has(t.p)));
  const ate = (t) => (RE_DIA.test(t.venc || '') ? t.venc : '9999');
  const ord = (a, b) => cmp(ate(a), ate(b)) || a.k.localeCompare(b.k, 'pt-BR', { numeric: true });
  const bloco = (cond, max, item) => { const s = l.filter(cond).sort(ord); return { n: s.length, itens: s.slice(0, max).map(item) }; };
  return {
    vencidos: bloco((t) => ate(t) < hoje, RDG_MAX.vencidos, (t) => ({ k: t.k, resp: t.respId ? curto(t.resp) : '', dias: diasEntre(t.venc, hoje) })),
    hoje: bloco((t) => t.venc === hoje, RDG_MAX.hoje, (t) => ({ k: t.k })),
    semResp: bloco((t) => !t.respId, RDG_MAX.semResp, (t) => ({ k: t.k })),
    truncado: !!truncado,
  };
}

/**
 * Bloqueios abertos, sobre os `itens` de bqLista(). Ticket ilegível ou com impedimento sem registro conta como um (bloqueio nunca some em silêncio).
 * Nas chaves mostradas vão os críticos, os de prazo vencido, os ilegíveis e os sem registro (`semReg`: só o impedimento marcado no Jira).
 */
export function rdgBloqueios({ itens, hoje, projetos, truncado }) {
  const recorte = lista(projetos).length ? new Set(projetos) : null;
  const linhas = []; let crit = 0; let vencidos = 0; let n = 0;
  lista(itens).filter((it) => it && it.k && (!recorte || recorte.has(it.p))).forEach((it) => {
    const ab = bqAbertos(it.bloqueios).sort((a, b) => bqOrdem(a, b, hoje));
    if (!ab.length) { if (it.ilegivel || it.semRegistro) { n += 1; linhas.push({ k: it.k, b: null, semReg: !!it.semRegistro }); } return; }
    n += ab.length; crit += ab.filter((b) => b.nivel === 'crit').length; vencidos += ab.filter((b) => bqVencido(b, hoje)).length;
    linhas.push({ k: it.k, b: ab[0], vencido: ab.some((b) => bqVencido(b, hoje)) });
  });
  linhas.sort((x, y) => (x.b && y.b ? bqOrdem(x.b, y.b, hoje) : (x.b ? -1 : 0) + (y.b ? 1 : 0)) || cmp(x.k, y.k));
  return { n, crit, vencidos, truncado: !!truncado,
    itens: linhas.filter((l) => !l.b || l.b.nivel === 'crit' || l.vencido).slice(0, RDG_MAX.bloqueios)
      .map((l) => ({ k: l.k, nivel: l.b ? l.b.nivel : '', vencido: !!l.vencido, ...(l.semReg ? { semReg: true } : {}) })) };
}

/**
 * Tickets que receberam horas no `dia` e estão sem gestão. `worklogs` já recortados; `tickets` = { k: {k,t,tipo,statCat,respId,venc,resolvido} } como
 * estão AGORA; `nome(a)` = nome curto. Ticket que a busca não devolveu conta em `semLeitura`, nunca como "em ordem". Base do R267.
 */
export function rdgSemGestao({ worklogs, tickets, dia, hoje = dia, nome = () => '', truncado }) {
  const grupos = new Map();
  lista(worklogs).forEach((w) => {
    if (diaDoWl(w) !== dia || !(Number(w.s) > 0)) return;
    const k = String(w.k || ''); const g = grupos.get(k) || { k, seg: 0, de: {} };
    g.seg += Number(w.s); g.de[w.a] = (g.de[w.a] || 0) + Number(w.s); grupos.set(k, g);
  });
  let semLeitura = 0; const itens = [];
  grupos.forEach((g) => {
    const t = (tickets || {})[g.k];
    if (!t) { semLeitura += 1; return; }
    const done = t.statCat === 'done'; const venc = RE_DIA.test(t.venc || '') ? t.venc : '';
    const motivos = [];
    if (t.statCat === 'new' && !RE_AGRUP.test(t.tipo || '')) motivos.push('afazer');
    if (!t.respId && !done) motivos.push('semresp');
    if (done && (!t.resolvido || t.resolvido < dia)) motivos.push('concluido');   // sem data nenhuma não dá para dizer que está em ordem
    if (venc && venc < dia && !done) motivos.push('vencido');
    if (!motivos.length) return;
    if (!venc && !done) motivos.push('semdata');
    itens.push({ k: g.k, t: corta(rdgLimpo(t.t), RDG_MAX.titulo), seg: g.seg, quem: Object.keys(g.de).sort((a, b) => g.de[b] - g.de[a] || cmp(a, b)).map(nome), motivos,
      ...(motivos.includes('vencido') ? { dias: diasEntre(venc, hoje) } : {}), ...(motivos.includes('concluido') && t.resolvido ? { resolvido: t.resolvido } : {}) });
  });
  itens.sort((a, b) => b.seg - a.seg || a.k.localeCompare(b.k, 'pt-BR', { numeric: true }));
  return { n: itens.length, seg: itens.reduce((s, x) => s + x.seg, 0), total: grupos.size, itens: itens.slice(0, RDG_MAX.semGestao), semLeitura, truncado: !!truncado };
}

/**
 * Junta as leituras no resumo v1. Cada leitura que falhou vem `null` e vira bloco null + a entrada em `falhas`:
 *   pessoas = { a:{nome,email} } · horas = { worklogs, pessoas, truncado } · abertos = { itens, truncado } · tickets = { mapa, truncado } · bloqueios = { itens, truncado }
 */
export function rdgMonta({ cfg, dia, hoje, projetos, agora = RDG_DEPS.agora(), pessoas, horas, abertos, tickets, bloqueios }) {
  const ks = lista(projetos); const iso = new Date(agora).toISOString();
  const autores = (horas && horas.pessoas) || {}; const nomes = nomesDe(pessoas, autores);
  const wls = horas ? lista(horas.worklogs) : []; const noRecorte = ks.length ? wls.filter((w) => ks.includes(w.p)) : wls;
  const r = {
    v: RDG_V, dia, hoje, geradoEm: iso, hora: discHoraSP(iso), util: discEhUtil(dia, cfg || {}),
    recorte: { tipo: ks.length ? 'proj' : 'time', projetos: [...ks], rot: ks.length ? ks.join(' · ') : 'time inteiro' },
    apont: horas && pessoas ? rdgApont({ cfg, pessoas, autores, dia, worklogs: wls, projetos: ks, truncado: horas.truncado }) : null,
    alertas: abertos ? rdgAlertas({ issues: abertos.itens, hoje, projetos: ks, truncado: abertos.truncado, curto: nomes.curto }) : null,
    bloqueios: bloqueios ? rdgBloqueios({ itens: bloqueios.itens, hoje, projetos: ks, truncado: bloqueios.truncado }) : null,
    semGestao: horas && tickets ? rdgSemGestao({ worklogs: noRecorte, tickets: tickets.mapa, dia, hoje, nome: nomes.de, truncado: tickets.truncado || horas.truncado }) : null,
    falhas: [],
  };
  [['apont', 'horas'], ['alertas', 'tickets'], ['bloqueios', 'bloqueios'], ['semGestao', 'semgestao']].forEach(([c, f]) => { if (!r[c]) r.falhas.push(f); });
  return JSON.parse(JSON.stringify(r));   // sem `undefined`: o que se assina é o que o navegador devolve
}

// ------------------------------------------------------------------------------------------------ texto
const PARCIAL = ' (contagem parcial)';
const pl = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const ate = (l, n) => (l.length > n ? [...l.slice(0, n), `… e mais ${l.length - n}`] : l);
const comMais = (itens, n) => [...itens, ...(n > itens.length ? [`+${n - itens.length}`] : [])].join(' · ');

function linhasApont(r, nomes, q) {
  const a = r.apont;
  if (!a) return ['⏱ ⚠ Não consegui ler as horas agora — este bloco ficou de fora.'];
  const horas = (l) => ate(l.map((x) => `${x.nome} ${fmtH(x.seg)}`), RDG_MAX.nomes).join(' · ');
  const fim = a.truncado ? PARCIAL : '';
  const s = a.extra.reduce((t, x) => t + x.seg, 0); const quem = nomes ? ` (${ate(a.extra.map((x) => x.nome), RDG_MAX.nomes).join(', ')})` : '';
  if (!r.util) return [`⏱ ${diaRot(r.dia)} não é dia útil — ninguém é cobrado.${s ? ` Lançadas mesmo assim: ${fmtH(s)}${quem}.` : ''}${fim}`];
  // As horas de quem não é cobrado ficam fora do total, mas não somem: elas aparecem no 🕳 e os dois blocos têm de fechar.
  const extra = !s ? [] : [a.proj ? `➕ Nessas horas, ${fmtH(s)} são de quem não é cobrado ${q.em}${quem}` : `➕ ${a.cobrados ? 'Mais ' : ''}${fmtH(s)} lançadas por quem não é cobrado ${q.em}${quem}`];
  const out = []; const um = r.recorte.projetos.length === 1;
  if (a.proj) out.push(`⏱ Horas ${q.de} ${um ? 'no projeto' : 'nos projetos'}: ${a.proj.seg ? fmtH(a.proj.seg) : 'nenhuma'}${nomes && a.proj.pessoas.length ? ` — ${horas(a.proj.pessoas)}` : ''}${fim}`);
  if (!a.cobrados) { out.push(`${a.proj ? '👥' : '⏱'} Ninguém é cobrado neste recorte ${q.em}.`, ...extra); return out; }
  const todos = `✅ Todo mundo que é cobrado ${q.em} já lançou alguma hora.`;
  const vazios = () => ate(a.vazio.map((x) => x.nome), RDG_MAX.nomes).join(' · ');
  if (a.proj) {
    out.push(`👥 Pessoas ${um ? 'do projeto (apontaram nele' : 'dos projetos (apontaram neles'} nos últimos ${RDG_JANELA_PROJ_DIAS} dias): ${a.apontaram} de ${a.cobrados} já ${a.apontaram === 1 ? 'apontou' : 'apontaram'} ${q.em}`);
    if (!a.vazio.length) out.push(todos);
    else out.push(nomes ? `🔴 Ainda sem apontar ${q.em} (em qualquer projeto): ${vazios()}` : `🔴 ${a.vazio.length} ainda sem apontar ${q.em} (em qualquer projeto)`);
  } else {
    const pct = Math.round((Math.min(a.seg, a.metaSeg) / a.metaSeg) * 100);
    out.push(`⏱ Apontamento ${q.de}: ${a.apontaram} de ${a.cobrados} já ${a.apontaram === 1 ? 'apontou' : 'apontaram'} · ${fmtH(a.seg)} de ${fmtH(a.metaSeg)} (${pct}%)${fim}`);
    if (nomes) {
      if (a.ok.length) out.push(`✅ Meta batida (${a.ok.length}): ${horas(a.ok)}`);
      if (a.parcial.length) out.push(`🟡 Parcial (${a.parcial.length}): ${ate(a.parcial.map((x) => `${x.nome} ${fmtH(x.seg)} de ${fmtH(x.meta)}`), RDG_MAX.nomes).join(' · ')}`);
      if (a.vazio.length) out.push(`🔴 Ainda sem apontar (${a.vazio.length}): ${vazios()}`);
    } else {
      const p = [a.ok.length ? `✅ ${pl(a.ok.length, 'bateu', 'bateram')} a meta` : '', a.parcial.length ? `🟡 ${pl(a.parcial.length, 'parcial', 'parciais')}` : '', a.vazio.length ? `🔴 ${a.vazio.length} ainda sem apontar` : ''].filter(Boolean);
      out.push(p.join(' · '));
    }
    if (!a.vazio.length) out.push(todos);
  }
  if (a.folga) out.push(`⚪ Não cobrados ${q.em}: ${a.folga}`);
  out.push(...extra);
  return out;
}

function linhasAlertas(r, nomes) {
  const a = r.alertas; const b = r.bloqueios; const out = [];
  if (a && b && !a.vencidos.n && !a.hoje.n && !a.semResp.n && !b.n) return [`🚨 Nenhum alerta aberto agora. 🎉${a.truncado || b.truncado ? PARCIAL : ''}`];
  if (!a) out.push('🚨 ⚠ Não consegui ler os tickets agora — este bloco ficou de fora.');
  else {
    const fim = a.truncado ? PARCIAL : '';
    out.push('🚨 Alertas abertos agora');
    const atraso = (x) => `${x.k} (${[x.resp ? (nomes ? x.resp : '') : 'sem responsável', `${x.dias}d`].filter(Boolean).join(', ')})`;
    if (a.vencidos.n) out.push(`⏰ Vencidos: ${a.vencidos.n} — ${comMais(a.vencidos.itens.map(atraso), a.vencidos.n)}${fim}`);
    if (a.hoje.n) out.push(`📅 Vencem hoje: ${a.hoje.n} — ${comMais(a.hoje.itens.map((x) => x.k), a.hoje.n)}${fim}`);
    if (a.semResp.n) out.push(`👤 Sem responsável: ${a.semResp.n} — ${comMais(a.semResp.itens.map((x) => x.k), a.semResp.n)}${fim}`);
    if (!b && !a.vencidos.n && !a.hoje.n && !a.semResp.n) out.push('⏰ Nenhum ticket vencido, vencendo hoje ou sem responsável.');
  }
  if (!b) out.push('🚧 ⚠ Não consegui ler os bloqueios agora.');
  else if (b.n) {
    const det = [b.crit ? pl(b.crit, 'crítico', 'críticos') : '', b.vencidos ? `${b.vencidos} com prazo vencido` : ''].filter(Boolean).join(' · ');
    const itens = b.itens.map((x) => `${x.k} ${x.nivel === 'crit' ? '🔴' : x.vencido ? '⏰' : x.semReg ? '(sem detalhes registrados)' : '(não consegui ler)'}`).join(' · ');
    out.push(`🚧 Bloqueios abertos: ${b.n}${det ? ` (${det})` : ''}${itens ? ` — ${itens}` : ''}${b.truncado ? PARCIAL : ''}`);
  }
  return out;
}

const MOTIVO = { afazer: () => 'A fazer', semresp: () => 'sem responsável', concluido: (x) => (x.resolvido ? `concluído em ${ddmm(x.resolvido)}` : 'concluído, sem data'), vencido: (x) => `vencido há ${x.dias}d`, semdata: () => 'sem vencimento' };
function linhasSemGestao(r, nomes, q) {
  const s = r.semGestao;
  if (!s) return ['🕳 ⚠ Não consegui conferir os tickets que receberam horas.'];
  const fim = `${s.semLeitura ? ` · ${pl(s.semLeitura, 'ticket não pôde ser lido', 'tickets não puderam ser lidos')}` : ''}${s.truncado ? PARCIAL : ''}`;
  if (!s.total) return [`🕳 Nenhum ticket recebeu horas ${q.em}.${s.truncado ? PARCIAL : ''}`];
  if (!s.n) return [s.semLeitura || s.truncado ? `🕳 Nenhum ticket sem gestão entre os que receberam horas ${q.em}${fim}` : `🕳 Todo ticket que recebeu horas ${q.em} tem responsável, status e prazo em ordem.`];
  const out = [`🕳 ${s.n === 1 ? 'Recebeu' : 'Receberam'} horas ${q.em} e ${s.n === 1 ? 'está' : 'estão'} sem gestão: ${pl(s.n, 'ticket', 'tickets')} · ${fmtH(s.seg)}${fim}`];
  s.itens.forEach((x) => out.push(`• ${x.k}${nomes && x.t ? ` ${x.t}` : ''} — ${fmtH(x.seg)}${nomes && x.quem.length ? ` (${ate(x.quem, RDG_MAX.nomes).join(', ')})` : ''} — ${x.motivos.map((m) => MOTIVO[m](x)).join(' · ')}`));
  if (s.n > s.itens.length) out.push(`• … e mais ${s.n - s.itens.length}`);
  return out;
}

/** As linhas do resumo, na ordem: [{ bloco:'titulo'|'apont'|'alertas'|'semgestao', txt }]. Texto e cartão saem daqui. */
export function rdgLinhas(resumo, { nomes = true } = {}) {
  const r = resumo; const ehHoje = r.dia === r.hoje;
  const q = ehHoje ? { de: 'de hoje', em: 'hoje' } : { de: `de ${ddmm(r.dia)}`, em: `em ${ddmm(r.dia)}` };
  const bloco = (b, l) => l.map((txt) => ({ bloco: b, txt }));
  return [
    ...bloco('titulo', [`📰 Resumo do dia — ${diaRot(r.dia)} · ${r.recorte.rot} · lido ${ehHoje ? '' : `em ${ddmm(r.hoje)} `}às ${r.hora}`]),
    ...bloco('apont', linhasApont(r, nomes, q)), ...bloco('alertas', linhasAlertas(r, nomes)), ...bloco('semgestao', linhasSemGestao(r, nomes, q)),
  ];
}
function blocosDe(resumo, opc) {
  const m = new Map();
  rdgLinhas(resumo, opc).forEach((l) => { if (!m.has(l.bloco)) m.set(l.bloco, []); m.get(l.bloco).push(l.txt); });
  return [...m.values()];
}
const linkDe = (resumo, painel) => `${String(painel || '').replace(/\/+$/, '')}/?rdg=1${resumo.recorte.projetos.length ? `&rdgp=${resumo.recorte.projetos.join(',')}` : ''}${resumo.dia === resumo.hoje ? '' : '&rdgd=ant'}`;

/** O texto que a pessoa vê e copia. */
export function rdgTexto(resumo, { nomes = true, painel = '' } = {}) {
  return [...blocosDe(resumo, { nomes }).map((l) => l.join('\n')), `Abrir no Hub: ${linkDe(resumo, painel)}`].join('\n\n');
}
/** O mesmo conteúdo como cartão do Teams (Adaptive Card 1.4): um TextBlock por bloco e o botão que abre o Hub. */
export function rdgCartao(resumo, { nomes = true, painel = '' } = {}) {
  const body = blocosDe(resumo, { nomes }).map((l, i) => (i ? { type: 'TextBlock', wrap: true, separator: true, text: l.join('\n\n') }
    : { type: 'TextBlock', wrap: true, size: 'Medium', weight: 'Bolder', text: l.join('\n\n') }));
  return { type: 'message', attachments: [{ contentType: 'application/vnd.microsoft.card.adaptive', content: {
    $schema: 'http://adaptivecards.io/schemas/adaptive-card.json', type: 'AdaptiveCard', version: '1.4', msteams: { width: 'Full' }, body,
    actions: [{ type: 'Action.OpenUrl', title: 'Abrir no Hub', url: linkDe(resumo, painel) }] } }] };
}

// ------------------------------------------------------------------------------------------------ assinatura da prévia
/** JSON com as chaves em ordem: o mesmo objeto dá sempre a mesma string. */
export function rdgCanon(v) {
  const ord = (x) => (Array.isArray(x) ? x.map(ord) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, ord(x[k])])) : x);
  return JSON.stringify(ord(v === undefined ? null : v));
}
// Mesma família de segredos do link do bot (botLink.js), com prefixo próprio: um token de lá não vale aqui, nem o contrário.
function chaveSel() {
  const s = process.env.HUB_SEGREDO || process.env.TEAMS_BOT_SECRET || process.env.CRON_SECRET || '';
  return s ? crypto.createHash('sha256').update(`resumo-dia|${s}`).digest() : null;
}
function macDe(chave, resumo, painel, exp) {
  const txt = [true, false].map((nomes) => rdgTexto(resumo, { nomes, painel }));
  return crypto.createHmac('sha256', chave).update(rdgCanon({ resumo, txt, exp })).digest();
}
/** → { sel, expira:ISO }. Sem segredo no servidor: sel '' (copiar funciona, publicar não). */
export function rdgAssina(resumo, { painel = '' } = {}) {
  const chave = chaveSel(); const exp = RDG_DEPS.agora() + RDG_SEL_TTL_MS;
  return { sel: chave ? `${macDe(chave, resumo, painel, exp).toString('base64url')}.${exp}` : '', expira: chave ? new Date(exp).toISOString() : '' };
}
/** → { ok:true } | { ok:false, motivo:'sem-chave'|'assinatura'|'vencido' }. 'vencido' só quando a assinatura conferiu. */
export function rdgConfere(resumo, sel, { painel = '' } = {}) {
  const chave = chaveSel();
  if (!chave) return { ok: false, motivo: 'sem-chave' };
  const m = /^([A-Za-z0-9_-]{43})\.(\d{13})$/.exec(typeof sel === 'string' ? sel : '');
  if (!m || !resumo || typeof resumo !== 'object') return { ok: false, motivo: 'assinatura' };
  let certo = false;
  try { certo = crypto.timingSafeEqual(macDe(chave, resumo, painel, Number(m[2])), Buffer.from(m[1], 'base64url')); } catch (e) { /* objeto que nem vira texto */ }
  if (!certo) return { ok: false, motivo: 'assinatura' };
  return Number(m[2]) > RDG_DEPS.agora() ? { ok: true } : { ok: false, motivo: 'vencido' };
}

// ------------------------------------------------------------------------------------------------ destinos e permissão
export const RDG_DESTINOS = {
  eu: { rot: 'Só para mim (mensagem direta)', env: 'TEAMS_DM_WEBHOOK_URL' },
  gestores: { rot: 'Canal dos gestores', env: 'TEAMS_GESTORES_WEBHOOK_URL' },
  time: { rot: 'Canal do time', env: 'TEAMS_WEBHOOK_URL' },
};
/** A pessoa pode publicar neste destino? Canal: gestor/admin, ou gerente de TODOS os projetos do recorte. Decide pelo recorte assinado. */
export function rdgPode(destino, { cfg, quem, resumo }) {
  if (destino === 'eu') return true;
  if (!RDG_DESTINOS[destino]) return false;
  const papeis = papeisDe(cfg, quem);
  if (papeis.includes('gestor') || papeis.includes('admin')) return true;
  const rec = (resumo && resumo.recorte) || {}; const ks = lista(rec.projetos);
  if (rec.tipo !== 'proj' || !ks.length) return false;
  const meus = new Set(meusProjetos(cfg, quem.accountId, quem.email).map((k) => String(k).toUpperCase()));
  return ks.every((k) => meus.has(k));
}
/** [{ id, rot, nomes, pode, motivo? }]; motivo ∈ sem-segredo · sem-webhook · sem-papel · sem-email. Nunca devolve o endereço do canal. */
export function rdgDestinos({ cfg, quem, resumo, env = process.env }) {
  return Object.keys(RDG_DESTINOS).map((id) => {
    const motivo = !chaveSel() ? 'sem-segredo' : !env[RDG_DESTINOS[id].env] ? 'sem-webhook' : !rdgPode(id, { cfg, quem, resumo }) ? 'sem-papel'
      : id === 'eu' && !String((quem && quem.email) || '').includes('@') ? 'sem-email' : '';
    return { id, rot: RDG_DESTINOS[id].rot, nomes: RDG_NOMES[id], pode: !motivo, ...(motivo ? { motivo } : {}) };
  });
}

// ================================================================================================ leituras
const CAMPOS = ['summary', 'duedate', 'assignee', 'status', 'project', 'issuetype', 'resolutiondate', 'statuscategorychangedate'];
const ticketDe = (it) => {
  const f = it.fields || {}; const a = f.assignee || {}; const statCat = (f.status && f.status.statusCategory && f.status.statusCategory.key) || '';
  return { k: it.key, p: (f.project && f.project.key) || String(it.key).split('-')[0], t: f.summary || '', tipo: (f.issuetype && f.issuetype.name) || '', venc: f.duedate || '',
    statCat, respId: a.accountId || '', resp: a.displayName || '', resolvido: discDiaSP(f.resolutiondate) || (statCat === 'done' ? discDiaSP(f.statuscategorychangedate) : '') };
};
async function leAbertos(projetos, hoje, ctl) {
  const onde = projetos.length ? `project in (${projetos.map((k) => `"${k}"`).join(', ')}) AND ` : '';
  const r = await RDG_DEPS.busca({ jql: `${onde}statusCategory != Done AND (duedate <= "${hoje}" OR assignee is EMPTY) ORDER BY duedate ASC`, fields: CAMPOS, pageSize: 100, maxPages: 5, ctl });
  return { itens: r.issues.map(ticketDe), truncado: !!r.truncado };
}
// Os tickets que receberam horas, por chave. O Jira recusa a busca INTEIRA (400) por causa de uma chave que a conta não enxerga: tira as que o erro cita ou
// parte ao meio, com poucas buscas a mais. O que ficar de fora não entra no mapa e o resumo diz quantos não puderam ser lidos.
const TK_MAX = 300; const TK_BUSCAS = 9;
async function leTickets(ks, ctl) {
  const mapa = {}; let buscas = 0; let truncado = ks.length > TK_MAX;
  const le = async (lote) => {
    if (!lote.length || buscas >= TK_BUSCAS) return;
    buscas += 1;
    try {
      const r = await RDG_DEPS.busca({ jql: `key in (${lote.map((k) => `"${k}"`).join(', ')})`, fields: CAMPOS, pageSize: 100, maxPages: 10, ctl });
      r.issues.forEach((it) => { mapa[it.key] = ticketDe(it); }); truncado = truncado || !!r.truncado;
    } catch (e) {
      const msg = String((e && e.message) || e);
      if (!/^Jira 400\b/.test(msg)) throw e;
      const citadas = new Set(msg.match(/[A-Z][A-Z0-9_]*-\d+/g) || []); const boas = lote.filter((k) => !citadas.has(k));
      if (boas.length < lote.length) { await le(boas); return; }
      if (lote.length > 1) { const m = Math.ceil(lote.length / 2); await le(lote.slice(0, m)); await le(lote.slice(m)); }
    }
  };
  for (let i = 0; i < Math.min(ks.length, TK_MAX); i += 100) await le(ks.slice(i, Math.min(i + 100, TK_MAX)));
  return { mapa, truncado };
}
/** Lê tudo em paralelo e monta o resumo. Leitura que falha vira bloco null; sem horas, sem tickets E sem bloqueios lança. */
export async function rdgCalcula({ cfg, dia, hoje, projetos, ctl }) {
  const tenta = (rot, p) => Promise.resolve(p).catch((e) => { console.error(`resumo-dia: ${rot}: ${String((e && e.message) || e).slice(0, 200)}`); return null; });
  const chama = async (fn) => fn();
  // O time inteiro mesmo com recorte: "já apontou hoje?" olha qualquer projeto.
  const pHoras = tenta('horas', chama(() => RDG_DEPS.worklogs(projetos.length ? addDias(dia, 1 - RDG_JANELA_PROJ_DIAS) : dia, dia, { ctl })));
  const pTickets = pHoras.then((h) => {
    if (!h) return null;
    const seg = {};   // projeto '—' = o Jira já não devolveu o ticket: nem pergunta por ele
    h.worklogs.forEach((w) => { if (diaDoWl(w) === dia && w.k && w.p !== '—' && (!projetos.length || projetos.includes(w.p))) seg[w.k] = (seg[w.k] || 0) + (Number(w.s) || 0); });
    return tenta('tickets com horas', leTickets(Object.keys(seg).sort((a, b) => seg[b] - seg[a] || cmp(a, b)), ctl));
  });
  const [horas, tickets, abertos, bloqueios, pessoas] = await Promise.all([
    pHoras, pTickets, tenta('tickets abertos', leAbertos(projetos, hoje, ctl)),
    tenta('bloqueios', chama(() => dentroDoOrcamento(RDG_DEPS.bloqueios(), orcamento(Math.min(15000, ctl.orc.resta()))))
      .then((b) => ({ itens: b.itens, truncado: !!(b.meta && b.meta.truncado && (b.meta.truncado.itens || b.meta.truncado.comentarios)) }))),
    // Lista vazia é leitura ruim, não "ninguém é cobrado".
    tenta('pessoas', chama(() => dentroDoOrcamento(RDG_DEPS.usuarios(), ctl.orc)).then((p) => { if (!p || !Object.keys(p).length) throw new Error('o Jira não devolveu ninguém'); return p; })),
  ]);
  if (!horas && !abertos && !bloqueios) throw new Error('nenhuma leitura funcionou');
  return rdgMonta({ cfg, dia, hoje, projetos, pessoas, horas, abertos, tickets, bloqueios });
}
// Os campos da config que mudam a conta: entram na chave do cache (cadastrou férias, a prévia seguinte já não cobra a pessoa). Campo novo na conta = aqui.
const RDG_CFG = ['metaGlobalH', 'metasPessoa', 'ausencias', 'ocultos', 'vigencias', 'feriadosExtra', 'feriadosRemovidos'];
const hashDe = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);
class Parcial extends Error { constructor(resumo) { super('resumo com leitura falha'); this.resumo = resumo; } }
async function resumoDoCache({ ctx, cfg, dia, hoje, projetos, nocache }) {
  const ck = `rdg:${hoje}:${dia}:${projetos.join(',') || '*'}:${hashDe(rdgCanon(RDG_CFG.map((k) => (cfg || {})[k])))}`;
  // A rota confere a marca de horas (medeResposta); a de tickets é conferida aqui: quem acabou de arrumar um ticket não publica o alerta antigo.
  const m = ctx.marcasP ? await ctx.marcasP : null; const guardado = cacheGetMeta(ck);
  const velho = !!(m && m.ok && guardado && !cacheValeDepoisDaMarca(guardado.em, m.listas, MARCA_FOLGA.listas));
  try {
    return await cacheOuCalcula(ctx, ck, nocache || velho, async () => {
      const r = await rdgCalcula({ cfg, dia, hoje, projetos, ctl: ctlDaRota(ctx, 'RESUMO_DIA_ORCAMENTO_MS', 40000) });
      if (r.falhas.length) throw new Parcial(r);
      return r;
    }, 2);
  } catch (e) { if (e instanceof Parcial) return e.resumo; throw e; }
}

// ================================================================================================ marca do envio (rdg_<dia>)
const TABELA = 'jirainsight_config';
const enc = encodeURIComponent;
const rowId = (dia) => `rdg_${dia}`;
const emMs = (s) => { const t = Date.parse(String(s || '')); return Number.isFinite(t) ? t : 0; };
async function linhas(sb, caminho, opts, onde) {
  const r = await RDG_DEPS.fetch(`${sb.base}/rest/v1/${caminho}`, { ...(opts || {}), headers: { 'Content-Type': 'application/json', ...sb.headers, ...((opts || {}).headers || {}) } });
  if (!r.ok) throw new Error(`Supabase ${r.status} (${onde})`);
  const l = await r.json();
  return Array.isArray(l) ? l : [];
}
async function leMarca(sb, dia) { return (await linhas(sb, `${TABELA}?id=eq.${enc(rowId(dia))}&select=id,data,updated_at`, null, 'ler a marca do resumo'))[0] || null; }
const enviosDe = (row) => lista(row && row.data && row.data.envios).filter((x) => x && x.rid);
/** Lê, muda (`fn(envios)` → envios novos, ou null para não gravar) e grava se ninguém mexeu no meio. Conflito repetido ou banco fora: lança. */
async function mudaMarca(sb, dia, fn) {
  for (let t = 0; t < 4; t += 1) {
    const atual = await leMarca(sb, dia); const envios = fn(enviosDe(atual).map((x) => ({ ...x })));
    if (!envios) return;
    const data = { v: 1, dia, envios }; const updated_at = new Date(Math.max(Date.now(), emMs(atual && atual.updated_at) + 1)).toISOString();
    const gravou = atual
      ? await linhas(sb, `${TABELA}?id=eq.${enc(rowId(dia))}&updated_at=${atual.updated_at ? `eq.${enc(atual.updated_at)}` : 'is.null'}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ data, updated_at }) }, 'gravar a marca do resumo')
      : await linhas(sb, `${TABELA}?on_conflict=id`, { method: 'POST', headers: { Prefer: 'return=representation,resolution=ignore-duplicates' }, body: JSON.stringify([{ id: rowId(dia), data, updated_at }]) }, 'criar a marca do resumo');
    if (gravou.length) return;
  }
  throw new Error('conflito repetido na marca do resumo');
}
/** Reserva o envio ANTES de publicar → { minha:true } | { ja|incerto|repetido|outro: envio } | { limite:true }. */
async function reivindica(sb, dia, novo, denovo) {
  let saida;
  await mudaMarca(sb, dia, (envios) => {
    const meu = envios.find((x) => x.rid === novo.rid);
    const igual = (x) => x.destino === novo.destino && x.rk === novo.rk && x.ref === novo.ref;
    if (meu && !igual(meu)) { saida = { outro: meu }; return null; }
    if (meu && meu.ok !== false) { saida = meu.ok ? { ja: meu } : { incerto: meu }; return null; }
    const rep = novo.destino !== 'eu' && !denovo ? envios.filter((x) => x.rid !== novo.rid && igual(x) && x.ok !== false).pop() : null;
    if (rep) { saida = { repetido: rep }; return null; }
    const conta = envios.filter((x) => (novo.q ? x.q === novo.q : x.destino !== 'eu'));   // para si: só os meus · canal: os do time
    if (!meu && conta.length >= RDG_ENVIOS_MAX) { saida = { limite: true }; return null; }
    saida = { minha: true };
    return [...envios.filter((x) => x.rid !== novo.rid), { ...novo, ok: null }];
  });
  return saida;
}
/** Grava o resultado. Nunca lança: na dúvida a marca fica ok:null e o próximo pedido pergunta antes de publicar de novo. */
async function confirma(sb, dia, rid, ok) {
  try { await mudaMarca(sb, dia, (envios) => { const x = envios.find((y) => y.rid === rid); if (!x) return null; x.ok = ok; return envios; }); }
  catch (e) { console.error(`resumo-dia: não gravei o resultado do envio: ${String((e && e.message) || e).slice(0, 120)}`); }
}
let _podaDia = '';
export const rdgPodaReinicia = () => { _podaDia = ''; };   // só para teste
async function poda(sb, hoje) {
  if (_podaDia === hoje) return;
  _podaDia = hoje;
  try { await podaPrefixo('rdg_', RDG_DIAS_MAX, /^rdg_\d{4}-\d{2}-\d{2}$/, sb); } catch (e) { /* fica para o próximo dia */ }
}

// ================================================================================================ envio e rota
const certaPeloHttp = (s) => s >= 400 && s < 500 && s !== 408;   // 5xx e 408 podem ter publicado
/** → { ok:true } | { ok:false, certo:true, http?, codigo? } (não saiu) | { ok:false, certo:false } (não dá para saber) */
async function enviaCanal(url, cartao) {
  try {
    const r = await RDG_DEPS.fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cartao), signal: AbortSignal.timeout(6000) });
    if (r.status >= 200 && r.status < 300) return { ok: true };
    return certaPeloHttp(r.status) ? { ok: false, certo: true, http: r.status } : { ok: false, certo: false };
  } catch (e) { return { ok: false, certo: false }; }
}
async function enviaDM(quem, resumo, painel) {
  try {
    // Os fluxos de mensagem direta usam o `texto` ou o `cartao`; no texto, cada linha vira parágrafo (o Teams junta quebras simples).
    const r = await RDG_DEPS.dm([{ accountId: quem.accountId, nome: quem.nome, email: quem.email }], () => ({ titulo: `📰 Resumo do dia — ${resumo.recorte.rot}`,
      texto: rdgTexto(resumo, { nomes: RDG_NOMES.eu, painel }).replace(/\n+/g, '\n\n'), cartao: rdgCartao(resumo, { nomes: RDG_NOMES.eu, painel }) }));
    if (r && r.enviados > 0) return { ok: true };
    if (!r || lista(r.semEmail).length) return { ok: false, certo: true, codigo: r ? 'sem-email' : 'sem-webhook' };
    const http = Number((/HTTP (\d{3})$/.exec(String(lista(r.falhas)[0] || '')) || [])[1]);
    return certaPeloHttp(http) ? { ok: false, certo: true, http } : { ok: false, certo: false };
  } catch (e) { return { ok: false, certo: false }; }
}
const ERROS = {
  assinatura: [400, 'Esta prévia não confere mais com o que o servidor montou — atualize o resumo e publique de novo.'],
  vencido: [409, 'Esta prévia passou de 20 minutos — atualize o resumo e publique de novo.'],
  'sem-segredo': [200, 'A publicação não está disponível neste ambiente.'],
  'sem-papel': [403, 'Só gestores — ou o gerente de todos os projetos do recorte — publicam num canal.'],
  'sem-webhook': [200, 'Este canal ainda não foi configurado no servidor.'],
  'sem-email': [200, 'A sua conta não tem e-mail no Jira para receber a mensagem.'],
  limite: [429, 'Já houve publicações demais hoje — copie o texto e cole no Teams.'],
  banco: [502, 'Não consegui registrar a publicação agora, então nada foi enviado. Tente de novo em instantes.'],
};
const nega = (codigo, extra) => ({ status: ERROS[codigo][0], corpo: { ok: false, codigo, erro: ERROS[codigo][1], ...(extra || {}) } });
const pedidoRuim = (erro) => ({ status: 400, corpo: { ok: false, codigo: 'pedido', erro } });
const RE_RID = /^[a-z0-9]{8,32}$/;

async function publica({ corpo, quem, cfg, sb, painel }) {
  const { resumo, sel, destino, rid } = corpo;
  if (!RE_RID.test(String(rid || ''))) return pedidoRuim('rid inválido.');
  if (!Object.hasOwn(RDG_DESTINOS, String(destino))) return pedidoRuim('Destino desconhecido.');
  if (!resumo || typeof resumo !== 'object' || JSON.stringify(resumo).length > RDG_MAX.bytes) return pedidoRuim('Resumo inválido.');
  const c = rdgConfere(resumo, sel, { painel });
  if (!c.ok) return nega(c.motivo === 'sem-chave' ? 'sem-segredo' : c.motivo);
  const d = rdgDestinos({ cfg, quem, resumo }).find((x) => x.id === destino);   // pelo recorte ASSINADO, nunca por campo solto do pedido
  if (!d.pode) return nega(d.motivo);
  const dia = resumo.hoje; const por = rdgLimpo(quem.nome) || 'alguém do time';   // a linha é a do dia da LEITURA: repetir depois da meia-noite cai na mesma
  const novo = { rid, em: new Date(RDG_DEPS.agora()).toISOString(), por, destino, rk: resumo.recorte.projetos.join(',') || '*', ref: resumo.dia,
    ...(destino === 'eu' ? { q: hashDe(`rdg|${quem.accountId}`) } : {}) };
  let r;
  try { r = await reivindica(sb, dia, novo, corpo.denovo === true); } catch (e) { return nega('banco'); }
  const dados = (x) => ({ destino: x.destino, em: x.em, por: x.por });
  if (r.outro) return pedidoRuim('Este pedido já foi usado noutra publicação.');
  if (r.ja) return { status: 200, corpo: { ok: true, ja: true, ...dados(r.ja) } };
  if (r.incerto) return { status: 200, corpo: { ok: false, incerto: true, ...dados(r.incerto), erro: 'Este pedido pode ter saído: não há confirmação do Teams — confira antes de publicar de novo.' } };
  if (r.repetido) return { status: 409, corpo: { ok: false, codigo: 'repetido', repetido: { em: r.repetido.em, por: r.repetido.por, certo: r.repetido.ok === true }, erro: 'Este resumo já foi publicado neste canal hoje.' } };
  if (r.limite) return nega('limite');
  const env = destino === 'eu' ? await enviaDM(quem, resumo, painel)
    : await enviaCanal(process.env[RDG_DESTINOS[destino].env], rdgCartao(resumo, { nomes: RDG_NOMES[destino], painel }));
  if (env.ok || env.certo) await confirma(sb, dia, rid, env.ok);
  await poda(sb, dia);
  if (env.ok) return { status: 200, corpo: { ok: true, publicado: true, ...dados(novo) } };
  if (!env.certo) return { status: 200, corpo: { ok: false, incerto: true, ...dados(novo), erro: 'Não tive resposta do Teams — confira antes de publicar de novo.' } };
  return env.codigo ? nega(env.codigo) : { status: 200, corpo: { ok: false, codigo: 'teams', erro: `O Teams recusou a mensagem (HTTP ${env.http}). Nada foi publicado.` } };
}

/** O miolo da rota. `quem` = { accountId, nome, email } já conferido; `cfg` lida agora; `sb` = { base, headers }; `ctx` = medeResposta(res, { tipo:'horas' }). */
export async function rdgAtende({ corpo, quem, cfg, sb, painel, ctx }) {
  const c = corpo && typeof corpo === 'object' ? corpo : {}; const hoje = discDiaSP(new Date(RDG_DEPS.agora()).toISOString());
  if (c.acao === 'publicar') return publica({ corpo: c, quem, cfg, sb, painel });
  if (c.acao !== 'previa') return pedidoRuim('Ação desconhecida — use previa ou publicar.');
  const v = rdgValida(c, { hoje, cfg });
  if (v.erro) return pedidoRuim(v.erro);
  let resumo;
  try { resumo = await resumoDoCache({ ctx, cfg, dia: v.dia, hoje, projetos: v.projetos, nocache: c.nocache === true }); }
  catch (e) { return { status: 502, corpo: { ok: false, erro: 'Não consegui ler o Jira nem o Clockwork agora — tente de novo em instantes.' } }; }
  let publicados = null;   // null = não consegui conferir (a tela diz), diferente de "nada publicado"
  try { publicados = enviosDe(await leMarca(sb, hoje)).filter((x) => x.destino !== 'eu' && x.ok !== false).map((x) => ({ em: x.em, por: x.por, destino: x.destino, rk: x.rk, ref: x.ref, certo: x.ok === true })); } catch (e) { /* null */ }
  return { status: 200, corpo: { ok: true, anterior: discUtilAnterior(hoje, cfg), resumo, ...rdgAssina(resumo, { painel }), texto: rdgTexto(resumo, { nomes: true, painel }), textoSemNomes: rdgTexto(resumo, { nomes: false, painel }),
    destinos: rdgDestinos({ cfg, quem, resumo }), publicados, parcial: resumo.falhas.length > 0 } };
}
