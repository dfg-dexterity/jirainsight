// Jira falso para os testes da lib do roadmap: HTTP de verdade (node:http em porta livre), issues em memória e um registro ORDENADO de
// cada requisição. Três fluxos: NOVO (o do projeto JI hoje, conferido no Jira real), ANTIGO (transições globais 11/21/31/41, sem status
// Cancelado) e SEM_SAIDA (A fazer só tem "Iniciar"; Em andamento e Cancelado não têm transição nenhuma).
import http from 'node:http';

export const CAMPO_MOTIVO = 'customfield_11694';

const NOVO = {
  status: {
    'A fazer': 'new', 'Em andamento': 'indeterminate', 'Em Validação': 'indeterminate', 'Aguardando retorno': 'indeterminate',
    Concluído: 'done', Cancelado: 'done',
  },
  // resolucao = pós-função da transição; campos = tela da transição (só aparece com expand=transitions.fields)
  t: {
    11: { nome: 'Iniciar', para: 'Em andamento' },
    21: { nome: 'Enviar para validação', para: 'Em Validação' },
    31: { nome: 'Aprovar', para: 'Concluído', resolucao: 'Done' },
    41: { nome: 'Devolver para ajustes', para: 'Em andamento' },
    51: { nome: 'Concluir sem validação', para: 'Concluído', resolucao: 'Done' },
    61: { nome: 'Aguardar retorno', para: 'Aguardando retorno', campos: { customfield_99999: { name: 'Aguardando quem' } } },
    71: { nome: 'Retomar', para: 'Em andamento' },
    81: { nome: 'Reabrir', para: 'Em andamento' },
    91: { nome: 'Reativar', para: 'A fazer' },
    101: { nome: 'Cancelar', para: 'Cancelado', resolucao: "Won't Do", campos: { [CAMPO_MOTIVO]: { name: 'Motivo do cancelamento' } } },
  },
  // ordem de propósito "adversa": quem escolher a 1ª da lista (ou a 1ª da categoria) erra
  saidas: {
    'A fazer': [61, 101, 11],
    'Em andamento': [101, 21, 61, 51],
    'Em Validação': [101, 61, 41, 31],
    'Aguardando retorno': [101, 71],
    Concluído: [81],
    Cancelado: [91],
  },
};

const ANTIGO = {
  status: { 'A fazer': 'new', Fazendo: 'indeterminate', 'Em análise': 'indeterminate', Feito: 'done' },
  t: {
    11: { nome: 'A fazer', para: 'A fazer' },
    21: { nome: 'Fazendo', para: 'Fazendo' },
    31: { nome: 'Em análise', para: 'Em análise' },
    41: { nome: 'Feito', para: 'Feito' },
  },
  // globais: de qualquer status para qualquer outro (a transição para o status atual não aparece)
  saidas: { 'A fazer': [31, 21, 41], Fazendo: [31, 11, 41], 'Em análise': [11, 21, 41], Feito: [31, 21, 11] },
};

const SEM_SAIDA = {
  status: { 'A fazer': 'new', 'Em andamento': 'indeterminate', Cancelado: 'done' },
  t: { 11: { nome: 'Iniciar', para: 'Em andamento' } },
  saidas: { 'A fazer': [11], 'Em andamento': [], Cancelado: [] },
};

export const FLUXOS = { NOVO, ANTIGO, SEM_SAIDA };

// O array `transitions` como o GET /issue/{key}/transitions do Jira devolve para uma issue no status dado.
export function transicoesDe(fluxo, status, { comCampos = false } = {}) {
  const f = FLUXOS[fluxo];
  return (f.saidas[status] || []).map((id) => {
    const t = f.t[id];
    return {
      id: String(id), name: t.nome, isAvailable: true,
      to: { name: t.para, statusCategory: { key: f.status[t.para] } },
      ...(comCampos ? { fields: t.campos || {} } : {}),
    };
  });
}

export async function criaJiraFalso() {
  const estado = { fluxo: 'NOVO', issues: new Map(), registro: [], recusaMotivo: false, recusaResolucao: false, intercepta: null, prox: 2000 };

  const busca = (corpo) => {
    const um = /labels = "(roadmap-R\d+)"/.exec(corpo.jql || '');
    const lista = [...estado.issues.values()].filter((i) => !um || i.labels.includes(um[1]));
    return {
      isLast: true,
      issues: lista.map((i) => ({
        key: i.key,
        fields: {
          summary: i.summary, labels: [...i.labels], description: i.description, updated: '2026-12-25T10:00:00.000-0300',
          status: { name: i.status, statusCategory: { key: FLUXOS[estado.fluxo].status[i.status] } },
        },
        properties: i.prop ? { 'dexhub.roadmap': i.prop } : {},
      })),
    };
  };

  function rota(metodo, url, corpo) {
    const caminho = url.pathname;
    if (metodo === 'POST' && caminho === '/rest/api/3/search/jql') return [200, busca(corpo)];
    if (metodo === 'POST' && caminho === '/rest/api/3/issue') {
      const key = `JI-${estado.prox++}`;
      const f = corpo.fields;
      const p = (corpo.properties || []).find((x) => x.key === 'dexhub.roadmap');
      estado.issues.set(key, { key, status: 'A fazer', labels: [...f.labels], summary: f.summary, description: f.description, resolution: null, prop: p ? p.value : null, comentarios: [] });
      return [201, { key }];
    }
    const m = /^\/rest\/api\/3\/issue\/([^/]+)(\/.*)?$/.exec(caminho);
    const issue = m && estado.issues.get(decodeURIComponent(m[1]));
    if (!issue) return [404, { errorMessages: ['não existe'] }];
    const resto = m[2] || '';
    const f = FLUXOS[estado.fluxo];
    if (resto === '/transitions' && metodo === 'GET') {
      const comCampos = String(url.searchParams.get('expand') || '').includes('transitions.fields');
      return [200, { transitions: transicoesDe(estado.fluxo, issue.status, { comCampos }) }];
    }
    if (resto === '/transitions' && metodo === 'POST') {
      const id = Number(corpo.transition && corpo.transition.id);
      if (!(f.saidas[issue.status] || []).includes(id)) return [400, { errorMessages: ['transição indisponível neste status'] }];
      const t = f.t[id];
      if (corpo.fields) {
        if (estado.recusaMotivo || Object.keys(corpo.fields).some((c) => !(t.campos && t.campos[c]))) return [400, { errors: { fields: 'campo fora da tela' } }];
      }
      issue.status = t.para;
      if (t.resolucao) issue.resolution = { name: t.resolucao };
      return [204, null];
    }
    if (resto === '' && metodo === 'GET') return [200, { key: issue.key, fields: { resolution: issue.resolution, description: issue.description } }];
    if (resto === '' && metodo === 'PUT') {
      const campos = corpo.fields || {};
      if ('resolution' in campos) {
        if (campos.resolution && estado.recusaResolucao) return [400, { errors: { resolution: 'recusada' } }];
        issue.resolution = campos.resolution;
      }
      if ('summary' in campos) issue.summary = campos.summary;
      if ('description' in campos) issue.description = campos.description;
      for (const op of (corpo.update && corpo.update.labels) || []) {
        if (op.add && !issue.labels.includes(op.add)) issue.labels.push(op.add);
        if (op.remove) issue.labels = issue.labels.filter((l) => l !== op.remove);
      }
      return [204, null];
    }
    if (resto === '/comment' && metodo === 'POST') { issue.comentarios.push(corpo.body); return [201, { id: '1' }]; }
    if (resto === '/properties/dexhub.roadmap' && metodo === 'GET') return issue.prop ? [200, { key: 'dexhub.roadmap', value: issue.prop }] : [404, {}];
    if (resto === '/properties/dexhub.roadmap' && metodo === 'PUT') { issue.prop = corpo; return [200, null]; }
    return [404, {}];
  }

  const servidor = http.createServer((req, res) => {
    let d = '';
    req.setEncoding('utf8');
    req.on('data', (c) => { d += c; });
    req.on('end', () => {
      const url = new URL(req.url, 'http://x');
      const corpo = d ? JSON.parse(d) : undefined;
      estado.registro.push({ metodo: req.method, caminho: url.pathname, query: url.search, corpo });
      // intercepta(metodo, caminho, corpo) → [status, json] responde no lugar do falso (queda do Jira, tela diferente…); null = segue normal
      const [status, j] = (estado.intercepta && estado.intercepta(req.method, url.pathname, corpo)) || rota(req.method, url, corpo);
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(j === null || status === 204 ? '' : JSON.stringify(j));
    });
  });
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));

  return {
    estado,
    base: `http://127.0.0.1:${servidor.address().port}`,
    // Zera tudo e escolhe o fluxo do próximo teste.
    reinicia(fluxo = 'NOVO') {
      estado.fluxo = fluxo; estado.issues.clear(); estado.registro.length = 0; estado.recusaMotivo = false; estado.recusaResolucao = false; estado.intercepta = null; estado.prox = 2000;
    },
    semeia(issue) {
      const key = issue.key || `JI-${estado.prox++}`;
      estado.issues.set(key, { status: 'A fazer', labels: [], summary: '', description: null, resolution: null, prop: null, comentarios: [], ...issue, key });
      return estado.issues.get(key);
    },
    fecha: () => new Promise((ok) => { servidor.closeAllConnections(); servidor.close(ok); }),
  };
}
