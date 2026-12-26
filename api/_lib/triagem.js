// 🧟 FILA DE TRIAGEM DOS TICKETS PARADOS (R319 / JI-775, GitHub #98, #99 e #104): os tickets ABERTOS e COM HORAS que estão sem responsável, sem
// descrição, sem mudar de status há N dias ou com a revisão vencida, do que tem mais horas para o que tem menos. A decisão de quem tria mora NO
// TICKET DO JIRA (rótulo + data de revisão no rótulo; comentário com marcador só quando acrescenta algo). O Hub LÊ com a conta de serviço e
// ESCREVE com o token da própria pessoa. Nada disto vive na `cfg`, não há tabela nova nem cron: a "volta sozinha para a fila" é só a leitura
// comparando a data do rótulo com hoje. Esta lib é a fonte ÚNICA: a tela nunca monta rótulo nem marcador.
//
// ---------------------------------------------------------------------------------------
// FORMATO v1 NO JIRA
// ---------------------------------------------------------------------------------------
//   Rótulos (no máximo um de motivo e um de revisão; só os que começam por `triagem-` entram ou saem, sempre por add/remove):
//     triagem-fantasma · triagem-esquecido · triagem-despriorizado · triagem-backlog          o motivo
//     triagem-revisar-AAAA-MM-DD                                                              quando volta para a fila
//   `trgDeLabels(labels, hoje)` → null | {m, rev, vencida, multi}. Rótulo `triagem-*` desconhecido é ignorado; só a revisão, sem motivo = null.
//   Comentário (um parágrafo ADF por linha, sem emoji com seletor de variação no marcador):
//     🧟 Triagem · ⏸ Despriorizado            (encerrar: "🧟 Triagem · ✅ Encerrado")
//     Revisar em: 15/01/2027                   (só ao classificar)
//     (linha em branco)
//     <texto de quem decidiu>
//   Quando comenta: ⏸ sempre (o motivo é obrigatório) · qualquer motivo com texto · encerrar sempre. 👻/💤/📦 sem texto e "tirar a classificação" não
//   comentam (classificar 200 tickets não dispara 200 avisos). Não é evento de bloqueio (`bqParseComentario` → null) nem de status report.
//
// ---------------------------------------------------------------------------------------
// LEITURA — GET /api/vencimentos?triagem=1[&dias=30|90|180][&projetos=A,B][&nocache=1]   (`trgLe`)
// ---------------------------------------------------------------------------------------
//   Candidatos (abertos com horas e ao menos um sinal, os de mais horas primeiro, teto TRG_MAX) ∪ classificados (os 4 rótulos), e uma busca por faixa
//   (30/90/180) para dizer há quanto tempo o status não muda. "Sem mudar de status" é JQL em lote (`trgJqlSemMudanca`): nenhum histórico é lido ticket a
//   ticket. TRG_IGNORA_PADRAO = dias em que uma migração de fluxo mudou o status de muitos tickets de uma vez (21/12/2026: ~1.500) — a mudança
//   daquele dia não conta. Migração nova = acrescentar o dia aqui ou em TRIAGEM_IGNORA_DIAS (lista de datas, troca o padrão).
//   Falhou uma busca, falha a leitura inteira (nunca "fila vazia"). Administrativo (reunião, rotina, não faturável, ausência; projeto ITPR/ARQ; rótulo
//   `processo-administrativo`) vem com `admin:true` e fica fora dos contadores — `trgAdmin` é o ponto único dessa regra.
//
// ---------------------------------------------------------------------------------------
// ESCRITA — POST /api/transicao {triagem:{acao, …}, issue, email, token}   (`trgEscreve`)
// ---------------------------------------------------------------------------------------
//   classificar {motivo, revisar?, texto?, base?}         lê → já está assim? → confere `base` → rótulos → comentário
//   limpar      {base?}                                   lê → já está sem? → confere `base` → tira os `triagem-*`
//   encerrar    {destino:'concluir'|'cancelar', texto, transitionId?, lote?}
//                                                         lê → transições → transição → RELÊ o status → comentário → tira os `triagem-*`
//   conferir    {}                                        só lê (status + rótulos); nunca escreve
//   Sucesso: {ok:true, acao, issue, …}. Falha: {ok:false, codigo, erro}. Regras:
//   • `base` = o que a tela mostrava (null ou {m, rev}); o ticket tem outro agora → 409 `mudou` + `atual`, nada escrito. Sem `base` = não confere.
//   • Repetir não duplica: rótulos já iguais, ou ticket já concluído → `ja:true`, zero escrita, zero comentário.
//   • `jira-fora` e `rede` = NADA foi enviado (falhou a leitura): pode repetir. Escrita sem resposta clara (5xx, prazo, rede) → a lib RELÊ o ticket: valeu,
//     segue; não dá para afirmar → `nao-confirmado`, que a tela só CONFERE, nunca repete.
//   • Comentário é melhor esforço depois da decisão gravada: `comentario` true (publicado) · false (não saiu, ver `avisos`) · null (não era para sair).
//     Projeto AMS → nota interna. Categoria do projeto ilegível → NÃO comenta (`avisos:['sem-categoria']`): nunca arriscar comentário público.
//   • 401 antes de qualquer escrita → `tokenInvalido` (a rota responde `precisaToken` e o painel repete); depois de uma escrita aceita, nunca.
//   • `lote:true` → `autoriza(projeto)` decide antes de escrever (api/transicao.js: gestor, admin ou gerente DO projeto). É o que o servidor consegue
//     saber: um pedido por ticket sem `lote` é o "encerrar um", que qualquer pessoa já podia fazer pela mudança de status.
import { jiraSearchAll } from './util.js';
import { pedeJson, orcamento, ErroOrigem } from './rede.js';

export const TRG_V = 1;
export const TRG_PREFIXO = 'triagem-';
const PRE_REV = 'triagem-revisar-';
// Na ordem em que valem quando há mais de um. revPadrao = dias até a revisão quando a pessoa não escolhe.
export const TRG_MOTIVOS = [
  { m: 'fantasma', label: 'triagem-fantasma', ic: '👻', rot: 'Fantasma', revPadrao: 30 },
  { m: 'esquecido', label: 'triagem-esquecido', ic: '💤', rot: 'Esquecido', revPadrao: 30 },
  { m: 'despriorizado', label: 'triagem-despriorizado', ic: '⏸', rot: 'Despriorizado', revPadrao: 30 },
  { m: 'backlog', label: 'triagem-backlog', ic: '📦', rot: 'Backlog puro', revPadrao: 90 },
];
export const TRG_REV_MAX = 180;
export const TRG_DIAS_PADRAO = 30;
export const TRG_FAIXAS = [30, 90, 180];
export const TRG_DESC_MIN = 40;
export const TRG_MAX = 600;
export const TRG_TXT_MIN = 5;
export const TRG_TXT_MAX = 500;
export const TRG_IGNORA_PADRAO = ['2026-12-21'];
export const TRG_RE_ADMIN = /reuni|meeting|n[aã]o fatur|\badm\b|rotina|aus[eê]ncia|f[eé]rias|folga/i;
export const TRG_CAT_ADMIN = /^(ITPR|ARQ)$/;
export const TRG_LABEL_ADMIN = 'processo-administrativo';
export const TRG_ACOES = ['classificar', 'limpar', 'encerrar', 'conferir'];
export const TRG_PRAZO_MS = 8000;        // cada pedido ao Jira na escrita
export const TRG_ORCAMENTO_MS = 50000;   // a escrita inteira (a função tem 60 s)
const PAG = 100;

// Trocáveis em teste: { agora():Date, espera(ms), busca(jiraSearchAll) }.
export const TRG_DEPS = {};
const espera = (ms) => (TRG_DEPS.espera ? TRG_DEPS.espera(ms) : new Promise((r) => { setTimeout(r, ms); }));
const FMT_SP = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' });
export const trgHoje = () => FMT_SP.format(TRG_DEPS.agora ? TRG_DEPS.agora() : new Date());

// ---------------------------------------------------------------------------------------------------------------------------- datas
const dataOk = (s) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s || ''))) return false;
  const d = new Date(`${s}T12:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
export const trgMais = (iso, n) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const ddmmaa = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
// Carimbo do Jira ("2026-12-21T01:31:07.000-0300") → o dia em São Paulo; '' quando não dá para ler.
function diaSP(iso) {
  const t = Date.parse(String(iso || '').replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
  return Number.isFinite(t) ? FMT_SP.format(new Date(t)) : '';
}

// ---------------------------------------------------------------------------------------------------------------------------- regras puras
const motivoDe = (m) => TRG_MOTIVOS.find((x) => x.m === m) || null;
export function trgDeLabels(labels, hoje) {
  const ls = Array.isArray(labels) ? labels.map(String) : [];
  const ms = TRG_MOTIVOS.filter((x) => ls.includes(x.label));
  if (!ms.length) return null;
  const revs = ls.filter((l) => l.startsWith(PRE_REV)).map((l) => l.slice(PRE_REV.length)).filter(dataOk).sort();
  const rev = revs[0] || '';   // duas datas (edição à mão): vale a mais próxima — volta antes para a fila, nunca depois
  return { m: ms[0].m, rev, vencida: !!rev && rev <= hoje, multi: ms.length > 1 || revs.length > 1 };
}
// O que as listas levam: {m, rev, vencida} ou null.
export const trgDaLista = (labels, hoje) => { const t = trgDeLabels(labels, hoje); return t ? { m: t.m, rev: t.rev, vencida: t.vencida } : null; };

// Sigla da categoria do projeto (o porte de fatSiglaDe/relSiglaDe só para o que importa aqui: ITPR e ARQ; as outras devolvem '').
export function trgSiglaCat(categoria, nome) {
  const pref = (s) => { const m = /^\s*([A-Z]{2,5})\s*\|/.exec(String(s || '')); return m ? m[1] : ''; };
  const c = String(categoria || '').trim();
  if (c && c !== 'Sem categoria') {
    if (TRG_CAT_ADMIN.test(c)) return c;
    const p = pref(c); if (/^(DEA|DEF|PEA|PEF|DAMS|PAMS|ARQ|IMI|IPA|ITPR)$/.test(p)) return p;
    const t = c.toLowerCase();
    if (/arquiv/.test(t)) return 'ARQ';
    if (/ams|melhorias?\s+internas|produtos|acelerador/.test(t)) return '';
    if (/tarefas|processos|rotinas/.test(t)) return 'ITPR';
    if (/escopo\s+(aberto|fechado)/.test(t)) return '';
  }
  return pref(nome);
}
/** Administrativo (existe para receber horas, não para entregar)? Ponto ÚNICO: a marca explícita do R318 entra aqui. */
export function trgAdmin(t, categoria, nome) {
  return TRG_RE_ADMIN.test(String((t && t.t) || '')) || !!(t && Array.isArray(t.labels) && t.labels.includes(TRG_LABEL_ADMIN))
    || TRG_CAT_ADMIN.test(trgSiglaCat(categoria, nome));
}

/** Caracteres ÚTEIS da descrição: sem títulos, sem linha-rótulo de modelo ("Contexto:") e sem linha de menos de 3 caracteres. */
export function trgDescLen(adf) {
  let n = 0;
  const texto = (no) => {
    if (!no || typeof no !== 'object') return '';
    if (no.type === 'text') return no.text || '';
    if (no.type === 'inlineCard') return (no.attrs && no.attrs.url) || '';   // link para a especificação é descrição
    if (no.type === 'hardBreak') return '\n';
    return (no.content || []).map(texto).join('');
  };
  const anda = (no) => {
    if (!no || typeof no !== 'object' || no.type === 'heading') return;
    if (['paragraph', 'codeBlock', 'taskItem', 'decisionItem'].includes(no.type)) {
      texto(no).split('\n').forEach((l) => { const s = l.replace(/\s+/g, ' ').trim(); if (s.length >= 3 && !s.endsWith(':')) n += s.length; });
      return;
    }
    (no.content || []).forEach(anda);
  };
  anda(adf);
  return n;
}

/** Os sinais do ticket, sempre nesta ordem. */
export function trgSinais(t) {
  const s = [];
  if (!t.respId) s.push('sem-resp');
  if (Number(t.descLen || 0) < TRG_DESC_MIN) s.push('sem-desc');
  if (Number(t.stFaixa) > 0) s.push('st-parado');
  if (t.tg && t.tg.vencida) s.push('revisao');
  return s;
}
/** Motivo SUGERIDO — só dica na tela, nunca gravado sozinho. */
export function trgSugere(t) {
  const s = t.sinais || [];
  if (s.includes('sem-desc')) return 'fantasma';
  if (s.includes('st-parado')) return t.statCat === 'new' ? 'backlog' : 'esquecido';
  return '';
}
export const trgNaFila = (t) => (t.tg ? !!t.tg.vencida : (t.sinais || []).length > 0);
/** Posto de lado de propósito (⏸/📦) e a revisão ainda não chegou: fora da contagem e da cobrança dos parados. A tela tem o espelho (`trgForaCobranca`). */
export const trgForaDaCobranca = (tg, hoje) => !!(tg && (tg.m === 'despriorizado' || tg.m === 'backlog') && tg.rev && tg.rev > hoje);
export function trgOrdena(a, b) {
  const s = Number(b.seg || 0) - Number(a.seg || 0); if (s) return s;
  const r = Number(!!a.respId) - Number(!!b.respId); if (r) return r;
  return String(a.k).localeCompare(String(b.k), 'en', { numeric: true });
}

/** JQL "criado e sem mudar de status há `dias` dias", sem contar o que aconteceu nos dias `ignora`. Datas absolutas (SP). */
export function trgJqlSemMudanca(dias, hoje, ignora) {
  const A = trgMais(hoje, -dias);
  const fora = [...new Set((ignora || []).filter((d) => dataOk(d) && d >= A && d <= hoje))].sort();
  const partes = [`created <= "${A}"`]; let ini = A;
  for (const d of fora) {
    // o limite de cima leva a hora: `DURING (…, "2026-12-21")` incluía a migração das 01:31 daquele dia
    if (d > ini) partes.push(`NOT status changed DURING ("${ini}", "${trgMais(d, -1)} 23:59")`);
    ini = trgMais(d, 1);
  }
  if (ini <= hoje) partes.push(`NOT status changed AFTER "${ini}"`);
  return partes.join(' AND ');
}
/** Os dias a ignorar: TRIAGEM_IGNORA_DIAS (datas separadas por vírgula) no lugar do padrão; valor sem nenhuma data válida = o padrão. */
export function trgIgnora() {
  const l = String(process.env.TRIAGEM_IGNORA_DIAS || '').split(/[\s,;]+/).filter(dataOk);
  return l.length ? [...new Set(l)].sort() : TRG_IGNORA_PADRAO;
}
/** 30, 90 ou 180: o pedido, senão TRIAGEM_DIAS, senão 30. */
export function trgDias(q) {
  const n = [Number(q), Number(process.env.TRIAGEM_DIAS)].find((x) => TRG_FAIXAS.includes(x));
  return n || TRG_DIAS_PADRAO;
}

/** Rótulos do ticket × alvo ({m, rev} ou null) → o que pôr e o que tirar. Só mexe nos que começam por `triagem-`. */
export function trgLabelsDesejadas(atuais, alvo) {
  const ls = Array.isArray(atuais) ? atuais.map(String) : [];
  const mot = alvo && motivoDe(alvo.m);
  const quer = mot ? [mot.label, ...(alvo.rev ? [`${PRE_REV}${alvo.rev}`] : [])] : [];
  return { add: quer.filter((l) => !ls.includes(l)), remove: ls.filter((l) => l.startsWith(TRG_PREFIXO) && !quer.includes(l)) };
}

/** Resposta do GET /transitions → [{id, nome, para, categoria}]. */
export const trgTransicoes = (raw) => (Array.isArray(raw) ? raw : []).filter((t) => t && t.id && t.isAvailable !== false).map((t) => ({
  id: String(t.id), nome: t.name || '', para: (t.to && t.to.name) || '', categoria: (t.to && t.to.statusCategory && t.to.statusCategory.key) || '',
}));
/** 'concluir' = categoria done sem "cancel" (Concluído/Feito primeiro) · 'cancelar' = categoria done com "cancel". null = o fluxo não tem. */
export function trgEscolheTransicao(transicoes, destino) {
  const done = (Array.isArray(transicoes) ? transicoes : []).filter((t) => t && t.categoria === 'done');
  const RE = /cancel/i;
  if (destino === 'cancelar') return done.find((t) => RE.test(t.para)) || done.find((t) => RE.test(t.nome)) || null;
  if (destino !== 'concluir') return null;
  const l = done.filter((t) => !RE.test(`${t.nome} ${t.para}`));
  return l.find((t) => /conclu|feito|done|particip|realiz/i.test(`${t.nome} ${t.para}`)) || l[0] || null;
}

const limpaTexto = (s) => String(s == null ? '' : s).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, ' ').trim();
/** Confere o pedido antes de qualquer chamada ao Jira → {ok:true, dados} | {ok:false, erro}. */
export function trgValida(acao, dados, hoje) {
  const d = dados && typeof dados === 'object' && !Array.isArray(dados) ? dados : {};
  const nao = (erro) => ({ ok: false, erro });
  if (!TRG_ACOES.includes(acao)) return nao('Ação inválida (classificar, limpar, encerrar ou conferir).');
  const out = {};
  if (acao === 'conferir') return { ok: true, dados: out };
  if (d.base !== undefined) {
    const b = d.base;
    if (b !== null && !(b && typeof b === 'object' && motivoDe(b.m) && (!b.rev || dataOk(b.rev)))) return nao('Classificação anterior inválida.');
    out.base = b === null ? null : { m: b.m, rev: b.rev || '' };
  }
  if (acao === 'limpar') return { ok: true, dados: out };
  if (d.texto != null && typeof d.texto !== 'string') return nao('Texto inválido.');
  out.texto = limpaTexto(d.texto);
  if (out.texto.length > TRG_TXT_MAX) return nao(`Texto longo demais (máximo de ${TRG_TXT_MAX} caracteres).`);
  if (acao === 'classificar') {
    const mot = motivoDe(d.motivo);
    if (!mot) return nao('Escolha o motivo: fantasma, esquecido, despriorizado ou backlog.');
    out.motivo = mot.m;
    const rev = d.revisar == null ? '' : String(d.revisar).trim();
    if (rev) {
      if (!dataOk(rev)) return nao('Data de revisão inválida.');
      if (rev <= hoje) return nao('A data de revisão precisa ser depois de hoje.');
      if (rev > trgMais(hoje, TRG_REV_MAX)) return nao(`A revisão pode ser no máximo daqui a ${TRG_REV_MAX} dias.`);
    }
    out.revisar = rev || trgMais(hoje, mot.revPadrao);
    if (mot.m === 'despriorizado' && out.texto.length < TRG_TXT_MIN) return nao(`Diga por que foi despriorizado (mínimo de ${TRG_TXT_MIN} caracteres).`);
    return { ok: true, dados: out };
  }
  if (!['concluir', 'cancelar'].includes(d.destino)) return nao('Destino inválido (concluir ou cancelar).');
  out.destino = d.destino;
  if (out.texto.length < TRG_TXT_MIN) return nao(`Diga por que está encerrando (mínimo de ${TRG_TXT_MIN} caracteres).`);
  const tr = d.transitionId == null ? '' : String(d.transitionId).trim();
  if (tr && !/^\d{1,12}$/.test(tr)) return nao('Transição inválida.');
  out.transitionId = tr;
  out.lote = d.lote === true;
  return { ok: true, dados: out };
}

/** A 1ª linha do comentário — só o servidor a escreve. */
export function trgMarcador(acao, motivo) {
  if (acao === 'encerrar') return '🧟 Triagem · ✅ Encerrado';
  const m = motivoDe(motivo) || TRG_MOTIVOS[0];
  return `🧟 Triagem · ${m.ic} ${m.rot}`;
}
export function trgMontaADF({ acao, motivo, revisar, texto }) {
  const linhas = [trgMarcador(acao, motivo)];
  if (acao !== 'encerrar' && dataOk(revisar)) linhas.push(`Revisar em: ${ddmmaa(revisar)}`);
  const t = limpaTexto(texto);
  if (t) linhas.push('', ...t.split('\n'));
  return { type: 'doc', version: 1, content: linhas.map((l) => ({ type: 'paragraph', content: l ? [{ type: 'text', text: l }] : [] })) };
}

// ---------------------------------------------------------------------------------------------------------------------------- leitura
const CAMPOS = ['summary', 'issuetype', 'status', 'project', 'assignee', 'priority', 'timespent', 'updated', 'created', 'statuscategorychangedate',
  'duedate', 'parent', 'labels', 'description'];
/** O payload do ?triagem=1. `projJql` = o recorte por projeto já montado pela rota ('project in (…) AND ' ou ''); `ctl` = orçamento e medidor. */
export async function trgLe({ dias = TRG_DIAS_PADRAO, projJql = '', ctl } = {}) {
  const hoje = trgHoje(); const ignora = trgIgnora();
  const busca = TRG_DEPS.busca || jiraSearchAll;
  let parou = false;   // falhou uma, as outras não pedem mais páginas
  const c = ctl && ctl.orc ? { ...ctl, orc: { ...ctl.orc, resta: () => (parou ? 0 : ctl.orc.resta()) } } : ctl;
  const faixas = TRG_FAIXAS.filter((f) => f >= dias);
  const aberto = `${projJql}statusCategory != Done`;
  const sem = (n) => trgJqlSemMudanca(n, hoje, ignora);
  let rc; let rk; let rf;
  try {
    [rc, rk, ...rf] = await Promise.all([
      busca({ jql: `${aberto} AND timespent > 0 AND (description is EMPTY OR assignee is EMPTY OR (${sem(dias)})) ORDER BY timespent DESC`,
        fields: CAMPOS, pageSize: PAG, maxPages: TRG_MAX / PAG, ctl: c }),
      busca({ jql: `${aberto} AND labels in (${TRG_MOTIVOS.map((m) => m.label).join(', ')}) ORDER BY timespent DESC`, fields: CAMPOS, pageSize: PAG, maxPages: 3, ctl: c }),
      ...faixas.map((f) => busca({ jql: `${aberto} AND timespent > 0 AND (${sem(f)}) ORDER BY timespent DESC`, fields: ['status'], pageSize: PAG, maxPages: TRG_MAX / PAG, ctl: c })),
    ]);
  } catch (e) { parou = true; throw e; }

  const cortouFaixas = rf.some((r) => r.truncado);
  const faixaDe = new Map();
  rf.forEach((r, i) => r.issues.forEach((it) => faixaDe.set(it.key, faixas[i])));   // em ordem crescente: fica a maior
  const candidatos = new Set(rc.issues.map((it) => it.key));
  const projetos = {}; const vistos = new Set(); const itens = [];
  for (const it of [...rc.issues, ...rk.issues]) {
    if (vistos.has(it.key)) continue;
    vistos.add(it.key);
    const f = it.fields || {}; const proj = f.project || {};
    const p = proj.key || String(it.key).split('-')[0];
    if (!projetos[p]) projetos[p] = { nome: proj.name || p, categoria: (proj.projectCategory && proj.projectCategory.name) || 'Sem categoria' };
    const st = f.status || {}; const ass = f.assignee || {};
    const t = {
      k: it.key, resumo: f.summary || '', p, t: (f.issuetype && f.issuetype.name) || '', sub: !!(f.issuetype && f.issuetype.subtask),
      status: st.name || '', statCat: (st.statusCategory && st.statusCategory.key) || '',
      respId: ass.accountId || '', resp: ass.displayName || '', prio: (f.priority && f.priority.name) || '',
      seg: Number(f.timespent || 0), up: f.updated || '', criado: diaSP(f.created), venc: f.duedate || '', pai: (f.parent && f.parent.key) || '',
      catDesde: diaSP(f.statuscategorychangedate), stFaixa: faixaDe.get(it.key) || 0, descLen: trgDescLen(f.description), tg: trgDaLista(f.labels, hoje),
    };
    // A busca da faixa foi cortada: o candidato que tem responsável e descrição só pode ter entrado pelo status parado — não o deixa sem sinal.
    if (cortouFaixas && !t.stFaixa && candidatos.has(t.k) && t.respId && f.description) t.stFaixa = dias;
    t.sinais = trgSinais(t);
    t.sug = t.tg ? '' : trgSugere(t);
    t.naFila = trgNaFila(t);
    t.admin = trgAdmin({ t: t.t, labels: f.labels }, projetos[p].categoria, projetos[p].nome);
    itens.push(t);
  }
  itens.sort(trgOrdena);

  const soma = (l) => ({ n: l.length, seg: l.reduce((s, t) => s + t.seg, 0) });
  const val = itens.filter((t) => !t.admin); const fila = val.filter((t) => t.naFila);
  return {
    meta: {
      v: TRG_V, hoje, geradoEm: (TRG_DEPS.agora ? TRG_DEPS.agora() : new Date()).toISOString(), dias, faixas: TRG_FAIXAS, ignora,
      truncado: { cand: !!rc.truncado, class: !!rk.truncado, faixas: cortouFaixas }, admin: itens.length - val.length,
      fila: soma(fila), semResp: soma(fila.filter((t) => t.sinais.includes('sem-resp') && t.seg > 0)),
      porMotivo: Object.fromEntries(TRG_MOTIVOS.map((m) => [m.m, val.filter((t) => !t.naFila && t.tg && t.tg.m === m.m).length])),
      porSinal: Object.fromEntries(['sem-resp', 'sem-desc', 'st-parado', 'revisao'].map((s) => [s, fila.filter((t) => t.sinais.includes(s)).length])),
    },
    projetos, itens,
  };
}

// ---------------------------------------------------------------------------------------------------------------------------- escrita
const falha = (codigo, erro, extra) => ({ ok: false, codigo, erro, ...(extra || {}) });
const TOKEN = () => falha('token', 'Sem permissão — token inválido/expirado ou sem acesso ao projeto.', { tokenInvalido: true });
// Texto da recusa do Jira ({errorMessages, errors} ou texto puro), curto.
function jiraMsg(texto) {
  const t = String(texto == null ? '' : texto);
  try {
    const j = JSON.parse(t);
    const m = [...(Array.isArray(j.errorMessages) ? j.errorMessages : []), ...Object.values(j.errors || {})].filter((x) => typeof x === 'string' && x).join(' ');
    if (m) return m.slice(0, 200);
  } catch (e) { /* texto puro */ }
  return t.replace(/\s+/g, ' ').trim().slice(0, 200);
}
// GET com prazo, 429 e orçamento (pedeJson). → {ok, dados} | a falha já em português. Nada foi escrito por aqui.
async function le(url, C) {
  let r;
  try { r = await pedeJson(url, { headers: C.headers }, { origem: 'Jira', prazoMs: TRG_PRAZO_MS, ctl: C.ctl }); }
  catch (e) {
    const rede = e instanceof ErroOrigem && e.codigo === 'rede';
    return falha(rede ? 'rede' : 'jira-fora', rede ? 'Não consegui falar com o Jira. Nada foi gravado.' : 'O Jira não respondeu agora. Nada foi gravado — tente de novo em instantes.');
  }
  if (r.ok) return { ok: true, dados: r.dados || {} };
  if (r.status === 401) return TOKEN();
  if (r.status === 403) return falha('permissao', `Sem permissão para abrir ${C.issue} no Jira.`);
  if (r.status === 404) return falha('nao-encontrado', `${C.issue} não existe ou você não tem acesso a ele.`);
  if (r.status >= 500) return falha('jira-fora', `O Jira não respondeu agora (${r.status}). Nada foi gravado — tente de novo em instantes.`);
  return falha('recusa', `O Jira recusou a leitura (${r.status}): ${jiraMsg(r.texto)}`);
}
// PUT/POST. Só o 429 é refeito (o Jira não executou); 5xx, prazo e rede voltam `incerto:true` e NUNCA são repetidos aqui.
async function escreve(metodo, url, corpo, C) {
  for (let i = 0; ; i += 1) {
    const prazo = Math.min(TRG_PRAZO_MS, C.ctl.orc.resta());
    if (prazo <= 0) return { ok: false, naoEnviado: true, status: 0, texto: '' };
    let r;
    try { r = await fetch(url, { method: metodo, headers: C.headers, body: JSON.stringify(corpo), signal: AbortSignal.timeout(Math.ceil(prazo)) }); }
    catch (e) { return { ok: false, incerto: true, status: 0, texto: '' }; }
    if (r.ok) { r.text().catch(() => {}); return { ok: true, status: r.status }; }
    const texto = await r.text().catch(() => '');
    if (r.status !== 429) return { ok: false, incerto: r.status >= 500 || r.status === 408, status: r.status, texto };
    const s = Number(r.headers && r.headers.get && r.headers.get('retry-after')); const pausa = Math.min(Number.isFinite(s) && s > 0 ? s * 1000 : 1000, 5000);
    if (i >= 2 || pausa + 1000 >= C.ctl.orc.resta()) return { ok: false, naoEnviado: true, status: 429, texto };
    await espera(pausa);
  }
}
const statusDe = (f) => ({ nome: (f.status && f.status.name) || '', categoria: (f.status && f.status.statusCategory && f.status.statusCategory.key) || '' });
async function leTicket(C) {
  const r = await le(`${C.url}?fields=status,labels,project`, C);
  if (!r.ok) return r;
  const f = r.dados.fields;
  if (!f || !f.status) return falha('jira-fora', `Resposta ilegível do Jira ao ler ${C.issue}. Nada foi gravado.`);
  const labels = Array.isArray(f.labels) ? f.labels : [];
  return { ok: true, status: statusDe(f), labels, tg: trgDeLabels(labels, C.hoje), proj: (f.project && f.project.key) || C.issue.split('-')[0] };
}
const tgCurto = (tg) => (tg ? { m: tg.m, rev: tg.rev } : null);
const igualTg = (a, b) => (!a && !b) || !!(a && b && a.m === b.m && (a.rev || '') === (b.rev || ''));
// Põe/tira os rótulos por add/remove. → {ok} | {ok:false, …falha} (nada gravado) | {ok:false, codigo:'nao-confirmado'}
async function gravaRotulos(dif, alvo, C) {
  const r = await escreve('PUT', C.url, { update: { labels: [...dif.add.map((l) => ({ add: l })), ...dif.remove.map((l) => ({ remove: l }))] } }, C);
  if (r.ok) return { ok: true };
  if (r.naoEnviado) return falha('jira-fora', 'O Jira está recebendo pedidos demais agora. Nada foi gravado — tente de novo em instantes.');
  if (r.incerto) {
    const l = await leTicket(C);
    const d = l.ok ? trgLabelsDesejadas(l.labels, alvo) : null;
    if (d && !d.add.length && !d.remove.length) return { ok: true };
    return falha('nao-confirmado', `O Jira não confirmou o rótulo de ${C.issue}. Confira antes de tentar de novo.`);
  }
  if (r.status === 401) return TOKEN();
  if (r.status === 403) return falha('permissao', `Sem permissão para editar ${C.issue}. Nada foi gravado.`);
  if (r.status === 404) return falha('nao-encontrado', `${C.issue} não existe ou você não tem acesso a ele.`);
  return falha('rotulo', 'O Jira não aceitou o rótulo neste projeto (o campo Rótulos não está na tela de edição). Nada foi gravado.', { detalhe: jiraMsg(r.texto) });
}
// Comentário depois da decisão já gravada. → {comentario, aviso?}
async function comenta(adf, C, proj) {
  let interno = null;
  try { interno = await C.interno(proj); } catch (e) { interno = null; }
  if (interno == null) return { comentario: null, aviso: 'sem-categoria' };
  const r = await escreve('POST', `${C.url}/comment`, { body: adf, ...(interno ? { properties: [{ key: 'sd.public.comment', value: { internal: true } }] } : {}) }, C);
  if (r.ok) return { comentario: true, interno };
  return { comentario: false, aviso: r.incerto ? 'comentario-incerto' : 'sem-comentario' };
}

async function classifica(d, C) {
  const T = await leTicket(C); if (!T.ok) return T;
  if (T.status.categoria === 'done') return falha('concluido', `${C.issue} já está encerrado (${T.status.nome}) — não entra na triagem.`, { status: T.status });
  const alvo = { m: d.motivo, rev: d.revisar };
  const dif = trgLabelsDesejadas(T.labels, alvo);
  // ANTES de conferir a `base`: o navegador reenvia sozinho um POST cuja conexão caiu, e a 2ª chegada encontra o que a 1ª gravou — não é "outra pessoa"
  if (!dif.add.length && !dif.remove.length) return { ok: true, tg: alvo, ja: true, comentario: null, avisos: d.texto ? ['ja-sem-comentario'] : [] };
  if (d.base !== undefined && !igualTg(d.base, T.tg)) return falha('mudou', 'Outra pessoa classificou este ticket enquanto você decidia.', { http: 409, atual: tgCurto(T.tg) });
  const g = await gravaRotulos(dif, alvo, C); if (!g.ok) return g;
  const avisos = []; let comentario = null; let interno;
  if (d.texto) { const c = await comenta(trgMontaADF({ acao: 'classificar', motivo: d.motivo, revisar: d.revisar, texto: d.texto }), C, T.proj); comentario = c.comentario; interno = c.interno; if (c.aviso) avisos.push(c.aviso); }
  return { ok: true, tg: alvo, comentario, ...(interno ? { interno: true } : {}), avisos };
}
async function limpa(d, C) {
  const T = await leTicket(C); if (!T.ok) return T;
  const dif = trgLabelsDesejadas(T.labels, null);
  if (!dif.remove.length) return { ok: true, tg: null, ja: true, comentario: null, avisos: [] };   // antes da `base`, como no classificar
  if (d.base !== undefined && !igualTg(d.base, T.tg)) return falha('mudou', 'Outra pessoa mudou a classificação deste ticket enquanto você decidia.', { http: 409, atual: tgCurto(T.tg) });
  const g = await gravaRotulos(dif, null, C); if (!g.ok) return g;
  return { ok: true, tg: null, comentario: null, avisos: [] };
}
async function encerra(d, C) {
  const T = await leTicket(C); if (!T.ok) return T;
  if (T.status.categoria === 'done') return { ok: true, feito: true, ja: true, status: T.status, tg: tgCurto(T.tg), comentario: null, avisos: [] };
  if (d.lote) { const nao = C.autoriza ? await C.autoriza(T.proj) : falha('papel', 'Encerrar em lote não está disponível.', { http: 403 }); if (nao) return nao; }
  const l = await le(`${C.url}/transitions`, C); if (!l.ok) return l;
  const trs = trgTransicoes(l.dados.transitions);
  let tr;
  if (d.transitionId) {
    tr = trs.find((t) => t.id === d.transitionId && t.categoria === 'done');
    if (!tr) return falha('transicao', 'Essa transição não está disponível para este ticket agora.', { http: 400, transicoes: trs });
  } else {
    tr = trgEscolheTransicao(trs, d.destino);
    if (!tr) return falha('sem-transicao', `O fluxo de ${C.issue} não tem uma transição para ${d.destino === 'cancelar' ? 'Cancelado' : 'Concluído'} a partir de "${T.status.nome}". Nada foi gravado.`, { transicoes: trs });
  }
  const p = await escreve('POST', `${C.url}/transitions`, { transition: { id: tr.id } }, C);
  if (!p.ok && !p.incerto) {
    if (p.naoEnviado) return falha('jira-fora', 'O Jira está recebendo pedidos demais agora. Nada foi gravado — tente de novo em instantes.');
    if (p.status === 401) return TOKEN();
    if (p.status === 403) return falha('permissao', `Sem permissão para mover ${C.issue}. Nada foi gravado.`);
    // recusada porque o ticket JÁ foi encerrado no meio do caminho (o navegador reenviou o mesmo pedido, outra pessoa concluiu) não é falha
    const X = await leTicket(C);
    if (X.ok && X.status.categoria === 'done') return { ok: true, feito: true, ja: true, status: X.status, tg: tgCurto(X.tg), comentario: null, avisos: [] };
    return falha('recusa', jiraMsg(p.texto) || `o Jira recusou a mudança de status (${p.status})`);
  }
  // Só está encerrado o que a RELEITURA mostra encerrado; aceita e sem releitura = o destino da transição.
  const R = await leTicket(C);
  let status = R.ok ? R.status : null;
  if (!status && p.ok) status = { nome: tr.para, categoria: 'done', presumido: true };
  if (!status || status.categoria !== 'done') return falha('nao-confirmado', `O Jira não confirmou o encerramento de ${C.issue}. Confira antes de tentar de novo.`);
  const avisos = [];
  const c = await comenta(trgMontaADF({ acao: 'encerrar', texto: d.texto }), C, T.proj);
  if (c.aviso) avisos.push(c.aviso);
  const dif = trgLabelsDesejadas(R.ok ? R.labels : T.labels, null);
  let tg = null;
  if (dif.remove.length) { const g = await gravaRotulos(dif, null, C); if (!g.ok) { avisos.push('sem-tirar-rotulo'); tg = tgCurto(T.tg); } }
  return { ok: true, feito: true, status, tg, comentario: c.comentario, ...(c.interno ? { interno: true } : {}), avisos };
}

/**
 * Uma escrita de triagem com o token da pessoa. `interno(projeto)` → true (nota interna) | false (público) | null (não deu para saber);
 * `autoriza(projeto)` → null (pode) | a falha a devolver — só chamada com `lote:true`. Devolve o corpo da resposta (+ `http` e `tokenInvalido`).
 */
export async function trgEscreve({ issue, acao, dados, headers, base, interno, autoriza }) {
  const v = trgValida(acao, dados, trgHoje());
  if (!v.ok) return { http: 400, ok: false, codigo: 'invalido', acao, issue, erro: v.erro };
  const C = { issue, headers, hoje: trgHoje(), url: `${base}/rest/api/3/issue/${encodeURIComponent(issue)}`, ctl: { orc: orcamento(TRG_ORCAMENTO_MS) },
    interno: interno || (async () => null), autoriza };
  let r;
  if (acao === 'classificar') r = await classifica(v.dados, C);
  else if (acao === 'limpar') r = await limpa(v.dados, C);
  else if (acao === 'encerrar') r = await encerra(v.dados, C);
  else { const T = await leTicket(C); r = T.ok ? { ok: true, status: T.status, tg: tgCurto(T.tg) } : T; }
  return { ...r, acao, issue };
}
