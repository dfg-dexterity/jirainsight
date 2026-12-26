// GET /api/teams — envios agendados ao Microsoft Teams via webhook:
//   · RANKING DIÁRIO de apontamento (último dia útil)          — como sempre
//   · RESUMO DE ATIVIDADES gerado por IA (diário ou semanal)   — ?tipo=resumo
//   · 📊 RELATÓRIO SEMANAL DE SEXTA (foto + cartão dos gestores + mensagem a cada gerente) — ?tipo=semanal
//   · 📸 FOTOS DA RENTABILIDADE (uma linha por dia e por semana, no Supabase; sem envio ao Teams) — ?tipo=rentab
//
// Configuração:
//   TEAMS_WEBHOOK_URL  (obrigatória)  URL do webhook do canal
//   CRON_SECRET        (opcional)     se definida, exige Authorization: Bearer <segredo>
//                                     (única exceção: o aviso de novidades de outro app da Dexterity entra pela identidade do GitHub Actions —
//                                      AVISOS_OIDC_REPOS / AVISOS_OIDC_DONO_ID, ver api/_lib/githubOidc.js; essa identidade não abre mais nada)
//                                     (OBRIGATÓRIA para o ?tipo=semanal, ?tipo=rentab, ?tipo=kpis, ?tipo=roadmap-jira e ?tipo=agenda-alerta — dados por pessoa / custo e R$)
//   ANTHROPIC_API_KEY  (p/ o resumo)  chave da API do Claude (opcional no relatório semanal)
//   TEAMS_GESTORES_WEBHOOK_URL        canal dos gestores (cartão do relatório semanal; sem ela, não envia)
//   TEAMS_DM_WEBHOOK_URL              fluxo de mensagem direta (pendências para cada gerente de projeto)
//   AGENDA_ALERTA_HORA   (opcional)   ⏰ hora do alerta "reunião sua sem ticket" ao organizador (padrão 18:00)
//   AGENDA_ALERTA_TEAMS  (opcional)   0 = o alerta fica só no 📥 Inbox do app, sem a mensagem direta no Teams
//   ROADMAP_AVISO_EMAIL  (opcional)   🔔 R243: e-mail do dono do roadmap que recebe a DM do ?tipo=roadmap-jira (cancelou/reabriu/entregou, freio 409,
//                                     criação em massa); sem ela o e-mail vem do Jira pelo accountId ROADMAP_JIRA_RESPONSAVEL. Estado: teams_estado.roadmapJiraAviso
// ⏲ AGENDADOR (R004, 2026-12-26): os `crons` do vercel.json chamam ?cron=1 de 30 em 30 min (o workflow apontamento-teams.yml do GitHub ficou de reserva,
// com &de=github). O pedido do cron é reconhecido também pelo CABEÇALHO da Vercel (x-vercel-cron-schedule / user-agent vercel-cron): se a query do `path`
// não vier, ele nunca cai no envio manual do ranking. Só um tique por vez: a trava `cron_tique` (api/_lib/tique.js) — quem chega no meio responde
// `pulado`. NENHUMA MENSAGEM SE REPETE (api/_lib/envio.js): o carimbo do cartão é gravado ANTES do envio e só volta atrás quando o Teams respondeu com erro
// (no máximo CARTAO_TENTATIVAS por dia e tipo: teams_estado.cartoes = {[tipo]:{dia,n,status}}); sem resposta = pode ter saído, não se repete.
// Cada fase escreve no log "[cron] <fase> começou/levou N ms" e a resposta traz ms:{total,fases} e origem; links das mensagens = APP_URL.
// Parâmetros: ?dry=1 visualiza o cartão sem enviar · ?forcar=1 envia mesmo em fim
// de semana/feriado · ?tipo=resumo aciona o resumo IA · ?cron=1 (agendador): decide
// pelos horários configurados no painel (cfg.teamsHora, cfg.teamsResumo e cfg.relSemanal).
// 📸 ?tipo=rentab&de=AAAA-MM-DD&ate=AAAA-MM-DD (só até ontem; padrão: ontem) fotografa esses dias na hora (máx. 10 por chamada):
// sem dry=1 GRAVA e exige &confirmar=1; com dry=1 só calcula. Não carimba o agendador (teams_estado.ultimaFotoRentab é do cron).
// No cron (?cron=1) a fase `rentab` roda no 1º tique ≥ 06:00 de cada dia útil e fotografa os dias que faltam até ONTEM (fim de semana, feriado
// e cron parado são recuperados), no máximo 10 por tique; o formato das linhas está no cabeçalho de api/_lib/rentabFoto.js.
// 💵 CUSTO/H DO ODOO (2026-11-06): no cron a fase `custos` roda 1× por dia útil (1º tique ≥ 06:30) e grava hr.employee.hourly_cost →
// cfg.custosPessoa (+ a foto cfg.custosOdoo), pela mesma `sincronizaCustos` do botão ↻ da Controladoria (api/_lib/custosOdoo.js);
// a resposta do cron traz SÓ contagens. Manual: ?tipo=custos-odoo[&dry=1][&confirmar=1] (exige CRON_SECRET; sem dry grava).
// 📊 FOTOS DE KPI (2026-11-07, 📊 Dashboard de KPIs em Insights): no cron a fase `kpis` roda no 1º tique ≥ KPI_HORA (07:00) de cada dia útil —
// refaz a semana e o mês CORRENTES (parciais, UMA leitura do Clockwork) e, nos tiques seguintes do mesmo dia, as semanas/meses FECHADOS que
// faltam (até 3 fotos por tique); formato e regras no cabeçalho de api/_lib/kpi.js. Cursor teams_estado.ultimaFotoKpi só quando a semana e o
// mês correntes gravaram; a resposta do cron traz SÓ contagens e chaves (as fotos têm R$ por pessoa). Manual:
// ?tipo=kpis[&dry=1][&confirmar=1][&max=N≤20][&chave=AAAA-MM-DD|AAAA-MM] (exige CRON_SECRET; sem dry grava; não carimba o agendador).
//
// 🧭 DISCIPLINA DO TIME (2026-11-16): foto à MEIA-NOITE de cada dia útil com os vencidos que viraram o dia e quem planejou/fechou o dia no 📆 Hoje
// (formato em api/_lib/disciplina.js). O cron noturno (segundo agendamento do workflow: ?cron=1&so=disciplina, 00:05–05:35 SP, só a fase da foto, sem
// Teams) tira a foto; o primeiro tique ≥ 06:00 recupera (modo `recuperada`/`retro`) e faz o backfill retro (até 5 dias por tique). A fase roda ANTES do
// ranking (o cartão das 08:00 já acha a foto) e mesmo em dia não útil (o dia que terminou é o último útil). Cursores teams_estado.ultimaFotoDisc e
// discRetro; a resposta do cron traz SÓ contagens (nenhum nome). Manual: ?tipo=disciplina[&dia=AAAA-MM-DD][&dry=1][&confirmar=1][&forcar=1] (exige
// CRON_SECRET; sem dry grava; não carimba o agendador; com dry=1 devolve a `foto` inteira — é a prévia de quem tem o segredo).
//
// 🚧 BLOQUEIOS (2026-11-19, issue #230): no cron a fase `bloqueios` roda 1× por dia útil (1º tique ≥ BQ_ESCALA_HORA, 09:00), depois do ⏰ alerta da agenda:
// lembra quem destrava no dia do prazo e ESCALA ao gerente do projeto (cfg.projGerentes; sem ele, cfg.gestores) o bloqueio 🔴/🟡 com prazo vencido — uma
// mensagem agregada por destinatário (Teams DM + push), reescala a cada 3 dias (máx. 3). Cursor teams_estado.ultimaEscalaBloq só com a leitura e o estado
// gravados; a resposta do cron traz SÓ contagens (nenhuma chave de ticket, nome ou texto). Manual: ?tipo=bloqueios[&dry=1][&confirmar=1] (exige CRON_SECRET;
// sem dry envia e grava `bloq_estado`; não carimba o agendador; com dry=1 devolve o `detalhe` — chaves e destinatários — para quem tem o segredo).
//
// ⏰ LEMBRETES INDIVIDUAIS (R210, 2026-12-06): no cron a fase `lembretes` (depois do teste de dia útil, ANTES do ranking; só entre 06:30 e 14:30 e só se o time
// ligou em cfg.lembretes) manda por DM do Teams + push "planeje o seu dia" a quem ainda não planejou, na hora de cada pessoa (padrão 09:30, de 07:00 a 12:00;
// ela pode desligar). A marca do dia (`lbdia_<dia>`) é gravada ANTES do envio — dois tiques não mandam em dobro; falha do Teams tenta uma vez mais. O cartão do
// ranking do dia seguinte leva só a CONTAGEM ("enviado a N; M planejaram depois"). Formato e regras em api/_lib/lembretes.js; a resposta traz SÓ contagens.
// Manual: ?tipo=lembretes&qual=plano[&dry=1][&confirmar=1][&agora=HH:MM] (exige CRON_SECRET; sem dry marca e envia; não carimba o agendador).
// 🌙 R004: a mesma fase, entre 14:30 e 21:30, manda "você tem 3h de 8h" a quem está abaixo do limite do dia, na hora de cada pessoa (padrão 17:30, de 15:00 a
// 19:00); as horas são lidas do Clockwork na hora e leitura que falha não avisa ninguém. O cartão do ranking leva só a contagem. Manual com &qual=fim.
// ⏳ R103: a fase `resumoPessoal` (faseResumoPessoal, depois do relatório de sexta) manda o resumo semanal do Meu tempo; manual com &qual=resumo (mesmas regras).
//
// 📘 AJUDA (2026-11-22): no cron a fase `ajuda` copia a documentação dos processos do Notion (TI-14-0NN) para o banco do painel (linhas
// ajuda_indice / ajuda_p_*, formato em api/_lib/ajuda.js) — 1 rodada por dia de SP, no 1º tique com orçamento (o tique noturno ?so=disciplina também a
// roda, logo depois da foto) e retomável nos tiques seguintes enquanto houver fila. Precisa de NOTION_TOKEN (sem ele: "sem chave", nada é gravado) e
// NÃO exige CRON_SECRET (não há dado por pessoa). Cursor teams_estado.ultimaSincAjuda só quando a rodada COMPLETA; a resposta traz SÓ contagens.
// Manual: ?tipo=ajuda[&dry=1][&confirmar=1][&forcar=1][&so=ti-14-007] (exige CRON_SECRET; sem dry grava → confirmar=1; não carimba o agendador;
// com dry=1 devolve `diag` por página — estado, nº de seções, bytes, tipos ignorados, trechos mascarados — nunca o texto).
//
// 🤖 BOT DO TEAMS (2026-09-01): este mesmo endpoint atende o bot de criação de
// tickets por IA no chat — ver a seção "BOT DO TEAMS" mais abaixo.
import crypto from 'node:crypto';
import { jiraBase, jiraUsuariosAtivos, jiraSearchAll, json, configCompartilhada as cfgCompartilhada, feriadosBR } from './_lib/util.js';
import { coletaAtividade } from './_lib/atividade.js';
import { chamaClaude } from './_lib/ia.js';
import { magicoCore } from './criar.js';
import { avisaTeamsDM } from './apontar.js';
import { botHoras } from './_lib/botHoras.js';
import { botRelato } from './_lib/botRelato.js';
import { botLinkChave, botLinkAssina, botLinkLe, botLinkVerifica, botLinkUrl, botLinkChaveHash } from './_lib/botLink.js';
import { botCliqueLigado, botCliqueModo, botCliqueAcao, botCliqueTok, botCliqueQuem, botCliqueDiag } from './_lib/botClique.js';
import { conviteRecusaBot } from './apontar.js';
import { notificaPessoas } from './_lib/notifica.js';
import { montaFotoSemanal, gravaFoto, marcaRealFechado, anotaFoto, leFotos, comparaFotos, segundaDe, diaFotoSemana, dataValida } from './_lib/semanal.js';
import { rentabFotos, RPFOTO_DIAS_MAX } from './_lib/rentabFoto.js';
import { alertaFimDoDia } from './_lib/agenda.js';
import { sincronizaCustos, odooEnv, CUSTOS_ODOO_HORA } from './_lib/custosOdoo.js';
import { fotosKpi, kpisPendentes, leIdsKpi, KPI_HORA, KPI_MAX_TIQUE } from './_lib/kpi.js';
import { bqEscalaRoda, BQ_ESCALA_HORA } from './_lib/bloqueios.js';
import { lembCfg, lembPlanoRoda, lembFimRoda, lembResumoRoda, lembLeDia, LEMB_FIM_FOLGA_SEG, LEMB_ORCAMENTO_MS } from './_lib/lembretes.js';
import { tiquePega, tiqueSolta } from './_lib/tique.js';
import { semRespostaErro, semRespostaStatus } from './_lib/envio.js';
import { ajudaSincroniza, fonteDeAjuda } from './_lib/ajuda.js';
import { rjValidaCorpo, rjSincroniza, rjAvisa } from './_lib/roadmapJira.js';
import { ghOidcDoBearer, ghOidcValida } from './_lib/githubOidc.js';
import { discPublico, discAlvo, discEhUtil, fotoDisc, leIdsDisc, leDisc, discCompara, discDiaSP, discHoraSP, discPendentesRetro, DISC_RETRO_TIQUE, DISC_NOITE_ATE, DISC_MEDIA_DIAS } from './_lib/disciplina.js';

// O corpo é lido CRU (sem body parser) porque a assinatura HMAC do webhook de
// saída do Teams é calculada sobre os bytes exatos do corpo.
export const config = { api: { bodyParser: false } };

const CW_BASE = 'https://api.clockwork.report/v1';
const MAX_PESSOAS_RESUMO = 25;

// ---- Datas / feriados nacionais (mesma lógica do painel) ----
function spDate(d) { return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d); }
function addDias(s, n) { const t = new Date(`${s}T12:00:00-03:00`); t.setUTCDate(t.getUTCDate() + n); return spDate(t); }
function diaSemana(s) { return new Date(`${s}T12:00:00-03:00`).getUTCDay(); }
function ehUtilBR(s, extras, removidos) {
  const w = diaSemana(s);
  if (w === 0 || w === 6) return false;
  if (removidos.has(s)) return true;                 // feriado removido na config = dia útil normal? não: removido => trabalha
  if (extras.has(s)) return false;
  return !feriadosBR(+s.slice(0, 4)).has(s);
}

// Config compartilhada (metas/ausências/feriados/horários) do Supabase, se configurado.
function configCompartilhada() {
  return cfgCompartilhada({ metaGlobalH: 8, metasPessoa: {}, ausencias: [], feriadosExtra: {}, feriadosRemovidos: [], ocultos: [] });
}

// Estado do agendamento (último envio de CADA tipo) — linha própria na tabela de
// config do Supabase (id='teams_estado'), para o cron de 30 em 30 min não enviar 2×.
// Sem Supabase, devolve null e o gate usa uma janela de 25 min como dedupe.
// Supabase configurado mas ILEGÍVEL (HTTP 500, rede): devolve `false` — NUNCA `{}`, porque
// "{}" é indistinguível de "nunca enviei nada" e fazia o tique refazer a foto, reenviar o
// ranking/cartão/DMs e sobrescrever o estado inteiro; o ?cron=1 pula o tique nesse caso.
const ESTADO_ILEGIVEL = false;
async function teamsEstado() {
  const base = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const key = process.env.SUPABASE_ANON_KEY || '';
  if (!base || !key) return null;
  try {
    const r = await fetch(`${base}/rest/v1/jirainsight_config?id=eq.teams_estado&select=data`,
      { headers: { apikey: key, Authorization: `Bearer ${key}` } });
    if (!r.ok) return ESTADO_ILEGIVEL;
    const rows = await r.json();
    if (!Array.isArray(rows)) return ESTADO_ILEGIVEL;
    return (rows[0] && rows[0].data) || {};
  } catch (e) { return ESTADO_ILEGIVEL; }
}
// O que este tique tentou gravar e o banco recusou: vai junto na próxima gravação (por objeto de estado em memória).
const NAO_GRAVADO = new WeakMap();
// → true se o banco confirmou.
async function gravaTeamsEstado(patch, atual) {
  const base = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const key = process.env.SUPABASE_ANON_KEY || '';
  if (!base || !key) return false;
  if (atual === ESTADO_ILEGIVEL) return false;   // não se sabe o que há lá: gravar "{} + patch" apagaria os outros envios
  const emMemoria = !!atual && typeof atual === 'object';
  const tudo = { ...((emMemoria && NAO_GRAVADO.get(atual)) || {}), ...patch };
  let gravou = false;
  try {
    // merge-duplicates substitui a coluna "data" inteira: grava o objeto COMPLETO para não apagar o último envio do outro tipo. O que vale é o que está
    // no banco AGORA, não o que foi lido no começo do tique (até 5 min antes): outro escritor (o aviso do roadmap, uma chamada manual) pode ter gravado no
    // meio. Leitura que falha ou vem vazia = o que se tem em memória.
    const fresco = await teamsEstado();
    const lido = fresco && Object.keys(fresco).length ? fresco : (atual || {});
    const r = await fetch(`${base}/rest/v1/jirainsight_config`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates' },
      body: JSON.stringify({ id: 'teams_estado', data: { ...lido, ...tudo } }),
    });
    gravou = !!r.ok;
  } catch (e) { /* pior caso: um envio duplicado amanhã — preferível a não enviar */ }
  if (!emMemoria) return gravou;
  // O mesmo tique pode gravar mais de uma vez (ranking e depois a foto semanal): o objeto em memória acompanha o que já foi feito.
  if (gravou) NAO_GRAVADO.delete(atual); else NAO_GRAVADO.set(atual, tudo);
  Object.assign(atual, patch);
  return gravou;
}
/** Última chance do que o banco recusou durante o tique (antes de soltar a trava): até 2 tentativas. */
async function regravaPendente(estado) {
  for (let t = 0; t < 2 && estado && NAO_GRAVADO.has(estado); t += 1) await gravaTeamsEstado({}, estado);
}
/**
 * Grava o carimbo de um envio que VAI acontecer (2 tentativas). false = o banco recusou: quem chama NÃO envia, e a memória volta ao que era para o carimbo não ser
 * gravado depois por engano.
 */
async function marcaEnvio(patch, estado) {
  const antes = Object.fromEntries(Object.keys(patch).map((k) => [k, estado[k] === undefined ? null : estado[k]]));
  if (await gravaTeamsEstado(patch, estado) || await gravaTeamsEstado({}, estado)) return true;
  await gravaTeamsEstado(antes, estado);
  return false;
}

// Supabase para quem grava a config compartilhada a partir do cron (💵 custos do Odoo): { base, headers } ou null.
function sbTeams() {
  const base = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const key = process.env.SUPABASE_ANON_KEY || '';
  if (!base || !key) return null;
  return { base, headers: { apikey: key, Authorization: `Bearer ${key}` } };
}

// Gate de horário: já passou da hora configurada e ainda não foi enviado hoje?
// Devolve { pronto, motivo } — sem Supabase usa a janela de 25 min como dedupe.
function gateHorario(horaCfg, agora, hoje, ultimoEnvio) {
  if (agora < horaCfg) return { pronto: false, motivo: `aguardando ${horaCfg} (agora ${agora})` };
  if (ultimoEnvio === hoje) return { pronto: false, motivo: `já enviado hoje (${hoje})` };
  if (ultimoEnvio === undefined) {
    // Sem Supabase para lembrar o último envio: janela de 25 min após a hora
    // (o cron é de 30 em 30 min → no máximo 1 tique cai na janela).
    const [h, m] = horaCfg.split(':').map(Number);
    const [ha, ma] = agora.split(':').map(Number);
    if ((ha * 60 + ma) - (h * 60 + m) >= 25) return { pronto: false, motivo: 'fora da janela de envio (sem Supabase para deduplicar)' };
  }
  return { pronto: true };
}

// Worklogs do Clockwork num intervalo: total e dias-com-apontamento por pessoa.
async function worklogsRange(de, ate) {
  const token = process.env.CLOCKWORK_API_TOKEN;
  if (!token) throw new Error('CLOCKWORK_API_TOKEN não configurada');
  const qs = new URLSearchParams({ starting_at: de, ending_at: ate, expand: 'authors', tz: 'America/Sao_Paulo' });
  const r = await fetch(`${CW_BASE}/worklogs?${qs}`, { headers: { Authorization: `Token ${token}` } });
  if (!r.ok) throw new Error(`Clockwork ${r.status}`);
  const lote = await r.json();
  const porPessoa = {};                       // accountId -> segundos
  const diasPessoa = {};                      // accountId -> Set('AAAA-MM-DD')
  for (const w of (Array.isArray(lote) ? lote : [])) {
    const a = (w.author && w.author.accountId) || '';
    if (!a) continue;
    porPessoa[a] = (porPessoa[a] || 0) + Number(w.timeSpentSeconds || 0);
    const dia = String(w.started || '').slice(0, 10);
    if (dia) (diasPessoa[a] = diasPessoa[a] || new Set()).add(dia);
  }
  return { porPessoa, diasPessoa };
}

// Contagem aproximada de issues por JQL (rápida, sem paginar).
async function contaJQL(jql) {
  const email = process.env.JIRA_EMAIL, token = process.env.JIRA_API_TOKEN;
  if (!email || !token) return null;
  try {
    const r = await fetch(`${jiraBase()}/rest/api/3/search/approximate-count`, {
      method: 'POST',
      headers: {
        Authorization: 'Basic ' + Buffer.from(`${email}:${token}`).toString('base64'),
        'Content-Type': 'application/json', Accept: 'application/json',
      },
      body: JSON.stringify({ jql }),
    });
    if (!r.ok) return null;
    const d = await r.json();
    return typeof d.count === 'number' ? d.count : null;
  } catch (e) { return null; }
}

const fmtH = (seg) => {
  const h = Math.floor(seg / 3600), m = Math.round((seg % 3600) / 60);
  if (h && m) return `${h}h${String(m).padStart(2, '0')}`;
  return h ? `${h}h` : `${m}m`;
};
const ddmmDe = (dia) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;

// Coluna de KPI (número grande + rótulo), no estilo dos cards do painel.
const kpiCol = (valor, rotulo) => ({
  type: 'Column', width: 'stretch', items: [
    { type: 'TextBlock', text: valor, size: 'ExtraLarge', weight: 'Bolder', horizontalAlignment: 'Center', spacing: 'None' },
    { type: 'TextBlock', text: rotulo, size: 'Small', isSubtle: true, wrap: true, horizontalAlignment: 'Center', spacing: 'None' },
  ],
});
const cartaoAdaptive = (blocos) => ({
  type: 'message',
  attachments: [{
    contentType: 'application/vnd.microsoft.card.adaptive',
    content: {
      $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
      type: 'AdaptiveCard', version: '1.4', msteams: { width: 'Full' }, body: blocos,
    },
  }],
});

// ---------------------------------------------------------------------------
// RANKING diário (cartão original).
// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// 🧭 DISCIPLINA DO DIA no cartão do ranking (2026-11-16). O cartão NÃO recalcula nada: lê a foto `disc_<dia>` (e as até 7 anteriores) que a fase
// `disciplina` do cron tirou à meia-noite. Função pura: recebe as fotos e devolve { blocos, stats }. Sem foto do dia = UMA linha de aviso (nunca
// se calcula ao vivo: o número não seria o da meia-noite e destoaria do histórico). Só contagens e nomes: nada de R$, e-mail ou link.
// ---------------------------------------------------------------------------
const DISC_NOMES_MAX = 12;
const nomeLimpo = (s) => (String(s || '').replace(/[*_\[\]@`]/g, '').replace(/\s+/g, ' ').trim() || '—');
const decPt = (x) => Number(x).toFixed(1).replace('.', ',');
const nomesTxt = (itens) => (itens.length > DISC_NOMES_MAX
  ? `${itens.slice(0, DISC_NOMES_MAX).join(' · ')} · … e mais ${itens.length - DISC_NOMES_MAX}`
  : itens.join(' · '));
// Trecho "🟢 ▼ 3 contra 12/11": a seta é o sentido do número; a bolinha, se isso é bom (🟢) ou ruim (🔴). d null/sem dia anterior = sem trecho.
function discDelta(d, antDia, baixoEhBom, unidade) {
  if (d == null || !antDia) return '';
  const ref = ddmmDe(antDia);
  if (d === 0) return `⚪ ＝ contra ${ref}`;
  const bom = (d < 0) === baixoEhBom;
  return `${bom ? '🟢' : '🔴'} ${d > 0 ? '▲' : '▼'} ${Math.abs(d)}${unidade === 'pp' ? ' pp' : ''} contra ${ref}`;
}
function blocosDisciplina(dia, fotos, lemb) {
  const lista = (Array.isArray(fotos) ? fotos : []).filter((f) => f && f.dia && f.time);
  const foto = lista.find((f) => f.dia === dia) || null;
  if (!foto) {
    return {
      blocos: [{ type: 'TextBlock', wrap: true, isSubtle: true, spacing: 'Medium', text: `🧭 Disciplina do dia: a foto da meia-noite de ${ddmmDe(dia)} não foi tirada — sem indicadores hoje.` }],
      stats: { modo: 'sem-foto', venc: null, plan: null, fech: null, esp: null },
    };
  }
  const t = foto.time; const esp = Number(t.esp) || 0;
  const retro = foto.modo === 'retro' || t.venc == null;
  const stats = { modo: foto.modo || 'noite', venc: t.venc == null ? null : t.venc, plan: Number(t.plan) || 0, fech: Number(t.fech) || 0, esp };
  if (esp <= 0) return { blocos: [], stats };
  const ants = lista.filter((f) => f.dia < dia).sort((a, b) => (a.dia < b.dia ? 1 : -1));
  const c = discCompara(foto, ants);
  const pessoas = Object.values(foto.porPessoa || {}).filter((p) => p && typeof p === 'object');
  const pct = (n) => Math.round((100 * (Number(n) || 0)) / esp);
  const mediaTxt = (b, txt) => (b.media == null ? '' : `média de ${b.n} dias úteis: ${txt}`);

  let origem = 'foto da meia-noite';
  if (foto.modo === 'recuperada') origem = `foto recuperada às ${discHoraSP(foto.fotoEm) || '—'} de ${ddmmDe(discDiaSP(foto.fotoEm) || dia)} (o cron da meia-noite não rodou)`;
  else if (foto.modo === 'retro') origem = 'foto retroativa';

  // ⏰ vencidos
  let linhaV;
  if (retro) linhaV = '⏰ Vencidos: sem retrato deste dia (a foto não foi tirada a tempo)';
  else {
    const comV = t.comVenc != null ? t.comVenc : pessoas.filter((p) => (p.venc || 0) > 0).length;
    const partes = [`⏰ **Vencidos que viraram o dia: ${t.venc}**${t.venc > 0 ? ` em ${comV} pessoa(s)` : ''}`];
    const dl = discDelta(c.venc.dAnt, c.venc.antDia, true, 'pessoas'); if (dl) partes.push(dl);
    const md = mediaTxt(c.venc, decPt(c.venc.media || 0)); if (md) partes.push(md);
    if ((t.novos || 0) > 0) partes.push(`${t.novos} novo(s) nesta noite`);
    if (foto.truncado) partes.push('contagem parcial');
    linhaV = partes.join(' · ');
    const tem = pessoas.filter((p) => (p.venc || 0) > 0)
      .sort((x, y) => (y.venc - x.venc) || nomeLimpo(x.nome).localeCompare(nomeLimpo(y.nome), 'pt'))
      .map((p) => `${nomeLimpo(p.nome)} (${p.venc})`);
    linhaV += `\n\nQuem tem: ${tem.length ? nomesTxt(tem) : 'ninguém 🎉'}`;
  }
  // 🌅 planejaram
  const pl = [`🌅 **Planejaram o dia no 📆 Hoje: ${t.plan} de ${esp} (${pct(t.plan)}%)**`];
  { const dl = discDelta(c.plan.dAnt, c.plan.antDia, false, c.plan.unidade); if (dl) pl.push(dl);
    const md = mediaTxt(c.plan, `${c.plan.media}%`); if (md) pl.push(md);
    const tarde = (Number(t.plan) || 0) - (Number(t.cedo) || 0); if (tarde > 0) pl.push(`${tarde} depois do meio-dia`); }
  const naoPlan = pessoas.filter((p) => !p.plan).map((p) => nomeLimpo(p.nome)).sort((a, b) => a.localeCompare(b, 'pt'));
  let linhaP = `${pl.join(' · ')}\n\n${naoPlan.length ? `Não planejaram: ${nomesTxt(naoPlan)}` : 'todos planejaram 🎉'}`;
  // 🔔 R210: só a CONTAGEM do lembrete individual (nunca quem foi lembrado). N = pessoas com envio confirmado; M = dessas, quantas planejaram depois.
  { const marcas = Object.entries((lemb && lemb.plano && typeof lemb.plano === 'object') ? lemb.plano : {}).filter(([, m]) => m && m.ok === true);
    if (marcas.length) {
      const depois = marcas.filter(([a]) => ((foto.porPessoa || {})[a] || {}).plan).length;
      linhaP += `\n\n🔔 Lembrete de planejar: enviado a ${marcas.length} pessoa(s); ${depois} planejaram depois.`;
    } }
  // 🌙 fecharam
  const fe = [`🌙 **Fecharam o dia: ${t.fech} de ${esp} (${pct(t.fech)}%)**`];
  { const dl = discDelta(c.fech.dAnt, c.fech.antDia, false, c.fech.unidade); if (dl) fe.push(dl);
    const md = mediaTxt(c.fech, `${c.fech.media}%`); if (md) fe.push(md); }
  let linhaF = fe.join(' · ');
  if ((Number(t.plan) || 0) > 0) {
    const naoFech = pessoas.filter((p) => p.plan && !p.fech).map((p) => nomeLimpo(p.nome)).sort((a, b) => a.localeCompare(b, 'pt'));
    linhaF += `\n\n${naoFech.length ? `Planejaram e não fecharam: ${nomesTxt(naoFech)}` : 'todos fecharam 🎉'}`;
  }

  return {
    blocos: [
      { type: 'TextBlock', weight: 'Bolder', spacing: 'Medium', wrap: true, text: `🧭 Disciplina do dia — ${ddmmDe(dia)} · ${origem}` },
      { type: 'ColumnSet', spacing: 'Small', columns: [
        kpiCol(t.venc == null ? '—' : String(t.venc), 'Vencidos que viraram o dia'),
        kpiCol(`${pct(t.plan)}%`, 'Planejaram o dia'),
        kpiCol(`${pct(t.fech)}%`, 'Fecharam o dia'),
      ] },
      { type: 'TextBlock', wrap: true, spacing: 'Small', text: linhaV },
      { type: 'TextBlock', wrap: true, spacing: 'Small', text: linhaP },
      { type: 'TextBlock', wrap: true, spacing: 'Small', text: linhaF },
      { type: 'TextBlock', isSubtle: true, size: 'Small', wrap: true, spacing: 'Small', text: '_Evolução por pessoa: Dexterity Insights › 📈 Dashboard de KPIs › 🧭 Disciplina do time._' },
    ],
    stats,
  };
}

// 🔔 R004: só a CONTAGEM do lembrete das horas do dia (nunca quem foi lembrado). N = pessoas com envio confirmado; M = dessas, quantas fecharam o dia no alvo que valia para
// elas na hora do aviso (com a mesma tolerância). Sem envio = sem linha.
function blocoLembFim(lemb, porPessoa) {
  const mapa = (lemb && lemb.fim && typeof lemb.fim === 'object') ? lemb.fim : {};
  const marcas = Object.entries(mapa).filter(([, m]) => m && m.ok === true);
  if (!marcas.length) return [];
  const depois = marcas.filter(([a, m]) => Number(m.al) > 0 && (porPessoa[a] || 0) + LEMB_FIM_FOLGA_SEG >= Number(m.al)).length;
  return [{ type: 'TextBlock', wrap: true, isSubtle: true, spacing: 'Small', text: `🔔 Lembrete de fim do dia: enviado a ${marcas.length} pessoa(s); ${depois} completaram as horas depois.` }];
}

async function montaRanking(cfg, extras, removidos, hoje) {
  // Último dia útil FECHADO antes de hoje.
  let dia = addDias(hoje, -1);
  for (let i = 0; i < 10 && !ehUtilBR(dia, extras, removidos); i += 1) dia = addDias(dia, -1);

  const [{ porPessoa }, pessoas] = await Promise.all([worklogsRange(dia, dia), jiraUsuariosAtivos()]);
  // Uma linha por pessoa ativa (com meta no dia), ordenada por quem mais precisa
  // apontar (maior lacuna primeiro) — espelha a aba "Ranking" do painel. O PÚBLICO (ativos − ocultos − ausentes − meta 0)
  // é o mesmo da 🧭 Disciplina do time: uma função só (discPublico, api/_lib/disciplina.js).
  const linhas = discPublico(cfg, pessoas, dia)
    .map(({ a, nome, metaSeg: meta }) => {
      const seg = porPessoa[a] || 0;
      const pct = meta ? Math.round((seg / meta) * 100) : null;
      const lacuna = Math.max(0, meta - seg);
      return { a, nome: pessoas[a].nome, seg, meta, pct, lacuna };
    })
    .sort((x, y) => (y.lacuna - x.lacuna) || (x.pct - y.pct) || x.nome.localeCompare(y.nome, 'pt'));

  // KPIs do dia (cabeçalho do cartão).
  const totMeta = linhas.reduce((s, l) => s + l.meta, 0);
  const totApontado = linhas.reduce((s, l) => s + Math.min(l.seg, l.meta), 0);  // capado na meta p/ o % geral
  const pctGeral = totMeta ? Math.round((totApontado / totMeta) * 100) : 0;
  const lacunaTotal = linhas.reduce((s, l) => s + l.lacuna, 0);
  const nEmDia = linhas.filter((l) => l.pct != null && l.pct >= 90).length;
  const nAtrasadas = linhas.length - nEmDia;

  const statusDe = (pct) => (pct == null ? { ic: '⚪', nome: '—' }
    : pct >= 90 ? { ic: '🟢', nome: 'Em dia' }
      : pct >= 60 ? { ic: '🟡', nome: 'Atrasado' }
        : { ic: '🔴', nome: 'Crítico' });

  const MAX_LINHAS = 40;
  const linhasTxt = linhas.slice(0, MAX_LINHAS).map((l, i) => {
    const s = statusDe(l.pct);
    const falta = l.lacuna > 0 ? ` · faltam ${fmtH(l.lacuna)}` : ' · ✓ meta batida';
    return `${s.ic} **${i + 1}. ${l.nome}** — ${s.nome} · ${l.pct}% · ${fmtH(l.seg)}/${fmtH(l.meta)}${falta}`;
  });
  if (linhas.length > MAX_LINHAS) linhasTxt.push(`_…e mais ${linhas.length - MAX_LINHAS} pessoa(s)._`);

  const [criados, resolvidos, lembD] = await Promise.all([
    contaJQL(`created >= "${dia}" AND created <= "${dia} 23:59"`),
    contaJQL(`resolutiondate >= "${dia}" AND resolutiondate <= "${dia} 23:59"`),
    // 🔔 As marcas dos lembretes do mesmo dia (R210, R004); leitura que falha vira "sem linha" (nunca derruba o ranking).
    Promise.resolve().then(() => lembLeDia(sbTeams(), dia)).catch(() => null),
  ]);

  const ddmm = `${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(0, 4)}`;
  const blocos = [
    { type: 'TextBlock', size: 'Large', weight: 'Bolder', text: `📊 Apontamento de horas — ${ddmm}` },
    { type: 'TextBlock', isSubtle: true, wrap: true, spacing: 'None', text: `Status do último dia útil · meta padrão ${cfg.metaGlobalH}h/dia` },
    { type: 'ColumnSet', spacing: 'Medium', columns: [
      kpiCol(`${pctGeral}%`, 'Apontamento geral'),
      kpiCol(fmtH(lacunaTotal), 'Horas faltando'),
      kpiCol(String(nEmDia), 'Pessoas em dia'),
      kpiCol(String(nAtrasadas), 'Pessoas atrasadas'),
    ] },
    ...blocoLembFim(lembD, porPessoa),
    { type: 'TextBlock', weight: 'Bolder', spacing: 'Medium', text: 'Ranking — quem mais precisa apontar' },
    { type: 'TextBlock', wrap: true, text: linhasTxt.length ? linhasTxt.join('\n\n') : '_Ninguém com meta no período._' },
  ];
  // 🧭 Disciplina do dia: lê a foto da meia-noite (nunca recalcula); falha de leitura NUNCA derruba o ranking — vira o aviso de "sem foto".
  let disc;
  try {
    disc = blocosDisciplina(dia, await leDisc({ ate: dia, n: DISC_MEDIA_DIAS + 1 }, sbTeams()), lembD);
  } catch (e) { disc = blocosDisciplina(dia, []); }
  blocos.push(...disc.blocos);
  const uso = [];
  if (criados != null) uso.push(`Chamados criados: **${criados}**`);
  if (resolvidos != null) uso.push(`Resolvidos: **${resolvidos}**`);
  if (uso.length) blocos.push({ type: 'TextBlock', wrap: true, isSubtle: true, spacing: 'Medium', text: `Uso do Jira no dia · ${uso.join(' · ')}` });
  blocos.push({ type: 'TextBlock', isSubtle: true, size: 'Small', wrap: true, text: 'Enviado automaticamente pelo Dexterity Hub (antes Insights de Uso · Jira + Clockwork).' });

  return {
    cartao: cartaoAdaptive(blocos), dia,
    stats: { pessoas: linhas.length, emDia: nEmDia, atrasadas: nAtrasadas, pctGeral, disciplina: disc.stats },
  };
}

// ---------------------------------------------------------------------------
// 🧭 DISCIPLINA DO TIME — a fase do ?cron=1 (e do tique noturno ?cron=1&so=disciplina). Fotografa o último dia útil fechado (modo noite no tique
// da madrugada, recuperada depois) e, no tique diurno, o backfill retro. Só CONTAGENS na resposta (nenhum nome vai para o log do Actions).
// ---------------------------------------------------------------------------
const DISC_RETRO_HORA = DISC_NOITE_ATE;   // o backfill só roda a partir daqui (o tique da madrugada é só da foto principal)
async function faseDisciplina({ cfg, hoje, agora, estado, semSupabase, segredo, noturno, t0 }) {
  if (!segredo) return { feito: false, motivo: 'CRON_SECRET não configurado (a foto tem dados por pessoa)' };
  if (semSupabase) return { feito: false, motivo: 'Supabase não configurado (as fotos precisam dele)' };
  const out = { feito: false };
  const alvo = discAlvo(hoje, cfg);
  const ult = String((estado || {}).ultimaFotoDisc || '');
  out.dia = alvo;
  try {
    if (/^\d{4}-\d{2}-\d{2}$/.test(ult) && ult >= alvo) out.motivo = `em dia (última foto: ${ult})`;
    else {
      const r = await fotoDisc({ cfg, dia: alvo, agora: new Date().toISOString() });
      if (r.ok) {
        await gravaTeamsEstado({ ultimaFotoDisc: alvo }, estado);
        const t = r.time || {};
        Object.assign(out, { feito: true, modo: r.modo, mantida: !!r.mantida, pessoas: t.esp, venc: t.venc, plan: t.plan, fech: t.fech, truncado: !!r.truncado });
      } else out.erro = String(r.erro || '').slice(0, 200);
      out.ms = r.ms;
    }
    // Backfill retro (só no tique diurno, depois das 06:00, 1× por dia até acabar): dias úteis sem foto, até DISC_RETRO_TIQUE por tique.
    if (!noturno && agora >= DISC_RETRO_HORA && String((estado || {}).discRetro || '') !== hoje && Date.now() - t0 < 15000) {
      const existentes = await leIdsDisc('');
      const pend = discPendentesRetro({ hoje, cfg, existentes });
      const lote = pend.slice(0, DISC_RETRO_TIQUE); const feitos = [];
      for (const d of lote) {
        const rr = await fotoDisc({ cfg, dia: d, agora: new Date().toISOString() });
        if (rr.ok) feitos.push(d);
      }
      out.retro = feitos;
      if (feitos.length === pend.length) await gravaTeamsEstado({ discRetro: hoje }, estado);
    }
  } catch (e) { out.erro = String(e && e.message ? e.message : e).slice(0, 200); }
  return out;
}

// ---------------------------------------------------------------------------
// ⏰ LEMBRETES INDIVIDUAIS (R210, 2026-12-06; 🌙 horas do dia, R004) — a fase do ?cron=1 que manda "planeje o seu dia" a quem ainda não planejou e, no fim da tarde,
// "você tem 3h de 8h" a quem está abaixo do limite (Teams DM + push). Roda DEPOIS do teste de dia útil e ANTES do ranking (é barata e tem hora). Só lê o que for
// preciso: cada lembrete sai sem tocar em nada se o time não ligou, fora da faixa dele (06:30–14:30 e 14:30–21:30) ou com o orçamento do tique gasto. Nunca lança e nunca muda o resto do tique. Só CONTAGENS na resposta (nenhum nome). Formato e regras em api/_lib/lembretes.js.
// ---------------------------------------------------------------------------
const LEMB_FASE = { plano: { de: '06:30', ate: '14:30', roda: lembPlanoRoda }, fim: { de: '14:30', ate: '21:30', roda: lembFimRoda } };
async function faseLembretes({ cfg, hoje, agora, semSupabase, t0, painel }) {
  const um = async (tipo) => {
    const { de, ate, roda } = LEMB_FASE[tipo];
    try {
      if (semSupabase) return { feito: false, motivo: 'Supabase não configurado (as marcas do dia moram nele)' };
      if (!lembCfg(cfg)[tipo].ativo) return { feito: false, motivo: 'desligado para o time' };
      if (agora < de || agora > ate) return { feito: false, motivo: `fora da faixa ${de}–${ate}` };
      if (Date.now() - t0 > LEMB_ORCAMENTO_MS) return { feito: false, motivo: 'adiado para o próximo tique (orçamento de tempo)' };
      return await roda({ cfg, hoje, agora, sb: sbTeams(), dry: false, t0, painel });
    } catch (e) { return { feito: false, erro: String(e && e.message ? e.message : e).slice(0, 200) }; }
  };
  return { plano: await um('plano'), fim: await um('fim') };
}

// ⏳ RESUMO SEMANAL DO MEU TEMPO (R103, T4): no último dia útil da semana, a partir da hora do time (padrão 16:30), manda por DM + push "Sua semana" (horas × meta,
// onde foi o tempo, nota de qualidade dos registros). Roda DEPOIS do relatório semanal de sexta; pula com `pesado` ou com o tique já gasto (a leitura do /api/tempo é
// pesada). O cursor teams_estado.ultimoResumoPessoal = a semana (segunda) só avança quando TODOS foram atendidos (restam 0, sem falha) — senão o tique seguinte retoma.
// Nunca lança e nunca muda o resto do tique. Só CONTAGENS na resposta.
export async function faseResumoPessoal({ cfg, hoje, agora, estado, semSupabase, t0, pesado, painel }) {
  try {
    if (semSupabase) return { feito: false, motivo: 'Supabase não configurado (as marcas moram nele)' };
    if (!lembCfg(cfg).resumo.ativo) return { feito: false, motivo: 'desligado para o time' };
    if (pesado || Date.now() - t0 > LEMB_ORCAMENTO_MS) return { feito: false, motivo: 'adiado para o próximo tique (este já gastou o orçamento)' };
    const ultimo = String((estado || {}).ultimoResumoPessoal || '');
    const r = await lembResumoRoda({ cfg, hoje, agora, sb: sbTeams(), dry: false, t0, painel, ultimo });
    if (r.feito && r.sem && !r.restam && !r.falhas && !r.semCanal) await gravaTeamsEstado({ ultimoResumoPessoal: r.sem }, estado);
    return r;
  } catch (e) { return { feito: false, erro: String(e && e.message ? e.message : e).slice(0, 200) }; }
}

// ---------------------------------------------------------------------------
// 📘 AJUDA — a fase do ?cron=1 (diurno e noturno): copia a documentação do Notion para o banco (api/_lib/ajuda.js). 1 rodada por dia de SP;
// retomável (fila no índice). Só CONTAGENS na resposta. Cursor ultimaSincAjuda só quando a rodada completa e sem falha fatal.
// ---------------------------------------------------------------------------
const AJUDA_MIN_MS = 6000;
async function faseAjuda({ hoje, estado, semSupabase, t0, noturno }) {
  if (!process.env.NOTION_TOKEN) return { feito: false, motivo: 'sem chave (NOTION_TOKEN)' };
  if (semSupabase) return { feito: false, motivo: 'Supabase não configurado (a documentação mora nele)' };
  const ult = String((estado || {}).ultimaSincAjuda || '');
  if (ult === hoje) return { feito: false, motivo: `em dia (última sincronização: ${ult})` };
  const gasto = Date.now() - t0;
  const orcamentoMs = noturno ? 40000 - gasto : Math.min(20000, 45000 - gasto);
  if (orcamentoMs < AJUDA_MIN_MS) return { feito: false, motivo: 'adiado' };
  try {
    const r = await ajudaSincroniza({ sb: sbTeams(), orcamentoMs });
    if (r.ok && r.completo) await gravaTeamsEstado({ ultimaSincAjuda: hoje }, estado);
    return {
      feito: !!r.ok, completo: !!r.completo, verificadas: r.verificadas, atualizadas: r.atualizadas, iguais: r.iguais, falhas: r.falhas, pendentes: r.pendentes, ms: r.ms,
      ...(r.erro ? { erro: String(r.erro).slice(0, 200) } : {}), ...(r.aviso ? { aviso: r.aviso } : {}),
    };
  } catch (e) { return { feito: false, erro: String(e && e.message ? e.message : e).slice(0, 200) }; }
}

// ---------------------------------------------------------------------------
// RESUMO DE ATIVIDADES por IA (diário = último dia útil · semanal = últimos 7 dias).
// O servidor agrega as MESMAS métricas que o painel manda ao /api/resumo e chama
// o modelo com o MESMO prompt/schema — o cartão sai com o geral + cada pessoa.
// ---------------------------------------------------------------------------
async function montaResumoIA(cfg, extras, removidos, hoje, freq) {
  const apiKey = process.env.ANTHROPIC_API_KEY || '';
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY não configurada (necessária para o resumo IA).');

  let de, ate, label;
  if (freq === 'diario') {
    let dia = addDias(hoje, -1);
    for (let i = 0; i < 10 && !ehUtilBR(dia, extras, removidos); i += 1) dia = addDias(dia, -1);
    de = dia; ate = dia; label = `último dia útil (${ddmmDe(dia)})`;
  } else {
    ate = addDias(hoje, -1); de = addDias(hoje, -7);
    label = `últimos 7 dias (${ddmmDe(de)} → ${ddmmDe(ate)})`;
  }
  const dias = []; for (let d = de; d <= ate; d = addDias(d, 1)) dias.push(d);
  const diasUteis = dias.filter((d) => ehUtilBR(d, extras, removidos));

  const [{ porPessoa, diasPessoa }, atv, ativos] = await Promise.all([
    worklogsRange(de, ate),
    coletaAtividade({ startDate: de, startISO: `${de}T00:00:00-03:00`, endISO: `${ate}T23:59:59.999-03:00` }),
    jiraUsuariosAtivos(),
  ]);

  const ocultos = new Set((cfg.ocultos || []).map((o) => o.a));
  const metaSeg = (a) => Math.max(0, Number((cfg.metasPessoa || {})[a] != null ? cfg.metasPessoa[a] : cfg.metaGlobalH) || 0) * 3600;
  const diasAusente = (a) => diasUteis.filter((d) => (cfg.ausencias || []).some((x) => x.a === a && d >= x.de && d <= x.ate)).length;

  // Agrega a atividade por pessoa (mesmos campos do payload do painel).
  const porA = {};
  const at = (a) => porA[a] || (porA[a] = { tickets: new Set(), alteracoes: 0, transicoes: 0, comentarios: 0, criados: 0 });
  let transTot = 0, criadosTot = 0, comentTot = 0;
  const tocadas = new Set();
  for (const e of atv.eventos) {
    if (ocultos.has(e.a)) continue;
    const r = at(e.a); r.tickets.add(e.k); tocadas.add(e.k);
    if (e.e === 'alteracao') r.alteracoes += 1;
    else if (e.e === 'transicao') { r.transicoes += 1; transTot += 1; }
    else if (e.e === 'comentario') { r.comentarios += 1; comentTot += 1; }
    else if (e.e === 'criado') { r.criados += 1; criadosTot += 1; }
  }

  const ids = new Set([...Object.keys(porPessoa), ...Object.keys(porA)]);
  const nomeDe = (a) => (ativos[a] && ativos[a].nome) || (atv.pessoas[a] && atv.pessoas[a].nome) || a;
  let horasTot = 0;
  const pessoas = [...ids]
    .filter((a) => !ocultos.has(a) && (ativos[a] || porA[a]))
    .map((a) => {
      const seg = porPessoa[a] || 0; horasTot += seg;
      const r = porA[a] || { tickets: new Set(), alteracoes: 0, transicoes: 0, comentarios: 0, criados: 0 };
      const esperados = Math.max(0, diasUteis.length - diasAusente(a));
      const metaTotal = metaSeg(a) * esperados;
      return {
        id: a, nome: nomeDe(a),
        horas: +(seg / 3600).toFixed(1), faturavelPct: 0,
        tickets: r.tickets.size, alteracoes: r.alteracoes, transicoes: r.transicoes,
        comentarios: r.comentarios, criados: r.criados,
        diasComApontamento: (diasPessoa[a] ? diasPessoa[a].size : 0),
        diasUteisEsperados: esperados,
        metaPct: metaTotal ? Math.round((seg / metaTotal) * 100) : 0,
      };
    })
    .sort((x, y) => (y.horas - x.horas) || (y.alteracoes - x.alteracoes))
    .slice(0, MAX_PESSOAS_RESUMO);

  const payload = {
    periodo: { label, diasUteis: diasUteis.length },
    equipe: {
      horasTotais: +(horasTot / 3600).toFixed(1), faturavelPct: 0,
      ticketsTocados: tocadas.size, transicoes: transTot,
      concluidas: atv.concluidasTotal, criados: criadosTot, comentarios: comentTot,
    },
    pessoas,
  };
  const resultado = await chamaClaude(apiKey, payload);

  const ic = { positivo: '🟢', neutro: '⚪', atencao: '🟠' };
  const nomes = {}; pessoas.forEach((p) => { nomes[p.id] = p.nome; });
  const linhas = (Array.isArray(resultado.pessoas) ? resultado.pessoas : [])
    .filter((p) => nomes[p.id])
    .map((p) => `${ic[p.sinal] || '⚪'} **${nomes[p.id]}** — ${String(p.resumo || '').trim()}`);

  const blocos = [
    { type: 'TextBlock', size: 'Large', weight: 'Bolder', text: `🧠 Resumo das atividades (IA) — ${label}` },
    { type: 'TextBlock', isSubtle: true, wrap: true, spacing: 'None', text: 'Análise automática do uso do Jira + apontamentos (Clockwork) de cada pessoa.' },
    { type: 'ColumnSet', spacing: 'Medium', columns: [
      kpiCol(fmtH(horasTot), 'Horas apontadas'),
      kpiCol(String(tocadas.size), 'Tickets tocados'),
      kpiCol(String(criadosTot), 'Criados'),
      kpiCol(String(atv.concluidasTotal), 'Concluídos'),
    ] },
    { type: 'TextBlock', wrap: true, spacing: 'Medium', text: String(resultado.geral || '').trim() || '_Sem resumo geral._' },
    { type: 'TextBlock', weight: 'Bolder', spacing: 'Medium', text: 'Por pessoa' },
    { type: 'TextBlock', wrap: true, text: linhas.length ? linhas.join('\n\n') : '_Sem pessoas para resumir._' },
    { type: 'TextBlock', isSubtle: true, size: 'Small', wrap: true, text: 'Gerado por IA a partir dos números do período — confira antes de decisões. Enviado pelo Dexterity Hub.' },
  ];
  return { cartao: cartaoAdaptive(blocos), de, ate, stats: { pessoas: pessoas.length, horas: +(horasTot / 3600).toFixed(1) } };
}

// ---- 🎯 Prioridades da semana (painel Prioridades do time) ----------------
// Cartão periódico configurável em ⚙️ (cfg.reuniao.envioTeams: ativo, dias da
// semana e hora). As prioridades vêm da label `prioridade-semana` no Jira (a
// mesma fonte do painel); "aguardando decisão" usa os status configurados.
const STATUS_DECISAO_TEAMS = [
  'Proposta de Solução', 'Aguardando Aprovação do Cliente', 'Aguardando Validação',
  'Em Validação', '📆 Reunião Agendada',
];
async function montaPrioridades(cfg, hoje) {
  const statusDec = (cfg.reuniao && Array.isArray(cfg.reuniao.statusDecisao) && cfg.reuniao.statusDecisao.length)
    ? cfg.reuniao.statusDecisao : STATUS_DECISAO_TEAMS;
  const jqlStatus = statusDec.map((s) => `"${String(s).replace(/"/g, '\\"')}"`).join(', ');
  const [rp, rd, rv] = await Promise.all([
    jiraSearchAll({
      jql: 'labels = "prioridade-semana" AND statusCategory != Done ORDER BY priority DESC, duedate ASC',
      fields: ['summary', 'assignee', 'duedate', 'status'], pageSize: 25, maxPages: 1,
    }),
    jiraSearchAll({
      jql: `(status IN (${jqlStatus}) OR labels = "aguardando-decisao") AND statusCategory != Done`,
      fields: ['summary'], pageSize: 100, maxPages: 1,
    }),
    jiraSearchAll({
      jql: `duedate <= "${hoje}" AND statusCategory != Done`,
      fields: ['summary'], pageSize: 100, maxPages: 2,
    }),
  ]);
  const prios = (rp.issues || []).slice(0, 5);
  const linhas = prios.map((it) => {
    const f = it.fields || {};
    const dono = (f.assignee && f.assignee.displayName) ? ` — ${f.assignee.displayName.split(' ')[0]}` : '';
    const venc = String(f.duedate || '').slice(0, 10);
    const atras = venc && venc < hoje;
    const pz = venc ? ` · ${atras ? '⚠ venceu ' : 'até '}${venc.slice(8, 10)}/${venc.slice(5, 7)}` : '';
    return { type: 'TextBlock', wrap: true, text: `• **${it.key}** ${f.summary || ''}${dono}${pz}` };
  });
  const cartao = cartaoAdaptive([
    { type: 'TextBlock', size: 'Large', weight: 'Bolder', wrap: true, text: '🎯 Prioridades da semana' },
    { type: 'TextBlock', isSubtle: true, wrap: true, spacing: 'None', text: `Semana de ${hoje.slice(8, 10)}/${hoje.slice(5, 7)} · o painel conduz a reunião — status é assíncrono` },
    { type: 'ColumnSet', spacing: 'Medium', columns: [
      kpiCol(String(prios.length), 'prioridades'),
      kpiCol(String((rv.issues || []).length), 'vencidos'),
      kpiCol(String((rd.issues || []).length), 'aguardando decisão'),
    ] },
    ...(linhas.length ? linhas : [{ type: 'TextBlock', wrap: true, isSubtle: true, text: 'Nenhuma prioridade marcada — defina com a label `prioridade-semana` ou pelo painel.' }]),
    { type: 'TextBlock', wrap: true, text: '[Abrir o painel de prioridades](https://jirainsight.vercel.app/?v=prioridades)' },
  ]);
  return { cartao, stats: { prioridades: prios.length, vencidos: (rv.issues || []).length, aguardandoDecisao: (rd.issues || []).length } };
}

// ===========================================================================
// 📊 RELATÓRIO SEMANAL DE SEXTA (pedido do usuário, 2026-09-28) — ?tipo=semanal
// ---------------------------------------------------------------------------
// "Toda sexta: planejado × orçado × realizado, reuniões, tickets criados, qualidade
// da informação, comparável com as semanas anteriores, e a visão do gerente de
// projeto — o que está parado e vencido por pessoa, para ele cobrar."
// O cálculo mora em api/_lib/semanal.js (fonte única, também da tela ?v=semanal);
// aqui ficam o agendamento, a apresentação e o envio. Duas fases, em tiques
// diferentes do cron de 30 min (cada execução tem 60 s):
//   fase=foto   busca as fontes em paralelo, monta a foto da semana, grava
//               `semanal_<segunda>`, anota o realizado FECHADO na foto da semana
//               anterior e marca `ultimaFotoSemanal` no teams_estado;
//   fase=envio  no tique seguinte: IA (3–5 frases sobre o que mudou; sem chave,
//               sem IA), grava `ia` na foto, cartão no CANAL DOS GESTORES
//               (TEAMS_GESTORES_WEBHOOK_URL; sem a env → não envia e diz na resposta),
//               MENSAGEM DIRETA a cada gerente de projeto (cfg.projGerentes) com as
//               pendências dos projetos dele (avisaTeamsDM — o mesmo caminho dos
//               convites, TEAMS_DM_WEBHOOK_URL) e marca `ultimoEnvioSemanal`.
// A foto tem dados por pessoa: EXIGE CRON_SECRET definido (503 se não houver, mesmo
// com dry=1) e correto (401 — o gate comum). Manual: ?tipo=semanal&fase=foto|envio
// &dry=1[&semana=AAAA-MM-DD] devolve a foto / o cartão e as mensagens sem gravar nem
// enviar. Horas e contagens apenas: valores em R$ e custos NUNCA saem do painel.
// ===========================================================================
const APP_URL = 'https://jirainsight.vercel.app';
const REL_SEMANAL_PADRAO = { ativo: false, dia: 5, hora: '16:00', parado: 5 };
const SEMANAL_REENVIOS_DM = 2;      // reenvios da mensagem de sexta ao gerente, além do 1º envio — só para quem com certeza não recebeu
const RENTAB_FOTO_HORA = '06:00';   // 📸 fotos da Rentabilidade: o dia anterior já fechou (apontamentos lançados na véspera)
const hDe = (s) => fmtH(Math.max(0, Math.round(Number(s) || 0)));
const pctDe = (v) => (v == null ? '—' : `${v}%`);
const nDe = (v) => String(v == null ? '—' : v);
// Δ vs a semana anterior já formatado: vazio quando não há anterior ou nada mudou.
const deltaTxt = (d, f) => (d == null || d === 0 ? '' : ` (${d > 0 ? '+' : '−'}${f(Math.abs(d))})`);
const pp = (x) => `${x} p.p.`;

// Os 5 maiores desvios da semana: pessoa = realizado − planejado (só quem tem plano),
// projeto = realizado − orçado (só quem tem Rentabilidade). Vêm prontos do comparaFotos.
function desviosSemanal(cmp) {
  const D = (cmp && cmp.desvios) || {};
  const sinal = (x) => `${x > 0 ? '+' : '−'}${hDe(Math.abs(x))}`;
  const linhas = [
    ...(D.pessoas || []).map((x) => ({ abs: Math.abs(x.desvio), txt: `👤 **${x.nome}** — realizou ${hDe(x.real)} de ${hDe(x.plan)} planejadas (${sinal(x.desvio)})` })),
    ...(D.projetos || []).map((x) => ({ abs: Math.abs(x.desvio), txt: `📁 **${x.nome}** — realizou ${hDe(x.real)} de ${hDe(x.orc)} orçadas (${sinal(x.desvio)})` })),
  ];
  return linhas.sort((a, b) => b.abs - a.abs).slice(0, 5).map((l) => l.txt);
}

// Cartão do canal dos gestores: números do time com Δ vs a semana anterior, reuniões,
// pendências, os 5 maiores desvios, o texto da IA e o link da tela.
function cartaoSemanal(foto, anterior, cmp, ia) {
  const T = foto.time || {}; const C = (cmp && cmp.time) || {};
  const d = (k) => (C[k] ? C[k].delta : null);
  const R = T.reunioes || {}; const Q = T.qualidade || {};
  const quando = new Date(foto.fotoEm || Date.now());
  const hora = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hour12: false }).format(quando);
  const tetos = Object.entries(foto.truncado || {}).filter(([, v]) => v).map(([k]) => k);
  const desvios = desviosSemanal(cmp);
  const blocos = [
    { type: 'TextBlock', size: 'Large', weight: 'Bolder', wrap: true, text: `📊 Relatório semanal — ${ddmmDe(foto.semana)} a ${ddmmDe(foto.ate)}` },
    { type: 'TextBlock', isSubtle: true, wrap: true, spacing: 'None', text: `Foto de ${ddmmDe(spDate(quando))} às ${hora} · ${nDe(T.pessoas)} pessoas (${nDe(T.pessoasComPlano)} com plano enviado)`
      + (anterior ? ` · Δ vs semana de ${ddmmDe(anterior.semana)}` : ' · sem semana anterior para comparar')
      + (tetos.length ? ` · ⚠ teto batido em: ${tetos.join(', ')}` : '') },
    { type: 'ColumnSet', spacing: 'Medium', columns: [
      kpiCol(hDe(T.plan), `planejado${deltaTxt(d('plan'), hDe)}`),
      kpiCol(hDe(T.orc), `orçado (vendido)${deltaTxt(d('orc'), hDe)}`),
      kpiCol(hDe(T.real), `realizado${deltaTxt(d('real'), hDe)}`),
      kpiCol(pctDe(T.exec), `execução do plano${deltaTxt(d('exec'), pp)}`),
    ] },
    { type: 'ColumnSet', columns: [
      kpiCol(pctDe(T.ader), `aderência${deltaTxt(d('ader'), pp)}`),
      kpiCol(pctDe(T.consumo), `consumo do orçado${deltaTxt(d('consumo'), pp)}`),
      kpiCol(`${nDe(T.criados)}/${nDe(T.concluidos)}`, `criados/concluídos · saldo ${T.saldo > 0 ? '+' : ''}${nDe(T.saldo)}${deltaTxt(d('saldo'), nDe)}`),
      kpiCol(nDe(Q.nota), `qualidade (0–100)${deltaTxt(C.nota ? C.nota.delta : null, nDe)}`),
    ] },
    { type: 'TextBlock', wrap: true, spacing: 'Medium', text: `📅 Reuniões: **${nDe(R.criadas)}** criadas${deltaTxt(C['reunioes.criadas'] && C['reunioes.criadas'].delta, nDe)} · **${hDe(R.horas)}** apontadas${deltaTxt(C['reunioes.horas'] && C['reunioes.horas'].delta, hDe)} · **${nDe(R.vencidasAbertas)}** vencidas em aberto` },
    { type: 'TextBlock', wrap: true, text: `🧭 Pendências nos abertos: **${nDe(T.vencidos)}** vencidos${deltaTxt(d('vencidos'), nDe)} · **${nDe(T.parados)}** parados há ≥ ${nDe(foto.parado)} dias${deltaTxt(d('parados'), nDe)} · **${nDe(T.semVenc)}** sem data · **${nDe(T.semResp)}** sem responsável · **${nDe(T.diasVazios)}** dias úteis sem apontamento${deltaTxt(d('diasVazios'), nDe)}` },
    { type: 'TextBlock', weight: 'Bolder', spacing: 'Medium', text: '🔺 Maiores desvios da semana' },
    { type: 'TextBlock', wrap: true, text: desvios.length ? desvios.join('\n\n') : '_Sem desvios a destacar: ninguém com plano enviado e nenhum projeto com horas vendidas — ou tudo bateu._' },
    ...(ia ? [
      { type: 'TextBlock', weight: 'Bolder', spacing: 'Medium', text: '🧠 O que mudou (IA)' },
      { type: 'TextBlock', wrap: true, text: ia },
    ] : []),
    { type: 'TextBlock', wrap: true, spacing: 'Medium', text: `[Abrir o relatório no app](${APP_URL}/?v=semanal) · cada gerente recebeu as pendências dos seus projetos no chat.` },
    { type: 'TextBlock', isSubtle: true, size: 'Small', wrap: true, text: 'Enviado automaticamente pelo Dexterity Hub — horas e contagens; valores ficam só no painel.' },
  ];
  return cartaoAdaptive(blocos);
}

// Uma mensagem por gerente de projeto (cfg.projGerentes, já carimbado em
// foto.projetos[K].gerentes pela foto): as pendências de CADA projeto dele, por pessoa —
// é a lista que ele cobra — e o link da tela 🧭 Pendências do projeto já filtrada.
function mensagensGerentes(foto) {
  const por = {};   // accountId → [KEY]
  Object.entries(foto.projetos || {}).forEach(([k, p]) => (p.gerentes || []).forEach((g) => { (por[g] = por[g] || []).push(k); }));
  const nomeDe = (a) => ((foto.pessoas || {})[a] || {}).nome || 'pessoa fora do elenco';
  const titulo = `🧭 Pendências dos seus projetos — semana de ${ddmmDe(foto.semana)} a ${ddmmDe(foto.ate)}`;
  // Teto dos abertos batido: a lista veio com os mais parados primeiro, mas está INCOMPLETA — o
  // gerente precisa saber antes de cobrar "N parados" (o cartão dos gestores já avisa; a DM também).
  const teto = (foto.truncado || {}).abertos ? '⚠ Lista parcial: o teto de tickets abertos foi batido nesta foto — os mais parados vieram primeiro, mas confira a lista completa no app.' : '';
  return Object.keys(por).sort().map((a) => {
    const linhas = []; let pend = 0;
    por[a].sort().forEach((k) => {
      const p = foto.projetos[k];
      const n = (p.vencidos || 0) + (p.parados || 0) + (p.semVenc || 0) + (p.semResp || 0) + (p.reunioesVencidas || 0);
      pend += n;
      const partes = [];
      if (p.vencidos) partes.push(`**${p.vencidos}** vencido(s)`);
      if (p.parados) partes.push(`**${p.parados}** parado(s) há ≥ ${foto.parado} dias`);
      if (p.semVenc) partes.push(`**${p.semVenc}** sem data`);
      if (p.semResp) partes.push(`**${p.semResp}** sem responsável`);
      if (p.reunioesVencidas) partes.push(`**${p.reunioesVencidas}** reunião(ões) vencida(s)`);
      linhas.push(`${n ? '⚠' : '✓'} **${p.nome}** (${k}) — ${partes.length ? partes.join(' · ') : 'sem pendências'} · [ver e cobrar](${APP_URL}/?v=gp&proj=${encodeURIComponent(k)})`);
      Object.entries(p.porPessoa || {}).filter(([, x]) => x.vencidos || x.parados)
        .sort((x, y) => ((y[1].vencidos || 0) + (y[1].parados || 0)) - ((x[1].vencidos || 0) + (x[1].parados || 0))).slice(0, 8)
        .forEach(([pa, x]) => {
          const it = []; if (x.vencidos) it.push(`${x.vencidos} vencido(s)`); if (x.parados) it.push(`${x.parados} parado(s)`);
          linhas.push(`↳ ${nomeDe(pa)}: ${it.join(', ')}`);
        });
    });
    const texto = `${linhas.join('\n\n')}\n\n${teto ? `${teto}\n\n` : ''}${pend ? 'Vale pedir data, status e apontamento até segunda.' : 'Nada pendente nos seus projetos esta semana.'} [Relatório completo](${APP_URL}/?v=semanal)`;
    const pessoa = (foto.pessoas || {})[a] || {};
    return { accountId: a, nome: pessoa.nome || '', email: pessoa.email || '', projetos: por[a].slice(), pendencias: pend, titulo, texto };
  });
}
const cartaoDM = (m) => cartaoAdaptive([
  { type: 'TextBlock', size: 'Medium', weight: 'Bolder', wrap: true, text: m.titulo },
  { type: 'TextBlock', wrap: true, text: m.texto },
]);

// IA: 3–5 frases sobre o que mudou vs a semana anterior (só com ANTHROPIC_API_KEY).
const IA_SCHEMA_SEMANAL = { type: 'object', additionalProperties: false, required: ['texto'], properties: { texto: { type: 'string' } } };
const IA_SISTEMA_SEMANAL = [
  'Você é analista de um time de consultoria de TI. Recebe os NÚMEROS agregados da semana (horas planejadas,',
  'orçadas/vendidas e realizadas, execução, aderência, tickets criados/concluídos, reuniões, qualidade da',
  'informação e pendências) e os da semana anterior, mais os maiores desvios por pessoa e por projeto.',
  'Horas vêm em SEGUNDOS: converta para horas ao escrever. Escreva de 3 a 5 frases, em português do Brasil,',
  'dizendo O QUE MUDOU em relação à semana anterior e o que merece a atenção dos gestores. Use só os números',
  'fornecidos (não invente nada), cite nomes só quando vierem nos desvios, seja factual e sem juízo de valor',
  'pessoal. Texto corrido, sem markdown e sem listas.',
].join('\n');
async function iaSemanal(foto, anterior, cmp) {
  const apiKey = process.env.ANTHROPIC_API_KEY || '';
  if (!apiKey) return { texto: '', motivo: 'ANTHROPIC_API_KEY não configurada — cartão sem o texto da IA.' };
  const pega = (t) => (t ? {
    plan: t.plan, orc: t.orc, real: t.real, exec: t.exec, ader: t.ader, consumo: t.consumo, criados: t.criados, concluidos: t.concluidos, saldo: t.saldo,
    reunioes: t.reunioes, qualidade: t.qualidade && t.qualidade.nota, vencidos: t.vencidos, parados: t.parados, semVenc: t.semVenc, diasVazios: t.diasVazios,
    pessoas: t.pessoas, pessoasComPlano: t.pessoasComPlano,
  } : null);
  const payload = { semana: foto.semana, semanaAnterior: anterior ? anterior.semana : null, horasEm: 'segundos', atual: pega(foto.time), anterior: pega(anterior && anterior.time), desvios: (cmp && cmp.desvios) || {} };
  const r = await chamaClaude(apiKey, payload, { system: IA_SISTEMA_SEMANAL, schema: IA_SCHEMA_SEMANAL, prompt: `Números da semana (JSON):\n\n${JSON.stringify(payload)}` });
  return { texto: String((r && r.texto) || '').trim().slice(0, 1500) };
}

// Fase FOTO: monta e grava a foto da semana `seg` (segunda) e anota o realizado fechado na anterior.
async function semanalFoto({ cfg, seg, dry }) {
  const { foto, anterior } = await montaFotoSemanal({ seg, cfg });
  const resumo = { semana: foto.semana, pessoas: foto.time.pessoas, projetos: Object.keys(foto.projetos).length, truncado: foto.truncado };
  if (dry) return { dry: true, fase: 'foto', ...resumo, foto, anterior };
  const g = await gravaFoto(foto);
  const fechou = await marcaRealFechado(anterior.semana, anterior.realFechado);
  return { fase: 'foto', gravada: true, ...resumo, fotosGuardadas: g.total, podadas: g.apagadas, realFechadoAnterior: fechou ? anterior.semana : '' };
}
// ⏰ Alerta de fim do dia: o `dm` que o alertaFimDoDia (api/_lib/agenda.js) recebe — Teams DM + Web Push (tipo reunioes). O push diz só o
// título da reunião (ou a contagem) e leva ao 🎫 Controle; o corpo do Teams continua com a lista completa.
export function dmAlertaReunioes(pend, mensagemDe) {
  return notificaPessoas(pend, mensagemDe, { tipo: 'reunioes', push: (p) => {
    const m = mensagemDe(p) || {};
    const n = Number((String(m.titulo || '').match(/\((\d+)\)/) || [])[1]) || 1;
    const t = (String(m.texto || '').match(/\*\*(.+?)\*\*/) || [])[1] || '';
    return { titulo: '⏰ Reunião sem ticket', corpo: n === 1 && t ? `Reunião '${t}' terminou sem ticket — crie agora` : `${n} reuniões suas terminaram sem ticket — crie agora`, url: '/?v=agcontrole', tag: 'agenda-alerta' };
  } }).then((r) => r.teams);
}

// O retorno do avisaTeamsDM traz nomes e accountIds: a resposta do cron (que vai para o log do GitHub, público) leva só as contagens.
function soContagens(dm) {
  if (!dm || typeof dm !== 'object') return dm;
  return Object.fromEntries(Object.entries(dm).filter(([k]) => k !== 'falhasIds').map(([k, v]) => [k === 'semRespostaIds' ? 'semResposta' : k, Array.isArray(v) ? v.length : v]));
}

// Fase ENVIO: lê a foto (e a anterior), IA, cartão dos gestores, mensagem a cada gerente.
// `marcar` (chamada manual) diz se pode carimbar `ultimoEnvioSemanal`: entregou (ou pode ter entregado)
// em algum canal, ou não há o que tentar de novo — sem canal dos gestores E (sem fluxo de DM OU sem nenhum
// gerente cadastrado). `dmFalhas` = os accountIds cuja mensagem direta COM CERTEZA não chegou e `cartaoFalhou` =
// o canal respondeu com erro: o cron guarda os dois e reenvia SÓ o que faltou (`so` = {cartao:bool, dm:[ids]}).
// `antes` (cron) = grava o carimbo logo ANTES do primeiro envio; devolveu false = nada é enviado (`adiado`).
async function semanalEnvio({ cfg, seg, dry, so, antes }) {
  const fotos = await leFotos({ ate: seg, n: 2 });
  const foto = fotos[0] && fotos[0].semana === seg ? fotos[0] : null;
  if (!foto) throw new Error(`Sem foto da semana ${seg} — a fase foto ainda não rodou (?tipo=semanal&fase=foto).`);
  const anterior = fotos[1] || null;
  const cmp = comparaFotos(foto, anterior);
  const reenvio = !!so;
  // O texto da IA é gravado na foto: uma reexecução (tique repetido, falha de envio) não paga de novo.
  let ia = { texto: String(foto.ia || '').trim() };
  if (!ia.texto && !reenvio) { try { ia = await iaSemanal(foto, anterior, cmp); } catch (e) { ia = { texto: '', erro: String(e && e.message ? e.message : e).slice(0, 200) }; } }
  const cartao = cartaoSemanal(foto, anterior, cmp, ia.texto);
  const todas = mensagensGerentes(foto);
  const dms = reenvio ? todas.filter((m) => (so.dm || []).map(String).includes(String(m.accountId))) : todas;
  const base = { fase: 'envio', semana: seg, anterior: anterior ? anterior.semana : '', ia: !!ia.texto, ...(ia.motivo ? { iaMotivo: ia.motivo } : {}), ...(ia.erro ? { iaErro: ia.erro } : {}), ...(reenvio ? { reenvio: true } : {}) };
  if (dry) return { dry: true, ...base, iaTexto: ia.texto, cartao, gerentes: dms.map((m) => ({ ...m, cartao: cartaoDM(m) })) };
  if (ia.texto && ia.texto !== foto.ia) await anotaFoto(seg, { ia: ia.texto });
  const wG = reenvio && !so.cartao ? '' : (process.env.TEAMS_GESTORES_WEBHOOK_URL || '');
  if (antes && !(await antes())) return { ...base, adiado: true, motivo: 'não consegui marcar o envio no banco — nada foi enviado; fica para o próximo tique' };
  const canal = reenvio && !so.cartao ? { ok: false, motivo: 'reenvio só das mensagens diretas que falharam — o cartão dos gestores já foi enviado.' }
    : wG ? await enviaCartao(wG, cartao) : { ok: false, motivo: 'TEAMS_GESTORES_WEBHOOK_URL não configurada — o cartão dos gestores não foi enviado.' };
  // 🔔 Teams DM + Web Push (iPad) pelo ponto único. O push leva só a CONTAGEM de pendências (nada de nome, hora ou R$); a tag por semana
  // faz o reenvio (só dos que falharam no Teams) substituir a notificação em vez de empilhar outra.
  const pushSexta = (p) => {
    const m = dms.find((x) => x.accountId === p.accountId) || {};
    const n = Number(m.pendencias) || 0;
    const um = (m.projetos || []).length === 1;
    return { titulo: '🧭 Pendências dos seus projetos', corpo: n ? `${n} pendência(s) nos seus projetos esta semana — vale cobrar data, status e apontamento` : 'Nada pendente nos seus projetos esta semana',
      url: um ? `/?v=gp&gproj=${encodeURIComponent(m.projetos[0])}` : '/?v=semanal', tag: `sexta-${foto.semana}` };
  };
  let push = null;
  const dm = dms.length ? (await notificaPessoas(dms.map((m) => ({ accountId: m.accountId, nome: m.nome, email: m.email })), (p) => {
    const m = dms.find((x) => x.accountId === p.accountId);
    return { semana: foto.semana, titulo: m.titulo, texto: m.texto, cartao: cartaoDM(m), projetos: m.projetos };
  }, { tipo: 'sexta', push: pushSexta }).then((r) => { push = r.push; return r.teams; }))
    : { enviados: 0, total: 0, semEmail: [], falhas: [], falhasIds: [] };
  const entregue = !!(canal.ok || (dm && dm.enviados > 0));
  // Nada a tentar de novo: sem canal dos gestores e (sem fluxo de DM, ou fluxo com zero destinatários).
  const nadaATentar = !wG && (dm === null || dm.total === 0);
  const semResposta = (dm && Array.isArray(dm.semRespostaIds)) ? dm.semRespostaIds : [];   // podem ter recebido: não se repete
  const dmFalhas = ((dm && Array.isArray(dm.falhasIds)) ? dm.falhasIds : []).filter((a) => !semResposta.includes(a));
  return {
    ...base, entregue, marcar: entregue || !!canal.semResposta || semResposta.length > 0 || nadaATentar, dmFalhas, cartaoFalhou: !!wG && !canal.ok && !canal.semResposta,
    ...(push ? { push: { enviados: push.enviados, pessoas: push.pessoas, semInscricao: push.semInscricao } } : {}),
    canal: canal.ok || canal.semResposta ? { enviado: true, status: canal.status, ...(canal.semResposta ? { semConfirmacao: true, motivo: canal.erro } : {}) } : { enviado: false, ...(canal.motivo ? { motivo: canal.motivo } : { status: canal.status, erro: canal.erro }) },
    gerentes: dm === null ? { total: dms.length, enviados: 0, motivo: 'TEAMS_DM_WEBHOOK_URL não configurada — nenhum gerente recebeu a mensagem.' }
      : (dm.total === 0 && !reenvio ? { ...dm, motivo: 'nenhum gerente de projeto cadastrado (cfg.projGerentes) — nada a enviar.' } : dm),
  };
}

// ---- 📣 Aviso de melhorias no canal "Avisos Gerais" (acordo de 2026-07-28) ----
// Adaptive Card com as melhorias entregues + MENÇÃO a todos os usuários ativos do
// Jira (webhook/fluxo de canal não expõe a lista de membros; a equipe ativa do Jira
// é o mesmo público). Menções via msteams.entities funcionam em cartões postados
// por webhook/Workflows quando o id é o e-mail (UPN) da pessoa.
function cartaoAviso(titulo, linhas, link, mencoes) {
  const body = [
    { type: 'TextBlock', size: 'Large', weight: 'Bolder', wrap: true, text: `📣 ${titulo}` },
    ...linhas.map((t) => ({ type: 'TextBlock', wrap: true, text: `• ${t}` })),
    ...(link ? [{ type: 'TextBlock', wrap: true, text: `[Abrir o painel](${link})` }] : []),
    ...(mencoes.length ? [{ type: 'TextBlock', wrap: true, isSubtle: true, spacing: 'Medium', size: 'Small',
      text: mencoes.map((m) => `<at>${m.nome}</at>`).join(' ') }] : []),
  ];
  return { type: 'message', attachments: [{ contentType: 'application/vnd.microsoft.card.adaptive', content: {
    $schema: 'http://adaptivecards.io/schemas/adaptive-card.json', type: 'AdaptiveCard', version: '1.4', body,
    msteams: { width: 'Full', entities: mencoes.map((m) => ({ type: 'mention', text: `<at>${m.nome}</at>`, mentioned: { id: m.id, name: m.nome } })) },
  } }] };
}

// ===========================================================================
// 🤖 BOT DO TEAMS — criar ticket por IA conversando no chat
// ---------------------------------------------------------------------------
// Mesma inteligência do card "🎫 Criar ticket rápido" da tela inicial do painel:
// a pessoa descreve o ticket em português, o bot devolve a PRÉVIA e só cria
// depois do "sim". O pedido pode ser acionável (responsável, horas, comentário
// com @menção e status) — quem executa é o magicoCore de /api/criar.
//
// Dois jeitos de plugar no Teams (o endpoint aceita os dois):
//  A) FLUXO/WORKFLOW do Teams (Power Automate) — recomendado, não precisa de Azure:
//     um fluxo dispara a cada mensagem no canal e faz POST aqui com
//     { "bot": { "texto": "...", "usuario": { "nome": "...", "email": "..." },
//                "conversa": "<id da conversa>" } }
//     e o header Authorization: Bearer <TEAMS_BOT_SECRET ou CRON_SECRET>.
//     A resposta traz o Adaptive Card pronto para o fluxo publicar de volta.
//  B) WEBHOOK DE SAÍDA do Teams (Outgoing Webhook) — o Teams assina o corpo com
//     HMAC-SHA256; defina o mesmo segredo em TEAMS_BOT_SECRET. A resposta desta
//     requisição já é a mensagem que aparece no canal.
//
// ⏱ HORAS (R116, 2026-12-02): "aponte 2h no COPEL-42 [ontem|segunda|28/11] [: comentário]" cria um convite para a própria pessoa no 📥 Inbox
// (o bot NUNCA grava worklog nem guarda token) e "quanto eu apontei hoje/ontem/na semana?" responde com as horas dela — api/_lib/botHoras.js.
//
// 🔗 LINKS ASSINADOS (R117 + R308, 2026-12-07): o fluxo do Power Automate só publica Action.OpenUrl, então os botões do cartão são links
// (api/_lib/botLink.js, 30 min) para /bot.html: "✅ Criar" / "✕ Cancelar" na prévia do ticket e "✕ Desistir" no pedido de horas. A página faz
// POST /api/teams {botlink:{tok,acao}} (rota ANTES do gate do CRON_SECRET: o token assinado é a prova; GET nunca muda nada). A prévia é
// reivindicada com escrita condicional ao updated_at (botPendReivindica) — o "sim" por mensagem e o botão disputam a MESMA prévia, então um
// pedido vira UM ticket. O botão "✓ Confirmar agora" do pedido de horas abre o APP (?cvc=<id do convite>): quem lança o worklog é o app, com o
// token da pessoa — o bot continua sem gravar worklog nem guardar token.
//
// 🖱 BOTÕES NO CHAT (R334): com TEAMS_BOT_SUBMIT=1 E `"botoes":"chat"` dentro de `bot` (o fluxo dizendo que sabe devolver o clique), os botões
// ✅ Criar / ✕ Cancelar / ✕ Desistir saem como Action.Submit com um token só-de-chat (via:'chat') e a resposta ganha `aguarda:true` (o fluxo
// espera o clique). Faltou uma das duas chaves, o e-mail ou o segredo → os links de sempre, sem campo novo. "✓ Confirmar agora" abre o app
// nos dois modos. Contrato em api/_lib/botClique.js.
//
// Credenciais do Jira: TEAMS_BOT_JIRA_EMAIL / TEAMS_BOT_JIRA_TOKEN (caem para as
// da Alexa e depois para a conta de serviço). O ticket sai na conta do bot, mas o
// RELATOR é a pessoa que pediu, casada pelo e-mail do Teams com o Jira.
// ===========================================================================
const BOT_EXEMPLO = 'Crie um ticket no nome da Jéssica no épico de gestão do projeto da Copel, '
  + 'vencimento hoje, marque o Diego no comentário e aponte 30 minutos';

function botCredenciais() {
  const email = (process.env.TEAMS_BOT_JIRA_EMAIL || process.env.ALEXA_JIRA_EMAIL || process.env.JIRA_EMAIL || '').trim();
  const token = (process.env.TEAMS_BOT_JIRA_TOKEN || process.env.ALEXA_JIRA_TOKEN || process.env.JIRA_API_TOKEN || '').trim();
  return { email, token };
}
// Tira a menção ao bot (<at>Jira</at>) e espaços — o texto que sobra é o pedido.
function botTextoLimpo(t) {
  return String(t || '').replace(/<at[^>]*>.*?<\/at>/gi, ' ').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ').replace(/\s+/g, ' ').trim();
}
const botNorm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();

// Estado das prévias pendentes (uma por pessoa), na mesma tabela de config do Supabase (id='teams_bot'), formato:
//   { [chave da pessoa]: { q, previa, n:<nonce 16 hex>, nome, email }, 'feito:<n>': { q, chave, t:<id da tentativa que reivindicou>, key?, cancelado?, erro? } }
// Entradas com mais de 30 min saem na próxima gravação; a marca de ticket CRIADO (com key) fica 24 h: um cartão antigo, tocado horas depois,
// mostra o ticket em vez de mandar pedir de novo. Sem Supabase o bot cria direto e avisa disso.
const BOT_PREVIA_MS = 30 * 60 * 1000;   // a prévia (e o link dela) vale 30 min
const BOT_CRIADO_MS = 24 * 60 * 60 * 1000;
const BOT_CRIANDO_MS = 90 * 1000;   // reivindicada e sem ticket há mais que isto: quem criava já morreu (a função vive no máximo 60 s, vercel.json)
const botSbCtx = () => {
  const base = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const key = process.env.SUPABASE_ANON_KEY || '';
  if (!base || !key) return null;
  return { base, h: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' } };
};
// O mapa, ou null quando NÃO consegui ler (sem banco, HTTP de erro, rede). botPendentes() abaixo confunde falha com mapa vazio.
async function botPendLe() {
  const c = botSbCtx();
  if (!c) return null;
  try {
    const r = await fetch(`${c.base}/rest/v1/jirainsight_config?id=eq.teams_bot&select=data`, { headers: c.h });
    return r.ok ? ((((await r.json()) || [])[0] || {}).data || {}) : null;
  } catch (e) { return null; }
}
async function botPendentes() {
  const c = botSbCtx();
  if (!c) return null;
  try {
    const r = await fetch(`${c.base}/rest/v1/jirainsight_config?id=eq.teams_bot&select=data`, { headers: c.h });
    if (!r.ok) return {};
    const rows = await r.json();
    return (rows && rows[0] && rows[0].data) || {};
  } catch (e) { return {}; }
}
// Lê-altera-grava a linha teams_bot com escrita CONDICIONAL ao updated_at (3 tentativas): dois pedidos ao mesmo tempo nunca se sobrescrevem.
// `fn(dados)` muda o mapa e devolve true; false/undefined = nada a gravar. → { ok, mudou }
async function botPendMuta(fn) {
  const c = botSbCtx();
  if (!c) return { ok: false, mudou: false };
  const vale = (e) => !!e && Number(e.q) > Date.now() - (e.key ? BOT_CRIADO_MS : BOT_PREVIA_MS);
  for (let tent = 0; tent < 3; tent += 1) {
    let linha = null;
    try {
      const r = await fetch(`${c.base}/rest/v1/jirainsight_config?id=eq.teams_bot&select=data,updated_at`, { headers: c.h });
      if (!r.ok) return { ok: false, mudou: false };
      linha = ((await r.json()) || [])[0] || null;
    } catch (e) { return { ok: false, mudou: false }; }
    const dados = JSON.parse(JSON.stringify((linha && linha.data) || {}));
    if (!fn(dados)) return { ok: true, mudou: false };
    Object.keys(dados).forEach((k) => { if (!vale(dados[k])) delete dados[k]; });
    const agora = new Date(Math.max(Date.now(), linha && linha.updated_at ? Date.parse(linha.updated_at) + 1 : 0)).toISOString();
    try {
      let r;
      if (linha) {
        const filtro = linha.updated_at ? `&updated_at=eq.${encodeURIComponent(linha.updated_at)}` : '&updated_at=is.null';
        r = await fetch(`${c.base}/rest/v1/jirainsight_config?id=eq.teams_bot${filtro}`, { method: 'PATCH', headers: { ...c.h, Prefer: 'return=representation' }, body: JSON.stringify({ data: dados, updated_at: agora }) });
      } else {
        r = await fetch(`${c.base}/rest/v1/jirainsight_config?on_conflict=id`, { method: 'POST', headers: { ...c.h, Prefer: 'return=representation,resolution=ignore-duplicates' }, body: JSON.stringify([{ id: 'teams_bot', data: dados, updated_at: agora }]) });
      }
      if (!r.ok) return { ok: false, mudou: false };
      const lin = await r.json().catch(() => []);
      if (Array.isArray(lin) && lin.length) return { ok: true, mudou: true };
    } catch (e) { return { ok: false, mudou: false }; }
  }
  return { ok: false, mudou: false };
}
// Reivindica a prévia da pessoa: só QUEM ganha a escrita condicional recebe a entrada (e a prévia sai do mapa). `n` vazio = o "sim" por
// mensagem (vale a que houver); com `n` (botão) a prévia tem de ser a mesma do link. `cancela` marca o `feito:<n>` como cancelado.
// A gravação pode ENTRAR e a resposta se perder: a marca leva o id desta tentativa (`t`), e quem não ouviu "ganhou" relê e confere se é a sua.
// Só uma tentativa consegue escrever a marca, então continua havendo um dono só.
async function botPendReivindica(chave, n, { cancela = false } = {}) {
  const t = crypto.randomUUID();
  let entrada = null; const tentadas = [];
  const r = await botPendMuta((d) => {
    entrada = null;
    const e = d[chave];
    if (!e || !e.previa || !(Number(e.q) > Date.now() - BOT_PREVIA_MS) || (n && e.n !== n)) return false;
    entrada = e; delete d[chave];
    if (e.n) { d[`feito:${e.n}`] = { q: Date.now(), chave, t, ...(cancela ? { cancelado: true } : {}) }; tentadas.push(e); }
    return true;
  });
  if (r.ok && r.mudou) return entrada;
  for (let i = 0; tentadas.length && i < 2; i += 1) {
    if (i) await new Promise((ok) => setTimeout(ok, 250));
    const d = await botPendLe();
    if (d) return tentadas.find((e) => (d[`feito:${e.n}`] || {}).t === t) || null;
  }
  return null;
}

// Marca o `feito:<n>` como falho (melhor esforço): o link mostra "não consegui criar" em vez de "já está sendo criado".
async function botMarcaErro(n) {
  if (!n) return;
  try { await botPendMuta((d) => { if (!d[`feito:${n}`]) return false; d[`feito:${n}`].erro = true; return true; }); } catch (e) { /* melhor esforço */ }
}

function botCartao(titulo, linhas, acoes) {
  const body = [
    { type: 'TextBlock', size: 'Large', weight: 'Bolder', wrap: true, text: titulo },
    ...linhas.filter(Boolean).map((t) => ({ type: 'TextBlock', wrap: true, text: t })),
  ];
  const card = { $schema: 'http://adaptivecards.io/schemas/adaptive-card.json', type: 'AdaptiveCard',
    version: '1.4', body, msteams: { width: 'Full' } };
  if (acoes && acoes.length) card.actions = acoes;
  return { type: 'message', attachments: [{ contentType: 'application/vnd.microsoft.card.adaptive', content: card }] };
}
// Cartão com botão que responde no chat: `aguarda:true` no topo (o fluxo espera o clique). Sem botão destes, o corpo não muda.
const botComEspera = (c) => ((c.attachments[0].content.actions || []).some((a) => a.type === 'Action.Submit') ? { ...c, aguarda: true } : c);
const botLink = (k) => `[${k}](${jiraBase()}/browse/${encodeURIComponent(k)})`;
function botLinhasPrevia(p) {
  const dBR = (d) => (d ? d.split('-').reverse().join('/') : '');
  return [
    `**${p.resumo}**`,
    `📁 Projeto: **${p.projetoNome}** (${p.projeto}) · tipo ${p.tipoNome || 'Tarefa'}`,
    p.epicoKey ? `🎯 Épico: **${p.epicoNome || p.epicoKey}**` : '',
    p.venc ? `📅 Vencimento: **${dBR(p.venc)}**` : '',
    p.respNome ? `👤 Responsável: **${p.respNome}**` : '',
    p.tempoTexto ? `⏱ Apontar: **${p.tempoTexto}** (no usuário do bot — para sair no seu, peça "aponte … no COPEL-42" (a chave) depois de criar)` : '',
    p.statusNome ? `🔀 Status ao criar: **${p.statusNome}**` : '',
    p.comentario ? `💬 Comentário: "${String(p.comentario).slice(0, 200)}"${(p.mencoes || []).length ? ` — marcando **${p.mencoes.map((m) => m.nome).join(', ')}**` : ''}` : '',
    ...(p.avisos || []).map((a) => `⚠ ${a}`),
  ];
}

// A prévia em texto puro (a página /bot.html mostra por textContent): sem negrito, itálico nem links em markdown.
const botSemMarkdown = (t) => String(t || '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\*\*/g, '').replace(/(^|\s)_([^_]+)_(?=\s|$|[.,;])/g, '$1$2');

// Casa a pessoa do Teams com o usuário do Jira pelo e-mail (para virar o relator).
const botCasaJira = (us, email) => {
  const alvo = botNorm(email);
  const hit = Object.entries(us || {}).find(([, u]) => botNorm(u.email) === alvo);
  return hit ? { accountId: hit[0], nome: hit[1].nome } : null;
};
async function botAchaJira(email) {
  if (!email) return null;
  try { return botCasaJira(await jiraUsuariosAtivos(), email); } catch (e) { return null; }
}

// Cria o ticket da prévia (a MESMA função para o "sim" por mensagem, para o botão ✅ Criar e para o bot sem Supabase). → { out, eu }
async function botCriaDaPrevia(p, email, base, headers) {
  const eu = await botAchaJira(email);
  const out = await magicoCore({ confirmar: 1, projeto: p.projeto, epicoKey: p.epicoKey || '',
    resumo: p.resumo, descricao: p.descricao || '', venc: p.venc || '', respId: p.respId || '',
    tempoSeg: p.tempoSeg || 0, statusNome: p.statusNome || '', comentario: p.comentario || '',
    mencoes: p.mencoes || [], reporterId: (eu && eu.accountId) || '' }, base, headers);
  return { out, eu };
}

// O cartão "🎫 Criado": o MESMO para o "sim" por mensagem e para o clique no chat.
function botCartaoCriado(p, out, eu) {
  const feitas = (out.acoes || []).filter((a) => a.ok).map((a) => `✓ ${a.detalhe}`);
  const falhas = (out.acoes || []).filter((a) => !a.ok).map((a) => `✕ ${a.tipo}: ${a.erro}`);
  return botCartao(`🎫 Criado ${out.key}`, [
    `${botLink(out.key)} — **${p.resumo}**`,
    `📁 ${p.projetoNome}${p.epicoKey ? ` · épico ${p.epicoNome || p.epicoKey}` : ''}`,
    eu ? `🙋 Relator: **${eu.nome}**` : '',
    ...feitas, ...falhas,
  ], [{ type: 'Action.OpenUrl', title: 'Abrir no Jira', url: `${jiraBase()}/browse/${encodeURIComponent(out.key)}` }]);
}

async function botHandler(res, pedido) {
  const { email, token } = botCredenciais();
  if (!email || !token) {
    return json(res, 200, botCartao('🤖 Bot do Jira Insights', [
      'Ainda não tenho credenciais do Jira para criar tickets.',
      'Defina **TEAMS_BOT_JIRA_EMAIL** e **TEAMS_BOT_JIRA_TOKEN** nas variáveis da Vercel.']));
  }
  const texto = botTextoLimpo(pedido.texto);
  const quem = pedido.usuario || {};
  const chat = botCliqueModo(pedido);
  const chave = botNorm(quem.email || quem.id || quem.nome || 'anon') || 'anon';
  const base = jiraBase();
  const headers = { Authorization: 'Basic ' + Buffer.from(`${email}:${token}`).toString('base64'),
    Accept: 'application/json', 'Content-Type': 'application/json' };
  const n = botNorm(texto);

  if (!n || /^(ajuda|help|\?|oi|ola|bom dia|boa tarde|boa noite)$/.test(n)) {
    return json(res, 200, botCartao('🤖 Crio tickets no Jira para você', [
      'Descreva o ticket em português que eu monto e mostro a prévia antes de criar.',
      `_Exemplo:_ ${BOT_EXEMPLO}`,
      'Posso também **atribuir a alguém**, **apontar horas**, **comentar marcando pessoas** e **mudar o status** no mesmo pedido.',
      '⏱ **aponte 2h no COPEL-42 ontem** — deixo pronto e o botão **Confirmar agora** do cartão lança com 1 toque (no seu usuário).',
      '📊 **quanto eu apontei hoje?** — respondo com as suas horas.',
      '🧾 **hoje fiz …** — separo as atividades e deixo a lista pronta no painel para você conferir e confirmar.',
      'Na prévia, toque em **Criar** (ou responda **sim**) para confirmar, ou em **Cancelar** (ou **não**).']));
  }

  // ⏱ Horas pelo chat (R116): "aponte 2h no COPEL-42" cria um CONVITE PARA SI MESMO (a pessoa confirma no 📥 Inbox, com o token dela — o bot
  // nunca grava worklog) e "quanto eu apontei hoje?" só lê. Só com verbo + chave + tempo; sem chave o texto segue para o mágico, como sempre.
  const rh = await botHoras({ texto, quem, resolveEu: () => botAchaJira(quem.email), headersBot: headers, baseJira: base, painel: APP_URL, chat });
  if (rh) return json(res, 200, botComEspera(botCartao(rh.titulo, rh.linhas, rh.acoes)));

  // 🧾 Relato (R085): "hoje fiz … no projeto …" separa as atividades e deixa a lista pronta no painel (🧾 Preciso criar meus tickets); a pessoa confirma lá,
  // com o token dela — o bot não cria, não aponta e não guarda token. Só com o gatilho no INÍCIO; "crie…"/"aponte…" seguem os fluxos de sempre.
  const rr = await botRelato({ texto, quem, resolveEu: () => botAchaJira(quem.email), headersBot: headers, baseJira: base, painel: APP_URL });
  if (rr) return json(res, 200, botCartao(rr.titulo, rr.linhas, rr.acoes));

  const pend = await botPendentes();
  const semEstado = (pend === null);

  // ---- cancelar ----
  if (/^(nao|n|cancela|cancelar|deixa|esquece)\b/.test(n)) {
    if (!semEstado && pend[chave]) await botPendReivindica(chave, '', { cancela: true });
    return json(res, 200, botCartao('🤖 Cancelado', ['Beleza, não criei nada. É só me chamar de novo quando quiser.']));
  }

  // ---- confirmar ----
  if (/^(sim|s|pode|pode criar|confirma|confirmar|isso|ok|manda|cria|criar)\b/.test(n)) {
    const reiv = semEstado ? null : await botPendReivindica(chave, '');   // quem ganha a escrita condicional cria; o botão ✅ disputa a MESMA prévia
    const p = reiv && reiv.previa;
    if (!p) {
      return json(res, 200, botCartao('🤖 Não tenho nada pendente', [
        semEstado ? 'Sem o Supabase configurado eu não consigo guardar a prévia entre mensagens — descreva o ticket e eu crio na hora.'
          : 'Não achei uma prévia sua para confirmar (elas valem por 30 minutos, ou já foi criada/cancelada).',
        `_Exemplo:_ ${BOT_EXEMPLO}`]));
    }
    let out; let eu;
    try { ({ out, eu } = await botCriaDaPrevia(p, quem.email, base, headers)); } catch (e) { out = { ok: false, erro: String((e && e.message) || e) }; }
    if (reiv.n && out.ok && out.key) await botPendMuta((d) => { if (!d[`feito:${reiv.n}`]) return false; d[`feito:${reiv.n}`].key = out.key; return true; });
    if (!out.ok || !out.key) {
      if (reiv.n) await botMarcaErro(reiv.n);
      return json(res, 200, botCartao('🤖 Não consegui criar', [String(out.erro || 'erro no Jira').slice(0, 400)]));
    }
    return json(res, 200, botCartaoCriado(p, out, eu));
  }

  // ---- interpretar o pedido ----
  const out = await magicoCore({ texto }, base, headers);
  if (!out.ok || !out.previa) {
    return json(res, 200, botCartao('🤖 Não entendi o pedido', [
      String(out.erro || 'Não consegui interpretar.').slice(0, 400),
      `_Tente assim:_ ${BOT_EXEMPLO}`]));
  }
  const p = out.previa;
  if (semEstado) {
    // Sem Supabase não dá para guardar a prévia entre mensagens: cria na hora e avisa.
    const { out: fim } = await botCriaDaPrevia(p, quem.email, base, headers);
    if (!fim.ok || !fim.key) return json(res, 200, botCartao('🤖 Não consegui criar', [String(fim.erro || 'erro no Jira').slice(0, 400)]));
    return json(res, 200, botCartao(`🎫 Criado ${fim.key}`, [
      `${botLink(fim.key)} — **${p.resumo}**`,
      ...(fim.acoes || []).filter((a) => a.ok).map((a) => `✓ ${a.detalhe}`),
      '_(criei direto porque o bot está sem o Supabase para guardar a prévia)_']));
  }
  const nonce = crypto.randomBytes(8).toString('hex');
  const guardou = await botPendMuta((d) => { d[chave] = { q: Date.now(), previa: p, n: nonce, nome: String(quem.nome || '').slice(0, 80), email: String(quem.email || '').slice(0, 120) }; return true; });
  if (!guardou.ok) {   // sem a prévia guardada nem o "sim" nem os botões funcionariam
    return json(res, 200, botCartao('🎫 Confira antes de eu criar', [...botLinhasPrevia(p), '', '⚠ Não consegui guardar a prévia — repita o pedido em instantes.']));
  }
  const chaveLink = botLinkChave();
  const kh = botLinkChaveHash(chave);
  if (chat) {   // só quem pediu usa estes botões; por isso não há link de reserva (o link vale para quem o tiver) — a reserva é o "sim"/"não"
    const tok = (ac) => botLinkAssina({ t: 'pv', k: kh, n: nonce, ac, via: 'chat' });
    return json(res, 200, botComEspera(botCartao('🎫 Confira antes de eu criar', [
      ...botLinhasPrevia(p),
      '',
      'Toque em **Criar** (ou responda **sim**) para eu criar, ou em **Cancelar** (ou **não**). Só quem pediu pode usar os botões. A prévia vale por 30 minutos.',
    ], [botCliqueAcao('hub-criar', '✅ Criar', tok('confirmar')), botCliqueAcao('hub-cancelar', '✕ Cancelar', tok('cancelar'))])));
  }
  const acoes = chaveLink ? [
    { type: 'Action.OpenUrl', title: '✅ Criar', url: botLinkUrl(APP_URL, botLinkAssina({ t: 'pv', k: kh, n: nonce, ac: 'confirmar' }), 'confirmar') },
    { type: 'Action.OpenUrl', title: '✕ Cancelar', url: botLinkUrl(APP_URL, botLinkAssina({ t: 'pv', k: kh, n: nonce, ac: 'cancelar' }), 'cancelar') },
  ] : [];
  return json(res, 200, botCartao('🎫 Confira antes de eu criar', [
    ...botLinhasPrevia(p),
    '',
    chaveLink
      ? 'Toque em **Criar** (ou responda **sim**) para eu criar, ou em **Cancelar** (ou **não**). A prévia vale por 30 minutos.'
      : 'Responda **sim** para eu criar, ou **não** para cancelar. A prévia vale por 30 minutos.'], acoes));
}

// 🔗 POST /api/teams {botlink:{tok, acao:'ver'|'confirmar'|'cancelar'}} — a página /bot.html (R117). Sempre 200 e no-store; o token assinado é a
// prova (vale 30 min, uso único porque a prévia é reivindicada com escrita condicional). Só POST muda algo: abrir o link (GET) não faz nada.
// → { ok, tipo:'pv'|'cv', estado:'pendente'|'feito'|'cancelado'|'expirado'|'invalido'|'desligado'|'erro', titulo, linhas:[texto], key?, url?, de?, erro? }
async function botLinkRota(res, b) {
  res.setHeader('Cache-Control', 'no-store');
  const { r } = await botLinkNucleo(b);
  return json(res, 200, r);
}

// O núcleo COMUM do navegador (botLinkRota) e do clique no chat (botCliqueRota): é aqui que um pedido vira UM ticket. `chat` = quem chama é a
// rota do clique (só aceita token via:'chat'; a do navegador, só token sem `via`).
// O chat também passa `conta` (o accountId REAL de quem clicou: o token do chat só leva um hash dele) e `lido` (token já conferido e VENCIDO: só ver).
// → { r, x }: r = o corpo que vai ao /bot.html · x = { previa, out, eu? } só quando ESTA chamada criou ou tentou criar (para o cartão do chat).
async function botLinkNucleo(b, { chat = false, conta = '', lido = null } = {}) {
  const resp = (o, x) => ({ r: { ok: true, linhas: [], ...o }, x: x || null });
  if (!botLinkChave()) return resp({ ok: false, estado: 'desligado', titulo: 'Links desligados', linhas: ['Este bot está sem segredo para assinar links. Use o painel.'] });
  const pedida = b && ['ver', 'confirmar', 'cancelar'].includes(b.acao) ? b.acao : 'ver';
  const v = lido || botLinkVerifica(b && b.tok);
  if (!v) return resp({ ok: false, estado: 'invalido', titulo: 'Link inválido ou vencido', linhas: ['Este link não vale mais (eles duram 30 minutos). Peça de novo ao bot.'] });
  if ((v.via === 'chat') !== !!chat) return resp({ ok: false, estado: 'invalido', titulo: 'Link inválido ou vencido', linhas: ['Este link não vale mais (eles duram 30 minutos). Peça de novo ao bot.'] });
  // A ação vale a do TOKEN (assinada): o fragmento `a=` e o corpo do POST não escolhem nada. Pedido de ação diferente da do token = só ver.
  const ac = v.t === 'cv' ? 'cancelar' : (v.ac === 'confirmar' || v.ac === 'cancelar' ? v.ac : '');
  const acao = !lido && pedida !== 'ver' && pedida === ac ? pedida : 'ver';

  // ---- pedido de horas do bot: só dá para desistir (confirmar é no app, com o token da pessoa) ----
  if (v.t === 'cv') {
    const r = await conviteRecusaBot(v.id, chat ? conta : v.a, { ver: acao !== 'cancelar' });
    const url = `${APP_URL}/?v=inbox&cvc=${encodeURIComponent(String(v.id || ''))}`;
    if (!r.ok) return resp({ ok: false, tipo: 'cv', estado: 'pendente', titulo: 'Não consegui agora', linhas: ['O banco não respondeu. Tente de novo em instantes.'], url });
    const min = Math.round((Number(r.segundos) || 0) / 60);
    const tempo = min >= 60 ? `${Math.floor(min / 60)}h${min % 60 ? String(min % 60).padStart(2, '0') : ''}` : `${min}m`;
    const sobre = r.issue ? `${tempo} em ${r.issue}${r.inicio ? ` (${String(r.inicio).split('-').reverse().join('/')})` : ''}` : '';
    if (r.estado === 'pendente') return resp({ tipo: 'cv', estado: 'pendente', ac, titulo: `Pedido de horas — ${sobre}`, linhas: ['Você pediu este apontamento pelo Teams e ele ainda não foi lançado.'], url });
    if (r.estado === 'cancelado') return resp({ tipo: 'cv', estado: 'cancelado', titulo: 'Pedido cancelado', linhas: [`${sobre ? `${sobre} — ` : ''}nada foi lançado.`] });
    if (r.estado === 'feito') return resp({ tipo: 'cv', estado: 'feito', titulo: 'Já foi lançado', linhas: [`${sobre ? `${sobre} — ` : ''}esse pedido já foi confirmado no painel.`] });
    return resp({ tipo: 'cv', estado: 'expirado', titulo: 'Pedido não encontrado', linhas: ['Esse pedido não existe mais (ou não é seu).'] });
  }

  // ---- prévia de ticket ----
  const kh = String(v.k || ''); const n = String(v.n || '');
  if (v.t === 'pv' && (!kh || !n)) return resp({ ok: false, estado: 'invalido', titulo: 'Link inválido', linhas: [] });
  // O token leva só um hash da chave da pessoa (a chave é o e-mail e a URL é legível); acha a entrada comparando os hashes.
  let k = '';
  const achaK = (d) => Object.keys(d || {}).find((x) => !x.startsWith('feito:') && botLinkChaveHash(x) === kh) || '';
  const estadoDe = async () => {
    const d = await botPendentes();
    if (d === null) return { estado: 'desligado', titulo: 'Bot sem banco', linhas: ['Sem o Supabase eu não guardo prévias — peça o ticket de novo.'] };
    k = achaK(d);
    const e = k ? d[k] : null;
    if (e && e.previa && e.n === n && Number(e.q) > Date.now() - BOT_PREVIA_MS) {
      return { estado: 'pendente', ac, titulo: 'Confira antes de eu criar', linhas: botLinhasPrevia(e.previa).filter(Boolean).map(botSemMarkdown), de: String(e.nome || '') };
    }
    const f = d[`feito:${n}`];
    if (f && f.erro) return { estado: 'erro', titulo: 'Não consegui criar', linhas: ['Não consegui criar — peça de novo ao bot.'] };
    if (f && f.cancelado) return { estado: 'cancelado', titulo: 'Pedido cancelado', linhas: ['Não criei nada.'] };
    if (f && f.key) return { estado: 'feito', titulo: `Criado ${f.key}`, linhas: ['Esse ticket já foi criado.'], key: f.key, url: `${jiraBase()}/browse/${encodeURIComponent(f.key)}` };
    if (f && !(Number(f.q) > Date.now() - BOT_CRIANDO_MS)) return { estado: 'erro', titulo: 'Não consegui confirmar a criação', linhas: ['Não sei se o ticket foi criado. Confira no Jira antes de pedir de novo ao bot.'] };
    if (f) return { estado: 'feito', titulo: 'Já está sendo criado', linhas: ['Este pedido já foi confirmado — o ticket sai em instantes.'] };
    return { estado: 'expirado', titulo: 'Prévia expirada', linhas: ['Esta prévia já não existe (vale 30 minutos, ou já foi criada/cancelada). Peça de novo ao bot.'] };
  };
  if (v.t !== 'pv') return resp({ ok: false, estado: 'invalido', titulo: 'Link inválido', linhas: [] });
  if (acao === 'ver') return resp({ tipo: 'pv', ...(await estadoDe()) });
  if (acao === 'cancelar') {
    k = achaK(await botPendentes());
    const e = k ? await botPendReivindica(k, n, { cancela: true }) : null;
    return e ? resp({ tipo: 'pv', estado: 'cancelado', titulo: 'Pedido cancelado', linhas: ['Não criei nada.'] }) : resp({ tipo: 'pv', ...(await estadoDe()) });
  }
  const { email, token } = botCredenciais();
  if (!email || !token) return resp({ ok: false, tipo: 'pv', estado: 'pendente', titulo: 'Bot sem credenciais', linhas: ['O bot está sem as credenciais do Jira — use o painel.'] });
  if (acao !== 'confirmar') return resp({ tipo: 'pv', ...(await estadoDe()) });   // ação pedida ≠ ação do token: só mostra
  k = achaK(await botPendentes());
  const e = k ? await botPendReivindica(k, n) : null;
  if (!e) return resp({ tipo: 'pv', ...(await estadoDe()) });
  const headers = { Authorization: 'Basic ' + Buffer.from(`${email}:${token}`).toString('base64'), Accept: 'application/json', 'Content-Type': 'application/json' };
  let out; let eu;
  try { ({ out, eu } = await botCriaDaPrevia(e.previa, e.email, jiraBase(), headers)); } catch (err) { out = { ok: false, erro: String((err && err.message) || err) }; }
  if (!out.ok || !out.key) await botMarcaErro(n);
  if (!out.ok || !out.key) return resp({ ok: false, tipo: 'pv', estado: 'erro', titulo: 'Não consegui criar', linhas: [String(out.erro || 'erro no Jira').slice(0, 300), 'Peça o ticket de novo ao bot.'] }, { previa: e.previa, out });
  await botPendMuta((d) => { if (!d[`feito:${n}`]) return false; d[`feito:${n}`].key = out.key; return true; });
  return resp({ tipo: 'pv', estado: 'feito', titulo: `Criado ${out.key}`, linhas: [botSemMarkdown(`**${e.previa.resumo}**`), eu ? `Relator: ${eu.nome}` : ''].filter(Boolean),
    key: out.key, url: `${jiraBase()}/browse/${encodeURIComponent(out.key)}` }, { previa: e.previa, out, eu });
}

// 🖱 POST /api/teams {botclique:{usuario, dados}} — o clique num botão do cartão, devolvido pelo fluxo (R334; contrato, estados e ordem das
// checagens em api/_lib/botClique.js). Quem clicou vem SÓ de `usuario`; a ação vale a do token; quem não é o dono nunca troca o cartão.
async function botCliqueRota(res, c) {
  res.setHeader('Cache-Control', 'no-store');
  const sai = (estado, { ok = false, substitui = false, tipo, titulo, linhas, acoes, texto, key, url, diag, cartao }) => json(res, 200, {
    ok, estado, ...(tipo ? { tipo } : {}), substitui, texto, ...(key ? { key, url } : {}), ...(diag ? { diag } : {}),
    ...(cartao || botCartao(titulo, linhas || [texto], acoes)) });
  const agoraNao = (tipo) => sai('indisponivel', { tipo, titulo: '🤖 Não consegui agora', texto: 'Não consegui agora — tente de novo em instantes.' });
  const invalido = () => sai('invalido', { titulo: '🤖 Botão inválido', texto: 'Não reconheci este botão. Peça de novo ao bot.' });

  if (!botCliqueLigado()) return sai('desligado', { titulo: '🤖 Botões desligados', texto: 'Os botões no chat estão desligados.' });
  if (c.diag) return sai('diag', { ok: true, titulo: '🤖 Diagnóstico', texto: 'Diagnóstico — nada foi alterado.', diag: botCliqueDiag(c.dados) });
  const tok = botCliqueTok(c.dados) || (typeof c.tok === 'string' ? c.tok : '');
  const L = botLinkLe(tok);
  const o = L.o;   // só existe com a assinatura conferida
  if (!o || o.via !== 'chat') return invalido();
  const tipo = o.t;
  const { emails } = botCliqueQuem(c.usuario);
  if (!emails.length) return sai('sem-identidade', { tipo, titulo: '🤖 Não sei quem tocou no botão', texto: 'Não consegui saber quem tocou no botão — responda sim ou não por mensagem.' });
  let dono = false; let conta = '';
  if (tipo === 'pv') dono = emails.some((e) => botLinkChaveHash(botNorm(e)) === String(o.k || ''));
  else {   // o token do chat leva só um hash da conta; Jira que não respondeu (ou veio vazio) = não sei quem é, e não "não é o dono"
    let us = null;
    try { us = await jiraUsuariosAtivos(); } catch (e) { us = null; }
    if (!us || !Object.keys(us).length) return agoraNao(tipo);
    conta = emails.map((e) => (botCasaJira(us, e) || {}).accountId).find((a) => a && botLinkChaveHash(a) === String(o.ah || '')) || '';
    dono = !!conta;
  }
  if (!dono) return sai('outro', { tipo, titulo: '🤖 Só quem pediu pode usar estes botões', texto: 'Só quem pediu pode usar estes botões.' });

  // Botão vencido não faz nada, mas olha o que houve com o pedido: "peça de novo" só quando não há ticket nem pedido pendente (duplicaria).
  const vencido = !L.ok;
  const { r, x } = await botLinkNucleo({ tok, acao: tipo === 'cv' ? 'cancelar' : o.ac }, { chat: true, conta, lido: vencido ? o : null });
  if (vencido && tipo === 'cv' && r.ok && r.estado === 'pendente') {
    return sai('vencido', { ok: true, tipo, titulo: '⌛ Botão vencido', texto: 'Este botão valia 30 minutos, mas o pedido continua no 📥 Inbox do app: é por lá que você confirma ou recusa.',
      acoes: [{ type: 'Action.OpenUrl', title: 'Abrir o Inbox', url: r.url }] });
  }
  if (vencido && tipo === 'pv' && (r.estado === 'pendente' || (r.estado === 'expirado' && await botPreviaSumiu(String(o.n || ''))))) {
    return sai('vencido', { ok: true, tipo, substitui: true, titulo: '⌛ Botão vencido', texto: 'Os botões valem 30 minutos. Peça de novo ao bot.' });
  }
  const fim = { ok: true, tipo, substitui: true, linhas: r.linhas };
  if (r.estado === 'feito' && tipo === 'cv') return sai('feito', { ...fim, titulo: '⏱ Já foi lançado', texto: r.linhas.join(' ') });
  if (r.estado === 'feito' && !r.key) return sai('feito', { ...fim, substitui: false, titulo: '⏳ Já está sendo criado', texto: r.linhas.join(' ') });
  if (r.estado === 'feito') {
    return sai('feito', { ...fim, texto: `Criado ${r.key}.`, key: r.key, url: r.url, titulo: `🎫 Criado ${r.key}`,
      cartao: x ? botCartaoCriado(x.previa, x.out, x.eu) : null,
      linhas: [botLink(r.key), ...r.linhas], acoes: [{ type: 'Action.OpenUrl', title: 'Abrir no Jira', url: r.url }] });
  }
  if (r.estado === 'cancelado') {
    const linhas = tipo === 'cv' ? r.linhas : ['Beleza, não criei nada. É só me chamar de novo quando quiser.'];
    return sai('cancelado', { ...fim, linhas, titulo: tipo === 'cv' ? '🤖 Pedido cancelado' : '🤖 Cancelado', texto: linhas.join(' ') });
  }
  if (r.estado === 'erro') return sai('erro', { ...fim, ok: false, titulo: `🤖 ${r.titulo}`, texto: r.linhas.join(' ') });
  if (r.estado === 'expirado') {
    // Leitura do banco que falha também chega aqui como "expirado" (botPendentes devolve {}): só troca o cartão se a prévia sumiu MESMO.
    if (tipo === 'pv' && !(await botPreviaSumiu(String(o.n || '')))) return agoraNao(tipo);
    return sai('expirado', { ...fim, titulo: `⌛ ${r.titulo}`, texto: r.linhas.join(' ') });
  }
  if (r.estado === 'desligado' || r.estado === 'pendente') return agoraNao(tipo);   // sem banco, sem credenciais ou a gravação não entrou
  return invalido();
}

// Confere no banco que não há mais prévia nem marca `feito:` com este nonce. Leitura que falha = não sei = false.
async function botPreviaSumiu(n) {
  const d = await botPendLe();
  return !!d && !d[`feito:${n}`] && !Object.values(d).some((e) => e && e.n === n && e.previa && Number(e.q) > Date.now() - BOT_PREVIA_MS);
}

// Confere a assinatura HMAC do webhook de saída do Teams sobre o corpo cru.
function botHmacOk(raw, cabecalho, segredo) {
  try {
    const m = /^HMAC\s+(.+)$/i.exec(String(cabecalho || '').trim());
    if (!m || !segredo || !raw) return false;
    const esperado = crypto.createHmac('sha256', Buffer.from(segredo, 'base64')).update(Buffer.from(raw, 'utf8')).digest('base64');
    const a = Buffer.from(esperado); const b = Buffer.from(m[1].trim());
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch (e) { return false; }
}

export const CARTAO_DEPS = { prazoMs: 20000 };   // trocável em teste
export const CARTAO_TENTATIVAS = 3;             // por dia e tipo de cartão, só quando o Teams RESPONDE com erro
/** → { ok, status, erro } · sem resposta (pode ter saído — api/_lib/envio.js) = { ok:false, semResposta:true, … }. Nunca lança. */
async function enviaCartao(webhook, cartao) {
  try {
    const r = await fetch(webhook, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cartao), signal: AbortSignal.timeout(CARTAO_DEPS.prazoMs),
    });
    if (r.status >= 200 && r.status < 300) return { ok: true, status: r.status, erro: '' };
    if (semRespostaStatus(r.status)) return { ok: false, semResposta: true, status: r.status, erro: `o Teams não confirmou (HTTP ${r.status}) — o cartão pode ter saído; confira o canal antes de repetir` };
    return { ok: false, status: r.status, erro: (await r.text().catch(() => '')).slice(0, 300) || `HTTP ${r.status}` };
  } catch (e) {
    return semRespostaErro(e) ? { ok: false, semResposta: true, status: 0, erro: 'o Teams não respondeu — o cartão pode ter saído; confira o canal antes de repetir' }
      : { ok: false, status: 0, erro: 'não consegui conectar ao Teams' };
  }
}
// O cartão do dia no canal, dentro do tique (ranking, resumo IA, prioridades). Carimba ANTES (`carimbo` = {cursor: hoje}); se o Teams responder com erro, desfaz o
// carimbo e conta a tentativa em teams_estado.cartoes; sem resposta, o carimbo fica (não se repete na dúvida). `monta` → { cartao, … }: se lançar, nada foi marcado.
const cartoesDe = (estado) => ((estado && estado.cartoes && typeof estado.cartoes === 'object') ? estado.cartoes : {});
const esgotado = (c, hoje) => !!c && c.dia === hoje && (Number(c.n) || 0) >= CARTAO_TENTATIVAS;
const motivoEsgotado = (c) => `o Teams recusou o cartão ${CARTAO_TENTATIVAS} vezes hoje (${c.status ? `HTTP ${c.status}` : 'sem conexão'}) — só tento de novo no próximo dia`;
const semChave = (o, k) => { const { [k]: _fora, ...resto } = o; void _fora; return resto; };
async function cartaoDoTique({ tipo, carimbo, hoje, estado, webhook, monta }) {
  const c = cartoesDe(estado)[tipo];
  if (esgotado(c, hoje)) return { enviado: false, motivo: motivoEsgotado(c) };
  const m = await monta();
  const antes = Object.fromEntries(Object.keys(carimbo).map((k) => [k, (estado || {})[k] || '']));
  if (estado && !(await marcaEnvio({ ...carimbo, cartoes: semChave(cartoesDe(estado), tipo) }, estado))) return { enviado: false, motivo: 'não consegui marcar o envio no banco — nada foi enviado; fica para o próximo tique' };
  const env = await enviaCartao(webhook, m.cartao);
  const out = { status: env.status, ...(m.stats || {}) };
  if (env.ok) return { enviado: true, ...out };
  if (env.semResposta) { console.log(`[cron] ${tipo}: sem resposta do Teams — contado como enviado para não repetir`); return { enviado: true, semConfirmacao: true, motivo: env.erro, ...out }; }
  const n = (c && c.dia === hoje ? Number(c.n) || 0 : 0) + 1;
  await gravaTeamsEstado({ ...antes, cartoes: { ...cartoesDe(estado), [tipo]: { dia: hoje, n, status: env.status } } }, estado);
  return { enviado: false, tentativa: n, ...out, erro: env.erro };
}

// Lê o corpo CRU (o body parser está desligado por causa do HMAC do Teams) e
// devolve também o JSON já parseado. `ruim` = veio corpo e ele não é um OBJETO JSON (JSON quebrado, texto, lista, codificado duas vezes) ou
// a leitura caiu no meio: o handler responde 400 ao POST. Corpo vazio não é ruim (os crons chamam sem corpo).
function lerCorpo(req) {
  const abre = (d) => {
    if (!d.trim()) return { raw: d, body: {} };
    let o = null; try { o = JSON.parse(d); } catch (e) { o = null; }
    return o && typeof o === 'object' && !Array.isArray(o) ? { raw: d, body: o } : { raw: d, body: {}, ruim: true };
  };
  return new Promise((resolve) => {
    let pronto;
    try { pronto = req.body; } catch (e) { return resolve({ raw: '', body: {}, ruim: true }); }   // na Vercel `req.body` pode ser um getter que lança no JSON quebrado
    if (Buffer.isBuffer(pronto)) return resolve(abre(pronto.toString('utf8')));
    if (pronto !== undefined && pronto !== null && typeof pronto === 'object') {
      return resolve(Array.isArray(pronto) ? { raw: '', body: {}, ruim: true } : { raw: '', body: pronto });
    }
    let d = '';
    req.on('data', (c) => { d += c; });
    req.on('end', () => resolve(abre(d || (typeof pronto === 'string' ? pronto : ''))));
    req.on('error', () => resolve({ raw: '', body: {}, ruim: true }));
  });
}

// Comparação do Bearer em tempo constante (hash dos dois lados: tamanhos diferentes não vazam por tempo nem derrubam o timingSafeEqual).
const sha = (t) => crypto.createHash('sha256').update(String(t)).digest();
export const bearerOk = (auth, segredo) => !!segredo && crypto.timingSafeEqual(sha(auth), sha(`Bearer ${segredo}`));
// ?tipo= conhecidos: um tipo explícito e desconhecido é 400 (nunca cai no ranking/cron por engano).
const TIPOS_CONHECIDOS = new Set(['aviso', 'semanal', 'rentab', 'kpis', 'disciplina', 'bloqueios', 'ajuda', 'custos-odoo', 'roadmap-jira', 'agenda-alerta', 'prioridades', 'resumo', 'lembretes']);

// ---- 📣 Aviso de melhorias (POST {aviso:{titulo,linhas[,link]}} ou GET ?tipo=aviso&dry=1) ----
// Publica no canal "Avisos Gerais" (env TEAMS_AVISOS_WEBHOOK_URL; cai no webhook padrão se ausente) marcando todos os
// usuários ativos do Jira. `deFora` = o pedido entrou pela identidade do GitHub de outro app (sem o CRON_SECRET): a prévia
// (`dry`) NÃO devolve o cartão, que traz nome e e-mail de quem seria marcado — só a contagem.
async function publicaAviso(res, av, { dry, webhook, deFora }) {
  av = (av && typeof av === 'object') ? av : {};
  const titulo = String(av.titulo || 'Novidades no Dexterity Hub').slice(0, 150);
  const linhas = Array.isArray(av.linhas) ? av.linhas.map((x) => String(x).slice(0, 400)).slice(0, 12) : [];
  if (!linhas.length && !dry) return json(res, 400, { erro: 'Envie aviso.linhas (lista com as melhorias).' });
  const wAv = process.env.TEAMS_AVISOS_WEBHOOK_URL || webhook;
  if (!wAv && !dry) return json(res, 200, { enviado: false, erro: 'TEAMS_AVISOS_WEBHOOK_URL não configurada — crie um fluxo/webhook de entrada no canal Avisos Gerais e defina a env na Vercel.' });
  let mencoes = [];
  try {
    const us = await jiraUsuariosAtivos();
    mencoes = Object.values(us || {}).filter((u) => u.email).slice(0, 40).map((u) => ({ id: u.email, nome: u.nome || u.email }));
  } catch (e) { /* sem menções é melhor que não avisar */ }
  const cartao = cartaoAviso(titulo, linhas, String(av.link || 'https://jirainsight.vercel.app'), mencoes);
  if (dry) return json(res, 200, { enviado: false, dry: true, mencionados: mencoes.length, ...(deFora ? {} : { cartao }) });
  const env = await enviaCartao(wAv, cartao);
  return json(res, 200, { enviado: env.ok, status: env.status, mencionados: mencoes.length, ...(env.ok ? {} : { erro: env.erro }) });
}

// ---------------------------------------------------------------------------
// ⏲ O TIQUE do agendador (R004)
// ---------------------------------------------------------------------------
export const CRON_NOTURNO = '5,35 3-8 * * 2-6';   // = o segundo agendamento do vercel.json (e do workflow): só a foto da disciplina e a ajuda
/** Marca em `q` (a cópia da query) o pedido que veio do cron da Vercel, mesmo sem a query do `path`. → a origem do tique: 'vercel' | o &de= | 'externo'. */
function reconheceCron(req, q) {
  const h = req.headers || {};
  const agenda = h['x-vercel-cron-schedule'];
  const daVercel = agenda !== undefined || /^vercel-cron\//i.test(String(h['user-agent'] || ''));
  if (daVercel && req.method === 'GET' && !q.tipo && !q.dry && !q.forcar && !q.bot) {
    q.cron = '1';
    if (String(agenda || '').trim() === CRON_NOTURNO) q.so = 'disciplina';
  }
  if (daVercel) return 'vercel';
  return /^[a-z0-9-]{1,20}$/i.test(String(q.de || '')) ? String(q.de) : 'externo';
}
/**
 * Roda `corpo(fase, tique)` — o tique inteiro, que devolve o objeto da resposta — com a trava na mão e a solta em TODA saída (inclusive quando uma fase lança: aí o
 * erro segue para o 500 de sempre). `corpo` põe em `tique.estado` o teams_estado lido: o carimbo que o banco recusou é regravado antes de soltar a trava.
 * `fase(nome, fn)` mede e registra no log só o nome da fase e os milissegundos. Sem Supabase não há trava (como antes).
 */
async function rodaTique(res, { origem, noturno }, corpo) {
  const sb = sbTeams();
  const trava = sb ? await tiquePega(sb, { origem, noturno }) : null;
  if (trava && !trava.ok) {
    const motivo = trava.ocupado
      ? `outro tique em andamento desde ${discHoraSP(trava.desde) || 'agora há pouco'} (origem ${trava.origem || 'não identificada'}) — este não fez nada`
      : 'não consegui pegar a trava do tique (Supabase) — tique pulado para não repetir envios';
    console.log(`[cron] pulado (${origem}): ${motivo}`);
    return json(res, 200, { pulado: true, motivo, origem });
  }
  if (trava && trava.morto) console.log(`[cron] o tique das ${discHoraSP(trava.morto) || '—'} não terminou (ninguém soltou a trava)`);
  const t0 = Date.now(); const fases = {}; const tique = {}; let ok = false; let out;
  const fase = async (nome, fn) => {
    const ini = Date.now();
    console.log(`[cron] ${nome} começou aos ${ini - t0} ms`);
    try { return await fn(); }
    finally { fases[nome] = Date.now() - ini; console.log(`[cron] ${nome} levou ${fases[nome]} ms`); }
  };
  try { out = await corpo(fase, tique); ok = true; }
  finally { await regravaPendente(tique.estado); if (trava) await tiqueSolta(sb, trava.dono, { ms: Date.now() - t0, ok, fases }); }   // antes da resposta: depois dela a função pode ser congelada
  return json(res, 200, { ...out, ms: { total: Date.now() - t0, fases }, origem });
}

export default async function handler(req, res) {
  try {
    const q = { ...(req.query || {}) };   // cópia: o cron da Vercel pode ganhar parâmetros abaixo
    const t0 = Date.now();
    const dry = q.dry === '1' || q.dry === 'true';   // "dry=true" também é prévia (antes gravava/enviava)
    const { raw, body: corpo, ruim } = await lerCorpo(req);
    const auth = (req.headers && (req.headers.authorization || req.headers.Authorization)) || '';
    const segredo = process.env.CRON_SECRET || '';
    // POST com corpo ilegível para AQUI: sem isto ele perdia o `botclique`/`bot`/`aviso` e caía no envio do ranking ao canal.
    if (ruim && req.method === 'POST') return json(res, 400, { erro: 'Corpo inválido: envie um objeto JSON.' });

    // ---- 🤖 BOT DO TEAMS (autenticação própria, antes do gate do CRON_SECRET) ----
    // Aceita { bot:{texto,usuario} } (fluxo do Teams, com Bearer) e a atividade
    // crua do webhook de saída ({type:'message',text,from}, com HMAC).
    // Botões do bot: só POST. Um GET com corpo não muda nada (nem segue para o ranking).
    if (corpo && (corpo.botlink !== undefined || corpo.botclique !== undefined) && req.method !== 'POST') return json(res, 405, { erro: 'Use POST.' });
    // 🔗 /bot.html (botões do cartão): token assinado, nada a ver com o CRON_SECRET.
    if (corpo && corpo.botlink && typeof corpo.botlink === 'object') return await botLinkRota(res, corpo.botlink);
    // 🖱 Clique num botão do cartão, devolvido pelo fluxo (R334): exige o segredo do bot — sem nenhum segredo configurado a rota não abre.
    // Corpo malformado (`botclique` que não é objeto) também para aqui: nunca segue para o ranking.
    if (corpo && corpo.botclique !== undefined) {
      const segClique = process.env.TEAMS_BOT_SECRET || segredo;
      if (!segClique || !bearerOk(auth, segClique)) return json(res, 401, { erro: 'Não autorizado.' });
      return await botCliqueRota(res, corpo.botclique && typeof corpo.botclique === 'object' ? corpo.botclique : {});
    }
    const segBot = process.env.TEAMS_BOT_SECRET || '';
    const ehAtividadeTeams = corpo && corpo.type === 'message' && typeof corpo.text === 'string';
    if (corpo && corpo.bot) {
      const chaveOk = segBot ? (auth === `Bearer ${segBot}`) : (!segredo || auth === `Bearer ${segredo}`);
      if (!chaveOk) return json(res, 401, { erro: 'Não autorizado.' });
      return await botHandler(res, corpo.bot);
    }
    if (ehAtividadeTeams) {
      if (!botHmacOk(raw, auth, segBot) && !(segBot && auth === `Bearer ${segBot}`)) {
        return json(res, 401, { erro: 'Assinatura inválida — confira o TEAMS_BOT_SECRET.' });
      }
      const from = corpo.from || {};
      return await botHandler(res, { texto: corpo.text,
        usuario: { nome: from.name || '', email: from.email || from.userPrincipalName || '', id: from.id || from.aadObjectId || '' },
        conversa: (corpo.conversation && corpo.conversation.id) || '' });
    }
    // Teste sem o Teams: /api/teams?bot=1&texto=... (exige o Bearer normal abaixo).
    if (q.bot === '1') {
      if (segredo && !bearerOk(auth, segredo)) return json(res, 401, { erro: 'Não autorizado.' });
      return await botHandler(res, { texto: String(q.texto || ''),
        usuario: { nome: String(q.nome || 'Teste'), email: String(q.email || '') }, botoes: String(q.botoes || '') });
    }

    // 🪪 Sem o CRON_SECRET só passa UMA coisa: o aviso de novidades de outro app da Dexterity, quando o workflow dele se
    // identifica pelo token que o GitHub assina para aquela execução (`api/_lib/githubOidc.js`: o workflow de novidades do
    // repositório permitido, na main). Esse pedido é respondido dentro deste `if` — não chega a NENHUMA outra rota.
    if (segredo && !bearerOk(auth, segredo)) {
      const ehAviso = req.method === 'POST' && corpo && typeof corpo === 'object' && corpo.aviso && typeof corpo.aviso === 'object' && !Array.isArray(corpo.aviso);
      const tokenGh = ehAviso ? ghOidcDoBearer(auth) : '';
      const oidc = tokenGh ? await ghOidcValida(tokenGh) : null;
      if (!oidc || !oidc.ok) return json(res, 401, { erro: 'Não autorizado.', ...(oidc && (oidc.assinado || oidc.motivo === 'sem-chaves') ? { motivo: oidc.motivo } : {}) });
      console.log(`[aviso] pedido de ${oidc.repo} (${oidc.evento}, execução ${oidc.execucao || '?'}) aceito pela identidade do GitHub`);
      // Responde AQUI: o pedido que entrou pela identidade nunca desce para os outros ramos, entrem eles antes ou depois do aviso.
      return await publicaAviso(res, corpo.aviso, { dry, webhook: process.env.TEAMS_WEBHOOK_URL || '', deFora: true });
    }
    // ⏲ Cron da Vercel sem a query do `path`: o cabeçalho basta. Um GET dele nunca é o envio manual do ranking (que é o que um GET puro faz aqui).
    const origemTique = reconheceCron(req, q);
    if (q.tipo !== undefined && q.tipo !== '' && !TIPOS_CONHECIDOS.has(String(q.tipo))) return json(res, 400, { erro: `tipo desconhecido: ${String(q.tipo).slice(0, 40)}.` });
    const webhook = process.env.TEAMS_WEBHOOK_URL || '';

    // ---- 📣 Aviso de melhorias (POST {aviso:{titulo,linhas[,link]}} ou GET ?tipo=aviso&dry=1) ----
    // Publica no canal "Avisos Gerais" (env TEAMS_AVISOS_WEBHOOK_URL; cai no webhook
    // padrão se ausente) marcando todos os usuários ativos do Jira.
    const b = (corpo && typeof corpo === 'object') ? corpo : {};
    if (b.aviso || q.tipo === 'aviso') return await publicaAviso(res, b.aviso || {}, { dry, webhook, deFora: false });

    // ---- 📊 Relatório semanal, chamada manual: ?tipo=semanal&fase=foto|envio[&dry=1][&semana=AAAA-MM-DD] ----
    // Não depende do TEAMS_WEBHOOK_URL (tem canais próprios), mas EXIGE o CRON_SECRET: sem a env
    // é 503 mesmo com dry=1 — a foto traz dados por pessoa. Com a env, o gate acima já deu 401.
    // Sem dry=1 a chamada GRAVA (foto) ou ENVIA (cartão + DMs): exige &confirmar=1 — quem
    // esquecia o dry refazia a foto e adiantava o envio da sexta sem querer.
    if (String(q.tipo || '') === 'semanal') {
      if (!segredo) return json(res, 503, { erro: 'CRON_SECRET não configurado — o relatório semanal tem dados por pessoa e só roda com o segredo do cron (defina a env na Vercel).' });
      const hojeS = spDate(new Date());
      const segHoje = segundaDe(hojeS);
      const semanaQ = String(q.semana || '').trim();
      if (semanaQ && !segundaDe(semanaQ)) return json(res, 400, { erro: `semana inválida: "${semanaQ}" — use AAAA-MM-DD (uma data que exista).` });
      const segS = segundaDe(semanaQ) || segHoje;
      const fase = String(q.fase || '') === 'envio' ? 'envio' : 'foto';
      if (!dry && q.confirmar !== '1') {
        return json(res, 400, { erro: `Sem dry=1 esta chamada ${fase === 'envio' ? 'ENVIA o cartão e as mensagens ao Teams' : 'GRAVA a foto da semana'} — repita com &confirmar=1, ou use &dry=1 para a prévia.` });
      }
      if (!dry && segS > segHoje) return json(res, 400, { erro: `semana futura (${segS}) — a foto só pode ser gravada até a semana corrente (${segHoje}).` });
      const cfgS = await configCompartilhada();
      const estadoS = dry ? null : await teamsEstado();
      const out = fase === 'envio' ? await semanalEnvio({ cfg: cfgS, seg: segS, dry }) : await semanalFoto({ cfg: cfgS, seg: segS, dry });
      if (!dry && fase === 'envio' && estadoS && estadoS.ultimoEnvioSemanal === segS) {
        out.reenvio = true; out.aviso = `a semana ${segS} já tinha sido enviada — cartão e mensagens foram REENVIADOS de propósito (confirmar=1).`;
      }
      // O estado do agendador só muda para a semana CORRENTE: refazer uma semana passada à mão
      // não pode confundir o cron desta sexta. Estado ilegível → não grava (a resposta avisa).
      if (!dry && segS === segHoje) {
        if (estadoS === ESTADO_ILEGIVEL) out.estadoAviso = 'teams_estado ilegível (Supabase) — o agendador não foi carimbado; o cron pode repetir esta fase.';
        else if (estadoS !== null) {
          if (fase === 'foto') await gravaTeamsEstado({ ultimaFotoSemanal: segS }, estadoS);
          else if (out.marcar) await gravaTeamsEstado({ ultimoEnvioSemanal: segS, semanalDm: null }, estadoS);
        }
      }
      return json(res, 200, out);
    }

    // ---- 📸 Fotos da Rentabilidade, chamada manual: ?tipo=rentab[&de=AAAA-MM-DD][&ate=AAAA-MM-DD][&dry=1][&confirmar=1] ----
    // Fotografa os dias de `de` a `ate` (só até ONTEM; padrão: ontem; no máximo 10 por chamada — a resposta traz `restam`/`proximo`).
    // Tem custo e R$ por pessoa: EXIGE o CRON_SECRET (503 sem a env, mesmo com dry=1; com a env o gate acima já deu 401). Sem dry=1 GRAVA as linhas
    // `rpdia_`/`rpsem_` (refazer um dia é seguro: upsert), então exige &confirmar=1. NÃO carimba o agendador (teams_estado.ultimaFotoRentab é do cron).
    if (String(q.tipo || '') === 'rentab') {
      if (!segredo) return json(res, 503, { erro: 'CRON_SECRET não configurado — as fotos da Rentabilidade têm custo e R$ por pessoa e só rodam com o segredo do cron (defina a env na Vercel).' });
      const ontemR = addDias(spDate(new Date()), -1);
      const ateQ = String(q.ate || '').trim(); const deQ = String(q.de || '').trim();
      if ((ateQ && !dataValida(ateQ)) || (deQ && !dataValida(deQ))) return json(res, 400, { erro: 'de/ate inválidos — use AAAA-MM-DD (datas que existam).' });
      const ateR = ateQ || ontemR; const deR = deQ || ateR;
      if (ateR > ontemR) return json(res, 400, { erro: `ate ${ateR} é hoje ou futuro — a foto do dia só vale depois que ele fecha (último dia possível: ${ontemR}).` });
      if (deR > ateR) return json(res, 400, { erro: `de ${deR} vem depois de ate ${ateR}.` });
      if (!dry && q.confirmar !== '1') {
        return json(res, 400, { erro: 'Sem dry=1 esta chamada GRAVA as fotos da Rentabilidade (rpdia_/rpsem_) — repita com &confirmar=1, ou use &dry=1 para a prévia.' });
      }
      const outR = await rentabFotos({ cfg: await configCompartilhada(), de: deR, ate: ateR, max: RPFOTO_DIAS_MAX, dry });
      if (outR.restam) outR.aviso = `o limite é ${RPFOTO_DIAS_MAX} dias por chamada: ficaram ${outR.restam} dia(s) — repita com de=${outR.proximo}.`;
      return json(res, outR.erro ? 502 : 200, outR);
    }

    // ---- 📊 Fotos de KPI, chamada manual: ?tipo=kpis[&dry=1][&confirmar=1][&max=N][&chave=AAAA-MM-DD|AAAA-MM] ----
    // O backfill rápido do Dashboard de KPIs (o cron faz 3 fotos por tique): refaz a semana/mês correntes e os períodos fechados que faltam, até
    // `max` (1–20; padrão 3), ou só o período de `chave` (segunda-feira AAAA-MM-DD ou mês AAAA-MM). As fotos têm receita e custo por pessoa:
    // EXIGE o CRON_SECRET (503 sem a env). Sem dry=1 GRAVA → exige &confirmar=1. Refazer é idempotente (upsert), e refazer uma semana FECHADA conserva o retrato de saúde da foto anterior; fin/horas/time são recalculados (revisão de 2026-11-07). NÃO carimba o agendador. A
    // resposta traz só chaves e contagens — nunca o conteúdo das fotos.
    if (String(q.tipo || '') === 'kpis') {
      if (!segredo) return json(res, 503, { erro: 'CRON_SECRET não configurado — as fotos de KPI têm receita e custo por pessoa e só rodam com o segredo do cron (defina a env na Vercel).' });
      if (!dry && q.confirmar !== '1') return json(res, 400, { erro: 'Sem dry=1 esta chamada GRAVA as fotos de KPI (kpis_/kpim_) — repita com &confirmar=1, ou use &dry=1 para a prévia.' });
      const chaveK = String(q.chave || '').trim();
      if (chaveK && !/^\d{4}-\d{2}(-\d{2})?$/.test(chaveK)) return json(res, 400, { erro: 'chave inválida — use a segunda-feira (AAAA-MM-DD) ou o mês (AAAA-MM).' });
      const maxK = q.max == null || q.max === '' ? KPI_MAX_TIQUE : Math.floor(Number(q.max));
      if (!Number.isFinite(maxK) || maxK < 1 || maxK > 20) return json(res, 400, { erro: 'max inválido — use um número de 1 a 20.' });
      let outK;
      try { outK = await fotosKpi({ cfg: await configCompartilhada(), max: maxK, dry, chave: chaveK || undefined, corrente: true, orcamentoMs: 45000 }); }
      catch (e) { return json(res, 400, { erro: String(e && e.message ? e.message : e).slice(0, 300) }); }
      return json(res, (outK.falhas.length && !outK.feitas.length) ? 502 : 200, outK);
    }

    // ---- 🧭 Disciplina do time, chamada manual: ?tipo=disciplina[&dia=AAAA-MM-DD][&dry=1][&confirmar=1][&forcar=1] ----
    // A mesma foto da fase `disciplina` do cron, na hora (padrão: o último dia útil fechado). Tem nomes e dados por pessoa: EXIGE o CRON_SECRET (503 sem a
    // env). Sem dry=1 GRAVA `disc_<dia>` → exige &confirmar=1. NÃO carimba o agendador. `forcar=1` troca uma foto melhor (noite) por uma pior. Com dry=1
    // devolve a `foto` inteira (prévia de quem tem o segredo); a resposta gravada traz só contagens.
    if (String(q.tipo || '') === 'disciplina') {
      if (!segredo) return json(res, 503, { erro: 'CRON_SECRET não configurado — a foto de disciplina tem dados por pessoa e só roda com o segredo do cron (defina a env na Vercel).' });
      if (!dry && q.confirmar !== '1') return json(res, 400, { erro: 'Sem dry=1 esta chamada GRAVA a foto de disciplina (disc_) — repita com &confirmar=1, ou use &dry=1 para a prévia.' });
      const cfgD = await configCompartilhada();
      const hojeD = spDate(new Date());
      const diaQ = String(q.dia || '').trim();
      if (diaQ && !dataValida(diaQ)) return json(res, 400, { erro: 'dia inválido — use AAAA-MM-DD (uma data que exista).' });
      const diaD = diaQ || discAlvo(hojeD, cfgD);
      if (!discEhUtil(diaD, cfgD)) return json(res, 400, { erro: `${diaD} não é dia útil — a foto é só de dia útil.` });
      if (diaD >= hojeD) return json(res, 400, { erro: `${diaD} é hoje ou futuro — a foto só vale depois que o dia fecha (último dia possível: ${discAlvo(hojeD, cfgD)}).` });
      const rD = await fotoDisc({ cfg: cfgD, dia: diaD, agora: new Date().toISOString(), dry, forcar: q.forcar === '1' });
      const { foto: fotoD, ...contaD } = rD;
      return json(res, rD.ok ? 200 : 502, { dry, ...contaD, ...(dry && fotoD ? { foto: fotoD } : {}) });
    }

    // ---- 🚧 Bloqueios, chamada manual: ?tipo=bloqueios[&dry=1][&confirmar=1] ----
    // A mesma rodada da fase `bloqueios` do cron, na hora. Tem chaves de ticket e nomes: EXIGE o CRON_SECRET (503 sem a env). Sem dry=1 ENVIA os avisos e
    // grava `bloq_estado` → exige &confirmar=1. NÃO carimba o agendador.
    if (String(q.tipo || '') === 'bloqueios') {
      if (!segredo) return json(res, 503, { erro: 'CRON_SECRET não configurado — a rodada de bloqueios tem chaves de ticket e nomes e só roda com o segredo do cron (defina a env na Vercel).' });
      if (!dry && q.confirmar !== '1') return json(res, 400, { erro: 'Sem dry=1 esta chamada ENVIA os avisos de bloqueio e grava bloq_estado — repita com &confirmar=1, ou use &dry=1 para a prévia.' });
      const rB = await bqEscalaRoda({ cfg: await configCompartilhada(), hoje: spDate(new Date()), dry, painel: `https://${(req.headers && req.headers.host) || 'jirainsight.vercel.app'}` });
      return json(res, rB.ok ? 200 : 502, { dry, ...rB });
    }

    // ---- ⏰ Lembretes individuais, chamada manual: ?tipo=lembretes&qual=plano|fim|resumo[&dry=1][&confirmar=1][&agora=HH:MM] ----
    // A mesma rodada da fase `lembretes` do cron, na hora. Tem nomes e e-mails por pessoa: EXIGE o CRON_SECRET (503 sem a env). Sem dry=1 MARCA e ENVIA as
    // mensagens → exige &confirmar=1. `agora=HH:MM` (opcional) só troca o relógio da janela do lembrete (prévia fora de hora); o resto das regras vale.
    // NÃO carimba o agendador. A resposta traz só contagens (com dry=1, a mensagem de exemplo sem nome).
    if (String(q.tipo || '') === 'lembretes') {
      if (!segredo) return json(res, 503, { erro: 'CRON_SECRET não configurado — os lembretes têm nomes e e-mails por pessoa e só rodam com o segredo do cron (defina a env na Vercel).' });
      const qualL = String(q.qual || 'plano');
      if (!['plano', 'fim', 'resumo'].includes(qualL)) return json(res, 400, { erro: 'qual inválido — use plano, fim ou resumo.' });
      if (!dry && q.confirmar !== '1') return json(res, 400, { erro: 'Sem dry=1 esta chamada MARCA e ENVIA os lembretes (Teams + push) — repita com &confirmar=1, ou use &dry=1 para a prévia.' });
      const agoraQ = String(q.agora || '').trim();
      if (agoraQ && !/^([01]\d|2[0-3]):[0-5]\d$/.test(agoraQ)) return json(res, 400, { erro: 'agora inválido — use HH:MM.' });
      const agoraL = agoraQ || new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
      const roda = { plano: lembPlanoRoda, fim: lembFimRoda, resumo: lembResumoRoda }[qualL];
      const rL = await roda({ cfg: await configCompartilhada(), hoje: spDate(new Date()), agora: agoraL, sb: sbTeams(), dry, t0: Date.now(), painel: `https://${(req.headers && req.headers.host) || 'jirainsight.vercel.app'}` });
      return json(res, rL.erro ? 502 : 200, { dry, qual: qualL, ...rL });
    }

    // ---- 📘 Ajuda (documentação do Notion), chamada manual: ?tipo=ajuda[&dry=1][&confirmar=1][&forcar=1][&so=ti-14-007] ----
    // A mesma rodada da fase `ajuda` do cron, na hora, com orçamento de 50 s. EXIGE o CRON_SECRET (503 sem a env). Sem dry=1 GRAVA ajuda_indice/ajuda_p_* →
    // exige &confirmar=1. NÃO carimba o agendador. `forcar=1` reprocessa tudo; `so=` processa uma página só. Com dry=1 devolve `diag` (por página: estado,
    // seções, bytes, tipos ignorados, trechos mascarados) — é a prova contra a API real do Notion; a resposta nunca traz o texto das páginas.
    if (String(q.tipo || '') === 'ajuda') {
      if (!segredo) return json(res, 503, { erro: 'CRON_SECRET não configurado — a sincronização da ajuda só roda manualmente com o segredo do cron (defina a env na Vercel).' });
      if (!dry && q.confirmar !== '1') return json(res, 400, { erro: 'Sem dry=1 esta chamada GRAVA a documentação (ajuda_indice/ajuda_p_*) — repita com &confirmar=1, ou use &dry=1 para a prévia.' });
      const soA = String(q.so || '').trim().toLowerCase();
      if (soA && !fonteDeAjuda(soA)) return json(res, 400, { erro: 'so inválido — use o arq de uma fonte (ex.: ti-14-007).' });
      const sbA = sbTeams();
      if (!sbA) return json(res, 200, { ok: false, erro: 'Supabase não configurado (a documentação mora nele).' });
      const rA = await ajudaSincroniza({ sb: sbA, orcamentoMs: 50000, forcar: q.forcar === '1', dry, so: soA });
      return json(res, rA.ok || rA.semChave ? 200 : 502, { dry, ...rA });
    }

    // ---- 💵 Custo/h do Odoo, chamada manual: ?tipo=custos-odoo[&dry=1][&confirmar=1] ----
    // A mesma sincronização do cron (fase `custos`) e do botão ↻ da Controladoria, na hora. Tem o custo/h por pessoa: EXIGE o
    // CRON_SECRET (503 sem a env). Sem dry=1 GRAVA cfg.custosPessoa/cfg.custosOdoo → exige &confirmar=1. NÃO carimba o agendador.
    if (String(q.tipo || '') === 'custos-odoo') {
      if (!segredo) return json(res, 503, { erro: 'CRON_SECRET não configurado — a sincronização tem o custo/h por pessoa e só roda com o segredo do cron (defina a env na Vercel).' });
      if (!dry && q.confirmar !== '1') return json(res, 400, { erro: 'Sem dry=1 esta chamada GRAVA cfg.custosPessoa e cfg.custosOdoo — repita com &confirmar=1, ou use &dry=1 para a prévia.' });
      const sbC = sbTeams();
      if (!sbC) return json(res, 200, { ok: false, erro: 'Supabase não configurado (a config compartilhada mora nele).' });
      const rC = await sincronizaCustos({ sb: sbC, pessoas: await jiraUsuariosAtivos(), agora: new Date().toISOString(), dry });
      const { data: _cfgGravada, ...semData } = rC; void _cfgGravada;   // a config inteira não precisa voltar na resposta manual
      return json(res, rC.ok || rC.configurado === false ? 200 : 502, { dry, ...semData });
    }

    // ---- 🗺️→🎫 ROADMAP do app → Jira (JI), manutenção: POST ?tipo=roadmap-jira[&dry=1][&confirmar=1][&forcar=1] com { itens:[{id,s,t,d}] } ----
    // Chamada pela CI (job `jira` do roadmap-notion.yml); NÃO entra no ?cron=1. Regras e formato em api/_lib/roadmapJira.js. Escreve no Jira com a conta de
    // serviço: EXIGE o CRON_SECRET (503 sem a env), POST e — sem dry=1 — &confirmar=1. `forcar=1` libera o freio de saídas em massa (payload suspeito).
    // A resposta traz só contagens e ids R### — nunca título nem descrição.
    if (String(q.tipo || '') === 'roadmap-jira') {
      if (!segredo) return json(res, 503, { erro: 'CRON_SECRET não configurado — a sincronização escreve no Jira e só roda com o segredo do cron (defina a env na Vercel).' });
      if (req.method !== 'POST') return json(res, 405, { erro: 'Use POST com { itens: [{ id, s, t, d }] }.' });
      const vRJ = rjValidaCorpo(corpo);
      if (vRJ.erro) return json(res, 400, { erro: vRJ.erro });
      if (!dry && q.confirmar !== '1') return json(res, 400, { erro: 'Sem dry=1 esta chamada ESCREVE no Jira (histórias do roadmap) — repita com &confirmar=1, ou use &dry=1 para a prévia.' });
      let rRJ;
      try { rRJ = await rjSincroniza(vRJ.itens, { saidas: vRJ.saidas, criadas: vRJ.criadas, dry, forcar: q.forcar === '1', t0 }); }
      catch (e) { console.error('roadmap-jira: falha na sincronização:', e && e.message ? e.message : e); return json(res, 502, { ok: false, erro: 'Falha ao falar com o Jira — veja o log da função.' }); }
      const { ok: okRJ, ...restoRJ } = rRJ;
      // 🔔 R243: aviso no Teams (DM ao dono do roadmap) do que foi cancelado/reaberto/entregue, do freio e da criação em massa. Nunca lança e nunca muda o status.
      const aviso = await rjAvisa(rRJ, { dry, t0, hoje: spDate(new Date()), base: jiraBase(), ler: teamsEstado, gravar: gravaTeamsEstado, enviar: avisaTeamsDM,
        email: String(process.env.ROADMAP_AVISO_EMAIL || '').trim().toLowerCase() });
      if (rRJ.bloqueado) return json(res, 409, { ok: false, erro: rRJ.bloqueado === 'saidas'
        ? 'Saídas em massa do roadmap (entregue/cancelar) acima do limite — confira o payload; use &forcar=1 se for de propósito.'
        : 'Edições em massa (descrição/resumo) acima do limite — confira o payload; use &forcar=1 se for de propósito.', ...restoRJ, aviso });
      return json(res, okRJ ? 200 : 502, { ok: okRJ, ...restoRJ, aviso });
    }

    // O tique noturno da disciplina (?cron=1&so=disciplina) não envia nada ao Teams: não depende do webhook.
    const soDisciplina = q.cron === '1' && q.so === 'disciplina';
    if (soDisciplina && (dry || q.forcar === '1')) return json(res, 400, { erro: 'so=disciplina é só do agendador — para a prévia ou para refazer use ?tipo=disciplina.' });
    if (!webhook && !dry && !soDisciplina) return json(res, 200, { enviado: false, erro: 'TEAMS_WEBHOOK_URL não configurada.' });

    const cfg = await configCompartilhada();
    const extras = new Set(Object.keys(cfg.feriadosExtra || {}));
    const removidos = new Set(cfg.feriadosRemovidos || []);
    const hoje = spDate(new Date());
    const agora = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
    const rcfg = Object.assign({ ativo: false, freq: 'semanal', dia: 5, hora: '17:00' }, cfg.teamsResumo || {});
    const horaRank = /^\d{2}:\d{2}$/.test(String(cfg.teamsHora || '')) ? cfg.teamsHora : '08:00';
    const horaRes = /^\d{2}:\d{2}$/.test(String(rcfg.hora || '')) ? rcfg.hora : '17:00';

    // ---- Modo agendador (?cron=1): decide os DOIS envios pelos horários do painel ----
    if (q.cron === '1' && !dry && q.forcar !== '1') return await rodaTique(res, { origem: origemTique, noturno: soDisciplina }, async (fase, tique) => {
      const estado = await teamsEstado();                       // null = sem Supabase · false = ilegível
      tique.estado = estado;
      if (estado === ESTADO_ILEGIVEL) {
        // Sem saber o que já foi enviado, qualquer decisão repete envios e sobrescreve o estado:
        // o tique inteiro é pulado; o próximo (30 min) tenta de novo.
        return { enviado: false, motivo: 'teams_estado ilegível (Supabase indisponível) — tique pulado para não repetir envios; o próximo tenta de novo.' };
      }
      const semSupabase = (estado === null);
      const ult = (k) => (semSupabase ? undefined : String((estado || {})[k] || ''));
      const out = {};
      let t0 = Date.now(); let pesado = false;                  // orçamento do tique (os portões abaixo são de quando a função tinha 60 s; hoje são 300 s)
      const painel = APP_URL;                                    // o host do pedido do cron pode ser o endereço do deployment
      // 🧭 Disciplina do time (2026-11-16): ANTES do ranking (o cartão das 08:00 já acha a foto) e ANTES do teste de dia útil (o sábado/feriado
      // fotografa o último dia útil que terminou). No tique noturno (?so=disciplina) é só isto.
      out.disciplina = await fase('disciplina', () => faseDisciplina({ cfg, hoje, agora, estado, semSupabase, segredo, noturno: soDisciplina, t0 }));
      // 📘 Ajuda (2026-11-22): logo depois da foto, no tique noturno e no diurno (feriado e fim de semana também sincronizam).
      out.ajuda = await fase('ajuda', () => faseAjuda({ hoje, estado, semSupabase, t0, noturno: soDisciplina }));
      if (soDisciplina) return { disciplina: out.disciplina, ajuda: out.ajuda };
      if (!ehUtilBR(hoje, extras, removidos)) {
        return { enviado: false, motivo: `Hoje (${hoje}) não é dia útil.`, disciplina: out.disciplina, ajuda: out.ajuda };
      }

      // ⏰ Lembretes individuais (R210): depois do teste de dia útil, antes do ranking.
      out.lembretes = await fase('lembretes', () => faseLembretes({ cfg, hoje, agora, semSupabase, t0, painel }));
      t0 += out.lembretes.fim.esperouMs || 0;                    // esperar o Clockwork alcançar não é trabalho: não conta nos portões das fases seguintes

      const gr = gateHorario(horaRank, agora, hoje, ult('ultimoEnvio'));
      if (gr.pronto) {
        out.ranking = await fase('ranking', () => cartaoDoTique({ tipo: 'ranking', carimbo: { ultimoEnvio: hoje }, hoje, estado, webhook,
          monta: async () => { const m = await montaRanking(cfg, extras, removidos, hoje); return { cartao: m.cartao, stats: { dia: m.dia, ...m.stats } }; } }));
      } else out.ranking = { enviado: false, motivo: gr.motivo, hora: horaRank };

      const diaOk = rcfg.freq === 'diario' || diaSemana(hoje) === Number(rcfg.dia || 5);
      if (!rcfg.ativo) out.resumo = { enviado: false, motivo: 'desativado no painel' };
      else if (!diaOk) out.resumo = { enviado: false, motivo: `só ${rcfg.freq === 'diario' ? 'em dias úteis' : `no dia ${rcfg.dia} da semana`}` };
      else {
        const gs = gateHorario(horaRes, agora, hoje, ult('ultimoEnvioResumo'));
        if (gs.pronto) {
          try {
            out.resumo = await fase('resumo', () => cartaoDoTique({ tipo: 'resumo', carimbo: { ultimoEnvioResumo: hoje }, hoje, estado, webhook,
              monta: async () => {
                pesado = true;   // coletaAtividade + a chamada da IA consomem boa parte do tique (só quando há mesmo um cartão a montar)
                const m = await montaResumoIA(cfg, extras, removidos, hoje, rcfg.freq); return { cartao: m.cartao, stats: { de: m.de, ate: m.ate, ...m.stats } };
              } }));
          } catch (e) { out.resumo = { enviado: false, erro: String(e.message || e) }; }
        } else out.resumo = { enviado: false, motivo: gs.motivo, hora: horaRes };
      }
      // 🎯 Prioridades da semana (cfg.reuniao.envioTeams: {ativo, dias[], hora})
      const pcfg = Object.assign({ ativo: false, dias: [1], hora: '09:00' }, (cfg.reuniao || {}).envioTeams || {});
      const horaPrio = /^\d{2}:\d{2}$/.test(String(pcfg.hora || '')) ? pcfg.hora : '09:00';
      const diasPrio = (Array.isArray(pcfg.dias) ? pcfg.dias : [1]).map(Number);
      if (!pcfg.ativo) out.prioridades = { enviado: false, motivo: 'desativado no painel' };
      else if (!diasPrio.includes(diaSemana(hoje))) out.prioridades = { enviado: false, motivo: `só nos dias ${diasPrio.join(',')} da semana` };
      else {
        const gp = gateHorario(horaPrio, agora, hoje, ult('ultimoEnvioPrioridades'));
        if (gp.pronto) {
          try {
            out.prioridades = await fase('prioridades', () => cartaoDoTique({ tipo: 'prioridades', carimbo: { ultimoEnvioPrioridades: hoje }, hoje, estado, webhook,
              monta: () => montaPrioridades(cfg, hoje) }));
          } catch (e) { out.prioridades = { enviado: false, erro: String(e.message || e) }; }
        } else out.prioridades = { enviado: false, motivo: gp.motivo, hora: horaPrio };
      }
      // 📊 Relatório semanal de sexta (cfg.relSemanal: {ativo, dia, hora, parado}) — a foto no
      // primeiro tique ≥ hora no DIA DA FOTO (o último dia útil até o dia marcado: quinta quando a
      // sexta é feriado), o envio no tique seguinte. As duas chaves do teams_estado guardam a
      // SEGUNDA da semana; sem Supabase não há onde gravar a foto. Se mesmo assim uma semana ficou
      // sem foto (cron parado), o primeiro tique útil da semana seguinte recupera a que faltou.
      const scfg = Object.assign({}, REL_SEMANAL_PADRAO, cfg.relSemanal || {});
      const horaSem = /^\d{2}:\d{2}$/.test(String(scfg.hora || '')) ? scfg.hora : REL_SEMANAL_PADRAO.hora;
      const segSem = segundaDe(hoje);
      const diaFoto = diaFotoSemana(segSem, scfg.dia, cfg);
      const diaMarcado = addDias(segSem, Math.min(5, Math.max(1, Number(scfg.dia) || 5)) - 1);
      const fotoDe = ult('ultimaFotoSemanal'); const envioDe = ult('ultimoEnvioSemanal');
      // O que ficou pendente do envio desta semana: teams_estado.semanalDm = {semana, ids, n} (n = envios já feitos a esses gerentes) e cartoes.semanal = {sem, dia, n, status}.
      const pendDm = (estado && estado.semanalDm && typeof estado.semanalDm === 'object' && estado.semanalDm.semana === segSem) ? estado.semanalDm : null;
      const cSem = (cartoesDe(estado).semanal || {}).sem === segSem ? cartoesDe(estado).semanal : null;
      const pendSem = { cartao: !!cSem && !esgotado(cSem, hoje), dm: pendDm && Array.isArray(pendDm.ids) && (Number(pendDm.n) || 0) <= SEMANAL_REENVIOS_DM ? pendDm.ids : [] };
      // Carimba (semana enviada, nada pendente) ANTES do envio e devolve à lista só o que o Teams recusou. A função que morre no meio perde o aviso, nunca o repete.
      const enviaSemanal = async (so) => {
        const semCartao = semChave(cartoesDe(estado), 'semanal');
        const m = await fase('semanal', () => semanalEnvio({ cfg, seg: segSem, so,
          antes: () => marcaEnvio({ ultimoEnvioSemanal: segSem, semanalDm: null, ...(so && !so.cartao ? {} : { cartoes: semCartao }) }, estado) }));
        if (m.adiado) return { enviado: false, ...m };
        const patch = {};
        if (m.dmFalhas.length) patch.semanalDm = { semana: segSem, ids: m.dmFalhas, n: (so && pendDm ? Number(pendDm.n) || 0 : 0) + 1 };
        if (m.cartaoFalhou) patch.cartoes = { ...semCartao, semanal: { sem: segSem, dia: hoje, n: (cSem && cSem.dia === hoje ? Number(cSem.n) || 0 : 0) + 1, status: m.canal.status } };
        if (Object.keys(patch).length) await gravaTeamsEstado(patch, estado);
        const { dmFalhas, cartaoFalhou, marcar, gerentes, ...resto } = m; void cartaoFalhou; void marcar;
        const deNovo = [...(patch.cartoes && patch.cartoes.semanal.n < CARTAO_TENTATIVAS ? ['o cartão dos gestores'] : []), ...(dmFalhas.length && patch.semanalDm.n <= SEMANAL_REENVIOS_DM ? [`a mensagem direta de ${dmFalhas.length} gerente(s)`] : [])];
        return { enviado: !!m.entregue, ...resto, gerentes: soContagens(gerentes), dmFalhas: dmFalhas.length, ...(deNovo.length ? { proximo: `reenvio só do que faltou: ${deNovo.join(' e ')}` } : {}) };
      };
      const gastoMs = Date.now() - t0;
      if (!segredo) out.semanal = { enviado: false, motivo: 'CRON_SECRET não configurado (a foto tem dados por pessoa)' };
      else if (!scfg.ativo) out.semanal = { enviado: false, motivo: 'desativado no painel' };
      else if (semSupabase) out.semanal = { enviado: false, motivo: 'Supabase não configurado (a foto precisa dele)' };
      else if (pesado || gastoMs > 25000) out.semanal = { enviado: false, motivo: `adiado para o próximo tique: este já rodou ${pesado ? 'o resumo IA' : `${Math.round(gastoMs / 1000)} s`} (orçamento de 60 s)` };
      else {
        try {
          if (/^\d{4}-\d{2}-\d{2}$/.test(fotoDe) && fotoDe <= addDias(segSem, -14)) {
            // A semana passada ficou sem foto (cron parado, feriado na semana toda): recupera-a agora —
            // worklogs/criados/concluídos são os dela, abertos os de hoje — e fecha a série.
            const segRec = addDias(segSem, -7);
            const m = await fase('semanal', () => semanalFoto({ cfg, seg: segRec }));
            await gravaTeamsEstado({ ultimaFotoSemanal: segRec }, estado);
            out.semanal = { enviado: false, recuperada: true, ...m, motivo: `a semana de ${segRec} estava sem foto (última: ${fotoDe}) — recuperada agora; a desta semana sai em ${diaFoto || '(sem dia útil)'}` };
          } else if (fotoDe !== segSem) {
            if (!diaFoto) out.semanal = { enviado: false, motivo: 'semana sem dia útil' };
            else if (hoje !== diaFoto) out.semanal = { enviado: false, motivo: `só no dia ${scfg.dia} da semana${diaFoto === diaMarcado ? '' : ' — como ele é feriado, no último dia útil antes'} (${diaFoto})` };
            else {
              const gf = gateHorario(horaSem, agora, hoje, '');
              if (gf.pronto) {
                const m = await fase('semanal', () => semanalFoto({ cfg, seg: segSem }));
                await gravaTeamsEstado({ ultimaFotoSemanal: segSem }, estado);
                out.semanal = { enviado: false, ...m, proximo: 'envio no próximo tique do cron' };
              } else out.semanal = { enviado: false, motivo: gf.motivo, hora: horaSem };
            }
          } else if (envioDe !== segSem) {
            // Foto já tirada (pelo cron ou à mão): o envio respeita o dia e a hora marcados — uma foto
            // manual de segunda não pode virar cartão às 09:05 de sexta. Nos dias úteis SEGUINTES da
            // mesma semana (envio que falhou no dia da foto), sai no primeiro tique.
            const ge = hoje < diaFoto ? { pronto: false, motivo: `aguardando o dia da foto (${diaFoto}) às ${horaSem}` }
              : hoje === diaFoto ? gateHorario(horaSem, agora, hoje, '') : { pronto: true };
            if (ge.pronto) {
              out.semanal = await enviaSemanal(null);
            } else out.semanal = { enviado: false, motivo: ge.motivo, hora: horaSem };
          } else if (pendSem.cartao || pendSem.dm.length) {
            // Só o que COM CERTEZA não chegou: o cartão (até CARTAO_TENTATIVAS por dia) e as mensagens diretas (até SEMANAL_REENVIOS_DM), sem repetir a IA.
            out.semanal = await enviaSemanal(pendSem);
          } else out.semanal = { enviado: false, motivo: esgotado(cSem, hoje) ? `relatório da semana ${segSem}: ${motivoEsgotado(cSem)}` : `já enviado nesta semana (${segSem})` };
        } catch (e) { out.semanal = { enviado: false, erro: String(e && e.message ? e.message : e) }; }
      }
      // ⏳ Resumo semanal do Meu tempo (R103): depois do relatório de sexta, antes do que for mais pesado.
      out.resumoPessoal = await fase('resumoPessoal', () => faseResumoPessoal({ cfg, hoje, agora, estado, semSupabase, t0, pesado, painel }));
      // ⏰ Reunião sem ticket — alerta ao ORGANIZADOR no fim do dia (2026-10-27): uma vez por dia útil, a partir de
      // AGENDA_ALERTA_HORA. A janela vai do fim da varredura anterior (teams_estado.agendaAlertaAte, até 3 dias
      // atrás) até agora — a reunião das 18h30 de ontem entra na varredura de hoje. Só contagens na resposta do cron
      // (os títulos das reuniões ficam no Inbox de cada organizador).
      const horaAl = /^\d{2}:\d{2}$/.test(String(process.env.AGENDA_ALERTA_HORA || '')) ? process.env.AGENDA_ALERTA_HORA : '18:00';
      const gastoAl = Date.now() - t0;
      if (semSupabase) out.agendaAlerta = { enviado: false, motivo: 'Supabase não configurado (a trava e o Inbox do alerta moram nele)' };
      else if (pesado || gastoAl > 30000) out.agendaAlerta = { enviado: false, motivo: `adiado para o próximo tique (este já rodou ${Math.round(gastoAl / 1000)} s)` };
      else {
        const ga = gateHorario(horaAl, agora, hoje, ult('ultimoAlertaAgenda'));
        if (!ga.pronto) out.agendaAlerta = { enviado: false, motivo: ga.motivo, hora: horaAl };
        else {
          try {
            const ate = `${hoje}T${agora}`;
            const antes = String(ult('agendaAlertaAte') || '');
            const limite = `${addDias(hoje, -5)}T00:00`;   // teto (emenda de feriado): a janela começa no limite, não em hoje 00:00
            const desde = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(antes) && antes < ate ? (antes > limite ? antes : limite) : `${hoje}T00:00`;
            const r = await fase('agendaAlerta', async () => alertaFimDoDia({ desde, ate, ativos: await jiraUsuariosAtivos(), cfg, dm: dmAlertaReunioes, dry: false, painel }));
            // Leitura do Graph que falhou de passagem (429/5xx) ou gravação que falhou: NÃO carimba — o próximo tique refaz a
            // mesma janela (o Inbox não duplica e a mensagem do Teams só vai para quem ganhou alerta novo).
            const completo = !r.motivo && !r.erroGravar && !r.erroLeitura;
            if (completo) await gravaTeamsEstado({ ultimoAlertaAgenda: hoje, agendaAlertaAte: ate }, estado);
            const { detalhe, dm: dmAl, erroLeitura, ...conta } = r;
            out.agendaAlerta = { enviado: completo, desde, ate, ...conta, dm: soContagens(dmAl), ...(erroLeitura ? { erroLeitura: String(erroLeitura).replace(/ em \S+$/, '') } : {}) };
          } catch (e) { out.agendaAlerta = { enviado: false, erro: String(e && e.message ? e.message : e).slice(0, 200) }; }
        }
      }
      // 🚧 Bloqueios (2026-11-19): 1× por dia útil, no 1º tique ≥ BQ_ESCALA_HORA — lembretes do prazo e escalonamento ao gerente. Só CONTAGENS na resposta.
      // O cursor só avança quando a leitura do Jira e a gravação do estado deram certo (falha → o próximo tique refaz; o estado evita mensagem repetida).
      const gastoBq = Date.now() - t0;
      if (semSupabase) out.bloqueios = { feito: false, motivo: 'Supabase não configurado (o estado do escalonamento mora nele)' };
      else if (pesado || gastoBq > 30000) out.bloqueios = { feito: false, motivo: `adiado para o próximo tique (este já rodou ${pesado ? 'o resumo IA' : `${Math.round(gastoBq / 1000)} s`})` };
      else {
        const gb = gateHorario(BQ_ESCALA_HORA, agora, hoje, ult('ultimaEscalaBloq'));
        if (!gb.pronto) out.bloqueios = { feito: false, motivo: gb.motivo, hora: BQ_ESCALA_HORA };
        else {
          try {
            const rb = await fase('bloqueios', () => bqEscalaRoda({ cfg, hoje, dry: false, painel }));
            if (rb.ok) await gravaTeamsEstado({ ultimaEscalaBloq: hoje }, estado);
            out.bloqueios = { feito: !!rb.ok, abertos: rb.abertos, vencidos: rb.vencidos, lembrados: rb.lembrados, escalados: rb.escalados, destinatarios: rb.destinatarios, falhas: rb.falhas, ...(rb.semResposta ? { semResposta: rb.semResposta } : {}), ...(rb.aviso ? { aviso: rb.aviso } : {}),
              ...(rb.semCanal ? { semCanal: true } : {}), ...(rb.ok ? {} : { erro: String(rb.erro || '').slice(0, 200) }) };
          } catch (e) { out.bloqueios = { feito: false, erro: String(e && e.message ? e.message : e).slice(0, 200) }; }
        }
      }
      // 📸 Fotos da Rentabilidade (2026-11-02): no 1º tique ≥ RENTAB_FOTO_HORA de cada dia útil, fotografa os dias que faltam até ONTEM (a partir do dia
      // seguinte a teams_estado.ultimaFotoRentab; sem cursor, os últimos 7) — sábado, domingo, feriado e cron parado entram no lote da segunda/pós-feriado,
      // no máximo 10 por tique (o resto vem nos tiques seguintes: com o cursor atrás de ontem o gate libera de novo). Uma leitura do Clockwork por tique.
      // O cursor só avança quando o lote inteiro foi lido e gravado (sem `erro`): falha passageira do Clockwork/Supabase refaz os mesmos dias depois.
      const gastoRp = Date.now() - t0;
      if (!segredo) out.rentab = { feito: false, motivo: 'CRON_SECRET não configurado (a foto tem custo e R$)' };
      else if (semSupabase) out.rentab = { feito: false, motivo: 'Supabase não configurado (as fotos precisam dele)' };
      else if (pesado || gastoRp > 30000) out.rentab = { feito: false, motivo: `adiado para o próximo tique (este já rodou ${pesado ? 'o resumo IA' : `${Math.round(gastoRp / 1000)} s`})` };
      else {
        const ontem = addDias(hoje, -1);
        const ultRp = ult('ultimaFotoRentab');
        const temCursor = /^\d{4}-\d{2}-\d{2}$/.test(ultRp);
        const emDia = temCursor && ultRp >= ontem;
        const gfr = gateHorario(RENTAB_FOTO_HORA, agora, hoje, emDia ? hoje : '');
        if (!gfr.pronto) out.rentab = { feito: false, motivo: emDia ? `em dia (última foto: ${ultRp})` : gfr.motivo, hora: RENTAB_FOTO_HORA };
        else {
          try {
            const de = temCursor ? addDias(ultRp, 1) : addDias(hoje, -7);
            const r = await fase('rentab', () => rentabFotos({ cfg, de, ate: ontem, max: RPFOTO_DIAS_MAX }));
            if (!r.erro && r.ate) await gravaTeamsEstado({ ultimaFotoRentab: r.ate }, estado);
            const { amostra, ...conta } = r;
            out.rentab = { feito: !r.erro, ...conta, ...(r.restam ? { proximo: `mais ${r.restam} dia(s) no próximo tique` } : {}) };
          } catch (e) { out.rentab = { feito: false, erro: String(e && e.message ? e.message : e).slice(0, 200) }; }
        }
      }
      // 💵 Custo/h do Odoo (2026-11-06): 1× por dia útil, no 1º tique ≥ CUSTOS_ODOO_HORA, sincroniza hr.employee → cfg.custosPessoa
      // (+ a foto cfg.custosOdoo) pela mesma `sincronizaCustos` do botão ↻ da Controladoria. Só CONTAGENS na resposta (nada de R$ por
      // pessoa no log do cron). Falha não carimba: o próximo tique refaz. Não precisa do CRON_SECRET: o valor vai para a config
      // compartilhada, que já é do time (o gate comum do endpoint continua valendo).
      const gastoCu = Date.now() - t0;
      if (!odooEnv()) out.custos = { feito: false, motivo: 'Odoo não configurado (ODOO_URL/ODOO_DB/ODOO_LOGIN/ODOO_API_KEY)' };
      else if (semSupabase) out.custos = { feito: false, motivo: 'Supabase não configurado (a config compartilhada mora nele)' };
      else if (pesado || gastoCu > 35000) out.custos = { feito: false, motivo: `adiado para o próximo tique (este já rodou ${pesado ? 'o resumo IA' : `${Math.round(gastoCu / 1000)} s`})` };
      else {
        const gcu = gateHorario(CUSTOS_ODOO_HORA, agora, hoje, ult('ultimaSincCustos'));
        if (!gcu.pronto) out.custos = { feito: false, motivo: gcu.motivo, hora: CUSTOS_ODOO_HORA };
        else {
          try {
            const r = await fase('custos', async () => sincronizaCustos({ sb: sbTeams(), pessoas: await jiraUsuariosAtivos(), agora: new Date().toISOString() }));
            if (r.ok) await gravaTeamsEstado({ ultimaSincCustos: hoje }, estado);
            out.custos = r.ok
              ? { feito: true, mudou: !!r.mudou, funcionarios: r.funcionarios, casados: r.casados, aplicados: r.aplicados, excecoes: (r.excecoes || []).length, semPar: (r.semPar || []).length, semCusto: (r.semCusto || []).length }
              : { feito: false, erro: String(r.erro || '').slice(0, 200) };
          } catch (e) { out.custos = { feito: false, erro: String(e && e.message ? e.message : e).slice(0, 200) }; }
        }
      }
      // 📊 Fotos de KPI (2026-11-07): depois dos custos do Odoo (o custo/h do dia já veio). No 1º tique ≥ KPI_HORA de cada dia útil refaz a semana e
      // o mês CORRENTES (UMA leitura do Clockwork) e, nos tiques seguintes do mesmo dia, os períodos FECHADOS que faltam (ou que só têm a foto
      // parcial), no máximo KPI_MAX_TIQUE por tique — corrente → semanas → meses. O cursor ultimaFotoKpi só avança quando a semana E o mês
      // correntes gravaram; enquanto houver pendência o gate libera de novo. Só CONTAGENS e chaves na resposta (R$ por pessoa fica no Supabase).
      const gastoKp = Date.now() - t0;
      if (!segredo) out.kpis = { feito: false, motivo: 'CRON_SECRET não configurado (a foto tem receita e custo por pessoa)' };
      else if (semSupabase) out.kpis = { feito: false, motivo: 'Supabase não configurado (as fotos precisam dele)' };
      else if (pesado || gastoKp > 30000) out.kpis = { feito: false, motivo: `adiado para o próximo tique (este já rodou ${pesado ? 'o resumo IA' : `${Math.round(gastoKp / 1000)} s`})` };
      else {
        const gk = gateHorario(KPI_HORA, agora, hoje, '');
        if (!gk.pronto) out.kpis = { feito: false, motivo: gk.motivo, hora: KPI_HORA };
        else {
          try {
            const ultKp = ult('ultimaFotoKpi'); const correnteFeita = ultKp === hoje;
            const ex = await leIdsKpi();
            const pend = kpisPendentes({ hoje, existentes: ex });
            if (correnteFeita && !pend.total) out.kpis = { feito: false, motivo: `em dia (última foto: ${ultKp})`, hora: KPI_HORA };
            else {
              const r = await fase('kpis', () => fotosKpi({ cfg, corrente: !correnteFeita, max: KPI_MAX_TIQUE, existentes: ex, orcamentoMs: Math.max(5000, 45000 - gastoKp) }));
              if (r.correnteOk) await gravaTeamsEstado({ ultimaFotoKpi: hoje }, estado);
              out.kpis = {
                feito: !!r.feitas.length && !r.falhas.length, corrente: !!r.correnteOk, fotos: r.feitas.length,
                semanas: r.feitas.filter((f) => f.gran === 'sem').map((f) => f.chave), meses: r.feitas.filter((f) => f.gran === 'mes').map((f) => f.chave),
                falhas: r.falhas, restam: r.restam, truncado: r.truncado,
                ...(r.orcamento ? { orcamento: r.orcamento } : {}), ...(r.erro ? { erro: r.erro } : {}),
                ...(r.restam ? { proximo: `mais ${r.restam} período(s) fechado(s) nos próximos tiques` } : {}),
              };
            }
          } catch (e) { out.kpis = { feito: false, erro: String(e && e.message ? e.message : e).slice(0, 200) }; }
        }
      }
      return out;
    });

    // ---- Chamada manual: ?tipo=agenda-alerta[&dry=1][&desde=AAAA-MM-DDTHH:MM&ate=…] — ⏰ a varredura de fim do dia
    // na hora, sem carimbar o agendador. Tem os títulos das reuniões de cada organizador: só com o CRON_SECRET.
    if (String(q.tipo || '') === 'agenda-alerta') {
      if (!segredo) return json(res, 503, { erro: 'CRON_SECRET não configurado — o alerta tem dados por pessoa e só roda com o segredo do cron (defina a env na Vercel).' });
      const reDH = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
      const ate = reDH.test(String(q.ate || '')) ? q.ate : `${hoje}T${agora}`;
      const desde = reDH.test(String(q.desde || '')) ? q.desde : `${hoje}T00:00`;
      const r = await alertaFimDoDia({ desde, ate, ativos: await jiraUsuariosAtivos(), cfg, dm: dmAlertaReunioes, dry,
        painel: `https://${(req.headers && req.headers.host) || 'jirainsight.vercel.app'}` });
      return json(res, 200, { dry, desde, ate, ...r });
    }

    // ---- Chamada manual: ?tipo=prioridades (com ?dry=1) ----
    if (String(q.tipo || '') === 'prioridades') {
      const m = await montaPrioridades(cfg, hoje);
      if (dry) return json(res, 200, { enviado: false, dry: true, ...m.stats, cartao: m.cartao });
      const env = await enviaCartao(webhook, m.cartao);
      return json(res, 200, { enviado: env.ok, status: env.status, ...m.stats, ...(env.ok ? {} : { erro: env.erro }) });
    }

    // ---- Chamada manual: ?tipo=resumo (com ?dry=1) ou o ranking (padrão) ----
    if (String(q.tipo || '') === 'resumo') {
      const m = await montaResumoIA(cfg, extras, removidos, hoje, q.freq === 'diario' ? 'diario' : rcfg.freq);
      if (dry) return json(res, 200, { enviado: false, dry: true, de: m.de, ate: m.ate, cartao: m.cartao });
      const env = await enviaCartao(webhook, m.cartao);
      return json(res, 200, { enviado: env.ok, de: m.de, ate: m.ate, status: env.status, ...m.stats, ...(env.ok ? {} : { erro: env.erro }) });
    }

    // O cron roda seg–sex; ainda assim, pula feriados (a menos que ?forcar=1).
    if (!ehUtilBR(hoje, extras, removidos) && q.forcar !== '1' && !dry) {
      return json(res, 200, { enviado: false, motivo: `Hoje (${hoje}) não é dia útil.` });
    }
    const m = await montaRanking(cfg, extras, removidos, hoje);
    if (dry) return json(res, 200, { enviado: false, dry: true, dia: m.dia, disciplina: m.stats.disciplina, cartao: m.cartao });
    const env = await enviaCartao(webhook, m.cartao);
    return json(res, 200, { enviado: env.ok, dia: m.dia, status: env.status, ...m.stats, ...(env.ok ? {} : { erro: env.erro }) });
  } catch (err) {
    return json(res, 500, { erro: String(err && err.message ? err.message : err) });
  }
}
