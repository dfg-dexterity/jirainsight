// GET /api/vencimentos?ate=YYYY-MM-DD[&nocache=1]
// Lista os chamados ABERTOS (statusCategory != Done) com data de vencimento até a
// data pedida, com as horas já apontadas em cada um (timespent do Jira). Alimenta a
// tela "Apontar" — apontamento rápido dos tickets vencendo/vencidos.
// GET /api/vencimentos?statusrep=KEY[&excl=tipo,tipo][&nocache=1] -> 📋 status report do projeto (abertos até o domingo
// da próxima semana + bugs abertos, com o último comentário e o último comentário com o marcador do status report;
// `excl` = tipos de item que não entram no relatório).
// GET /api/vencimentos?bloqueios=1[&resolvidos=1][&nocache=1] -> 🚧 tickets com bloqueio aberto (ou os desbloqueados nos últimos 30 dias): comentários marcados
// + flag de impedimento + label `bloqueio-aberto` (formato e regras em api/_lib/bloqueios.js). Cache de 3 min; erro do Jira = 502 sem cache.
// GET /api/vencimentos?triagem=1[&dias=30|90|180][&projetos=A,B][&nocache=1] -> 🧟 fila de triagem dos tickets parados (R319; formato e regras em
// api/_lib/triagem.js). Cache de 3 min; falha = erro sem cache, nunca lista pela metade. A lista principal e o ?analytics=1 ganham `tg` {m,rev,vencida}
// só nos tickets com rótulo de triagem.
import {
  cacheGet, cacheSetTTL, cacheClear, jiraSearchAll, jiraBase, jiraAuthHeader, json, configCompartilhada,
} from './_lib/util.js';
import { medeResposta, cacheLe, cacheGrava, cacheOuCalcula, ctlDaRota, cacheValeDepoisDaMarca, MARCA_FOLGA } from './_lib/marcas.js';
import { dentroDoOrcamento, erroHttp } from './_lib/rede.js';

import { bqLista, bqEstado, bqComentarios, bqCampoFlag, bqNoIdx, bqFlagLigado } from './_lib/bloqueios.js';
import { trgLe, trgDias, trgDaLista, trgLeituraDuvidosa } from './_lib/triagem.js';

const RE_DATA = /^\d{4}-\d{2}-\d{2}$/;

// 🧩 Cadeia de pais (2026-10-27, a pedido do usuário: "melhore a visualização dos tickets que possuem pai, inclusive
// quando possui mais de um nível"): mapa {CHAVE: {r, t, ic, n, st, pai}} com TODOS os ancestrais dos tickets pedidos,
// até 4 níveis acima (sub-tarefa › história › épico › iniciativa). O 1º nível sai do próprio campo `parent` (o Jira já
// manda resumo, tipo e status do pai, mas não o pai DELE); os de cima saem de buscas `id in (…)` em lote, uma por nível.
// `pai: null` = não deu para saber (a busca falhou ou o teto de níveis acabou) — o cartão para ali, sem inventar.
// Falha numa busca NUNCA derruba a lista: a cadeia só fica mais curta.
const nivelDe = (it) => {
  const n = it && it.hierarchyLevel;
  if (typeof n === 'number') return n;
  return it && it.subtask ? -1 : 0;
};
const nodoPai = (f) => ({
  r: f.summary || '',
  t: (f.issuetype && f.issuetype.name) || '',
  ic: (f.issuetype && f.issuetype.iconUrl) || '',
  n: nivelDe(f.issuetype),
  st: (f.status && f.status.name) || '',
  pai: null,
});
export async function resolvePais(issues, maxRodadas = 3) {
  const pais = {};
  const daLista = new Map((issues || []).map((it) => [it.key, it]));
  let fila = [];                                    // ids a conferir no Jira (o pai DELES ainda é desconhecido)
  const anota = (par) => {
    if (!par || !par.key || pais[par.key]) return;
    const li = daLista.get(par.key);
    if (li) {                                       // o pai também está na lista: já sabemos o pai dele
      const f = li.fields || {};
      pais[par.key] = { ...nodoPai(f), pai: (f.parent && f.parent.key) || '' };
      if (f.parent) anota(f.parent);
      return;
    }
    pais[par.key] = nodoPai(par.fields || {});
    if (par.id) fila.push(String(par.id));
  };
  for (const it of issues || []) anota((it.fields || {}).parent);
  // A JQL `id in (…)` recusa o lote INTEIRO quando um id não pode ser lido (épico com segurança, projeto que a conta de
  // serviço não enxerga, pai apagado no meio). Então o lote que falha é partido ao meio até isolar o id ruim — só ELE
  // fica sem o pai de cima; os outros seguem. Teto de buscas por chamada, para um Jira fora do ar não virar uma enxurrada.
  let orcamento = 40;
  const busca = async (ids) => {
    if (!ids.length || orcamento <= 0) return [];
    orcamento -= 1;
    try {
      const { issues: achados } = await jiraSearchAll({
        jql: `id in (${ids.join(',')})`,
        fields: ['summary', 'issuetype', 'status', 'parent'],
        pageSize: 100,
        maxPages: 2,
      });
      return achados;
    } catch (e) {
      if (ids.length === 1) return [];              // o id que não dá para ler: pai fica null (o cartão para ali)
      const meio = Math.ceil(ids.length / 2);
      return [...(await busca(ids.slice(0, meio))), ...(await busca(ids.slice(meio)))];
    }
  };
  for (let rodada = 0; rodada < maxRodadas && fila.length; rodada += 1) {
    const ids = [...new Set(fila)]; fila = [];
    for (let i = 0; i < ids.length; i += 100) {
      for (const a of await busca(ids.slice(i, i + 100))) {
        const f = a.fields || {};
        pais[a.key] = { ...nodoPai(f), pai: (f.parent && f.parent.key) || '' };
        if (f.parent) anota(f.parent);
      }
    }
  }
  return pais;
}

function hojeSP() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}

// GET /api/vencimentos?semHoras=1[&dias=30] — chamados CONCLUÍDOS (statusCategory =
// Done) sem NENHUMA hora apontada (timespent vazio/0) no período. Alimenta a categoria
// "Concluído sem horas" da Central de Alertas: fechou o ticket sem registrar o trabalho.
// Fora da conta (mas contados em meta.ignorados): agrupadores (História/Épico — as horas
// ficam nas subtarefas) e resoluções de descarte (cancelado/duplicado/rejeitado).
async function concluidosSemHoras(q, res, ctx) {
  const dias = Math.min(90, Math.max(7, Number(q.dias) || 30));
  const ck = `venc:semhoras:${dias}`;
  {
    const cached = await cacheLe(ctx, ck, q.nocache === '1');
    if (cached) return json(res, 200, cached);
  }
  const { issues, truncado } = await jiraSearchAll({
    jql: `statusCategory = Done AND (timespent IS EMPTY OR timespent = 0) AND resolved >= -${dias}d ORDER BY resolved DESC`,
    fields: ['summary', 'issuetype', 'assignee', 'resolution', 'resolutiondate', 'project', 'status'],
    pageSize: 100,
    maxPages: 3,
  });
  const RE_AGRUP = /hist[óo]ria|story|épico|epic/i;
  const RE_DESCARTE = /cancel|duplic|won'?t|descart|rejeit|obsolet/i;
  let agrupadores = 0; let descartados = 0;
  const tickets = [];
  for (const it of issues) {
    const f = it.fields || {};
    const tipo = (f.issuetype && f.issuetype.name) || '';
    const resol = (f.resolution && f.resolution.name) || '';
    if (RE_AGRUP.test(tipo)) { agrupadores += 1; continue; }
    if (RE_DESCARTE.test(resol)) { descartados += 1; continue; }
    const ass = f.assignee || {};
    tickets.push({
      k: it.key,
      resumo: f.summary || '',
      p: (f.project && f.project.key) || String(it.key).split('-')[0],
      t: tipo,
      tIcon: (f.issuetype && f.issuetype.iconUrl) || '',
      status: (f.status && f.status.name) || '',
      resp: ass.displayName || '',
      respId: ass.accountId || '',
      resol,
      resolvido: String(f.resolutiondate || '').slice(0, 10),
    });
  }
  const payload = {
    meta: { dias, hoje: hojeSP(), total: tickets.length, truncado, ignorados: { agrupadores, descartados } },
    tickets,
  };
  return json(res, 200, await cacheGrava(ctx, ck, payload, 5));
}

// ---------------------------------------------------------------------------
// GET /api/vencimentos?reuniao=1 — base do painel 🎯 Prioridades do time.
// Duas buscas na conta de serviço:
//   prioridades — tickets abertos com a label `prioridade-semana` (a SELEÇÃO das
//                 prioridades vive no Jira; o painel só lê e trava a exibição em 5);
//   decisoes    — tickets abertos "aguardando decisão": status de espera (lista
//                 configurável em cfg.reuniao.statusDecisao) OU label `aguardando-decisao`
//                 (cobre os workflows sem esses status).
const STATUS_DECISAO_PADRAO = [
  'Proposta de Solução', 'Aguardando Aprovação do Cliente', 'Aguardando Validação',
  'Em Validação', '📆 Reunião Agendada',
];
async function baseReuniao(q, res, ctx) {
  const ck = 'venc:reuniao';
  {
    const cached = await cacheLe(ctx, ck, q.nocache === '1');
    if (cached) return json(res, 200, cached);
  }
  let statusDec = STATUS_DECISAO_PADRAO;
  try {
    const cfg = await configCompartilhada({});
    const lista = cfg && cfg.reuniao && Array.isArray(cfg.reuniao.statusDecisao) ? cfg.reuniao.statusDecisao : [];
    if (lista.length) statusDec = lista;
  } catch (e) { /* sem config → lista padrão */ }
  const CAMPOS = ['summary', 'issuetype', 'status', 'duedate', 'assignee', 'priority', 'labels', 'project', 'updated'];
  const projetos = {};
  const mapa = (it) => {
    const f = it.fields || {};
    const pk = (f.project && f.project.key) || String(it.key).split('-')[0];
    if (f.project && !projetos[pk]) {
      projetos[pk] = {
        nome: f.project.name || pk,
        categoria: (f.project.projectCategory && f.project.projectCategory.name) || '',
      };
    }
    const ass = f.assignee || {};
    return {
      k: it.key,
      resumo: f.summary || '',
      p: pk,
      t: (f.issuetype && f.issuetype.name) || '',
      status: (f.status && f.status.name) || '',
      venc: String(f.duedate || '').slice(0, 10),
      resp: ass.displayName || '',
      respId: ass.accountId || '',
      prio: (f.priority && f.priority.name) || '',
      prioIcon: (f.priority && f.priority.iconUrl) || '',
      labels: Array.isArray(f.labels) ? f.labels : [],
      atualizado: String(f.updated || '').slice(0, 10),
    };
  };
  const jqlStatus = statusDec.map((s) => `"${String(s).replace(/"/g, '\\"')}"`).join(', ');
  const [rp, rd] = await Promise.all([
    jiraSearchAll({
      jql: 'labels = "prioridade-semana" AND statusCategory != Done ORDER BY priority DESC, duedate ASC, updated DESC',
      fields: CAMPOS, pageSize: 50, maxPages: 1,
    }),
    jiraSearchAll({
      jql: `(status IN (${jqlStatus}) OR labels = "aguardando-decisao") AND statusCategory != Done ORDER BY updated ASC`,
      fields: CAMPOS, pageSize: 50, maxPages: 1,
    }),
  ]);
  const payload = {
    meta: { hoje: hojeSP(), geradoEm: new Date().toISOString(), statusDecisao: statusDec },
    projetos,
    prioridades: (rp.issues || []).map(mapa),
    decisoes: (rd.issues || []).map(mapa),
  };
  return json(res, 200, await cacheGrava(ctx, ck, payload, 2));
}

// ---------------------------------------------------------------------------
// GET /api/vencimentos?analytics=1[&dias=30][&projetos=A,B] — BASE DE DADOS do módulo 📈 Analytics
// (e da 🧭 Pendências do projeto, que passa `projetos` para ler só os do gerente).
// Devolve três conjuntos brutos (as regras/checks rodam no front, numa passada):
//   abertos     — todos os chamados não concluídos, com descrição (tamanho), estimativa,
//                 pai/épico, prioridade, datas (criação/vencimento/início) e labels;
//   concluidos  — resolvidos no período, com horas e nº de anexos (evidência);
//   reabertos   — resolution preenchida em status NÃO concluído (proxy de reaberto).
// ---------------------------------------------------------------------------
function adfTexto(node) {
  if (!node || typeof node !== 'object') return '';
  if (node.type === 'text') return node.text || '';
  const filhos = (node.content || []).map(adfTexto).join('');
  return node.type === 'paragraph' || node.type === 'heading' ? `${filhos} ` : filhos;
}
// Campo "Start date"/"Data de início" (se existir na instância) — usado pelo
// Analytics (datas incoerentes) e pelo detalhe do ticket.
// O catálogo de campos do Jira não muda no dia a dia, e esta função rodava a CADA ficha de ticket
// (?detalhe=) — um GET /field inteiro na frente de cada abertura. Com a 🎫 busca de tickets a ficha
// virou caminho quente, então o id fica guardado por 6 h (2026-09-15).
// A chave fica FORA do prefixo "venc:" de propósito: todo apontamento/criação chama
// cacheClear('venc:') (api/apontar.js, api/criar.js…) e levaria junto este cache, que não
// tem nada a ver com os dados do ticket — é só o id de um campo da instância.
async function descobreCampoInicio() {
  const ck = 'campo:inicio';
  const guardado = cacheGet(ck);
  if (guardado !== null && guardado !== undefined) return guardado;
  try {
    const rf = await fetch(`${jiraBase()}/rest/api/3/field`, {
      headers: { Authorization: jiraAuthHeader(), Accept: 'application/json' },
    });
    if (!rf.ok) return '';
    const campos = await rf.json();
    const c = (Array.isArray(campos) ? campos : []).find((x) => /^(start date|data de in[íi]cio)$/i.test(x.name || ''));
    return cacheSetTTL(ck, (c && c.id) || '', 360);
  } catch (e) { return ''; }
}

// Os chamados ABERTOS na forma que o Analytics (e agora o 📊 relatório semanal, em
// api/_lib/semanal.js) consomem — uma única definição de "aberto" para as duas leituras,
// com o mesmo teto de páginas (→ `truncado`). `projetos` restringe a JQL (`project in (…)`).
const RE_PROJ_V = /^[A-Za-z][A-Za-z0-9_]*$/;
function filtroProjetosJql(projetos) {
  const lista = [...new Set((projetos || []).map((p) => String(p || '').trim().toUpperCase()).filter((p) => RE_PROJ_V.test(p)))];
  // Chaves entre aspas (`project in ("ACME", "BETA")`): uma chave igual a palavra reservada da JQL (AND, OR…) vira
  // "projeto inexistente" no Jira, não JQL inválida. A regex já não deixa passar aspas.
  return lista.length ? `project in (${lista.map((p) => `"${p}"`).join(', ')}) AND ` : '';
}
// `ordem`: 'desc' (padrão, o Analytics quer os recém-mexidos) ou 'asc' — os PARADOS primeiro, que é
// o que o relatório semanal precisa quando o teto de páginas corta a lista.
// `ctl` (opcional) = orçamento e medidor da rota (api/_lib/rede.js).
export async function buscaAbertos({ projetos, inicioId, maxPages, ordem, ctl } = {}) {
  const fieldsA = ['summary', 'duedate', 'assignee', 'status', 'project', 'issuetype', 'priority',
    'timespent', 'updated', 'created', 'timeoriginalestimate', 'parent', 'labels', 'description'];
  if (inicioId) fieldsA.push(inicioId);
  const rA = await jiraSearchAll({
    jql: `${filtroProjetosJql(projetos)}statusCategory != Done ORDER BY updated ${ordem === 'asc' ? 'ASC' : 'DESC'}`,
    fields: fieldsA, pageSize: 100, maxPages: maxPages || 8, ctl,
  });
  const hoje = hojeSP();
  const abertos = rA.issues.map((it) => {
    const f = it.fields || {};
    const ass = f.assignee || {};
    const tg = trgDaLista(f.labels, hoje);     // 🧟 antes do corte dos rótulos, logo abaixo
    return {
      k: it.key,
      resumo: f.summary || '',
      p: (f.project && f.project.key) || String(it.key).split('-')[0],
      t: (f.issuetype && f.issuetype.name) || '',
      sub: !!(f.issuetype && f.issuetype.subtask),
      status: (f.status && f.status.name) || '',
      statCat: (f.status && f.status.statusCategory && f.status.statusCategory.key) || '',  // new|indeterminate
      venc: f.duedate || '',
      respId: ass.accountId || '',
      resp: ass.displayName || '',
      prio: (f.priority && f.priority.name) || '',
      seg: Number(f.timespent || 0),
      est: Number(f.timeoriginalestimate || 0),
      up: f.updated || '',
      criado: String(f.created || '').slice(0, 10),
      descLen: adfTexto(f.description).replace(/\s+/g, ' ').trim().length,
      labels: (f.labels || []).slice(0, 10),
      pai: (f.parent && f.parent.key) || '',
      inicio: inicioId ? String(f[inicioId] || '').slice(0, 10) : '',
      ...(tg ? { tg } : {}),
    };
  });
  return { abertos, truncado: !!rA.truncado };
}

async function baseAnalytics(q, res, ctx) {
  const dias = Math.min(90, Math.max(7, Number(q.dias) || 30));
  // &projetos=A,B — recorte por projeto (a 🧭 Pendências do projeto lê só os do gerente).
  // Entra na chave do cache e nas três buscas; a resposta tem a mesma forma de sempre.
  const projBruto = String(q.projetos || '').trim();
  const projetos = projBruto.split(',').map((p) => p.trim().toUpperCase()).filter((p) => RE_PROJ_V.test(p)).sort();
  // Pediu projetos e nenhuma chave passou na validação → 400. Sem isto o filtro sumia e a resposta era a base
  // INTEIRA (8 páginas do Jira) por engano — nunca cair na busca completa por causa de uma chave malformada.
  if (projBruto && !projetos.length) return json(res, 400, { erro: 'projetos: nenhuma chave válida (ex.: ACME,BETA).' });
  const ck = `venc:analytics:${dias}:${projetos.join(',')}`;
  const payload = await cacheOuCalcula(ctx, ck, q.nocache === '1', async () => {
    const { orc, med } = ctlDaRota(ctx, 'ROTA_ORCAMENTO_MS', 50000);   // abaixo dos 60 s da função (vercel.json)
    // As três buscas saem juntas. Falhou uma, a leitura inteira falha (nada pela metade no cache) e as outras não pedem mais páginas.
    let parou = false;
    const ctl = { med, orc: { ...orc, resta: () => (parou ? 0 : orc.resta()) } };
    const projJql = filtroProjetosJql(projetos);
    const leAbertos = async () => {
      const inicioId = await dentroDoOrcamento(descobreCampoInicio(), orc);
      return { inicioId, ...(await buscaAbertos({ projetos, inicioId, ctl })) };
    };
    let rA; let rC; let rR;
    try {
      [rA, rC, rR] = await Promise.all([
        leAbertos(),
        jiraSearchAll({
          jql: `${projJql}statusCategory = Done AND resolved >= -${dias}d ORDER BY resolved DESC`,
          fields: ['summary', 'issuetype', 'assignee', 'resolution', 'resolutiondate', 'project', 'timespent', 'attachment'],
          pageSize: 100, maxPages: 3, ctl,
        }),
        jiraSearchAll({
          jql: `${projJql}statusCategory != Done AND resolution IS NOT EMPTY ORDER BY updated DESC`,
          fields: ['summary', 'status', 'assignee', 'project', 'resolution'],
          pageSize: 100, maxPages: 1, ctl,
        }),
      ]);
    } catch (e) { parou = true; throw e; }

    const concluidos = rC.issues.map((it) => {
      const f = it.fields || {};
      const ass = f.assignee || {};
      return {
        k: it.key,
        resumo: f.summary || '',
        p: (f.project && f.project.key) || String(it.key).split('-')[0],
        t: (f.issuetype && f.issuetype.name) || '',
        sub: !!(f.issuetype && f.issuetype.subtask),
        resp: ass.displayName || '',
        respId: ass.accountId || '',
        resol: (f.resolution && f.resolution.name) || '',
        resolvido: String(f.resolutiondate || '').slice(0, 10),
        seg: Number(f.timespent || 0),
        anexos: Array.isArray(f.attachment) ? f.attachment.length : 0,
      };
    });
    const reabertos = rR.issues.map((it) => {
      const f = it.fields || {};
      return {
        k: it.key,
        resumo: f.summary || '',
        p: (f.project && f.project.key) || String(it.key).split('-')[0],
        status: (f.status && f.status.name) || '',
        resp: (f.assignee && f.assignee.displayName) || '',
        resol: (f.resolution && f.resolution.name) || '',
      };
    });

    return {
      meta: {
        dias, hoje: hojeSP(), geradoEm: new Date().toISOString(), temInicio: !!rA.inicioId,
        truncado: { abertos: rA.truncado, concluidos: !!rC.truncado, reabertos: !!rR.truncado },
      },
      abertos: rA.abertos, concluidos, reabertos,
    };
  }, 5);
  return json(res, 200, payload);
}

// ---------------------------------------------------------------------------
// GET /api/vencimentos?detalhe=KEY — FICHA COMPLETA de um ticket (conta de
// serviço, leitura): descrição em texto, comentários recentes, anexos,
// worklogs (por pessoa + últimos), datas, épico/pai, labels, prioridade.
// Alimenta o modal "🔍 detalhes" do Analytics/Gestão — a pessoa não precisa
// abrir o Jira para entender o chamado.
// ---------------------------------------------------------------------------
const RE_ISSUE_V = /^[A-Za-z][A-Za-z0-9_]*-\d+$/;
async function detalheTicket(q, res, ctx) {
  const k = String(q.detalhe || '').trim().toUpperCase();
  if (!RE_ISSUE_V.test(k)) return json(res, 400, { erro: 'Ticket inválido.' });
  const ck = `venc:detalhe:${k}`;
  {
    const cached = await cacheLe(ctx, ck, q.nocache === '1');
    if (cached) return json(res, 200, cached);
  }
  const base = jiraBase();
  const headers = { Authorization: jiraAuthHeader(), Accept: 'application/json' };
  const inicioId = await descobreCampoInicio();
  const fields = ['summary', 'description', 'status', 'issuetype', 'priority', 'assignee', 'reporter',
    'created', 'updated', 'duedate', 'resolutiondate', 'resolution', 'labels', 'parent', 'project',
    'timespent', 'timeoriginalestimate', 'attachment', 'comment'];
  if (inicioId) fields.push(inicioId);
  let cfBq = ''; try { cfBq = await bqCampoFlag(); } catch (e) { cfBq = ''; }
  if (cfBq) fields.push(cfBq);
  const r = await fetch(`${base}/rest/api/3/issue/${encodeURIComponent(k)}?fields=${fields.join(',')}`, { headers });
  if (r.status === 404) return json(res, 404, { erro: `Ticket ${k} não encontrado.` });
  if (!r.ok) { const t = await r.text(); return json(res, 500, { erro: `Jira ${r.status}: ${t.slice(0, 200)}` }); }
  const d = await r.json();
  const f = d.fields || {};
  const pessoa = (u) => (u && u.displayName) || '';
  const dia = (iso) => String(iso || '').slice(0, 10);

  const comAll = (f.comment && f.comment.comments) || [];
  const comentarios = comAll.slice(-6).map((c) => ({
    por: pessoa(c.author), quando: dia(c.created),
    texto: adfTexto(c.body).replace(/\s+/g, ' ').trim().slice(0, 600),
  })).reverse();

  const anexos = (Array.isArray(f.attachment) ? f.attachment : []).slice(0, 20).map((a) => ({
    nome: a.filename || '', kb: Math.round((Number(a.size) || 0) / 1024), quando: dia(a.created), por: pessoa(a.author),
  }));

  // Worklogs: totais por pessoa + últimos lançamentos.
  let porPessoa = []; let ultimos = []; let totalSeg = 0;
  try {
    const rw = await fetch(`${base}/rest/api/3/issue/${encodeURIComponent(k)}/worklog?maxResults=100`, { headers });
    if (rw.ok) {
      const wl = ((await rw.json()).worklogs) || [];
      const acc = {};
      wl.forEach((w) => {
        const nome = pessoa(w.author) || '—'; const s = Number(w.timeSpentSeconds) || 0;
        acc[nome] = (acc[nome] || 0) + s; totalSeg += s;
      });
      porPessoa = Object.entries(acc).map(([nome, seg]) => ({ nome, seg })).sort((a, b) => b.seg - a.seg);
      ultimos = wl.slice(-5).map((w) => ({
        por: pessoa(w.author), dia: dia(w.started), seg: Number(w.timeSpentSeconds) || 0,
        coment: adfTexto(w.comment).replace(/\s+/g, ' ').trim().slice(0, 160),
      })).reverse();
    }
  } catch (e) { /* worklogs indisponíveis: a ficha segue sem eles */ }

  const payload = {
    k: d.key, resumo: f.summary || '',
    desc: adfTexto(f.description).trim().slice(0, 5000),
    t: (f.issuetype && f.issuetype.name) || '', tIcon: (f.issuetype && f.issuetype.iconUrl) || '',
    status: (f.status && f.status.name) || '',
    statCat: (f.status && f.status.statusCategory && f.status.statusCategory.key) || '',
    prio: (f.priority && f.priority.name) || '', prioIcon: (f.priority && f.priority.iconUrl) || '',
    p: (f.project && f.project.key) || '', pNome: (f.project && f.project.name) || '',
    pai: (f.parent && f.parent.key) || '', paiResumo: (f.parent && f.parent.fields && f.parent.fields.summary) || '',
    n: nivelDe(f.issuetype), sub: !!(f.issuetype && f.issuetype.subtask),
    pais: await resolvePais([{ key: d.key, fields: f }]),   // 🧩 cadeia inteira (os 🕑 recentes fora da lista mostram o caminho também)
    labels: (f.labels || []).slice(0, 15),
    resp: pessoa(f.assignee), respId: (f.assignee && f.assignee.accountId) || '', relator: pessoa(f.reporter),
    criado: dia(f.created), atualizado: dia(f.updated), venc: f.duedate || '',
    inicio: inicioId ? dia(f[inicioId]) : '', resolvido: dia(f.resolutiondate),
    resol: (f.resolution && f.resolution.name) || '',
    seg: Number(f.timespent || 0), est: Number(f.timeoriginalestimate || 0),
    nComentarios: (f.comment && Number(f.comment.total)) || comAll.length,
    comentarios, anexos,
    worklogs: { totalSeg, porPessoa, ultimos },
  };
  // 🚧 bloqueios: os comentários já lidos bastam, salvo quando o Jira paginou o campo `comment` (total > lidos) — aí lê o histórico inteiro
  try {
    const totC = (f.comment && Number(f.comment.total)) || comAll.length;
    if (totC > comAll.length) { const c = await bqComentarios(d.key); payload.bloqueios = bqEstado(c.lista).bloqueios; if (c.truncado) payload.bloqTruncado = true; }
    else payload.bloqueios = bqEstado(comAll).bloqueios;
  } catch (e) { payload.bloqueios = []; payload.bloqErro = true; }
  // sinais de que há bloqueio que a lista não leu: sinalizador de impedimento ligado e/ou ticket no índice de reserva (a ficha 🔍 oferece o 🔄 como faz para a etiqueta)
  try { if (cfBq && bqFlagLigado(f[cfBq])) payload.bloqFlag = true; if (!(payload.bloqueios || []).some((b) => b.st === 'aberto') && await bqNoIdx(d.key)) payload.bloqIdx = true; } catch (e) { /* sinal extra: sem ele a ficha só olha a etiqueta */ }
  return json(res, 200, await cacheGrava(ctx, ck, payload, 3));
}

// ---------------------------------------------------------------------------
// GET /api/vencimentos?chaves=K1,K2,… — conferência LEVE de vários tickets
// (conta de serviço, leitura): resumo + status + projeto de cada chave, para o
// ➗ Rateio validar a lista colada sem pedir N fichas completas. Chaves que não
// existem (ou sem permissão de leitura) voltam em `naoEncontrados` — e também
// entram no cache (TTL curto) para o endpoint não virar amplificador de
// chamadas ao Jira. Erro numa chave NÃO derruba as demais: vai em `erros`.
// ---------------------------------------------------------------------------
async function resumoChaves(q, res, ctx) {
  const chaves = [...new Set(String(q.chaves || '').toUpperCase().split(/[^A-Z0-9_-]+/)
    .filter((k) => RE_ISSUE_V.test(k)))].slice(0, 100);
  if (!chaves.length) return json(res, 400, { erro: 'Informe as chaves (ex.: ?chaves=ABC-1,ABC-2).' });
  const base = jiraBase();
  const headers = { Authorization: jiraAuthHeader(), Accept: 'application/json' };
  const tickets = {}; const naoEncontrados = []; const erros = [];
  const buscar = async (k) => {
    const ck = `venc:chave:${k}`;
    const cached = await cacheLe(ctx, ck, q.nocache === '1');
    if (cached) { if (cached.naoEnc) naoEncontrados.push(k); else tickets[k] = cached; return; }
    try {
      const r = await fetch(`${base}/rest/api/3/issue/${encodeURIComponent(k)}?fields=summary,status,project,issuetype,assignee`, { headers });
      if (r.status === 404) { await cacheGrava(ctx, ck, { naoEnc: true }, 1); naoEncontrados.push(k); return; }
      if (!r.ok) { erros.push(`${k}: Jira ${r.status}: ${(await r.text()).slice(0, 120)}`); return; }
      const f = ((await r.json()).fields) || {};
      const t = {
        resumo: f.summary || '',
        status: (f.status && f.status.name) || '',
        statCat: (f.status && f.status.statusCategory && f.status.statusCategory.key) || '',
        p: (f.project && f.project.key) || '', pNome: (f.project && f.project.name) || '',
        tipo: (f.issuetype && f.issuetype.name) || '',
        resp: (f.assignee && f.assignee.displayName) || '',
      };
      await cacheGrava(ctx, ck, t, 2);
      tickets[k] = t;
    } catch (e) { erros.push(`${k}: ${String(e && e.message ? e.message : e).slice(0, 120)}`); }
  };
  for (let i = 0; i < chaves.length; i += 8) await Promise.all(chaves.slice(i, i + 8).map(buscar));
  if (!Object.keys(tickets).length && !naoEncontrados.length && erros.length) {
    return json(res, 500, { erro: `Não foi possível conferir os tickets — ${erros[0]}` });
  }
  return json(res, 200, { ok: true, tickets, naoEncontrados, ...(erros.length ? { erros: erros.slice(0, 5) } : {}) });
}

// ---------------------------------------------------------------------------
// GET /api/vencimentos?mencoes=1&accountId=XXX[&dias=14] — chamados em que a
// pessoa foi MARCADA (@) em comentários recentes. Varre o ADF dos comentários
// dos tickets atualizados no período procurando nós {type:'mention'} com o
// accountId — determinístico (não depende da busca de texto do Jira).
// respondido = existe comentário DA PESSOA depois da menção.
// ---------------------------------------------------------------------------
function achaMencao(node, accountId) {
  if (!node || typeof node !== 'object') return false;
  if (node.type === 'mention' && node.attrs && String(node.attrs.id) === accountId) return true;
  return (node.content || []).some((f) => achaMencao(f, accountId));
}
async function mencoesDe(q, res, ctx) {
  const accountId = String(q.accountId || '').trim();
  if (!/^[\w:-]{5,128}$/.test(accountId)) return json(res, 400, { erro: 'accountId inválido.' });
  const dias = Math.min(60, Math.max(3, Number(q.dias) || 14));
  const ck = `venc:mencoes:${accountId}:${dias}`;
  {
    const cached = await cacheLe(ctx, ck, q.nocache === '1');
    if (cached) return json(res, 200, cached);
  }
  const { issues, truncado } = await jiraSearchAll({
    jql: `updated >= -${dias}d ORDER BY updated DESC`,
    fields: ['summary', 'status', 'assignee', 'project', 'issuetype', 'comment'],
    pageSize: 100,
    maxPages: 3,
  });
  const mencoes = [];
  for (const it of issues) {
    const f = it.fields || {};
    const coms = (f.comment && f.comment.comments) || [];
    // Última menção à pessoa neste ticket (feita por OUTRA pessoa).
    let m = null;
    for (const c of coms) {
      const autorId = (c.author && c.author.accountId) || '';
      if (autorId === accountId) continue;                     // automenção não conta
      if (achaMencao(c.body, accountId)) m = c;
    }
    if (!m) continue;
    const respondido = coms.some((c) => ((c.author && c.author.accountId) || '') === accountId
      && String(c.created || '') > String(m.created || ''));
    const ass = f.assignee || {};
    mencoes.push({
      k: it.key,
      resumo: f.summary || '',
      p: (f.project && f.project.key) || String(it.key).split('-')[0],
      t: (f.issuetype && f.issuetype.name) || '',
      status: (f.status && f.status.name) || '',
      statCat: (f.status && f.status.statusCategory && f.status.statusCategory.key) || '',
      resp: ass.displayName || '', respId: ass.accountId || '',
      por: (m.author && m.author.displayName) || '—',
      porId: (m.author && m.author.accountId) || '',
      quando: String(m.created || '').slice(0, 16).replace('T', ' '),
      dia: String(m.created || '').slice(0, 10),
      texto: adfTexto(m.body).replace(/\s+/g, ' ').trim().slice(0, 500),
      respondido,
    });
  }
  mencoes.sort((a, b) => (a.quando < b.quando ? 1 : -1));
  const payload = {
    meta: { dias, hoje: hojeSP(), total: mencoes.length,
      pendentes: mencoes.filter((x) => !x.respondido).length, truncado },
    mencoes,
  };
  return json(res, 200, await cacheGrava(ctx, ck, payload, 3));
}

// ---------------------------------------------------------------------------
// GET /api/vencimentos?statusrep=KEY[&nocache=1] — 📋 STATUS REPORT do projeto (2026-11-05, a pedido do usuário:
// "pegar os itens que estão abertos, que vencem na próxima semana ou do tipo bug, e ter templates para atualizar o
// comentário no ticket; fácil de ler as pendências; todo mundo com a mesma visão").
// Conta de serviço, leitura. Entra no relatório o item ABERTO (statusCategory != Done) que é BUG (pelo TIPO) OU tem
// vencimento até `meta.ate` = domingo da PRÓXIMA semana (decisão D1: calendário, não 7 dias corridos). Fica de fora —
// e só contado em `meta.fora` — o aberto sem data que não é bug (`semData`) e o que vence depois do horizonte (`depois`).
// Cada item sai com o ÚLTIMO comentário (`ult`) e o último comentário com o MARCADOR do status report (`sr`): a 1ª linha
// do comentário é "📋 Status report · <ic> <rótulo do modelo>" (escrito pelo 📝 Atualizar da tela, que publica pelo
// /api/transicao). A fase de comentários vai em lotes de 50 e uma falha NUNCA derruba a lista (`truncado.comentarios`).
// 🧩 `excl` (2026-11-05, a pedido do usuário: "excluir alguns tipos de itens que não precisam aparecer no report — épicos,
// histórias, reuniões"): nomes de TIPO já normalizados pela tela (sem acento, minúsculo; os sinônimos Epic/Story/Meeting a
// tela já expande), separados por vírgula. O item de tipo excluído sai ANTES de tudo — não entra no teto de 200, não tem
// comentários lidos e não conta em `meta.fora` (decisão do usuário: some sem rastro). `meta.tipos` = abertos por tipo
// ANTES da exclusão (só para o 🧩 da tela oferecer os tipos que existem no projeto). A lista mora na config (cfg.srTiposExcluir,
// padrão + por projeto) e quem a manda é a tela; o cache leva a lista na chave.
// ---------------------------------------------------------------------------
export const RE_BUG_SR = /\b(bug|erro|defeito|incidente|falha)\b/i;
const RE_MARCADOR_SR = /^📋 Status report\s*·\s*(.+)$/u;
const SR_MAX_ITENS = 200;
const SR_MAX_EXCL = 60;
// Mesma régua do srNormTipo da tela (20c): sem acento, minúsculo, espaços juntos, vírgula vira espaço.
export function srNormTipoS(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/,/g, ' ')
    .replace(/\s+/g, ' ').trim().slice(0, 60);
}
export function srExclDe(q) {
  return [...new Set(String((q && q.excl) || '').split(',').map(srNormTipoS).filter(Boolean))].sort().slice(0, SR_MAX_EXCL);
}
function srAddDias(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
// Regra do filtro, pura (documenta e serve ao teste): 'vencido' | 'semana' | 'proxima' | 'bug' | null.
export function srClassifica(it, hoje, fimSemana, ate) {
  const v = it && it.venc;
  if (v && v < hoje && v <= ate) return 'vencido';
  if (v && v >= hoje && v <= fimSemana) return 'semana';
  if (v && v > fimSemana && v <= ate) return 'proxima';
  return it && it.bug ? 'bug' : null;
}
async function statusReport(q, res, ctx) {
  const proj = String(q.statusrep || '').trim().toUpperCase();
  if (!RE_PROJ_V.test(proj)) return json(res, 400, { erro: 'Projeto inválido.' });
  const excl = srExclDe(q);
  const exclSet = new Set(excl);
  const ck = `venc:sr:${proj}:${excl.join(',')}`;
  {
    const cached = await cacheLe(ctx, ck, q.nocache === '1');
    if (cached) return json(res, 200, cached);
  }
  const hoje = hojeSP();
  const dow = new Date(`${hoje}T12:00:00-03:00`).getUTCDay();   // 0 = domingo
  const fimSemana = srAddDias(hoje, (7 - dow) % 7);
  const ate = srAddDias(fimSemana, 7);

  const r1 = await jiraSearchAll({
    jql: `project = "${proj}" AND statusCategory != Done ORDER BY duedate ASC, updated DESC`,
    fields: ['summary', 'duedate', 'assignee', 'status', 'project', 'issuetype', 'priority', 'timespent',
      'timeoriginalestimate', 'updated', 'created', 'parent', 'labels'],
    pageSize: 100, maxPages: 5,
  });
  let nome = ''; let categoria = '';
  const todos = r1.issues.map((it) => {
    const f = it.fields || {};
    const ass = f.assignee || {};
    if (!nome && f.project) {
      nome = f.project.name || '';
      categoria = (f.project.projectCategory && f.project.projectCategory.name) || '';
    }
    const t = (f.issuetype && f.issuetype.name) || '';
    return {
      k: it.key,
      resumo: f.summary || '',
      p: (f.project && f.project.key) || String(it.key).split('-')[0],
      t,
      sub: !!(f.issuetype && f.issuetype.subtask),
      bug: RE_BUG_SR.test(t),
      status: (f.status && f.status.name) || '',
      statCat: (f.status && f.status.statusCategory && f.status.statusCategory.key) || '',
      venc: f.duedate || '',
      respId: ass.accountId || '',
      resp: ass.displayName || '',
      prio: (f.priority && f.priority.name) || '',
      seg: Number(f.timespent || 0),
      est: Number(f.timeoriginalestimate || 0),
      up: f.updated || '',
      criado: String(f.created || '').slice(0, 10),
      pai: (f.parent && f.parent.key) || '',
      labels: (f.labels || []).slice(0, 10),
    };
  });
  const tipos = {};   // abertos por tipo, ANTES da exclusão — só para o 🧩 da tela
  for (const it of todos) {
    const nm = it.t || '(sem tipo)';
    if (tipos[nm] != null || Object.keys(tipos).length < 50) tipos[nm] = (tipos[nm] || 0) + 1;
  }
  const visiveis = exclSet.size ? todos.filter((it) => !exclSet.has(srNormTipoS(it.t))) : todos;
  const fora = { semData: 0, depois: 0, total: visiveis.length };
  const entra = [];
  for (const it of visiveis) {
    if (it.bug || (it.venc && it.venc <= ate)) { entra.push(it); continue; }
    if (!it.venc) fora.semData += 1; else fora.depois += 1;
  }
  const truncItens = entra.length > SR_MAX_ITENS;
  const itens = entra.slice(0, SR_MAX_ITENS);
  itens.forEach((it) => { it.ult = null; it.sr = null; });

  // Fase 2: o último comentário (e o último com marcador) dos itens que vão aparecer — lotes de 50.
  let truncCom = false;
  const dadosCom = (c) => {
    const created = String(c.created || '');
    return {
      por: (c.author && c.author.displayName) || '—', porId: (c.author && c.author.accountId) || '',
      dia: created.slice(0, 10), quando: created.slice(0, 16).replace('T', ' '),
    };
  };
  for (let i = 0; i < itens.length; i += 50) {
    const lote = itens.slice(i, i + 50);
    try {
      const rc = await jiraSearchAll({
        jql: `key in (${lote.map((x) => x.k).join(',')})`,
        fields: ['comment'], pageSize: 50, maxPages: 1,
      });
      const porChave = new Map(rc.issues.map((x) => [x.key, x]));
      for (const it of lote) {
        const coms = ((porChave.get(it.k) || {}).fields || {}).comment;
        const lista = (coms && Array.isArray(coms.comments)) ? coms.comments : [];
        if (!lista.length) continue;
        const ultimo = lista[lista.length - 1];
        it.ult = { ...dadosCom(ultimo), texto: adfTexto(ultimo.body).replace(/\s+/g, ' ').trim().slice(0, 240) };
        for (let j = lista.length - 1; j >= 0; j -= 1) {
          const c = lista[j];
          const corpo = (c && c.body && Array.isArray(c.body.content)) ? c.body.content : [];
          if (!corpo.length) continue;
          const m = RE_MARCADOR_SR.exec(adfTexto(corpo[0]).trim());
          if (!m) continue;
          it.sr = {
            rot: m[1].trim().slice(0, 80), ...dadosCom(c),
            texto: adfTexto({ type: 'doc', content: corpo.slice(1) }).replace(/\s+/g, ' ').trim().slice(0, 400),
          };
          break;
        }
      }
    } catch (e) { truncCom = true; }
  }

  const payload = {
    meta: {
      proj, nome, categoria, hoje, fimSemana, ate, geradoEm: new Date().toISOString(),
      truncado: { abertos: !!r1.truncado, itens: truncItens, comentarios: truncCom },
      fora, tipos, excl,
    },
    itens,
  };
  return json(res, 200, await cacheGrava(ctx, ck, payload, 3));
}

// 🚧 GET ?bloqueios=1 — a lista de bloqueios (conta de serviço). A escrita é o POST /api/transicao {bloqueio}.
async function bloqueiosRota(q, res, ctx) {
  const resolvidos = q.resolvidos === '1';
  const ck = `venc:bloq:${resolvidos ? 'r' : 'a'}`;
  {
    const cached = await cacheLe(ctx, ck, q.nocache === '1');
    if (cached) return json(res, 200, cached);
  }
  let out;
  try { out = await bqLista({ resolvidos }); }
  catch (e) { return json(res, 502, { erro: `Não consegui ler os bloqueios no Jira: ${String(e && e.message ? e.message : e).slice(0, 200)}` }); }
  return json(res, 200, await cacheGrava(ctx, ck, out, 3));
}

// 🧟 GET ?triagem=1 — a fila de triagem (conta de serviço). A escrita é o POST /api/transicao {triagem}.
async function triagemRota(q, res, ctx) {
  const dias = trgDias(q.dias);
  const projBruto = String(q.projetos || '').trim();
  const projetos = [...new Set(projBruto.split(',').map((p) => p.trim().toUpperCase()).filter((p) => RE_PROJ_V.test(p)))].sort();
  if (projBruto && !projetos.length) return json(res, 400, { erro: 'projetos: nenhuma chave válida (ex.: ACME,BETA).' });
  const ck = `venc:triagem:${dias}:${projetos.join(',')}`; const m = await ctx.marcasP;
  const vale = (em) => !m || !m.ok || cacheValeDepoisDaMarca(em, m.listas, MARCA_FOLGA.listas);
  const payload = await cacheOuCalcula(ctx, ck, q.nocache === '1', () => trgLe({ dias, projJql: filtroProjetosJql(projetos), ctl: ctlDaRota(ctx, 'ROTA_ORCAMENTO_MS', 50000), vale }), 3);
  if (trgLeituraDuvidosa(ctx.t0)) cacheClear(ck);   // lida logo depois de uma escrita: serve a este pedido, não aos próximos 3 min
  return json(res, 200, payload);
}

export default async function handler(req, res) {
  // 🏷 todos os modos com cache conferem a marca de `listas` (api/_lib/marcas.js) e dizem o resultado no Server-Timing.
  const ctx = medeResposta(res, { tipo: 'listas' });
  try {
    const q = req.query || {};
    if (q.statusrep) return await statusReport(q, res, ctx);
    if (q.bloqueios === '1') return await bloqueiosRota(q, res, ctx);
    if (q.triagem === '1') return await triagemRota(q, res, ctx);
    if (q.mencoes === '1') return await mencoesDe(q, res, ctx);
    if (q.reuniao === '1') return await baseReuniao(q, res, ctx);
    if (q.detalhe) return await detalheTicket(q, res, ctx);
    if (q.chaves) return await resumoChaves(q, res, ctx);
    if (q.analytics === '1') return await baseAnalytics(q, res, ctx);
    if (q.semHoras === '1') return await concluidosSemHoras(q, res, ctx);
    const ate = RE_DATA.test(q.ate || '') ? q.ate : hojeSP();
    const semVenc = q.incluirSemVenc === '1';          // também trazer chamados SEM data de vencimento
    const ck = `venc:${ate}:${semVenc ? 'sv' : 'nv'}`;
    const payload = await cacheOuCalcula(ctx, ck, q.nocache === '1', async () => {
      const ctl = ctlDaRota(ctx, 'ROTA_ORCAMENTO_MS', 50000);   // abaixo dos 60 s da função (vercel.json)
      // Vencidos/vencendo até a data; opcionalmente também os SEM vencimento (para programar).
      const filtroVenc = semVenc ? `(duedate <= "${ate}" OR duedate IS EMPTY)` : `duedate <= "${ate}"`;
      const { issues, truncado } = await jiraSearchAll({
        jql: `${filtroVenc} AND statusCategory != Done ORDER BY duedate ASC`,
        fields: ['summary', 'duedate', 'assignee', 'status', 'project', 'issuetype', 'priority', 'timespent', 'updated', 'timeoriginalestimate', 'parent', 'labels'],
        pageSize: 100,
        maxPages: 5,                       // até 500 chamados em aberto
        ctl,
      });

      const projetos = {};                 // key -> {nome,categoria}
      const hoje = hojeSP();
      const tickets = issues.map((it) => {
        const f = it.fields || {};
        const tg = trgDaLista(f.labels, hoje);   // 🧟 motivo da triagem, só em quem tem o rótulo
        const proj = f.project || {};
        const pk = proj.key || '—';
        if (!projetos[pk]) {
          projetos[pk] = {
            nome: proj.name || pk,
            categoria: (proj.projectCategory && proj.projectCategory.name) || 'Sem categoria',
          };
        }
        const ass = f.assignee || {};
        return {
          k: it.key,
          resumo: f.summary || '',
          p: pk,
          t: (f.issuetype && f.issuetype.name) || '—',
          tIcon: (f.issuetype && f.issuetype.iconUrl) || '',   // ícone do tipo (épico/tarefa/bug…) no Jira
          status: (f.status && f.status.name) || '—',
          venc: f.duedate || '',
          respId: ass.accountId || '',
          resp: ass.displayName || '',
          prio: (f.priority && f.priority.name) || '',
          prioIcon: (f.priority && f.priority.iconUrl) || '',  // ícone da prioridade no Jira
          seg: Number(f.timespent || 0),   // segundos já apontados no ticket (total)
          up: f.updated || '',             // última atividade (qualquer alteração no ticket)
          est: Number(f.timeoriginalestimate || 0),  // estimativa original (segundos), se houver
          pai: (f.parent && f.parent.key) || '',     // épico/pai (para o "Ajustar épicos" e a 🧩 cadeia do Apontar)
          sub: !!(f.issuetype && f.issuetype.subtask),
          n: nivelDe(f.issuetype),                   // nível na hierarquia do Jira: -1 sub-tarefa · 0 tarefa/história · 1 épico
          ...(tg ? { tg } : {}),
        };
      });
      const pais = await dentroDoOrcamento(resolvePais(issues), ctl.orc);    // 🧩 todos os ancestrais (até 4 níveis), para o caminho "Épico › História › este"

      return { meta: { ate, hoje: hojeSP(), total: tickets.length, truncado, semVenc }, projetos, tickets, pais };
    }, 5);   // TTL curto: tela de ação
    return json(res, 200, payload);
  } catch (err) {
    const { status, corpo } = erroHttp(err);
    return json(res, status, corpo);
  }
}
