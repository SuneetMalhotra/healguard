// A tiny static server for the demo shop. LAB_RELEASE picks the release (v1 or v2).
// The API accepts every POST and stores nothing: the shop keeps its state in the browser.
const http = require('http');
const fs = require('fs');
const path = require('path');

const release = process.env.LAB_RELEASE === 'v2' ? 'v2' : 'v1';
const port = Number(process.env.LAB_PORT || 4321);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css' };

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.startsWith('/api/') && req.method === 'POST') {
    req.resume();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end('{"ok":true}');
  }
  let name = url.pathname === '/' ? 'index' : url.pathname.slice(1);
  if (!path.extname(name)) name += '.html';
  const file = ['common', release].map(d => path.join(__dirname, 'shop', d, path.basename(name))).find(f => fs.existsSync(f));
  if (!file) { res.writeHead(404); return res.end('Not found'); }
  res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'text/plain', 'Cache-Control': 'no-store' });
  fs.createReadStream(file).pipe(res);
}).listen(port, '127.0.0.1', () => console.log(`Paper & Pine ${release}: http://127.0.0.1:${port}/`));
