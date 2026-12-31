// Stamp every script and stylesheet address in topo/ and sail/ with a hash of its contents, so a browser cache
// can never mix files from two releases. Run before each commit that changes them:  node tools/stamp.mjs
// `node tools/stamp.mjs --check` changes nothing and fails if a page is out of date.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), check = process.argv.includes('--check'); let stale = 0;
const v = f => createHash('sha256').update(readFileSync(join(root, f))).digest('hex').slice(0, 8);
const mods = d => readdirSync(join(root, d, 'js')).filter(f => f.endsWith('.js')).sort().map(f => `${d}/js/${f}`);
for (const [page, dirs] of [['topo', ['topo']], ['sail', ['sail', 'topo']]]) {
  const file = join(root, page, 'index.html'), old = readFileSync(file, 'utf8'), map = JSON.parse(old.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]);
  const imports = Object.fromEntries(Object.entries(map.imports).filter(([k]) => !/^\.\.?\//.test(k)));
  for (const f of dirs.flatMap(mods)) { const rel = f.startsWith(page + '/') ? './' + f.slice(page.length + 1) : '../' + f; imports[rel] = `${rel}?v=${v(f)}`; }
  const now = old.replace(/<script type="importmap">[\s\S]*?<\/script>/, () => `<script type="importmap">\n${JSON.stringify({ ...map, imports }, null, 1)}\n</script>`)
    .replace(/src="js\/main\.js[^"]*"/, () => `src="js/main.js?v=${v(page + '/js/main.js')}"`).replace(/href="style\.css[^"]*"/, () => `href="style.css?v=${v(page + '/style.css')}"`);
  if (now !== old) { stale++; if (!check) writeFileSync(file, now); console.log(page, check ? 'is out of date: run node tools/stamp.mjs' : 'stamped'); }
}
if (check && stale) process.exit(1);
