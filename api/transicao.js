// POST /api/transicao — lista/executa transições de STATUS, REAGENDA o vencimento,
// COMENTA ou TRANSFERE (assignee) um ticket do Jira, com as credenciais da própria
// pessoa (mesmo modelo do /api/apontar): a mudança fica registrada no usuário de quem
// operou, e só quem tem permissão no projeto consegue.
//
// Corpos aceitos:
//   { listar:true, issue, email, token }             -> { ok, transicoes:[{id,nome,para,categoria}] }
//   { issue, transitionId, email, token }            -> executa a transição de status; devolve { ok, issue, status:{nome,categoria} } (o status RESULTANTE)
//   { reagendar:true, issue, duedate, email, token }  -> muda a data de vencimento (duedate: 'YYYY-MM-DD' ou null/'' p/ remover)
//   { comentar:true, issue, texto, email, token }     -> adiciona um comentário ao chamado
//     + reprogramacao:true -> comentário de REPROGRAMAÇÃO: em projetos das categorias
//       "Dexterity - AMS" / "Parceria - AMS" entra como NOTA INTERNA do JSM
//       (propriedade sd.public.comment — invisível no portal do cliente)
//     + interno:true -> o mesmo tratamento (📋 status report em projeto AMS, 2026-11-05)
//   { bloqueio:{acao:'abrir'|'atualizar'|'resolver'|'reabrir', id, nivel, quem, prazo, texto, interno}, issue, email, token } -> 🚧 escreve UM evento de
//     bloqueio (comentário marcado + label + flag + avisos); o formato e as regras moram em api/_lib/bloqueios.js
//     + {bloqueio:{acao:'conferir'}, issue, email, token} -> 🔄 relê o ticket com o acesso DA PESSOA e reconcilia etiqueta/flag (sem comentar nem avisar);
//       devolve { ok, acao:'conferir', limpou, concluido, item } (toda escrita de bloqueio devolve também `concluido`: o ticket está concluído)
//   { atribuir:true, issue, accountId, email, token } -> transfere o responsável (accountId vazio/null = sem responsável)
//   { excluir:true, issue, email, token }             -> EXCLUI o ticket (irreversível; permissão "Excluir itens")
//   { epico:true, issues, paiKey, email, token }      -> 🧩 define o pai (épico/tarefa) de vários tickets (fields.parent)
//     + semPai:true (2026-12-17, #276) -> TIRA do épico/pai (fields.parent:null; 400 → update.parent set none); paiKey é ignorado; resposta com paiKey:'' e semPai:true
//   { subtarefa:{acao:'conferir', pai[, tipoId]}, issue, email, token }  -> 🧩 (#276) pode virar sub-tarefa de `pai`? {ok, acao, pode, bloqueios, avisos, tipos, tipo, status, de, para}
//   { subtarefa:{acao:'converter', pai[, tipoId]}, issue, email, token } -> faz o "Mover" do Jira e CONFIRMA relendo o ticket:
//     {ok, feito[, ja], issue, pai, tipo, status} | {ok, pendente, taskId} | {ok:false, codigo, erro[, bloqueios]}
//   { subtarefa:{acao:'andamento', pai, taskId}, issue, email, token } -> uma consulta à fila do "Mover" + releitura; as mesmas três formas
//     (contrato e regras no cabeçalho de api/_lib/subtarefa.js)
//   { triagem:{acao:'classificar'|'limpar'|'encerrar'|'conferir', …}, issue, email, token } -> 🧟 (R319) motivo do ticket parado (rótulo + comentário marcado)
//     ou encerramento pela fila de triagem; contrato, códigos e regras no cabeçalho de api/_lib/triagem.js. `encerrar` com lote:true exige gestor, admin
//     ou gerente do projeto (403 codigo:'papel'); classificação mudada por outra pessoa = 409 codigo:'mudou'
import { jiraBase, cacheClear, cacheGet, cacheSetTTL, configCompartilhada, json } from './_lib/util.js';
import { bqEscreve } from './_lib/bloqueios.js';
import { stRota, stSemPai } from './_lib/subtarefa.js';
import { trgEscreve } from './_lib/triagem.js';
import { identidade, sessaoDoPedido, credJira, respostaTokenInvalido } from './_lib/sessao.js';
import { comMarca, marcaToca, medeResposta } from './_lib/marcas.js';

// Categorias de projeto cujo comentário de REPROGRAMAÇÃO vira nota interna do JSM.
const RE_CAT_NOTA_INTERNA = /(dexterity|parceria)\s*[-–—]\s*ams/i;

const RE_ISSUE = /^[A-Za-z][A-Za-z0-9_]*-\d+$/;
const RE_DATA = /^\d{4}-\d{2}-\d{2}$/;

// Texto simples -> ADF (um parágrafo por linha), para o corpo do comentário.
function adf(texto) {
  return {
    type: 'doc',
    version: 1,
    content: String(texto).split('\n').map((l) => ({
      type: 'paragraph',
      content: l ? [{ type: 'text', text: l }] : [],
    })),
  };
}

// Nome da categoria do projeto ('' = sem categoria), com cache; **null = o Jira não deixou ler** (falha de rede lança). Só guarda em sucesso: uma falha
// não pode virar "sem categoria" por 10 h (o comentário sairia público no portal).
async function categoriaDoProjeto(projKey, headers, base, signal) {
  const ckCat = `catproj:${projKey}`;
  const guardada = cacheGet(ckCat);
  if (guardada != null) return guardada;
  const rp = await fetch(`${base}/rest/api/3/project/${encodeURIComponent(projKey)}`, { headers, ...(signal ? { signal } : {}) });
  if (!rp.ok) return null;
  const jp = await rp.json().catch(() => null);
  if (!jp || typeof jp !== 'object') return null;
  return cacheSetTTL(ckCat, (jp.projectCategory && jp.projectCategory.name) || '', 600);
}
// Projeto AMS (Dexterity - AMS / Parceria - AMS)? Usada pelo `comentar` e pelo 🚧 bloqueio; categoria que não deu para ler = false, como sempre foi.
async function ehNotaInterna(issue, headers, base) {
  return RE_CAT_NOTA_INTERNA.test((await categoriaDoProjeto(issue.split('-')[0], headers, base)) || '');
}
// 🧟 Triagem: true = nota interna · false = pública · null = não deu para saber (aí a triagem NÃO comenta).
async function internoDaTriagem(projKey, headers, base) {
  try { const c = await categoriaDoProjeto(projKey, headers, base, AbortSignal.timeout(8000)); return c == null ? null : RE_CAT_NOTA_INTERNA.test(c); } catch (e) { return null; }
}
// 🧟 Encerrar em LOTE: só gestor, admin ou gerente DO projeto (cfg.papeis/gestores/projGerentes — chaves que só gestor/admin mudam). null = pode.
// Config ou identidade que não deu para ler = NÃO pode agora (nunca libera na dúvida).
async function autorizaLote(req, b, projKey) {
  const id = await identidade(req, b, { exigeToken: true });
  if (!id.ok) return { ok: false, codigo: id.status === 401 ? 'token' : 'jira-fora', http: id.status || 401, erro: id.erro, ...(id.status === 401 ? { tokenInvalido: true } : {}) };
  let cfg = cacheGet('triagem:papeis');
  if (!cfg) {
    const c = await configCompartilhada();
    if (!Object.keys(c).length && process.env.SUPABASE_URL && process.env.SUPABASE_ANON_KEY) {
      return { ok: false, codigo: 'jira-fora', http: 502, erro: 'Não consegui conferir se você pode encerrar em lote. Nada foi gravado — tente de novo em instantes.' };
    }
    cfg = cacheSetTTL('triagem:papeis', { papeis: c.papeis, gestores: c.gestores, projGerentes: c.projGerentes }, 1);
  }
  const { papeisDe, meusProjetos } = await import('./_lib/semanal.js');   // sob demanda: a mudança de status comum não carrega o relatório semanal
  const papeis = papeisDe(cfg, id);
  if (papeis.includes('gestor') || papeis.includes('admin') || meusProjetos(cfg, id.accountId, id.email).includes(projKey)) return null;
  return { ok: false, codigo: 'papel', http: 403, erro: `Encerrar em lote é só para gestor, admin ou gerente do projeto ${projKey}. Nada foi gravado — você ainda pode encerrar um ticket por vez.` };
}

function lerBody(req) {
  return new Promise((resolve) => {
    if (req.body !== undefined && req.body !== null) {
      if (typeof req.body === 'string') { try { return resolve(JSON.parse(req.body)); } catch (e) { return resolve({}); } }
      return resolve(req.body);
    }
    let d = '';
    req.on('data', (c) => { d += c; });
    req.on('end', () => { try { resolve(JSON.parse(d || '{}')); } catch (e) { resolve({}); } });
    req.on('error', () => resolve({}));
  });
}

// 🏷 marcas de mudança (api/_lib/marcas.js): toda escrita deixa a marca — `listas` (ticket) e, quando o ticket some com as horas, também `horas`.
const L = ['listas']; const HL = ['horas', 'listas'];

// S2: destino conhecido pelo cliente (a transição veio do `listar` daquele ticket) → NÃO relê o status. Devolve {nome, categoria} ou null.
function destinoValido(d) {
  if (!d || typeof d !== 'object' || Array.isArray(d)) return null;
  const categoria = String(d.categoria == null ? '' : d.categoria);
  if (!['new', 'indeterminate', 'done'].includes(categoria)) return null;
  if (typeof d.nome !== 'string') return null;
  const nome = d.nome.trim();
  if (!nome || nome.length > 80 || /[\u0000-\u001f\u007f]/.test(nome)) return null;
  return { nome, categoria };
}

export default async function handler(req, res) {
  medeResposta(res);   // Server-Timing: total
  try {
    if (req.method !== 'POST') return json(res, 405, { erro: 'Use POST' });
    const b = await lerBody(req);
    const issue = String(b.issue || '').trim().toUpperCase();
    // Identidade (2026-11-28): token do Jira OU a sessão do Hub. A sessão só identifica — para mexer no Jira o app ainda pede o token
    // (401 {ok:false, precisaToken:true}); sem nenhuma das duas, a resposta é a de sempre.
    if (!credJira(req, b) && !sessaoDoPedido(req)) return json(res, 400, { erro: 'Informe seu e-mail do Jira e o token de API.' });
    if (!b.rotular && !b.epico && !RE_ISSUE.test(issue)) return json(res, 400, { erro: 'Ticket inválido.' });
    // A própria escrita no Jira prova o token: nenhuma ida extra ao /myself.
    const id = await identidade(req, b, { exigeToken: true, semConferir: true });
    if (!id.ok) return json(res, id.status || 401, id.precisaToken ? { ok: false, erro: id.erro, precisaToken: true } : { erro: id.erro });

    const base = jiraBase();
    const headers = {
      Authorization: id.auth,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    };

    // ---- Modo rotular (LOTE): adiciona/remove labels em vários tickets de uma vez ----
    // Usado pelo faturamento do ciclo AMS: marcar o ciclo como faturado grava as labels
    // (ex.: "faturado" + "ciclo-2026-07-01") nos chamados do ciclo, no próprio Jira.
    if (b.rotular) {
      const issues = [...new Set((Array.isArray(b.issues) ? b.issues : [])
        .map((k) => String(k || '').trim().toUpperCase()).filter((k) => RE_ISSUE.test(k)))].slice(0, 200);
      const labels = (Array.isArray(b.labels) ? b.labels : [])
        .map((l) => String(l || '').trim().replace(/\s+/g, '-').slice(0, 60))
        .filter((l) => /^[\w-]{1,60}$/.test(l)).slice(0, 5);
      const remover = !!b.remover;
      if (!issues.length) return json(res, 400, { erro: 'Nenhum ticket válido para rotular.' });
      if (!labels.length) return json(res, 400, { erro: 'Nenhuma label válida (use letras, números e hífens).' });
      const oks = []; const falhas = []; let n401 = 0;
      const mt = marcaToca(L);   // 🏷 em paralelo com as escritas do lote
      const rotula = async (k) => {
        try {
          const r = await fetch(`${base}/rest/api/3/issue/${encodeURIComponent(k)}`, {
            method: 'PUT', headers,
            body: JSON.stringify({ update: { labels: labels.map((l) => (remover ? { remove: l } : { add: l })) } }),
          });
          if (r.ok) oks.push(k);
          else if (r.status === 401 || r.status === 403) { if (r.status === 401) n401 += 1; falhas.push({ k, erro: 'sem permissão' }); }
          else if (r.status === 404) falhas.push({ k, erro: 'não encontrado' });
          else falhas.push({ k, erro: `Jira ${r.status}: ${(await r.text()).slice(0, 120)}` });
        } catch (e) { falhas.push({ k, erro: String(e && e.message ? e.message : e).slice(0, 120) }); }
      };
      // 6 por vez (eram um a um em série: até 200 idas ao Jira em fila)
      for (let i = 0; i < issues.length; i += 6) await Promise.all(issues.slice(i, i + 6).map(rotula));
      await mt;
      cacheClear('atividade:');
      cacheClear('reunioes:');            // a lista de reclassificação filtra por label
      if (n401 && !oks.length) return respostaTokenInvalido(res, 'Sem permissão — token inválido/expirado ou sem acesso ao projeto.');   // nenhum passou e o Jira disse 401: o token venceu
      return json(res, 200, {
        ok: falhas.length === 0, rotulados: oks.length, total: issues.length, labels, remover,
        ...(falhas.length ? { falhas: falhas.slice(0, 10) } : {}),
      });
    }
    // ---- 🧩 Modo sub-tarefa (GitHub #276, 2026-12-17): tarefa → sub-tarefa de outra tarefa pelo "Mover" do Jira ----
    // A conversão mora em api/_lib/subtarefa.js (fonte ÚNICA): confere, submete o Mover, acompanha a fila e só diz "feito" RELENDO o ticket.
    // 401 antes de o Mover ser aceito = precisaToken (nada gravado); depois, nunca (a tela consulta `andamento`).
    if (b.subtarefa && typeof b.subtarefa === 'object' && !Array.isArray(b.subtarefa)) {
      const r = await stRota({ issue, st: b.subtarefa, headers, base, envolve: (p) => comMarca(L, p) });
      if (r.feito) { cacheClear('venc:'); cacheClear('atividade:'); cacheClear('epicos:'); }
      // 🏷 o `converter` já toca a marca (comMarca: no começo e, se passou de 10 s, no fim); o `andamento` que ACHA o fim do Mover (até 90 s
      // depois) toca de novo — senão o cache de listas das outras instâncias mostraria o ticket ainda como tarefa (revisão de 2026-12-17)
      if (r.feito && !r.ja && String(b.subtarefa.acao || '') === 'andamento') await marcaToca(L);
      const { http, tokenInvalido, ...corpo } = r;
      if (tokenInvalido) return respostaTokenInvalido(res, corpo.erro);
      return json(res, http || 200, corpo);
    }
    // ---- 🧩 Tirar do épico (LOTE, #276): {epico:true, semPai:true, issues} — o ticket fica sem pai (fields.parent:null) ----
    // Sem `semPai` o ramo épico abaixo segue como sempre foi.
    if (b.epico && b.semPai === true) {
      const issues = [...new Set((Array.isArray(b.issues) ? b.issues : [])
        .map((k) => String(k || '').trim().toUpperCase()).filter((k) => RE_ISSUE.test(k)))].slice(0, 100);
      if (!issues.length) return json(res, 400, { erro: 'Nenhum ticket válido para tirar do épico.' });
      const oks = []; const falhas = []; let n401 = 0;
      const mt = marcaToca(L);   // 🏷 em paralelo com as escritas do lote
      const tira = async (k) => {
        try {
          const r = await stSemPai(k, headers, base);
          if (r.ok) oks.push(k);
          else if (r.status === 401 || r.status === 403) { if (r.status === 401) n401 += 1; falhas.push({ k, erro: 'sem permissão' }); }
          else if (r.status === 404) falhas.push({ k, erro: 'não encontrado' });
          else falhas.push({ k, erro: r.status === 400 ? r.erro : `Jira ${r.status}: ${String(r.erro || '').slice(0, 200)}`, ...(r.hierarquia ? { hierarquia: true } : {}) });   // 400: já vem em português (hierarquia) ou "Jira 400: …"
        } catch (e) { falhas.push({ k, erro: String(e && e.message ? e.message : e).slice(0, 160) }); }
      };
      for (let i = 0; i < issues.length; i += 6) await Promise.all(issues.slice(i, i + 6).map(tira));   // 6 por vez
      await mt;
      cacheClear('venc:');
      cacheClear('atividade:');
      cacheClear('epicos:');
      if (n401 && !oks.length) return respostaTokenInvalido(res, 'Sem permissão — token inválido/expirado ou sem acesso ao projeto.');
      return json(res, 200, {
        ok: falhas.length === 0, ajustados: oks.length, oks, total: issues.length, paiKey: '', semPai: true,
        ...(falhas.length ? { falhas: falhas.slice(0, 10) } : {}),
      });
    }
    // ---- Modo épico (LOTE): define o épico (fields.parent) de vários tickets ----
    // Usado pelo "Ajustar épicos" da Gestão: tickets soltos (sem épico) são
    // vinculados ao épico escolhido, um a um, com o token da própria pessoa.
    if (b.epico) {
      const issues = [...new Set((Array.isArray(b.issues) ? b.issues : [])
        .map((k) => String(k || '').trim().toUpperCase()).filter((k) => RE_ISSUE.test(k)))].slice(0, 100);
      const paiKey = String(b.paiKey || '').trim().toUpperCase();
      if (!issues.length) return json(res, 400, { erro: 'Nenhum ticket válido para vincular.' });
      if (!RE_ISSUE.test(paiKey)) return json(res, 400, { erro: 'Épico inválido.' });
      if (issues.includes(paiKey)) return json(res, 400, { erro: `${paiKey} não pode ser pai de si mesmo.` });
      const oks = []; const falhas = []; let n401 = 0;
      const mt = marcaToca(L);   // 🏷 em paralelo com as escritas do lote
      const vincula = async (k) => {
        try {
          const r = await fetch(`${base}/rest/api/3/issue/${encodeURIComponent(k)}`, {
            method: 'PUT', headers,
            body: JSON.stringify({ fields: { parent: { key: paiKey } } }),
          });
          if (r.ok) oks.push(k);
          else if (r.status === 401 || r.status === 403) { if (r.status === 401) n401 += 1; falhas.push({ k, erro: 'sem permissão' }); }
          else if (r.status === 404) falhas.push({ k, erro: 'não encontrado' });
          else {
            const txt = (await r.text()).slice(0, 600);
            // 🧩 (2026-10-27) a recusa mais comum é de HIERARQUIA (o Jira só aceita pai um nível acima; sub-tarefa só com
            // pai no mesmo projeto) — dita em português. A classificação olha a MENSAGEM do Jira, não o nome do campo: toda
            // recusa do PUT vem em `errors.parent` (chave que o token da pessoa não enxerga, campo fora da tela…), e essas
            // precisam do texto real, não de "escolha outro nível".
            let msg = txt;
            try { const jj = JSON.parse(txt); msg = [...Object.values(jj.errors || {}), ...(jj.errorMessages || [])].join(' ') || txt; } catch (e) { /* texto puro */ }
            if (r.status === 400 && /hierarch|sub-?task|same project|mesmo projeto|subtarefa|n[ií]vel/i.test(msg)) {
              falhas.push({ k, erro: `o Jira não aceita ${paiKey} como pai de ${k}: tarefa/história fica sob um épico; sub-tarefa, sob uma história ou tarefa do MESMO projeto`, hierarquia: true });
            } else falhas.push({ k, erro: `Jira ${r.status}: ${String(msg).slice(0, 200)}` });
          }
        } catch (e) { falhas.push({ k, erro: String(e && e.message ? e.message : e).slice(0, 160) }); }
      };
      for (let i = 0; i < issues.length; i += 6) await Promise.all(issues.slice(i, i + 6).map(vincula));   // 6 por vez
      await mt;
      cacheClear('venc:');
      cacheClear('atividade:');
      cacheClear('epicos:');              // a lista de épicos/soltos muda com o vínculo
      if (n401 && !oks.length) return respostaTokenInvalido(res, 'Sem permissão — token inválido/expirado ou sem acesso ao projeto.');
      return json(res, 200, {
        ok: falhas.length === 0, ajustados: oks.length, oks, total: issues.length, paiKey,
        ...(falhas.length ? { falhas: falhas.slice(0, 10) } : {}),
      });
    }
    // ---- Modo anexar: sobe UM arquivo (base64) como anexo do ticket ----
    // Usado pelo Responder/Comentar do painel para anexar imagens/prints e
    // documentos. O upload sai no usuário da própria pessoa. Limite: 3 MB
    // por arquivo (o corpo JSON+base64 precisa caber no limite da Vercel).
    if (b.anexar) {
      const nome = String(b.nome || 'anexo').replace(/[\/\\]/g, '_').slice(0, 120) || 'anexo';
      const tipo = /^[\w.+-]+\/[\w.+-]+$/.test(String(b.tipo || '')) ? String(b.tipo) : 'application/octet-stream';
      const b64 = String(b.base64 || '').replace(/^data:[^;]*;base64,/, '');
      if (!b64) return json(res, 400, { erro: 'Arquivo vazio.' });
      let buf;
      try { buf = Buffer.from(b64, 'base64'); } catch (e) { return json(res, 400, { erro: 'Base64 inválido.' }); }
      if (!buf || !buf.length) return json(res, 400, { erro: 'Arquivo vazio.' });
      if (buf.length > 3 * 1024 * 1024) return json(res, 400, { erro: 'Arquivo grande demais (máx. 3 MB) — anexe pelo Jira.' });
      const fd = new FormData();
      fd.append('file', new Blob([buf], { type: tipo }), nome);
      const r = await comMarca(L, fetch(`${base}/rest/api/3/issue/${encodeURIComponent(issue)}/attachments`, {
        method: 'POST',
        headers: { Authorization: id.auth, Accept: 'application/json', 'X-Atlassian-Token': 'no-check' },
        body: fd,
      }));
      if (r.status === 401) return respostaTokenInvalido(res, 'Sem permissão para anexar neste chamado.');
      if (r.status === 403) return json(res, 200, { ok: false, erro: 'Sem permissão para anexar neste chamado.' });
      if (r.status === 404) return json(res, 200, { ok: false, erro: `Ticket ${issue} não encontrado.` });
      if (!r.ok) { const t = await r.text(); return json(res, 200, { ok: false, erro: `Jira ${r.status}: ${t.slice(0, 200)}` }); }
      const lista = await r.json().catch(() => []);
      const a0 = (Array.isArray(lista) && lista[0]) || {};
      cacheClear('atividade:');
      return json(res, 200, { ok: true, issue, id: String(a0.id || ''), nome: a0.filename || nome });
    }
    // ---- Modo reagendar: muda a data de vencimento (duedate) do ticket ----
    if (b.reagendar) {
      let duedate = null;                               // null limpa a data
      const raw = b.duedate == null ? '' : String(b.duedate).trim();
      if (raw) {
        if (!RE_DATA.test(raw)) return json(res, 400, { erro: 'Data inválida.' });
        duedate = raw;
      }
      const r = await comMarca(L, fetch(`${base}/rest/api/3/issue/${encodeURIComponent(issue)}`, {
        method: 'PUT', headers, body: JSON.stringify({ fields: { duedate } }),
      }));
      if (r.status === 401) return respostaTokenInvalido(res, 'Sem permissão para alterar este ticket.');
      if (r.status === 403) {
        return json(res, 200, { ok: false, erro: 'Sem permissão para alterar este ticket.' });
      }
      if (r.status === 404) return json(res, 200, { ok: false, erro: `Ticket ${issue} não encontrado.` });
      if (!r.ok) {                                      // sucesso = 204 No Content
        const t = await r.text();
        return json(res, 200, { ok: false, erro: `Jira ${r.status}: ${t.slice(0, 300)}` });
      }
      cacheClear('venc:');
      cacheClear('atividade:');
      return json(res, 200, { ok: true, issue, duedate });
    }

    // ---- Modo bloqueio (🚧, 2026-11-19): um evento de bloqueio (abrir/atualizar/resolver/reabrir) no ticket ----
    // Monta o comentário marcado, reconcilia a label `bloqueio-aberto` e o flag de impedimento e avisa quem precisa agir (Teams DM + push).
    // Cada função da Vercel tem o seu cache: o do /api/vencimentos NÃO é limpo daqui — a tela relê com nocache=1.
    if (b.bloqueio && typeof b.bloqueio === 'object') {
      const { acao, ...dados } = b.bloqueio;
      const r = await comMarca(L, bqEscreve({ issue, acao, dados, headers, base, ehInterno: () => ehNotaInterna(issue, headers, base),
        painel: `https://${(req.headers && req.headers.host) || 'jirainsight.vercel.app'}` }));
      cacheClear('venc:');
      cacheClear('atividade:');
      const { http, tokenInvalido, ...corpo } = r;
      if (tokenInvalido) return respostaTokenInvalido(res, corpo.erro);
      return json(res, http || 200, corpo);
    }

    // ---- Modo triagem (🧟 R319): motivo do ticket parado ou encerramento pela fila. Tudo mora em api/_lib/triagem.js ----
    if (b.triagem && typeof b.triagem === 'object' && !Array.isArray(b.triagem)) {
      const { acao, ...dados } = b.triagem;
      const p = trgEscreve({ issue, acao, dados, headers, base, interno: (proj) => internoDaTriagem(proj, headers, base), autoriza: (proj) => autorizaLote(req, b, proj) });
      const r = acao === 'conferir' ? await p : await comMarca(L, p);   // conferir só lê: não invalida o cache de ninguém
      if (acao !== 'conferir') { cacheClear('venc:'); cacheClear('atividade:'); }
      const { http, tokenInvalido, ...corpo } = r;
      if (tokenInvalido) return respostaTokenInvalido(res, corpo.erro);
      return json(res, http || 200, corpo);
    }

    // ---- Modo comentar: adiciona um comentário ao chamado ----
    if (b.comentar) {
      const texto = String(b.texto || '').trim();
      if (!texto) return json(res, 400, { erro: 'Comentário vazio.' });
      if (texto.length > 30000) return json(res, 400, { erro: 'Comentário longo demais.' });
      const corpo = adf(texto);
      // Menções opcionais: marca uma OU VÁRIAS pessoas (@) no início do comentário —
      // o Jira notifica cada uma. Aceita string (compat) ou array de accountIds.
      // Cap 30: comporta "marcar o time" inteiro do painel Apontar.
      const menIds = (Array.isArray(b.mencionar) ? b.mencionar : (b.mencionar ? [b.mencionar] : []))
        .map((x) => String(x || '').trim()).filter((x) => /^[\w:-]{5,128}$/.test(x)).slice(0, 30);
      if (menIds.length && corpo.content) {
        const linha = [];
        menIds.forEach((id, i) => {
          linha.push({ type: 'mention', attrs: { id } });
          linha.push({ type: 'text', text: i < menIds.length - 1 ? ' ' : ' —' });
        });
        corpo.content.unshift({ type: 'paragraph', content: linha });
      }
      // Reprogramação em projeto AMS (Dexterity - AMS / Parceria - AMS): o comentário
      // entra como NOTA INTERNA do JSM. A categoria do projeto é resolvida (e cacheada)
      // pela chave do ticket; em projetos que não são JSM a propriedade é inócua.
      let interno = false;
      if (b.reprogramacao || b.interno) interno = await ehNotaInterna(issue, headers, base);
      const payload = { body: corpo };
      if (interno) payload.properties = [{ key: 'sd.public.comment', value: { internal: true } }];
      const r = await comMarca(L, fetch(`${base}/rest/api/3/issue/${encodeURIComponent(issue)}/comment`, {
        method: 'POST', headers, body: JSON.stringify(payload),
      }));
      if (r.status === 401) return respostaTokenInvalido(res, 'Sem permissão para comentar neste chamado.');
      if (r.status === 403) return json(res, 200, { ok: false, erro: 'Sem permissão para comentar neste chamado.' });
      if (r.status === 404) return json(res, 200, { ok: false, erro: `Ticket ${issue} não encontrado.` });
      if (!r.ok) { const t = await r.text(); return json(res, 200, { ok: false, erro: `Jira ${r.status}: ${t.slice(0, 300)}` }); }
      cacheClear('atividade:');
      cacheClear('venc:');                // a ficha do ticket (comentários) e as menções mudaram
      return json(res, 200, { ok: true, issue, ...(interno ? { interno: true } : {}) });
    }

    // ---- Modo excluir: apaga o ticket (IRREVERSÍVEL; exige a permissão "Excluir itens") ----
    if (b.excluir) {
      // excluir o ticket apaga também os apontamentos dele: marca `horas` além de `listas`
      const r = await comMarca(HL, fetch(`${base}/rest/api/3/issue/${encodeURIComponent(issue)}?deleteSubtasks=true`, {
        method: 'DELETE', headers,
      }));
      if (r.status === 401) return respostaTokenInvalido(res, 'Sem permissão para excluir este ticket (precisa de "Excluir itens" no projeto).');
      if (r.status === 403) return json(res, 200, { ok: false, erro: 'Sem permissão para excluir este ticket (precisa de "Excluir itens" no projeto).' });
      if (r.status === 404) return json(res, 200, { ok: false, erro: `Ticket ${issue} não encontrado.` });
      if (r.status !== 204) { const t = await r.text(); return json(res, 200, { ok: false, erro: `Jira ${r.status}: ${t.slice(0, 300)}` }); }
      cacheClear('venc:');
      cacheClear('atividade:');
      return json(res, 200, { ok: true, issue, excluido: true });
    }

    // ---- Modo atribuir: transfere o responsável (assignee) do chamado ----
    if (b.atribuir) {
      const accountId = String(b.accountId || '').trim();
      const r = await comMarca(L, fetch(`${base}/rest/api/3/issue/${encodeURIComponent(issue)}/assignee`, {
        method: 'PUT', headers, body: JSON.stringify({ accountId: accountId || null }),   // null = sem responsável
      }));
      if (r.status === 401) return respostaTokenInvalido(res, 'Sem permissão para transferir este chamado.');
      if (r.status === 403) return json(res, 200, { ok: false, erro: 'Sem permissão para transferir este chamado.' });
      if (r.status === 404) return json(res, 200, { ok: false, erro: `Ticket ${issue} não encontrado.` });
      if (r.status === 400) { const t = await r.text(); return json(res, 200, { ok: false, erro: `Não foi possível atribuir (a pessoa pode não ter acesso ao projeto). ${t.slice(0, 160)}` }); }
      if (!r.ok) { const t = await r.text(); return json(res, 200, { ok: false, erro: `Jira ${r.status}: ${t.slice(0, 300)}` }); }
      cacheClear('venc:');
      cacheClear('atividade:');
      return json(res, 200, { ok: true, issue, accountId });
    }

    const url = `${base}/rest/api/3/issue/${encodeURIComponent(issue)}/transitions`;

    // ---- Modo listagem: quais movimentos o workflow permite para ESTE usuário ----
    if (b.listar) {
      // O status ATUAL vai junto (JI-153, 2026-10-23): o painel só conclui o ticket da reunião quando ele ainda
      // está em "📆 Reunião Agendada" — e o /transitions do Jira não diz de onde o ticket está saindo.
      const [r, ri] = await Promise.all([
        fetch(url, { headers }),
        fetch(`${base}/rest/api/3/issue/${encodeURIComponent(issue)}?fields=status`, { headers }).catch(() => null),
      ]);
      if (r.status === 401) return respostaTokenInvalido(res, 'Sem permissão — token inválido/expirado ou sem acesso ao projeto.');
      if (r.status === 403) {
        return json(res, 200, { ok: false, erro: 'Sem permissão — token inválido/expirado ou sem acesso ao projeto.' });
      }
      if (r.status === 404) return json(res, 200, { ok: false, erro: `Ticket ${issue} não encontrado.` });
      if (!r.ok) {
        const t = await r.text();
        return json(res, 200, { ok: false, erro: `Jira ${r.status}: ${t.slice(0, 300)}` });
      }
      const data = await r.json();
      const transicoes = (data.transitions || []).map((t) => ({
        id: t.id,
        nome: t.name || '',
        para: (t.to && t.to.name) || '',
        categoria: (t.to && t.to.statusCategory && t.to.statusCategory.key) || '',  // new|indeterminate|done
      }));
      let status = null;   // falha ao ler o status não derruba a lista — o cliente trata "sem status" como "não mexe"
      try {
        if (ri && ri.ok) { const s = ((await ri.json()).fields || {}).status; if (s) status = { nome: s.name || '', categoria: (s.statusCategory && s.statusCategory.key) || '' }; }
      } catch (e) { status = null; }
      return json(res, 200, { ok: true, issue, transicoes, status });
    }

    // ---- Modo execução ----
    const transitionId = String(b.transitionId || '').trim();
    if (!/^\d+$/.test(transitionId)) return json(res, 400, { erro: 'Transição inválida.' });
    const r = await comMarca(L, fetch(url, {
      method: 'POST', headers, body: JSON.stringify({ transition: { id: transitionId } }),
    }));
    if (r.status === 401) return respostaTokenInvalido(res, 'Sem permissão para mover este ticket.');
    if (r.status === 403) {
      return json(res, 200, { ok: false, erro: 'Sem permissão para mover este ticket.' });
    }
    if (r.status === 404) return json(res, 200, { ok: false, erro: `Ticket ${issue} não encontrado.` });
    if (!r.ok) {                                    // sucesso = 204 No Content (r.ok cobre)
      const t = await r.text();
      return json(res, 200, { ok: false, erro: `Jira ${r.status}: ${t.slice(0, 300)}` });
    }

    // O status mudou: derruba caches desta instância (lista de vencimentos e atividade).
    cacheClear('venc:');
    cacheClear('atividade:');
    // O status RESULTANTE vai na resposta (2026-11-23, "fecho um ticket e ele continua aberto na ferramenta"): é por
    // `status.categoria` que o painel sabe, num lugar só, que o ticket saiu dos abertos (done) ou voltou — o cache de
    // /api/vencimentos mora em OUTRA função e não é limpo por este cacheClear. Falha da leitura não derruba a
    // transição (que já aconteceu): a resposta só sai sem `status`.
    // S2 (2026-11-28): o painel que listou as transições DESTE ticket sabe para onde a escolhida vai → manda `destino` e o servidor
    // não faz a 2ª ida ao Jira só para reler o status. `presumido:true` diz que é o destino da transição, não a leitura.
    const dest = destinoValido(b.destino);
    if (dest) return json(res, 200, { ok: true, issue, status: { nome: dest.nome, categoria: dest.categoria, presumido: true } });
    let status = null;
    try {
      const ri = await fetch(`${base}/rest/api/3/issue/${encodeURIComponent(issue)}?fields=status`, { headers });
      if (ri.ok) { const st = ((await ri.json()).fields || {}).status; if (st) status = { nome: st.name || '', categoria: (st.statusCategory && st.statusCategory.key) || '' }; }
    } catch (e) { status = null; }
    return json(res, 200, status ? { ok: true, issue, status } : { ok: true, issue });
  } catch (err) {
    return json(res, 500, { erro: String(err && err.message ? err.message : err) });
  }
}
