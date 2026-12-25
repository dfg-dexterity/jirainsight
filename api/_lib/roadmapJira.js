// 🗺️→🎫 ROADMAP do app → Jira (projeto JI): manutenção automática (pedido do usuário, 2026-11-18: "Sincronize o roadmap do Notion
// com o Jira, crie e mantenha sincronizado os dois; se não formos criar determinada funcionalidade do roadmap nós cancelamos no
// Jira"). A carga inicial (épicos JI-303..JI-310 e uma História por item, com o rótulo `roadmap-R###`) foi feita pelo MCP; esta lib
// só MANTÉM. Fonte única da regra: o ?tipo=roadmap-jira do api/teams.js e o script da CI (scripts/roadmap-jira-payload.mjs) chamam
// estas funções — nada de regra duplicada.
//
// QUEM MANDA EM QUÊ
//  · o APP (array ROADMAP, public/js/05-novidades-roadmap.js) manda em: resumo (`R### <título>`), o trecho da descrição ACIMA da linha
//    `---` e o estágio (fazendo → Em andamento; avaliacao ↔ rótulo `em-avaliacao`);
//  · o JIRA manda em: épico certo, subtarefas, horas, responsável e o status Concluído de uma entrega — esta lib NUNCA mexe nisso;
//  · tudo da linha `---` para baixo na descrição é do Notion/da entrega e fica INTACTO (reescreve-se só o que vem acima).
//  · nunca apaga nada; história encerrada (Concluído ou Cancelado) nunca é tocada (nem reaberta), salvo a CANCELADA — status "Cancelado" ou,
//    à moda antiga, rótulo `cancelado` — que VOLTOU ao array.
//
// TRANSIÇÕES PELO DESTINO (2026-12-25, R240): o fluxo do JI mudou em 2026-12-22 (não há mais transição global; cada status tem as suas, com
// ids próprios; existe o status Cancelado). A lib NÃO guarda id de transição: antes de mudar o status lê GET /issue/{key}/transitions da
// própria História e escolhe pelo status de DESTINO (rjEscolheTransicao, pura):
//   · andamento = destino da categoria `indeterminate` chamado "Em andamento" (ou "Fazendo"/"In progress") — só pelo nome: "Aguardando
//     retorno", "Em Validação" e "Em análise" também são `indeterminate` e nunca são escolhidos;
//   · concluir  = destino da categoria `done` cujo nome NÃO tem "cancel" (Concluído/Feito/Done primeiro; entregue vai direto para Concluído,
//     sem passar por Em Validação);
//   · cancelar  = destino da categoria `done` cujo nome tem "cancel";
//   · reabrir   = destino da categoria `new`; se o fluxo não tem essa volta (do Concluído só se sai para Em andamento), o de andamento.
//  Sem transição disponível = AVISO (`avisos.semTransicao` + `ids.semTransicao`), nunca erro: a ação não entra nas contagens, nada é escrito
//  naquela História e as outras ações seguem (a resposta continua ok). A que saiu do array e ficou aberta volta como `foraDoArray` nas
//  rodadas seguintes, até alguém resolver à mão. Exceção: em `criar` com o item já `fazendo`, a História é criada e contada; o aviso é só da ida
//  para em andamento (inclusive quando ela falha por HTTP), que a próxima rodada refaz.
//  · entregue: transição de concluir; a resolução é da pós-função do fluxo (se ficar vazia — fluxo antigo — tenta "Done"/"Itens concluídos").
//  · cancelar: com status Cancelado no fluxo → a transição leva o "Motivo do cancelamento" (RJ_CAMPO_MOTIVO, em ADF) quando a tela dela o
//    oferece (recusado com 400 → repete sem o campo, `avisos.semMotivo`); a resolução é do fluxo e NÃO se põe o rótulo `cancelado`. Fluxo sem
//    Cancelado (o antigo) → concluir + resolução "Won't Do"/"Não será feito" + rótulo `cancelado`, o rótulo SEMPRE DEPOIS de a transição dar
//    certo (antes era o contrário: transição recusada deixava a História "A fazer" com o rótulo).
//  · reabrir: transição, limpa a resolução, tira o rótulo `cancelado` se havia (`rotulo` da ação) e comenta. Caiu em andamento por falta de
//    volta para "A fazer" → `avisos.reabertaEmAndamento`; a `transicao` seguinte da mesma História já está cumprida e ela não ganha
//    `em-avaliacao`. Sem transição, ou com erro → o resto do plano daquela História espera a próxima rodada (História encerrada não é mexida).
//    Limpar a resolução e tirar o rótulo são melhor esforço (`avisos.semLimparResolucao`/`semTirarRotulo`): a tela de edição do JI não tem o
//    campo Resolução (lido em 2026-12-25), então limpar depende de a transição do fluxo fazer isso.
//    Quem cancela no Jira um item que CONTINUA no array vê a História reabrir na rodada seguinte: o app manda; para cancelar, tire o item do array.
//  ORÇAMENTO: cada ação só começa se `pior caso (RJ_PIOR_CHAMADAS × RJ_TIMEOUT_MS)` couber em RJ_ORCAMENTO_MS — com 8 s e 55 s, NENHUMA ação
//  pode passar de 6 chamadas ao Jira (com 7 ela nunca começaria). Ao acrescentar uma chamada, atualize RJ_PIOR_CHAMADAS (o teste confere).
//  As saídas (`entregue`/`cancelar`) vão PRIMEIRO no plano, porque só existem na rodada do deploy; a que não couber é adiada sozinha.
//
// SAÍDAS EXPLÍCITAS (revisão de 2026-11-18): só se encerra (`entregue`/`cancelar`) a História de um id que venha em `saidas:[R###]` no corpo —
// a CI calcula a lista pelo diff do array ROADMAP entre o commit anterior e o atual. História no Jira que não está no array e não está em
// `saidas` (nunca esteve, foi criada à mão, o item foi entregue e a História ficou esquecida) só gera aviso `foraDoArray`.
//
// ADOÇÃO POR PROPRIEDADE: o último texto que o APP mandou fica na propriedade de entidade `dexhub.roadmap` = { h: hash da descrição, r: hash do
// resumo } de cada História. Só se reescreve quando o hash do app MUDA em relação à propriedade. Sem a propriedade (as Histórias da carga inicial,
// que usaram a descrição do Notion e têm linhas como "Origem: JI-xxx" acima do `---`) o plano só ADOTA — grava a propriedade com o hash atual e não
// reescreve nada. Descrição sem a linha `---` nunca é reescrita (só aviso).
//
// FORMATO
//   itens     = [{ id:'R###', s:'fazendo'|'planejado'|'avaliacao', t, d }]            (o ROADMAP do app)
//   saidas    = ['R###', …]                                                            (ids que saíram do array neste commit)
//   historias = [{ key, id:'R###', status:'new|indeterminate|done', statusNome, labels, resumo, prop:{h,r}|null, temRegua }]   (rjLeHistorias)
//   acoes     = [{ tipo, id, key?, ... }] com tipo ∈ criar | transicao | rotulo | resumo | desc | adotar | entregue | cancelar | reabrir
//               (transicao leva `para:'andamento'` — o destino, nunca um id; reabrir leva `rotulo: true|false` = tinha o rótulo `cancelado`)
//   avisos    = [{ tipo:'foraDoArray'|'semRebaixar'|'semRegua'|'repetida', id, key, aviso }]                              (do plano)
//   rjAplica  → { contagens, ids, avisos:{ semTransicao, semMotivo, reabertaEmAndamento, semResolucao, semLimparResolucao, semTirarRotulo,
//                 semComentario, semPropriedade, jaExistia, adiadas, motivo429 }, criadas }   (ids.semTransicao = [R###] sem caminho no fluxo)
//
// AVISO (R243): quando uma chamada que ESCREVE cancela, reabre ou fecha como entregue uma História, é bloqueada pelo freio (409) ou cria
// RJ_AVISO_CRIAR_MIN (10) ou mais Histórias, o dono do roadmap (RJ_DONO = ROADMAP_JIRA_RESPONSAVEL) recebe UMA mensagem direta no Teams
// (avisaTeamsDM; env ROADMAP_AVISO_EMAIL opcional dispensa a busca do e-mail no Jira). A mensagem leva SÓ ids R###, chaves JI-n, contagens e o
// link de uma JQL — nunca título, descrição ou segredo. dry=1 não envia, não lê nem grava estado: só devolve `aviso.previa`. O aviso NUNCA lança e
// nunca muda o status HTTP da rota; a resposta ganha `aviso:{enviado, motivo, n[, previa]}`.
//   Estado em `teams_estado.roadmapJiraAviso` = { pend: {cancelar:[R###], reabrir:[…], entregue:[…], chaves:{R###:JI-n}} | null,
//                                                  freio: {assin, dia:'AAAA-MM-DD'} | null }
//   · pend  = ids cujo aviso não saiu (Teams fora, sem webhook, sem tempo); somados ao aviso da próxima chamada que escreve (teto 100 por grupo);
//   · freio = assinatura (motivo + ids) e dia do último aviso de freio — o 409 repete enquanto o corpo repetir, o aviso sai 1× por assinatura e dia.
//   funções: rjEventosDe(r) · rjEventosSoma(a, pend) · rjAvisoTem(ev) · rjAvisoMsg(ev,{base}) · rjFreioAssin(freio) · rjAvisa(r, deps).
// Dependências trocáveis (RJ_DEPS, como DISC_DEPS): { busca(jql, fields, props) → {issues, truncado}, req(metodo, caminho, corpo) → {status, json},
// pausa(ms), timeoutMs }. Os testes (tests/roadmap-jira.test.mjs, `npm test`, dentro do `npm run check`) usam um Jira falso por HTTP
// (tests/jira-falso.mjs, JIRA_BASE_URL) com o fluxo NOVO e o ANTIGO — a lib tem de funcionar nos dois — e só trocam a pausa e o timeout.
import crypto from 'node:crypto';
import { jiraBase, jiraAuthHeader } from './util.js';

export const RJ_PROJETO = 'JI';
export const RJ_TIPO_HISTORIA = '11113';        // "História"
export const RJ_EPICO_PADRAO = 'JI-307';        // Plataforma — a entrega reclassifica pelo MCP (rótulo `sem-area`)
export const RJ_ROT = { base: ['dexterity-hub', 'roadmap'], semArea: 'sem-area', avaliacao: 'em-avaliacao', cancelado: 'cancelado' };
export const RJ_CAMPO_MOTIVO = 'customfield_11694';   // "Motivo do cancelamento" (tela da transição Cancelar)
export const RJ_RESUMO_MAX = 250;
export const RJ_ITENS_MAX = 400;
export const RJ_T_MAX = 300;
export const RJ_D_MAX = 4000;
export const RJ_SAIDAS_LIMITE = 15;              // entregue + cancelar acima disso OU de 20% das histórias = 409 sem forcar
export const RJ_EDICOES_LIMITE = 25;             // desc + resumo reescritos de uma vez acima disso = 409 sem forcar
export const RJ_D_VAZIO_MAX = 0.1;               // mais de 10% dos itens com `d` vazio = corpo suspeito (400)
export const RJ_ORCAMENTO_MS = 55000;            // a função tem 60 s; contado desde o início da requisição. Uma ação só começa se `agora + pior caso dela (chamadas × timeout)` couber aqui; o resto fica para a próxima rodada
export const RJ_TIMEOUT_MS = 8000;               // por chamada ao Jira (as ações mais longas, `entregue` e `cancelar`, fazem até 6 chamadas: 6 × 8 s = 48 s cabe nos 55 s)
// Pior caso de chamadas ao Jira por ação (retentativas de 429 não entram: são raras e limitadas a 5 s)
export const RJ_PIOR_CHAMADAS = { criar: 4, transicao: 2, rotulo: 1, resumo: 2, desc: 3, adotar: 1, entregue: 6, cancelar: 6, reabrir: 5 };
export const RJ_PROP = 'dexhub.roadmap';
const RJ_RESPONSAVEL = process.env.ROADMAP_JIRA_RESPONSAVEL || '712020:3a98a142-a5ce-443c-b3f2-32cd080d2583';
export const RJ_DONO = RJ_RESPONSAVEL;           // R243: quem recebe o aviso no Teams = o responsável das Histórias (o dono do roadmap)
export const RJ_AVISO_CRIAR_MIN = 10;            // criação em massa: a partir de quantas Histórias novas o aviso sai
export const RJ_AVISO_IDS_MAX = 30;              // ids listados por grupo no texto; o resto vira "+N"
export const RJ_AVISO_PEND_MAX = 100;            // ids guardados por grupo em `pend`
export const RJ_AVISO_TETO_MS = 4500;            // teto do envio ao Teams
export const RJ_FUNCAO_MS = 58500;               // a função tem 60 s (contados desde o início da requisição)
const ESTAGIOS = new Set(['fazendo', 'planejado', 'avaliacao']);
const RE_ID = /^R\d{3,4}$/;
const RE_ROT_ID = /^roadmap-(R\d{3,4})$/;
const RE_RESUMO_ID = /^(R\d{3,4}) /;
export const RJ_COM_SAIDA = 'Saiu do roadmap do app ao ser entregue — confira a entrega';
export const RJ_COM_CANCELA = 'Cancelado: saiu do roadmap do Dexterity Hub';
export const RJ_COM_REABRE = 'Reaberto: o item voltou ao roadmap do Dexterity Hub';

// ---------------------------------------------------------------------------------------------------------------------------------
// Parser do ROADMAP (a fonte única: scripts/roadmap-notion.mjs e scripts/roadmap-jira-payload.mjs importam daqui). O array é literal,
// sem interpolação; respeita aspas, crases e escapes.
// ---------------------------------------------------------------------------------------------------------------------------------
export function literalDe(nome, src) {
  const i = src.indexOf(`const ${nome}=`);
  if (i < 0) return null;
  let p = i + `const ${nome}=`.length;
  const ini = p;
  let prof = 0; let aspa = ''; let escapa = false;
  for (; p < src.length; p += 1) {
    const c = src[p];
    if (escapa) { escapa = false; continue; }
    if (aspa) { if (c === '\\') escapa = true; else if (c === aspa) aspa = ''; continue; }
    if (c === "'" || c === '"' || c === '`') { aspa = c; continue; }
    if (c === '[' || c === '{' || c === '(') prof += 1;
    else if (c === ']' || c === '}' || c === ')') prof -= 1;
    else if (c === ';' && prof === 0) break;
  }
  return new Function(`return (${src.slice(ini, p).trim()})`)();
}
// O ROADMAP do app como [{id,s,t,d}] já validado (id, estágio, título; id repetido = erro).
export function leRoadmapApp(src) {
  const arr = literalDe('ROADMAP', src);
  if (!Array.isArray(arr) || !arr.length) throw new Error('ROADMAP não encontrado');
  const ids = new Set();
  return arr.map((x, i) => {
    const id = String((x && x.id) || '');
    if (!RE_ID.test(id)) throw new Error(`ROADMAP[${i}] sem id R### válido — rode npm run check`);
    if (ids.has(id)) throw new Error(`ROADMAP: id repetido ${id}`);
    ids.add(id);
    if (!ESTAGIOS.has(x.s)) throw new Error(`ROADMAP[${i}] (${id}): estágio "${x.s}" inválido`);
    return { id, s: x.s, t: String(x.t || '').trim(), d: String(x.d || '').trim() };
  });
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Validação do corpo da rota: { itens:[{id,s,t,d}], saidas?:['R###'] } — devolve { itens, saidas } ou { erro }.
// ---------------------------------------------------------------------------------------------------------------------------------
export function rjValidaCorpo(corpo) {
  const arr = corpo && typeof corpo === 'object' ? corpo.itens : null;
  if (!Array.isArray(arr) || !arr.length) return { erro: 'Envie { itens: [{ id, s, t, d }] } com pelo menos 1 item.' };
  if (arr.length > RJ_ITENS_MAX) return { erro: `itens demais (${arr.length}) — o máximo é ${RJ_ITENS_MAX}.` };
  const ids = new Set(); const itens = []; let vazios = 0;
  for (let i = 0; i < arr.length; i += 1) {
    const x = arr[i];
    if (!x || typeof x !== 'object' || Array.isArray(x)) return { erro: `itens[${i}] inválido.` };
    if (typeof x.id !== 'string' || !RE_ID.test(x.id)) return { erro: `itens[${i}].id inválido — use R### (3 ou 4 dígitos).` };
    if (ids.has(x.id)) return { erro: `id repetido: ${x.id}.` };
    ids.add(x.id);
    if (typeof x.s !== 'string' || !ESTAGIOS.has(x.s)) return { erro: `itens[${i}] (${x.id}): s deve ser fazendo, planejado ou avaliacao.` };
    if (typeof x.t !== 'string' || !x.t.trim() || x.t.length > RJ_T_MAX) return { erro: `itens[${i}] (${x.id}): t deve ter de 1 a ${RJ_T_MAX} caracteres.` };
    if (typeof x.d !== 'string' || x.d.length > RJ_D_MAX) return { erro: `itens[${i}] (${x.id}): d deve ser texto de até ${RJ_D_MAX} caracteres.` };
    if (!x.d.trim()) vazios += 1;
    itens.push({ id: x.id, s: x.s, t: x.t.trim(), d: x.d.trim() });
  }
  if (vazios > itens.length * RJ_D_VAZIO_MAX) return { erro: `d vazio em ${vazios} de ${itens.length} itens — o corpo parece truncado.` };
  const sai = corpo.saidas === undefined ? [] : corpo.saidas;
  if (!Array.isArray(sai) || sai.length > RJ_ITENS_MAX) return { erro: `saidas deve ser uma lista de até ${RJ_ITENS_MAX} ids R###.` };
  const saidas = [];
  for (const id of sai) {
    if (typeof id !== 'string' || !RE_ID.test(id)) return { erro: 'saidas: id inválido — use R###.' };
    if (ids.has(id)) return { erro: `saidas: ${id} também está em itens.` };
    if (!saidas.includes(id)) saidas.push(id);
  }
  const cri = corpo.criadas === undefined ? {} : corpo.criadas;
  if (!cri || typeof cri !== 'object' || Array.isArray(cri) || Object.keys(cri).length > RJ_ITENS_MAX) return { erro: 'criadas deve ser um objeto { R###: JI-n }.' };
  const criadas = {};
  for (const [k, v] of Object.entries(cri)) {
    if (!RE_ID.test(k) || typeof v !== 'string' || !/^JI-\d{1,7}$/.test(v)) return { erro: 'criadas: use { R###: JI-n }.' };
    criadas[k] = v;
  }
  return { itens, saidas, criadas };
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Funções puras
// ---------------------------------------------------------------------------------------------------------------------------------
export const rjResumoDe = (it) => `${it.id} ${String(it.t).replace(/\s+/g, ' ').trim()}`.slice(0, RJ_RESUMO_MAX).trim();   // o Jira apara o espaço final do corte
const soConteudo = (s) => String(s || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const sha = (t) => crypto.createHash('sha1').update(t).digest('hex').slice(0, 12);
export const rjHashDesc = (texto) => sha(soConteudo(texto));   // só letras e dígitos: espaços/pontuação/markdown não contam como mudança
export const rjHashResumo = (resumo) => sha(String(resumo || ''));
export const rjIdsDe = (acoes) => { const ids = {}; for (const a of acoes) (ids[a.tipo] = ids[a.tipo] || []).push(a.id); return ids; };

// Escolhe a transição pelo DESTINO (os ids mudam de fluxo para fluxo). `transicoes` = o array `transitions` do GET da própria issue;
// `destino` = 'andamento' | 'concluir' | 'cancelar' | 'reabrir'. PURA. Devolve a transição ou null.
export function rjEscolheTransicao(transicoes, destino) {
  if (!Array.isArray(transicoes)) return null;
  const lista = transicoes.filter((t) => t && t.id && t.to && t.isAvailable !== false);
  const nome = (t) => String(t.to.name || '').trim();
  const cat = (t) => t.to.statusCategory && t.to.statusCategory.key;
  const ehCancelado = (t) => /cancel/i.test(nome(t));
  // só pelo nome: "o único status em andamento que sobrou" pode ser um de espera (Aguardando retorno, Em análise) — aí é aviso, não chute
  const andamento = () => lista.find((t) => cat(t) === 'indeterminate' && /^(em andamento|fazendo|in progress)$/i.test(nome(t))) || null;
  if (destino === 'cancelar') return lista.find((t) => cat(t) === 'done' && ehCancelado(t)) || null;   // como no rjPlano: um "Cancelamento solicitado" aberto não é cancelada
  if (destino === 'concluir') {
    const c = lista.filter((t) => cat(t) === 'done' && !ehCancelado(t));
    return c.find((t) => /^(conclu[ií]do|feito|done)$/i.test(nome(t))) || c[0] || null;
  }
  if (destino === 'andamento') return andamento();
  if (destino === 'reabrir') return lista.find((t) => cat(t) === 'new') || andamento();
  return null;
}

// O plano. PURA: não lê nem escreve nada. Ver o cabeçalho para o formato.
export function rjPlano(itens, historias, saidas = []) {
  const acoes = []; const avisos = []; const saem = [];
  const hist = new Map();
  for (const h of (historias || [])) {
    if (!h || !h.id) continue;
    if (hist.has(h.id)) { avisos.push({ tipo: 'repetida', id: h.id, key: h.key, aviso: `história repetida para ${h.id} (a ${hist.get(h.id).key} vale; esta não é tocada)` }); continue; }
    hist.set(h.id, h);
  }
  const noApp = new Set(); const sai = new Set(saidas || []); const adotares = [];
  for (const it of (itens || [])) {
    noApp.add(it.id);
    const h = hist.get(it.id);
    if (!h) { acoes.push({ tipo: 'criar', id: it.id, item: { id: it.id, s: it.s, t: it.t, d: it.d } }); continue; }
    const rots = new Set(h.labels || []);
    let status = h.status;
    // cancelada = rótulo `cancelado` (fluxo sem o status) OU encerrada num status "Cancelado"
    if (rots.has(RJ_ROT.cancelado) || (status === 'done' && /cancel/i.test(h.statusNome || ''))) {
      if (status === 'done') {       // voltou ao array: reabre e segue o fluxo normal como se estivesse "A fazer"
        acoes.push({ tipo: 'reabrir', id: it.id, key: h.key, rotulo: rots.has(RJ_ROT.cancelado) });
        status = 'new'; rots.delete(RJ_ROT.cancelado);
      } else {                         // rótulo solto numa história aberta: só tira
        acoes.push({ tipo: 'rotulo', id: it.id, key: h.key, add: [], remove: [RJ_ROT.cancelado] });
        rots.delete(RJ_ROT.cancelado);
      }
    }
    if (status === 'done') continue;   // encerrada (Concluído/Cancelado): nunca mexe (nem reabre, nem adota)
    if (it.s === 'fazendo' && status === 'new') acoes.push({ tipo: 'transicao', id: it.id, key: h.key, para: 'andamento' });
    else if (it.s !== 'fazendo' && status === 'indeterminate') avisos.push({ tipo: 'semRebaixar', id: it.id, key: h.key, aviso: `no app está "${it.s}" e no Jira já está em andamento (${h.statusNome || 'Em andamento'}) — não rebaixa` });
    const querAval = it.s === 'avaliacao';
    // em-avaliacao só em quem ainda não começou: História em andamento (ou reaberta que já foi para em andamento) não ganha o rótulo
    if (querAval && status === 'new' && !rots.has(RJ_ROT.avaliacao)) acoes.push({ tipo: 'rotulo', id: it.id, key: h.key, add: [RJ_ROT.avaliacao], remove: [] });
    else if (!querAval && rots.has(RJ_ROT.avaliacao)) acoes.push({ tipo: 'rotulo', id: it.id, key: h.key, add: [], remove: [RJ_ROT.avaliacao] });
    // resumo e descrição: comparam o app com a PROPRIEDADE (o último texto que o app mandou), nunca com o texto do Jira
    const resumo = rjResumoDe(it); const hD = rjHashDesc(it.d); const hR = rjHashResumo(resumo);
    const p = h.prop && typeof h.prop === 'object' ? h.prop : {};
    const adota = {};
    if (p.h === undefined) adota.h = hD;
    if (p.r === undefined) adota.r = hR;
    if (p.r !== undefined && p.r !== hR) acoes.push({ tipo: 'resumo', id: it.id, key: h.key, resumo, set: { r: hR }, prop: p });
    if (p.h !== undefined && p.h !== hD) {
      if (h.temRegua) acoes.push({ tipo: 'desc', id: it.id, key: h.key, d: it.d, set: { h: hD }, prop: p });
      else avisos.push({ tipo: 'semRegua', id: it.id, key: h.key, aviso: 'a descrição do app mudou, mas a História não tem a linha --- : não é reescrita' });
    }
    if (Object.keys(adota).length) adotares.push({ tipo: 'adotar', id: it.id, key: h.key, set: adota, prop: p });
  }
  for (const [id, h] of hist) {
    if (noApp.has(id)) continue;
    if (h.status === 'done') continue;   // já tratado (entrega, cancelamento anterior) — nunca mexe
    if (!sai.has(id)) { avisos.push({ tipo: 'foraDoArray', id, key: h.key, aviso: `${id} tem História aberta no Jira mas não está no roadmap do app e não saiu neste commit — confira à mão` }); continue; }
    if (h.status === 'indeterminate') saem.push({ tipo: 'entregue', id, key: h.key });
    else if (h.status === 'new') saem.push({ tipo: 'cancelar', id, key: h.key });
  }
  // saídas PRIMEIRO: `saidas` só existe na rodada do deploy (perdida, a História vira `foraDoArray`); o resto o plano refaz em qualquer rodada.
  // adotar por ÚLTIMO: o que muda o status ou o texto não espera por ele
  return { acoes: [...saem, ...acoes, ...adotares], avisos };
}

export function rjContagens(acoes, erros = 0) {
  const c = { criar: 0, transicao: 0, rotulo: 0, resumo: 0, desc: 0, adotar: 0, entregue: 0, cancelar: 0, reabrir: 0, erros };
  for (const a of acoes) if (a.tipo in c) c[a.tipo] += 1;
  return c;
}

// ---------------------------------------------------------------------------------------------------------------------------------
// ADF (descrição)
// ---------------------------------------------------------------------------------------------------------------------------------
const paragrafos = (texto) => {
  const linhas = String(texto || '').split(/\n+/).map((s) => s.trim()).filter(Boolean);
  return (linhas.length ? linhas : ['']).map((l) => (l ? { type: 'paragraph', content: [{ type: 'text', text: l }] } : { type: 'paragraph', content: [] }));
};
export const adfDoc = (conteudo) => ({ type: 'doc', version: 1, content: conteudo });
export const adfTextoSimples = (texto) => adfDoc(paragrafos(texto));
// Reescreve SÓ o trecho acima da 1ª `rule`; o que vem da `rule` para baixo é devolvido intacto. Sem `rule` no original devolve null: nunca se reescreve.
export function rjNovaDescricao(adfAtual, d) {
  const nos = adfAtual && Array.isArray(adfAtual.content) ? adfAtual.content : [];
  const i = nos.findIndex((n) => n && n.type === 'rule');
  if (i < 0) return null;
  return adfDoc([...paragrafos(d), ...nos.slice(i)]);
}
export const adfTemRegua = (adf) => !!(adf && Array.isArray(adf.content) && adf.content.some((n) => n && n.type === 'rule'));
const descCriar = (item) => adfDoc([
  ...paragrafos(item.d), { type: 'rule' },
  { type: 'paragraph', content: [{ type: 'text', text: `Roadmap do Dexterity Hub · ${item.id}`, marks: [{ type: 'strong' }] }, { type: 'text', text: ' — item novo no roadmap do app, ainda sem classificação (rótulo sem-area): a entrega escolhe o épico da área e completa esta descrição.' }] },
]);

// ---------------------------------------------------------------------------------------------------------------------------------
// Rede
// ---------------------------------------------------------------------------------------------------------------------------------
const dorme = (ms) => new Promise((r) => setTimeout(r, ms));
// Retry-After não numérico (ou ausente) = 1 s; teto de 5 s.
export const rjEsperaRetry = (v) => { const n = (v === null || v === undefined || String(v).trim() === '') ? NaN : Number(v); return (Number.isFinite(n) && n >= 0 ? Math.min(5, n) : 1) * 1000; };
// `ate` = instante-limite (ms) da requisição da função: se esperar o Retry-After e refazer a chamada (espera + timeout) não cabe até lá, NÃO tenta de novo
// e devolve `adiar:true` (a ação fica para a próxima rodada, com o motivo 429).
async function reqPadrao(metodo, caminho, corpo, tentativa = 0, ate = 0) {
  let r;
  try {
    r = await fetch(`${jiraBase()}${caminho}`, {
      method: metodo,
      headers: { Authorization: jiraAuthHeader(), 'Content-Type': 'application/json', Accept: 'application/json' },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
      signal: AbortSignal.timeout(RJ_DEPS.timeoutMs || RJ_TIMEOUT_MS),
    });
  } catch (e) { return { status: 0, json: null }; }   // tempo esgotado / rede: quem chama decide (erro do item)
  if (r.status === 429 && tentativa < 2) {
    const espera = rjEsperaRetry(r.headers.get('retry-after'));
    if (ate && Date.now() + espera + (RJ_DEPS.timeoutMs || RJ_TIMEOUT_MS) > ate) return { status: 429, json: null, adiar: true };
    await dorme(espera); return reqPadrao(metodo, caminho, corpo, tentativa + 1, ate);
  }
  if (r.status === 429) return { status: 429, json: null, adiar: !!ate };
  const txt = await r.text().catch(() => '');
  let j = null; try { j = txt ? JSON.parse(txt) : null; } catch (e) { j = null; }
  return { status: r.status, json: j };
}
// Busca paginada (search/jql, nextPageToken) com as propriedades pedidas. `truncado` = ainda havia página além do teto.
async function buscaPadrao(jql, fields, props, req = reqPadrao) {
  const issues = []; let token; let paginas = 0;
  do {
    const r = await req('POST', '/rest/api/3/search/jql', { jql, fields, properties: props, maxResults: 100, ...(token ? { nextPageToken: token } : {}) });
    if (r.status < 200 || r.status >= 300 || !r.json) throw new Error(`Jira busca HTTP ${r.status}`);
    issues.push(...(r.json.issues || []));
    token = r.json.isLast ? undefined : r.json.nextPageToken;
    paginas += 1;
  } while (token && paginas < 20);
  return { issues, truncado: !!token };
}
// Ganchos de teste: o que for posto aqui vence as dependências padrão.
export const RJ_DEPS = {};
const depsPadrao = (ate = 0) => {
  const d = { req: (m, c, b) => reqPadrao(m, c, b, 0, ate), pausa: () => dorme(150), ...RJ_DEPS };
  return { busca: (jql, fields, props) => buscaPadrao(jql, fields, props, d.req), ...d };
};
const falhou = (r) => !r || r.status < 200 || r.status >= 300;
class ErroJira extends Error { constructor(status, adiar = false) { super(`Jira HTTP ${status}`); this.status = status; this.adiar = adiar; } }
const exige = (r) => { if (falhou(r)) throw new ErroJira(r ? r.status : 0, !!(r && r.adiar)); return r; };

export const RJ_JQL = `project = ${RJ_PROJETO} AND labels = roadmap AND labels = dexterity-hub AND issuetype = "História"`;
// Lê as histórias do roadmap já no Jira. Lança se a leitura vier cortada (agir sobre uma lista parcial criaria duplicatas).
export async function rjLeHistorias(deps, t0 = 0) {
  const d = { ...depsPadrao(t0 ? t0 + RJ_ORCAMENTO_MS : 0), ...(deps || {}) };
  const { issues, truncado } = await d.busca(RJ_JQL, ['summary', 'status', 'labels', 'description', 'updated'], [RJ_PROP]);
  if (truncado) throw new Error('Leitura das histórias cortada pelo limite de páginas — nada foi feito.');
  const out = [];
  for (const is of issues || []) {
    const f = is.fields || {};
    const labels = Array.isArray(f.labels) ? f.labels : [];
    let id = '';
    for (const l of labels) { const m = RE_ROT_ID.exec(l); if (m) { id = m[1]; break; } }
    if (!id) { const m = RE_RESUMO_ID.exec(String(f.summary || '')); if (m) id = m[1]; }
    if (!id) continue;
    const cat = f.status && f.status.statusCategory && f.status.statusCategory.key;
    const prop = is.properties && is.properties[RJ_PROP] && typeof is.properties[RJ_PROP] === 'object' ? is.properties[RJ_PROP] : null;
    out.push({
      key: is.key, id, status: cat === 'done' || cat === 'new' || cat === 'indeterminate' ? cat : 'indeterminate',
      updated: String(f.updated || ''), statusNome: (f.status && f.status.name) || '', labels, resumo: String(f.summary || ''), prop, temRegua: adfTemRegua(f.description),
    });
  }
  out.sort((a, b) => String(a.key).localeCompare(String(b.key), 'en', { numeric: true }));
  // Sanidade: mais de 50% sem a propriedade pode ser só a carga inicial — ou a busca não devolver `properties` (aí adotaríamos a cada rodada).
  // Lê a propriedade de UMA das sem propriedade (a de maior `updated`): se ela existir lá, a busca não está devolvendo — erro claro.
  const sem = out.filter((h) => !h.prop);
  if (out.length && sem.length > out.length * 0.5) {
    const alvo = [...sem].sort((a, b) => (a.updated < b.updated ? 1 : a.updated > b.updated ? -1 : 0))[0];
    const g = await d.req('GET', `/rest/api/3/issue/${encodeURIComponent(alvo.key)}/properties/${RJ_PROP}`);
    if (g && g.status === 404) { /* ausência de verdade: é a carga inicial, segue adotando */ }
    else if (falhou(g)) throw new Error(`leitura de sanidade da propriedade inconclusiva (HTTP ${g ? g.status : 0}) — nada foi feito.`);
    else if (g.json && g.json.value !== undefined && g.json.value !== null) throw new Error('a busca do Jira não devolve properties — nada foi feito.');
  }
  return out;
}

// Executa o plano em série (pausa curta entre as chamadas). Erro num item não para os outros. Devolve SÓ contagens + ids de roadmap
// (nada de título nem de descrição). Com `dry` nada é escrito: as contagens são as do plano. `t0` = início da requisição (o orçamento conta dele).
export async function rjAplica(acoes, deps, { dry = false, orcamentoMs = RJ_ORCAMENTO_MS, t0 = Date.now() } = {}) {
  const d = { ...depsPadrao(t0 + orcamentoMs), ...(deps || {}) };
  const feitas = []; const ids = {}; const erros = [];
  const avisos = { semResolucao: 0, semLimparResolucao: 0, semComentario: 0, semTransicao: 0, semPropriedade: 0, jaExistia: 0, adiadas: 0, motivo429: 0, semMotivo: 0, reabertaEmAndamento: 0, semTirarRotulo: 0 };
  const criadas = {};
  const marca = (a) => { (ids[a.tipo] = ids[a.tipo] || []).push(a.id); };
  if (dry) { for (const a of acoes) { feitas.push(a); marca(a); } return { contagens: rjContagens(feitas, 0), ids, avisos }; }
  const K = (key) => encodeURIComponent(key);
  const edita = (key, corpo) => d.req('PUT', `/rest/api/3/issue/${K(key)}`, corpo).then(exige);
  const transicoesDe = async (key) => {
    const r = exige(await d.req('GET', `/rest/api/3/issue/${K(key)}/transitions?expand=transitions.fields`));
    return (r.json && r.json.transitions) || [];
  };
  const transiciona = (key, id, fields) => d.req('POST', `/rest/api/3/issue/${K(key)}/transitions`, { transition: { id }, ...(fields ? { fields } : {}) }).then(exige);
  const vaiPara = async (key, destino) => {   // lê as transições da issue, escolhe pelo destino e transiciona; null = não há caminho
    const t = rjEscolheTransicao(await transicoesDe(key), destino);
    if (t) await transiciona(key, t.id);
    return t;
  };
  // Sem transição é AVISO, nunca erro. Fora do `criar`, a ação não entra nas contagens nem em ids[tipo]: nada mudou.
  const semTransicao = (a) => { avisos.semTransicao += 1; (ids.semTransicao = ids.semTransicao || []).push(a.id); };
  const jaEmAndamento = new Set();   // chaves reabertas nesta rodada direto em andamento
  const semSaida = new Set();        // chaves que não reabriram (sem transição ou com erro): o resto do plano delas espera (História encerrada não é mexida)
  const comenta = async (key, texto) => {      // melhor esforço: o comentário nunca desfaz nem reprova a mudança já feita
    try { exige(await d.req('POST', `/rest/api/3/issue/${K(key)}/comment`, { body: adfTextoSimples(texto) })); } catch (e) { avisos.semComentario += 1; }
  };
  const tentaResolucao = async (key, nomes) => {
    for (const nome of nomes) { try { exige(await d.req('PUT', `/rest/api/3/issue/${K(key)}`, { fields: { resolution: { name: nome } } })); return true; } catch (e) { /* tenta a próxima */ } }
    return false;
  };
  const props = new Map();   // key → propriedade atual (várias ações da mesma História somam campos; nenhuma pisa na outra)
  const gravaProp = async (a) => {
    const atual = { ...(props.has(a.key) ? props.get(a.key) : (a.prop || {})), ...(a.set || {}) };
    exige(await d.req('PUT', `/rest/api/3/issue/${K(a.key)}/properties/${RJ_PROP}`, atual));
    props.set(a.key, atual);
  };
  for (let i = 0; i < acoes.length; i += 1) {
    const a = acoes[i];
    if (a.key && semSaida.has(a.key)) continue;
    const pior = (RJ_PIOR_CHAMADAS[a.tipo] || 3) * (RJ_DEPS.timeoutMs || RJ_TIMEOUT_MS);
    if (Date.now() - t0 + pior > orcamentoMs) {
      // a saída (6 chamadas) que não cabe mais é adiada sozinha: ela vem primeiro e nada depende dela — não pode segurar o resto do plano
      if (a.tipo === 'entregue' || a.tipo === 'cancelar') { avisos.adiadas += 1; continue; }
      avisos.adiadas += acoes.length - i; break;
    }
    try {
      let feita = true;   // false = sem transição (aviso); null = nada a fazer (não conta nem avisa)
      if (a.tipo === 'criar') {
        const it = a.item;
        // A listagem inicial pode não mostrar ainda a História criada há instantes (índice do Jira): antes de criar, busca ESPECÍFICA pelo rótulo do item.
        const ja = exige(await d.req('POST', '/rest/api/3/search/jql', { jql: `project = ${RJ_PROJETO} AND labels = "roadmap-${it.id}"`, fields: ['summary'], maxResults: 1 }));
        if (ja.json && Array.isArray(ja.json.issues) && ja.json.issues.length) { avisos.jaExistia += 1; criadas[it.id] = ja.json.issues[0].key; continue; }
        const labels = [...RJ_ROT.base, `roadmap-${it.id}`, RJ_ROT.semArea, ...(it.s === 'avaliacao' ? [RJ_ROT.avaliacao] : [])];
        const r = exige(await d.req('POST', '/rest/api/3/issue', { fields: {
          project: { key: RJ_PROJETO }, issuetype: { id: RJ_TIPO_HISTORIA }, summary: rjResumoDe(it), parent: { key: RJ_EPICO_PADRAO },
          labels, description: descCriar(it), assignee: { accountId: RJ_RESPONSAVEL },
        }, properties: [{ key: RJ_PROP, value: { h: rjHashDesc(it.d), r: rjHashResumo(rjResumoDe(it)) } }] }));
        const key = r.json && r.json.key;
        if (key) criadas[it.id] = key;
        // a História já existe: falha aqui (inclusive HTTP) também é só aviso — a próxima rodada planeja a `transicao`
        if (it.s === 'fazendo' && key) { await d.pausa(150); try { if (!(await vaiPara(key, 'andamento'))) semTransicao(a); } catch (e) { semTransicao(a); } }
      } else if (a.tipo === 'transicao') {
        if (!(a.para === 'andamento' && jaEmAndamento.has(a.key))) feita = !!(await vaiPara(a.key, a.para));
      } else if (a.tipo === 'rotulo') {
        // `em-avaliacao` é só de quem ainda não começou: a reaberta que caiu direto em andamento nesta rodada não ganha
        const poe = jaEmAndamento.has(a.key) ? a.add.filter((r) => r !== RJ_ROT.avaliacao) : a.add;
        const up = [...poe.map((add) => ({ add })), ...a.remove.map((remove) => ({ remove }))];
        if (up.length) await edita(a.key, { update: { labels: up } }); else feita = null;
      } else if (a.tipo === 'resumo') {
        await edita(a.key, { fields: { summary: a.resumo } });
        await gravaProp(a);
      } else if (a.tipo === 'desc') {
        const atual = exige(await d.req('GET', `/rest/api/3/issue/${K(a.key)}?fields=description`));
        const nova = rjNovaDescricao(atual.json && atual.json.fields && atual.json.fields.description, a.d);
        if (!nova) throw new ErroJira(409);   // a linha --- sumiu desde a leitura: nunca reescreve
        await edita(a.key, { fields: { description: nova } });
        await gravaProp(a);
      } else if (a.tipo === 'adotar') {
        await gravaProp(a);
      } else if (a.tipo === 'entregue') {
        feita = !!(await vaiPara(a.key, 'concluir'));
        if (feita) {
          // no fluxo do JI de hoje a transição grava a resolução; se ficou sem (fluxo antigo), põe a de Feito (a que o Jira aceitar)
          const g = await d.req('GET', `/rest/api/3/issue/${K(a.key)}?fields=resolution`);
          const semRes = !falhou(g) && !(g.json && g.json.fields && g.json.fields.resolution);
          if (semRes && !(await tentaResolucao(a.key, ['Done', 'Itens concluídos']))) avisos.semResolucao += 1;
          await comenta(a.key, RJ_COM_SAIDA);
        }
      } else if (a.tipo === 'cancelar') {
        const lista = await transicoesDe(a.key);
        const cancela = rjEscolheTransicao(lista, 'cancelar');
        const conclui = cancela ? null : rjEscolheTransicao(lista, 'concluir');
        if (cancela) {          // fluxo com status Cancelado: ele basta (sem rótulo; a resolução é da transição)
          const campos = cancela.fields || {};
          const campo = campos[RJ_CAMPO_MOTIVO] ? RJ_CAMPO_MOTIVO : Object.keys(campos).find((c) => /motivo.*cancel/i.test(String((campos[c] && campos[c].name) || '')));
          try { await transiciona(a.key, cancela.id, campo ? { [campo]: adfTextoSimples(RJ_COM_CANCELA) } : undefined); }
          catch (e) {
            if (!campo || e.status !== 400) throw e;
            await transiciona(a.key, cancela.id);   // o motivo é opcional: recusado, cancela sem ele
            avisos.semMotivo += 1;
          }
          await comenta(a.key, RJ_COM_CANCELA);
        } else if (conclui) {   // fluxo antigo: Feito + resolução + rótulo (só depois de a transição dar certo)
          await transiciona(a.key, conclui.id);
          if (!(await tentaResolucao(a.key, ["Won't Do", 'Não será feito']))) avisos.semResolucao += 1;
          await edita(a.key, { update: { labels: [{ add: RJ_ROT.cancelado }] } });
          await comenta(a.key, RJ_COM_CANCELA);
        } else feita = false;
      } else if (a.tipo === 'reabrir') {
        const t = await vaiPara(a.key, 'reabrir');
        feita = !!t;
        if (feita) {
          // fluxo sem volta para "A fazer" (Concluído só reabre em andamento): a `transicao` seguinte desta História já está cumprida
          if (!(t.to.statusCategory && t.to.statusCategory.key === 'new')) { jaEmAndamento.add(a.key); avisos.reabertaEmAndamento += 1; }
          // o Jira real não limpa a resolução na transição: reabrir sem limpar deixa a História "resolvida" e riscada
          try { exige(await d.req('PUT', `/rest/api/3/issue/${K(a.key)}`, { fields: { resolution: null } })); } catch (e) { avisos.semLimparResolucao += 1; }
          // melhor esforço: a História já reabriu; o rótulo que ficar sai na próxima rodada (rjPlano: rótulo solto em História aberta)
          if (a.rotulo !== false) { try { await edita(a.key, { update: { labels: [{ remove: RJ_ROT.cancelado }] } }); } catch (e) { avisos.semTirarRotulo += 1; } }
          await comenta(a.key, RJ_COM_REABRE);
        } else semSaida.add(a.key);
      }
      if (feita) { feitas.push(a); marca(a); } else if (feita === false) semTransicao(a);
    } catch (e) {
      // 429 sem tempo para esperar e refazer: não é falha do item — devolve esta ação e as seguintes para a próxima rodada (a CI repete)
      if (e && e.status === 429 && e.adiar) { avisos.adiadas += acoes.length - i; avisos.motivo429 = 1; console.error(`roadmap-jira: 429 do Jira em ${a.tipo} ${a.id} — restante adiado`); break; }
      if (a.tipo === 'reabrir') semSaida.add(a.key);
      erros.push({ id: a.id, tipo: a.tipo, status: e && e.status ? e.status : 0 });
      console.error(`roadmap-jira: ${a.tipo} ${a.id} falhou (HTTP ${e && e.status ? e.status : '?'})`);
    }
    await d.pausa(150);
  }
  if (erros.length) ids.erros = erros;
  return { contagens: rjContagens(feitas, erros.length), ids, avisos, criadas };
}

// Orquestra: lê, planeja, protege (freios), aplica. `forcar` libera os freios de saídas e de edições em massa.
export async function rjSincroniza(itens, { saidas = [], criadas = {}, dry = false, forcar = false, deps, t0 = Date.now() } = {}) {
  const historias = await rjLeHistorias(deps, t0);
  const plano = rjPlano(itens, historias, saidas);
  const { avisos } = plano;
  // `criadas` {R###: JI-n} = o que a rodada anterior da CI acabou de criar (a busca pode ainda não mostrar): não cria de novo
  const acoes = plano.acoes.filter((a) => !(a.tipo === 'criar' && criadas && criadas[a.id]));
  const recentes = plano.acoes.length - acoes.length;
  const chaves = {};   // R243: {R###: JI-n} das ações que o aviso do Teams cita (só id e chave, nunca texto)
  for (const a of acoes) if (a.key && (a.tipo === 'entregue' || a.tipo === 'cancelar' || a.tipo === 'reabrir')) chaves[a.id] = a.key;
  const nAvisos = {}; const idsAvisos = {};
  for (const a of avisos) { nAvisos[a.tipo] = (nAvisos[a.tipo] || 0) + 1; (idsAvisos[a.tipo] = idsAvisos[a.tipo] || []).push(a.id); }
  const sai = acoes.filter((a) => a.tipo === 'entregue' || a.tipo === 'cancelar').length;
  const edic = acoes.filter((a) => a.tipo === 'desc' || a.tipo === 'resumo').length;
  if (!forcar) {
    const motivo = (sai > RJ_SAIDAS_LIMITE || sai > historias.length * 0.2) ? 'saidas' : (edic > RJ_EDICOES_LIMITE ? 'edicoes' : '');
    if (motivo) return { ok: false, bloqueado: motivo, historias: historias.length, contagens: rjContagens(acoes, 0), ids: { ...rjIdsDe(acoes), ...idsAvisos }, avisos: nAvisos, chaves };
  }
  const r = await rjAplica(acoes, deps, { dry, t0 });
  const ids = { ...r.ids, ...idsAvisos };
  return { ok: !r.contagens.erros, dry, historias: historias.length, itens: itens.length, contagens: r.contagens, ids, avisos: { ...r.avisos, ...nAvisos, ...(recentes ? { criadaRecente: recentes } : {}) }, criadas: { ...(criadas || {}), ...(r.criadas || {}) }, chaves };
}

// ---------------------------------------------------------------------------------------------------------------------------------
// 🔔 AVISO no Teams (R243) — ver "AVISO (R243)" no cabeçalho. Tudo aqui é PURO, menos rjAvisa (que recebe ler/gravar/enviar por parâmetro).
// ---------------------------------------------------------------------------------------------------------------------------------
const RE_ID_AVISO = /^R\d{3,4}$/;
const numId = (a, b) => parseInt(String(a).slice(1), 10) - parseInt(String(b).slice(1), 10);
const idsLimpos = (l) => [...new Set((Array.isArray(l) ? l : []).filter((x) => typeof x === 'string' && RE_ID_AVISO.test(x)))].sort(numId);

// O que aconteceu nesta chamada, a partir do resultado do rjSincroniza.
export function rjEventosDe(r) {
  const x = r && typeof r === 'object' ? r : {};
  const c = x.contagens || {}; const ids = x.ids || {};
  const chaves = {};
  if (x.chaves && typeof x.chaves === 'object') for (const [k, v] of Object.entries(x.chaves)) if (RE_ID_AVISO.test(k) && typeof v === 'string' && /^JI-\d{1,7}$/.test(v)) chaves[k] = v;
  if (x.bloqueado) {
    const motivo = String(x.bloqueado);
    const lista = motivo === 'saidas' ? [...(ids.entregue || []), ...(ids.cancelar || [])] : [...(ids.desc || []), ...(ids.resumo || [])];
    return { cancelar: [], reabrir: [], entregue: [], criar: 0, erros: 0, chaves,
      freio: { motivo, sai: (c.entregue || 0) + (c.cancelar || 0), edic: (c.desc || 0) + (c.resumo || 0), historias: x.historias || 0, ids: idsLimpos(lista) } };
  }
  return { cancelar: idsLimpos(ids.cancelar), reabrir: idsLimpos(ids.reabrir), entregue: idsLimpos(ids.entregue),
    criar: Number(c.criar) || 0, erros: Number(c.erros) || 0, chaves, freio: null };
}

// Soma os ids pendentes de uma chamada anterior (sem repetir, no teto); freio/criar/erros são só desta chamada.
export function rjEventosSoma(a, pend) {
  const p = pend && typeof pend === 'object' ? pend : {};
  const une = (x, y) => idsLimpos([...(x || []), ...(Array.isArray(y) ? y : [])]).slice(0, RJ_AVISO_PEND_MAX);
  const chaves = {};
  for (const src of [p.chaves, a && a.chaves]) if (src && typeof src === 'object') for (const [k, v] of Object.entries(src)) if (RE_ID_AVISO.test(k) && typeof v === 'string' && /^JI-\d{1,7}$/.test(v)) chaves[k] = v;
  return { cancelar: une(a && a.cancelar, p.cancelar), reabrir: une(a && a.reabrir, p.reabrir), entregue: une(a && a.entregue, p.entregue),
    criar: (a && a.criar) || 0, erros: (a && a.erros) || 0, chaves, freio: (a && a.freio) || null };
}

export const rjAvisoTem = (ev) => !!(ev && (ev.freio || (ev.cancelar || []).length || (ev.reabrir || []).length || (ev.entregue || []).length || (ev.criar || 0) >= RJ_AVISO_CRIAR_MIN));

export function rjFreioAssin(freio) { return sha(`${freio.motivo}|${(freio.ids || []).join(',')}`); }

// {titulo, texto} em markdown do Teams. `base` = jiraBase() (só para o link da JQL).
export function rjAvisoMsg(ev, { base = '' } = {}) {
  const chaves = ev.chaves || {};
  const lista = (ids) => {
    const vis = ids.slice(0, RJ_AVISO_IDS_MAX).map((id) => (chaves[id] ? `${id} (${chaves[id]})` : id));
    return vis.join(', ') + (ids.length > RJ_AVISO_IDS_MAX ? ` … +${ids.length - RJ_AVISO_IDS_MAX}` : '');
  };
  const linhas = []; let titulo;
  if (ev.freio) {
    const f = ev.freio; const n = f.motivo === 'saidas' ? f.sai : f.edic;
    titulo = `⛔ Roadmap → Jira: sincronização BLOQUEADA (${f.sai} saídas | ${f.edic} reescritas de uma vez)`;
    linhas.push(`**Nada foi gravado.** O corpo pedia ${n} ${f.motivo === 'saidas' ? 'saídas' : 'reescritas'} em ${f.historias} Histórias — acima do limite.${f.ids.length ? ` Ids: ${lista(f.ids)}.` : ''} Se foi de propósito, repita com forcar=1; senão confira o array ROADMAP (item removido sem querer? array truncado?).`);
  } else {
    const partes = [];
    if (ev.cancelar.length) { partes.push(`${ev.cancelar.length} cancelada(s)`); linhas.push(`**Canceladas (${ev.cancelar.length}):** ${lista(ev.cancelar)}`); }
    if (ev.reabrir.length) { partes.push(`${ev.reabrir.length} reaberta(s)`); linhas.push(`**Reabertas (${ev.reabrir.length}):** ${lista(ev.reabrir)}`); }
    if (ev.entregue.length) { partes.push(`${ev.entregue.length} entregue(s)`); linhas.push(`**Fechadas como entregues (${ev.entregue.length}) — confira a entrega:** ${lista(ev.entregue)}`); }
    if (ev.criar >= RJ_AVISO_CRIAR_MIN) { partes.push(`${ev.criar} criada(s)`); linhas.push(`**Criadas:** ${ev.criar} História(s) no ${RJ_EPICO_PADRAO} com ${RJ_ROT.semArea} — falta classificar`); }
    titulo = `🎫 Roadmap → Jira: ${partes.join(' · ')}`;
  }
  if (ev.erros > 0) linhas.push(`⚠ ${ev.erros} ação(ões) falharam — veja o log da CI.`);
  if (base) linhas.push(`[Abrir as Histórias do roadmap no Jira](${base}/issues/?jql=${encodeURIComponent(`${RJ_JQL} ORDER BY updated DESC`)})`);
  return { titulo, texto: linhas.join('\n\n') };
}

const nDe = (ev) => ({ cancelar: ev.cancelar.length, reabrir: ev.reabrir.length, entregue: ev.entregue.length, criar: ev.criar, freio: ev.freio ? 1 : 0 });

// Decide, monta, envia e guarda o que sobrou. NUNCA lança. Deps: ler() → estado | null (sem Supabase) | false (ilegível);
// gravar(patch, estado); enviar(pendentes, mensagemDe) = avisaTeamsDM → null (sem webhook) | {enviados, total, semEmail[], falhas[], falhasIds[]}.
// Devolve { enviado, motivo, n:{cancelar,reabrir,entregue,criar,freio}, previa? }. motivo ∈ '' | dry | nada | freio-ja-avisado | sem-tempo | tempo |
// sem-webhook | sem-email | falha | erro.
export async function rjAvisa(r, { dry = false, t0 = Date.now(), hoje = '', base = '', ler, gravar, enviar, email = '' } = {}) {
  let n = { cancelar: 0, reabrir: 0, entregue: 0, criar: 0, freio: 0 };
  try {
    let ev = rjEventosDe(r); n = nDe(ev);
    if (dry) return rjAvisoTem(ev) ? { enviado: false, motivo: 'dry', n, previa: rjAvisoMsg(ev, { base }) } : { enviado: false, motivo: 'nada', n };
    const estado = typeof ler === 'function' ? await ler() : null;
    const ant = (estado && typeof estado === 'object' && estado.roadmapJiraAviso && typeof estado.roadmapJiraAviso === 'object') ? estado.roadmapJiraAviso : {};
    ev = rjEventosSoma(ev, ant.pend); n = nDe(ev);
    let motivoFreio = '';
    if (ev.freio && ant.freio && ant.freio.assin === rjFreioAssin(ev.freio) && ant.freio.dia === hoje) { ev.freio = null; motivoFreio = 'freio-ja-avisado'; n = nDe(ev); }
    if (!rjAvisoTem(ev)) return { enviado: false, motivo: motivoFreio || 'nada', n };
    const teto = Math.min(RJ_AVISO_TETO_MS, RJ_FUNCAO_MS - (Date.now() - t0) - 500);
    let res = null; let motivo = '';
    if (teto < 800) motivo = 'sem-tempo';
    else {
      let timer;
      try {
        res = await Promise.race([
          Promise.resolve(enviar([{ accountId: RJ_DONO, nome: '', email: email || '' }], () => rjAvisoMsg(ev, { base }))),
          new Promise((ok) => { timer = setTimeout(() => ok('TEMPO'), teto); }),
        ]);
      } catch (e) { res = undefined; motivo = 'erro'; } finally { clearTimeout(timer); }
    }
    const ok = !!(res && res !== 'TEMPO' && res.enviados > 0);
    if (!ok && !motivo) {
      if (res === null) motivo = 'sem-webhook';
      else if (res === 'TEMPO') motivo = 'tempo';
      else if (res && res.semEmail && res.semEmail.length) motivo = 'sem-email';
      else motivo = 'falha';
    }
    const assin = ev.freio ? rjFreioAssin(ev.freio) : '';
    const grupos = { cancelar: ev.cancelar, reabrir: ev.reabrir, entregue: ev.entregue };
    const temPend = ev.cancelar.length || ev.reabrir.length || ev.entregue.length;
    const novo = ok
      ? { pend: null, freio: ev.freio ? { assin, dia: hoje } : (ant.freio || null) }
      : { pend: temPend ? { ...grupos, chaves: ev.chaves } : null, freio: ant.freio || null };
    try { if (typeof gravar === 'function') await gravar({ roadmapJiraAviso: novo }, estado); } catch (e) { /* a gravação nunca muda o retorno */ }
    return { enviado: ok, motivo: ok ? '' : motivo, n };
  } catch (e) {
    console.error('roadmap-jira: aviso do Teams falhou:', e && e.message ? e.message : e);
    return { enviado: false, motivo: 'erro', n };
  }
}
