#!/usr/bin/env node
// Gate de ENTREGA: garante que cada entrega revise o 🗺️ Roadmap e as ✨ Novidades
// (acordo com o usuário — CLAUDE.md). Roda em `npm run check` e na CI a cada PR.
//
// Sem build e sem framework, o roadmap é só um array em public/js/05-novidades-roadmap.js
// — fácil de esquecer. Aqui ele deixa de depender de memória: se entrou novidade e a
// data de revisão do roadmap ficou para trás, a verificação falha e o PR fica vermelho.
import { readFileSync, existsSync } from 'node:fs';

const ARQ = 'public/js/05-novidades-roadmap.js';
const srcNov = readFileSync(ARQ, 'utf8');
const erros = [];
const RE_DATA = /^\d{4}-\d{2}-\d{2}$/;

// Extrai o literal de `const NOME=<literal>;` respeitando aspas, crases e escapes
// (os textos das novidades têm HTML, aspas e parênteses à vontade).
function literalDe(nome, fonte) {
  const src = fonte === undefined ? srcNov : fonte;
  const i = src.indexOf(`const ${nome}=`);
  if (i < 0) return null;
  let p = i + `const ${nome}=`.length;
  const ini = p;
  let prof = 0; let aspa = ''; let escapa = false;
  for (; p < src.length; p += 1) {
    const c = src[p];
    if (escapa) { escapa = false; continue; }
    if (aspa) {
      if (c === '\\') escapa = true;
      else if (c === aspa) aspa = '';
      continue;
    }
    if (c === "'" || c === '"' || c === '`') { aspa = c; continue; }
    if (c === '[' || c === '{' || c === '(') prof += 1;
    else if (c === ']' || c === '}' || c === ')') prof -= 1;
    else if (c === ';' && prof === 0) break;
  }
  const bruto = src.slice(ini, p).trim();
  try { return new Function(`return (${bruto})`)(); }
  catch (e) { erros.push(`${nome}: não consegui ler o literal (${e.message}).`); return null; }
}

const NOVIDADES = literalDe('NOVIDADES');
const ROADMAP = literalDe('ROADMAP');
const NOV_VER = literalDe('NOV_VER');
const ROADMAP_REV = literalDe('ROADMAP_REV');

if (!Array.isArray(NOVIDADES) || !NOVIDADES.length) erros.push('NOVIDADES não encontrado (ou vazio) em ' + ARQ);
if (!Array.isArray(ROADMAP) || !ROADMAP.length) erros.push('ROADMAP não encontrado (ou vazio) em ' + ARQ);
if (typeof NOV_VER !== 'string') erros.push('NOV_VER não encontrado em ' + ARQ);
if (typeof ROADMAP_REV !== 'string') {
  erros.push('ROADMAP_REV não encontrado em ' + ARQ
    + ' — acrescente `const ROADMAP_REV=\'AAAA-MM-DD\';` logo acima de `const ROADMAP=[`.');
}

if (Array.isArray(NOVIDADES) && NOVIDADES.length) {
  NOVIDADES.forEach((n, i) => {
    if (!Array.isArray(n) || n.length < 2) { erros.push(`NOVIDADES[${i}]: use o formato ['AAAA-MM-DD','texto'].`); return; }
    if (!RE_DATA.test(String(n[0]))) erros.push(`NOVIDADES[${i}]: data inválida "${n[0]}" (use AAAA-MM-DD).`);
    if (!String(n[1] || '').trim()) erros.push(`NOVIDADES[${i}]: texto vazio.`);
  });
  for (let i = 1; i < NOVIDADES.length; i += 1) {
    if (String(NOVIDADES[i - 1][0]) < String(NOVIDADES[i][0])) {
      erros.push(`NOVIDADES fora de ordem: ${NOVIDADES[i - 1][0]} vem antes de ${NOVIDADES[i][0]} — a mais recente fica no topo.`);
      break;
    }
  }
}

const ULTIMA = (Array.isArray(NOVIDADES) && NOVIDADES.length && RE_DATA.test(String(NOVIDADES[0][0])))
  ? String(NOVIDADES[0][0]) : '';

// --- A GARANTIA: entrega nova ⇒ roadmap revisado na mesma data ---
// ROADMAP_REV = 'AAAA-MM-DD' ou 'AAAA-MM-DD.N' (N-ésima revisão do dia — desde 2026-10-03 todo COMMIT revisa
// o roadmap, conferido por scripts/check-roadmap-commits.mjs, e o sufixo é o que permite carimbar de novo no
// mesmo dia). A data pode passar da última novidade (revisão sem entrega nova), mas nunca ficar para trás.
const RE_REV = /^(\d{4}-\d{2}-\d{2})(?:\.(\d{1,3}))?$/;
const REV_DIA = typeof ROADMAP_REV === 'string' && RE_REV.test(ROADMAP_REV) ? ROADMAP_REV.slice(0, 10) : '';
if (ULTIMA && typeof ROADMAP_REV === 'string') {
  const amanha = new Date(Date.now() + 36 * 3600 * 1000).toISOString().slice(0, 10);   // folga de fuso
  if (!REV_DIA) {
    erros.push(`ROADMAP_REV inválido ("${ROADMAP_REV}") — use AAAA-MM-DD (ou AAAA-MM-DD.2, .3… para revisar de novo no mesmo dia).`);
  } else if (REV_DIA > amanha) {
    erros.push(`ROADMAP_REV (${ROADMAP_REV}) está no futuro — carimbe com a data de hoje.`);
  } else if (REV_DIA < ULTIMA) {
    erros.push([
      `🗺️ ROADMAP NÃO REVISADO NESTA ENTREGA: a última novidade é de ${ULTIMA} e o roadmap foi revisado em ${ROADMAP_REV}.`,
      `     Antes de fechar a entrega, releia o array ROADMAP em ${ARQ}:`,
      '       • tire (ou mova) o que esta entrega concluiu;',
      '       • mova o que mudou de estágio entre fazendo / planejado / avaliacao;',
      '       • acrescente os pedidos novos do usuário;',
      `       • e carimbe \`const ROADMAP_REV='${ULTIMA}';\` — mesmo que nada mais mude, a data confirma que a lista foi revista.`,
    ].join('\n'));
  }
}

// NOV_VER precisa acompanhar a última novidade (é o que reacende o indicador ✨).
if (ULTIMA && typeof NOV_VER === 'string' && !NOV_VER.startsWith(ULTIMA)) {
  erros.push(`NOV_VER ("${NOV_VER}") não corresponde à última novidade (${ULTIMA}) — use "${ULTIMA}.1" (ou .2, .3… no mesmo dia).`);
}

// Sanidade do roadmap: id estável (chave da sincronização com a base do Notion — processo TI-14-024),
// estágio válido, título e descrição preenchidos, sem repetidos.
if (Array.isArray(ROADMAP)) {
  const ESTAGIOS = new Set(['fazendo', 'planejado', 'avaliacao']);
  const vistos = new Set();
  const ids = new Set();
  const RE_ID = /^R\d{3,}$/;
  ROADMAP.forEach((x, i) => {
    if (!x || typeof x !== 'object') { erros.push(`ROADMAP[${i}]: item inválido.`); return; }
    if (!RE_ID.test(String(x.id || ''))) erros.push(`ROADMAP[${i}] ("${String(x.t || '').slice(0, 40)}"): id ausente ou fora do padrão — use id:'R###' (o próximo número livre; o id nunca muda nem é reaproveitado: é a chave da base do Notion).`);
    else if (ids.has(x.id)) erros.push(`ROADMAP: id repetido — ${x.id} ("${String(x.t || '').slice(0, 40)}").`);
    ids.add(x.id);
    if (!ESTAGIOS.has(x.s)) erros.push(`ROADMAP[${i}] ("${String(x.t || '').slice(0, 40)}"): estágio "${x.s}" inválido — use fazendo, planejado ou avaliacao.`);
    if (!String(x.t || '').trim()) erros.push(`ROADMAP[${i}]: título (t) vazio.`);
    if (!String(x.d || '').trim()) erros.push(`ROADMAP[${i}] ("${String(x.t || '').slice(0, 40)}"): descrição (d) vazia — explique o que é, para quem lê o roadmap na tela.`);
    const chave = String(x.t || '').trim().toLowerCase();
    if (chave && vistos.has(chave)) erros.push(`ROADMAP: item repetido — "${x.t}".`);
    vistos.add(chave);
  });
}

// --- 🧭 NAVEGAÇÃO POR PERFIL: o catálogo NAVCAT é a fonte de verdade (acordo de 2026-09-13) ---
// Toda vista de VISTAS precisa estar no NAVCAT (senão não aparece na busca nem tem área); toda linha
// do NAVCAT precisa apontar para uma área conhecida (AREAS) e para uma vista existente; todo
// data-v do index.html precisa ser uma vista; e slug aposentado (VISTA_ALIAS) não pode continuar
// em VISTAS nem no menu — é assim que os links antigos param de quebrar em silêncio.
try {
  const srcNav = readFileSync('public/js/26-navegacao.js', 'utf8');
  const srcUrl = readFileSync('public/js/29-url-topo.js', 'utf8');
  const srcNuc = readFileSync('public/js/01-nucleo.js', 'utf8');
  const html = readFileSync('public/index.html', 'utf8');
  const NAVCAT = literalDe('NAVCAT', srcNav) || [];
  const VISTAS = literalDe('VISTAS', srcUrl) || [];
  const ALIAS = literalDe('VISTA_ALIAS', srcUrl) || {};
  const AREAS = literalDe('AREAS', srcNuc) || {};
  const slugsCat = new Set(NAVCAT.map((c) => c[0]));
  VISTAS.forEach((v) => { if (!slugsCat.has(v)) erros.push(`🧭 NAVCAT: a vista "${v}" (VISTAS) não está no catálogo de telas — acrescente a linha [slug, rótulo, área, palavras-chave] em 26-navegacao.js.`); });
  NAVCAT.forEach((c, i) => {
    if (!Array.isArray(c) || c.length < 4) { erros.push(`🧭 NAVCAT[${i}]: use [slug, rótulo, área, palavras-chave].`); return; }
    if (!AREAS[c[2]]) erros.push(`🧭 NAVCAT "${c[0]}": área "${c[2]}" desconhecida — use uma das de AREAS (${Object.keys(AREAS).join(', ')}).`);
    if (!String(c[0]).startsWith('acao:') && !VISTAS.includes(c[0])) erros.push(`🧭 NAVCAT "${c[0]}": não é uma vista de VISTAS (29-url-topo.js).`);
    if (ALIAS[c[0]]) erros.push(`🧭 NAVCAT "${c[0]}": slug aposentado (VISTA_ALIAS) ainda no catálogo.`);
  });
  Object.keys(ALIAS).forEach((v) => {
    if (VISTAS.includes(v)) erros.push(`🧭 VISTA_ALIAS "${v}": slug aposentado ainda está em VISTAS — tire de lá (o alias já leva para "${ALIAS[v].v}").`);
    if (!VISTAS.includes(ALIAS[v].v)) erros.push(`🧭 VISTA_ALIAS "${v}" aponta para "${ALIAS[v].v}", que não existe em VISTAS.`);
  });
  const menu = html.slice(html.indexOf('id="seg-vista"'), html.indexOf('id="btn-paleta"'));
  [...menu.matchAll(/data-v="([a-z]+)"/g)].map((m) => m[1]).forEach((v) => {
    if (!VISTAS.includes(v)) erros.push(`🧭 index.html: o menu aponta para "${v}", que não é uma vista de VISTAS.`);
  });
  [...menu.matchAll(/data-area="([a-z]+)"/g)].map((m) => m[1]).forEach((a) => {
    if (!AREAS[a]) erros.push(`🧭 index.html: grupo do menu com área "${a}" desconhecida (AREAS).`);
  });
  // 🗂 Grupos de abas (fase 2): a tela principal do grupo está no menu; cada aba é uma vista viva (ou uma
  // ação metas/log); uma vista não pode ser aba de dois grupos para a mesma audiência.
  const ABAS = literalDe('ABAS', srcNav) || [];
  const vistoAba = new Map();
  const menuVistas = new Set([...menu.matchAll(/data-v="([a-z]+)"/g)].map((m) => m[1]));
  ABAS.forEach((g) => {
    if (!g || !g.id || !Array.isArray(g.abas) || g.abas.length < 2) { erros.push(`🗂 ABAS: grupo inválido (${JSON.stringify(g && g.id)}) — precisa de id e ao menos 2 abas.`); return; }
    if (!VISTAS.includes(g.id)) erros.push(`🗂 ABAS "${g.id}": a tela principal do grupo não é uma vista de VISTAS.`);
    if (!menuVistas.has(g.id) && !html.includes(`id="btn-mais-${g.id}"`)) erros.push(`🗂 ABAS "${g.id}": a tela principal do grupo não está no menu (index.html, barra ou ⋯ Mais) — é a única entrada do grupo.`);
    g.abas.forEach((a) => {
      if (a.acao) { if (!['metas', 'log'].includes(a.acao)) erros.push(`🗂 ABAS "${g.id}": ação "${a.acao}" desconhecida (metas|log).`); return; }
      if (!VISTAS.includes(a.v)) erros.push(`🗂 ABAS "${g.id}": a aba "${a.v}" não é uma vista de VISTAS.`);
      const chave = `${a.v}|${a.aud || ''}`;
      if (vistoAba.has(chave)) erros.push(`🗂 ABAS: a vista "${a.v}"${a.aud ? ` (aud ${a.aud})` : ''} é aba de dois grupos (${vistoAba.get(chave)} e ${g.id}).`);
      vistoAba.set(chave, g.id);
    });
  });
  if (!erros.some((e) => e.startsWith('🗂'))) console.log(`Abas: ✓ ${ABAS.length} grupo(s) · ${ABAS.reduce((s, g) => s + g.abas.length, 0)} aba(s)`);
  if (!erros.some((e) => e.startsWith('🧭'))) console.log(`Navegação: ✓ ${VISTAS.length} vistas · ${NAVCAT.length} entradas no catálogo · ${Object.keys(ALIAS).length} alias · áreas ${Object.keys(AREAS).join('/')}`);
} catch (e) { erros.push(`🧭 Navegação: não consegui conferir NAVCAT × VISTAS × index.html (${e.message}).`); }

// ---- vercel.json: o schema da Vercel RECUSA propriedade desconhecida ----
// Aprendido na marra em 2026-09-26: um "comment" dentro de um bloco de headers passou
// no JSON.parse, passou no gate e só quebrou no DEPLOY DE PRODUÇÃO ("should NOT have
// additional property"). JSON não tem comentário — a explicação vai para o README.
try {
  const vj = JSON.parse(readFileSync('vercel.json', 'utf8'));
  const PERMITIDO = {
    headers: ['source', 'headers', 'has', 'missing'],
    redirects: ['source', 'destination', 'permanent', 'statusCode', 'has', 'missing'],
    rewrites: ['source', 'destination', 'has', 'missing'],
  };
  Object.entries(PERMITIDO).forEach(([secao, chaves]) => {
    (Array.isArray(vj[secao]) ? vj[secao] : []).forEach((regra, i) => {
      Object.keys(regra || {}).forEach((k) => {
        if (!chaves.includes(k)) {
          erros.push(`🔧 vercel.json ${secao}[${i}]: a propriedade "${k}" não existe no schema da Vercel `
            + `(o deploy de produção falha). Permitidas: ${chaves.join(', ')}.`);
        }
      });
    });
  });
  // `has`/`missing` (2026-11-29: a regra imutável de /js e /css só vale com `?v=`): cada condição é {type, key[, value]} do schema da Vercel
  const TIPOS_HAS = ['header', 'cookie', 'host', 'query'];
  Object.keys(PERMITIDO).forEach((secao) => {
    (Array.isArray(vj[secao]) ? vj[secao] : []).forEach((regra, i) => {
      ['has', 'missing'].forEach((campo) => {
        if (regra[campo] === undefined) return;
        const lista = Array.isArray(regra[campo]) ? regra[campo] : null;
        if (!lista || !lista.length) { erros.push(`🔧 vercel.json ${secao}[${i}].${campo}: precisa ser uma lista não vazia de {type, key, value?}.`); return; }
        lista.forEach((c, j) => {
          const ok = c && typeof c === 'object' && TIPOS_HAS.includes(c.type)
            && Object.keys(c).every((k) => ['type', 'key', 'value'].includes(k))
            && (c.type === 'host' ? typeof c.value === 'string' : typeof c.key === 'string' && c.key)
            && (c.value === undefined || typeof c.value === 'string');
          if (!ok) erros.push(`🔧 vercel.json ${secao}[${i}].${campo}[${j}]: condição inválida (type ∈ ${TIPOS_HAS.join('/')}, key string — host usa só value —, value string opcional).`);
        });
      });
    });
  });
  if (!erros.some((e) => e.startsWith('🔧'))) {
    const n = Object.keys(PERMITIDO).reduce((s, k) => s + (Array.isArray(vj[k]) ? vj[k].length : 0), 0);
    console.log(`vercel.json: ✓ ${n} regra(s) de headers/redirects/rewrites sem propriedade fora do schema`);
  }
} catch (e) { erros.push(`🔧 vercel.json: não consegui conferir (${e.message}).`); }

// ---- 📱 mobile.css: a camada do celular não pode encostar no desktop ----
// Toda regra fica dentro de @media com condição de celular/toque (max-width, pointer:coarse,
// hover:none) — é isso que garante que o computador não muda um pixel. E ela carrega DEPOIS
// do app.css, senão perde os empates de especificidade.
try {
  const css = readFileSync('public/css/mobile.css', 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')                       // comentários
    .replace(/'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"/g, '""'); // strings (content:'{' não conta chave)
  const MOBILE = /max-width|pointer\s*:\s*coarse|hover\s*:\s*none/;
  let prof = 0, ini = 0, nMedia = 0;
  for (let i = 0; i < css.length; i++) {
    const ch = css[i];
    if (ch === '{') {
      if (prof === 0) {
        const pre = css.slice(ini, i).trim();
        if (!pre.startsWith('@media')) erros.push(`📱 mobile.css: "${pre.slice(0, 60)}" está fora de @media — toda regra desta folha fica dentro de uma media query de celular (o desktop não pode mudar).`);
        else if (!MOBILE.test(pre)) erros.push(`📱 mobile.css: "${pre.slice(0, 60)}" não é condição de celular/toque (use max-width, pointer:coarse ou hover:none).`);
        else nMedia++;
      }
      prof++;
    } else if (ch === '}') { prof--; if (prof === 0) ini = i + 1; if (prof < 0) { erros.push('📱 mobile.css: chave "}" sobrando.'); break; } }
  }
  if (prof > 0) erros.push('📱 mobile.css: chave "{" sem fechar.');
  if (css.slice(ini).trim()) erros.push(`📱 mobile.css: texto solto no fim ("${css.slice(ini).trim().slice(0, 40)}").`);
  const html = readFileSync('public/index.html', 'utf8');
  const pApp = html.indexOf('href="/css/app.css'), pMob = html.indexOf('href="/css/mobile.css');
  if (pMob < 0) erros.push('📱 index.html não carrega /css/mobile.css.');
  else if (pMob < pApp) erros.push('📱 index.html: /css/mobile.css precisa vir DEPOIS de /css/app.css (vence os empates pela ordem).');
  if (!erros.some((e) => e.startsWith('📱'))) console.log(`Mobile: ✓ mobile.css com ${nMedia} bloco(s) @media, todos de celular/toque, carregado depois do app.css`);
} catch (e) { erros.push(`📱 mobile.css: não consegui conferir (${e.message}).`); }

// ---- 🍎 ipad.css: a camada do iPad também não pode encostar no desktop (mouse) nem no celular ----
// Toda regra fica dentro de @media de TABLET COM TOQUE (hover:none + pointer:coarse + min-width 761/1024), do modo instalado
// (display-mode: standalone) ou de (pointer:coarse); @container só dentro deles; carrega depois do mobile.css.
try {
  const css = readFileSync('public/css/ipad.css', 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"/g, '""');
  const norm = (m) => m.replace(/^@media\s+/, '').replace(/\s*:\s*/g, ':').replace(/\s+/g, ' ').trim();
  const PERMITIDAS = [
    /^(screen and )?\(hover:none\) and \(pointer:coarse\) and \(min-width:(761|1024)px\)( and \(max-width:\d+px\))?$/,
    /^\(display-mode:standalone\)( and \(orientation:(portrait|landscape)\))?$/,
    /^\(pointer:coarse\)$/,                       // SÓ como contêiner do espelho aninhado 601–760 (abaixo): regra direta alcançaria o iPhone
    /^\(pointer:coarse\) and \(min-width:601px\)$/,
  ];
  // @media aninhado: só o espelho do Split View 2/3 dentro de (pointer:coarse)
  const ANINHADAS = [[/^\(pointer:coarse\)$/, /^\(min-width:601px\) and \(max-width:760px\)$/]];
  let prof = 0, ini = 0, nMedia = 0, nContainer = 0, externa = '';
  for (let i = 0; i < css.length; i++) {
    const ch = css[i];
    if (ch === '{') {
      const pre = css.slice(ini, i).trim();
      if (prof === 0) {
        if (/^@container/.test(pre)) erros.push(`🍎 ipad.css: "${pre.slice(0, 60)}" — @container só pode aparecer DENTRO de um @media permitido.`);
        else if (!pre.startsWith('@media')) erros.push(`🍎 ipad.css: "${pre.slice(0, 60)}" está fora de @media — toda regra desta folha fica dentro de uma media query de tablet com toque (o computador com mouse não pode mudar).`);
        else if (!PERMITIDAS.some((re) => re.test(norm(pre)))) erros.push(`🍎 ipad.css: "${pre.slice(0, 90)}" não é uma media permitida — use (hover:none) and (pointer:coarse) and (min-width:761px|1024px), (display-mode: standalone) ou (pointer:coarse) and (min-width:601px).`);
        else { nMedia++; externa = norm(pre); }
      } else if (prof === 1) {
        if (/^@container/.test(pre)) nContainer++;
        else if (/^@media/.test(pre)) {
          if (!ANINHADAS.some(([ext, intRe]) => ext.test(externa) && intRe.test(norm(pre)))) erros.push(`🍎 ipad.css: "${pre.slice(0, 90)}" — @media aninhado só é permitido como (min-width:601px) and (max-width:760px) dentro de (pointer:coarse).`);
        } else if (externa === '(pointer:coarse)') erros.push(`🍎 ipad.css: regra "${pre.slice(0, 60)}" direta em @media (pointer:coarse) alcançaria o iPhone — use (pointer:coarse) and (min-width:601px), (display-mode: standalone) ou o espelho aninhado (min-width:601px) and (max-width:760px).`);
      }
      prof++;
      ini = i + 1;
    } else if (ch === ';' && prof <= 1) {
      const pre = css.slice(ini, i).trim();
      if (prof === 0 && pre) erros.push(`🍎 ipad.css: "${pre.slice(0, 60)}" — nada fora de @media (nem @import/@charset: o gate não consegue conferir o que uma folha importada faz no desktop).`);
      ini = i + 1;
    }
    else if (ch === '}') { prof--; ini = i + 1; if (prof < 0) { erros.push('🍎 ipad.css: chave "}" sobrando.'); break; } }
  }
  if (prof > 0) erros.push('🍎 ipad.css: chave "{" sem fechar.');
  if (css.slice(ini).trim()) erros.push(`🍎 ipad.css: texto solto no fim ("${css.slice(ini).trim().slice(0, 40)}").`);
  const html = readFileSync('public/index.html', 'utf8');
  const pApp = html.indexOf('href="/css/app.css'), pMob = html.indexOf('href="/css/mobile.css'), pIpad = html.indexOf('href="/css/ipad.css');
  if (pIpad < 0) erros.push('🍎 ipad.css: o index.html não carrega /css/ipad.css.');
  else if (!(pApp < pMob && pMob < pIpad)) erros.push('🍎 ipad.css: a ordem dos <link> precisa ser app.css → mobile.css → ipad.css (vence os empates pela ordem).');
  // telas de abertura (apple-touch-startup-image): o arquivo existe e a media não se repete
  const medias = new Set();
  for (const m of html.matchAll(/<link rel="apple-touch-startup-image" href="([^"]+)" media="([^"]+)"/g)) {
    if (!existsSync('public' + m[1])) erros.push(`🍎 index.html: tela de abertura "${m[1]}" não existe (rode node scripts/gera-splash.mjs).`);
    if (medias.has(m[2])) erros.push(`🍎 index.html: media de tela de abertura repetida (${m[2]}).`);
    medias.add(m[2]);
  }
  if (!erros.some((e) => e.startsWith('🍎'))) console.log(`iPad: ✓ ipad.css com ${nMedia} bloco(s) @media${nContainer ? ` (${nContainer} @container)` : ''}, só de tablet com toque/modo instalado, carregado depois do mobile.css · ${medias.size} telas de abertura`);
} catch (e) { erros.push(`🍎 ipad.css: não consegui conferir (${e.message}).`); }

console.log('Entrega (Novidades + Roadmap):');
if (erros.length) {
  erros.forEach((e) => console.error('  ✗ ' + e));
  console.error(`\n✗ ${erros.length} problema(s) na entrega.`);
  process.exit(1);
}
const porEstagio = ROADMAP.reduce((a, x) => { a[x.s] = (a[x.s] || 0) + 1; return a; }, {});
console.log(`  ✓ última novidade ${ULTIMA} · NOV_VER ${NOV_VER}`);
console.log(`  ✓ roadmap revisado em ${ROADMAP_REV} — ${ROADMAP.length} item(ns): `
  + `${porEstagio.fazendo || 0} em desenvolvimento, ${porEstagio.planejado || 0} planejado(s), ${porEstagio.avaliacao || 0} em avaliação`);
