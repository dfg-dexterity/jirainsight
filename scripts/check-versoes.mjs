// check-versoes.mjs — 🔖 gate dos estáticos com versão (2026-11-29, T5 do plano login-perf).
// Todo <script src>/<link href> local de /js/ e /css/ dos .html de public/ precisa levar `?v=<sha256[:10] do conteúdo>`.
// `v` ausente, `v` diferente do conteúdo do arquivo ou tag que aponta para arquivo que não existe = reprovado.
// Conserto: `npm run versiona` (scripts/versiona-estaticos.mjs) e commitar os .html.
// Roda na raiz do repositório (public/); `--raiz <dir>` / VERSIONA_RAIZ só para teste.
import { existsSync } from 'node:fs';
import { processa, problemas, raizDosArgs } from './versiona-estaticos.mjs';

const raiz = raizDosArgs(process.argv.slice(2));
if (!existsSync(raiz)) { console.error(`✗ pasta não encontrada: ${raiz}`); process.exit(1); }
const rel = processa(raiz, { escreve: false });
const l = problemas(rel);
console.log('Estáticos com versão (?v= do conteúdo):');
if (!rel.tags) l.push('nenhuma tag de /js ou /css encontrada nos .html de public/ (o gate não tem o que conferir)');
if (l.length) {
  l.forEach((p) => console.error('  ✗ ' + p));
  console.error(`\n✗ ${l.length} problema(s) nas versões dos estáticos — rode npm run versiona e commite os .html.`);
  process.exit(1);
}
console.log(`  ✓ ${rel.tags} tag(s) de /js e /css em ${rel.htmls.filter((h) => h.tags).length} arquivo(s) html, todas com a versão do conteúdo`);
