// Tiny static server for the browser tests (the page fetches mlb-2025.json, which file:// blocks).
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..', 'dist');
const types = { '.html': 'text/html; charset=utf-8', '.json': 'application/json; charset=utf-8' };
exports.start = () => new Promise(res => {
  const srv = http.createServer((req, rsp) => {
    const f = path.join(root, req.url === '/' ? 'index.html' : decodeURIComponent(req.url.split('?')[0]));
    if (!f.startsWith(root) || !fs.existsSync(f)) { rsp.writeHead(404); return rsp.end(); }
    rsp.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(rsp);
  }).listen(0, () => res({ url: 'http://localhost:' + srv.address().port + '/index.html', close: () => srv.close() }));
});
