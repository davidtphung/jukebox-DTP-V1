/**
 * Writes a small folder that shows the web copy on another site, such as a Pages site that's nearly full. It holds
 * the page alone, about 3 KB. Everything heavy loads from this repository through jsDelivr, pinned to one commit.
 *
 *   node scripts/page.ts <commit> <folder> [where the files are]
 */
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [commit, to, from] = process.argv.slice(2);
if (!/^[0-9a-f]{40}$/.test(commit ?? '') || !to) { console.error('Usage: node scripts/page.ts <full commit id> <folder> [address of docs/]'); process.exit(1); }
const docs = join(import.meta.dirname, '../../docs'), at = from ?? `https://cdn.jsdelivr.net/gh/davidtphung/jukebox-DTP-V1@${commit}/docs/`;
const allow: Record<string, string> = { 'script-src': `${at}assets/ 'wasm-unsafe-eval'`, 'style-src': `${at}assets/`, 'worker-src': `${at}assets/ blob:`, 'font-src': `${at}assets/` };
let page = readFileSync(join(docs, 'index.html'), 'utf8');
page = page.replace(/(http-equiv="Content-Security-Policy" content=")([^"]*)/, (_, a: string, policy: string) => {
  // The quotes are written as &#39; in the page, and those hold semicolons of their own.
  const rules = new Map(policy.replaceAll('&#39;', "'").split('; ').map((r) => [r.split(' ')[0]!, r]));
  for (const [name, more] of Object.entries(allow)) rules.set(name, `${rules.get(name) ?? `${name} 'self'`} ${more}`);
  return a + [...rules.values()].join('; ');
});
page = page.replaceAll('"./assets/', `"${at}assets/`);
if (page.includes('./assets/') || !page.includes(`${at}assets/index-`)) throw new Error('The page still looks for its files here.');
mkdirSync(to, { recursive: true });
writeFileSync(join(to, 'index.html'), page);
for (const f of ['icon.svg', 'touch.png', 'theme.js']) cpSync(join(docs, f), join(to, f));
console.log(`Wrote ${to}, with its files at ${at}`);
