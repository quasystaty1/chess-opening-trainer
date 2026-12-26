// Gives every script and stylesheet link a version, so visitors never mix old and new files.
// Run `npm run stamp` after any change, before committing.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';

const root = new URL('..', import.meta.url).pathname;
const files = readdirSync(root).filter(f => /\.(js|css)$/.test(f)).sort();
const v = createHash('sha256').update(files.map(f => f + readFileSync(root + f)).join('\n')).digest('hex').slice(0, 8);
const map = JSON.stringify({ imports: Object.fromEntries(files.filter(f => f.endsWith('.js')).map(f => [`./${f}`, `./${f}?v=${v}`])) });
let stale = 0;
for (const page of ['index.html', 'player.html']) {
  const old = readFileSync(root + page, 'utf8');
  const html = old.replace(/\s*<script type="importmap">.*?<\/script>/s, '')
    .replace(/(href|src)="([\w-]+\.(?:css|js))(?:\?v=\w+)?"/g, `$1="$2?v=${v}"`)
    .replace('</head>', () => `<script type="importmap">${map}</script>\n</head>`).replace(/>\s*<script type="importmap">/, '>\n<script type="importmap">');
  if (html !== old) { stale++; if (!process.argv.includes('--check')) writeFileSync(root + page, html); }
}
console.log(process.argv.includes('--check') ? (stale ? 'Versions are out of date. Run npm run stamp.' : 'Versions are up to date.') : `Stamped ${v}.`);
if (stale && process.argv.includes('--check')) process.exit(1);
