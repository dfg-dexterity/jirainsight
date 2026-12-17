// 🧩 TAREFA → SUB-TAREFA DE OUTRA TAREFA, num gesto só (GitHub #276 · JI-972 · R157, 2026-12-17, a pedido de Diego Gozer: "no Jira padrão eu não
// consigo atribuir uma tarefa a outra tarefa, é necessário que ela seja modificada para sub-tarefa e assim vinculada, preciso que esse processo seja
// feito de forma automática quando eu desejo fazer isso").
//
// Em projeto company-managed o Jira NÃO aceita trocar o tipo por edição (PUT /issue): tarefa → sub-tarefa sai pela operação MOVER
// (POST /rest/api/3/bulk/issues/move, assíncrona: devolve um taskId que se acompanha em GET /rest/api/3/bulk/queue/{taskId}). Esta lib é a fonte
// ÚNICA da conversão: confere, monta o corpo do Mover, acompanha a fila e CONFIRMA relendo o ticket. Tudo com o token da PESSOA (`headers` do
// handler) — só quem pode mover no projeto converte. Sub-rota de POST /api/transicao (sem função serverless nova — limite de 12).
//
// ---------------------------------------------------------------------------------------
// CONTRATO v1 (api/transicao.js)
// ---------------------------------------------------------------------------------------
//   {subtarefa:{acao:'conferir', pai[, tipoId]}, issue}   → 200 {ok:true, acao:'conferir', pode, bloqueios:[{codigo,msg[,chaves]}], avisos:[{codigo,msg}],
//                                                             tipos:[{id,nome,ic,sugerido}], tipo:{id,nome,ic}|null,
//                                                             status:{de:{id,nome}, para:{id,nome}|null, muda},
//                                                             de:{k,r,t,ic,st,pai:{k,r}|null}, para:{k,r,t,ic,st,n,pai:{k,r,t,ic,n}|null}}
//                                                           | 200 {ok:false, codigo, erro}  (leitura que falhou — nunca "pode")
//   {subtarefa:{acao:'converter', pai[, tipoId]}, issue}  → 200 {ok:true, feito:true[, ja:true], issue, pai, tipo:{id,nome,ic}, status:{nome,categoria}}
//                                                           | 200 {ok:true, pendente:true, taskId}      (o Jira ainda está movendo: a tela consulta `andamento`)
//                                                           | 200 {ok:false, codigo, erro[, bloqueios]} (nada mudou — ou o Jira recusou)
//   {subtarefa:{acao:'andamento', pai, taskId}, issue}    → as mesmas três formas (uma consulta à fila + releitura quando terminou)
//   pai inválido, pai = o próprio ticket, ação desconhecida, tipoId/taskId fora do formato = 400 {erro}.
//   401 do Jira ANTES de QUALQUER POST do Mover (leituras ou o 1º POST recusado) = 401 {precisaToken, tokenInvalido} (nada foi gravado — regra do PR #250).
//   Depois de um POST do Mover de resultado incerto (5xx na 1ª tentativa), a recusa da 2ª — 401 inclusive — = {ok:false, codigo:'nao-confirmado'}
//   (revisão de 2026-12-17: o 1º pode estar movendo; precisaToken faria o painel repetir o `converter` inteiro).
//   401 DEPOIS de o Mover ser aceito (consulta da fila / releitura) = {ok:true, pendente:true, taskId}: NUNCA precisaToken (a repetição submeteria de novo).
//   `rede` · `jira-fora` · `nao-confirmado` no `converter`/`andamento` = DÚVIDA (o Jira pode ter movido): a tela trata como incerto e só confere.
//   `andamento` não escreve nada: 401 nele = precisaToken (repetir é seguro).
//
// REGRAS
//   • O SUCESSO só existe pela RELEITURA do ticket (é sub-tarefa E parent.key === pai) — nunca pelo status da fila. Fila COMPLETE que a releitura não
//     confirma = {ok:false, codigo:'nao-confirmado'}; releitura que falha depois de COMPLETE = pendente (a tela consulta de novo).
//   • `stConfere` é a AUTORIDADE: o `converter` relê e confere de novo (o que a tela mandou não vale). Bloqueio = nenhuma escrita.
//   • O corpo do Mover sai SÓ de `stMontaPayload` (a API não pôde ser conferida na documentação oficial — o [Manual step] de teste real decide; o que
//     mudar no formato muda ali). Chave do mapeamento: "<PROJ>,<idTipoSubtarefa>,<CHAVE-DO-PAI>"; um ticket por pedido.
//   • Tipo de destino sempre pelo ID (o nome local "Subtarefa" ≠ "Sub-task"). Bug → o tipo de sub-tarefa com "bug"/"defeito" no nome, se existir.
//   • Status: o atual existe no fluxo da sub-tarefa → não muda; senão o 1º de MESMA categoria (senão o 1º) e o mapeamento vai explícito (`targetStatus`).
//   • Toda recusa do Jira é dita em português com o texto dele (≤ 300). 500 (ou 400 citando classificação) na 1ª tentativa → 2ª com
//     inferClassificationDefaults:false (JRACLOUD-98210).
//   • "Tirar do épico" (`stSemPai`, ramo {epico:true, semPai:true} do api/transicao.js): PUT {fields:{parent:null}}; 400 → PUT {update:{parent:[{set:{none:true}}]}}.
//
// Funções PURAS (testadas sem rede): stNodo, stTiposSub, stTipoSugerido, stStatusMapa, stConfere, stMontaPayload, stLeProgresso, stErroPt, stJiraMsg.
// Com rede (pelo ST_DEPS.fetch): stLe, stConverte, stAndamento, stSemPai, e a porta do handler `stRota`.
// Deps trocáveis (testes): ST_DEPS = { fetch, espera(ms), agora() }.

export const ST_DEPS = {
  fetch: (...a) => globalThis.fetch(...a),
  espera: (ms) => new Promise((r) => setTimeout(r, ms)),
  agora: () => Date.now(),
};
export const ST_ORCAMENTO_MS = 20000;              // espera ativa da fila dentro do pedido (a função tem 60 s)
export const ST_ESPERAS = [600, 1000, 1500, 2000];  // intervalo entre consultas; depois da última, repete a última
const RE_ISSUE = /^[A-Za-z][A-Za-z0-9_]*-\d+$/;
const RE_TASK = /^[\w-]{1,80}$/;
const RE_TIPO = /^\d{1,20}$/;
const CAMPOS = 'summary,issuetype,project,parent,subtasks,status';
const MAX_ERRO = 300;
const FIM_ERRO = new Set(['FAILED', 'CANCELLED', 'DEAD']);
const F = (...a) => ST_DEPS.fetch(...a);

// ---------------------------------------------------------------------------------------------------------------------------- puras
const nivelDe = (it) => {
  const n = it && it.hierarchyLevel;
  if (typeof n === 'number' && Number.isFinite(n)) return n;
  return it && it.subtask ? -1 : 0;
};
const statusDe = (s) => ({ id: String((s && s.id) || ''), nome: (s && s.name) || '', cat: (s && s.statusCategory && s.statusCategory.key) || '' });

// JSON de GET /issue → nó normalizado {k, id, r, t, tid, ic, n, sub, proj, st:{id,nome,cat}, pai:{k,id,r,t,ic,n,st}|null, subs:[chaves]}
export function stNodo(j) {
  const f = (j && j.fields) || {};
  const it = f.issuetype || {};
  const n = nivelDe(it);
  const k = String((j && j.key) || '');
  const par = f.parent && f.parent.key ? f.parent : null;
  const pf = (par && par.fields) || {};
  return {
    k, id: String((j && j.id) || ''), r: f.summary || '', t: it.name || '', tid: String(it.id || ''), ic: it.iconUrl || '',
    n, sub: !!it.subtask || n === -1, proj: (f.project && f.project.key) || k.split('-')[0],
    st: statusDe(f.status),
    pai: par ? { k: par.key, id: String(par.id || ''), r: pf.summary || '', t: (pf.issuetype && pf.issuetype.name) || '', ic: (pf.issuetype && pf.issuetype.iconUrl) || '',
      n: pf.issuetype ? nivelDe(pf.issuetype) : null, st: (pf.status && pf.status.name) || '' } : null,
    subs: (Array.isArray(f.subtasks) ? f.subtasks : []).map((s) => s && s.key).filter(Boolean),
  };
}

// issueTypes do projeto (GET /project/{key}) → só os de sub-tarefa: [{id, nome, ic, un}]
export function stTiposSub(tiposProjeto) {
  return (Array.isArray(tiposProjeto) ? tiposProjeto : [])
    .filter((t) => t && t.id != null && (t.subtask === true || t.hierarchyLevel === -1))
    .map((t) => ({ id: String(t.id), nome: t.name || '', ic: t.iconUrl || '', un: t.untranslatedName || '' }));
}

// Bug/defeito → o 1º tipo de sub-tarefa com "bug"/"defeito" no nome; senão o "Subtarefa"/"Sub-task"; senão o 1º. '' = nenhum.
export function stTipoSugerido(tipos, tipoAtualNome) {
  const l = Array.isArray(tipos) ? tipos : [];
  if (!l.length) return '';
  if (/bug|defeito/i.test(String(tipoAtualNome || ''))) {
    const b = l.find((t) => /bug|defeito/i.test(t.nome));
    if (b) return b.id;
  }
  const RE_SUB = /^sub-?\s?tarefa$|^sub-?\s?task$/i;
  const s = l.find((t) => RE_SUB.test(String(t.nome).trim()) || RE_SUB.test(String(t.un || '').trim()));
  return (s || l[0]).id;
}

// GET /project/{key}/statuses ([{id:<tipo>, statuses:[…]}]) → {<idTipo>: [{id,nome,cat}]}. Um mapa pronto passa direto.
export function stStatusMapa(raw) {
  if (raw && !Array.isArray(raw) && typeof raw === 'object') return raw;
  const m = {};
  (Array.isArray(raw) ? raw : []).forEach((t) => { if (t && t.id != null) m[String(t.id)] = (Array.isArray(t.statuses) ? t.statuses : []).map(statusDe); });
  return m;
}

const lista10 = (ks) => ks.slice(0, 10).join(', ') + (ks.length > 10 ? ` e mais ${ks.length - 10}` : '');

// A AUTORIDADE da conversão. alvo/pai = stNodo(...); tiposProjeto = issueTypes do projeto do PAI; statusPorTipo = /statuses do projeto do pai.
export function stConfere({ alvo, pai, tiposProjeto, statusPorTipo, tipoId } = {}) {
  const bloqueios = []; const avisos = [];
  const A = alvo || {}; const P = pai || {};
  const tiposSub = stTiposSub(tiposProjeto);
  const sug = stTipoSugerido(tiposSub, A.t);
  const pedido = tipoId == null ? '' : String(tipoId).trim();
  const escolhido = pedido ? tiposSub.find((t) => t.id === pedido) : tiposSub.find((t) => t.id === sug);
  const tipos = tiposSub.map((t) => ({ id: t.id, nome: t.nome, ic: t.ic, sugerido: t.id === sug }));
  const tipo = escolhido ? { id: escolhido.id, nome: escolhido.nome, ic: escolhido.ic } : null;

  // status: o atual existe no fluxo do tipo de destino → não muda; senão o 1º de mesma categoria, senão o 1º
  const de = { id: (A.st && A.st.id) || '', nome: (A.st && A.st.nome) || '' };
  let para = null; let muda = false;
  const mapa = stStatusMapa(statusPorTipo);
  const doDestino = tipo && Array.isArray(mapa[tipo.id]) ? mapa[tipo.id] : null;
  if (doDestino && doDestino.length) {
    const igual = doDestino.find((s) => s.id === de.id);
    if (igual) para = { id: igual.id, nome: igual.nome };
    else {
      const mesma = doDestino.find((s) => s.cat && A.st && s.cat === A.st.cat) || doDestino[0];
      para = { id: mesma.id, nome: mesma.nome }; muda = true;
    }
  }
  const status = { de, para, muda };

  const bl = (codigo, msg, extra) => bloqueios.push({ codigo, msg, ...(extra || {}) });
  if (A.k && A.k === P.k) bl('si-mesmo', `${A.k} não pode ser sub-tarefa de si mesmo.`);
  else if (A.sub && A.pai && A.pai.k === P.k) bl('ja-filho', `${A.k} já é sub-tarefa de ${P.k}.`);
  else {
    if (A.sub) bl('ja-sub', `${A.k} já é sub-tarefa${A.pai ? ` de ${A.pai.k}` : ''} — para mudar o pai, use "trocar o pai" no 🧩.`);
    else if (Number(A.n) >= 1) bl('nivel-alvo', `${A.k} é ${A.t || 'épico'} — épico e iniciativa não viram sub-tarefa.`);
    if (!A.sub && A.subs && A.subs.length) {
      bl('tem-filhos', `${A.k} tem ${A.subs.length} sub-tarefa(s) (${lista10(A.subs)}) — o Jira não aceita sub-tarefa de sub-tarefa. Mova-as antes pelo 🧩 de cada uma.`,
        { chaves: A.subs.slice(0, 10) });
    }
    if (P.sub) bl('pai-sub', `${P.k} é sub-tarefa — o Jira não aceita sub-tarefa de sub-tarefa. Escolha uma tarefa ou história.`);
    else if (Number(P.n) >= 1) bl('pai-nivel', `${P.k} é ${P.t || 'épico'} — para pôr ${A.k} nele use o vínculo de épico (aba "Épico" do 🧩).`);
    if (A.proj && P.proj && A.proj !== P.proj) {
      bl('outro-projeto', `Sub-tarefa mora no mesmo projeto do pai: ${A.k} é de ${A.proj} e ${P.k} é de ${P.proj}. Para levar a outro projeto, use o 🔗 Transferir.`);
    }
    const doProj = P.proj ? `O projeto ${P.proj}` : 'O projeto do pai';
    if (!tiposSub.length) bl('sem-tipo', `${doProj} não tem tipo de sub-tarefa — peça ao administrador do Jira para incluir um.`);
    else if (pedido && !escolhido) bl('tipo-invalido', `O tipo ${pedido} não é um tipo de sub-tarefa ${P.proj ? `do projeto ${P.proj}` : 'do projeto do pai'}.`);
  }

  // avisos (o que muda) — só informam, nunca bloqueiam
  const av = (codigo, msg) => avisos.push({ codigo, msg });
  if (P.st && P.st.cat === 'done') av('pai-concluido', `${P.k} já está concluído (${P.st.nome}).`);
  if (!A.sub && A.pai && A.pai.k) {
    av('sai-do-epico', `${A.k} deixa de estar ligado direto a ${A.pai.k}; passa a seguir o épico do pai (${P.pai && P.pai.k ? P.pai.k : 'nenhum'}).`);
  }
  if (muda && para) av('status-muda', `O status muda de "${de.nome}" para "${para.nome}" (o fluxo da sub-tarefa não tem "${de.nome}").`);
  av('campos', 'Campos que não existem na tela da sub-tarefa podem não ser mantidos: a posição no backlog e o vínculo direto com o épico não são mantidos (passa a seguir o épico do pai) e a sprint passa a ser a do pai.');

  return { pode: bloqueios.length === 0, bloqueios, avisos, tipos, tipo, status };
}

// Corpo do POST /rest/api/3/bulk/issues/move — a ÚNICA fonte. tentativa 2 = depois de 500 (ou 400 citando classificação): sem inferir a classificação.
export function stMontaPayload({ projKey, tipoId, paiKey, issueKey, statusMap, tentativa } = {}) {
  const alvo = {
    issueIdsOrKeys: [String(issueKey)],
    inferClassificationDefaults: tentativa !== 2,
    inferFieldDefaults: true,
    inferStatusDefaults: !statusMap,
    inferSubtaskTypeDefault: true,
  };
  if (statusMap) alvo.targetStatus = [{ statuses: { [String(statusMap.para)]: [String(statusMap.de)] } }];
  return { sendBulkNotification: false, targetToSourcesMapping: { [`${projKey},${tipoId},${paiKey}`]: alvo } };
}

// Resposta de GET /bulk/queue/{taskId} → {fim, ok, erro}. Status desconhecido = ainda em andamento.
// `failedAccessibleIssues` = {<id do ticket>: [<motivo>, …]} (o Jira) — o texto do erro sai dos MOTIVOS (valores), nunca das chaves (ids);
// revisão de 2026-12-17: lia as chaves e o "erro" virava o número do ticket.
export function stLeProgresso(j, issueId) {
  const s = String((j && j.status) || '').toUpperCase();
  const falhas = j && j.failedAccessibleIssues && typeof j.failedAccessibleIssues === 'object' && !Array.isArray(j.failedAccessibleIssues) ? j.failedAccessibleIssues : {};
  const nFalhas = Object.keys(falhas).length;
  const msgs = [...new Set(Object.values(falhas).flat().filter((m) => typeof m === 'string' && m.trim()).map((m) => m.trim()))];
  const invalidos = Number(j && j.invalidOrInaccessibleIssueCount) || 0;
  const texto = () => [...msgs, ...(invalidos > 0 ? ['o ticket é inválido ou você não tem acesso a ele'] : [])].join(' · ').slice(0, MAX_ERRO);
  if (s === 'COMPLETE') {
    const feitos = (Array.isArray(j.processedAccessibleIssues) ? j.processedAccessibleIssues : []).map(String);
    const ok = (!!issueId && feitos.includes(String(issueId))) || (nFalhas === 0 && invalidos === 0);
    return { fim: true, ok, erro: ok ? '' : (texto() || 'o Jira não moveu o ticket') };
  }
  if (FIM_ERRO.has(s)) return { fim: true, ok: false, erro: texto() || `o Jira encerrou a tarefa (${s})` };
  return { fim: false, ok: false, erro: '' };
}

// Texto da recusa do Jira (JSON {errorMessages, errors} ou texto puro), curto.
export function stJiraMsg(texto) {
  const t = String(texto == null ? '' : texto);
  try {
    const j = JSON.parse(t);
    const m = [...(Array.isArray(j.errorMessages) ? j.errorMessages : []), ...Object.values(j.errors || {}), ...(j.message ? [j.message] : [])]
      .map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).filter(Boolean).join(' ');
    if (m) return m.slice(0, MAX_ERRO);
  } catch (e) { /* texto puro */ }
  return t.replace(/\s+/g, ' ').trim().slice(0, MAX_ERRO);
}

// HTTP do Jira → {codigo, erro} em português.
export function stErroPt(status, texto) {
  const msg = stJiraMsg(texto);
  if (status === 401) return { codigo: 'token', erro: 'Sem permissão — token inválido ou expirado.' };
  if (status === 403) return { codigo: 'permissao', erro: `Sem permissão para mover este ticket. O Jira exige 'Mover itens' no projeto e a permissão global 'Fazer alterações em massa'.${msg ? ` (Jira: ${msg})` : ''}`.slice(0, MAX_ERRO + 200) };
  if (status === 404) return { codigo: 'sem-api', erro: `O Jira não ofereceu a operação de mover (bulk move) para este pedido.${msg ? ` (Jira: ${msg})` : ''}` };
  if (status === 400) return { codigo: 'recusa', erro: `O Jira recusou: ${msg || 'pedido inválido'}` };
  if (status >= 500) return { codigo: 'jira-fora', erro: `O Jira não respondeu agora (${status}) — tente de novo em instantes.` };
  return { codigo: 'recusa', erro: `Jira ${status}: ${msg}`.trim() };
}

// ---------------------------------------------------------------------------------------------------------------------------- com rede
async function leIssue(k, headers, base) {
  let r;
  try { r = await F(`${base}/rest/api/3/issue/${encodeURIComponent(k)}?fields=${CAMPOS}`, { headers }); }
  catch (e) { return { ok: false, codigo: 'rede', erro: `Não consegui ler ${k} no Jira agora — tente de novo.` }; }
  if (r.status === 401) return { ok: false, tokenInvalido: true, codigo: 'token', erro: 'Sem permissão — token inválido ou expirado.' };
  if (r.status === 404) return { ok: false, codigo: 'nao-encontrado', erro: `${k} não existe ou você não tem acesso a ele.` };
  if (r.status === 403) return { ok: false, codigo: 'permissao', erro: `Sem permissão para ler ${k}.` };
  if (!r.ok) { const e = stErroPt(r.status, await r.text().catch(() => '')); return { ok: false, codigo: e.codigo, erro: `Não consegui ler ${k}: ${e.erro}` }; }
  const j = await r.json().catch(() => null);
  if (!j || !j.key) return { ok: false, codigo: 'ilegivel', erro: `Resposta ilegível do Jira ao ler ${k}.` };
  return { ok: true, nodo: stNodo(j) };
}
async function leProjeto(caminho, headers, base, rot) {
  let r;
  try { r = await F(`${base}/rest/api/3/project/${caminho}`, { headers }); }
  catch (e) { return { ok: false, codigo: 'rede', erro: `Não consegui ler ${rot} no Jira agora — tente de novo.` }; }
  if (r.status === 401) return { ok: false, tokenInvalido: true, codigo: 'token', erro: 'Sem permissão — token inválido ou expirado.' };
  if (!r.ok) {
    const e = stErroPt(r.status, await r.text().catch(() => ''));
    return { ok: false, codigo: r.status === 403 ? 'permissao' : e.codigo, erro: r.status === 403 ? `Sem permissão para ler ${rot}.` : `Não consegui ler ${rot}: ${e.erro}` };
  }
  const j = await r.json().catch(() => null);
  if (j == null) return { ok: false, codigo: 'ilegivel', erro: `Resposta ilegível do Jira ao ler ${rot}.` };
  return { ok: true, j };
}

// Lê o alvo, o pai, os tipos e os status do projeto do PAI (onde a sub-tarefa vai morar). Falha em qualquer leitura = erro, nunca "pode".
export async function stLe({ issue, pai, headers, base }) {
  const [a, p] = await Promise.all([leIssue(issue, headers, base), leIssue(pai, headers, base)]);
  for (const x of [a, p]) if (!x.ok) return x;
  const proj = p.nodo.proj;
  const pk = encodeURIComponent(proj);
  const [pt, ps] = await Promise.all([leProjeto(pk, headers, base, `o projeto ${proj}`), leProjeto(`${pk}/statuses`, headers, base, `os status do projeto ${proj}`)]);
  for (const x of [pt, ps]) if (!x.ok) return x;
  return { ok: true, alvo: a.nodo, pai: p.nodo, tiposProjeto: Array.isArray(pt.j.issueTypes) ? pt.j.issueTypes : [], statusPorTipo: Array.isArray(ps.j) ? ps.j : [] };
}

const deDe = (A) => ({ k: A.k, r: A.r, t: A.t, ic: A.ic, st: A.st.nome, pai: A.pai ? { k: A.pai.k, r: A.pai.r } : null });
const paraDe = (P) => ({ k: P.k, r: P.r, t: P.t, ic: P.ic, st: P.st.nome, n: P.n,
  pai: P.pai ? { k: P.pai.k, r: P.pai.r, t: P.pai.t, ic: P.pai.ic, n: typeof P.pai.n === 'number' ? P.pai.n : 1 } : null });

export async function stConferir({ issue, pai, tipoId, headers, base }) {
  const L = await stLe({ issue, pai, headers, base });
  if (!L.ok) return L;
  const C = stConfere({ alvo: L.alvo, pai: L.pai, tiposProjeto: L.tiposProjeto, statusPorTipo: L.statusPorTipo, tipoId });
  return { ok: true, acao: 'conferir', ...C, de: deDe(L.alvo), para: paraDe(L.pai) };
}

// Releitura que decide o sucesso: é sub-tarefa E o pai é o pedido.
async function confirma({ issue, pai, headers, base }) {
  const r = await leIssue(issue, headers, base);
  if (!r.ok) return { lido: false };
  const N = r.nodo;
  const ok = N.sub && !!N.pai && N.pai.k === pai;
  return { lido: true, ok, nodo: N };
}
const feitoDe = (issue, pai, N, ja) => ({ ok: true, feito: true, ...(ja ? { ja: true } : {}), issue, pai,
  tipo: { id: N.tid, nome: N.t, ic: N.ic }, status: { nome: N.st.nome, categoria: N.st.cat } });
const pendente = (taskId) => ({ ok: true, pendente: true, taskId });

// Fim da fila (ou fila que sumiu): a releitura decide.
async function decide({ issue, pai, headers, base, prog, taskId }) {
  const c = await confirma({ issue, pai, headers, base });
  if (!c.lido) return pendente(taskId);   // não deu para reler: a tela consulta de novo (nunca "feito" sem releitura)
  if (c.ok) return feitoDe(issue, pai, c.nodo);
  if (prog && prog.fim && !prog.ok) return { ok: false, codigo: 'recusa', erro: `O Jira não moveu ${issue}: ${prog.erro}` };
  if (prog && prog.fim) return { ok: false, codigo: 'nao-confirmado', erro: `O Jira disse que terminou, mas ${issue} não aparece como sub-tarefa de ${pai} — confira no Jira.` };
  return { ok: false, codigo: 'nao-confirmado', erro: `Não achei mais a tarefa do Jira e ${issue} não aparece como sub-tarefa de ${pai} — confira no Jira e, se for o caso, tente de novo.` };
}

// Uma consulta à fila. → {http, prog} | {sumiu} | {t401} | {falhou}
async function consultaFila(taskId, headers, base, issueId) {
  let r;
  try { r = await F(`${base}/rest/api/3/bulk/queue/${encodeURIComponent(taskId)}`, { headers }); }
  catch (e) { return { falhou: true }; }
  if (r.status === 401) return { t401: true };
  if (r.status === 404) return { sumiu: true };
  if (!r.ok) return { falhou: true };
  const j = await r.json().catch(() => null);
  if (!j) return { falhou: true };
  return { prog: stLeProgresso(j, issueId) };
}

// Relê, confere, submete o Mover e espera a fila até `orcamentoMs`. `envolve(promessa)` = a marca de mudança (comMarca) — só quando vai submeter.
export async function stConverte({ issue, pai, tipoId, headers, base, orcamentoMs = ST_ORCAMENTO_MS, envolve }) {
  const L = await stLe({ issue, pai, headers, base });
  if (!L.ok) return L;
  const C = stConfere({ alvo: L.alvo, pai: L.pai, tiposProjeto: L.tiposProjeto, statusPorTipo: L.statusPorTipo, tipoId });
  if (C.bloqueios.some((b) => b.codigo === 'ja-filho')) return feitoDe(issue, pai, L.alvo, true);
  if (!C.pode) return { ok: false, codigo: 'bloqueado', erro: C.bloqueios[0].msg, bloqueios: C.bloqueios };
  const statusMap = C.status.muda && C.status.para ? { de: C.status.de.id, para: C.status.para.id } : null;
  const t0 = ST_DEPS.agora();
  const executa = async () => {
    // 1) submete (2ª tentativa sem inferir a classificação, se a 1ª der 500 ou citar classificação)
    let taskId = '';
    let incerto = 0;   // HTTP (5xx) de um POST do Mover cujo resultado não se sabe: o Jira pode ter aceitado o pedido
    for (let tentativa = 1; tentativa <= 2; tentativa += 1) {
      const corpo = stMontaPayload({ projKey: L.pai.proj, tipoId: C.tipo.id, paiKey: pai, issueKey: issue, statusMap, tentativa });
      let r;
      try { r = await F(`${base}/rest/api/3/bulk/issues/move`, { method: 'POST', headers, body: JSON.stringify(corpo) }); }
      catch (e) { return { ok: false, codigo: 'rede', erro: 'Não consegui falar com o Jira agora — confira no Jira antes de tentar de novo.' }; }
      // Revisão de 2026-12-17: depois de um POST de resultado incerto (5xx), NENHUMA recusa da 2ª tentativa é certa — o 1º pode estar
      // movendo. 401 aqui NÃO vira precisaToken (o painel repetiria o `converter` inteiro): vai como dúvida (`nao-confirmado`, a tela confere).
      if (incerto && !r.ok) {
        const e = stErroPt(r.status, await r.text().catch(() => ''));
        return { ok: false, codigo: 'nao-confirmado', erro: `O Jira não respondeu ao 1º pedido de mover (${incerto}) e recusou o 2º (${e.erro}) — não sei se ${issue} foi movido: confira no Jira antes de tentar de novo.`.slice(0, MAX_ERRO + 200) };
      }
      if (r.status === 401) return { ok: false, tokenInvalido: true, codigo: 'token', erro: 'Sem permissão — token inválido ou expirado.' };
      if (r.ok) {
        const j = await r.json().catch(() => null);
        taskId = String((j && j.taskId) || '');
        if (!RE_TASK.test(taskId)) {
          // aceito, mas sem o número da tarefa: só a releitura diz algo
          const c = await confirma({ issue, pai, headers, base });
          if (c.lido && c.ok) return feitoDe(issue, pai, c.nodo);
          return { ok: false, codigo: 'nao-confirmado', erro: `O Jira aceitou o pedido mas não devolveu o número da tarefa — confira ${issue} no Jira em instantes antes de tentar de novo.` };
        }
        break;
      }
      const t = await r.text().catch(() => '');
      const classif = r.status >= 500 || (r.status === 400 && /classifica/i.test(t));
      if (tentativa === 1 && classif && ST_DEPS.agora() - t0 < orcamentoMs) { if (r.status >= 500) incerto = r.status; continue; }
      return { ok: false, ...stErroPt(r.status, t) };
    }
    // 2) espera ativa: consulta a fila até o orçamento; o fim (ou a fila que sumiu) vai para a releitura
    let i = 0;
    for (;;) {
      const ms = ST_ESPERAS[Math.min(i, ST_ESPERAS.length - 1)];
      if (ST_DEPS.agora() - t0 + ms > orcamentoMs) return pendente(taskId);
      await ST_DEPS.espera(ms); i += 1;
      const q = await consultaFila(taskId, headers, base, L.alvo.id);
      if (q.t401) return pendente(taskId);   // o Mover já foi aceito: nunca precisaToken daqui em diante
      if (q.sumiu) return decide({ issue, pai, headers, base, prog: null, taskId });
      if (q.falhou) continue;
      if (q.prog.fim) return decide({ issue, pai, headers, base, prog: q.prog, taskId });
    }
  };
  return typeof envolve === 'function' ? envolve(executa()) : executa();
}

// Uma consulta à fila + releitura quando terminou. Não escreve: 401 = precisaToken (repetir é seguro).
export async function stAndamento({ issue, pai, taskId, headers, base }) {
  const q = await consultaFila(taskId, headers, base, '');
  if (q.t401) return { ok: false, tokenInvalido: true, codigo: 'token', erro: 'Sem permissão — token inválido ou expirado.' };
  if (q.falhou) return pendente(taskId);
  if (q.sumiu) return decide({ issue, pai, headers, base, prog: null, taskId });   // a tarefa sumiu: só a releitura decide
  if (!q.prog.fim) return pendente(taskId);
  return decide({ issue, pai, headers, base, prog: q.prog, taskId });   // sem o id do ticket aqui: a releitura desempata o "ok" da fila
}

// "Tirar do épico" de UM ticket (ramo {epico:true, semPai:true}). → {ok} | {ok:false, status, erro, hierarquia?}
export async function stSemPai(k, headers, base) {
  const put = (body) => F(`${base}/rest/api/3/issue/${encodeURIComponent(k)}`, { method: 'PUT', headers, body: JSON.stringify(body) });
  const texto = async (r) => stJiraMsg(await r.text().catch(() => ''));
  let r = await put({ fields: { parent: null } });
  if (r.ok) return { ok: true };
  if (r.status !== 400) return { ok: false, status: r.status, erro: await texto(r) };
  const t1 = await texto(r);
  r = await put({ update: { parent: [{ set: { none: true } }] } });   // 2ª forma (reserva)
  if (r.ok) return { ok: true };
  const t2 = await texto(r);
  if (r.status !== 400) return { ok: false, status: r.status, erro: t2 };
  const msg = `${t2} ${t1}`.trim();
  if (/sub-?\s?task|sub-?\s?tarefa/i.test(msg)) return { ok: false, status: 400, hierarquia: true, erro: `${k} é sub-tarefa — sub-tarefa não fica sem pai (use "trocar o pai" no 🧩).` };
  return { ok: false, status: 400, erro: `Jira 400: ${msg.slice(0, 200)}` };
}

// ---------------------------------------------------------------------------------------------------------------------------- porta do handler
// Valida e despacha. Devolve o corpo da resposta com `http` (status HTTP) e/ou `tokenInvalido` (o handler responde com respostaTokenInvalido).
export async function stRota({ issue, st, headers, base, envolve }) {
  const acao = String((st && st.acao) || '');
  if (!['conferir', 'converter', 'andamento'].includes(acao)) return { http: 400, erro: 'Ação de sub-tarefa desconhecida (use conferir, converter ou andamento).' };
  const pai = String((st && st.pai) || '').trim().toUpperCase();
  if (!RE_ISSUE.test(pai)) return { http: 400, erro: 'Ticket pai inválido.' };
  if (pai === issue) return { http: 400, codigo: 'si-mesmo', erro: `${issue} não pode ser sub-tarefa de si mesmo.` };
  const tipoId = st.tipoId == null || st.tipoId === '' ? '' : String(st.tipoId).trim();
  if (tipoId && !RE_TIPO.test(tipoId)) return { http: 400, erro: 'Tipo de sub-tarefa inválido.' };
  if (acao === 'conferir') return stConferir({ issue, pai, tipoId, headers, base });
  if (acao === 'converter') return stConverte({ issue, pai, tipoId, headers, base, envolve });
  const taskId = String((st && st.taskId) || '').trim();
  if (!RE_TASK.test(taskId)) return { http: 400, erro: 'Tarefa do Jira inválida.' };
  return stAndamento({ issue, pai, taskId, headers, base });
}
