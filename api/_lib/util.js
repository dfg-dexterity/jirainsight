// Utilitários compartilhados pelas funções serverless.
// Sem dependências externas: usa fetch global (Node >= 18). Os pedidos ao Jira e ao Clockwork passam pela api/_lib/rede.js
// (prazo por chamada, 429/Retry-After e orçamento da rota).
import { pedeJson, emVoo, emParalelo, fila, lerEnv } from './rede.js';

// ---------------------------------------------------------------------------
// Cache simples em memória (best-effort por instância "quente" do serverless).
// Para cache compartilhado e durável, trocar por Vercel KV (ver README).
// ---------------------------------------------------------------------------
const _cache = new Map();
const TTL_MIN = Number(process.env.CACHE_TTL_MIN || 20);

export function cacheGet(key) {
  const hit = _cache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.exp) {
    _cache.delete(key);
    return null;
  }
  return hit.val;
}

// Entradas vencidas só saíam quando relidas: janelas custom (payloads de MB) ficavam na
// memória da instância até ela morrer. Varre de vez em quando, ao gravar.
function varreCache() {
  if (_cache.size < 150) return;
  const agora = Date.now();
  for (const [k, v] of _cache) if (v.exp < agora) _cache.delete(k);
}

// `emMs` (opcional): o instante a registrar como "criado em" — as rotas de leitura passam o INÍCIO do pedido, para uma leitura
// longa não parecer mais nova que uma escrita que aconteceu enquanto ela rodava (api/_lib/marcas.js). Sem ele: agora.
export function cacheSet(key, val, emMs) {
  varreCache();
  const agora = Date.now();
  _cache.set(key, { val, exp: agora + TTL_MIN * 60 * 1000, em: Number(emMs) || agora });
  return val;
}

// Variante com TTL próprio (minutos) — para dados que precisam ficar mais frescos.
export function cacheSetTTL(key, val, minutos, emMs) {
  varreCache();
  const agora = Date.now();
  _cache.set(key, { val, exp: agora + minutos * 60 * 1000, em: Number(emMs) || agora });
  return val;
}

// Como o cacheGet, mas devolve também QUANDO a entrada foi criada: { v, em } (ou null). cacheGet/cacheSetTTL não mudam.
export function cacheGetMeta(key) {
  const hit = _cache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.exp) { _cache.delete(key); return null; }
  return { v: hit.val, em: hit.em || 0 };
}

// Remove do cache desta instância as chaves que começam com o prefixo.
// Best-effort: instâncias "frias" não compartilham cache, mas na prática o
// usuário que acabou de apontar tende a bater na mesma instância quente.
export function cacheClear(prefix) {
  [..._cache.keys()].forEach((k) => { if (k.startsWith(prefix)) _cache.delete(k); });
}

// ---------------------------------------------------------------------------
// Datas no fuso America/Sao_Paulo (Brasil sem horário de verão = -03:00 fixo).
// ---------------------------------------------------------------------------
function spDateStr(date) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(date);
}

// Meio-dia (12:00) no fuso de São Paulo para uma data 'YYYY-MM-DD'. Usado para
// aritmética de dias e dia-da-semana sem risco de virada por fuso (SP = -03:00 fixo).
function spNoon(dateStr) {
  return new Date(`${dateStr}T12:00:00-03:00`);
}
function addDays(dateStr, n) {
  const t = spNoon(dateStr);
  t.setUTCDate(t.getUTCDate() + n);
  return spDateStr(t);
}
function weekdaySP(dateStr) {
  return spNoon(dateStr).getUTCDay(); // 0=domingo … 6=sábado
}
function primeiroDiaMes(dateStr) {
  return `${dateStr.slice(0, 8)}01`;
}

// Janelas suportadas. Além das três originais (hoje/7d/30d), agora há recortes
// por semana e por mês (atual e anterior) — ver normalizaJanela.
const JANELAS = new Set([
  'hoje', 'ontem', '7d', '30d',
  'estaSemana', 'semanaPassada', 'esteMes', 'mesPassado',
  'esteAno', 'anoPassado',
]);

export function normalizaJanela(j) {
  return JANELAS.has(j) ? j : '7d';
}

// Resolve o intervalo [startDate, endDate] (datas YYYY-MM-DD no fuso de SP) para
// a janela pedida. Semana começa na segunda-feira.
export function rangeFor(janela) {
  const now = new Date();
  const hoje = spDateStr(now);
  let startDate;
  let endDate;

  switch (janela) {
    case 'hoje':
      startDate = hoje; endDate = hoje; break;
    case 'ontem':
      startDate = addDays(hoje, -1); endDate = startDate; break;
    case '30d':
      startDate = addDays(hoje, -29); endDate = hoje; break;
    case 'estaSemana': {
      const off = (weekdaySP(hoje) + 6) % 7;       // segunda = 0
      startDate = addDays(hoje, -off); endDate = hoje; break;
    }
    case 'semanaPassada': {
      const off = (weekdaySP(hoje) + 6) % 7;
      const segAtual = addDays(hoje, -off);
      startDate = addDays(segAtual, -7);            // segunda anterior
      endDate = addDays(segAtual, -1);              // domingo anterior
      break;
    }
    case 'esteMes':
      startDate = primeiroDiaMes(hoje); endDate = hoje; break;
    case 'mesPassado': {
      endDate = addDays(primeiroDiaMes(hoje), -1);  // último dia do mês anterior
      startDate = primeiroDiaMes(endDate);
      break;
    }
    case 'esteAno':
      startDate = `${hoje.slice(0, 4)}-01-01`; endDate = hoje; break;
    case 'anoPassado': {
      const y = Number(hoje.slice(0, 4)) - 1;
      startDate = `${y}-01-01`; endDate = `${y}-12-31`; break;
    }
    case '7d':
    default:
      startDate = addDays(hoje, -6); endDate = hoje; break;
  }

  return {
    janela,
    startDate,                                   // YYYY-MM-DD (limite inferior)
    endDate,                                      // YYYY-MM-DD (limite superior, inclusivo)
    startISO: `${startDate}T00:00:00-03:00`,      // limite inferior para filtrar eventos
    endISO: `${endDate}T23:59:59-03:00`,          // limite superior para filtrar eventos
    geradoEm: now.toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Jira Cloud REST API v3
// ---------------------------------------------------------------------------
export function jiraBase() {
  const base = (process.env.JIRA_BASE_URL || '').replace(/\/+$/, '');
  if (!base) throw new Error('JIRA_BASE_URL não configurada');
  return base;
}

export function jiraAuthHeader() {
  const email = process.env.JIRA_EMAIL;
  const token = process.env.JIRA_API_TOKEN;
  if (!email || !token) throw new Error('JIRA_EMAIL / JIRA_API_TOKEN não configurados');
  return 'Basic ' + Buffer.from(`${email}:${token}`).toString('base64');
}

// Busca de issues via endpoint atual /rest/api/3/search/jql (o antigo /search foi
// removido em 2025). Paginação por nextPageToken. Retorna todas as issues.
// `porPagina(issues, pagina)` (opcional; pagina = 1, 2, 3…): recebe cada página e NADA é acumulado — volta `issues: []` e `total`
// (quantas passaram). `ctl` (opcional) = orçamento e medidor da rota (api/_lib/rede.js).
export async function jiraSearchAll({ jql, fields, expand, maxPages = 60, pageSize = 100, porPagina, ctl }) {
  const url = `${jiraBase()}/rest/api/3/search/jql`;
  const headers = {
    Authorization: jiraAuthHeader(),
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  let nextPageToken;
  let pages = 0;
  let total = 0;
  const out = [];
  do {
    const body = { jql, maxResults: pageSize };
    if (fields) body.fields = fields;
    if (expand) body.expand = expand;
    if (nextPageToken) body.nextPageToken = nextPageToken;

    const r = await pedeJson(url, { method: 'POST', headers, body: JSON.stringify(body) }, { origem: 'Jira', prazoMs: lerEnv('JIRA_PRAZO_MS', 25000), ctl });
    if (!r.ok) throw new Error(`Jira ${r.status}: ${r.texto.slice(0, 400)}`);
    const data = r.dados;
    const issues = data.issues || [];
    pages += 1;
    total += issues.length;
    if (porPagina) await porPagina(issues, pages); else issues.forEach((i) => out.push(i));
    nextPageToken = data.isLast ? undefined : data.nextPageToken;
  } while (nextPageToken && pages < maxPages);

  return { issues: out, pages, truncado: !!nextPageToken, ...(porPagina ? { total } : {}) };
}

// Campos customizados do Jira usados na aba AMS (IDs estáveis por instância; podem
// ser sobrescritos por env, separados por vírgula). "Produto" e "Processo" têm DUAS
// variantes na instância da Dexterity — usamos a primeira preenchida.
const CAMPOS_AMS = {
  chamadoCliente: (process.env.JIRA_CF_CHAMADO_CLIENTE || 'customfield_10270').split(',').map((s) => s.trim()).filter(Boolean),
  causaRaiz: (process.env.JIRA_CF_CAUSA_RAIZ || 'customfield_10759').split(',').map((s) => s.trim()).filter(Boolean),
  produto: (process.env.JIRA_CF_PRODUTO || 'customfield_10766,customfield_10760').split(',').map((s) => s.trim()).filter(Boolean),
  processo: (process.env.JIRA_CF_PROCESSO || 'customfield_10765,customfield_10761').split(',').map((s) => s.trim()).filter(Boolean),
};
const CAMPOS_AMS_IDS = [...new Set([].concat(...Object.values(CAMPOS_AMS)))];

// Converte o valor de um campo do Jira para texto: trata string/número, opção única
// ({value}), multi-seleção ([{value}, …]) e objetos com name/displayName.
function valorCampoJira(v) {
  if (v == null) return '';
  if (Array.isArray(v)) return v.map(valorCampoJira).filter(Boolean).join(', ');
  if (typeof v === 'object') return String(v.value || v.name || v.displayName || '');
  return String(v);
}
// Primeiro dos campos candidatos que estiver preenchido (resolve as duplicatas).
function primeiroCampo(f, ids) {
  for (const id of ids) { const s = valorCampoJira(f[id]).trim(); if (s) return s; }
  return '';
}

// Resolve metadados (projeto, tipo + campos AMS) para uma lista de IDs de issue.
// Usado pela função de tempo para enriquecer os worklogs do Clockwork.
// 🧩 TICKET PRINCIPAL (pedido de 2026-10-06, apuração do AMS "por ticket pai"): uma SUB-TAREFA (issuetype.subtask,
// hierarchyLevel −1) leva `paiKey` = a chave do ticket principal, e o pai é resolvido no 2º nível com resumo, tipo
// (+ descrição, para o faturável) e os campos AMS — mesmo que o pai não tenha apontamento próprio no período.
// `extras.pais` (opcional) recebe esse mapa por chave: { resumo, tipo, tipoDesc, chamadoCliente, causaRaiz, produto, processo }.
// `opts.ctl` (opcional) = orçamento e medidor da rota.
export async function jiraResolveIssues(ids, extras, opts) {
  const destino = (extras && typeof extras === 'object') ? (extras.pais = extras.pais || {}) : {};
  const r = resolvedorIssues(opts && opts.ctl);
  r.add(ids);
  const { mapa, pais } = await r.fim();
  Object.assign(destino, pais);
  return mapa;
}

// Teto de buscas em lote por INSTÂNCIA (JIRA_PARALELO_TOTAL; vazio ou 0 = sem teto). Lido na hora: mudou o número, nasce outra fila.
let _filaJira = null;
export function filaJira() {
  const n = lerEnv('JIRA_PARALELO_TOTAL', 0);
  if (!n) return undefined;
  if (!_filaJira || _filaJira.n !== n) _filaJira = { n, fila: fila(n) };
  return _filaJira.fila;
}

// Um lote (até 100 ids ou chaves). O Jira pode devolver páginas menores que 100: lê até o fim, e o que ainda vier cortado é ERRO —
// ticket faltando viraria projeto "—" em silêncio. Com páginas cheias os pedidos são os mesmos.
const LOTE_PAGINAS_MAX = 10;
async function buscaLote(campo, lote, fields, ctl) {
  const r = await jiraSearchAll({ jql: `${campo} in (${lote.join(',')})`, fields, pageSize: 100, maxPages: LOTE_PAGINAS_MAX, ctl });
  if (r.truncado) throw new Error(`Jira: a busca de ${lote.length} tickets voltou incompleta (${r.issues.length} em ${r.pages} páginas).`);
  return r;
}

// O resolvedor por trás do jiraResolveIssues: recebe os ids AOS POUCOS (as páginas do Clockwork) e busca enquanto o resto chega.
//   add(ids, { fecha }) — tira os repetidos na ordem de chegada; sai um lote a cada 100 ids novos, até JIRA_PARALELO por vez. O lote
//                         incompleto só sai com fecha:true (provável última página) ou no fim().
//   fim()               — espera os lotes, resolve o 2º nível (pais) e devolve { mapa, pais }. Um lote que falhou rejeita tudo aqui.
//   desiste()           — a leitura falhou em outro lugar: não começa lote novo.
function resolvedorIssues(ctl) {
  const limite = lerEnv('JIRA_PARALELO', 6);
  const vez = fila(limite); const comum = filaJira();
  const vistos = new Set(); let espera = []; const lotes = []; let parou = false;
  const despacha = () => {
    const lote = espera.slice(0, 100); espera = espera.slice(100);
    const busca = async () => (parou ? { issues: [] } : buscaLote('id', lote, ['project', 'issuetype', 'summary', 'parent', ...CAMPOS_AMS_IDS], ctl));
    const p = vez.roda(() => (comum ? comum.roda(busca) : busca()));
    p.catch(() => { parou = true; });   // tratado já na criação: ninguém espera por ele antes do fim()
    lotes.push(p);
  };
  return {
    add(ids, o) {
      for (const x of ids) { const id = String(x || ''); if (id && !vistos.has(id)) { vistos.add(id); espera.push(id); } }
      while (espera.length >= 100) despacha();
      if (o && o.fecha && espera.length) despacha();
    },
    async fim() {
      if (espera.length) despacha();
      return montaResolvidos(await Promise.all(lotes), { limite, comum, ctl });
    },
    desiste() { parou = true; },
  };
}

// Resultados dos lotes (na ordem em que saíram) → { mapa por id, pais por chave }, com a busca do 2º nível.
async function montaResolvidos(resultados, { limite, comum, ctl }) {
  const mapa = {}; const pais = {};
  const paiNaoEpico = {};   // issueId -> key do pai (história) p/ resolver o épico num 2º nível
  for (const { issues } of resultados) {
    for (const it of issues) {
      const f = it.fields || {};
      const proj = f.project || {};
      const id = String(it.id);
      mapa[id] = {
        projetoKey: proj.key || '—',
        projetoNome: proj.name || '—',
        categoria: (proj.projectCategory && proj.projectCategory.name) || 'Sem categoria',
        tipo: (f.issuetype && f.issuetype.name) || '—',
        tipoDesc: (f.issuetype && f.issuetype.description) || '',
        issueKey: it.key || '',
        resumo: f.summary || '',
        epicoKey: '',
        paiKey: '',
        chamadoCliente: primeiroCampo(f, CAMPOS_AMS.chamadoCliente),
        causaRaiz: primeiroCampo(f, CAMPOS_AMS.causaRaiz),
        produto: primeiroCampo(f, CAMPOS_AMS.produto),
        processo: primeiroCampo(f, CAMPOS_AMS.processo),
      };
      // Épico da issue (hierarchyLevel 1 = épico): a própria issue, o pai direto, ou
      // — se o pai for uma história — o pai-da-história (resolvido num 2º lote).
      const nivel = f.issuetype && f.issuetype.hierarchyLevel;
      const par = f.parent;
      const parNivel = par && par.fields && par.fields.issuetype && par.fields.issuetype.hierarchyLevel;
      if (nivel === 1) mapa[id].epicoKey = it.key || '';
      else if (par && par.key && parNivel === 1) mapa[id].epicoKey = par.key;
      else if (par && par.key) paiNaoEpico[id] = par.key;
      // 🧩 sub-tarefa: o ticket principal é o pai direto (resolvido com os dados dele no 2º nível)
      const ehSub = !!(f.issuetype && (f.issuetype.subtask === true || nivel === -1));
      if (ehSub && par && par.key) { mapa[id].paiKey = par.key; paiNaoEpico[id] = par.key; }
    }
  }
  // 2º nível: para issues cujo pai é uma história, o épico é o pai dessa história — e, para as sub-tarefas,
  // o ticket principal com resumo, tipo e campos AMS (a apuração do AMS consolida por ele).
  const paisKeys = [...new Set(Object.values(paiNaoEpico))];
  if (paisKeys.length) {
    const epicoDoPai = {};
    const lotesPai = [];
    for (let i = 0; i < paisKeys.length; i += 100) lotesPai.push(paisKeys.slice(i, i + 100));
    const rs = await emParalelo(lotesPai, limite, (lote) => buscaLote('key', lote, ['parent', 'summary', 'issuetype', ...CAMPOS_AMS_IDS], ctl), { fila: comum });
    for (const { issues } of rs) {
      for (const it of issues) {
        const fp = it.fields || {}; const par = fp.parent; epicoDoPai[it.key] = (par && par.key) || '';
        const nivelP = fp.issuetype && fp.issuetype.hierarchyLevel;
        pais[it.key] = { resumo: fp.summary || '', tipo: (fp.issuetype && fp.issuetype.name) || '—', tipoDesc: (fp.issuetype && fp.issuetype.description) || '',
          epicoKey: nivelP === 1 ? it.key : ((par && par.key) || ''),
          chamadoCliente: primeiroCampo(fp, CAMPOS_AMS.chamadoCliente), causaRaiz: primeiroCampo(fp, CAMPOS_AMS.causaRaiz), produto: primeiroCampo(fp, CAMPOS_AMS.produto), processo: primeiroCampo(fp, CAMPOS_AMS.processo) };
      }
    }
    for (const [id, paiKey] of Object.entries(paiNaoEpico)) { if (mapa[id]) mapa[id].epicoKey = epicoDoPai[paiKey] || ''; }
  }
  return { mapa, pais };
}

// Lista os usuários HUMANOS e ATIVOS do Jira (accountType "atlassian" e active=true).
// Isso exclui automaticamente apps/integrações (accountType "app", ex.: "Microsoft 365
// for Jira", "Automation for Jira") e clientes do JSM (accountType "customer").
// Serve de "elenco" para o ranking/timesheet: quem está ativo no Jira aparece mesmo
// sem ter apontado horas no período (assim ninguém some por não ter lançado nada).
// Pessoas do Jira em DUAS listas: `ativos` (o elenco do time) e `inativos` (quem saiu — só nome e e-mail, para o
// painel dar nome ao que ficou guardado com o accountId: 🏅 Scoreboard, histórico). Cache de 30 min por instância:
// convites, bot do Teams, criação por IA e /api/usuarios repaginavam /users/search a cada chamada.
export async function jiraUsuariosTodos() {
  const ckU = 'jira:usuariosTodos';
  const copia = (m) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, { ...v }]));   // quem chama pode mexer no resultado
  const hit = cacheGet(ckU);
  if (hit) return { ativos: copia(hit.ativos), inativos: copia(hit.inativos) };
  // Cache frio com dois pedidos ao mesmo tempo = uma varredura só.
  const { ativos, inativos } = await emVoo(ckU, () => varreUsuarios(ckU));
  return { ativos: copia(ativos), inativos: copia(inativos) };
}
async function varreUsuarios(ckU) {
  const base = jiraBase();
  const headers = { Authorization: jiraAuthHeader(), Accept: 'application/json' };
  const ativos = {}; const inativos = {};
  const max = 100;
  for (let startAt = 0, page = 0; page < 30; page += 1, startAt += max) {
    const r = await pedeJson(`${base}/rest/api/3/users/search?startAt=${startAt}&maxResults=${max}`, { headers }, { origem: 'Jira', prazoMs: lerEnv('JIRA_PRAZO_MS', 25000) });
    if (!r.ok) throw new Error(`Jira users ${r.status}: ${r.texto.slice(0, 300)}`);
    const lote = r.dados;
    if (!Array.isArray(lote) || lote.length === 0) break;
    for (const u of lote) {
      if (u.accountType !== 'atlassian') continue;     // só pessoas (exclui app/customer)
      (u.active === false ? inativos : ativos)[u.accountId] = { nome: u.displayName || u.accountId, email: u.emailAddress || '' };
    }
    if (lote.length < max) break;
  }
  if (Object.keys(ativos).length) cacheSetTTL(ckU, { ativos, inativos }, 30);
  return { ativos, inativos };
}
// Só os ativos (contrato antigo — convites, Teams, criação por IA).
export async function jiraUsuariosAtivos() {
  return (await jiraUsuariosTodos()).ativos;
}

// Heurística de faturável a partir do tipo de issue. Considera tanto o NOME do tipo
// (ex.: "Tarefas ADM - Não Faturavel") quanto a DESCRIÇÃO do tipo no Jira (ex.:
// "Atividades administrativa não faturavel") — a descrição é a fonte de verdade
// configurada na Dexterity. Pode ser sobrescrita via env NAO_FATURAVEL_REGEX.
// O padrão tolera variações como "não faturável", "não-faturavel" e "não é faturável".
const RE_NAO_FATURAVEL = new RegExp(process.env.NAO_FATURAVEL_REGEX || 'n[aã]o.{0,4}fatur', 'i');
export function ehFaturavel(tipo, descricaoTipo) {
  return !RE_NAO_FATURAVEL.test(`${tipo || ''} ${descricaoTipo || ''}`);
}

// ---------------------------------------------------------------------------
// Clockwork: worklogs brutos + worklogs enriquecidos com projeto/tipo/faturável.
const CW_BASE = 'https://api.clockwork.report/v1';
export const CLOCKWORK_TETO = 200000;   // linhas brutas por leitura; bater aqui = lista possivelmente cortada
const CLOCKWORK_MAX_PAGINAS = 60;
// opts.ctl (opcional) = orçamento e medidor da rota (api/_lib/rede.js).
// opts.aoChegar(lote, { ultimaProvavel }) (opcional) = recebe cada página aceita, na ordem, assim que ela chega.
//
// Paginação DEFENSIVA: não assumimos o tamanho da página do Clockwork.
// (O código antigo supunha páginas de 10.000 e parava na 1ª página — quando o
// volume da janela passou disso, os dias mais antigos sumiam do relatório de
// horas, ex.: a segunda-feira da semana.) Agora seguimos pedindo com offset
// até vir página vazia; se o servidor ignorar o offset e repetir a mesma
// página, a assinatura detecta e paramos sem duplicar.
//
// VÁRIAS PÁGINAS POR VEZ (CLOCKWORK_PARALELO, padrão 3; 1 = em fila): o tamanho L sai da 1ª página e as seguintes são pedidas juntas
// em L, 2L, 3L…, sempre aceitas NA ORDEM do offset — a lista é a mesma da leitura em fila. Só vale com o tamanho confirmado: página do
// tamanho da dica (CLOCKWORK_PAGINA) ou duas seguidas de L linhas. Página de outro tamanho descarta o que foi pedido depois dela e o
// resto vai em fila. O erro de uma página pedida à toa (depois do fim) não conta; o de uma página necessária rejeita a leitura inteira.
export async function clockworkRaw(startDate, endDate, opts) {
  const { ctl, aoChegar } = opts || {};
  const token = process.env.CLOCKWORK_API_TOKEN;
  if (!token) throw new Error('CLOCKWORK_API_TOKEN não configurada');
  const headers = { Authorization: `Token ${token}` };
  const pede = async (offset) => {
    const qs = new URLSearchParams({
      starting_at: startDate, ending_at: endDate,
      expand: 'issues,authors,emails,worklogs', tz: 'America/Sao_Paulo', offset: String(offset),
    });
    const r = await pedeJson(`${CW_BASE}/worklogs?${qs}`, { headers }, { origem: 'Clockwork', prazoMs: lerEnv('CLOCKWORK_PRAZO_MS', 60000), ctl });
    if (!r.ok) throw new Error(`Clockwork ${r.status}: ${r.texto.slice(0, 400)}`);
    // Só a lista vazia encerra a leitura: um 200 com outra coisa (aviso, erro em JSON) contado como fim daria horas a menos sem aviso.
    if (!Array.isArray(r.dados)) throw new Error('Clockwork: resposta inesperada (não é uma lista de apontamentos).');
    return r.dados;
  };
  const paralelo = Math.max(1, Math.floor(lerEnv('CLOCKWORK_PARALELO', 3)));
  const dica = lerEnv('CLOCKWORK_PAGINA', 10000);
  const out = [];
  let assinaturaAnterior = '';
  let L = 0;                // linhas da 1ª página
  let paginas = 0;
  let regular = true;       // todas as páginas aceitas até aqui têm L linhas
  while (paginas < CLOCKWORK_MAX_PAGINAS && out.length < CLOCKWORK_TETO) {
    const confirmado = regular && L > 0 && (L >= dica || paginas >= 2);
    // Nunca pede o que a leitura em fila não chegaria a pedir por causa dos tetos.
    const largura = confirmado ? Math.min(paralelo, CLOCKWORK_MAX_PAGINAS - paginas, Math.ceil((CLOCKWORK_TETO - out.length) / L)) : 1;
    const inicio = out.length;
    const onda = Array.from({ length: largura }, (_, i) => { const p = pede(inicio + i * L); p.catch(() => {}); return p; });
    for (const p of onda) {
      const lote = await p;
      if (lote.length === 0) return out;
      const pri = lote[0] || {}; const ult = lote[lote.length - 1] || {};
      const assinatura = `${lote.length}:${pri.id || pri.started || ''}:${ult.id || ult.started || ''}`;
      if (assinatura === assinaturaAnterior) return out;
      assinaturaAnterior = assinatura;
      out.push(...lote);
      paginas += 1;
      if (paginas === 1) L = lote.length;
      if (aoChegar) aoChegar(lote, { ultimaProvavel: lote.length < L || (paginas === 1 && L < dica) });
      if (lote.length !== L) { regular = false; break; }
    }
  }
  return out;
}
// Texto de um comentário de worklog: o Clockwork/Jira devolve string ou ADF
// (árvore {type,content,text}); extraímos só o texto, com quebras de parágrafo.
export function textoComentario(v) {
  if (!v) return '';
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'object') {
    const partes = [];
    const anda = (n) => {
      if (!n) return;
      if (Array.isArray(n)) { n.forEach(anda); return; }
      if (typeof n.text === 'string') partes.push(n.text);
      if (n.type === 'hardBreak') partes.push('\n');
      if (Array.isArray(n.content)) { anda(n.content); if (n.type === 'paragraph' || n.type === 'listItem') partes.push('\n'); }
    };
    anda(v);
    return partes.join('').replace(/[ \t]+\n/g, '\n').replace(/\n{2,}/g, '\n').trim();
  }
  return String(v).trim();
}
// Worklogs do Clockwork enriquecidos: [{a,s,d,p,t,f,k,e,pk}] + mapas pessoas/projetos/resumos/infos/chamados.
// opts.comentarios=true acrescenta `c` (texto do comentário do apontamento, até 400
// caracteres) — usado por "⏳ Como estou gastando meu tempo?".
// 🧩 `pk` = o TICKET PRINCIPAL de uma sub-tarefa (vazio nos demais). Regra do faturável (pedido de 2026-10-06, "exclua
// do relatório de faturamento os tipos de ticket que não são faturáveis"): a sub-tarefa de um ticket de tipo NÃO
// faturável é não faturável, mesmo que o tipo da própria sub-tarefa ("Sub-tarefa") não diga nada — senão o tipo não
// faturável viraria faturável por baixo, pelas sub-tarefas. `chamados` = { chave: { t: tipo, f: 0|1, pk } } para TODAS
// as chaves (as apontadas e os pais), para a tela ter tipo/faturável do pai mesmo sem apontamento próprio dele.
//
// O Jira começa a ser consultado enquanto as páginas do Clockwork ainda chegam; a saída é montada depois, percorrendo as linhas na ordem.
// opts.ctl = orçamento e medidor da rota (api/_lib/rede.js).
// opts.projetos = lista de chaves: a saída é a da leitura cheia passada pelo recortaPorProjeto, mas só os tickets desses projetos são
// consultados no Jira. Ausente = todos; lista sem nenhuma chave válida = erro (nunca "todos" por engano).
export async function worklogsEnriquecidos(startDate, endDate, opts) {
  const { comentarios, ctl, projetos: pedidos } = opts || {};
  const comComentarios = !!comentarios;
  const recorte = pedidos === undefined ? null : chavesDeProjeto(pedidos);
  const resolvedor = resolvedorIssues(ctl);
  const candidatas = recorte && lerEnv('HORAS_RECORTE', 1) ? candidatasDoRecorte(startDate, endDate, recorte, resolvedor, ctl) : null;
  let brutos; let meta; let pais;
  try {
    brutos = await clockworkRaw(startDate, endDate, {
      ctl,
      aoChegar: candidatas ? candidatas.aoChegar : (lote, { ultimaProvavel }) => resolvedor.add(lote.map(idDaLinha), { fecha: ultimaProvavel }),
    });
    if (candidatas) await candidatas.pronto;
    ({ mapa: meta, pais } = await resolvedor.fim());
  } catch (e) { resolvedor.desiste(); throw e; }
  const pessoas = {}; const projetos = {}; const resumos = {}; const infos = {}; const chamados = {}; const worklogs = [];
  const guardaInfo = (k, m) => { if (k && !infos[k] && (m.chamadoCliente || m.causaRaiz || m.produto || m.processo)) infos[k] = { cc: m.chamadoCliente || '', cr: m.causaRaiz || '', pr: m.produto || '', pc: m.processo || '' }; };
  for (const w of brutos) {
    const author = w.author || {}; const aid = author.accountId;
    if (!aid) continue;
    if (!pessoas[aid]) pessoas[aid] = { nome: author.displayName || aid, email: author.emailAddress || author.email || '' };
    const issueId = idDaLinha(w);
    const m = meta[issueId] || { projetoKey: '—', projetoNome: '—', categoria: 'Sem categoria', tipo: '—', tipoDesc: '', issueKey: '', resumo: '', epicoKey: '', paiKey: '' };
    if (!projetos[m.projetoKey]) projetos[m.projetoKey] = { nome: m.projetoNome, categoria: m.categoria };
    const ik = m.issueKey || (w.issue && w.issue.key) || '';
    if (ik && m.resumo && !resumos[ik]) resumos[ik] = m.resumo;
    // Campos AMS por chamado (Número do Chamado Cliente, Causa Raiz, Produto, Processo).
    guardaInfo(ik, m);
    // 🧩 o ticket principal da sub-tarefa: resumo, campos e tipo/faturável dele também vão no payload
    const pk = m.paiKey || ''; const P = pk ? pais[pk] : null;
    const fPai = P ? (ehFaturavel(P.tipo, P.tipoDesc) ? 1 : 0) : 1;
    if (P) { if (P.resumo && !resumos[pk]) resumos[pk] = P.resumo; guardaInfo(pk, P); if (!chamados[pk]) chamados[pk] = { t: P.tipo, f: fPai, pk: '' }; }
    const f = (ehFaturavel(m.tipo, m.tipoDesc) && fPai) ? 1 : 0;
    if (ik && !chamados[ik]) chamados[ik] = { t: m.tipo, f, pk };
    const wl = { a: aid, s: Number(w.timeSpentSeconds || 0), d: w.started || '', p: m.projetoKey, t: m.tipo, f, k: ik, e: m.epicoKey || '' };
    if (pk) wl.pk = pk;
    if (comComentarios) wl.c = textoComentario(w.comment).slice(0, 400);
    worklogs.push(wl);
  }
  // `bruto`/`truncado`: o sinal de corte é medido nas linhas BRUTAS do Clockwork (a lista
  // enriquecida é menor — worklog sem autor sai — e não serve para comparar com o teto).
  const enr = { pessoas, projetos, resumos, infos, chamados, worklogs, bruto: brutos.length, truncado: brutos.length >= CLOCKWORK_TETO };
  return recorte ? recortaPorProjeto(enr, recorte) : enr;
}
const idDaLinha = (w) => String((w.issue && (w.issue.id || w.issueId)) || w.issueId || '');

// Chaves de projeto válidas, em maiúsculas e sem repetição. Nenhuma = erro.
export function chavesDeProjeto(lista) {
  const l = [...new Set((Array.isArray(lista) ? lista : []).map((k) => String(k || '').trim().toUpperCase()).filter((k) => /^[A-Z][A-Z0-9_]*$/.test(k)))];
  if (!l.length) throw new Error('worklogsEnriquecidos: projetos sem chave válida');
  return l;
}

// Recorte ANTES do Jira: quais linhas valem a consulta. Candidata = a chave no Clockwork é de um dos projetos OU o id está na rede de
// segurança (os tickets que o Jira diz serem desses projetos e terem apontamento no período). A rede existe por causa do ticket MOVIDO de
// projeto, que pode estar no Clockwork com a chave antiga: só o prefixo perderia as horas dele em silêncio. Se a rede falhar ou vier
// cortada, TODAS as linhas viram candidatas (a leitura cheia). Quem decide o projeto continua sendo o Jira, no recortaPorProjeto.
function candidatasDoRecorte(startDate, endDate, projetos, resolvedor, ctl) {
  const quer = new Set(projetos);
  let rede;                 // undefined = ainda não chegou · null = não dá para confiar nela · Set de ids
  const linhas = []; let ultima = false;   // `ultima`: a última página que chegou parecia ser a do fim
  const doPrefixo = (w) => { const k = String((w.issue && w.issue.key) || ''); return quer.has(k.slice(0, Math.max(0, k.lastIndexOf('-'))).toUpperCase()); };
  const candidata = (w) => rede === null || doPrefixo(w) || (!!rede && rede.has(idDaLinha(w)));
  const manda = (l) => resolvedor.add(l.filter(candidata).map(idDaLinha), { fecha: ultima });
  const pronto = jiraSearchAll({
    jql: `project in (${projetos.map((k) => `"${k}"`).join(', ')}) AND worklogDate >= "${addDays(startDate, -1)}" AND worklogDate <= "${addDays(endDate, 1)}"`,
    fields: ['project'], pageSize: 100, maxPages: 30, ctl,
  }).then((r) => (r.truncado ? null : new Set(r.issues.map((i) => String(i.id)))), () => null)
    .then((r) => { rede = r; manda(linhas); });   // as que já tinham chegado e só a rede (ou a queda para a leitura cheia) inclui
  pronto.catch(() => {});
  return { pronto, aoChegar: (lote, { ultimaProvavel }) => { for (const w of lote) linhas.push(w); ultima = ultimaProvavel; manda(lote); } };
}

// Pura: a saída do worklogsEnriquecidos só com as linhas dos projetos pedidos (`w.p`), e os mapas refeitos a partir delas na ordem em
// que a leitura os montaria. `bruto`/`truncado` continuam os da leitura inteira.
export function recortaPorProjeto(enr, projetos) {
  const quer = new Set(chavesDeProjeto(projetos));
  const out = { pessoas: {}, projetos: {}, resumos: {}, infos: {}, chamados: {}, worklogs: enr.worklogs.filter((w) => quer.has(w.p)), bruto: enr.bruto, truncado: enr.truncado };
  const leva = (mapa, k) => { if (k && enr[mapa][k] !== undefined && out[mapa][k] === undefined) out[mapa][k] = enr[mapa][k]; };
  for (const w of out.worklogs) {
    leva('pessoas', w.a); leva('projetos', w.p);
    for (const k of [w.k, w.pk]) { leva('resumos', k); leva('infos', k); }
    leva('chamados', w.pk); leva('chamados', w.k);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Feriados nacionais brasileiros (mesma lógica do painel) — usados pelos envios
// ao Teams e pela Auditoria de apontamentos.
export function pascoa(ano) {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100, d = Math.floor(b / 4), e = b % 4,
    f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30,
    i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(ano, mes - 1, dia));
}
export function feriadosBR(ano) {
  const p = pascoa(ano); const iso = (d) => d.toISOString().slice(0, 10);
  const ad = (n) => { const x = new Date(p); x.setUTCDate(x.getUTCDate() + n); return iso(x); };
  const f = new Set([`${ano}-01-01`, ad(-48), ad(-47), ad(-2), `${ano}-04-21`, `${ano}-05-01`, ad(60),
    `${ano}-09-07`, `${ano}-10-12`, `${ano}-11-02`, `${ano}-11-15`, `${ano}-12-25`]);
  if (ano >= 2024) f.add(`${ano}-11-20`);
  return f;
}

// Config compartilhada do painel (metas/ausências/alocações/horários) no Supabase.
// Sem Supabase configurado, devolve só os defaults passados (ou {}).
export async function configCompartilhada(defaults) {
  const base = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const key = process.env.SUPABASE_ANON_KEY || '';
  const def = Object.assign({}, defaults || {});
  if (!base || !key) return def;
  try {
    const r = await fetch(`${base}/rest/v1/jirainsight_config?id=eq.default&select=data`,
      { headers: { apikey: key, Authorization: `Bearer ${key}` } });
    if (!r.ok) return def;
    const rows = await r.json();
    return Object.assign(def, (rows && rows[0] && rows[0].data) || {});
  } catch (e) { return def; }
}

export function json(res, status, obj) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(obj));
}
