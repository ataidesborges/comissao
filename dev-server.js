// Servidor só para testar no seu computador (na Vercel ele não é usado).
// Uso: crie um arquivo .env (veja .env.example) e rode:  npm run dev
// Depois abra http://localhost:3000
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const envPath = path.join(__dirname, '.env');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
}

const routes = {
  '/api/shopee/status': require('./api/shopee/status'),
  '/api/shopee/sync': require('./api/shopee/sync'),
  '/api/shopee/schema': require('./api/shopee/schema'),
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  // Imita os helpers res.status().json() da Vercel
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (data) => { res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.end(JSON.stringify(data)); };

  const handler = routes[url.pathname];
  if (handler) {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    try { req.body = raw ? JSON.parse(raw) : {}; } catch { req.body = {}; }
    return handler(req, res);
  }
  if (url.pathname === '/' || url.pathname === '/index.html') {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.end(fs.readFileSync(path.join(__dirname, 'index.html')));
  }
  res.statusCode = 404;
  res.end('Não encontrado');
});

const port = Number(process.env.PORT || 3000);
server.listen(port, () => console.log(`Painel em http://localhost:${port}`));
