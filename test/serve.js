// Tiny static server for the browser tests (the page fetches mlb-2025.json, which file:// blocks).
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..', 'docs');
const types = { '.html': 'text/html; charset=utf-8', '.json': 'application/json; charset=utf-8' };
exports.start = (overlay) => new Promise(res => {
  const srv = http.createServer((req, rsp) => {
    const rel = req.url === '/' ? 'index.html' : decodeURIComponent(req.url.split('?')[0]);
    let f = path.join(root, rel);
    if (overlay && path.join(overlay, rel).startsWith(overlay) && fs.existsSync(path.join(overlay, rel))) f = path.join(overlay, rel);   // fixture files win over docs/
    if (!f.startsWith(root) && !(overlay && f.startsWith(overlay)) || !fs.existsSync(f)) { rsp.writeHead(404); return rsp.end(); }
    rsp.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(rsp);
  }).listen(0, () => res({ url: 'http://localhost:' + srv.address().port + '/index.html', close: () => srv.close() }));
});
