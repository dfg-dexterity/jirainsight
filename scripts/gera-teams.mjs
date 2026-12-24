#!/usr/bin/env node
// 🪟 Pacote do app do Microsoft Teams (2026-12-22): teams/dexterity-hub-teams.zip = manifest.json + color.png (192) + outline.png (32).
//   node scripts/gera-teams.mjs            # monta o zip (determinístico: sem compressão, ordem e data fixas)
//   node scripts/gera-teams.mjs --check    # o zip commitado é igual ao remontado? campos e ícones conferidos (entra no `npm run check`)
//   node scripts/gera-teams.mjs --icones   # regera outline.png (Playwright/Chromium) e copia color.png
//   APP_URL=https://outro.host node scripts/gera-teams.mjs --saida /caminho/pacote.zip   # pacote de teste apontando para outro endereço
// Env: PLAYWRIGHT (caminho do módulo) · CHROMIUM (executável).
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import * as zlib from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = path.join(RAIZ, 'teams');
const ZIP = path.join(DIR, 'dexterity-hub-teams.zip');
const ORDEM = ['manifest.json', 'color.png', 'outline.png'];
const PRODUCAO = 'https://jirainsight.vercel.app';
const ICONE_192 = path.join(RAIZ, 'public/icons/icon-192.png');
const MARCA = path.join(RAIZ, 'public/icons/marca/dexterity-hub-mark-dark.svg');
const DOS_DATA = ((2026 - 1980) << 9) | (1 << 5) | 1;   // 2026-01-01 00:00 — fixa, para o zip ser reproduzível

const CRC_TAB = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (buf) => (typeof zlib.crc32 === "function" ? zlib.crc32(buf) >>> 0   // zlib.crc32 só existe a partir do Node 20.15 / 22.2
  : (buf.reduce((c, b) => CRC_TAB[(c ^ b) & 255] ^ (c >>> 8), 0xffffffff) ^ 0xffffffff) >>> 0);

function montaZip(arquivos) {
  const locais = []; const central = []; let off = 0;
  for (const { nome, dados } of arquivos) {
    const n = Buffer.from(nome, 'utf8'); const c = crc(dados);
    const l = Buffer.alloc(30);
    l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(20, 4); l.writeUInt16LE(DOS_DATA, 12);   // flags, método 0 e hora 0 já são zero
    l.writeUInt32LE(c, 14); l.writeUInt32LE(dados.length, 18); l.writeUInt32LE(dados.length, 22); l.writeUInt16LE(n.length, 26);
    locais.push(l, n, dados);
    const d = Buffer.alloc(46);
    d.writeUInt32LE(0x02014b50, 0); d.writeUInt16LE(20, 4); d.writeUInt16LE(20, 6); d.writeUInt16LE(DOS_DATA, 14);
    d.writeUInt32LE(c, 16); d.writeUInt32LE(dados.length, 20); d.writeUInt32LE(dados.length, 24); d.writeUInt16LE(n.length, 28); d.writeUInt32LE(off, 42);
    central.push(d, n);
    off += 30 + n.length + dados.length;
  }
  const cd = Buffer.concat(central); const fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0); fim.writeUInt16LE(arquivos.length, 8); fim.writeUInt16LE(arquivos.length, 10);
  fim.writeUInt32LE(cd.length, 12); fim.writeUInt32LE(off, 16);
  return Buffer.concat([...locais, cd, fim]);
}

const tamanhoPng = (buf) => (buf.length > 24 && buf.toString('ascii', 12, 16) === 'IHDR' ? [buf.readUInt32BE(16), buf.readUInt32BE(20)] : [0, 0]);
const arquivosDe = (manifesto) => ORDEM.map((nome) => ({ nome, dados: nome === 'manifest.json' && manifesto ? manifesto : readFileSync(path.join(DIR, nome)) }));

function problemas() {
  const p = []; let m = null;
  try { m = JSON.parse(readFileSync(path.join(DIR, 'manifest.json'), 'utf8')); } catch (e) { return [`teams/manifest.json: ${e.message}`]; }
  const tem = (rot, v) => { if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) p.push(`manifest.json sem ${rot}`); };
  for (const k of ['$schema', 'manifestVersion', 'version', 'id', 'accentColor', 'staticTabs', 'validDomains']) tem(k, m[k]);
  for (const k of ['name', 'websiteUrl', 'privacyUrl', 'termsOfUseUrl']) tem(`developer.${k}`, m.developer && m.developer[k]);
  for (const k of ['short', 'full']) { tem(`name.${k}`, m.name && m.name[k]); tem(`description.${k}`, m.description && m.description[k]); }
  if (m.name && String(m.name.short).length > 30) p.push('name.short passa de 30 caracteres');
  if (m.description && String(m.description.short).length > 80) p.push('description.short passa de 80 caracteres');
  if (m.id && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(m.id)) p.push('id não é um GUID');
  for (const t of m.staticTabs || []) {
    for (const k of ['entityId', 'name', 'contentUrl', 'websiteUrl', 'scopes']) tem(`staticTabs[].${k}`, t[k]);
    for (const u of [t.contentUrl, t.websiteUrl]) if (u && !String(u).startsWith(`${PRODUCAO}/`)) p.push(`aba ${t.entityId}: endereço fora de ${PRODUCAO}`);
  }
  const icones = { color: 192, outline: 32 };
  for (const [k, lado] of Object.entries(icones)) {
    if (!m.icons || m.icons[k] !== `${k}.png`) p.push(`icons.${k} deve ser ${k}.png`);
    let buf; try { buf = readFileSync(path.join(DIR, `${k}.png`)); } catch (e) { p.push(`teams/${k}.png não existe`); continue; }
    const [w, h] = tamanhoPng(buf); if (w !== lado || h !== lado) p.push(`teams/${k}.png tem ${w}×${h}; precisa ser ${lado}×${lado}`);
  }
  if (!p.some((x) => x.includes('color.png')) && !readFileSync(path.join(DIR, 'color.png')).equals(readFileSync(ICONE_192))) p.push('teams/color.png difere de public/icons/icon-192.png (rode --icones)');
  return p;
}

async function geraIcones() {
  copyFileSync(ICONE_192, path.join(DIR, 'color.png'));
  const require = createRequire(import.meta.url);
  const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
  const navegador = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
  try {
    const pagina = await navegador.newPage();
    const url = await pagina.evaluate(async (svg) => {   // o contorno do Teams é branco sobre transparente
      const img = new Image(); img.src = `data:image/svg+xml;base64,${svg}`; await img.decode();
      const c = document.createElement('canvas'); c.width = 32; c.height = 32;
      const x = c.getContext('2d'); x.filter = 'brightness(0) invert(1)';
      const e = Math.min(32 / img.width, 32 / img.height); const w = img.width * e; const h = img.height * e;
      x.drawImage(img, (32 - w) / 2, (32 - h) / 2, w, h);
      return c.toDataURL('image/png');
    }, readFileSync(MARCA).toString('base64'));
    writeFileSync(path.join(DIR, 'outline.png'), Buffer.from(url.split(',')[1], 'base64'));
  } finally { await navegador.close(); }
  console.log('✓ teams/color.png e teams/outline.png gerados.');
}

const args = process.argv.slice(2);
const appUrl = String(process.env.APP_URL || PRODUCAO).replace(/\/+$/, '');
if (args.includes('--icones')) await geraIcones();
else if (args.includes('--check')) {
  const l = problemas();
  if (!l.length) {
    let zip = null; try { zip = readFileSync(ZIP); } catch (e) { l.push('teams/dexterity-hub-teams.zip não existe'); }
    if (zip && !zip.equals(montaZip(arquivosDe()))) l.push('o zip commitado não bate com teams/ (rode node scripts/gera-teams.mjs)');
  }
  console.log('Pacote do app do Teams:');
  if (l.length) { l.forEach((x) => console.error(`  ✗ ${x}`)); process.exit(1); }
  console.log('  ✓ manifesto, ícones e zip conferem');
} else if (appUrl !== PRODUCAO) {
  const i = args.indexOf('--saida'); const saida = i >= 0 ? args[i + 1] : '';
  if (!saida) { console.error('✗ com APP_URL diferente da produção, diga onde gravar: --saida /caminho/pacote.zip'); process.exit(1); }
  const u = new URL(appUrl);
  const m = JSON.parse(readFileSync(path.join(DIR, 'manifest.json'), 'utf8').split(PRODUCAO).join(u.origin));
  m.validDomains = [u.host];
  writeFileSync(path.resolve(saida), montaZip(arquivosDe(Buffer.from(`${JSON.stringify(m, null, 2)}\n`))));
  console.log(`✓ pacote de teste para ${u.origin}: ${path.resolve(saida)}`);
} else {
  const l = problemas(); if (l.length) { l.forEach((x) => console.error(`  ✗ ${x}`)); process.exit(1); }
  const i = args.indexOf('--saida'); const saida = i >= 0 ? path.resolve(args[i + 1]) : ZIP;
  writeFileSync(saida, montaZip(arquivosDe()));
  console.log(`✓ ${path.relative(RAIZ, saida)} montado.`);
}
