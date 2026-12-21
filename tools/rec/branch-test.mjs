import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
const log = (k, v) => process.stdout.write(k + ' ' + v + '\n');
const BID = 'testbranch' + crypto.randomBytes(3).toString('hex');
const BASE = 'http://127.0.0.1:8790/b/' + BID;
const wr = spawn('npx', ['wrangler', 'dev', '--port', '8790', '--local'], { cwd: '/downloads/smartrescafe/branch-worker', stdio: ['ignore', 'pipe', 'pipe'] });
let wrlog = ''; wr.stdout.on('data', (d) => { wrlog += d; }); wr.stderr.on('data', (d) => { wrlog += d; });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 60; i++) { try { const r = await fetch(BASE + '/health'); if (r.ok) break; } catch {} await sleep(500); }
const seal = (key, obj) => { const iv = crypto.randomBytes(12); const c = crypto.createCipheriv('aes-256-gcm', key, iv); const body = Buffer.concat([c.update(Buffer.from(JSON.stringify(obj))), c.final()]); return { iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: body.toString('base64') }; };
const open = (key, b) => { const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(b.iv, 'base64')); d.setAuthTag(Buffer.from(b.tag, 'base64')); return JSON.parse(Buffer.concat([d.update(Buffer.from(b.data, 'base64')), d.final()]).toString()); };
const wrap = (keyBuf, code) => { const k = crypto.pbkdf2Sync(String(code), 'smartrescafe-branch', 120000, 32, 'sha256'); const iv = crypto.randomBytes(12); const c = crypto.createCipheriv('aes-256-gcm', k, iv); const body = Buffer.concat([c.update(keyBuf), c.final()]); return { iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: body.toString('base64') }; };
const unwrap = (b, code) => { const k = crypto.pbkdf2Sync(String(code), 'smartrescafe-branch', 120000, 32, 'sha256'); const d = crypto.createDecipheriv('aes-256-gcm', k, Buffer.from(b.iv, 'base64')); d.setAuthTag(Buffer.from(b.tag, 'base64')); return Buffer.concat([d.update(Buffer.from(b.data, 'base64')), d.final()]); };
const KEY = crypto.randomBytes(32);
const wsUrl = (q) => BASE.replace('http', 'ws') + '/ws?' + q;
const open1 = (url) => new Promise((res, rej) => { const w = new WebSocket(url); w.onopen = () => res(w); w.onerror = () => rej(new Error('ws error')); });
const queues = new WeakMap();
const attach = (ws) => { const q = []; queues.set(ws, q); ws.addEventListener('message', (ev) => { try { q.push(JSON.parse(ev.data)); } catch {} }); return ws; };
const next = async (ws, pred, ms = 9000) => { const q = queues.get(ws) || []; const t0 = Date.now(); while (Date.now() - t0 < ms) { const i = q.findIndex(pred); if (i >= 0) return q.splice(i, 1)[0]; await new Promise((r) => setTimeout(r, 60)); } throw new Error('timeout waiting'); };
try {
  const main = attach(await open1(wsUrl('role=main')));
  main.addEventListener('message', (ev) => log('MAINRAW', typeof ev.data + ' ' + String(ev.data).slice(0, 120)));
  log('MAIN', 'connected');
  await sleep(500);
  log('HEALTH1', await fetch(BASE + '/health').then((r) => r.text()));
  const codeRes = await fetch(BASE + '/code', { method: 'POST' }).then((r) => r.json());
  log('CODE', String(codeRes.code));
  
  const pairRes = await fetch(BASE + '/pair', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: codeRes.code }) }).then((r) => r.json());
  log('PAIR', JSON.stringify(pairRes));
  log('HEALTH2', await fetch(BASE + '/health').then((r) => r.text()));
  const session = pairRes.session;
  let pairMsg;
  try { pairMsg = await next(main, (m) => m.t === 'pair', 5000); }
  catch (e) { log('QUEUE', JSON.stringify((queues.get(main) || []).slice(-3))); throw e; }
  main.send(JSON.stringify({ t: 'key', session: pairMsg.session, blob: wrap(KEY, pairMsg.code) }));
  const sec = attach(await open1(wsUrl('role=secondary&session=' + session)));
  const keyMsg = await next(sec, (m) => m.t === 'key');
  const gotKey = unwrap(keyMsg.blob, codeRes.code);
  log('KEY', gotKey.equals(KEY) ? 'handed over and matches' : 'MISMATCH');
  const id = 'req1';
  sec.send(JSON.stringify({ t: 'req', id, blob: seal(gotKey, { method: 'GET', path: '/menu' }) }));
  const req = await next(main, (m) => m.t === 'req');
  log('REQ', JSON.stringify(open(KEY, req.blob)));
  main.send(JSON.stringify({ t: 'res', session, id: req.id, blob: seal(KEY, { status: 200, body: { items: 3 } }) }));
  const res = await next(sec, (m) => m.t === 'res' && m.id === id);
  log('RES', JSON.stringify(open(gotKey, res.blob)));
  main.close();
  await next(sec, (m) => m.t === 'main-offline', 8000);
  log('OFFLINE', 'second device told main is closed');
  try { sec.close(); } catch {}
} catch (e) {
  log('FAIL', e.message);
  log('WRLOG', wrlog.split('\n').slice(-3).join(' | '));
} finally { try { wr.kill('SIGKILL'); } catch {} process.exit(0); }
