// The branch hub: one Durable Object per branch, so every device of a branch lands on the same
// instance. Devices only ever dial out to it, so a changing home IP and the shop's firewall do
// not matter. The hub forwards frames and never reads them: payloads are AES-GCM blobs whose key
// only the shop's devices hold, and the key is handed over wrapped with a key derived from a
// six-digit code that the main device shows.
import WAITER_PAGE from './waiter-page.mjs';

export class Hub {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.main = null;
    this.secondaries = new Map();
    this.codes = new Map();
    this.pending = new Map();   // frames for a session whose socket has not opened yet
  }

  async fetch(req) {
    const url = new URL(req.url);
    const path = url.pathname;

    if (path === '/ws' && req.headers.get('upgrade') === 'websocket') {
      const role = url.searchParams.get('role') || 'main';
      const session = url.searchParams.get('session') || '';
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      server.accept();
      if (role === 'main') {
        if (this.main) { try { this.main.close(1012, 'replaced'); } catch {} }
        this.main = server;
        server.addEventListener('message', (e) => this.fromMain(e.data));
        server.addEventListener('close', () => { if (this.main === server) this.main = null; this.broadcast({ t: 'main-offline' }); });
        this.broadcast({ t: 'main-online' });
      } else {
        this.secondaries.set(session, { ws: server, at: Date.now() });
        server.addEventListener('message', (e) => this.fromSecondary(session, e.data));
        server.addEventListener('close', () => this.secondaries.delete(session));
        this.send(server, { t: 'hello', main: Boolean(this.main) });
        const held = this.pending.get(session);
        if (held && held.length) { for (const f of held) this.send(server, f); this.pending.delete(session); }
        if (this.main) this.send(this.main, { t: 'joined', session });
      }
      return new Response(null, { status: 101, webSocket: client });
    }

    if (path === '/code' && req.method === 'POST') {
      const code = String(Math.floor(100000 + Math.random() * 900000));
      this.codes.set(code, { expires: Date.now() + 10 * 60e3, used: false });
      return json({ ok: true, code, minutes: 10 });
    }
    if (path === '/pair' && req.method === 'POST') {
      const body = await req.json().catch(() => ({}));
      const code = String(body.code || '').trim();
      const rec = this.codes.get(code);
      if (!rec || rec.used || rec.expires < Date.now()) return json({ error: 'الكود غلط أو خلص' }, 401);
      rec.used = true;
      const session = crypto.randomUUID();
      if (this.main) this.send(this.main, { t: 'pair', session, code });
      return json({ ok: true, session, main: Boolean(this.main) });
    }
    if (path === '/revoke' && req.method === 'POST') {
      const body = await req.json().catch(() => ({}));
      const s = this.secondaries.get(String(body.session || ''));
      if (!s) return json({ ok: true, already: true });
      try { s.ws.close(1008, 'revoked'); } catch {}
      this.secondaries.delete(String(body.session));
      this.pending.delete(String(body.session));
      return json({ ok: true, revoked: true });
    }
    if (path === '/health') return json({ ok: true, main: Boolean(this.main), secondaries: this.secondaries.size });
    return json({ error: 'not found' }, 404);
  }

  send(ws, obj) { try { ws.send(JSON.stringify(obj)); } catch {} }
  broadcast(obj) { for (const { ws } of this.secondaries.values()) this.send(ws, obj); }
  fromMain(data) {
    let m; try { m = JSON.parse(data); } catch { return; }
    if ((m.t === 'key' || m.t === 'res') && m.session) {
      const s = this.secondaries.get(m.session);
      if (s) { this.send(s.ws, m); return; }
      const q = this.pending.get(m.session) || [];
      q.push(m);
      if (q.length > 20) q.shift();
      this.pending.set(m.session, q);
      return;
    }
    if (m.t === 'broadcast') { this.broadcast(m); return; }
  }
  fromSecondary(session, data) {
    let m; try { m = JSON.parse(data); } catch { return; }
    if (!this.main) { const s = this.secondaries.get(session); if (s) this.send(s.ws, { t: 'main-offline' }); return; }
    this.send(this.main, { ...m, session });
  }
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } });
}

export default {
  async fetch(req, env) {
    try {
    const url = new URL(req.url);
    // the waiter's page: served by the hub, so a tablet anywhere can open it
    if (/^\/w\/[A-Za-z0-9_-]{6,64}\/?$/.test(url.pathname)) {
      return new Response(WAITER_PAGE, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
    }
    const m = url.pathname.match(/^\/b\/([A-Za-z0-9_-]{6,64})(\/.*)?$/);
    if (!m) return json({ error: 'not found' }, 404);
    const id = env.HUB.idFromName(m[1]);
    const stub = env.HUB.get(id);
    const rest = new URL(req.url);
    rest.pathname = m[2] || '/';
    return stub.fetch(new Request(rest.toString(), req));
    } catch (e) { return json({ error: String((e && e.message) || e) }, 500); }
  },
};
