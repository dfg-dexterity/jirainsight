#!/usr/bin/env node
// versiona-estaticos.mjs — 🔖 coloca a VERSÃO DO CONTEÚDO no endereço dos estáticos (2026-11-29, T5 do plano login-perf).
//
// O painel é estático e sem build: os módulos /js/NN-nome.js e os CSS de /css/ não tinham versão no endereço, então a cada
// visita o navegador revalidava os ~60 arquivos (60 idas condicionais) e o service worker os buscava na rede primeiro.
// Aqui cada <script src> e <link href> local de /js/ e /css/ ganha `?v=<10 primeiros hex do sha256 do conteúdo>`:
// o endereço só muda quando o arquivo muda, então o `vercel.json` pode mandar `immutable` e o `sw.js` servir do cache primeiro.
//
//   node scripts/versiona-estaticos.mjs            reescreve as tags (idempotente: rodar 2× não muda nada)
//   node scripts/versiona-estaticos.mjs --check    NÃO escreve; sai com 1 listando o que está desatualizado
//   --raiz <dir>  (ou VERSIONA_RAIZ)               pasta a varrer; padrão: ./public (o gate roda na raiz do repositório)
//
// Regras: só mexe em `<script src>` e `<link href>` cujo alvo é um arquivo local de js/ ou css/ (caminho absoluto "/js/x.js" ou
// relativo ao .html); URL externa (CDN), "//host", "data:" e qualquer outro caminho ficam como estão; arquivo que não existe é
// avisado e a tag não é tocada; um `?v=` antigo é trocado pelo novo; ordem e número das tags não mudam.
// Depois de mexer em QUALQUER arquivo de public/js ou public/css: `npm run versiona` (o gate `check-versoes` reprova o esquecimento).
import { readFileSync, writeFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const VERSAO_TAM = 10;

export function versaoDe(buf) {
  return createHash('sha256').update(buf).digest('hex').slice(0, VERSAO_TAM);
}

// Todos os .html sob a raiz (recursivo), em ordem estável.
export function listaHtml(raiz) {
  const out = [];
  const anda = (d) => {
    for (const n of readdirSync(d).sort()) {
      if (n === 'node_modules' || n.startsWith('.')) continue;
      const p = path.join(d, n);
      const st = statSync(p);
      if (st.isDirectory()) anda(p);
      else if (n.endsWith('.html')) out.push(p);
    }
  };
  anda(raiz);
  return out;
}

const RE_TAG = /<(script|link)\b[^>]*>/gi;
const RE_ATTR = (a) => new RegExp('(\\b' + a + '\\s*=\\s*)(["\'])([^"\']*)\\2', 'i');
const RE_EXTERNA = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;     // https:, data:, //cdn…, mailto: …

// Resolve o valor de um src/href para um arquivo local de js/ ou css/; null = não é da nossa conta.
function alvoLocal(raiz, arqHtml, valor) {
  const v = String(valor).trim();
  if (!v || RE_EXTERNA.test(v) || v[0] === '#') return null;
  const m = /^([^?#]*)(\?[^#]*)?(#.*)?$/.exec(v);
  const base = m[1];
  const abs = base[0] === '/' ? path.join(raiz, base) : path.resolve(path.dirname(arqHtml), base);
  const rel = path.relative(raiz, abs).split(path.sep).join('/');
  if (rel.startsWith('..') || !/^(?:js|css)\/.+\.(?:js|css)$/.test(rel)) return null;
  return { base, query: m[2] || '', hash: m[3] || '', abs, rel };
}

// Varre os .html; devolve o relatório e, com `escreve`, grava as tags reescritas.
export function processa(raiz, { escreve = false } = {}) {
  const rel = { raiz, htmls: [], tags: 0, trocadas: 0, semVersao: [], desatualizadas: [], ausentes: [], escritos: [] };
  const memo = new Map();
  const hashDe = (abs) => { if (!memo.has(abs)) memo.set(abs, existsSync(abs) ? versaoDe(readFileSync(abs)) : null); return memo.get(abs); };
  for (const arq of listaHtml(raiz)) {
    const src = readFileSync(arq, 'utf8');
    const nome = path.relative(raiz, arq).split(path.sep).join('/');
    let n = 0;
    const novo = src.replace(RE_TAG, (tag, nomeTag) => {
      const attr = nomeTag.toLowerCase() === 'script' ? 'src' : 'href';
      const a = RE_ATTR(attr).exec(tag);
      if (!a) return tag;
      const t = alvoLocal(raiz, arq, a[3]);
      if (!t) return tag;
      rel.tags++; n++;
      const h = hashDe(t.abs);
      if (h === null) { rel.ausentes.push({ html: nome, valor: a[3], arquivo: t.rel }); return tag; }
      const atual = /^\?v=([0-9a-f]+)$/.exec(t.query);
      if (!t.query) rel.semVersao.push({ html: nome, valor: a[3], arquivo: t.rel, esperado: h });
      else if (!atual || atual[1] !== h) rel.desatualizadas.push({ html: nome, valor: a[3], arquivo: t.rel, atual: atual ? atual[1] : t.query, esperado: h });
      const valorNovo = t.base + '?v=' + h + t.hash;
      if (valorNovo === a[3]) return tag;
      rel.trocadas++;
      return tag.replace(a[0], a[1] + a[2] + valorNovo + a[2]);
    });
    rel.htmls.push({ html: nome, tags: n });
    if (escreve && novo !== src) { writeFileSync(arq, novo); rel.escritos.push(nome); }
  }
  return rel;
}

// Lista humana do que está fora do lugar (usada pelo --check e pelo gate).
export function problemas(rel) {
  const l = [];
  for (const x of rel.semVersao) l.push(`${x.html}: "${x.valor}" está SEM ?v= (esperado ?v=${x.esperado})`);
  for (const x of rel.desatualizadas) l.push(`${x.html}: "${x.valor}" está com v=${x.atual} mas o conteúdo de ${x.arquivo} é v=${x.esperado}`);
  for (const x of rel.ausentes) l.push(`${x.html}: "${x.valor}" aponta para ${x.arquivo}, que não existe`);
  return l;
}

export function raizDosArgs(argv, env = process.env) {
  const i = argv.indexOf('--raiz');
  const r = i >= 0 ? argv[i + 1] : (env.VERSIONA_RAIZ || 'public');
  return path.resolve(r);
}

const direto = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (direto) {
  const argv = process.argv.slice(2);
  const raiz = raizDosArgs(argv);
  const soConfere = argv.includes('--check');
  if (!existsSync(raiz)) { console.error(`✗ pasta não encontrada: ${raiz}`); process.exit(2); }
  const rel = processa(raiz, { escreve: !soConfere });
  const nArq = rel.htmls.filter((h) => h.tags).length;
  rel.ausentes.forEach((x) => console.warn(`  ! ${x.html}: "${x.valor}" aponta para ${x.arquivo}, que não existe — tag não alterada`));
  if (soConfere) {
    const l = problemas(rel).filter((p) => !p.endsWith('que não existe'));
    if (l.length) { console.error('✗ estáticos com versão desatualizada (rode npm run versiona):'); l.forEach((p) => console.error('  ✗ ' + p)); process.exit(1); }
    console.log(`✓ ${rel.tags} tag(s) de /js e /css em ${nArq} arquivo(s) html já estão com a versão do conteúdo.`);
  } else {
    console.log(`🔖 ${rel.tags} tag(s) de /js e /css em ${nArq} arquivo(s) html · ${rel.trocadas} trocada(s)${rel.trocadas ? ' (' + rel.escritos.join(', ') + ')' : ' — nada mudou'}.`);
  }
}
