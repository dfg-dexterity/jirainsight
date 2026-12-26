// GET  /api/config                      -> { configurado, data }  (config compartilhada do time)
// POST /api/config                       -> salva a configuração (metas/ausências/contratos)
// GET  /api/config?portal=<token>        -> painel do cliente (somente leitura, escopado ao
//                                           contrato dono do token): horas do ciclo (banco de
//                                           horas) + chamados abertos/fechados por período.
//      /api/config?pcli=<ação>            -> 🔐 ÁREA DO CLIENTE (conta com e-mail e senha):
//                                           login · convite/definir · dados · trocar-senha
//                                           (sessão assinada, cabeçalho Authorization) e,
//                                           para o gestor (headers x-jira-*), contas ·
//                                           convidar · revogar · reativar · remover.
//                                           A conta é amarrada a UM contrato: é ele que
//                                           define o escopo — o pedido nunca escolhe.
//                                           🌐 PORTAL DO PROJETO (2026-09-28): `dados` também
//                                           lista os projetos PUBLICADOS do contrato; `projeto&p=KEY`
//                                           devolve a visão externa (allowlist em api/_lib/portal.js);
//                                           para o GESTOR: admin-projetos · admin-config · admin-itens ·
//                                           admin-decisao · admin-sugestoes · admin-refresh · preview.
// POST /api/config?plan=1                -> Meu Planejamento (planejamento semanal por
//                                           atividade, SEM tickets): CRUD + fluxo de
//                                           aprovação + versões + histórico, nas tabelas
//                                           jirainsight_plan_* do Supabase. A identidade
//                                           vem do token do Jira (headers x-jira-email /
//                                           x-jira-token) — o accountId é resolvido no
//                                           servidor, nunca confiado do corpo.
//
// GET/POST /api/config?push=1            -> 🔔 Web Push do iPad/celular (2026-11-09): inscrever · cancelar · prefs · testar, da PRÓPRIA pessoa
//                                           (linha `push_<accountId>`; formato no bloco pushRota abaixo). Sem função nova.
// POST /api/config?dia=1                 -> 📆 Hoje (planejamento do DIA de cada pessoa, 2026-10-21):
//                                           ler {de, ate} · salvar {d, dia, base} (trava otimista) ·
//                                           time {d} (só gestor). Uma linha por pessoa e dia nesta mesma
//                                           tabela (`dia_<accountId>_<AAAA-MM-DD>`), como as fotos
//                                           `semanal_*`: é dado pessoal — nunca na config compartilhada.
//                                           Identidade = headers x-jira-* validados no Jira (planAuth).
//
// GET  /api/config?sr=KEY                -> 📋 STATUS REPORT: situação do projeto (semáforo, resumo, próximos passos, riscos, histórico)
// POST /api/config?sr=1                  -> {acao:'salvar', proj, base, dados} (2026-11-05). Uma linha `sr_<KEY>` por projeto nesta
//                                           tabela (nunca na config compartilhada). Leitura pública (sem R$ nem dado pessoal);
//                                           gravação com identidade (planAuth) e trava otimista pelo updated_at.
//
// GET  /api/config?srs=1                 -> 🧭 MEUS PROJETOS (R262, 2026-12-07): as situações de TODOS os projetos numa leitura só (uma consulta `id=like.sr_*`).
//                                           { ok, em, n, truncado, itens:{ KEY:{saude, resumo (≤ 280), atualizadoEm, por (nome), proximos (nº), riscos (boolean), rev} } }.
//                                           Identidade obrigatória (planAuth); sem `hist`, sem accountId; sempre no-store; banco fora = 502.
//                                           + por projeto `reg:{sem, em}|null` (último registro semanal, 2ª consulta `id=like.strepx_*`) e, na raiz, `regOk` (false = não consegui ler os registros; resto igual).
//
// GET  /api/config?srreg=KEY[&sem=AAAA-MM-DD] / POST ?srreg=1 {acao:'registrar', …} -> 📌 REGISTRO SEMANAL DO STATUS REPORT (2026-12-11): um registro por projeto e por semana
//                                           (semáforo, resumo, o que foi feito, riscos, atividades da próxima semana e os números do momento), guardado para consulta
//                                           depois. Linhas `strep_<KEY>_<segunda>` e o índice `strepx_<KEY>` (nunca na config; o prefixo NÃO casa com `like.sr_*`).
//                                           Só a semana corrente e a anterior aceitam registro. Registrar também atualiza a situação `sr_<KEY>` (salvo caixa desmarcada).
//                                           Formato, regras e respostas em api/_lib/statusRegistro.js. Identidade (planAuth) obrigatória inclusive no GET — 401 sem;
//                                           banco fora = 502; sempre no-store; nenhuma resposta traz accountId, e-mail ou R$. `?srs=1` ganhou por projeto `reg:{sem,em}|null` e `regOk`.
//
// GET  /api/config?parc=real&contrato=<id>&de=AAAA-MM-DD&ate=AAAA-MM-DD -> 🤝 REALIZADO DO TIMESHEET DO PARCEIRO (2026-11-29): as células dia × profissional × projeto
//                                           do contrato (linhas `pcr_<contrato>_<AAAA-MM>`, formato em api/_lib/parcerias.js; nunca na config). Até 124 dias.
//                                           { ok, cel:{ "<frente>|<pid>|<dia>":{h,o,por,em,obs?} }, rev:{ "AAAA-MM": updated_at } }. Nenhum R$. Sempre no-store.
// POST /api/config?parc=1 {acao:'lancar', contrato, cels:[{f,p,d,h|null,o,obs?}]} (≤ 400) -> grava as válidas, devolve { ok, cel (null = apagada), recusadas:[{f,p,d,motivo,codigo}], avisos, rev };
//                                           403 quando TODAS as células foram negadas por permissão (sem permissão / ciclo apurado); 409 se 3 tentativas conflitaram.
//                                           {acao:'meus', de, ate} -> { ok, cel:{ "<contrato>|<frente>|<pid>|<dia>":… }, contratos } só do próprio accountId.
//                                           Identidade (token do Jira OU sessão do Hub, sem exigeToken: nada vai ao Jira) — 401 sem; cfg ilegível → 502.
//
// GET  /api/config?semanal=1[&semana=AAAA-MM-DD][&n=8] -> 📊 fotos do relatório semanal
//                                           (as n mais recentes até a semana), recortadas
//                                           pelo PAPEL da pessoa — identidade conferida no
//                                           Jira (headers x-jira-*), papel por cfg.papeis/
//                                           cfg.gestores no servidor. Sem identidade → 401.
//
// GET  /api/config?rentabhist=1&plano=<rp…>&gran=dia|semana[&ate=AAAA-MM-DD][&n=30] -> 📸 histórico de UM plano da 💹 Rentabilidade
//                                           (as fotos diárias `rpdia_*` / semanais `rpsem_*` gravadas pelo cron do api/teams.js,
//                                           formato em api/_lib/rentabFoto.js): { ok, plano, gran, itens:[{ dia|semana, …campos do plano }] }
//                                           em ordem cronológica, só a fatia do plano pedido. Identidade conferida no Jira (headers
//                                           x-jira-*); sem identidade → 401; plano fora de /^rp[a-z0-9]+$/ → 400. Nunca cacheado.
//
// POST /api/config?custos=1 [{dry}]      -> 💵 CUSTO/H DO ODOO (2026-11-06): o gestor/admin pede a sincronização AGORA — a mesma
//                                           `sincronizaCustos` (api/_lib/custosOdoo.js) que o cron do api/teams.js roda 1× por dia
//                                           útil: hr.employee.hourly_cost → cfg.custosPessoa (quem casou por e-mail/nome e não é
//                                           exceção manual) + a foto cfg.custosOdoo; gravação no `default` com trava otimista.
//                                           Devolve { ok, rev, data (a config gravada), casados, aplicados, excecoes, semPar, semCusto }.
//                                           Identidade (planAuth) + papel gestor/admin (papeisDe) — senão 401/403.
//
// GET  /api/config?kpis=1&gran=sem|mes[&n=52|12][&ate=AAAA-MM-DD] -> 📊 DASHBOARD DE KPIs (2026-11-07): as fotos semanais (`kpis_<segunda>`) ou mensais
//                                           (`kpim_<AAAA-MM>`) gravadas pelo cron do api/teams.js (formato em api/_lib/kpi.js), em ordem
//                                           cronológica, as `n` terminando no período de `ate` (padrão: hoje; n padrão 52 semanas / 12 meses).
//                                           { ok, gran, n, de, ate, fim, papeis, accountId, itens:[fotos], pendentes } — `pendentes` = períodos da
//                                           janela ainda sem foto. RECORTE POR PAPEL no servidor: gestor/negócio/diretoria/admin veem tudo; os
//                                           demais não recebem nenhum R$ e só a própria linha de pessoa. Identidade (planAuth) — 401 sem; nunca cacheado.
// POST /api/config?kpis=1 {acao:'atualizar'} -> o ↻ "atualizar agora" da tela: gestor/admin (papeisDe) refazem a semana e o mês CORRENTES agora (UMA
//                                           leitura do Clockwork) e recebem as duas fotos em `itens`; 403 para os demais; 429 se refeito há menos de 1 min.
//
// GET  /api/config?disc=1&gran=dia|sem[&n=66|26][&ate=AAAA-MM-DD] -> 🧭 DISCIPLINA DO TIME (2026-11-16): as fotos diárias `disc_<AAAA-MM-DD>` (vencidos que
//                                           viraram o dia · planejou o dia no 📆 Hoje · fechou o dia) tiradas à meia-noite pelo cron do api/teams.js
//                                           (formato em api/_lib/disciplina.js), agregadas em `itens:[rec]` — um por dia útil (gran=dia, n 1–132) ou por
//                                           semana (gran=sem, n 1–60). { ok, gran, n, de, ate, fim, papeis, accountId, horizonte, desde, planAte, itens, pendentes }.
//                                           RECORTE POR PAPEL no servidor: gestor/negócio/diretoria/admin veem a lista por pessoa; os demais recebem os
//                                           totais do time e só a PRÓPRIA linha. Identidade (planAuth) — 401 sem; config ilegível → 502; só GET; nunca cacheado.
//
// GET  /api/config?ajuda=indice|proc&p=ti-14-007|busca -> 📘 AJUDA COM A DOCUMENTAÇÃO DO NOTION (2026-11-22): a cópia dos processos TI-14-0NN que o cron do
//                                           api/teams.js grava em `ajuda_indice` / `ajuda_p_<arq>` (formato em api/_lib/ajuda.js; nunca na config). Identidade
//                                           (planAuth) — 401 sem; Supabase fora → 502; sempre `no-store`. indice → { ok, estado:'ok'|'vazio'|'sem-chave', em,
//                                           okEm, raiz, procs, soLink, podeSinc, semChave?, diag? (só gestor/admin) } · proc → a linha sem `busca` (404 se não
//                                           existe, 400 se `p` inválido) · busca → { ok, itens:[{p,pt,s,st,x}] }.
// POST /api/config?ajuda=1 {acao:'sincronizar', forcar?} -> o ↻ "Atualizar a documentação agora": gestor/admin (papeisDe), 1 chamada a cada 30 s por
//                                           instância, orçamento de 45 s; devolve as contagens ({ok, verificadas, atualizadas, iguais, falhas, pendentes, completo,
//                                           erros}) — a tela repete enquanto `pendentes > 0`. Sem NOTION_TOKEN → 200 { ok:false, semChave:true }.
//
// POST /api/config?resumodia=1 {acao:'previa'|'publicar', …} -> 📰 RESUMO DO DIA (R317, 2026-12-26): quem apontou e quem falta, os alertas abertos e os
//                                           tickets que receberam horas e estão sem gestão, num texto para copiar ou publicar no Teams. Identidade obrigatória; canal só para
//                                           gestor/admin ou gerente dos projetos do recorte. A prévia vai ASSINADA e publicar a manda de volta: sai o que a pessoa leu. Marca do
//                                           envio em `rdg_<dia>` (nunca na config). Formato, regras e respostas em api/_lib/resumoDia.js.
//
// Guarda um único registro (id='default') na tabela `jirainsight_config` do Supabase.
import crypto from 'node:crypto';
import {
  json, jiraBase, jiraSearchAll, worklogsEnriquecidos, cacheGet, cacheSetTTL, jiraUsuariosAtivos,
} from './_lib/util.js';
import { ctlDaRota, medeResposta } from './_lib/marcas.js';
import { emParalelo } from './_lib/rede.js';
import { ajudaLeIndice, ajudaLeProc, ajudaLeBusca, ajudaRecorteIndice, ajudaSincroniza, RE_ARQ_AJUDA } from './_lib/ajuda.js';
import { leFotos, papeisDe, recorteParaPapel, segundaDe, dataValida, meusProjetos } from './_lib/semanal.js';
import { identidade, loginEntra, entraLimiteExcedido } from './_lib/sessao.js';
import { parcGrava, parcLe, parcLeTudo, parcOrfas, parcOrfasExecuta, parcMeus, parcPapel, parcContratoDe, parcIdValido, parcDataValida, parcDiasEntre, PARC_MAX_CELS, PARC_MAX_DIAS } from './_lib/parcerias.js';
import { entraCfg } from './_lib/entra.js';
import { acoesAtende } from './_lib/acoes.js';
import { lembAtende } from './_lib/lembretes.js';
import { rdgAtende } from './_lib/resumoDia.js';
import { srrAtende, srrUltimos } from './_lib/statusRegistro.js';
import { sincronizaCustos } from './_lib/custosOdoo.js';
import { notificaPessoas } from './_lib/notifica.js';
import { pushEnviaPara, pushLe, pushInscreve, pushCancela, pushPrefs, pushConfigurado, pushChavePublica, pushIdDe } from './_lib/push.js';
import { leKpis, recorteKpi, kpiChaves, kpiChaveDe, kpiHorizonte, fotosKpi, KPIS_MAX, KPIM_MAX } from './_lib/kpi.js';
import { leFotosRentab, RE_ID_PLANO, RPDIA_MAX, RPSEM_MAX } from './_lib/rentabFoto.js';
import { leDisc, leIdsDisc, discRecs, recorteDisc, discChaves, discAlvo, DISC_HOJE_DESDE, DISC_PLAN_ATE, DISC_MAX } from './_lib/disciplina.js';
import {
  planDecisoesDe, planVistosMescla, planTextoTeams, planNomeDe, PLAN_AVISO, RE_CHAVE_DECISAO,
  PLAN_HIST, RE_RID, planRespTexto, planQuemDe, planNomeDono, planRespVaga, planDecisaoAtual, planHistoricoDe, planDecisoesComRespostas, planConversaDe, planRespostasRecentes, planTextoResposta,
} from './_lib/planAviso.js';
import { planItensLe, planTotalDoRange, PLAN_MAX_ITENS } from './_lib/planItens.js';
import {
  portalProjetoPayload, projetosPublicados, contratoDoProjeto, adminProjetos, adminConfig,
  adminItensLista, adminItemEscreve, adminDecisao, adminSugestoes, portalCacheLimpa,
} from './_lib/portal.js';

const TABELA = 'jirainsight_config';
const ID = 'default';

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

// ---- Autenticação da escrita ----
// A config é compartilhada pelo time; qualquer pessoa identificada pode editar (token de API do Jira OU a sessão do Hub, do
// login com a Microsoft), mas a gravação não pode ser anônima (senão qualquer um sobrescreve metas/contratos/tokens).
// Desde 2026-11-28 é uma casca da `identidade` única (api/_lib/sessao.js): mesmo retorno de antes + `via`, com o /myself em cache de 10 min.
async function validaJira(req) {
  const id = await identidade(req, {});
  if (!id.ok) return { ok: false, erro: id.semCredencial ? 'Autenticação necessária: configure suas credenciais do Jira (aba Apontar) ou entre com a Microsoft.' : id.erro };
  return { ok: true, accountId: id.accountId || '', email: id.email || '', nome: id.nome || '', via: id.via };
}

// ===================== 📋 Meu Planejamento (planejamento semanal) =====================
// Tabelas: jirainsight_plan_semana / _plan_itens / _plan_hist. Regras:
//   - o dono (accountId do token validado) só mexe no PRÓPRIO plano;
//   - gestores (config compartilhada `gestores`, por accountId/e-mail) decidem
//     pendências e leem relatórios; sem lista configurada, cai no aprovador
//     legado (nome/e-mail contendo "diego") para não travar a operação;
//   - transições: elaboracao|devolvido → enviado → aprovado|devolvido;
//     aprovado → (reabrir) elaboracao com versão+1; enviado → (retirar) elaboracao;
//   - concorrência otimista: escritas exigem o updated_at em que o cliente se
//     baseou (base); divergiu → {conflito:true, plano} sem sobrescrever nada.
const T_PLAN = 'jirainsight_plan_semana';
const T_ITENS = 'jirainsight_plan_itens';
const T_HIST = 'jirainsight_plan_hist';
// Chaves da config que definem PAPEL (e, por isso, permissão no servidor): só gestor/admin mudam.
const CHAVES_PAPEL = ['papeis', 'gestores', 'projGerentes', 'planGate', 'lembretes'];   // planGate = 🚧 trava do planejamento ao apontar (2026-10-20) · lembretes = ⏰ o que o time liga (R210, 2026-12-06)
// JSON canônico (chaves de objeto ordenadas) para comparar "mudou?" sem falso positivo por ordem.
function canonJson(v) {
  const ord = (x) => (Array.isArray(x) ? x.map(ord) : (x && typeof x === 'object') ? Object.keys(x).sort().reduce((o, k) => { o[k] = ord(x[k]); return o; }, {}) : x);
  return JSON.stringify(v === undefined ? null : ord(v));
}
const RE_DATA_P = /^\d{4}-\d{2}-\d{2}$/;
const RE_PROJ_P = /^[A-Za-z][A-Za-z0-9_]*$/;

// Identidade da pessoa (token do Jira validado com cache de 10 min por digest do par — o token NUNCA é gravado — ou a sessão do Hub).
// Casca da `identidade` única (api/_lib/sessao.js).
async function planAuth(req) {
  const id = await identidade(req, {});
  if (!id.ok) return { ok: false, erro: id.semCredencial ? 'Identifique-se (Microsoft ou e-mail + token do Jira) para usar o planejamento.' : id.erro };
  return { ok: true, accountId: id.accountId || '', email: id.email || '', nome: id.nome || '', via: id.via };
}

function sbFetch(base, headers, caminho, opts) {
  return fetch(`${base}/rest/v1/${caminho}`, { ...(opts || {}), headers: { ...headers, ...((opts || {}).headers || {}) } });
}
async function sbRows(r) { if (!r.ok) throw new Error(`Supabase ${r.status}: ${(await r.text()).slice(0, 200)}`); return r.json(); }

// Gestores do planejamento: config compartilhada `gestores` (accountIds/e-mails).
async function planEhGestor(base, headers, quem) {
  try {
    const rows = await sbRows(await sbFetch(base, headers, `${TABELA}?id=eq.${ID}&select=data`));
    const lista = ((rows[0] && rows[0].data && rows[0].data.gestores) || [])
      .map((g) => String((g && (g.a || g.email)) || g || '').trim().toLowerCase()).filter(Boolean);
    if (lista.length) {
      return lista.includes(String(quem.accountId || '').toLowerCase())
        || lista.includes(String(quem.email || '').toLowerCase());
    }
  } catch (e) { /* sem config → fallback */ }
  return /diego/i.test(`${quem.nome || ''} ${quem.email || ''}`);   // aprovador legado
}

function planSegunda(d) { return segundaDaSemana(String(d || '').slice(0, 10)); }
function planErroItem(it, seg) {
  if (!it || typeof it !== 'object') return 'Item inválido.';
  const d = String(it.data || '');
  if (!RE_DATA_P.test(d) || d < seg || d > addDiasIso(seg, 6)) return 'Data fora da semana.';
  if (!RE_PROJ_P.test(String(it.projeto || ''))) return 'Projeto obrigatório.';
  const desc = String(it.descricao || '').trim();
  if (!desc) return 'Descrição obrigatória.';
  if (desc.length > 300) return 'Descrição longa demais (máx. 300).';
  const h = Number(it.horas);
  if (!(h > 0)) return 'Horas planejadas devem ser maiores que zero.';
  if (h > 24) return 'Horas acima de 24 num único dia.';
  if (String(it.categoria || '').length > 60) return 'Categoria longa demais.';
  if (String(it.observacao || '').length > 500) return 'Observação longa demais.';
  return '';
}
const planRound = (n) => Math.round(Number(n) * 100) / 100;

async function planDe(base, headers, accountId, semana) {
  const rows = await sbRows(await sbFetch(base, headers,
    `${T_PLAN}?account_id=eq.${encodeURIComponent(accountId)}&semana_inicio=eq.${semana}&select=*`));
  return rows[0] || null;
}
// Itens de um plano — em páginas (api/_lib/planItens.js): o "Max rows" do Supabase corta a resposta sem avisar.
async function planItensDe(base, headers, planId) {
  return planItensLe({ base, headers, tabela: T_ITENS, ids: [planId], select: 'id,data,projeto,descricao,categoria,horas_planejadas,observacao,ordem' });
}
// Registro no histórico: NUNCA lança — quando roda, o plano já mudou, e uma falha aqui não pode virar "Falha ao enviar". → true | false (a resposta leva `hist:false`).
async function planHist(base, headers, reg) {
  try {
    const r = await sbFetch(base, headers, T_HIST, {
      method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify([reg]),
    });
    return !!r.ok;
  } catch (e) { return false; }
}
// Escrita no plano com trava otimista (updated_at precisa bater com a base do cliente).
async function planPatch(base, headers, planId, baseRev, campos) {
  const agora = new Date().toISOString();
  const filtroRev = baseRev ? `&updated_at=eq.${encodeURIComponent(baseRev)}` : '';
  const r = await sbFetch(base, headers, `${T_PLAN}?id=eq.${planId}${filtroRev}`, {
    method: 'PATCH', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ ...campos, updated_at: agora }),
  });
  const rows = await sbRows(r);
  return rows[0] || null;   // null = a rev não bateu (outra aba gravou antes)
}
function planPublico(p, itens) {
  if (!p) return null;
  return {
    id: p.id, accountId: p.account_id, nome: p.usuario_nome, email: p.usuario_email,
    semana: p.semana_inicio, status: p.status, versao: p.versao,
    total: Number(p.total_planejado) || 0,
    enviadoEm: p.enviado_em, aprovadoEm: p.aprovado_em, aprovadoPor: p.aprovado_por,
    devolvidoEm: p.devolvido_em, devolvidoPor: p.devolvido_por,
    comentarioGestor: p.comentario_gestor || '', atualizadoEm: p.updated_at,
    ...(itens ? {
      itens: itens.map((i) => ({
        id: i.id, data: i.data, projeto: i.projeto, descricao: i.descricao,
        categoria: i.categoria || '', horas: Number(i.horas_planejadas) || 0,
        observacao: i.observacao || '', ordem: i.ordem || 0,
      })),
    } : {}),
  };
}

// 📋 Decisões recentes dos MEUS planos (R074): o que o gestor aprovou/devolveu, para o 📥 Inbox do dono. `null` = não consegui ler (o plano
// responde mesmo assim). O "visto" vive na linha `planav_<accountId>` de jirainsight_config (nunca na `default`); falha só dela = sem filtro.
const planAvLinha = (accountId) => `planav_${accountId}`;
async function planDecisoesMinhas(base, headers, accountId) {
  try {
    const desde = new Date(Date.now() - PLAN_AVISO.DEV_DIAS * 86400000).toISOString();
    const [rows, vistos] = await Promise.all([
      sbFetch(base, headers, `${T_PLAN}?account_id=eq.${encodeURIComponent(accountId)}&status=in.(aprovado,devolvido)&updated_at=gte.${encodeURIComponent(desde)}`
        + '&select=id,semana_inicio,status,versao,aprovado_em,aprovado_por,devolvido_em,devolvido_por,comentario_gestor&order=updated_at.desc&limit=30').then(sbRows),
      sbFetch(base, headers, `${TABELA}?id=eq.${encodeURIComponent(planAvLinha(accountId))}&select=data`).then(sbRows)
        .then((r) => (r[0] && r[0].data && r[0].data.vistos) || {}).catch(() => ({})),
    ]);
    const decisoes = planDecisoesDe(rows, vistos, Date.now());
    if (!decisoes.length) return decisoes;
    try {   // 💬 o que eu já respondi a cada uma (R307); falha só desta leitura = decisões sem os campos `respostas`/`ultimaResposta`
      const resp = await sbRows(await sbFetch(base, headers, `${T_HIST}?planejamento_id=in.(${decisoes.map((d) => encodeURIComponent(d.id)).join(',')})&acao=eq.resposta`
        + '&select=planejamento_id,executado_em,comentario&order=executado_em.desc&limit=200'));
      return planDecisoesComRespostas(decisoes, resp);
    } catch (e) { return decisoes; }
  } catch (e) { return null; }
}
// Mensagens do aviso ao dono do plano: o Teams leva o comentário (≤ 300 caracteres) e o nome de quem decidiu; o push NÃO leva o comentário.
export function planAvisoMsgs(p, ok, quemStr, comentario, host) {
  const seg = String((p && p.semana_inicio) || '').slice(0, 10);
  const dd = `${seg.slice(8, 10)}/${seg.slice(5, 7)}`;
  const link = `/?v=minhasemana&w=${encodeURIComponent(seg)}`;
  const url = `https://${host || 'jirainsight.vercel.app'}${link}`;
  const corpo = ok ? `Seu plano da semana ${dd} foi aprovado` : `Seu plano da semana ${dd} foi devolvido — veja o motivo`;
  return {
    teams: planTextoTeams({ ok, dd, por: planNomeDe(quemStr), comentario, url }),
    push: { titulo: ok ? '✅ Plano aprovado' : '↩ Plano devolvido', corpo, url: link, tag: `plano-${seg}` },
  };
}

// ---- 🕓 Histórico e 💬 resposta ao gestor (R307) — formatos no cabeçalho de api/_lib/planAviso.js ----
const RE_ALVO_P = /^[A-Za-z0-9:_-]{1,80}$/;
// O plano sem nenhum e-mail (as rotas novas não devolvem e-mail; `planPublico` continua como era nas antigas).
function planSemEmail(p) {
  const { email, ...x } = planPublico(p);
  return { ...x, nome: planNomeDono(x.nome), aprovadoPor: x.aprovadoPor ? planNomeDe(x.aprovadoPor) : x.aprovadoPor, devolvidoPor: x.devolvidoPor ? planNomeDe(x.devolvidoPor) : x.devolvidoPor };
}
// Mensagens para o gestor que decidiu: o Teams leva o texto (≤ 300 caracteres); o push NÃO leva o texto (tela bloqueada).
export function planRespostaMsgs(p, quemStr, texto, host) {
  const seg = String((p && p.semana_inicio) || '').slice(0, 10);
  const dd = `${seg.slice(8, 10)}/${seg.slice(5, 7)}`;
  const link = '/?v=minhasemana&mpa=aprovacoes';
  return {
    teams: planTextoResposta({ de: quemStr, dd, status: p && p.status, texto, url: `https://${host || 'jirainsight.vercel.app'}${link}` }),
    push: { titulo: '💬 Resposta sobre um plano', corpo: `${planNomeDono(quemStr) || 'A pessoa'} respondeu ${p && p.status === 'aprovado' ? 'à aprovação' : 'à devolução'} do plano da semana ${dd}`,
      url: link, tag: `plano-resp-${String((p && p.id) || '').slice(0, 8)}` },
  };
}
// Avisa quem decidiu (Teams DM + push), com teto de 6 s. Nunca lança; só contagens, sem nomes. A resposta já está gravada quando isto roda.
async function planAvisaResposta(p, quem, quemStr, texto, host) {
  const aviso = { teams: null, push: null, tempoEsgotado: false };
  if (!PLAN_HIST.AVISA) return aviso;
  let timer = null;
  try {
    const dest = planQuemDe(p.status === 'aprovado' ? p.aprovado_por : p.devolvido_por);
    if (!dest.email || dest.email === String(quem.email || '').toLowerCase()) return { ...aviso, semDestino: true };
    const msgs = planRespostaMsgs(p, quemStr, texto, host);
    const envio = (async () => {
      let accountId = '';
      try { accountId = (Object.entries(await jiraUsuariosAtivos()).find(([, u]) => String(u.email || '').toLowerCase() === dest.email) || [''])[0]; } catch (e) { /* sem o accountId não há push; o Teams segue pelo e-mail */ }
      if (accountId && accountId === quem.accountId) return 'eu';
      return notificaPessoas([{ accountId, nome: dest.nome, email: dest.email }], () => msgs.teams, { tipo: 'plano', push: () => msgs.push });
    })();
    envio.catch(() => {});   // se perder a corrida, a rejeição tardia não vira erro solto
    const r = await Promise.race([envio, new Promise((ok) => { timer = setTimeout(() => ok(null), 6000); })]);
    if (r === 'eu') return { ...aviso, semDestino: true };
    if (!r) return { ...aviso, tempoEsgotado: true };
    return {
      teams: r.teams ? { enviados: r.teams.enviados || 0, total: r.teams.total || 0, falhas: (r.teams.falhas || []).length, semEmail: (r.teams.semEmail || []).length } : null,
      push: r.push ? { enviados: r.push.enviados || 0, pessoas: r.push.pessoas || 0, semInscricao: r.push.semInscricao || 0, falhas: r.push.falhas || 0 } : null,
      tempoEsgotado: false,
    };
  } catch (e) { return { ...aviso, erro: true }; } finally { clearTimeout(timer); }
}
// historico: a pessoa lê o PRÓPRIO; o de outra pessoa, só gestor. Leitura que falha = 502, nunca uma lista pela metade. Nunca lê o `snapshot`.
async function planHistoricoRota(res, base, headers, quem, b) {
  const alvo = String(b.accountId || quem.accountId || '');
  if (!RE_ALVO_P.test(alvo)) return json(res, 400, { ok: false, erro: 'Pessoa inválida.' });
  const pedido = String(b.semana || '');
  const semana = pedido ? (dataValida(pedido) && planSegunda(pedido)) : '';
  if (pedido && !semana) return json(res, 400, { ok: false, erro: 'Semana inválida.' });
  const meu = alvo === quem.accountId;
  if (!meu && !(await planEhGestor(base, headers, quem))) return json(res, 403, { ok: false, erro: 'Só gestores podem ver o histórico do planejamento de outra pessoa.' });
  try {
    const lidos = await sbRows(await sbFetch(base, headers, `${T_PLAN}?account_id=eq.${encodeURIComponent(alvo)}${semana ? `&semana_inicio=eq.${semana}` : ''}`
      + `&select=id,usuario_nome,semana_inicio,status,versao,total_planejado,aprovado_em,aprovado_por,devolvido_em,devolvido_por,comentario_gestor&order=semana_inicio.desc&limit=${PLAN_HIST.PLANOS + 1}`));
    const planos = lidos.slice(0, PLAN_HIST.PLANOS);
    let hist = []; let truncado = false;
    if (planos.length) {
      const r = await sbFetch(base, headers, `${T_HIST}?planejamento_id=in.(${planos.map((p) => encodeURIComponent(p.id)).join(',')})`
        + `&select=id,planejamento_id,versao,acao,status_anterior,status_novo,executado_por,executado_em,comentario&order=executado_em.desc&limit=${PLAN_HIST.EVENTOS}`, { headers: { Prefer: 'count=exact' } });
      hist = await sbRows(r);
      const total = planTotalDoRange(r.headers.get('content-range'));
      truncado = total == null ? hist.length >= PLAN_HIST.EVENTOS : total > hist.length;
    }
    const lista = planHistoricoDe(planos, hist, { meu }).filter((p) => semana || p.eventos.length);
    const nome = planNomeDono((planos.find((p) => planNomeDono(p.usuario_nome)) || {}).usuario_nome) || (meu ? planNomeDono(quem.nome) : '');
    return json(res, 200, { ok: true, pessoa: { accountId: alvo, nome }, meu, planos: lista, mais: lidos.length > planos.length, truncado });
  } catch (e) { return json(res, 502, { ok: false, erro: 'Não consegui ler o histórico agora — tente de novo.' }); }
}
// responder: só o DONO, só à decisão ATUAL, até 5 vezes. Não altera o plano. Repetir com o mesmo `rid` não grava nem avisa de novo.
async function planResponderRota(req, res, base, headers, quem, b, agora) {
  const chave = b.chave; const rid = b.rid;
  const texto = typeof b.texto === 'string' ? planRespTexto(b.texto) : '';
  if (typeof chave !== 'string' || !RE_CHAVE_DECISAO.test(chave)) return json(res, 400, { ok: false, erro: 'Decisão inválida.' });
  if (typeof rid !== 'string' || !RE_RID.test(rid)) return json(res, 400, { ok: false, erro: 'Identificador do envio inválido — recarregue a página.' });
  if (!texto) return json(res, 400, { ok: false, erro: 'Escreva a resposta.' });
  if (texto.length > PLAN_HIST.RESP_MAX) return json(res, 400, { ok: false, max: PLAN_HIST.RESP_MAX, erro: `A resposta aceita até ${PLAN_HIST.RESP_MAX} caracteres (esta tem ${texto.length}).` });
  if (!quem.accountId) return json(res, 400, { ok: false, erro: 'Identidade sem accountId.' });
  const naoConferi = () => json(res, 502, { ok: false, erro: 'Não consegui conferir o histórico agora — tente de novo.' });
  const naoGravei = () => json(res, 502, { ok: false, erro: 'Não consegui gravar a resposta agora — tente de novo.' });
  const [planoId, quando] = chave.split('|');
  let p;
  try { p = (await sbRows(await sbFetch(base, headers, `${T_PLAN}?id=eq.${encodeURIComponent(planoId)}&account_id=eq.${encodeURIComponent(quem.accountId)}&select=*`)))[0]; } catch (e) { return naoConferi(); }
  if (!p) return json(res, 404, { ok: false, erro: 'Plano não encontrado entre os seus planos.' });
  const dec = planDecisaoAtual(p);
  const lerResps = async () => sbRows(await sbFetch(base, headers, `${T_HIST}?planejamento_id=eq.${encodeURIComponent(p.id)}&acao=eq.resposta&select=id,executado_em,comentario,snapshot&order=executado_em.desc&limit=200`));
  const jaGravada = (h, extra) => json(res, 200, { ok: true, ja: true, ...extra, ...(h.comentario !== texto ? { outroTexto: true } : {}), resposta: { id: h.id, em: h.executado_em, texto: h.comentario },
    plano: planSemEmail(p), aviso: { teams: null, push: null, tempoEsgotado: false } });
  if (!dec || Date.parse(dec.em) !== Date.parse(quando)) {
    // Antes de dizer "mudou": este envio pode já ter sido gravado e só a resposta dele ter se perdido (ja + mudou).
    let minha;
    try { minha = (await lerResps()).find((h) => h.snapshot && h.snapshot.rid === rid); } catch (e) { return naoConferi(); }
    if (minha) return jaGravada(minha, { mudou: true });
    return json(res, 200, { ok: false, mudou: true, registrada: false, erro: 'O plano mudou depois desta decisão (foi reenviado, reaberto ou decidido de novo). Atualize o Inbox.', plano: planSemEmail(p) });
  }
  const quemStr = `${quem.nome || ''} <${quem.email || ''}>`.trim();
  let linha = null; let duvida = false;
  // Cada resposta ocupa uma das 5 vagas da decisão (planRespVaga = a chave primária). 409 = outro pedido ocupou a vaga agora: lê de novo e decide.
  for (let i = 0; i <= PLAN_HIST.RESP_POR_DECISAO + 1 && !linha; i++) {
    let resps;
    try { resps = await lerResps(); } catch (e) { return i ? naoGravei() : naoConferi(); }
    const mesma = resps.find((h) => h.snapshot && h.snapshot.rid === rid);
    if (mesma && duvida) { linha = mesma; break; }   // o banco gravou e só a confirmação se perdeu: segue e avisa
    if (mesma) return jaGravada(mesma);
    if (duvida) return naoGravei();
    const usadas = new Set(resps.map((h) => h.id));
    const daDecisao = resps.filter((h) => Date.parse(h.executado_em) >= Date.parse(dec.em) - PLAN_HIST.FOLGA_MS).length;
    const vaga = Array.from({ length: PLAN_HIST.RESP_POR_DECISAO }, (_, n) => planRespVaga(p.id, dec.em, n)).find((id) => !usadas.has(id));
    if (daDecisao >= PLAN_HIST.RESP_POR_DECISAO || !vaga) {
      return json(res, 200, { ok: false, limite: true, erro: `Você já respondeu ${PLAN_HIST.RESP_POR_DECISAO} vezes a esta decisão — abra o plano ou fale com o gestor.` });
    }
    const nova = { id: vaga, planejamento_id: p.id, versao: p.versao || 1, acao: 'resposta', status_anterior: p.status, status_novo: p.status,
      executado_por: quemStr, executado_em: agora, comentario: texto, snapshot: { rid } };
    try {
      const r = await sbFetch(base, headers, T_HIST, { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify([nova]) });
      if (r.ok) linha = nova;
      else if (r.status !== 409) return naoGravei();
    } catch (e) { duvida = true; }
  }
  if (!linha) return naoGravei();
  const aviso = await planAvisaResposta(p, quem, quemStr, texto, req.headers && req.headers.host);
  return json(res, 200, { ok: true, resposta: { id: linha.id, em: linha.executado_em, texto }, plano: planSemEmail(p), aviso });
}
// O que as pendências do gestor ganham. Cada leitura que falha vira `null` — as pendências respondem como sempre.
const COLS_CONVERSA = 'planejamento_id,versao,acao,executado_por,executado_em,comentario';
async function planConversasDe(base, headers, planos) {   // planos = linhas cruas de jirainsight_plan_semana
  const ids = planos.map((p) => p.id); const porPlano = {};
  for (let i = 0; i < ids.length; i += 100) {
    const rows = await sbRows(await sbFetch(base, headers, `${T_HIST}?planejamento_id=in.(${ids.slice(i, i + 100).map(encodeURIComponent).join(',')})&acao=in.(aprovado,devolvido,resposta)`
      + `&select=${COLS_CONVERSA}&order=executado_em.desc&limit=${PLAN_HIST.EVENTOS}`));
    rows.forEach((h) => { (porPlano[h.planejamento_id] = porPlano[h.planejamento_id] || []).push(h); });
  }
  return Object.fromEntries(planos.map((p) => [p.id, planConversaDe(porPlano[p.id], p)]));
}
async function planRespostasDoTime(base, headers, quem) {
  const desde = new Date(Date.now() - PLAN_HIST.RESP_DIAS * 86400000).toISOString();
  const resp = await sbRows(await sbFetch(base, headers, `${T_HIST}?acao=eq.resposta&executado_em=gte.${encodeURIComponent(desde)}`
    + `&select=planejamento_id,versao,executado_em,comentario&order=executado_em.desc&limit=${PLAN_HIST.RESP_LISTA}`));
  if (!resp.length) return [];
  const ids = [...new Set(resp.map((h) => h.planejamento_id))].map(encodeURIComponent).join(',');
  const [planos, decs] = await Promise.all([
    sbFetch(base, headers, `${T_PLAN}?id=in.(${ids})&select=id,account_id,usuario_nome,semana_inicio,status,versao,aprovado_em,aprovado_por,devolvido_em,devolvido_por`).then(sbRows),
    sbFetch(base, headers, `${T_HIST}?planejamento_id=in.(${ids})&acao=in.(aprovado,devolvido)&select=${COLS_CONVERSA}&order=executado_em.desc&limit=${PLAN_HIST.EVENTOS}`).then(sbRows),
  ]);
  return planRespostasRecentes(resp, planos, decs, { meuEmail: quem.email });
}

async function planejamento(req, res, base, headers) {
  const quem = await planAuth(req);
  if (!quem.ok) return json(res, 401, { ok: false, erro: quem.erro });
  const b = await lerBody(req);
  const acao = String(b.acao || '');
  const agora = new Date().toISOString();

  // ---- meu: plano da pessoa na semana (cria a visão vazia sem gravar nada) ----
  if (acao === 'meu') {
    const semana = planSegunda(b.semana);
    if (!semana) return json(res, 400, { ok: false, erro: 'Semana inválida.' });
    const p = await planDe(base, headers, quem.accountId, semana);
    const [gestorMeu, decisoes] = await Promise.all([planEhGestor(base, headers, quem), planDecisoesMinhas(base, headers, quem.accountId)]);
    if (!p) return json(res, 200, { ok: true, plano: null, gestor: gestorMeu, decisoes });
    const itens = await planItensDe(base, headers, p.id);
    return json(res, 200, { ok: true, plano: planPublico(p, itens), gestor: gestorMeu, decisoes });
  }

  // ---- salvar: substitui os itens do MEU plano (só em elaboração/devolvido) ----
  if (acao === 'salvar') {
    const semana = planSegunda(b.semana);
    if (!semana) return json(res, 400, { ok: false, erro: 'Semana inválida.' });
    const itens = Array.isArray(b.itens) ? b.itens : [];
    // Teto em api/_lib/planItens.js (era 80 até 2026-12-14 — GitHub #273); o painel avisa antes (MP_MAX_ITENS no 04).
    if (itens.length > PLAN_MAX_ITENS) return json(res, 400, { ok: false, max: PLAN_MAX_ITENS, erro: `O plano da semana aceita até ${PLAN_MAX_ITENS} atividades (este tem ${itens.length}). Junte atividades parecidas ou remova alguma.` });
    for (const it of itens) {
      const e = planErroItem(it, semana);
      if (e) return json(res, 400, { ok: false, erro: e });
    }
    let p = await planDe(base, headers, quem.accountId, semana);
    if (p && !['elaboracao', 'devolvido'].includes(p.status)) {
      return json(res, 200, { ok: false, erro: p.status === 'enviado' ? 'Plano aguardando decisão do gestor — retire o envio para editar.' : 'Plano aprovado — use "Reabrir planejamento" para alterar.', plano: planPublico(p) });
    }
    const total = planRound(itens.reduce((s, i) => s + Number(i.horas), 0));
    if (!p) {
      const r = await sbFetch(base, headers, T_PLAN, {
        method: 'POST', headers: { Prefer: 'return=representation' },
        body: JSON.stringify([{
          account_id: quem.accountId, usuario_nome: quem.nome || '', usuario_email: quem.email || '',
          semana_inicio: semana, status: 'elaboracao', versao: 1, total_planejado: total,
          created_at: agora, updated_at: agora,
        }]),
      });
      p = (await sbRows(r))[0];
    } else {
      const upd = await planPatch(base, headers, p.id, b.base || '', {
        total_planejado: total, usuario_nome: quem.nome || p.usuario_nome, usuario_email: quem.email || p.usuario_email,
      });
      if (!upd) {
        const atual = await planDe(base, headers, quem.accountId, semana);
        const its = atual ? await planItensDe(base, headers, atual.id) : [];
        return json(res, 200, { ok: false, conflito: true, erro: 'O plano foi alterado em outra aba/navegador — recarregado para você conferir.', plano: planPublico(atual, its) });
      }
      p = upd;
    }
    await sbFetch(base, headers, `${T_ITENS}?planejamento_id=eq.${p.id}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
    if (itens.length) {
      await sbRows(await sbFetch(base, headers, T_ITENS, {
        method: 'POST', headers: { Prefer: 'return=representation' },
        body: JSON.stringify(itens.map((i, ix) => ({
          planejamento_id: p.id, data: i.data, projeto: String(i.projeto).toUpperCase(),
          descricao: String(i.descricao).trim().slice(0, 300), categoria: String(i.categoria || '').trim().slice(0, 60),
          horas_planejadas: planRound(i.horas), observacao: String(i.observacao || '').trim().slice(0, 500),
          ordem: Number.isFinite(+i.ordem) ? +i.ordem : ix,
        }))),
      }));
    }
    const its = await planItensDe(base, headers, p.id);
    return json(res, 200, { ok: true, plano: planPublico(p, its) });
  }

  // ---- enviar / retirar / reabrir: transições do MEU plano ----
  if (acao === 'enviar' || acao === 'retirar' || acao === 'reabrir') {
    const semana = planSegunda(b.semana);
    const p = semana ? await planDe(base, headers, quem.accountId, semana) : null;
    if (!p) return json(res, 400, { ok: false, erro: 'Plano não encontrado.' });
    const itens = await planItensDe(base, headers, p.id);
    let campos = null; let hist = null;
    if (acao === 'enviar') {
      if (!['elaboracao', 'devolvido'].includes(p.status)) return json(res, 200, { ok: false, erro: 'Este plano não está em edição.', plano: planPublico(p) });
      if (!itens.length) return json(res, 400, { ok: false, erro: 'Adicione pelo menos uma atividade antes de enviar.' });
      campos = { status: 'enviado', enviado_em: agora };
      hist = { acao: p.status === 'devolvido' ? 'reenviado' : 'enviado', snap: true };
    } else if (acao === 'retirar') {
      if (p.status !== 'enviado') return json(res, 200, { ok: false, erro: 'O plano não está aguardando decisão.', plano: planPublico(p) });
      campos = { status: 'elaboracao' };
      hist = { acao: 'envio_retirado', snap: false };
    } else {
      if (p.status !== 'aprovado') return json(res, 200, { ok: false, erro: 'Só planos aprovados precisam ser reabertos.', plano: planPublico(p) });
      campos = { status: 'elaboracao', versao: (p.versao || 1) + 1 };
      hist = { acao: 'reaberto', snap: true };
    }
    const upd = await planPatch(base, headers, p.id, b.base || '', campos);
    if (!upd) {
      const atual = await planDe(base, headers, quem.accountId, semana);
      return json(res, 200, { ok: false, conflito: true, erro: 'O plano mudou em outra aba — recarregue.', plano: planPublico(atual, atual ? await planItensDe(base, headers, atual.id) : []) });
    }
    const histOk = await planHist(base, headers, {
      planejamento_id: p.id, versao: p.versao || 1, acao: hist.acao,
      status_anterior: p.status, status_novo: campos.status, executado_por: `${quem.nome || ''} <${quem.email || ''}>`.trim(),
      executado_em: agora, comentario: '',
      snapshot: hist.snap ? { total: Number(p.total_planejado) || 0, itens } : null,
    });
    return json(res, 200, { ok: true, plano: planPublico(upd, itens), ...(histOk ? {} : { hist: false }) });
  }

  // ---- semana: totais/status dos planos de uma semana OU faixa (visão de equipe) ----
  if (acao === 'semana') {
    const de = planSegunda(b.de || b.semana);
    const ate = planSegunda(b.ate || b.semana) || de;
    if (!de) return json(res, 400, { ok: false, erro: 'Semana inválida.' });
    const rows = await sbRows(await sbFetch(base, headers,
      `${T_PLAN}?semana_inicio=gte.${de}&semana_inicio=lte.${ate}&select=account_id,usuario_nome,status,versao,total_planejado,enviado_em,semana_inicio`));
    return json(res, 200, { ok: true, planos: rows.map((p) => ({ accountId: p.account_id, nome: p.usuario_nome, status: p.status, versao: p.versao, total: Number(p.total_planejado) || 0, enviadoEm: p.enviado_em, semana: p.semana_inicio })) });
  }

  // ---- relatorio: planos + itens num intervalo de semanas (o realizado o front
  //      junta via /api/tempo, agrupando accountId + data + projeto).
  //      ABERTO a todos os usuários identificados (pedido de 2026-08-17):
  //      os relatórios são do time; só DECIDIR (aprovar/devolver) e listar
  //      pendências seguem restritos ao gestor. ----
  if (acao === 'relatorio') {
    const de = planSegunda(b.de); const ate = planSegunda(b.ate) || de;
    if (!de) return json(res, 400, { ok: false, erro: 'Período inválido.' });
    const rows = await sbRows(await sbFetch(base, headers,
      `${T_PLAN}?semana_inicio=gte.${de}&semana_inicio=lte.${ate}&select=*&order=semana_inicio.asc`));
    const ids = rows.map((p) => p.id);
    // Em páginas: o time inteiro em várias semanas passa fácil das 1000 linhas que o Supabase devolve de uma vez (GitHub #273).
    const itens = await planItensLe({ base, headers, tabela: T_ITENS, ids, select: 'planejamento_id,data,projeto,descricao,categoria,horas_planejadas' });
    const porPlan = {};
    itens.forEach((i) => { (porPlan[i.planejamento_id] = porPlan[i.planejamento_id] || []).push(i); });
    return json(res, 200, { ok: true, planos: rows.map((p) => planPublico(p, porPlan[p.id] || [])) });
  }


  // ---- visto: marca decisões do MEU plano como vistas (qualquer pessoa identificada; só a PRÓPRIA linha `planav_<accountId>`) ----
  if (acao === 'visto') {
    const chaves = b.chaves;
    if (!Array.isArray(chaves) || !chaves.length || chaves.length > 20 || !chaves.every((k) => typeof k === 'string' && RE_CHAVE_DECISAO.test(k))) {
      return json(res, 400, { ok: false, erro: 'Chaves inválidas.' });
    }
    if (!quem.accountId) return json(res, 400, { ok: false, erro: 'Identidade sem accountId.' });
    try {
      const id = planAvLinha(quem.accountId);
      const rows = await sbRows(await sbFetch(base, headers, `${TABELA}?id=eq.${encodeURIComponent(id)}&select=data`));
      const vistos = planVistosMescla((rows[0] && rows[0].data && rows[0].data.vistos) || {}, chaves, agora);
      const r = await sbFetch(base, headers, `${TABELA}?on_conflict=id`, {
        method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify([{ id, data: { v: 1, vistos }, updated_at: agora }]),
      });
      if (!r.ok) throw new Error(`Supabase ${r.status}`);
      return json(res, 200, { ok: true, vistos: Object.keys(vistos).length });
    } catch (e) { return json(res, 502, { ok: false, erro: 'Não consegui gravar agora — tente de novo.' }); }
  }

  // ---- historico / responder (R307): qualquer pessoa identificada, sobre o PRÓPRIO plano (o histórico de outra pessoa, só gestor) ----
  if (acao === 'historico') return planHistoricoRota(res, base, headers, quem, b);
  if (acao === 'responder') return planResponderRota(req, res, base, headers, quem, b, agora);

  // ---- Daqui para baixo: ações de GESTOR (ou dono, no caso do "ver") ----
  const gestor = await planEhGestor(base, headers, quem);

  if (acao === 'ver') {
    const semana = planSegunda(b.semana);
    const alvo = String(b.accountId || quem.accountId);
    if (alvo !== quem.accountId && !gestor) return json(res, 403, { ok: false, erro: 'Só gestores podem ver o planejamento de outra pessoa.' });
    const p = semana ? await planDe(base, headers, alvo, semana) : null;
    if (!p) return json(res, 200, { ok: true, plano: null });
    const [itens, hist] = await Promise.all([
      planItensDe(base, headers, p.id),
      sbRows(await sbFetch(base, headers, `${T_HIST}?planejamento_id=eq.${p.id}&select=versao,acao,status_anterior,status_novo,executado_por,executado_em,comentario&order=executado_em.desc&limit=40`)),
    ]);
    return json(res, 200, { ok: true, plano: planPublico(p, itens), historico: hist });
  }

  if (!gestor) return json(res, 403, { ok: false, erro: 'Ação restrita aos gestores do planejamento (configure em ⚙️ Configurações).' });

  // ---- pendencias: planos enviados aguardando decisão (com itens) ----
  if (acao === 'pendencias') {
    const rows = await sbRows(await sbFetch(base, headers, `${T_PLAN}?status=eq.enviado&select=*&order=enviado_em.asc`));
    const extras = Promise.all([
      planConversasDe(base, headers, rows).catch(() => null),
      planRespostasDoTime(base, headers, quem).catch(() => null),
    ]);
    const out = [];
    for (const p of rows) out.push(planPublico(p, await planItensDe(base, headers, p.id)));
    const [conversas, respostas] = await extras;   // 💬 a última decisão e as respostas a ela, por plano · respostas dos últimos 14 dias (R307)
    return json(res, 200, { ok: true, pendencias: out.map((p) => ({ ...p, conversa: conversas ? conversas[p.id] : null })), respostas });
  }

  // ---- decidir: aprovar ou devolver (comentário obrigatório na devolução) ----
  if (acao === 'decidir') {
    const id = String(b.id || '');
    const decisao = String(b.decisao || '');
    const comentario = String(b.comentario || '').trim().slice(0, 800);
    if (!/^[0-9a-f-]{36}$/.test(id)) return json(res, 400, { ok: false, erro: 'Plano inválido.' });
    if (!['aprovar', 'devolver'].includes(decisao)) return json(res, 400, { ok: false, erro: 'Decisão inválida.' });
    if (decisao === 'devolver' && !comentario) return json(res, 400, { ok: false, erro: 'Informe o motivo da devolução (comentário obrigatório).' });
    const rows = await sbRows(await sbFetch(base, headers, `${T_PLAN}?id=eq.${id}&select=*`));
    const p = rows[0];
    if (!p) return json(res, 404, { ok: false, erro: 'Plano não encontrado.' });
    if (p.status !== 'enviado') return json(res, 200, { ok: false, erro: 'Este plano não está mais aguardando decisão.', plano: planPublico(p) });
    const quemStr = `${quem.nome || ''} <${quem.email || ''}>`.trim();
    const campos = decisao === 'aprovar'
      ? { status: 'aprovado', aprovado_em: agora, aprovado_por: quemStr, comentario_gestor: comentario }
      : { status: 'devolvido', devolvido_em: agora, devolvido_por: quemStr, comentario_gestor: comentario };
    const upd = await planPatch(base, headers, p.id, b.base || '', campos);
    if (!upd) return json(res, 200, { ok: false, conflito: true, erro: 'O plano mudou enquanto você decidia — recarregue as pendências.' });
    const itens = await planItensDe(base, headers, p.id);
    const histOk = await planHist(base, headers, {
      planejamento_id: p.id, versao: p.versao || 1, acao: decisao === 'aprovar' ? 'aprovado' : 'devolvido',
      status_anterior: 'enviado', status_novo: campos.status, executado_por: quemStr,
      executado_em: agora, comentario, snapshot: { total: Number(p.total_planejado) || 0, itens },
    });
    // 🔔 Avisa o DONO do plano (Teams DM, se houver TEAMS_DM_WEBHOOK_URL, + Web Push do iPad). Nunca derruba a decisão: aguarda o aviso com teto
    // de 6 s (o Teams tem 4,5 s e o push 4 s, em paralelo) e DIZ o resultado na resposta — a função da Vercel congela ao responder, então
    // um aviso deixado para trás se perderia em silêncio. O Teams leva o motivo (≤ 300 caracteres) e quem decidiu; o push NÃO leva o motivo
    // (tela bloqueada); a resposta só traz contagens, sem nomes. O Inbox do dono não depende de nenhum dos dois.
    let aviso = { teams: null, push: null, tempoEsgotado: false };
    try {
      const msgs = planAvisoMsgs(p, decisao === 'aprovar', quemStr, comentario, req.headers && req.headers.host);
      const envio = notificaPessoas([{ accountId: p.account_id, nome: p.usuario_nome || '', email: p.usuario_email || '' }], () => msgs.teams, { tipo: 'plano', push: () => msgs.push });
      envio.catch(() => {});   // se perder a corrida, a rejeição tardia não vira erro solto
      const r = await Promise.race([envio, new Promise((res2) => setTimeout(() => res2(null), 6000))]);
      if (r) aviso = {
        teams: r.teams ? { enviados: r.teams.enviados || 0, total: r.teams.total || 0, falhas: (r.teams.falhas || []).length, semEmail: (r.teams.semEmail || []).length } : null,
        push: r.push ? { enviados: r.push.enviados || 0, pessoas: r.push.pessoas || 0, semInscricao: r.push.semInscricao || 0, falhas: r.push.falhas || 0 } : null,
        tempoEsgotado: false,
      };
      else aviso.tempoEsgotado = true;
    } catch (e) { aviso.erro = true; /* o aviso é cortesia: a decisão já foi gravada */ }
    return json(res, 200, { ok: true, plano: planPublico(upd, itens), aviso, ...(histOk ? {} : { hist: false }) });
  }

  return json(res, 400, { ok: false, erro: 'Ação desconhecida.' });
}

// ============================================================================
// 📆 Hoje — o planejamento do DIA de cada pessoa (POST /api/config?dia=1, 2026-10-21, a pedido do usuário:
// "usar o Jira Insight como ponto central de planejamento do dia, incluindo controle da agenda e priorização").
// Modelo (um JSON por pessoa e dia, linha `dia_<accountId>_<AAAA-MM-DD>` desta tabela):
//   { st:'rascunho'|'planejado'|'fechado', planejadoEm, fechadoEm, nota,
//     plan1, fech1 (carimbos do SERVIDOR, 2026-11-16: a 1ª vez que a linha foi gravada planejada / fechada — o cliente não os manda nem os muda;
//     alimentam a 🧭 Disciplina do time, api/_lib/disciplina.js; linhas antigas caem em planejadoEm/fechadoEm),
//     itens:[{ id, k (ticket|''), t (texto), p (projeto|''), est (seg), feito, feitoEm, ini ('HH:MM'|''),
//              orig ('plano'|'venc'|'hoje'|'prio'|'andamento'|'reuniao'|'ontem'|'manual'|'busca'), ev (evento da agenda|''),
//              nota, movido ('AAAA-MM-DD'|'') }] }
// Regras: o dono (accountId do token validado) só lê/grava o PRÓPRIO dia; `time` lista o dia do time só para
// gestores (planEhGestor); trava otimista pelo updated_at (base) como o planejamento semanal; nada vai para a
// config compartilhada (ela desce inteira para o navegador de todo o time).
const DIA_ST = ['rascunho', 'planejado', 'fechado'];
const DIA_ORIG = ['plano', 'venc', 'hoje', 'prio', 'andamento', 'reuniao', 'ontem', 'manual', 'busca'];
const RE_ISSUE_D = /^[A-Za-z][A-Za-z0-9_]*-\d+$/;
const RE_HORA_D = /^([01]\d|2[0-3]):[0-5]\d$/;
const DIA_MAX_ITENS = 60;
const diaId = (acc, d) => `dia_${acc}_${d}`;
const diaHojeSP = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
function diaValido(d) {
  if (!RE_DATA_P.test(String(d || ''))) return false;
  const h = diaHojeSP(); return d >= addDiasIso(h, -400) && d <= addDiasIso(h, 60);
}
// Normaliza e valida o dia vindo do cliente; devolve { ok, dia } ou { ok:false, erro }.
function diaLimpa(b) {
  const src = (b && typeof b === 'object') ? b : {};
  const st = DIA_ST.includes(src.st) ? src.st : 'rascunho';
  const itensSrc = Array.isArray(src.itens) ? src.itens : [];
  if (itensSrc.length > DIA_MAX_ITENS) return { ok: false, erro: `Máximo de ${DIA_MAX_ITENS} itens num dia.` };
  const ids = new Set();
  const itens = [];
  for (const it of itensSrc) {
    if (!it || typeof it !== 'object') return { ok: false, erro: 'Item inválido.' };
    let id = String(it.id || '').trim().slice(0, 24);
    if (!/^[A-Za-z0-9_-]{1,24}$/.test(id) || ids.has(id)) id = `i${Math.random().toString(36).slice(2, 9)}`;
    ids.add(id);
    const k = String(it.k || '').trim().toUpperCase();
    if (k && !RE_ISSUE_D.test(k)) return { ok: false, erro: `Ticket inválido: ${k.slice(0, 30)}.` };
    const t = String(it.t || '').trim().slice(0, 200);
    if (!k && !t) return { ok: false, erro: 'Item sem ticket e sem texto.' };
    const p = String(it.p || (k ? k.split('-')[0] : '')).trim().toUpperCase().slice(0, 20);
    if (p && !RE_PROJ_P.test(p)) return { ok: false, erro: 'Projeto inválido.' };
    const est = Math.round(Number(it.est) || 0);
    if (est < 0 || est > 24 * 3600) return { ok: false, erro: 'Estimativa fora do limite (0 a 24 h).' };
    const ini = String(it.ini || '').trim();
    if (ini && !RE_HORA_D.test(ini)) return { ok: false, erro: 'Hora do bloco inválida (use HH:MM).' };
    const movido = String(it.movido || '').slice(0, 10);
    if (movido && !RE_DATA_P.test(movido)) return { ok: false, erro: 'Data de "movido" inválida.' };
    itens.push({
      id, k, t, p, est, feito: !!it.feito, feitoEm: diaIso(it.feitoEm), ini,
      orig: DIA_ORIG.includes(it.orig) ? it.orig : 'manual', ev: String(it.ev || '').slice(0, 200),
      nota: String(it.nota || '').slice(0, 300), movido,
    });
  }
  return { ok: true, dia: {
    st, itens, nota: String(src.nota || '').slice(0, 1000),
    planejadoEm: diaIso(src.planejadoEm), fechadoEm: diaIso(src.fechadoEm),
  } };
}
// Carimbo de data/hora vindo do cliente: só um ISO de verdade entra (qualquer outro texto vira '').
function diaIso(v) { const s = String(v || '').slice(0, 30); return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})?$/.test(s) ? s : ''; }
function diaPublico(row, acc) {
  if (!row || !row.data) return null;
  const d = String(row.id || '').slice(`dia_${acc}_`.length);
  return { d, rev: row.updated_at || '', ...(row.data || {}), nome: undefined, email: undefined };
}
async function planejamentoDia(req, res, base, headers) {
  const quem = await planAuth(req);
  if (!quem.ok) return json(res, 401, { ok: false, erro: quem.erro });
  const acc = String(quem.accountId || '');
  if (!acc) return json(res, 401, { ok: false, erro: 'Sem accountId no Jira.' });
  const b = await lerBody(req);
  const acao = String(b.acao || '');
  const agora = new Date().toISOString();
  const emMs = (s) => { const t = Date.parse(String(s || '')); return Number.isFinite(t) ? t : null; };

  // ---- ler: os meus dias num intervalo (até 14 dias) ----
  if (acao === 'ler') {
    const de = String(b.de || b.d || '').slice(0, 10); const ate = String(b.ate || b.d || de).slice(0, 10);
    if (!RE_DATA_P.test(de) || !RE_DATA_P.test(ate) || ate < de || addDiasIso(de, 14) < ate) return json(res, 400, { ok: false, erro: 'Intervalo inválido (até 14 dias).' });
    // faixa gte/lte sobre o id (mesmo prefixo e mesmo formato de data em todas as linhas: a collation não muda a ordem dos
    // dígitos) + limite de 15 linhas (14 dias + 1) e a data conferida aqui também
    const rows = await sbRows(await sbFetch(base, headers,
      `${TABELA}?id=gte.${encodeURIComponent(diaId(acc, de))}&id=lte.${encodeURIComponent(diaId(acc, ate))}&select=id,data,updated_at&order=id.asc&limit=15`));
    const dias = (Array.isArray(rows) ? rows : []).filter((r) => String(r.id || '').startsWith(`dia_${acc}_`)).map((r) => diaPublico(r, acc)).filter((x) => x && RE_DATA_P.test(x.d) && x.d >= de && x.d <= ate);
    return json(res, 200, { ok: true, dias });
  }

  // ---- salvar: substitui o MEU dia (trava otimista pelo updated_at em que o cliente se baseou) ----
  if (acao === 'salvar') {
    const d = String(b.d || '').slice(0, 10);
    if (!diaValido(d)) return json(res, 400, { ok: false, erro: 'Dia inválido.' });
    const lim = diaLimpa(b.dia);
    if (!lim.ok) return json(res, 400, { ok: false, erro: lim.erro });
    const id = diaId(acc, d);
    const atual = (await sbRows(await sbFetch(base, headers, `${TABELA}?id=eq.${encodeURIComponent(id)}&select=id,data,updated_at`)))[0] || null;
    const baseRev = String(b.base || '');
    if (atual && atual.updated_at && emMs(baseRev) !== emMs(atual.updated_at)) {
      return json(res, 200, { ok: false, conflito: true, erro: 'O seu dia foi alterado em outra aba/aparelho — recarregado para você conferir.', dia: diaPublico(atual, acc) });
    }
    if (!atual && baseRev) {
      // o cliente acha que existe uma linha (base) e ela sumiu: não grava por cima às cegas
      return json(res, 200, { ok: false, conflito: true, erro: 'O seu dia foi removido em outro lugar — recarregado.', dia: null });
    }
    // Carimbos do SERVIDOR (🧭 Disciplina): a 1ª gravação planejada/fechada fica para sempre — replanejar à tarde ou reabrir não os muda.
    // Dia LEGADO (gravado antes dos carimbos, sem plan1/fech1): vale o planejadoEm/fechadoEm que JÁ ESTAVA na linha (gravado na época,
    // antes desta edição) — senão editar hoje um dia planejado ontem carimbaria hoje e apagaria o dia do histórico (revisão do PR #229).
    const ant = (atual && atual.data) || {};
    const legP = (ant.planejadoEm && ant.st && ant.st !== 'rascunho') ? diaIso(ant.planejadoEm) : '';
    const legF = ant.fechadoEm ? diaIso(ant.fechadoEm) : '';   // fechadoEm gravado = fechou naquela hora (reabrir depois não apaga)
    const plan1 = ant.plan1 || legP || ((lim.dia.planejadoEm && lim.dia.st !== 'rascunho') ? agora : '');
    const fech1 = ant.fech1 || legF || (lim.dia.st === 'fechado' ? agora : '');
    const data = { ...lim.dia, nome: quem.nome || '', email: quem.email || '', ...(plan1 ? { plan1 } : {}), ...(fech1 ? { fech1 } : {}) };
    if (JSON.stringify(data).length > 65536) return json(res, 413, { ok: false, erro: 'Dia grande demais.' });
    let row;
    if (atual) {
      // o filtro pelo updated_at lido é a trava de verdade (linha sem updated_at: `is.null` — nunca PATCH sem filtro)
      const filtro = atual.updated_at ? `&updated_at=eq.${encodeURIComponent(atual.updated_at)}` : '&updated_at=is.null';
      const rows = await sbRows(await sbFetch(base, headers, `${TABELA}?id=eq.${encodeURIComponent(id)}${filtro}`, {
        method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ data, updated_at: agora }),
      }));
      row = rows[0] || null;
      if (!row) {   // a rev mudou entre a leitura e a escrita (outra aba gravou agora)
        const dep = (await sbRows(await sbFetch(base, headers, `${TABELA}?id=eq.${encodeURIComponent(id)}&select=id,data,updated_at`)))[0] || null;
        return json(res, 200, { ok: false, conflito: true, erro: 'O seu dia foi alterado em outra aba/aparelho — recarregado.', dia: diaPublico(dep, acc) });
      }
    } else {
      // criação: duas abas criando o mesmo dia ao mesmo tempo → a 2ª não vira "Supabase 409" cru, vira conflito com a linha da 1ª
      const rows = await sbRows(await sbFetch(base, headers, `${TABELA}?on_conflict=id`, {
        method: 'POST', headers: { Prefer: 'return=representation,resolution=ignore-duplicates' }, body: JSON.stringify([{ id, data, updated_at: agora }]),
      }));
      row = rows[0] || null;
      if (!row) {
        const dep = (await sbRows(await sbFetch(base, headers, `${TABELA}?id=eq.${encodeURIComponent(id)}&select=id,data,updated_at`)))[0] || null;
        return json(res, 200, { ok: false, conflito: true, erro: 'O seu dia acabou de ser criado em outra aba/aparelho — recarregado.', dia: diaPublico(dep, acc) });
      }
    }
    return json(res, 200, { ok: true, dia: diaPublico({ id, data: row.data || data, updated_at: row.updated_at || agora }, acc) });
  }

  // ---- time: o dia de todo mundo (só gestores) ----
  if (acao === 'time') {
    const d = String(b.d || '').slice(0, 10);
    if (!RE_DATA_P.test(d)) return json(res, 400, { ok: false, erro: 'Dia inválido.' });
    if (!(await planEhGestor(base, headers, quem))) return json(res, 403, { ok: false, erro: 'Só gestores veem o dia do time.' });
    const rows = await sbRows(await sbFetch(base, headers, `${TABELA}?id=like.dia_*_${d}&select=id,data,updated_at&limit=200`));
    const pessoas = (Array.isArray(rows) ? rows : []).map((r) => {
      const m = /^dia_(.+)_(\d{4}-\d{2}-\d{2})$/.exec(String(r.id || '')); if (!m || m[2] !== d) return null;
      const x = r.data || {}; const itens = Array.isArray(x.itens) ? x.itens : [];
      return { accountId: m[1], nome: x.nome || '', st: x.st || 'rascunho', n: itens.length, feitos: itens.filter((i) => i && i.feito).length,
        estSeg: itens.reduce((s, i) => s + (Number(i && i.est) || 0), 0), planejadoEm: x.planejadoEm || '', fechadoEm: x.fechadoEm || '', atualizadoEm: r.updated_at || '' };
    }).filter(Boolean);
    return json(res, 200, { ok: true, d, pessoas });
  }

  return json(res, 400, { ok: false, erro: 'Ação desconhecida.' });
}

// ============================================================================
// 📋 Status report do projeto — a SITUAÇÃO do projeto (GET/POST /api/config?sr=…, 2026-11-05, a pedido do usuário:
// "todo mundo tem a mesma visão de qual é a situação do projeto"). Uma linha `sr_<KEY>` por projeto nesta tabela
// (o GET normal só devolve `default`, então isto nunca desce com a config para o navegador de todo o time):
//   { saude:'verde'|'amarelo'|'vermelho'|'' ('' = sem override manual), resumo, proximos:[{t, quando, quem}] (≤ 10), riscos,
//     atualizadoEm, por:{accountId, nome} (SEMPRE do servidor), hist:[{em, por, saude, resumo}] (≤ 12, só quando saude/resumo mudou) }
// Leitura: pública (nada de R$ nem dado pessoal). Escrita: identidade conferida no Jira (planAuth) + trava otimista pelo updated_at.
// D2 (usuário): qualquer pessoa identificada edita; SR_SO_GESTORES=true restringe a gestores e gerentes do projeto.
// ============================================================================
const SR_SO_GESTORES = false;
const RE_SAUDE_SR = /^(verde|amarelo|vermelho|)$/;
const srId = (p) => `sr_${p}`;
function srLimpa(src) {
  const s = (src && typeof src === 'object') ? src : {};
  const saude = s.saude == null ? '' : String(s.saude);
  if (!RE_SAUDE_SR.test(saude)) return { ok: false, erro: 'Semáforo inválido.' };
  const proxSrc = Array.isArray(s.proximos) ? s.proximos : [];
  if (proxSrc.length > 10) return { ok: false, erro: 'Máximo de 10 próximos passos.' };
  const proximos = [];
  for (const it of proxSrc) {
    if (!it || typeof it !== 'object') continue;
    const t = String(it.t || '').trim().slice(0, 200);
    if (!t) continue;
    const quando = RE_DATA_P.test(String(it.quando || '')) ? String(it.quando) : '';
    proximos.push({ t, quando, quem: String(it.quem || '').trim().slice(0, 80) });
  }
  return { ok: true, dados: {
    saude,
    resumo: String(s.resumo == null ? '' : s.resumo).slice(0, 1500),
    proximos,
    riscos: String(s.riscos == null ? '' : s.riscos).slice(0, 1000),
  } };
}
const srEmMs = (s) => { const t = Date.parse(String(s || '')); return Number.isFinite(t) ? t : null; };
const srLeLinha = async (base, headers, id) => (await sbRows(await sbFetch(base, headers, `${TABELA}?id=eq.${encodeURIComponent(id)}&select=id,data,updated_at`)))[0] || null;
// Grava a situação (`sr_<KEY>`) com a trava otimista pelo updated_at — o miolo do `acao:'salvar'`, extraído para o 📌 registro semanal reusar (api/_lib/statusRegistro.js).
// `dados` já passou pelo srLimpa; `quem` = {accountId, nome}; `baseRev` = o updated_at em que o cliente se baseou. → { status, corpo } (os MESMOS do salvar). Lança se o banco falha.
async function srGravaSituacao(base, headers, proj, dados, quem, baseRev) {
  const acc = String(quem.accountId || '');
  const id = srId(proj);
  const agora = new Date().toISOString();
  const atual = await srLeLinha(base, headers, id);
  baseRev = String(baseRev || '');
  const conflito = (row) => ({ status: 200, corpo: {
    ok: false, conflito: true,
    erro: 'A situação deste projeto foi alterada por outra pessoa — recarregada para você conferir.',
    atual: { rev: row ? (row.updated_at || '') : '', dados: row ? (row.data || null) : null },
  } });
  if (atual && atual.updated_at && srEmMs(baseRev) !== srEmMs(atual.updated_at)) return conflito(atual);
  if (!atual && baseRev) return conflito(null);   // o cliente acha que há linha e ela sumiu: não grava às cegas
  const ant = (atual && atual.data && typeof atual.data === 'object') ? atual.data : {};
  const histAnt = Array.isArray(ant.hist) ? ant.hist : [];
  const mudou = !atual || String(ant.saude || '') !== dados.saude || String(ant.resumo || '') !== dados.resumo;
  const hist = mudou
    ? [{ em: agora, por: quem.nome || '', saude: dados.saude, resumo: dados.resumo.slice(0, 300) }, ...histAnt].slice(0, 12)
    : histAnt.slice(0, 12);
  const data = { ...dados, atualizadoEm: agora, por: { accountId: acc, nome: quem.nome || '' }, hist };
  if (JSON.stringify(data).length > 32768) return { status: 413, corpo: { ok: false, erro: 'Situação grande demais.' } };
  let row;
  if (atual) {
    const filtro = atual.updated_at ? `&updated_at=eq.${encodeURIComponent(atual.updated_at)}` : '&updated_at=is.null';
    const rows = await sbRows(await sbFetch(base, headers, `${TABELA}?id=eq.${encodeURIComponent(id)}${filtro}`, {
      method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ data, updated_at: agora }),
    }));
    row = rows[0] || null;
    if (!row) return conflito(await srLeLinha(base, headers, id));   // outra aba gravou entre a leitura e a escrita
  } else {
    const rows = await sbRows(await sbFetch(base, headers, `${TABELA}?on_conflict=id`, {
      method: 'POST', headers: { Prefer: 'return=representation,resolution=ignore-duplicates' }, body: JSON.stringify([{ id, data, updated_at: agora }]),
    }));
    row = rows[0] || null;
    if (!row) return conflito(await srLeLinha(base, headers, id));   // duas abas criando ao mesmo tempo
  }
  return { status: 200, corpo: { ok: true, proj, rev: row.updated_at || agora, dados: row.data || data } };
}
// O gate de quem edita a situação (`SR_SO_GESTORES`) — UM só, usado pelo `salvar` e pelo 📌 registro semanal (que também grava a situação).
async function srPodeEditarSituacao(base, headers, quem, proj) {
  if (!SR_SO_GESTORES) return true;
  let cfg = {};
  try { cfg = ((await sbRows(await sbFetch(base, headers, `${TABELA}?id=eq.${ID}&select=data`)))[0] || {}).data || {}; } catch (e) { /* sem config → só gestor legado */ }
  return (await planEhGestor(base, headers, quem)) || meusProjetos(cfg, String(quem.accountId || ''), quem.email).includes(proj);
}
async function statusReportRow(req, res, base, headers) {
  if (req.method !== 'POST') {
    const proj = String((req.query && req.query.sr) || '').toUpperCase();
    if (!RE_PROJ_P.test(proj)) return json(res, 400, { ok: false, erro: 'Projeto inválido.' });
    const row = await srLeLinha(base, headers, srId(proj));
    res.setHeader('Cache-Control', 'no-store');
    return json(res, 200, { ok: true, proj, rev: row ? (row.updated_at || '') : '', dados: row ? (row.data || null) : null });
  }
  const quem = await planAuth(req);
  if (!quem.ok) return json(res, 401, { ok: false, erro: quem.erro });
  const acc = String(quem.accountId || '');
  if (!acc) return json(res, 401, { ok: false, erro: 'Sem accountId no Jira.' });
  const b = await lerBody(req);
  const proj = String(b.proj || '').trim().toUpperCase();
  if (!RE_PROJ_P.test(proj)) return json(res, 400, { ok: false, erro: 'Projeto inválido.' });
  if (String(b.acao || '') !== 'salvar') return json(res, 400, { ok: false, erro: 'Ação desconhecida.' });
  if (!(await srPodeEditarSituacao(base, headers, quem, proj))) return json(res, 403, { ok: false, erro: 'Só gestores e gerentes do projeto editam a situação.' });
  const lim = srLimpa(b.dados);
  if (!lim.ok) return json(res, 400, { ok: false, erro: lim.erro });
  const r = await srGravaSituacao(base, headers, proj, lim.dados, { accountId: acc, nome: quem.nome || '' }, b.base);
  return json(res, r.status, r.corpo);
}

// ============================================================================
// 📌 Registro semanal do status report (GET/POST /api/config?srreg=…, 2026-12-11) — regras, formato e respostas em api/_lib/statusRegistro.js.
// Identidade obrigatória (inclusive no GET): o repositório é público e o painel abre sem login. A situação `sr_<KEY>` é gravada pela MESMA srGravaSituacao do salvar.
// ============================================================================
async function srrRota(req, res, base, headers) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'POST') return json(res, 405, { ok: false, erro: 'Use GET ou POST' });
  const quem = await planAuth(req);
  if (!quem.ok) return json(res, 401, { ok: false, erro: quem.erro });
  const acc = String(quem.accountId || '');
  if (!acc) return json(res, 401, { ok: false, erro: 'Sem accountId no Jira.' });
  const b = req.method === 'POST' ? await lerBody(req) : {};
  const nome = String(quem.nome || String(quem.email || '').split('@')[0] || 'alguém');   // nunca o accountId: o nome sai na resposta pública
  const eu = { accountId: acc, nome };
  try {
    const r = await srrAtende({
      metodo: req.method, query: req.query || {}, corpo: b, quem: eu, ctx: { base, headers }, hoje: spHoje(),
      gravaSituacao: async (proj, dadosBrutos, baseSit) => {
        if (!(await srPodeEditarSituacao(base, headers, quem, proj))) return { status: 403, corpo: { ok: false, erro: 'Só gestores e gerentes do projeto editam a situação.' } };
        const lim = srLimpa(dadosBrutos);
        if (!lim.ok) return { status: 400, corpo: { ok: false, erro: lim.erro } };
        return srGravaSituacao(base, headers, proj, lim.dados, eu, baseSit);
      },
    });
    return json(res, r.status, r.corpo);
  } catch (e) { return json(res, 502, { ok: false, erro: 'Não consegui acessar os registros do status report agora.' }); }
}

// 🧭 Leitura em lote das situações (GET /api/config?srs=1, R262): o cockpit "Meus projetos" lê todas as linhas `sr_<KEY>` de uma vez em vez
// de uma chamada `?sr=KEY` por projeto. O `_` do LIKE é curinga (pega `srhist_…`), por isso o regex confere a chave de verdade.
// Devolve só o resumo do semáforo — nunca `hist`, nunca o accountId de quem escreveu.
const SRS_LIMITE = 1000;
const RE_SR_ID = /^sr_([A-Z][A-Z0-9_]*)$/;
async function statusReportLote(req, res, base, headers) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return json(res, 405, { ok: false, erro: 'Use GET' });
  const quem = await planAuth(req);
  if (!quem.ok) return json(res, 401, { ok: false, erro: quem.erro });
  const ultP = srrUltimos({ base, headers });   // 📌 último registro semanal de cada projeto; nunca lança (falha = regOk:false) — em PARALELO com a leitura das situações
  let rows;
  try {
    rows = await sbRows(await sbFetch(base, headers, `${TABELA}?id=like.sr_*&select=id,data,updated_at&order=id&limit=${SRS_LIMITE}`));
  } catch (e) { return json(res, 502, { ok: false, erro: 'Não consegui ler as situações dos projetos agora.' }); }
  const lista = Array.isArray(rows) ? rows : [];
  const ult = await ultP;
  const itens = {};
  for (const r of lista) {
    const m = RE_SR_ID.exec(String((r && r.id) || ''));
    if (!m) continue;
    const d = (r.data && typeof r.data === 'object') ? r.data : {};
    const saude = RE_SAUDE_SR.test(String(d.saude || '')) ? String(d.saude || '') : '';
    const resumo = String(d.resumo || '').trim();
    const por = (d.por && typeof d.por === 'object') ? String(d.por.nome || '') : '';
    itens[m[1]] = {
      saude,
      resumo: resumo.length > 280 ? `${resumo.slice(0, 280)}…` : resumo,
      atualizadoEm: String(d.atualizadoEm || r.updated_at || ''),
      por,
      proximos: Array.isArray(d.proximos) ? d.proximos.length : 0,
      riscos: !!String(d.riscos || '').trim(),
      rev: String(r.updated_at || ''),
      reg: ult.regOk && ult.reg[m[1]] ? ult.reg[m[1]] : null,
    };
  }
  return json(res, 200, { ok: true, em: new Date().toISOString(), n: Object.keys(itens).length, truncado: lista.length >= SRS_LIMITE, regOk: ult.regOk, itens });
}

// ============================================================================
// 🎯 Prioridades do time — log de decisões e próximas ações (POST /api/config?dec=1).
// Contrato da decisão: frase no perfeito + dono + prazo + ticket Jira. Estados:
// aberta → concluida | reprazada (1×; a 2ª volta como pauta) | escalada | revogada.
// Decisão nunca é apagada — revogar é status. Auth = mesma do planejamento
// (token do Jira validado por requisição; identidade sempre do servidor).
const T_DEC = 'jirainsight_decisoes';
const RE_TICKET_D = /^[A-Za-z][A-Za-z0-9_]*-\d+$/;
function decPublico(d) {
  return {
    id: d.id, decisao: d.decisao, tipo: d.tipo, status: d.status,
    reprazos: d.reprazos || 0,
    dono: { accountId: d.dono_account_id || '', nome: d.dono_nome || '' },
    prazo: d.prazo || '', ticket: d.ticket || '', projeto: d.projeto || '',
    contexto: d.contexto || '', ataUrl: d.ata_url || '',
    decididoEm: d.decidido_em || '', atualizadoEm: d.updated_at,
    visivelCliente: d.visivel_cliente === true,   // 🌐 portal do cliente: o interruptor fica em 16d (admin-decisao)
  };
}
async function decisoes(req, res, base, headers) {
  const quem = await planAuth(req);
  if (!quem.ok) return json(res, 401, { ok: false, erro: quem.erro });
  const raw = await lerBody(req);
  const b = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  const acao = String(b.acao || '');
  const agora = new Date().toISOString();

  if (acao === 'listar') {
    const soAbertas = b.status !== 'todas';
    const fStatus = soAbertas ? '&status=in.(aberta,reprazada,escalada)' : '';
    const fProj = RE_PROJ_P.test(String(b.projeto || '')) ? `&projeto=eq.${b.projeto}` : '';
    const rows = await sbRows(await sbFetch(base, headers,
      `${T_DEC}?select=*${fStatus}${fProj}&order=prazo.asc.nullslast,criado_em.asc&limit=200`));
    return json(res, 200, { ok: true, decisoes: rows.map(decPublico) });
  }

  if (acao === 'registrar') {
    const texto = String(b.decisao || '').trim();
    if (!texto) return json(res, 400, { ok: false, erro: 'Escreva a decisão em uma frase.' });
    if (texto.length > 300) return json(res, 400, { ok: false, erro: 'Decisão longa demais (máx. 300).' });
    const ticket = String(b.ticket || '').trim().toUpperCase();
    if (!RE_TICKET_D.test(ticket)) return json(res, 400, { ok: false, erro: 'Informe o ticket Jira vinculado (ex.: CCDV-2) — sem rastro em ticket, a decisão não é auditável.' });
    const prazo = RE_DATA_P.test(String(b.prazo || '')) ? b.prazo : '';
    if (!prazo) return json(res, 400, { ok: false, erro: 'Informe o prazo (data concreta).' });
    const dono = (b.dono && typeof b.dono === 'object') ? b.dono : {};
    const reg = {
      decisao: texto,
      tipo: b.tipo === 'proxima-acao' ? 'proxima-acao' : 'decisao',
      status: 'aberta',
      dono_account_id: String(dono.accountId || quem.accountId).slice(0, 128),
      dono_nome: String(dono.nome || quem.nome || '').slice(0, 120),
      prazo,
      ticket,
      projeto: ticket.split('-')[0],
      contexto: String(b.contexto || '').trim().slice(0, 500),
      decidido_em: String(b.decididoEm || '').slice(0, 10) || agora.slice(0, 10),
      registrado_por: quem.accountId,
      updated_at: agora,
    };
    const rows = await sbRows(await sbFetch(base, headers, T_DEC, {
      method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify([reg]),
    }));
    return json(res, 200, { ok: true, decisao: decPublico(rows[0]) });
  }

  if (acao === 'atualizar') {
    const id = String(b.id || '');
    if (!/^[0-9a-f-]{36}$/.test(id)) return json(res, 400, { ok: false, erro: 'Decisão inválida.' });
    const atual = (await sbRows(await sbFetch(base, headers, `${T_DEC}?id=eq.${id}&select=*`)))[0];
    if (!atual) return json(res, 400, { ok: false, erro: 'Decisão não encontrada.' });
    const campos = {};
    const st = String(b.status || '');
    if (st) {
      if (!['concluida', 'reprazada', 'escalada', 'revogada', 'aberta'].includes(st)) {
        return json(res, 400, { ok: false, erro: 'Status inválido.' });
      }
      campos.status = st;
      if (st === 'reprazada') {
        if (!RE_DATA_P.test(String(b.prazo || ''))) return json(res, 400, { ok: false, erro: 'Reprazar exige a nova data.' });
        campos.prazo = b.prazo;
        campos.reprazos = (atual.reprazos || 0) + 1;
      }
    }
    if (b.ataUrl !== undefined) campos.ata_url = String(b.ataUrl || '').slice(0, 500);
    if (!Object.keys(campos).length) return json(res, 400, { ok: false, erro: 'Nada para atualizar.' });
    // Trava otimista: a escrita exige a revisão em que o cliente se baseou.
    const baseRev = String(b.base || '');
    const filtroRev = baseRev ? `&updated_at=eq.${encodeURIComponent(baseRev)}` : '';
    const rows = await sbRows(await sbFetch(base, headers, `${T_DEC}?id=eq.${id}${filtroRev}`, {
      method: 'PATCH', headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ ...campos, updated_at: agora }),
    }));
    if (!rows[0]) return json(res, 200, { ok: false, conflito: true, decisao: decPublico(atual) });
    return json(res, 200, { ok: true, decisao: decPublico(rows[0]) });
  }

  return json(res, 400, { ok: false, erro: 'Ação desconhecida.' });
}

// ---- AMS: ciclo de apuração vigente (espelha a lógica do front) ----
const AMS_MESES = { mensal: 1, trimestral: 3, semestral: 6, anual: 12 };
function spHoje() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}
function cicloVigente(c, ref) {
  ref = ref || spHoje();
  const cm = AMS_MESES[c.apuracao] || 3;
  let baseY; let baseM;
  if (c.inicio && /^\d{4}-\d{2}/.test(c.inicio)) { baseY = +c.inicio.slice(0, 4); baseM = +c.inicio.slice(5, 7) - 1; } else { baseY = +ref.slice(0, 4); baseM = 0; }
  const refY = +ref.slice(0, 4); const refM = +ref.slice(5, 7) - 1;
  let diff = (refY - baseY) * 12 + (refM - baseM); if (diff < 0) diff = 0;
  const idx = Math.floor(diff / cm); const startIdx = baseM + idx * cm;
  const start = `${baseY + Math.floor(startIdx / 12)}-${String(startIdx % 12 + 1).padStart(2, '0')}-01`;
  const endIdx = startIdx + cm;
  const endExcl = `${baseY + Math.floor(endIdx / 12)}-${String(endIdx % 12 + 1).padStart(2, '0')}-01`;
  const ed = new Date(`${endExcl}T00:00:00Z`); ed.setUTCDate(ed.getUTCDate() - 1);
  const end = ed.toISOString().slice(0, 10);
  const meses = [];
  for (let k = 0; k < cm; k += 1) { const mi = startIdx + k; meses.push(`${baseY + Math.floor(mi / 12)}-${String(mi % 12 + 1).padStart(2, '0')}`); }
  return { start, end, endExcl, meses, cm };
}
function segundaDaSemana(iso) { if (!/^\d{4}-\d{2}-\d{2}/.test(iso)) return '';
  const [y, m, d] = iso.split('-').map(Number); const dt = new Date(Date.UTC(y, m - 1, d));
  const wd = (dt.getUTCDay() + 6) % 7; dt.setUTCDate(dt.getUTCDate() - wd); return dt.toISOString().slice(0, 10); }
function addDiasIso(iso, n) { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); }
// Uma linha da lista de chamados do portal. SÓ o que o cliente pode ver: chave, assunto,
// tipo, situação, datas e as horas gastas — nada de pessoa, comentário interno ou custo.
function linhaChamado(it, horas) {
  const f = it.fields || {};
  const st = f.status || {};
  const cat = ((st.statusCategory || {}).key) || '';
  return {
    k: it.key,
    resumo: String(f.summary || '').slice(0, 160),
    tipo: (f.issuetype && f.issuetype.name) || '',
    status: st.name || '',
    // aberto | andamento | concluido — o portal pinta por aqui, sem depender do nome do fluxo.
    fase: cat === 'done' ? 'concluido' : (cat === 'indeterminate' ? 'andamento' : 'aberto'),
    criado: String(f.created || '').slice(0, 10),
    fechado: String(f.resolutiondate || '').slice(0, 10),
    seg: (horas && horas.seg) || 0,
    segFat: (horas && horas.fat) || 0,
  };
}

// A config compartilhada (o objeto `data` inteiro): contratos (projetos e apuração de cada
// cliente) e gestores (quem pode publicar — e cujos e-mails nunca viram "calendário do projeto").
async function dadosDaConfig(base, headers) {
  const r = await fetch(`${base}/rest/v1/${TABELA}?id=eq.${ID}&select=data`, { headers });
  const rows = r.ok ? await r.json() : [];
  return (Array.isArray(rows) && rows[0] && rows[0].data) || {};
}
// Contratos da config compartilhada — a fonte dos projetos e da apuração de cada cliente.
async function contratosDaConfig(base, headers) {
  const data = await dadosDaConfig(base, headers);
  return Array.isArray(data.contratos) ? data.contratos : [];
}
// Link antigo (?portal=<token>): o token do contrato é o próprio controle de acesso.
async function portal(req, res, base, headers, token, t0) {
  const contratos = await contratosDaConfig(base, headers);
  const c = contratos.find((x) => x && x.portalToken && x.portalToken === token);
  if (!c) return json(res, 200, { ok: false, erro: 'Link inválido ou expirado.' });
  return await portalDados(req, res, c, undefined, t0);
}
// Monta o painel para UM contrato JÁ RESOLVIDO — pelo link antigo ou pela conta logada.
// O escopo dos dados é sempre este contrato: nada aqui lê nome de cliente do pedido.
// `extra` = campos que a conta logada acrescenta (tipo do contrato, projetos publicados do
// 🌐 portal do projeto); o link antigo não passa nada e continua respondendo como sempre.
// `t0` = quando o pedido chegou (o orçamento de tempo das leituras conta dali).
async function portalDados(req, res, c, extra, t0) {
  // Projetos do cliente (sanitizados para a JQL).
  const projetos = (c.projetos || []).filter((p) => /^[A-Za-z][A-Za-z0-9_]*$/.test(p));
  const ref = (req.query && /^\d{4}-\d{2}-\d{2}$/.test(req.query.ref || '')) ? req.query.ref : spHoje();
  const cyc = cicloVigente(c, ref);
  const hoje = spHoje();
  const ateWl = cyc.end < hoje ? cyc.end : hoje;   // não busca worklogs no futuro

  const out = {
    ok: true,
    ...(extra || {}),
    cliente: c.cliente || 'Cliente',
    apuracao: c.apuracao || 'trimestral',
    ciclo: { start: cyc.start, end: cyc.end, meses: cyc.meses },
    horas: {
      ...portalHorasContrato(c),
      // consumidoSeg = todas as horas do ciclo; faturavelSeg = só as faturáveis (estas consomem o pacote).
      consumidoSeg: 0, faturavelSeg: 0, porMes: {}, bancoSeg: 0, excedenteSeg: 0,
    },
    valor: { hora: Number(c.valorHora) || 0, parcela: 0, excedente: 0, total: 0 },
    chamados: { abertosPorMes: {}, fechadosPorMes: {}, abertosTotal: 0, fechadosTotal: 0, porCausa: [], lista: [] },
  };
  cyc.meses.forEach((m) => { out.horas.porMes[m] = 0; out.chamados.abertosPorMes[m] = 0; out.chamados.fechadosPorMes[m] = 0; });

  if (!projetos.length) return json(res, 200, out);
  // Contrato de PROJETO (conta logada): não há banco de horas nem chamados do ciclo para mostrar —
  // a tela esconde a aba, então nada disso viaja (nem horas por chamado, nem `seg`). A forma
  // continua a mesma (zerada) para a página, que ainda cai no AMS quando nada foi publicado.
  if (extra && extra.tipo === 'projeto') return json(res, 200, out);

  // As três leituras saem JUNTAS e são processadas na ordem de sempre; a que falhar preenche o campo `erro` dela, sem derrubar as outras.
  // As horas vêm só dos projetos do contrato (o Jira só é consultado para eles, com a rede de segurança do ticket movido — util.js).
  const ctl = ctlDaRota({ t0 }, 'ROTA_ORCAMENTO_MS', 50000);   // abaixo dos 60 s da função (vercel.json)
  const projJql = projetos.join(', ');
  const [rHoras, rCriados, rResolvidos] = await Promise.allSettled([
    worklogsEnriquecidos(cyc.start, ateWl, { ctl, projetos }),
    jiraSearchAll({
      jql: `project in (${projJql}) AND created >= "${cyc.start}" AND created < "${cyc.endExcl}" ORDER BY created ASC`,
      fields: ['created', 'components', 'labels', 'summary', 'status', 'resolutiondate', 'issuetype'],
      pageSize: 100, maxPages: 12, ctl,
    }),
    jiraSearchAll({
      jql: `project in (${projJql}) AND resolutiondate >= "${cyc.start}" AND resolutiondate < "${cyc.endExcl}" ORDER BY resolutiondate ASC`,
      fields: ['resolutiondate'], pageSize: 100, maxPages: 12, ctl,
    }),
  ]);
  const lido = (r) => { if (r.status === 'rejected') throw r.reason; return r.value; };

  // --- Horas do ciclo (Clockwork, escopado aos projetos do cliente) ---
  // segPorChave alimenta a LISTA de chamados: é por ela que um chamado aberto ANTES do
  // ciclo, mas trabalhado dentro dele, também aparece para o cliente.
  const segPorChave = {};
  try {
    const enr = lido(rHoras);
    const set = new Set(projetos);
    enr.worklogs.forEach((w) => {
      if (!set.has(w.p)) return;
      const ym = (w.d || '').slice(0, 7);
      if (!(ym in out.horas.porMes)) return;
      const s = Number(w.s) || 0;
      out.horas.consumidoSeg += s; out.horas.porMes[ym] += s;
      if (w.f) out.horas.faturavelSeg += s;
      const k = w.k || '';
      if (k) { const o = segPorChave[k] || (segPorChave[k] = { seg: 0, fat: 0 }); o.seg += s; if (w.f) o.fat += s; }
    });
  } catch (e) { out.horas.erro = String(e && e.message ? e.message : e); }

  // Só as horas faturáveis consomem o pacote/excedente (as não faturáveis ficam fora da apuração).
  const poolSeg = out.horas.contratadasCiclo * 3600;
  out.horas.bancoSeg = Math.max(0, poolSeg - out.horas.faturavelSeg);
  out.horas.excedenteSeg = Math.max(0, out.horas.faturavelSeg - poolSeg);
  out.valor.parcela = out.horas.contratadasCiclo * out.valor.hora;
  out.valor.excedente = (out.horas.excedenteSeg / 3600) * out.valor.hora;
  out.valor.total = out.valor.parcela + out.valor.excedente;

  // --- Chamados abertos/fechados no ciclo (Jira, escopado aos projetos) ---
  const semAb = {}; const semFe = {};   // contagem por semana (segunda-feira)
  const vistos = {};                    // chave -> linha da lista de chamados
  try {
    const { issues } = lido(rCriados);
    const causa = {};
    issues.forEach((it) => {
      const f = it.fields || {};
      const ym = (f.created || '').slice(0, 7);
      if (ym in out.chamados.abertosPorMes) out.chamados.abertosPorMes[ym] += 1;
      out.chamados.abertosTotal += 1;
      const wk = segundaDaSemana((f.created || '').slice(0, 10)); if (wk) semAb[wk] = (semAb[wk] || 0) + 1;
      (f.components || []).forEach((cp) => { const n = cp && cp.name; if (n) causa[n] = (causa[n] || 0) + 1; });
      (f.labels || []).forEach((lb) => { if (lb) causa[lb] = (causa[lb] || 0) + 1; });
      vistos[it.key] = linhaChamado(it, segPorChave[it.key]);
    });
    out.chamados.porCausa = Object.entries(causa).sort((a, b) => b[1] - a[1]).slice(0, 10)
      .map(([nome, n]) => ({ nome, n }));
  } catch (e) { out.chamados.erro = String(e && e.message ? e.message : e); }

  try {
    const { issues } = lido(rResolvidos);
    issues.forEach((it) => {
      const rd = (it.fields && it.fields.resolutiondate) || '';
      const ym = rd.slice(0, 7);
      if (ym in out.chamados.fechadosPorMes) out.chamados.fechadosPorMes[ym] += 1;
      out.chamados.fechadosTotal += 1;
      const wk = segundaDaSemana(rd.slice(0, 10)); if (wk) semFe[wk] = (semFe[wk] || 0) + 1;
    });
  } catch (e) { out.chamados.erroFech = String(e && e.message ? e.message : e); }

  // --- Lista de chamados do ciclo ---
  // União de dois conjuntos: os ABERTOS no ciclo (já buscados acima) e os que receberam
  // HORAS no ciclo sem terem nascido nele (chamado antigo que continua sendo trabalhado) —
  // estes precisam de uma busca extra por chave, em lotes, senão sairiam sem assunto.
  try {
    const faltam = Object.keys(segPorChave)
      .filter((k) => !vistos[k] && /^[A-Za-z][A-Za-z0-9_]*-\d+$/.test(k) && projetos.includes(k.split('-')[0]));
    const lotes = [];
    for (let i = 0; i < faltam.length && i < 300; i += 100) lotes.push(faltam.slice(i, i + 100));
    // Um lote que falha não joga fora os anteriores: por isso o erro volta como valor e só é lançado na vez dele.
    const respostas = await emParalelo(lotes, 3, (lote) => jiraSearchAll({
      jql: `key in (${lote.join(', ')})`,
      fields: ['created', 'summary', 'status', 'resolutiondate', 'issuetype'], pageSize: 100, maxPages: 1, ctl,
    }).then((value) => ({ value }), (reason) => ({ status: 'rejected', reason })));
    respostas.forEach((r) => lido(r).issues.forEach((it) => { vistos[it.key] = linhaChamado(it, segPorChave[it.key]); }));
  } catch (e) { out.chamados.erroLista = String(e && e.message ? e.message : e); }
  // Em aberto primeiro (é o que o cliente quer acompanhar), depois por horas gastas.
  const ordFase = { aberto: 0, andamento: 1, concluido: 2 };
  out.chamados.lista = Object.values(vistos).sort((a, b) => {
    const d = (ordFase[a.fase] ?? 3) - (ordFase[b.fase] ?? 3);
    return d || (b.seg - a.seg) || String(a.k).localeCompare(String(b.k));
  }).slice(0, 400);

  // Série semanal (abertos/fechados) + backlog acumulado (net = Σ abertos − fechados).
  out.chamados.semanas = [];
  let wkc = segundaDaSemana(cyc.start); let guard = 0; let backlog = 0;
  const fimSem = cyc.end < hoje ? cyc.end : hoje;
  while (wkc && wkc <= fimSem && guard < 80) {
    const ab = semAb[wkc] || 0; const fe = semFe[wkc] || 0; backlog += (ab - fe);
    out.chamados.semanas.push({ ini: wkc, ab, fe, backlog });
    wkc = addDiasIso(wkc, 7); guard += 1;
  }

  return json(res, 200, out);
}

// ===========================================================================
// 🔐 ÁREA DO CLIENTE — conta com e-mail e senha (pedido do usuário, 2026-09-26)
// O portal antigo (?portal=<token>) era "quem tem o link entra": bom para mandar por
// e-mail, ruim como área permanente no site — o link vaza, não se revoga por pessoa e
// não diz quem entrou. Aqui cada pessoa do cliente tem a SUA conta.
//
// Regra central: NINGUÉM SE CADASTRA SOZINHO. A conta nasce de um convite do gestor,
// já amarrada a UM contrato, e é esse contrato que define o escopo dos dados — o
// pedido do cliente nunca escolhe de quem são os chamados que ele vai ver.
//
// Decisões de segurança:
//  · senha só como hash scrypt (salt por conta, comparação em tempo constante);
//  · sessão SEM ESTADO, assinada com HMAC-SHA256 e com validade — não há tabela de
//    sessões para vazar, e revogar a conta corta o acesso na requisição seguinte;
//  · o token viaja no cabeçalho Authorization (o portal guarda no localStorage), não
//    em cookie: é o que faz a área funcionar dentro de um <iframe> no site do cliente
//    sem depender de cookie de terceiros;
//  · o login não conta se o e-mail existe, e erra devagar (bloqueio progressivo);
//  · sem endpoint novo — sub-rota ?pcli= do /api/config (limite de 12 funções).
// ===========================================================================
const PC_TAB = 'jirainsight_portal_contas';
const PC_SESSAO_H = 12;            // validade da sessão, em horas
const PC_CONVITE_D = 7;            // validade do convite, em dias
const PC_MAX_FALHAS = 5;           // erros de senha até bloquear
const PC_BLOQUEIO_MIN = 15;        // minutos de bloqueio
const PC_SENHA_MIN = 10;           // tamanho mínimo da senha

// Segredo da assinatura. Usa PORTAL_SEGREDO quando definido; senão DERIVA da chave do
// Supabase (que já é secreta e só existe no servidor) — assim a área funciona sem
// configuração extra. Trocar a env var invalida as sessões abertas, nunca as contas.
function pcSegredo() {
  const s = process.env.PORTAL_SEGREDO || process.env.SUPABASE_ANON_KEY || '';
  return crypto.createHash('sha256').update(`portal-cliente|${s}`).digest();
}
const b64u = (b) => Buffer.from(b).toString('base64url');
function pcHashSenha(senha) {
  const salt = crypto.randomBytes(16);
  const h = crypto.scryptSync(String(senha), salt, 32, { N: 16384, r: 8, p: 1 });
  return `scrypt$16384$8$1$${salt.toString('base64url')}$${h.toString('base64url')}`;
}
function pcConfereSenha(senha, guardado) {
  try {
    const p = String(guardado || '').split('$');
    if (p.length !== 6 || p[0] !== 'scrypt') return false;
    const salt = Buffer.from(p[4], 'base64url'); const esperado = Buffer.from(p[5], 'base64url');
    const h = crypto.scryptSync(String(senha), salt, esperado.length,
      { N: Number(p[1]) || 16384, r: Number(p[2]) || 8, p: Number(p[3]) || 1 });
    return h.length === esperado.length && crypto.timingSafeEqual(h, esperado);
  } catch (e) { return false; }
}
// Token do convite: o que viaja no link é o valor cru; no banco fica só o hash.
const pcHashToken = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');

function pcAssina(payload) {
  const corpo = b64u(JSON.stringify(payload));
  const mac = crypto.createHmac('sha256', pcSegredo()).update(corpo).digest('base64url');
  return `${corpo}.${mac}`;
}
function pcVerifica(tok) {
  const s = String(tok || ''); const i = s.indexOf('.');
  if (i <= 0) return null;
  const corpo = s.slice(0, i); const mac = s.slice(i + 1);
  const esperado = crypto.createHmac('sha256', pcSegredo()).update(corpo).digest('base64url');
  const a = Buffer.from(mac); const b = Buffer.from(esperado);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(Buffer.from(corpo, 'base64url').toString('utf8'));
    return (p && p.exp && Date.now() < p.exp) ? p : null;
  } catch (e) { return null; }
}
const pcEmailOk = (e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(e || ''));
const pcNorm = (e) => String(e || '').trim().toLowerCase();

async function pcBusca(base, headers, filtro) {
  const r = await fetch(`${base}/rest/v1/${PC_TAB}?${filtro}`, { headers });
  if (!r.ok) return [];
  return await r.json().catch(() => []);
}
async function pcAtualiza(base, headers, id, campos) {
  await fetch(`${base}/rest/v1/${PC_TAB}?id=eq.${encodeURIComponent(id)}`, {
    method: 'PATCH', headers: { ...headers, Prefer: 'return=minimal' }, body: JSON.stringify(campos),
  });
}
// Quem está logado no portal (cabeçalho Authorization: Bearer <token>).
// Revalida a conta no banco a cada pedido: revogar surte efeito na hora seguinte.
// `ultimo_acesso` é o último ACESSO (não o último login): cada pedido com sessão válida o
// atualiza, no máximo uma vez a cada PC_ACESSO_MIN minutos — é o que a tabela do 🌐 Portal
// mostra como "último acesso" do cliente.
const PC_ACESSO_MIN = 10;
async function pcSessao(req, base, headers) {
  const h = String(req.headers.authorization || '');
  const p = pcVerifica(h.replace(/^Bearer\s+/i, ''));
  if (!p || !p.sub) return null;
  const linhas = await pcBusca(base, headers, `id=eq.${encodeURIComponent(p.sub)}&select=*`);
  const conta = linhas[0];
  if (!conta || !conta.ativo || !conta.senha_hash) return null;
  const ult = Date.parse(conta.ultimo_acesso || '');
  if (!Number.isFinite(ult) || Date.now() - ult > PC_ACESSO_MIN * 60000) {
    conta.ultimo_acesso = new Date().toISOString();
    await pcAtualiza(base, headers, conta.id, { ultimo_acesso: conta.ultimo_acesso });
  }
  return conta;
}

async function portalCliente(req, res, base, headers, t0) {
  const acao = String((req.query && req.query.pcli) || '');
  const body = (req.method === 'POST') ? await lerBody(req) : {};

  // ---- login: e-mail + senha -> token de sessão ----
  if (acao === 'login') {
    const email = pcNorm(body.email);
    const senha = String(body.senha || '');
    // Resposta única para e-mail inexistente, senha errada e conta revogada: quem tenta
    // adivinhar não aprende quais e-mails existem na base.
    const negar = () => json(res, 401, { ok: false, erro: 'E-mail ou senha inválidos.' });
    if (!pcEmailOk(email) || !senha) return negar();
    const linhas = await pcBusca(base, headers, `email=eq.${encodeURIComponent(email)}&select=*`);
    const conta = linhas[0];
    if (!conta || !conta.ativo || !conta.senha_hash) return negar();
    if (conta.bloqueado_ate && new Date(conta.bloqueado_ate).getTime() > Date.now()) {
      return json(res, 429, { ok: false, erro: 'Muitas tentativas. Tente de novo em alguns minutos.' });
    }
    if (!pcConfereSenha(senha, conta.senha_hash)) {
      const falhas = (Number(conta.falhas) || 0) + 1;
      await pcAtualiza(base, headers, conta.id, {
        falhas,
        bloqueado_ate: falhas >= PC_MAX_FALHAS ? new Date(Date.now() + PC_BLOQUEIO_MIN * 60000).toISOString() : null,
      });
      return negar();
    }
    await pcAtualiza(base, headers, conta.id, { falhas: 0, bloqueado_ate: null, ultimo_acesso: new Date().toISOString() });
    const contratos = await contratosDaConfig(base, headers);
    const c = contratos.find((x) => x && String(x.id) === String(conta.contrato_id));
    return json(res, 200, {
      ok: true,
      token: pcAssina({ sub: conta.id, exp: Date.now() + PC_SESSAO_H * 3600000 }),
      nome: conta.nome || '', email: conta.email,
      cliente: (c && c.cliente) || 'Cliente',
      expiraEm: PC_SESSAO_H * 3600,
    });
  }

  // ---- convite: quem recebeu o link define a senha (e a conta passa a valer) ----
  if (acao === 'convite') {   // GET: o portal confere o link antes de pedir a senha
    const linhas = await pcBusca(base, headers,
      `convite_hash=eq.${encodeURIComponent(pcHashToken(String((req.query && req.query.t) || '')))}&select=id,email,nome,convite_exp,ativo`);
    const conta = linhas[0];
    if (!conta || !conta.ativo || !conta.convite_exp || new Date(conta.convite_exp).getTime() < Date.now()) {
      return json(res, 200, { ok: false, erro: 'Convite inválido ou expirado — peça um novo à Dexterity.' });
    }
    return json(res, 200, { ok: true, email: conta.email, nome: conta.nome || '' });
  }
  if (acao === 'definir') {   // POST: grava a senha e já devolve a sessão
    const senha = String(body.senha || '');
    if (senha.length < PC_SENHA_MIN) return json(res, 400, { ok: false, erro: `A senha precisa de pelo menos ${PC_SENHA_MIN} caracteres.` });
    const linhas = await pcBusca(base, headers,
      `convite_hash=eq.${encodeURIComponent(pcHashToken(String(body.convite || '')))}&select=*`);
    const conta = linhas[0];
    if (!conta || !conta.ativo || !conta.convite_exp || new Date(conta.convite_exp).getTime() < Date.now()) {
      return json(res, 200, { ok: false, erro: 'Convite inválido ou expirado — peça um novo à Dexterity.' });
    }
    // O convite é de uso único: some assim que a senha é definida.
    await pcAtualiza(base, headers, conta.id, {
      senha_hash: pcHashSenha(senha), convite_hash: null, convite_exp: null,
      falhas: 0, bloqueado_ate: null, ultimo_acesso: new Date().toISOString(),
    });
    const contratos = await contratosDaConfig(base, headers);
    const c = contratos.find((x) => x && String(x.id) === String(conta.contrato_id));
    return json(res, 200, {
      ok: true, token: pcAssina({ sub: conta.id, exp: Date.now() + PC_SESSAO_H * 3600000 }),
      nome: conta.nome || '', email: conta.email, cliente: (c && c.cliente) || 'Cliente',
    });
  }

  // ---- dados: o painel do contrato DA CONTA logada ----
  if (acao === 'dados') {
    const conta = await pcSessao(req, base, headers);
    if (!conta) return json(res, 401, { ok: false, erro: 'Sessão expirada — entre de novo.' });
    const contratos = await contratosDaConfig(base, headers);
    const c = contratos.find((x) => x && String(x.id) === String(conta.contrato_id));
    if (!c) return json(res, 200, { ok: false, erro: 'Contrato não encontrado — fale com a Dexterity.' });
    // 🌐 Portal do projeto: o AMS de sempre + o tipo do contrato e os projetos PUBLICADOS dele —
    // é por esta lista que o portal.html decide entrar no modo projeto. Sem projeto publicado,
    // a resposta é a de antes (com a lista vazia). Falha ao ler a lista NÃO vira "nada publicado"
    // (o cliente cairia no AMS vazio): responde 502 e a página pede para tentar de novo.
    let projetos = [];
    try { projetos = await projetosPublicados({ base, headers }, c); }
    catch (e) {
      // 404 do PostgREST = a tabela do portal ainda não foi migrada: o recurso está desligado, a área AMS segue como antes.
      if (!(e && e.status === 404)) return json(res, 502, { ok: false, erro: 'Não foi possível carregar o painel agora — tente de novo em instantes.' });
    }
    return await portalDados(req, res, c, { tipo: String(c.tipo || ''), projetos }, t0);
  }

  // ---- projeto&p=KEY: a visão externa de UM projeto publicado do contrato DA CONTA ----
  // Fora do contrato, não publicado ou inexistente: o MESMO 404 — quem tenta não aprende
  // quais chaves existem. O payload sai da allowlist (api/_lib/portal.js); nada é montado aqui.
  if (acao === 'projeto') {
    const conta = await pcSessao(req, base, headers);
    if (!conta) return json(res, 401, { ok: false, erro: 'Sessão expirada — entre de novo.' });
    const contratos = await contratosDaConfig(base, headers);
    const c = contratos.find((x) => x && String(x.id) === String(conta.contrato_id)) || null;
    const key = String((req.query && req.query.p) || '').trim().toUpperCase();
    let dados = null;
    try { dados = await portalProjetoPayload({ sb: { base, headers }, c, key, hoje: spHoje() }); }
    catch (e) { return json(res, 502, { ok: false, erro: 'Não foi possível montar o portal agora — tente de novo em instantes.' }); }
    if (!dados) return json(res, 404, PORTAL_404);
    return json(res, 200, dados);
  }

  // ---- trocar a própria senha (exige a atual) ----
  if (acao === 'trocar-senha') {
    const conta = await pcSessao(req, base, headers);
    if (!conta) return json(res, 401, { ok: false, erro: 'Sessão expirada — entre de novo.' });
    const nova = String(body.nova || '');
    if (nova.length < PC_SENHA_MIN) return json(res, 400, { ok: false, erro: `A senha precisa de pelo menos ${PC_SENHA_MIN} caracteres.` });
    if (!pcConfereSenha(String(body.atual || ''), conta.senha_hash)) return json(res, 401, { ok: false, erro: 'Senha atual incorreta.' });
    await pcAtualiza(base, headers, conta.id, { senha_hash: pcHashSenha(nova) });
    return json(res, 200, { ok: true });
  }

  // ---- administração (gestor do painel, autenticado pelo Jira) ----
  const auth = await validaJira(req);
  if (!auth.ok) return json(res, 401, { ok: false, erro: auth.erro });

  // 🌐 Portal do projeto e 🔐 contas do cliente — o papel de GESTOR (cfg.gestores, como no planejamento,
  // com o fallback legado) é exigido para ESCREVER (admin-* por POST, preview, admin-refresh) e para tudo
  // que mexe nas contas do cliente (contas|convidar|revogar|reativar|remover: "a conta nasce de um convite
  // do gestor" — decisão do usuário de 2026-09-26 — vale no servidor, não só na tela; antes qualquer
  // consultor com Jira válido conseguia listar, convidar e revogar contas). LER admin-projetos/admin-itens/
  // admin-sugestoes por GET é de qualquer usuário validado no Jira — é o modo leitura do consultor no
  // módulo. É UM gate só: uma checagem geral de gestor antes desta linha tornaria o modo leitura código
  // morto (achado da revisão do PR #185). O cliente nunca chega aqui: não tem token do Jira.
  const rotaGestor = acao.startsWith('admin-') || acao === 'preview' || ['contas', 'convidar', 'revogar', 'reativar', 'remover'].includes(acao);
  const soLeitura = req.method !== 'POST' && ['admin-projetos', 'admin-itens', 'admin-sugestoes'].includes(acao);
  if (rotaGestor && !soLeitura && !(await planEhGestor(base, headers, auth))) return json(res, 403, { ok: false, erro: 'Ação restrita aos gestores (configure em ⚙️ Configurações).' });
  if (acao.startsWith('admin-') || acao === 'preview') return await portalAdmin(req, res, base, headers, auth, acao, body);

  if (acao === 'contas') {   // lista as contas de um contrato
    const ct = String((req.query && req.query.ct) || body.contrato || '');
    if (!ct) return json(res, 400, { ok: false, erro: 'Informe o contrato.' });
    const linhas = await pcBusca(base, headers,
      `contrato_id=eq.${encodeURIComponent(ct)}&select=id,email,nome,ativo,criado_em,criado_por,ultimo_acesso,convite_exp,senha_hash&order=criado_em.desc`);
    return json(res, 200, {
      ok: true,
      contas: linhas.map((x) => ({
        id: x.id, email: x.email, nome: x.nome, ativo: x.ativo,
        criadoEm: x.criado_em, criadoPor: x.criado_por, ultimoAcesso: x.ultimo_acesso,
        // "pendente" = convidada e ainda sem senha definida.
        pendente: !x.senha_hash, conviteExpira: x.convite_exp,
      })),
    });
  }
  if (acao === 'convidar') {
    const email = pcNorm(body.email);
    const ct = String(body.contrato || '');
    if (!pcEmailOk(email)) return json(res, 400, { ok: false, erro: 'E-mail inválido.' });
    if (!ct) return json(res, 400, { ok: false, erro: 'Informe o contrato.' });
    const contratos = await contratosDaConfig(base, headers);
    if (!contratos.some((x) => x && String(x.id) === ct)) return json(res, 400, { ok: false, erro: 'Contrato não encontrado.' });
    const cru = crypto.randomBytes(32).toString('base64url');
    const conv = { convite_hash: pcHashToken(cru), convite_exp: new Date(Date.now() + PC_CONVITE_D * 86400000).toISOString() };
    const jaTem = (await pcBusca(base, headers, `email=eq.${encodeURIComponent(email)}&select=id,contrato_id`))[0];
    if (jaTem) {
      // Reconvidar reaproveita a conta (e pode movê-la de contrato), mas NUNCA apaga a
      // senha já definida: o convite só vale enquanto a pessoa não entrou.
      await pcAtualiza(base, headers, jaTem.id, { ...conv, contrato_id: ct, ativo: true, nome: String(body.nome || '').slice(0, 80) });
    } else {
      await fetch(`${base}/rest/v1/${PC_TAB}`, {
        method: 'POST', headers: { ...headers, Prefer: 'return=minimal' },
        body: JSON.stringify({
          email, nome: String(body.nome || '').slice(0, 80), contrato_id: ct,
          criado_por: auth.email || auth.nome || '', ...conv,
        }),
      });
    }
    // Não há serviço de e-mail no projeto: devolvemos o link para o gestor enviar.
    return json(res, 200, { ok: true, convite: cru, expiraEm: conv.convite_exp, reconvite: !!jaTem });
  }
  if (acao === 'revogar' || acao === 'reativar') {
    const id = String(body.id || '');
    if (!id) return json(res, 400, { ok: false, erro: 'Informe a conta.' });
    await pcAtualiza(base, headers, id, { ativo: acao === 'reativar', falhas: 0, bloqueado_ate: null });
    return json(res, 200, { ok: true });
  }
  if (acao === 'remover') {
    const id = String(body.id || '');
    if (!id) return json(res, 400, { ok: false, erro: 'Informe a conta.' });
    await fetch(`${base}/rest/v1/${PC_TAB}?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE', headers });
    return json(res, 200, { ok: true });
  }
  return json(res, 400, { ok: false, erro: 'Ação desconhecida.' });
}

// ===========================================================================
// 🌐 PORTAL DO PROJETO — rotas do GESTOR (pedido do usuário, 2026-09-28)
// O que o cliente vê no portal é curado aqui: publicar/despublicar e a config por projeto
// (canal do Teams, pasta, calendário, links, equipe, épicos ocultos, blocos), os itens
// (pendências, riscos, FAQ, reuniões manuais), quais decisões ficam visíveis, a matéria-prima
// para montar a equipe/reuniões (sugestões) e a pré-visualização — o MESMO payload do
// cliente, ignorando "publicado". Tudo mora em tabelas próprias (jirainsight_portal_*), com
// `atualizado_por` como fonte da verdade; o 🗒 Histórico de ações do painel registra
// publicar/despublicar pelo front (que recebe `publicadoMudou`). As regras e validações
// estão em api/_lib/portal.js; aqui só se despacha e se responde.
// ===========================================================================
const PORTAL_404 = { ok: false, erro: 'Projeto não encontrado.' };
// Erros vêm SEMPRE como {ok:false, status, erro} com o mesmo status HTTP (400 validação, 404, 409
// conflito de contrato, 502 banco/Jira fora) — nunca o catch genérico do handler (200 + texto cru).
async function portalAdmin(req, res, base, headers, auth, acao, body) {
  try { return await portalAdminRotas(req, res, base, headers, auth, acao, body); }
  catch (e) { return json(res, 502, { ok: false, status: 502, erro: 'Não foi possível concluir agora (banco ou Jira indisponível) — tente de novo em instantes.' }); }
}
async function portalAdminRotas(req, res, base, headers, auth, acao, body) {
  const sb = { base, headers };
  const q = req.query || {};
  const quem = String(auth.email || auth.nome || '').slice(0, 120);
  const key = String(q.p || body.projeto || '').trim().toUpperCase();
  const post = req.method === 'POST';
  const responde = (r) => json(res, r.ok ? 200 : (r.status || 400), r);
  const cfgDados = await dadosDaConfig(base, headers);
  const contratos = Array.isArray(cfgDados.contratos) ? cfgDados.contratos : [];
  const extra = { gestores: Array.isArray(cfgDados.gestores) ? cfgDados.gestores : [] };   // + usuários ativos do Jira (dentro do _lib)

  if (acao === 'admin-projetos') {   // contrato × projeto com contadores, para a tabela do módulo
    const ct = String(q.ct || body.contratoId || '');
    const c = contratos.find((x) => x && String(x.id) === ct);
    if (!c) return json(res, 400, { ok: false, status: 400, erro: 'Contrato não encontrado.' });
    return json(res, 200, { ok: true, contratoId: ct, cliente: c.cliente || '', projetos: await adminProjetos(sb, c, contratos) });
  }
  if (acao === 'admin-config') {     // publicar/despublicar + config curada (upsert validado)
    if (!post) return json(res, 405, { ok: false, status: 405, erro: 'Use POST' });
    return responde(await adminConfig(sb, contratos, body, quem, extra));
  }
  if (acao === 'admin-refresh') {    // invalida o cache do payload em todas as instâncias (e a ficha do Jira)
    if (!RE_PROJ_P.test(key)) return json(res, 400, { ok: false, status: 400, erro: 'Projeto inválido.' });
    await portalCacheLimpa(sb, key);
    return json(res, 200, { ok: true, projeto: key });
  }
  if (acao === 'admin-itens') {      // GET lista tudo (visível ou não) · POST {acao, item}
    if (!RE_PROJ_P.test(key)) return json(res, 400, { ok: false, status: 400, erro: 'Projeto inválido.' });
    if (!post) return json(res, 200, { ok: true, projeto: key, itens: await adminItensLista(sb, key) });
    return responde(await adminItemEscreve(sb, key, body, quem));
  }
  if (acao === 'admin-decisao') {    // liga/desliga a decisão para o cliente
    if (!post) return json(res, 405, { ok: false, status: 405, erro: 'Use POST' });
    return responde(await adminDecisao(sb, body));
  }
  if (acao === 'admin-sugestoes') {  // equipe/reuniões do Jira + teste do calendário (salvo ou candidato &cal=) — só para o gestor
    if (!RE_PROJ_P.test(key)) return json(res, 400, { ok: false, status: 400, erro: 'Projeto inválido.' });
    return json(res, 200, { ok: true, projeto: key, ...(await adminSugestoes(sb, key, spHoje(), String(q.cal || ''), quem, extra)) });
  }
  if (acao === 'preview') {          // o MESMO payload do cliente, ignorando "publicado"
    let dados = null;
    try { const c = await contratoDoProjeto(sb, contratos, key); dados = c ? await portalProjetoPayload({ sb, c, key, hoje: spHoje(), preview: true }) : null; }
    catch (e) { return json(res, 502, { ok: false, status: 502, erro: `Não foi possível montar o portal: ${String(e && e.message ? e.message : e).slice(0, 200)}` }); }
    if (!dados) return json(res, 404, PORTAL_404);
    return json(res, 200, dados);
  }
  return json(res, 400, { ok: false, status: 400, erro: 'Ação desconhecida.' });
}

// ===========================================================================
// 📊 USO DO PAINEL (pedido do usuário, 2026-09-19)
// "Quem abre qual TELA, quantas vezes e por quanto tempo" — o que faltava para decidir o
// que evoluir e o que aposentar. Quem conta é o navegador (public/js/31-uso.js), que manda
// LOTES já agregados por (dia, tela); aqui só se grava e se devolve somado.
//
// Três limites, de propósito:
//  · só id de TELA e duração — nenhum conteúdo (ticket, texto, filtro) passa por aqui;
//  · a identidade vem DECLARADA pelo cliente: serve para entender adoção, não é auditoria
//    (quem quisesse falsear o próprio número conseguiria — e não há o que proteger nisso);
//  · o histórico é podado: linhas com mais de USO_DIAS dias saem na primeira gravação
//    depois de cada partida a frio da função.
// Sem endpoint novo: entra como sub-rota do /api/config (o limite de 12 funções da Vercel).
// ===========================================================================
const USO_TAB = 'jirainsight_uso';
const USO_DIAS = 180;      // retenção do histórico
const USO_LOTE = 200;      // linhas por envio
const USO_JANELA = 120;    // dias por leitura
const USO_MAX_LINHAS = 50000;
const RE_USO_DIA = /^\d{4}-\d{2}-\d{2}$/;
const RE_USO_V = /^[a-z0-9_:-]{1,32}$/i;   // id de tela, nunca texto livre
let _usoPodou = false;

function usoDiaMenos(dias) {
  const d = new Date(`${spHoje()}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - dias);
  return d.toISOString().slice(0, 10);
}

// POST /api/config?uso=1 — grava um lote { a, nome, disp, linhas:[{d, v, n, s}] }
async function usoGrava(req, res, base, headers) {
  const b = await lerBody(req);
  const a = String((b && b.a) || '').trim().slice(0, 64);
  const nome = String((b && b.nome) || '').trim().slice(0, 80);
  const disp = (b && b.disp) === 'cel' ? 'cel' : 'pc';
  if (!a) return json(res, 400, { ok: false, erro: 'Sem identificação de quem usou.' });
  const hoje = spHoje(); const limite = usoDiaMenos(7);
  const linhas = (Array.isArray(b && b.linhas) ? b.linhas : []).slice(0, USO_LOTE)
    .map((x) => ({
      dia: String((x && x.d) || ''), v: String((x && x.v) || ''),
      n: Math.max(0, Math.min(10000, Math.round(Number(x && x.n) || 0))),
      seg: Math.max(0, Math.min(86400, Math.round(Number(x && x.s) || 0))),
      a, nome, disp,
    }))
    // dia plausível (não aceita datar o passado distante nem o futuro) e tela com cara de id
    .filter((x) => RE_USO_DIA.test(x.dia) && x.dia <= hoje && x.dia >= limite && RE_USO_V.test(x.v) && (x.n > 0 || x.seg > 0));
  if (!linhas.length) return json(res, 200, { ok: true, gravadas: 0 });

  const r = await sbFetch(base, headers, USO_TAB, {
    method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(linhas),
  });
  if (!r.ok) return json(res, 200, { ok: false, erro: `Supabase ${r.status}` });

  // Poda o histórico velho uma vez por instância quente (sem segurar a resposta).
  if (!_usoPodou) {
    _usoPodou = true;
    sbFetch(base, headers, `${USO_TAB}?dia=lt.${usoDiaMenos(USO_DIAS)}`, {
      method: 'DELETE', headers: { Prefer: 'return=minimal' },
    }).catch(() => {});
  }
  return json(res, 200, { ok: true, gravadas: linhas.length });
}

// GET /api/config?uso=1&de=AAAA-MM-DD&ate=AAAA-MM-DD — o período somado por (dia, pessoa, tela).
async function usoLe(req, res, base, headers) {
  const q = req.query || {};
  const ate = RE_USO_DIA.test(String(q.ate || '')) ? String(q.ate) : spHoje();
  let de = RE_USO_DIA.test(String(q.de || '')) ? String(q.de) : usoDiaMenos(29);
  if (de > ate) de = ate;
  if (de < usoDiaMenos(USO_JANELA)) de = usoDiaMenos(USO_JANELA);   // janela máxima de leitura

  const rows = await sbRows(await sbFetch(base, headers,
    `${USO_TAB}?dia=gte.${de}&dia=lte.${ate}&select=dia,a,nome,v,disp,n,seg&limit=${USO_MAX_LINHAS}`));
  const mapa = new Map(); const pessoas = {};
  (Array.isArray(rows) ? rows : []).forEach((r) => {
    const k = `${r.dia}|${r.a}|${r.v}|${r.disp}`;
    const at = mapa.get(k) || { dia: r.dia, a: r.a, v: r.v, disp: r.disp, n: 0, seg: 0 };
    at.n += Number(r.n) || 0; at.seg += Number(r.seg) || 0;
    mapa.set(k, at);
    if (r.nome && !pessoas[r.a]) pessoas[r.a] = r.nome;
  });
  return json(res, 200, {
    ok: true, de, ate, pessoas, linhas: [...mapa.values()],
    truncado: Array.isArray(rows) && rows.length >= USO_MAX_LINHAS, geradoEm: new Date().toISOString(),
  });
}

// 🌐 Domínio público do portal (portal.dexterityit.com.br). A SSO Protection da Vercel
// ("all_except_custom_domains") deixa o domínio customizado ABERTO para o mundo — é o que
// faz o cliente externo chegar ao portal, e também o que exporia o painel inteiro nesse
// host. O vercel.json já redireciona tudo que não é do portal para /portal.html; aqui fica a
// segunda cerca: neste host esta função só responde às rotas do cliente (?pcli= e ?portal=).
function hostEhPortal(req) {
  const h = String((req.headers && (req.headers['x-forwarded-host'] || req.headers.host)) || '').split(',')[0].trim().split(':')[0].toLowerCase();
  const alvo = String(process.env.PORTAL_HOST || 'portal.dexterityit.com.br').toLowerCase();
  return !!h && h === alvo;
}

// ===========================================================================
// 📊 RELATÓRIO SEMANAL — leitura das fotos (pedido do usuário, 2026-09-28)
// As fotos vivem em linhas `semanal_<segunda>` desta mesma tabela (o GET normal só devolve
// `default`, então elas nunca descem com a config para o navegador de todo o time). Aqui a
// pessoa se identifica (token do Jira, como no planejamento) e o PAPEL é decidido no
// servidor com a mesma regra do painel (papeisDe): gestor/negocio/diretoria/admin recebem
// a foto inteira; os demais, o time + a própria linha + os projetos em que são gerentes.
// O front calcula Δ, média de 4 e série de 8 a partir da lista. Nunca cacheado.
// ===========================================================================
async function semanalLe(req, res, base, headers) {
  const quem = await planAuth(req);
  if (!quem.ok) return json(res, 401, { ok: false, erro: quem.erro });
  const q = req.query || {};
  const n = Math.max(1, Math.min(26, Number(q.n) || 8));
  const semana = segundaDe(String(q.semana || '')) || segundaDe(spHoje());
  const rc = await fetch(`${base}/rest/v1/${TABELA}?id=eq.${ID}&select=data`, { headers });
  const rows = rc.ok ? await rc.json() : [];
  const cfg = (Array.isArray(rows) && rows[0] && rows[0].data) || {};
  const papeis = papeisDe(cfg, quem);
  const fotos = await leFotos({ ate: semana, n }, { base, headers });
  res.setHeader('Cache-Control', 'no-store');
  return json(res, 200, {
    ok: true, semana, n, papeis, accountId: quem.accountId,
    semanas: fotos.map((f) => recorteParaPapel(f, { papeis, accountId: quem.accountId })),
  });
}

// ===========================================================================
// 📸 HISTÓRICO DA RENTABILIDADE — leitura da fatia de UM plano (2026-11-02)
// As fotos vivem em linhas `rpdia_<dia>` / `rpsem_<segunda>` desta mesma tabela (o GET normal só devolve `default`, então custo e R$ nunca descem
// com a config). A tela mostra custo/margem a todo mundo identificado, então a regra aqui é a mesma: identidade conferida no Jira (planAuth), sem
// recorte por papel. O servidor devolve SÓ o plano pedido (payload pequeno). Nunca cacheado.
// ===========================================================================
async function rentabHistLe(req, res, base, headers) {
  const quem = await planAuth(req);
  if (!quem.ok) return json(res, 401, { ok: false, erro: quem.erro });
  const q = req.query || {};
  const plano = String(q.plano || '').trim();
  if (!RE_ID_PLANO.test(plano) || plano.length > 40) return json(res, 400, { ok: false, erro: 'plano inválido — use o id do plano (rp…).' });
  const granQ = String(q.gran || 'dia');
  if (granQ !== 'dia' && granQ !== 'semana') return json(res, 400, { ok: false, erro: 'gran inválido — use dia ou semana.' });
  const ate = String(q.ate || '').trim();
  if (ate && !dataValida(ate)) return json(res, 400, { ok: false, erro: 'ate inválido — use AAAA-MM-DD (uma data que exista).' });
  const sem = granQ === 'semana';
  const n = Math.max(1, Math.min(sem ? RPSEM_MAX : RPDIA_MAX, Math.floor(Number(q.n)) || (sem ? 12 : 30)));
  const itens = await leFotosRentab({ gran: granQ, ate, n, plano }, { base, headers });
  res.setHeader('Cache-Control', 'no-store');
  return json(res, 200, { ok: true, plano, gran: granQ, ate, n, itens });
}

// ===========================================================================
// 💵 CUSTO/H DO ODOO — POST /api/config?custos=1 (2026-11-06): o botão ↻ da ⚙️ da 🏦 Controladoria. A regra mora em
// api/_lib/custosOdoo.js (a mesma do cron); aqui só a porta: identidade conferida no Jira, papel gestor/admin pela config
// ATUAL (a mesma régua do POST comum para as chaves de papel), e a resposta devolve a config gravada + rev para a tela
// adotar o remoto sem reler. `dry:true` no corpo calcula sem gravar (prévia).
// ===========================================================================
async function custosOdooRota(req, res, base, headers) {
  if (req.method !== 'POST') return json(res, 405, { ok: false, erro: 'Use POST' });
  const quem = await planAuth(req);
  if (!quem.ok) return json(res, 401, { ok: false, erro: quem.erro });
  let cfgAtual = {};
  try { cfgAtual = ((await sbRows(await sbFetch(base, headers, `${TABELA}?id=eq.${ID}&select=data`)))[0] || {}).data || {}; } catch (e) { /* sem config → papel pelo aprovador legado */ }
  const ps = papeisDe(cfgAtual, quem);
  if (!ps.includes('gestor') && !ps.includes('admin')) return json(res, 403, { ok: false, erro: 'Só gestores ou admin do painel importam o custo/h do Odoo.' });
  const b = await lerBody(req);
  let pessoas;
  try { pessoas = await jiraUsuariosAtivos(); } catch (e) {
    return json(res, 502, { ok: false, erro: `Jira: ${String(e && e.message ? e.message : e).slice(0, 200)}` });
  }
  const r = await sincronizaCustos({ sb: { base, headers }, pessoas, agora: new Date().toISOString(), dry: !!(b && b.dry) });
  res.setHeader('Cache-Control', 'no-store');
  return json(res, 200, r);
}

// ===========================================================================
// 📊 DASHBOARD DE KPIs — leitura das fotos (GET) e o ↻ atualizar agora (POST) — 2026-11-07
// As fotos vivem em linhas `kpis_<segunda>` / `kpim_<AAAA-MM>` (o GET normal só devolve `default`, então R$ e custo por pessoa nunca descem com a
// config). O PAPEL é decidido AQUI (papeisDe, como no ?semanal=1): quem não vê tudo não recebe nenhum R$ — o recorte é do servidor, a tela só avisa.
// ===========================================================================
async function kpisRota(req, res, base, headers) {
  const quem = await planAuth(req);
  if (!quem.ok) return json(res, 401, { ok: false, erro: quem.erro });
  const q = req.query || {};
  // Revisão de 2026-11-07: se a config não lê, NÃO se rebaixa a pessoa a consultor em silêncio (a tela mostraria "sem R$" como se fosse o perfil) — 502.
  let cfg;
  try {
    const rc = await fetch(`${base}/rest/v1/${TABELA}?id=eq.${ID}&select=data`, { headers });
    if (!rc.ok) throw new Error(`Supabase ${rc.status}`);
    const rows = await rc.json();
    cfg = (Array.isArray(rows) && rows[0] && rows[0].data) || {};
  } catch (e) { cfg = null; }
  res.setHeader('Cache-Control', 'no-store');
  if (!cfg) return json(res, 502, { ok: false, erro: 'Não consegui ler a configuração para decidir o seu perfil — tente de novo.' });
  const papeis = papeisDe(cfg, quem);
  const horizonte = kpiHorizonte(spHoje());
  if (req.method === 'POST') {
    const b = await lerBody(req);
    if (String((b && b.acao) || '') !== 'atualizar') return json(res, 400, { ok: false, erro: 'Ação desconhecida — use {acao:"atualizar"}.' });
    if (!papeis.includes('gestor') && !papeis.includes('admin')) return json(res, 403, { ok: false, erro: 'Só gestores ou admin do painel refazem as fotos de KPI agora.' });
    // Trava do ↻ (revisão de 2026-11-07): BEST-EFFORT por instância (memória da função) — só é armada no SUCESSO, para um erro não prender o gestor por
    // um minuto; a proteção real contra refeitas simultâneas é o upsert idempotente (a mesma linha é trocada, nada duplica).
    if (cacheGet('kpi:atualizar')) return json(res, 429, { ok: false, erro: 'As fotos acabaram de ser refeitas — aguarde um minuto.' });
    let r;
    try { r = await fotosKpi({ cfg, sb: { base, headers }, soCorrente: true, devolve: true, orcamentoMs: 50000 }); }
    catch (e) { return json(res, 502, { ok: false, erro: `Não consegui refazer as fotos: ${String(e && e.message ? e.message : e).slice(0, 200)}` }); }
    if (!r.correnteOk) return json(res, 502, { ok: false, erro: `Não consegui refazer as fotos${r.erro ? `: ${r.erro}` : '.'}`, falhas: r.falhas });
    cacheSetTTL('kpi:atualizar', 1, 1);
    return json(res, 200, { ok: true, papeis, accountId: quem.accountId, ...horizonte, itens: r.fotos.map((f) => recorteKpi(f, { papeis, accountId: quem.accountId })), truncado: r.truncado });
  }
  const gran = String(q.gran || 'sem');
  if (gran !== 'sem' && gran !== 'mes') return json(res, 400, { ok: false, erro: 'gran inválido — use sem ou mes.' });
  const ateQ = String(q.ate || '').trim();
  if (ateQ && !dataValida(ateQ)) return json(res, 400, { ok: false, erro: 'ate inválido — use AAAA-MM-DD (uma data que exista).' });
  const nQ = Math.floor(Number(q.n));
  const n = Math.max(1, Math.min(gran === 'mes' ? KPIM_MAX : KPIS_MAX, Number.isFinite(nQ) && nQ > 0 ? nQ : (gran === 'mes' ? 12 : 52)));
  const fim = kpiChaveDe(gran, ateQ || spHoje());
  const chaves = kpiChaves(gran, fim, n);
  const fotos = await leKpis({ gran, ate: fim, n }, { base, headers });
  const dentro = new Set(chaves);
  const itens = fotos.filter((f) => dentro.has(f.chave)).map((f) => recorteKpi(f, { papeis, accountId: quem.accountId }));
  const tem = new Set(itens.map((f) => f.chave));
  return json(res, 200, {
    ok: true, gran, n, de: chaves[0] || '', ate: ateQ || spHoje(), fim, papeis, accountId: quem.accountId,
    ...horizonte, itens, pendentes: chaves.filter((c) => !tem.has(c)).length,
  });
}

// ============================================================================
// 🧭 DISCIPLINA DO TIME — leitura das fotos diárias (GET /api/config?disc=1, 2026-11-16). As fotos vivem em linhas `disc_<AAAA-MM-DD>` (o GET normal só
// devolve `default`); o PAPEL é decidido AQUI (papeisDe) e o recorte é do servidor: quem não vê tudo recebe os totais do time e só a própria linha.
// ============================================================================
async function discRota(req, res, base, headers) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return json(res, 405, { ok: false, erro: 'Use GET' });
  const quem = await planAuth(req);
  if (!quem.ok) return json(res, 401, { ok: false, erro: quem.erro });
  const q = req.query || {};
  let cfg;
  try {
    const rc = await fetch(`${base}/rest/v1/${TABELA}?id=eq.${ID}&select=data`, { headers });
    if (!rc.ok) throw new Error(`Supabase ${rc.status}`);
    const rows = await rc.json();
    cfg = (Array.isArray(rows) && rows[0] && rows[0].data) || {};
  } catch (e) { cfg = null; }
  if (!cfg) return json(res, 502, { ok: false, erro: 'Não consegui ler a configuração para decidir o seu perfil — tente de novo.' });
  const papeis = papeisDe(cfg, quem);
  const gran = String(q.gran || 'dia');
  if (gran !== 'dia' && gran !== 'sem') return json(res, 400, { ok: false, erro: 'gran inválido — use dia ou sem.' });
  const ateQ = String(q.ate || '').trim();
  if (ateQ && !dataValida(ateQ)) return json(res, 400, { ok: false, erro: 'ate inválido — use AAAA-MM-DD (uma data que exista).' });
  const nQ = Math.floor(Number(q.n));
  const teto = gran === 'sem' ? 60 : 132;
  const n = Math.max(1, Math.min(teto, Number.isFinite(nQ) && nQ > 0 ? nQ : (gran === 'sem' ? 26 : 66)));
  const hoje = spHoje();
  const fimQ = ateQ || (gran === 'sem' ? hoje : discAlvo(hoje, cfg));
  const chaves = discChaves(gran, fimQ, n, cfg);
  if (!chaves.length) return json(res, 400, { ok: false, erro: 'Período inválido.' });
  const fim = chaves[chaves.length - 1];
  const ateDia = gran === 'sem' ? addDiasIso(fim, 6) : fim;
  const sb = { base, headers };
  let fotos; let ids;
  try {
    [fotos, ids] = await Promise.all([
      leDisc({ ate: ateDia, n: gran === 'sem' ? Math.min(DISC_MAX, n * 5 + 1) : n + 1 }, sb),
      leIdsDisc('', sb),
    ]);
  } catch (e) { return json(res, 502, { ok: false, erro: `Não consegui ler as fotos: ${String(e && e.message ? e.message : e).slice(0, 200)}` }); }
  const itens = discRecs({ gran, chaves, fotos }).map((r) => recorteDisc(r, { papeis, accountId: quem.accountId }));
  const dias = [...ids].sort();
  const semFoto = itens.filter((r) => r.vazio && r.ate >= DISC_HOJE_DESDE).length;
  return json(res, 200, {
    ok: true, gran, n, de: chaves[0], ate: ateDia, fim, papeis, accountId: quem.accountId,
    horizonte: dias[0] || '', desde: DISC_HOJE_DESDE, planAte: DISC_PLAN_ATE, itens, pendentes: semFoto,
  });
}

// ============================================================================
// 📘 AJUDA COM A DOCUMENTAÇÃO DO NOTION (2026-11-22) — GET ?ajuda=indice|proc&p=|busca e POST ?ajuda=1 {acao:'sincronizar'}. As linhas `ajuda_indice` e
// `ajuda_p_<arq>` são escritas pelo cron do api/teams.js (api/_lib/ajuda.js); aqui só a leitura (identidade obrigatória: o texto não é público) e o ↻ do gestor.
// ============================================================================
const AJUDA_SINC_ESPERA_MIN = 0.5;    // 30 s entre sincronizações manuais (por instância)
async function ajudaRota(req, res, base, headers) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'POST') return json(res, 405, { ok: false, erro: 'Use GET ou POST' });
  const quem = await planAuth(req);
  if (!quem.ok) return json(res, 401, { ok: false, erro: quem.erro });
  const q = req.query || {};
  const sb = { base, headers };
  // O papel decide só o que se MOSTRA (podeSinc/diag): config que não lê → sem papel, nunca 502 (a leitura da ajuda não depende dele).
  const papeis = async () => {
    try { return papeisDe(((await sbRows(await sbFetch(base, headers, `${TABELA}?id=eq.${ID}&select=data`)))[0] || {}).data || {}, quem); } catch (e) { return null; }
  };
  const ehGestor = (ps) => !!ps && (ps.includes('gestor') || ps.includes('admin'));
  if (req.method === 'POST') {
    if (String(q.ajuda) !== '1') return json(res, 405, { ok: false, erro: 'Use GET para ler a ajuda; o POST é ?ajuda=1.' });
    const b = await lerBody(req);
    if (String((b && b.acao) || '') !== 'sincronizar') return json(res, 400, { ok: false, erro: 'Ação desconhecida — use {acao:"sincronizar"}.' });
    const ps = await papeis();
    if (!ps) return json(res, 502, { ok: false, erro: 'Não consegui ler a configuração para decidir o seu perfil — tente de novo.' });
    if (!ehGestor(ps)) return json(res, 403, { ok: false, erro: 'Só gestores ou admin do painel atualizam a documentação agora.' });
    if (cacheGet('ajuda:sinc')) return json(res, 429, { ok: false, erro: 'A documentação acabou de ser atualizada — aguarde 30 segundos.' });
    cacheSetTTL('ajuda:sinc', 1, AJUDA_SINC_ESPERA_MIN);   // armada ao COMEÇAR: a tela repete a chamada ao fim desta (> 30 s depois, pelo orçamento)
    const r = await ajudaSincroniza({ sb, orcamentoMs: 45000, forcar: !!(b && b.forcar) });
    return json(res, r.ok || r.semChave ? 200 : 502, r);
  }
  const modo = String(q.ajuda);
  try {
    if (modo === 'indice') {
      const idx = await ajudaLeIndice(sb);
      const ps = await papeis();
      const gestor = ehGestor(ps);
      const semChave = !process.env.NOTION_TOKEN;
      const rec = ajudaRecorteIndice(idx || {}, { gestor });
      const comConteudo = rec.procs.some((p) => p.editadoEm);
      const estado = comConteudo ? 'ok' : (semChave ? 'sem-chave' : 'vazio');
      const { v: _v, ...resto } = rec; void _v;
      return json(res, 200, { ok: true, estado, ...resto, podeSinc: gestor, ...(comConteudo && semChave ? { semChave: true } : {}) });
    }
    if (modo === 'proc') {
      const arq = String(q.p || '').trim().toLowerCase();
      if (!RE_ARQ_AJUDA.test(arq)) return json(res, 400, { ok: false, erro: 'p inválido — use o arq do processo (ex.: ti-14-007).' });
      const linha = await ajudaLeProc(sb, arq);
      if (!linha) return json(res, 404, { ok: false, erro: 'Processo ainda não sincronizado.' });
      const { busca: _b, ...semBusca } = linha; void _b;
      return json(res, 200, { ok: true, p: arq, ...semBusca });
    }
    if (modo === 'busca') return json(res, 200, { ok: true, itens: await ajudaLeBusca(sb) });
    return json(res, 400, { ok: false, erro: 'ajuda inválida — use indice, proc&p= ou busca.' });
  } catch (e) {
    return json(res, 502, { ok: false, erro: `Não consegui ler a documentação: ${String(e && e.message ? e.message : e).slice(0, 200)}` });
  }
}

// ============================================================================
// 🔔 Web Push (2026-11-09, camada iPad) — /api/config?push=1
//   GET  [&e=<sha256(endpoint).slice(0,16)>] -> { ok, configurado, chave, inscrito, n, prefs, podeSexta }   (+ motivo quando faltam as envs VAPID)
//   POST {acao:'inscrever', sub:{endpoint,keys:{p256dh,auth}}, ua} -> { ok, id, n, prefs }
//        {acao:'cancelar', endpoint} -> { ok, n }   ·  {acao:'prefs', prefs:{convites,reunioes,sexta,plano,bloqueios,lembretes}} -> { ok, prefs }
//        {acao:'testar'} -> { ok, enviados }  (1 por minuto por pessoa, em memória; só as inscrições da PRÓPRIA pessoa)
// Identidade pelo Jira (planAuth); 401 sem ela; 503 + motivo sem VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY. Nunca devolve endpoint (nem de outra pessoa:
// o GET só diz se o `e` pedido está entre as inscrições da própria pessoa). As inscrições moram em `push_<accountId>` (api/_lib/push.js).
const PUSH_MOTIVO = 'Notificações não configuradas no servidor (faltam VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY na Vercel).';
const _pushTeste = new Map();   // accountId -> instante do último teste (best-effort por instância)
async function pushRota(req, res, base, headers) {
  res.setHeader('Cache-Control', 'no-store');
  const quem = await planAuth(req);
  if (!quem.ok) return json(res, 401, { ok: false, erro: quem.erro });
  const acc = String(quem.accountId || '');
  if (!acc) return json(res, 401, { ok: false, erro: 'Sem accountId no Jira.' });
  const sb = { base, headers };
  const configurado = pushConfigurado();
  if (req.method === 'POST') {
    if (!configurado) return json(res, 503, { ok: false, configurado: false, motivo: PUSH_MOTIVO, erro: PUSH_MOTIVO });
    const b = await lerBody(req);
    const acao = String((b && b.acao) || '');
    try {
      if (acao === 'inscrever') {
        const ua = String(b.ua || (req.headers && req.headers['user-agent']) || '');
        const d = await pushInscreve(acc, b.sub, ua, b.prefs, sb);
        return json(res, 200, { ok: true, id: pushIdDe(b.sub.endpoint), n: d.subs.length, prefs: d.prefs });
      }
      if (acao === 'cancelar') {
        const d = await pushCancela(acc, String((b && b.endpoint) || ''), sb);
        return json(res, 200, { ok: true, n: d.subs.length });
      }
      if (acao === 'prefs') {
        const d = await pushPrefs(acc, b.prefs, sb);
        return json(res, 200, { ok: true, prefs: d.prefs });
      }
      if (acao === 'testar') {
        const ult = _pushTeste.get(acc) || 0;
        if (Date.now() - ult < 60000) return json(res, 429, { ok: false, erro: 'Um teste por minuto — aguarde um instante.' });
        const d = await pushLe(acc, sb);
        if (!d.subs.length) return json(res, 200, { ok: false, enviados: 0, erro: 'Nenhuma inscrição neste usuário — ative as notificações primeiro.' });
        _pushTeste.set(acc, Date.now());
        if (_pushTeste.size > 500) for (const k of _pushTeste.keys()) { _pushTeste.delete(k); if (_pushTeste.size <= 250) break; }
        // o teste ignora as preferências (tipo fora da lista) e vai só para a própria pessoa
        const r = await pushEnviaPara([{ accountId: acc }], { titulo: '🔔 Notificações ativas', corpo: 'Notificações ativas neste iPad', url: '/', tag: 'teste' }, { tipo: 'teste', sb });
        return json(res, 200, { ok: r.enviados > 0, enviados: r.enviados, ...(r.enviados ? {} : { erro: 'O envio de teste não chegou ao serviço de push — tente reativar as notificações.' }) });
      }
    } catch (e) {
      const st = Number(e && e.status) || 500;
      return json(res, st, { ok: false, erro: String(e && e.message ? e.message : e).slice(0, 200) });
    }
    return json(res, 400, { ok: false, erro: 'Ação desconhecida — use inscrever, cancelar, prefs ou testar.' });
  }
  if (req.method !== 'GET') return json(res, 405, { ok: false, erro: 'Use GET ou POST' });
  let d;
  try { d = await pushLe(acc, sb); } catch (e) { return json(res, 502, { ok: false, erro: 'Não consegui ler as suas notificações — tente de novo.' }); }
  // podeSexta: gestor/admin (papeisDe) ou gerente de algum projeto (cfg.projGerentes). A config que não lê só esconde a categoria.
  let podeSexta = false;
  try {
    const rc = await fetch(`${base}/rest/v1/${TABELA}?id=eq.${ID}&select=data`, { headers });
    if (rc.ok) {
      const rows = await rc.json();
      const cfg = (Array.isArray(rows) && rows[0] && rows[0].data) || {};
      const ps = papeisDe(cfg, quem);
      podeSexta = ps.includes('gestor') || ps.includes('admin') || meusProjetos(cfg, acc, quem.email).length > 0;
    }
  } catch (e) { /* segue sem a categoria */ }
  const e = String((req.query && req.query.e) || '').trim().toLowerCase();
  return json(res, 200, {
    ok: true, configurado, ...(configurado ? { chave: pushChavePublica() } : { motivo: PUSH_MOTIVO }),
    inscrito: /^[0-9a-f]{16}$/.test(e) ? d.subs.some((s) => s.id === e) : false, n: d.subs.length, prefs: d.prefs, podeSexta,
  });
}

/** Horas e limites que o portal mostra: os parâmetros de ciclo só valem para contrato AMS (um contrato que já foi AMS
 *  e mudou de tipo pode ter horasCiclo/minMes/tetoMes antigos guardados). */
export function portalHorasContrato(c) {
  const ams = !c || !c.tipo || c.tipo === 'ams';   // sem tipo = legado, tratado como AMS (como sempre foi)
  return { contratadasCiclo: Number(ams && c && c.horasCiclo != null ? c.horasCiclo : (c && c.horasContratadas)) || 0,
    minMes: ams ? (Number(c && c.minMes) || 0) : 0, tetoMes: ams ? (Number(c && c.tetoMes) || 0) : 0 };
}

// ===========================================================================
// 🔑 LOGIN (2026-11-28) — sub-rota ?auth, sem função nova. Sempre `no-store`; não existe no host do portal (a cerca do handler).
//   GET  ?auth=cfg                                   → { ok, entra:{ ativo, tenant, clientId, autorizar }, teamsApps:[id] } (sem segredo)
//   POST ?auth=1 {acao:'entra', code, verifier, nonce, redirect} → sessão do Hub (a lógica mora em api/_lib/sessao.js e entra.js)
//   POST ?auth=1 {acao:'eu'} (+ Authorization ou x-jira-*)       → { ok, accountId, email, nome, via, temToken }
// ===========================================================================
function ipDe(req) {
  const h = req.headers || {};
  const f = String(h['x-forwarded-for'] || '').split(',')[0].trim();
  return f || String(h['x-real-ip'] || '') || String((req.socket && req.socket.remoteAddress) || '') || 'desconhecido';
}
// 🪟 Ids do app do Teams que podem receber o resultado da janela de login (/teams/entrar.html), além do id do manifesto (que a
// própria janela conhece). Publicado no catálogo da empresa, o Teams pode informar o id do catálogo: ele vai em TEAMS_APP_IDS (vírgula).
function teamsAppsExtras() {
  return String(process.env.TEAMS_APP_IDS || '').split(',').map((s) => s.trim().toLowerCase())
    .filter((s) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s)).slice(0, 10);
}
async function authRota(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const q = String((req.query && req.query.auth) || '');
  if (req.method === 'GET' && q === 'cfg') {
    const c = entraCfg();
    return json(res, 200, { ok: true, entra: { ativo: c.ativo, tenant: c.ativo ? c.tenant : '', clientId: c.ativo ? c.clientId : '',
      autorizar: c.ativo ? `${c.autoridade}/${c.tenant}/oauth2/v2.0/authorize` : '' }, teamsApps: teamsAppsExtras() });
  }
  if (req.method !== 'POST') return json(res, 405, { ok: false, erro: 'Use POST' });
  const raw = await lerBody(req);
  const b = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  const acao = String(b.acao || '');
  if (acao === 'entra') {
    if (entraLimiteExcedido(ipDe(req))) return json(res, 429, { ok: false, erro: 'Muitas tentativas de login. Espere um minuto e tente de novo.' });
    const r = await loginEntra(b);
    return json(res, r.status, r.corpo);
  }
  if (acao === 'eu') {
    const id = await identidade(req, b);
    if (!id.ok) return json(res, 401, { ok: false, erro: id.erro });
    return json(res, 200, { ok: true, accountId: id.accountId || '', email: id.email || '', nome: id.nome || '', via: id.via, temToken: id.via === 'jira' });
  }
  return json(res, 400, { ok: false, erro: 'Ação desconhecida.' });
}

// ============================================================================
// 🤝 Realizado do timesheet do parceiro (GET/POST /api/config?parc=…, 2026-11-29) — regras e formato em api/_lib/parcerias.js.
// ============================================================================
async function parcRota(req, res, base, headers) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'POST') return json(res, 405, { ok: false, erro: 'Use GET ou POST' });
  const b = req.method === 'POST' ? await lerBody(req) : {};
  const id = await identidade(req, b);
  if (!id.ok) return json(res, id.status === 502 ? 502 : 401, { ok: false, erro: id.semCredencial ? 'Identifique-se (Microsoft ou e-mail + token do Jira).' : id.erro });
  const acc = String(id.accountId || '');
  if (!acc) return json(res, 401, { ok: false, erro: 'Sem accountId no Jira.' });
  let cfg;
  try {
    const rc = await fetch(`${base}/rest/v1/${TABELA}?id=eq.${ID}&select=data`, { headers });
    if (!rc.ok) throw new Error(`Supabase ${rc.status}`);
    const rows = await rc.json();
    cfg = (Array.isArray(rows) && rows[0] && rows[0].data) || {};
  } catch (e) { cfg = null; }
  if (!cfg) return json(res, 502, { ok: false, erro: 'Não consegui ler a configuração — tente de novo.' });
  const ctx = { base, headers };
  const intervalo = (de, ate) => parcDataValida(de) && parcDataValida(ate) && ate >= de && parcDiasEntre(de, ate) <= PARC_MAX_DIAS;
  try {
    if (req.method === 'GET') {
      if (String(req.query.parc) !== 'real') return json(res, 400, { ok: false, erro: 'Use parc=real.' });
      const cid = String(req.query.contrato || ''); const de = String(req.query.de || ''); const ate = String(req.query.ate || '');
      if (!parcIdValido(cid)) return json(res, 400, { ok: false, erro: 'Contrato inválido.' });
      if (!intervalo(de, ate)) return json(res, 400, { ok: false, erro: 'Intervalo inválido (AAAA-MM-DD, até 124 dias).' });
      if (!parcContratoDe(cfg, cid)) return json(res, 404, { ok: false, erro: 'Contrato não encontrado.' });
      const r = await parcLe(ctx, cid, de, ate);
      return json(res, 200, { ok: true, cel: r.cel, rev: r.rev });
    }
    const acao = String((b && b.acao) || '');
    if (acao === 'meus') {
      const de = String(b.de || ''); const ate = String(b.ate || '');
      if (!intervalo(de, ate)) return json(res, 400, { ok: false, erro: 'Intervalo inválido (AAAA-MM-DD, até 124 dias).' });
      const r = await parcMeus(ctx, cfg, acc, de, ate);
      return json(res, 200, { ok: true, cel: r.cel, contratos: r.contratos });
    }
    if (acao === 'lancar') {
      const cid = String(b.contrato || '');
      if (!parcIdValido(cid)) return json(res, 400, { ok: false, erro: 'Contrato inválido.' });
      if (!Array.isArray(b.cels) || !b.cels.length) return json(res, 400, { ok: false, erro: 'Nenhuma célula para lançar.' });
      if (b.cels.length > PARC_MAX_CELS) return json(res, 400, { ok: false, erro: `Máximo de ${PARC_MAX_CELS} células por pedido.` });
      if (!parcContratoDe(cfg, cid)) return json(res, 404, { ok: false, erro: 'Contrato não encontrado.' });
      const papel = parcPapel(papeisDe(cfg, id));
      const r = await parcGrava(ctx, cfg, cid, { accountId: acc, ...papel }, b.cels, spHoje());
      if (r.naoAchou) return json(res, 404, { ok: false, erro: 'Contrato não encontrado.' });
      if (r.conflito) return json(res, 409, { ok: false, conflito: true, erro: 'Outra pessoa gravou ao mesmo tempo — tente de novo.' });
      const negadas = r.recusadas.filter((x) => x.codigo === 'permissao' || x.codigo === 'apurado');
      if (!Object.keys(r.cel).length && negadas.length && negadas.length === r.recusadas.length) {
        return json(res, 403, { ok: false, erro: negadas[0].motivo, cel: {}, recusadas: r.recusadas, avisos: r.avisos });
      }
      return json(res, 200, { ok: true, cel: r.cel, recusadas: r.recusadas, avisos: r.avisos, rev: r.rev });
    }
    // 🧹 Órfãos da grade (R299): listar / mover / apagar horas sem projeto, sem recurso ou sem alocação. Só gestor/admin/negócio.
    if (acao === 'orfas' || acao === 'orfas-mover' || acao === 'orfas-apagar') {
      const cid = String(b.contrato || '');
      if (!parcIdValido(cid)) return json(res, 400, { ok: false, erro: 'Contrato inválido.' });
      const contrato = parcContratoDe(cfg, cid);
      if (!contrato) return json(res, 404, { ok: false, erro: 'Contrato não encontrado.' });
      const papel = parcPapel(papeisDe(cfg, id));
      if (!papel.todos) return json(res, 403, { ok: false, erro: 'Só gestor, admin ou negócio veem e tratam as horas órfãs.' });
      if (acao === 'orfas') {
        const { linhas } = await parcLeTudo(ctx, cid);
        const cel = {};
        Object.keys(linhas).forEach((ym) => { const cl = linhas[ym].data && linhas[ym].data.cel; if (cl && typeof cl === 'object') Object.assign(cel, cl); });
        const orfas = parcOrfas(contrato, cel);
        return json(res, 200, { ok: true, orfas, total: { n: orfas.reduce((s, o) => s + o.n, 0), h: Math.round(orfas.reduce((s, o) => s + o.h, 0) * 100) / 100 } });
      }
      const par = (x) => ((x && typeof x === 'object' && String(x.f || '') && String(x.p || '')) ? { f: String(x.f).slice(0, 120), p: String(x.p).slice(0, 120) } : null);
      const de = par(b.de); const para = acao === 'orfas-mover' ? par(b.para) : null;
      if (!de) return json(res, 400, { ok: false, codigo: 'invalida', erro: 'Informe o projeto e a pessoa de origem.' });
      if (acao === 'orfas-mover' && !para) return json(res, 400, { ok: false, codigo: 'invalida', erro: 'Informe o projeto e a pessoa de destino.' });
      const dry = b.dry === true;
      if (!dry && !(Number.isInteger(b.n) && b.n >= 0)) return json(res, 400, { ok: false, codigo: 'invalida', erro: 'Informe quantas células você viu (n).' });
      const r = await parcOrfasExecuta(ctx, cfg, cid, { acao: acao === 'orfas-mover' ? 'mover' : 'apagar', de, para, n: b.n, dry }, { accountId: acc, ...papel }, spHoje());
      if (r.naoAchou) return json(res, 404, { ok: false, erro: 'Contrato não encontrado.' });
      if (r.mudou) return json(res, 409, { ok: false, mudou: true, n: r.n, erro: 'Os lançamentos mudaram desde que você abriu a lista — releia e confirme de novo.' });
      if (r.conflito) return json(res, 409, { ok: false, conflito: true, erro: 'Outra pessoa gravou ao mesmo tempo — tente de novo.', ...(r.parcial ? { parcial: r.parcial } : {}) });
      if (r.erro) return json(res, r.erro.codigo === 'nao-orfa' ? 409 : (r.erro.codigo === 'permissao' ? 403 : 400), { ok: false, codigo: r.erro.codigo, erro: r.erro.motivo });
      return json(res, 200, r);
    }
    return json(res, 400, { ok: false, erro: 'Ação desconhecida.' });
  } catch (e) { return json(res, 502, { ok: false, erro: `Não consegui acessar o banco: ${String(e && e.message ? e.message : e).slice(0, 200)}` }); }
}

// ============================================================================
// 🗒 Histórico de ações do painel em linhas próprias (GET/POST /api/config?acoes=…, R296, 2026-12-06) — regras e formato em api/_lib/acoes.js.
// Identidade SEM `exigeToken`: o envio roda em segundo plano e não pode abrir o pedido de token.
// ============================================================================
async function acoesRota(req, res, base, headers) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'POST') return json(res, 405, { ok: false, erro: 'Use GET ou POST' });
  const b = req.method === 'POST' ? await lerBody(req) : {};
  const id = await identidade(req, b);
  if (!id.ok) return json(res, id.status === 502 ? 502 : 401, { ok: false, erro: id.semCredencial ? 'Identifique-se (Microsoft ou e-mail + token do Jira).' : id.erro });
  const acc = String(id.accountId || '');
  if (!acc) return json(res, 401, { ok: false, erro: 'Sem accountId no Jira.' });
  const nome = String(id.nome || String(id.email || '').split('@')[0] || acc);
  const r = await acoesAtende({ metodo: req.method, query: req.query || {}, corpo: b, quem: { accountId: acc, nome }, ctx: { base, headers }, hoje: spHoje() });
  return json(res, r.status, r.corpo);
}

// ============================================================================
// ⏰ Lembretes individuais (GET/POST /api/config?lemb=…, R210, 2026-12-06) — regras, formato e textos em api/_lib/lembretes.js.
// GET → as preferências da PRÓPRIA pessoa + o que o time ligou + a tabela de tipos + os canais; POST {acao:'prefs'|'testar'}. Identidade SEM `exigeToken`.
// ============================================================================
async function lembRota(req, res, base, headers) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'POST') return json(res, 405, { ok: false, erro: 'Use GET ou POST' });
  const b = req.method === 'POST' ? await lerBody(req) : {};
  const id = await identidade(req, b);
  if (!id.ok) return json(res, id.status === 502 ? 502 : 401, { ok: false, erro: id.semCredencial ? 'Identifique-se (Microsoft ou e-mail + token do Jira).' : id.erro });
  const acc = String(id.accountId || '');
  if (!acc) return json(res, 401, { ok: false, erro: 'Sem accountId no Jira.' });
  let cfg = {};
  if (req.method === 'GET') {
    try {
      const rc = await fetch(`${base}/rest/v1/${TABELA}?id=eq.${ID}&select=data`, { headers });
      if (!rc.ok) return json(res, 502, { ok: false, erro: 'Não consegui ler a configuração do time.' });
      const rows = await rc.json();
      cfg = (Array.isArray(rows) && rows[0] && rows[0].data) || {};
    } catch (e) { return json(res, 502, { ok: false, erro: 'Não consegui ler a configuração do time.' }); }
  }
  const nome = String(id.nome || String(id.email || '').split('@')[0] || acc);
  const r = await lembAtende({ metodo: req.method, corpo: b, quem: { accountId: acc, nome, email: id.email || '' }, ctx: { base, headers }, cfg,
    painel: `https://${(req.headers && req.headers.host) || 'jirainsight.vercel.app'}` });
  return json(res, r.status, r.corpo);
}

// ============================================================================
// 📰 Resumo do dia (POST /api/config?resumodia=1, R317, 2026-12-26) — cálculo, texto, assinatura e publicação em api/_lib/resumoDia.js.
// ============================================================================
async function resumoDiaRota(req, res, base, headers) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return json(res, 405, { ok: false, erro: 'Use POST' });
  const ctx = medeResposta(res, { tipo: 'horas' });
  const b = await lerBody(req);
  const id = await identidade(req, b);
  if (!id.ok) return json(res, id.status === 502 ? 502 : 401, { ok: false, erro: id.semCredencial ? 'Identifique-se (Microsoft ou e-mail + token do Jira).' : id.erro });
  if (!id.accountId) return json(res, 401, { ok: false, erro: 'Sem accountId no Jira.' });
  let cfg = null;   // quem pode publicar e quem é cobrado saem da config: sem ela não dá para seguir
  try { const rows = await sbRows(await sbFetch(base, headers, `${TABELA}?id=eq.${ID}&select=data`)); cfg = (Array.isArray(rows) && rows[0] && rows[0].data) || {}; } catch (e) { /* null */ }
  if (!cfg) return json(res, 502, { ok: false, codigo: 'banco', erro: 'Não consegui ler a configuração do time — tente de novo em instantes.' });
  const r = await rdgAtende({ corpo: b, quem: { accountId: id.accountId, nome: id.nome || '', email: id.email || '' }, cfg, sb: { base, headers }, ctx,
    painel: `https://${(req.headers && req.headers.host) || 'jirainsight.vercel.app'}` });
  return json(res, r.status, r.corpo);
}

export default async function handler(req, res) {
  const t0 = Date.now();
  if (hostEhPortal(req) && !(req.query && (req.query.pcli || req.query.portal))) {
    res.setHeader('Cache-Control', 'no-store');
    return json(res, 404, { ok: false, erro: 'Não encontrado.' });
  }
  // 🔑 Login (Microsoft Entra / sessão do Hub): não depende do Supabase.
  if (req.query && req.query.auth) {
    try { return await authRota(req, res); }
    catch (err) { return json(res, 500, { ok: false, erro: 'Falha no login.' }); }
  }
  // GET /api/config?versao=1 → versão do deploy (commit/PR), injetada pela Vercel no runtime.
  // O merge squash guarda o nº do PR no fim da mensagem do commit: "Título (#60)".
  if (req.query && req.query.versao) {
    const sha = String(process.env.VERCEL_GIT_COMMIT_SHA || '').slice(0, 7);
    const msg = String(process.env.VERCEL_GIT_COMMIT_MESSAGE || '').split('\n')[0];
    const m = msg.match(/\(#(\d+)\)\s*$/);
    const owner = String(process.env.VERCEL_GIT_REPO_OWNER || 'dfg-dexterity');
    const repo = String(process.env.VERCEL_GIT_REPO_SLUG || 'jirainsight');
    return json(res, 200, {
      sha, pr: m ? m[1] : '', titulo: msg.replace(/\s*\(#\d+\)\s*$/, '').slice(0, 140),
      url: `https://github.com/${owner}/${repo}`,
    });
  }
  const base = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const key = process.env.SUPABASE_ANON_KEY || '';
  const token = String((req.query && req.query.portal) || '');

  if (token && (!base || !key)) return json(res, 200, { ok: false, erro: 'Supabase não configurado.' });
  if (!base || !key) return json(res, 200, { configurado: false });

  const headers = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };

  try {
    if (token) return await portal(req, res, base, headers, token, t0);

    // 🔐 Área do cliente (conta com e-mail e senha) — sub-rota, sem função nova.
    if (req.query && req.query.pcli) return await portalCliente(req, res, base, headers, t0);

    // 📋 Meu Planejamento: sub-API própria (sempre POST, com identidade do Jira).
    if (req.query && req.query.plan) {
      if (req.method !== 'POST') return json(res, 405, { ok: false, erro: 'Use POST' });
      return await planejamento(req, res, base, headers);
    }

    // 📆 Hoje: o planejamento do dia da pessoa (sempre POST, com identidade do Jira).
    if (req.query && req.query.dia) {
      if (req.method !== 'POST') return json(res, 405, { ok: false, erro: 'Use POST' });
      return await planejamentoDia(req, res, base, headers);
    }

    // 🤝 Realizado do timesheet do parceiro (GET público de leitura com identidade / POST lançar|meus).
    if (req.query && req.query.parc) return await parcRota(req, res, base, headers);

    // 🗒 Histórico de ações do painel (uma linha por pessoa e dia; não regrava a config).
    if (req.query && req.query.acoes) return await acoesRota(req, res, base, headers);

    // ⏰ Lembretes individuais: preferências da pessoa, o que o time liga e o exemplo (GET/POST, identidade obrigatória).
    if (req.query && req.query.lemb) return await lembRota(req, res, base, headers);

    // 📰 Resumo do dia: prévia e publicação no Teams (POST, identidade obrigatória).
    if (req.query && req.query.resumodia) return await resumoDiaRota(req, res, base, headers);

    // 📌 Registro semanal do status report (GET/POST, identidade obrigatória) — ANTES de srs/sr.
    if (req.query && req.query.srreg) return await srrRota(req, res, base, headers);

    // 🧭 Meus projetos: as situações de todos os projetos numa leitura só (GET, identidade obrigatória).
    if (req.query && req.query.srs) return await statusReportLote(req, res, base, headers);

    // 📋 Status report: a situação do projeto (GET público / POST com identidade do Jira).
    if (req.query && req.query.sr) return await statusReportRow(req, res, base, headers);

    // 💵 Custo/h do Odoo: o gestor pede a sincronização agora (o cron do api/teams.js faz a mesma coisa 1× por dia útil).
    if (req.query && req.query.custos) return await custosOdooRota(req, res, base, headers);

    // 📊 Uso do painel: grava o lote (POST) e devolve o período somado (GET).
    if (req.query && req.query.uso) {
      return req.method === 'POST' ? await usoGrava(req, res, base, headers) : await usoLe(req, res, base, headers);
    }

    // 📊 Dashboard de KPIs: as fotos semanais/mensais recortadas pelo papel (GET) e o ↻ atualizar agora (POST, gestor/admin).
    if (req.query && req.query.kpis) return await kpisRota(req, res, base, headers);

    // 🧭 Disciplina do time: as fotos diárias recortadas pelo papel (GET, com identidade).
    if (req.query && req.query.disc) return await discRota(req, res, base, headers);

    // 📘 Ajuda com a documentação do Notion: leitura (GET) e o ↻ do gestor (POST), sempre com identidade.
    if (req.query && req.query.ajuda) return await ajudaRota(req, res, base, headers);

    // 🔔 Web Push (iPad): inscrição, preferências e teste da PRÓPRIA pessoa (GET/POST, identidade obrigatória).
    if (req.query && req.query.push) return await pushRota(req, res, base, headers);

    // 📸 Histórico da Rentabilidade: a fatia de um plano nas fotos diárias/semanais (GET, com identidade).
    if (req.query && req.query.rentabhist) return await rentabHistLe(req, res, base, headers);

    // 📊 Relatório semanal: as fotos, recortadas pelo papel de quem pede (GET, com identidade).
    if (req.query && req.query.semanal) return await semanalLe(req, res, base, headers);

    // 🎯 Prioridades do time: log de decisões (sempre POST, com identidade do Jira).
    if (req.query && req.query.dec) {
      if (req.method !== 'POST') return json(res, 405, { ok: false, erro: 'Use POST' });
      return await decisoes(req, res, base, headers);
    }

    if (req.method === 'POST') {
      const auth = await validaJira(req);
      if (!auth.ok) return json(res, 401, { configurado: true, ok: false, erro: auth.erro });
      const body = await lerBody(req);
      const data = (body && typeof body === 'object' && !Array.isArray(body)) ? body : {};
      // Concorrência otimista: o cliente manda a rev (updated_at) da config em que se
      // baseou. Se outra pessoa/aba gravou depois, RECUSAMOS a sobrescrita e devolvemos
      // o remoto para o cliente mesclar — nunca last-writer-wins do documento inteiro.
      const baseRev = String(data.__rev || '');
      delete data.__rev;
      // Guarda de tamanho: a config do time é pequena; rejeita payloads anômalos.
      if (JSON.stringify(data).length > 262144) {
        return json(res, 413, { configurado: true, ok: false, erro: 'Configuração grande demais.' });
      }
      const rAt = await fetch(`${base}/rest/v1/${TABELA}?id=eq.${ID}&select=data,updated_at`, { headers });
      const rowsAt = rAt.ok ? await rAt.json() : [];
      const atual = Array.isArray(rowsAt) && rowsAt[0];
      // Compara por época: o Postgres devolve "+00:00" e o JS grava "Z" — a string
      // difere mesmo quando o instante é o mesmo (senão todo salvar viraria conflito).
      const emMs = (s) => { const t = Date.parse(String(s || '')); return Number.isFinite(t) ? t : null; };
      if (atual && atual.updated_at && emMs(baseRev) !== emMs(atual.updated_at)) {
        // Também bloqueia clientes antigos (sem __rev): eles precisam recarregar a página.
        return json(res, 200, {
          configurado: true, ok: false, conflito: true,
          data: atual.data || {}, rev: atual.updated_at,
          erro: 'A config foi alterada por outra pessoa/aba — mesclando e tentando de novo.',
        });
      }
      // 🔐 Chaves de PAPEL só mudam pela mão de gestor/admin. `papeis`, `gestores` e `projGerentes`
      // decidem no servidor o recorte do 📊 relatório semanal (?semanal=1) e quem aprova o
      // planejamento — a mesma identidade (qualquer token válido do Jira) podia se promover a
      // "diretoria" num POST e ler a foto inteira. O papel de quem grava é o da config ATUAL
      // (papeisDe: cfg.papeis + cfg.gestores, com o aprovador legado quando a lista está vazia),
      // que é a mesma regra da tela (souAprovador()||admin). O resto da config segue livre.
      const cfgAtual = (atual && atual.data && typeof atual.data === 'object') ? atual.data : {};
      const mudou = CHAVES_PAPEL.filter((k) => canonJson(data[k]) !== canonJson(cfgAtual[k]));
      if (mudou.length) {
        const ps = papeisDe(cfgAtual, auth);
        if (!ps.includes('gestor') && !ps.includes('admin')) {
          return json(res, 403, { configurado: true, ok: false, erro: `Só gestores ou admin do painel alteram ${mudou.join(', ')} (perfis, gestores, gerentes de projeto e a trava do planejamento). A mudança não foi gravada.` });
        }
      }
      const novoRev = new Date().toISOString();
      const payload = [{ id: ID, data, updated_at: novoRev }];
      const r = await fetch(`${base}/rest/v1/${TABELA}?on_conflict=id`, {
        method: 'POST',
        headers: { ...headers, Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify(payload),
      });
      if (!r.ok) {
        const t = await r.text();
        return json(res, 200, { configurado: true, ok: false, erro: t.slice(0, 300) });
      }
      return json(res, 200, { configurado: true, ok: true, rev: novoRev });
    }

    const r = await fetch(`${base}/rest/v1/${TABELA}?id=eq.${ID}&select=data,updated_at`, { headers });
    if (!r.ok) {
      const t = await r.text();
      return json(res, 200, { configurado: true, data: {}, erro: t.slice(0, 300) });
    }
    const rows = await r.json();
    const data = (Array.isArray(rows) && rows[0] && rows[0].data) || {};
    const rev = (Array.isArray(rows) && rows[0] && rows[0].updated_at) || '';
    return json(res, 200, { configurado: true, data, rev });
  } catch (err) {
    return json(res, 200, { configurado: true, ok: false, erro: String(err && err.message ? err.message : err) });
  }
}
