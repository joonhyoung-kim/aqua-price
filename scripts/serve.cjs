const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const routes = {
  '/alerts-worker.js':['alerts-worker.js','text/javascript; charset=utf-8'],
  '/app.webmanifest':['app.webmanifest','application/manifest+json'],
  '/aqua-192.png':['aqua-192.png','image/png'],
  '/aqua-512.png':['aqua-512.png','image/png'],
  '/reef.svg':['reef.svg','image/svg+xml'],
  '/market.css':['market.css','text/css; charset=utf-8'],
  ...Object.fromEntries(['first.json','signals.json','search-0.json','search-1.json','search-2.json','search-3.json','market.json','trends.json','robots.txt','sitemap.xml'].map(f=>['/'+f,[f,f.endsWith('json')?'application/json':f.endsWith('xml')?'application/xml':'text/plain']])) ,
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/enhancements.js': ['enhancements.js', 'text/javascript; charset=utf-8'],
  '/gear-taxonomy.js': ['gear-taxonomy.js', 'text/javascript; charset=utf-8'],
  '/data-model.js': ['data-model.js', 'text/javascript; charset=utf-8'],
  '/catalog.json': ['catalog.json', 'application/json; charset=utf-8'],
  '/source-snapshot.json': ['source-snapshot.json', 'application/json; charset=utf-8'],
  '/ucp-profile.json': ['ucp-profile.json', 'application/json; charset=utf-8'],
  '/collector-status.json': ['collector-status.json', 'application/json; charset=utf-8'],
  '/admin': ['admin/index.html', 'text/html; charset=utf-8'],
  '/admin/': ['admin/index.html', 'text/html; charset=utf-8'],
  '/admin/manual-refresh.js': ['admin/manual-refresh.js', 'text/javascript; charset=utf-8'],
  '/admin/controls.js': ['admin/controls.js', 'text/javascript; charset=utf-8'],
  '/admin/app.js': ['admin/app.js', 'text/javascript; charset=utf-8'],
  '/admin/status.json': ['admin/status.json', 'application/json; charset=utf-8'],
};
// Only public, generated script names are eligible; never arbitrary paths.
http.createServer((req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  const route = routes[pathname] || (/^\/(gear-taxonomy|data-model|app|enhancements|shopping|alerts)\.[a-f0-9]{12}\.js$/.test(pathname) && fs.existsSync(path.join(__dirname,'../dist',pathname.slice(1))) ? [pathname.slice(1),'text/javascript; charset=utf-8'] : null);
  if (!route) { res.writeHead(404); res.end('Not found'); return; }
  fs.readFile(path.join(__dirname, '..', 'dist', route[0]), (error, content) => {
    if (error) { res.writeHead(500); res.end('Unable to read file'); return; }
    res.writeHead(200, { 'Content-Type': route[1] });
    res.end(content);
  });
}).listen(8080, '127.0.0.1', () => console.log('아쿠아픽: http://127.0.0.1:8080'));
