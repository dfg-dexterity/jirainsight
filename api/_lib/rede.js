// Pedidos às ORIGENS (Jira e Clockwork, conta de serviço) com prazo, 429/Retry-After, orçamento por rota e paralelismo com limite
// (R295, "leituras do servidor em paralelo, com prazo e no recorte certo"). Sem dependências e sem importar nada do projeto.
//
// Regras que ficam:
//   • pedido novo ao Jira/Clockwork pela conta de serviço = `pedeJson`, nunca `fetch` solto;
//   • promessa disparada antes de ser esperada leva `.catch(() => {})` na criação — no Node, rejeição sem tratador derruba a função;
//   • falha nunca vira "sem dados": prazo, limite e rede saem como `ErroOrigem`; os demais status voltam em `{ ok:false }` para quem
//     chama montar o texto de sempre (`Jira 400: …`).
//
// `ctl` = o objeto que desce da rota até a chamada: { orc?: orcamento(), med?: novoMedidor() }. Sem ele, vale só o prazo da chamada.

// Trocáveis em teste.
export const REDE_DEPS = {
  fetch: (...a) => fetch(...a),
  agora: () => Date.now(),
  espera: (ms) => new Promise((r) => { setTimeout(r, ms); }),
};

export const REDE_REFAZ = 2;                // quantas vezes um 429 (ou 503 com Retry-After) é refeito
export const REDE_ESPERA_MAX_MS = 15_000;   // origem que pede mais do que isto: desiste na hora, com o motivo
export const REDE_ESPERA_SEM_ORC_MS = 5000; // sem orçamento (crons, fotos, bot): soma das esperas de UM pedido — o tique do cron tem 60 s
const REDE_FOLGA_MS = 1000;                 // depois da espera ainda tem de sobrar isto no orçamento
const PRAZO_TETO_MS = 2 ** 31 - 1;          // o maior tempo que um temporizador do Node aceita

// codigo: 'prazo' | 'limite' | 'rede' · origem: 'Jira' | 'Clockwork' · status (só quando a origem respondeu)
export class ErroOrigem extends Error {
  constructor(mensagem, { codigo, origem, status } = {}) {
    super(mensagem);
    this.name = 'ErroOrigem';
    this.codigo = codigo || '';
    this.origem = origem || '';
    if (status) this.status = status;
  }
}

// Número lido NA HORA da chamada (variável ausente, vazia ou inválida = padrão). `0` é um valor válido.
export const lerEnv = (nome, padrao) => {
  const bruto = String(process.env[nome] ?? '').trim();
  const n = Number(bruto);
  return bruto !== '' && Number.isFinite(n) && n >= 0 ? n : padrao;
};

// O tempo que a ROTA inteira tem, contado de `t0` (o começo do pedido; sem ele, de agora).
export function orcamento(ms, t0) {
  const fim = (Number.isFinite(t0) ? t0 : REDE_DEPS.agora()) + ms;
  const resta = () => Math.max(0, fim - REDE_DEPS.agora());
  return { fim, resta, esgotado: () => resta() <= 0 };
}

// Pedidos e tempo somado por origem (vai para o Server-Timing da rota).
export function novoMedidor() {
  return { cw: { n: 0, ms: 0 }, jira: { n: 0, ms: 0 } };
}

const seg = (ms) => `${Math.max(0.1, Math.round(ms / 100) / 10)} s`.replace('.', ',');
// Segundos do Retry-After em ms. Ausente ou não numérico (inclusive a forma de data) = 1 s.
function esperaPedida(cabecalho) {
  const bruto = String(cabecalho ?? '').trim();
  const s = Number(bruto);
  return bruto !== '' && Number.isFinite(s) && s >= 0 ? s * 1000 : 1000;
}
// As respostas falsas dos testes (e só elas) podem vir sem `headers`.
const cabecalhoDe = (resp, nome) => (resp.headers && typeof resp.headers.get === 'function' ? resp.headers.get(nome) : null);

// Um pedido JSON. o = { origem, prazoMs, ctl } → { ok, status, dados, texto } (`dados` com ok; `texto` sem).
// O prazo cobre também a leitura do corpo. Prazo, limite de requisições e rede lançam ErroOrigem.
export async function pedeJson(url, init, o) {
  const { origem = 'Jira', prazoMs, ctl } = o || {};
  const orc = ctl && ctl.orc; const med = ctl && ctl.med;
  const conta = med && (origem === 'Clockwork' ? med.cw : med.jira);
  let esperado = 0;
  for (let refeitas = 0; ; refeitas += 1) {
    const resta = orc ? orc.resta() : Infinity;
    if (resta <= 0) throw new ErroOrigem(`tempo esgotado — a leitura passou do tempo que tinha antes de consultar o ${origem}.`, { codigo: 'prazo', origem });
    const prazo = Math.min(prazoMs > 0 ? prazoMs : Infinity, resta);   // prazoMs 0 ou ausente = só o orçamento
    const signal = Number.isFinite(prazo) ? AbortSignal.timeout(Math.min(PRAZO_TETO_MS, Math.max(1, Math.ceil(prazo)))) : undefined;
    const t0 = REDE_DEPS.agora();
    let status; let pausa = 0;
    try {
      const resp = await REDE_DEPS.fetch(url, signal ? { ...init, signal } : init);
      status = resp.status;
      if (resp.ok) return { ok: true, status, dados: await resp.json(), texto: '' };
      const retry = status === 429 || status === 503 ? cabecalhoDe(resp, 'retry-after') : null;
      const texto = await resp.text();   // também devolve a conexão ao conjunto antes de refazer
      if (status !== 429 && !(status === 503 && retry != null)) return { ok: false, status, dados: null, texto };
      pausa = esperaPedida(retry);
    } catch (e) {
      const nome = e && e.name;
      if ((signal && signal.aborted) || nome === 'TimeoutError' || nome === 'AbortError') {
        throw new ErroOrigem(`tempo esgotado — o ${origem} não respondeu em ${seg(prazo)}.`, { codigo: 'prazo', origem });
      }
      if (e instanceof TypeError) throw new ErroOrigem(`${origem}: falha de rede (${e.message})`, { codigo: 'rede', origem });
      throw e;   // ex.: corpo que não é JSON — a mesma mensagem de sempre
    } finally {
      if (conta) { conta.n += 1; conta.ms += Math.max(0, REDE_DEPS.agora() - t0); }
    }
    const cabe = pausa <= REDE_ESPERA_MAX_MS && (orc ? pausa + REDE_FOLGA_MS < orc.resta() : esperado + pausa <= REDE_ESPERA_SEM_ORC_MS);
    if (refeitas >= REDE_REFAZ || !cabe) {
      throw new ErroOrigem(`${origem}: limite de requisições (${status}) — aguarde alguns segundos e tente de novo.`, { codigo: 'limite', origem, status });
    }
    esperado += pausa;
    await REDE_DEPS.espera(pausa);
  }
}

// Semáforo FIFO: no máximo `limite` em andamento; `roda(fn)` devolve o resultado (ou o erro) de fn.
export function fila(limite) {
  const max = Math.max(1, Math.floor(limite) || 1);
  const espera = []; let ativos = 0;
  const anda = () => {
    while (ativos < max && espera.length) {
      const { fn, ok, falha } = espera.shift();
      ativos += 1;
      (async () => fn())().then(ok, falha).finally(() => { ativos -= 1; anda(); });
    }
  };
  return { roda: (fn) => new Promise((ok, falha) => { espera.push({ fn, ok, falha }); anda(); }) };
}

// fn(item, indice) com no máximo `limite` em andamento; resultados na ordem dos itens. No primeiro erro rejeita na hora e não começa
// itens novos (nem os que esperavam a vez na `o.fila`); os que já saíram terminam sozinhos, com o erro deles tratado.
export function emParalelo(itens, limite, fn, o) {
  const lista = [...itens]; const comum = o && o.fila;
  const max = Math.max(1, Math.floor(limite) || 1);
  const saida = new Array(lista.length);
  if (!lista.length) return Promise.resolve(saida);
  return new Promise((ok, falha) => {
    let prox = 0; let feitos = 0; let parou = false;
    const comeca = () => {
      const i = prox; prox += 1;
      const faz = async () => (parou ? undefined : fn(lista[i], i));
      (comum ? comum.roda(faz) : faz()).then((v) => {
        if (parou) return;
        saida[i] = v; feitos += 1;
        if (feitos === lista.length) ok(saida); else if (prox < lista.length) comeca();
      }, (e) => { parou = true; falha(e); });   // o 2º erro em diante cai aqui e é ignorado: a promessa já foi rejeitada
    };
    while (prox < lista.length && prox < max && !parou) comeca();
  });
}

// Promessa compartilhada por chave: quem pede enquanto a primeira ainda roda recebe a mesma (resultado ou erro). Não é cache — terminou, sai.
// O resultado é o MESMO objeto para todos: quem pode ser alterado por quem chama devolve cópia.
const _voos = new Map();
export function emVoo(chave, fn) {
  const atual = _voos.get(chave);
  if (atual) return atual;
  const p = (async () => fn())();
  _voos.set(chave, p);
  const sai = () => { if (_voos.get(chave) === p) _voos.delete(chave); };
  p.then(sai, sai);
  return p;
}

// `promessa` ou, se o orçamento da rota acabar antes, ErroOrigem 'prazo'. Para trabalho que não recebe o `ctl` (o que já saiu termina
// sozinho, com o erro dele tratado pelo race).
export function dentroDoOrcamento(promessa, orc, origem = 'Jira') {
  let t;
  const estouro = new Promise((_, falha) => {
    t = setTimeout(() => falha(new ErroOrigem(`tempo esgotado — a leitura passou do tempo que tinha consultando o ${origem}.`, { codigo: 'prazo', origem })), Math.min(PRAZO_TETO_MS, orc.resta()));
  });
  return Promise.race([promessa, estouro]).finally(() => clearTimeout(t));
}

// Erro → resposta da rota. O que não é ErroOrigem responde como sempre: 500 { erro }.
const HTTP_DO_CODIGO = { prazo: 504, limite: 503, rede: 502 };
export function erroHttp(err) {
  const status = err instanceof ErroOrigem ? HTTP_DO_CODIGO[err.codigo] : 0;
  if (status) return { status, corpo: { erro: err.message, codigo: err.codigo } };
  return { status: 500, corpo: { erro: String(err && err.message ? err.message : err) } };
}
