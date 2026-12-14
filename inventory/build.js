// يجمع ملفات public داخل سكربت Worker واحد
const fs = require('fs'), path = require('path');
const dir = path.join(__dirname, 'public');
const types = { html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'application/javascript; charset=utf-8',
  png: 'image/png', webmanifest: 'application/manifest+json; charset=utf-8', txt: 'text/plain; charset=utf-8' };
const files = {};
for (const f of fs.readdirSync(dir)) {
  files['/' + f] = { t: types[f.split('.').pop()] || 'application/octet-stream', b: fs.readFileSync(path.join(dir, f)).toString('base64') };
}
const out = `const F = ${JSON.stringify(files)};
const cache = {};
function bytes(b64){ if(!cache[b64]) cache[b64]=Uint8Array.from(atob(b64),c=>c.charCodeAt(0)); return cache[b64]; }
export default { async fetch(req) {
  let p = new URL(req.url).pathname; if (p === '/') p = '/index.html';
  const f = F[p]; if (!f) return new Response('Not found', { status: 404 });
  return new Response(bytes(f.b), { headers: { 'content-type': f.t, 'cache-control': p === '/sw.js' ? 'no-cache' : 'public, max-age=300' } });
} };`;
fs.mkdirSync(path.join(__dirname, 'dist'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'dist/worker.js'), out);
console.log('built', Object.keys(files).length, 'files', out.length, 'bytes');
