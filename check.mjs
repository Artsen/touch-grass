// node check.mjs          Check the app. Cloudflare runs this before each deploy.
// node check.mjs --stamp  Update the fingerprint in sw.js, then check.
import {readFileSync, writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {Script} from 'node:vm';
import assert from 'node:assert/strict';

const at = file => new URL('./public/' + file, import.meta.url);
const bytes = file => readFileSync(at(file));
const read = file => bytes(file).toString('utf8');

const VERSION = /const VERSION = '(\d+\.\d+\.\d+)\+([0-9a-f]{8})';/;
const cached = [...new Set([...read('sw.js').matchAll(/new URL\('([^']+)', BASE\)/g)]
  .map(([, file]) => file === './' ? 'index.html' : file))].sort();

// Returning visitors only get a new release when sw.js itself changes, so sw.js
// carries a fingerprint of everything it caches. Line endings are normalized
// because a Windows checkout and Cloudflare's Linux one must agree.
function fingerprint() {
  const hash = createHash('sha256');
  for (const file of cached) {
    const data = /\.(html|js|css|svg|webmanifest)$/.test(file)
      ? Buffer.from(read(file).replace(/\r\n/g, '\n')) : bytes(file);
    hash.update(file + '\0' + data.length + '\0').update(data);
  }
  hash.update(read('sw.js').replace(/\r\n/g, '\n').replace(VERSION, ''));
  return hash.digest('hex').slice(0, 8);
}

assert.match(read('sw.js'), VERSION, 'sw.js needs VERSION in the form 1.2.3+fingerprint');
if (process.argv.includes('--stamp')) {
  writeFileSync(at('sw.js'), read('sw.js').replace(VERSION, (_, release) => `const VERSION = '${release}+${fingerprint()}';`));
}
const [, release, stamp] = read('sw.js').match(VERSION);
assert.equal(stamp, fingerprint(),
  'App files changed but VERSION in sw.js did not, so returning visitors would keep the old app. Run: node check.mjs --stamp');

const manifest = JSON.parse(read('manifest.webmanifest'));
for (const key of ['id', 'start_url', 'scope']) assert.equal(manifest[key], './');
for (const {src} of manifest.icons) assert(cached.includes(src.slice(2)), src + ' is not cached for offline use');

const page = read('index.html');
const inline = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(([, code]) => code);
const local = [...page.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)="\.\/([^"]+)"/g)].map(([, file]) => file);
for (const file of local) assert(cached.includes(file), file + ' is used by index.html but not cached for offline use');
const scripts = local.filter(file => file.endsWith('.js'));
assert(inline.length + scripts.length, 'index.html loads no scripts');
for (const code of [...inline, ...scripts.map(read), read('sw.js')]) new Script(code);
for (const file of cached) assert(bytes(file).length, file + ' is empty');

assert.match(read('_headers'), /\/sw\.js\s+Cache-Control: .*no-cache/);
console.log(`v${release}+${stamp}: scripts, manifest, ${cached.length} offline files and service worker headers passed.`);
