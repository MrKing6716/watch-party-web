const fs = require('node:fs');
const path = require('node:path');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.ico': 'image/x-icon', '.png': 'image/png', '.json': 'application/json' };
const assets = Object.create(null);
const root = path.resolve('web-build');
function collect(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const filename = path.join(directory, entry.name);
    if (entry.isDirectory()) collect(filename);
    else { const key = '/' + path.relative(root, filename).split(path.sep).join('/'); assets[key] = { type: types[path.extname(filename)] || 'application/octet-stream', body: fs.readFileSync(filename).toString('base64') }; }
  }
}
collect(root);
fs.mkdirSync('dist/server', { recursive: true }); fs.mkdirSync('dist/.openai', { recursive: true });
let entry = fs.readFileSync('worker/index.mjs', 'utf8').replace("import { handleAdmin, isOwner } from './admin.mjs';", '').replace("import assets from './assets.generated.mjs';", '');
const admin = fs.readFileSync('worker/admin.mjs', 'utf8').replace(/^export /gm, '');
fs.writeFileSync('dist/server/index.js', `const assets = ${JSON.stringify(assets)};\n${admin}\n${entry}`);
fs.copyFileSync('.openai/hosting.json', 'dist/.openai/hosting.json');
console.log('Built Worker with ' + Object.keys(assets).length + ' embedded web assets.');
