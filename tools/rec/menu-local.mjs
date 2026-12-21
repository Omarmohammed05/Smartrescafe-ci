import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(path.resolve(import.meta.dirname, '..', '..', 'package.json'));
const Database = require('better-sqlite3');
const db = new Database('/tmp/menu-local.db');
db.exec(fs.readFileSync(path.resolve(import.meta.dirname, '..', '..', 'menu-worker', 'schema.sql'), 'utf8'));
function stmt(sql) {
  const s = { _args: [],
    bind(...a) { s._args = a; return s; },
    async first() { return db.prepare(sql).get(...s._args) ?? null; },
    async all() { return { results: db.prepare(sql).all(...s._args) }; },
    async run() { const info = db.prepare(sql).run(...s._args); return { meta: info }; } };
  return s;
}
const env = { DB: { prepare: (sql) => stmt(sql) } };
const { default: worker } = await import(path.resolve(import.meta.dirname, '..', '..', 'menu-worker', 'worker.mjs'));
const server = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = chunks.length ? Buffer.concat(chunks) : null;
  const request = new Request('http://127.0.0.1:8791' + req.url, { method: req.method, headers: req.headers, body: body && body.length ? body : undefined });
  const out = await worker.fetch(request, env);
  res.writeHead(out.status, Object.fromEntries(out.headers));
  res.end(Buffer.from(await out.arrayBuffer()));
});
server.listen(8791, () => console.log('menu worker on http://127.0.0.1:8791'));
