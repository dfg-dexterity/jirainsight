// Coletor de ATIVIDADE do Jira (alterações, transições, comentários, criações e
// conclusões) num intervalo de datas. A atribuição "quem fez" vem do AUTOR no
// changelog (não do assignee). Compartilhado por /api/atividade (painel) e
// /api/teams (resumo IA agendado — que agrega por pessoa no servidor).
//
// Página a página (R295): cada página do Jira (com changelog e comentários inteiros) vira registros pequenos assim que chega
// (compactaIssue) e é solta; no fim, montaAtividade percorre os registros NA ORDEM da busca e devolve o mesmo resultado de sempre.
// A janela é lida em fatias de dias, algumas ao mesmo tempo, e a ÚLTIMA (a que contém "agora") sozinha, só depois de todas as outras:
// ticket atualizado durante a leitura sai da fatia antiga e passa para a última — lida antes, ele sumiria das duas. As fatias são intervalos encostados ("updated" >= A e < B, o B de uma é o
// A da seguinte) entre os dois limites da busca única: seja qual for o fuso do perfil da conta de serviço, cada ticket cai em uma só.
//   ATIVIDADE_FATIA_DIAS (padrão 1) · 0 = uma busca só, com os mesmos pedidos de antes
//   ATIVIDADE_PARALELO   (padrão 4) · fatias por vez
import { jiraSearchAll, filaJira } from './util.js';
import { emParalelo, lerEnv } from './rede.js';

const PAGINA = 100;
const PAGINAS_MAX = 60;    // o mesmo teto do jiraSearchAll
const FATIAS_MAX = 31;     // janela mais longa que um mês (ano) usa fatias maiores: um pedido por dia sairia mais caro que a busca única
const CAMPOS = ['project', 'issuetype', 'created', 'reporter', 'resolutiondate', 'comment', 'summary'];

const DIA_MS = 86400000;
const meioDia = (dia) => Date.parse(`${dia}T12:00:00Z`);
const somaDias = (dia, n) => new Date(meioDia(dia) + n * DIA_MS).toISOString().slice(0, 10);
const diaSP = (ms) => new Date(ms - 3 * 3600000).toISOString().slice(0, 10);   // São Paulo = -03:00 fixo, como no util.js

// Limites das fatias: [[de, ate], …]. A última vai até `fimJql` (o dia final da janela e a folga numa busca só).
function fatiasDe(startDate, ultimoDia, fimJql) {
  const uma = [[startDate, fimJql]];
  const pedido = Math.floor(lerEnv('ATIVIDADE_FATIA_DIAS', 1));
  const dias = Math.round((meioDia(ultimoDia) - meioDia(startDate)) / DIA_MS) + 1;
  if (pedido < 1 || !(dias > 1)) return uma;
  const passo = Math.max(pedido, Math.ceil(dias / FATIAS_MAX));
  const inicios = [];
  for (let d = 0; d < dias; d += passo) inicios.push(somaDias(startDate, d));
  return inicios.map((de, i) => [de, inicios[i + 1] || fimJql]);
}

// Uma issue do Jira → { k, p, nome, categoria, resumo, concluida, pessoas:[[accountId, nome, email]], eventos:[{k,p,t,a,e,d}] }.
// Nada aqui pode apontar para dentro de `it`: é isso que deixa a página bruta sair da memória.
function compactaIssue(it, naJanela) {
  const f = it.fields || {};
  const proj = f.project || {};
  const pk = proj.key || '—';
  const tipo = (f.issuetype && f.issuetype.name) || '—';
  const pessoas = [];
  const eventos = [];
  const registraPessoa = (u) => {
    if (!u || !u.accountId) return null;
    if (!pessoas.some((x) => x[0] === u.accountId)) pessoas.push([u.accountId, u.displayName || u.accountId, u.emailAddress || '']);
    return u.accountId;
  };
  const evento = (a, e, d) => eventos.push({ k: it.key, p: pk, t: tipo, a, e, d });

  // Criação dentro da janela -> atribui ao reporter.
  if (f.created && naJanela(f.created)) {
    const a = registraPessoa(f.reporter);
    if (a) evento(a, 'criado', f.created);
  }

  // Comentários na janela.
  for (const c of (f.comment && f.comment.comments) || []) {
    if (c.created && naJanela(c.created)) {
      const a = registraPessoa(c.author);
      if (a) evento(a, 'comentario', c.created);
    }
  }

  // Changelog: cada history = uma ação de um usuário.
  for (const h of (it.changelog && it.changelog.histories) || []) {
    if (!h.created || !naJanela(h.created)) continue;
    const a = registraPessoa(h.author);
    if (!a) continue;
    const items = h.items || [];
    const houveTransicao = items.some((x) => x.field === 'status' || x.fieldId === 'status');
    // Resolução preenchida = ticket concluído POR essa pessoa (indicador do ranking).
    const houveConclusao = items.some((x) => (x.field === 'resolution' || x.fieldId === 'resolution') && x.to);
    evento(a, 'alteracao', h.created);
    if (houveTransicao) evento(a, 'transicao', h.created);
    if (houveConclusao) evento(a, 'concluido', h.created);
  }

  return {
    k: it.key,
    p: pk,
    nome: proj.name || pk,
    categoria: (proj.projectCategory && proj.projectCategory.name) || 'Sem categoria',
    resumo: f.summary || '',
    // Concluídas (agregado por projeto; a atribuição individual vem do changelog).
    concluida: !!(f.resolutiondate && naJanela(f.resolutiondate)),
    pessoas,
    eventos,
  };
}

// Os registros, na ordem da busca → os mapas e a lista de eventos (a ordem das chaves e dos eventos é a de chegada).
function montaAtividade(minis) {
  const eventos = [];            // {k,p,t,a,e,d}
  const pessoas = {};            // accountId -> {nome,email}
  const projetos = {};           // key -> {nome,categoria}
  const resumos = {};            // issueKey -> título (summary) da issue
  const concluidasPorProjeto = {};  // key -> n
  let concluidasTotal = 0;
  for (const m of minis) {
    if (!projetos[m.p]) projetos[m.p] = { nome: m.nome, categoria: m.categoria };
    if (m.resumo && !resumos[m.k]) resumos[m.k] = m.resumo;
    if (m.concluida) {
      concluidasTotal += 1;
      concluidasPorProjeto[m.p] = (concluidasPorProjeto[m.p] || 0) + 1;
    }
    for (const [a, nome, email] of m.pessoas) if (!pessoas[a]) pessoas[a] = { nome, email };
    for (const e of m.eventos) eventos.push(e);
  }
  return { eventos, pessoas, projetos, resumos, concluidasTotal, concluidasPorProjeto };
}

// r: { startDate:'AAAA-MM-DD', startISO, endISO[, maxPages][, ctl] } (endISO = limite superior;
// maxPages = teto de páginas de 100 issues — o 📊 relatório semanal passa um teto menor
// para caber nos 60 s do cron e marca `truncado` quando bate nele; ctl = orçamento e medidor da rota).
// Devolve { eventos, pessoas, projetos, resumos, concluidasTotal, concluidasPorProjeto, totalIssues, paginas, truncado }.
// Fatia que falha rejeita tudo: nunca volta uma atividade pela metade. Só não conta a falha DEPOIS do teto de tickets — uma busca
// única nem chegaria a pedir aquilo —, por isso ela espera a vez da fatia: as anteriores terminam, as seguintes não são mais pedidas.
export async function coletaAtividade(r) {
  const inicio = new Date(r.startISO).getTime();
  const fim = new Date(r.endISO).getTime();
  const naJanela = (iso) => {
    const t = new Date(iso).getTime();
    return t >= inicio && t <= fim;
  };

  // Issues atualizadas na janela, com changelog e campos mínimos. O teto na JQL (fim + 2 dias,
  // folga para o fuso do perfil da conta de serviço) evita baixar tudo até hoje quando a
  // janela é passada (mês/semana anterior) — naJanela continua filtrando com precisão.
  const fimJql = new Date(fim + 2 * DIA_MS).toISOString().slice(0, 10);
  const maxPages = r.maxPages > 0 ? r.maxPages : PAGINAS_MAX;
  const teto = maxPages * PAGINA;
  const fatias = fatiasDe(r.startDate, diaSP(fim), fimJql);

  // `minis` = o começo contínuo da leitura: só entram as fatias já lidas sem nenhuma anterior faltando.
  const minis = [];
  const vistas = new Set();
  const lidas = new Map();       // fatias que chegaram antes da vez: índice -> { lista, pages, truncado, erro }
  let vez = 0;
  let truncado = false;
  let paginas = 0;
  let parou = false;             // passou do teto ou a leitura falhou: nenhum pedido novo
  let falhou = Infinity;         // a primeira fatia que falhou: o que vem depois dela não será usado
  const sobra = (i) => parou || i > falhou;
  const aceita = () => {
    for (; !parou && lidas.has(vez); vez += 1) {
      const f = lidas.get(vez);
      lidas.delete(vez);
      // Ticket atualizado durante a leitura pode aparecer em duas fatias: fica a primeira.
      const novas = f.lista.filter((m) => !vistas.has(m.k));
      for (const m of novas) { vistas.add(m.k); minis.push(m); }
      paginas += f.pages;
      // O que chegou antes da falha já enche o teto? Então ela não interessa. Senão, a leitura inteira falha.
      if (f.erro && minis.length < teto) { parou = true; lidas.clear(); throw f.erro; }
      // Fatia cortada: o que vem depois deixaria um buraco no meio.
      truncado = !!f.erro || f.truncado || minis.length > teto;
      if (truncado) { parou = true; lidas.clear(); }
    }
  };
  const leFatia = async ([de, ate], i) => {
    if (sobra(i)) return;
    const lista = [];
    let lida;
    try {
      const { pages, truncado: cortada } = await jiraSearchAll({
        jql: `updated >= "${de}" AND updated < "${ate}" ORDER BY updated ASC`,
        fields: CAMPOS,
        expand: 'changelog',
        pageSize: PAGINA,
        maxPages,
        ctl: r.ctl,
        porPagina: (issues) => {
          if (sobra(i)) throw new Error('leitura interrompida');   // não pede a próxima página; tratado logo abaixo
          for (const it of issues) lista.push(compactaIssue(it, naJanela));
        },
      });
      lida = { lista, pages, truncado: cortada };
    } catch (erro) {
      if (sobra(i)) return;
      falhou = i;
      lida = { lista, pages: 0, truncado: false, erro };
    }
    lidas.set(i, lida);
    aceita();
  };
  const ultima = fatias.length - 1;
  const o = { fila: filaJira() };
  await emParalelo(fatias.slice(0, ultima), lerEnv('ATIVIDADE_PARALELO', 4), leFatia, o);
  await emParalelo([fatias[ultima]], 1, (f) => leFatia(f, ultima), o);

  if (minis.length > teto) minis.length = teto;
  return {
    ...montaAtividade(minis),
    totalIssues: minis.length,
    // Em fatias o número de pedidos não diz mais o tamanho da leitura: vale o de páginas cheias.
    paginas: fatias.length === 1 ? paginas : Math.max(1, Math.ceil(minis.length / PAGINA)),
    truncado,
  };
}
