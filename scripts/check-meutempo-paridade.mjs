#!/usr/bin/env node
// Gate de PARIDADE do ⏳ Meu tempo: a NOTA DE QUALIDADE DOS REGISTROS que o painel mostra (public/js/09b-meu-tempo.js → mtpQualidade) tem de ser a MESMA que o
// servidor manda no resumo semanal do Teams (api/_lib/meuTempo.js → mtpQualidade) — senão a pessoa veria "71/100" na tela e "64/100" na mensagem da sexta.
// Roda em `npm run check`.
//
// Como: carrega o 09b de verdade num `vm` com stubs mínimos de DOM (só as duas linhas de listeners do fim do arquivo tocam o `document`) e, para cada conjunto
// de worklogs, passa os MESMOS dados às duas funções e compara o JSON inteiro (nota, partes, problemas, recs). Conjuntos (≥ 10): vazio; sem comentário;
// comentários genéricos; blocos de 8h; mais de 8h; todos na mesma hora (sem horário); sem épico; ticket de título curto; misto; comentários repetidos; sem data
// nem ticket; e 500 worklogs aleatórios (semente fixa). Sem rede.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { mtpQualidade as noServidor } from '../api/_lib/meuTempo.js';

const arq = new URL('../public/js/09b-meu-tempo.js', import.meta.url).pathname;
const el = { addEventListener() {}, getAttribute: () => null, hasAttribute: () => false };
const sandbox = { document: { getElementById: () => el, addEventListener() {} }, console };
const ctx = vm.createContext(sandbox);
try { new vm.Script(readFileSync(arq, 'utf8'), { filename: arq }).runInContext(ctx); } catch (e) { console.error(`✗ não consegui carregar ${arq} no vm: ${e.message}`); process.exit(1); }
if (vm.runInContext('typeof mtpQualidade', ctx) !== 'function') { console.error('✗ mtpQualidade não existe no 09b-meu-tempo.js'); process.exit(1); }
const noPainel = (wl, resumos) => { ctx.__wl = JSON.parse(JSON.stringify(wl)); ctx.__rs = JSON.parse(JSON.stringify(resumos)); return vm.runInContext('mtpQualidade(__wl, __rs)', ctx); };

// ---- conjuntos ----
const dh = (dia, hh) => `${dia}T${String(hh).padStart(2, '0')}:00:00.000-0300`;
const w = (k, h, o) => ({ a: 'A1', s: Math.round(h * 3600), d: dh('2026-12-01', 9), p: 'ACME', t: 'Tarefa', k, e: 'ACME-100', c: 'Ajuste da regra de cálculo do relatório mensal após teste com o cliente', ...(o || {}) });
const semente = (() => { let x = 12345; return () => { x = (x * 1664525 + 1013904223) % 4294967296; return x / 4294967296; }; })();
const COM = ['', 'ok', 'Reunião', 'ajustes', 'Revisão do documento de requisitos com a área financeira', 'Teste integrado do fluxo de aprovação e correção de dois defeitos', 'diversos', 'Configuração da integração com o banco para a carga diária de extratos', 'x'];
const RESUMOS_BASE = { 'ACME-1': 'Reunião', 'ACME-2': 'Ajuste de relatório de contas a pagar para o cliente final', 'ACME-3': 'Diversos', 'ACME-4': 'Implementação da carga de extratos bancários' };
const aleat = Array.from({ length: 500 }, () => {
  const dia = `2026-12-${String(1 + Math.floor(semente() * 5)).padStart(2, '0')}`;
  const h = [0.25, 0.5, 1, 1.5, 2, 4, 8, 9][Math.floor(semente() * 8)];
  return w(`ACME-${1 + Math.floor(semente() * 40)}`, h, { d: dh(dia, 7 + Math.floor(semente() * 12)), c: COM[Math.floor(semente() * COM.length)], e: semente() < 0.4 ? '' : 'ACME-100' });
});
const CONJUNTOS = [
  ['vazio', [], {}],
  ['sem comentário', [w('ACME-1', 2, { c: '' }), w('ACME-2', 3, { c: '' })], {}],
  ['comentários genéricos', [w('ACME-1', 1, { c: 'reunião' }), w('ACME-1', 1, { c: 'ajustes' }), w('ACME-2', 2, { c: 'diversos' }), w('ACME-2', 2, { c: 'ok feito' })], {}],
  ['blocos de 8h', [1, 2, 3, 4, 5].map((i) => w(`ACME-${i}`, 8, { d: dh(`2026-12-0${i}`, 9 + i) })), RESUMOS_BASE],
  ['mais de 8h', [w('ACME-1', 9), w('ACME-2', 10, { d: dh('2026-12-02', 11) }), w('ACME-3', 1, { d: dh('2026-12-03', 14) })], {}],
  ['todos na mesma hora', [1, 2, 3, 4].map((i) => w(`ACME-${i}`, 2, { d: dh(`2026-12-0${i}`, 9) })), {}],
  ['sem épico (a correção da linha 59)', [w('ACME-1', 6, { e: '' }), w('ACME-2', 2, { e: 'ACME-100', d: dh('2026-12-02', 11) }), w('ACME-3', 1, { e: '', d: dh('2026-12-03', 15) })], {}],
  ['ticket de título curto', [w('ACME-1', 4, { d: dh('2026-12-01', 10) }), w('ACME-2', 4, { d: dh('2026-12-02', 13) })], { 'ACME-1': 'Dev', 'ACME-2': 'Suporte' }],
  ['misto', [w('ACME-1', 0.5, { c: 'ok', e: '' }), w('ACME-2', 3, { d: dh('2026-12-02', 8) }), w('ACME-3', 8, { d: dh('2026-12-03', 9), c: '' }), w('ACME-4', 1.5, { d: dh('2026-12-04', 16), c: 'Reunião com o cliente para validar o escopo da fase 2 e priorizar o backlog' })], RESUMOS_BASE],
  ['comentários repetidos', [1, 2, 3, 4, 5].map((i) => w('ACME-2', 1, { d: dh(`2026-12-0${i}`, 8 + i), c: 'Atendimento de chamados do suporte de nível dois' })), RESUMOS_BASE],
  ['83% das horas numa hora só (limite do horário)', [w('ACME-1', 5, { d: dh('2026-12-01', 9) }), w('ACME-2', 0.4, { d: dh('2026-12-02', 10) }), w('ACME-3', 0.3, { d: dh('2026-12-03', 11) }), w('ACME-4', 0.3, { d: dh('2026-12-04', 14) })], {}],
  ['sem data nem ticket', [{ a: 'A1', s: 3600, p: 'X', c: 'Comentário qualquer de teste do gate' }, { a: 'A1', s: 7200, d: '', k: '', e: '' }], {}],
  ['500 aleatórios (semente fixa)', aleat, Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`ACME-${i + 1}`, i % 3 === 0 ? 'Diversos' : i % 3 === 1 ? 'Rev' : 'Implementação do módulo de conciliação bancária']))],
];

const erros = []; let n = 0;
for (const [nome, wl, resumos] of CONJUNTOS) {
  n += 1;
  const a = JSON.stringify(noPainel(wl, resumos)); const b = JSON.stringify(noServidor(JSON.parse(JSON.stringify(wl)), JSON.parse(JSON.stringify(resumos))));
  if (a !== b) erros.push(`✗ "${nome}": o painel e o servidor calculam notas diferentes\n    painel:   ${a.slice(0, 400)}\n    servidor: ${b.slice(0, 400)}`);
}
if (erros.length) { console.error(`✗ meutempo-paridade: ${erros.length} de ${n} conjuntos divergem (public/js/09b-meu-tempo.js × api/_lib/meuTempo.js)\n${erros.join('\n')}`); process.exit(1); }
console.log(`✓ meutempo-paridade: ${n} conjuntos — a nota de qualidade do painel e a do resumo semanal são idênticas`);
