// Shared recording harness: Xvfb screen, the app in a full-screen Chrome window,
// real pointer movement through xdotool, and a raw-frame grabber feeding ffmpeg.
import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { serve } from './serve.mjs';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const OUT = path.join(ROOT, 'clips');
const FFMPEG = '/opt/instinct/media/bin/ffmpeg';
const DISPLAY = ':99';
export const W = Number(process.env.REC_W || 1920), H = Number(process.env.REC_H || 1080);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export { sleep };

export function x(cmd, env = process.env) {
  return execSync(cmd, { env: { ...env, DISPLAY }, stdio: ['ignore', 'pipe', 'pipe'] }).toString();
}

let xvfb = null;
export async function startScreen() {
  fs.mkdirSync(OUT, { recursive: true });
  try { execSync('pkill -x Xvfb'); } catch {}
  try { fs.rmSync('/tmp/.X99-lock', { force: true }); } catch {}
  await sleep(400);
  xvfb = spawn('Xvfb', [DISPLAY, '-screen', '0', `${W}x${H}x24`, '-nolisten', 'tcp'], { stdio: 'ignore' });
  await sleep(1400);
  // keep Chrome from offering to translate the Arabic UI, and from showing any bubble
  const prof = '/tmp/rec-profile';
  fs.mkdirSync(path.join(prof, 'Default'), { recursive: true });
  fs.writeFileSync(path.join(prof, 'Default', 'Preferences'), JSON.stringify({
    translate: { enabled: false },
    translate_blocked_languages: ['ar'],
    profile: { exit_type: 'Normal', exited_cleanly: true },
    intl: { accept_languages: 'ar,en-US,en' },
  }));
  return { prof };
}

export async function stopScreen() {
  try { if (xvfb) xvfb.kill('SIGKILL'); } catch {}
}

export class Rec {
  constructor({ port, dbFile, profile }) {
    this.port = port;
    this.dbFile = dbFile;
    this.profile = profile;
    this.ws = null;
    this.id = 0;
    this.pending = new Map();
    this.chrome = null;
    this.server = null;
    this.ff = null;
    this.grab = null;
  }

  async boot(hash = '#/home') {
    const s = await serve({ port: this.port, dbFile: this.dbFile });
    this.server = s.server;
    this.db = s.db;
    this.token = s.token;
    this.chrome = spawn('/usr/bin/google-chrome', [
      '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
      '--disable-translate', '--disable-features=Translate,TranslateUI,OptimizationHints,MediaRouter',
      `--user-data-dir=${this.profile}`,
      '--app=' + `http://127.0.0.1:${this.port}/?t=${this.token}${hash}`,
      '--window-position=0,0', `--window-size=${W},${H}`,
      `--remote-debugging-port=${this.port + 5000}`,
    ], { stdio: 'ignore', env: { ...process.env, DISPLAY } });
    await this.connect();
    await this.waitFor('document.querySelector("#app") && document.querySelector("#app").children.length > 0', 20000);
    await sleep(1200);
    return this;
  }

  async connect() {
    const port = this.port + 5000;
    for (let i = 0; i < 80; i++) {
      try {
        const list = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json());
        const page = list.find((t) => t.type === 'page' && t.url.includes('127.0.0.1'));
        if (page) {
          const { WebSocket } = await import('ws');
          this.ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 64 * 1024 * 1024 });
          await new Promise((res, rej) => { this.ws.on('open', res); this.ws.on('error', rej); });
          this.ws.on('message', (raw) => {
            const m = JSON.parse(raw.toString());
            if (m.id && this.pending.has(m.id)) { this.pending.get(m.id)(m); this.pending.delete(m.id); }
          });
          return;
        }
      } catch { /* retry */ }
      await sleep(250);
    }
    throw new Error('chrome did not expose the app page');
  }

  send(method, params = {}) {
    return new Promise((resolve) => {
      const id = ++this.id;
      this.pending.set(id, resolve);
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async js(expr) {
    const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400));
    return r.result && r.result.result ? r.result.result.value : undefined;
  }

  async waitFor(expr, timeout = 12000) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      try { if (await this.js(expr)) return true; } catch {}
      await sleep(150);
    }
    throw new Error('waitFor timed out: ' + expr);
  }

  // --- pointer -----------------------------------------------------------------
  async rect(selector) {
    const sel = JSON.stringify(selector);
    return this.js(`(() => {
      const el = document.querySelector(${sel});
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), w: Math.round(r.width), h: Math.round(r.height), text: (el.innerText || '').trim().slice(0, 60) };
    })()`);
  }

  async rectByText(text, opts = {}) {
    const t = JSON.stringify(text);
    const tag = opts.tag ? JSON.stringify(opts.tag) : 'null';
    const near = opts.near ? JSON.stringify(opts.near) : 'null';
    return this.js(`(() => {
      const want = ${t};
      const tag = ${tag};
      const scope = ${near} ? document.querySelector(${near}) : document;
      if (!scope) return null;
      const els = [...scope.querySelectorAll(tag || 'button,a,div,span,li,td,tr,label')];
      const hit = els.filter(e => (e.innerText || '').trim() === want && e.offsetParent !== null);
      const loose = els.filter(e => (e.innerText || '').trim().includes(want) && e.offsetParent !== null);
      const el = hit[0] || loose[0];
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), w: Math.round(r.width), h: Math.round(r.height), text: (el.innerText || '').trim().slice(0, 60) };
    })()`);
  }

  async move(x0, y0, { steps = 22, ms = 520 } = {}) {
    const cur = this.pointer();
    const sx = cur.x, sy = cur.y;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; // ease in-out
      const nx = Math.round(sx + (x0 - sx) * e);
      const ny = Math.round(sy + (y0 - sy) * e);
      try { x(`xdotool mousemove ${nx} ${ny}`); } catch {}
      await sleep(ms / steps);
    }
    try { x(`xdotool mousemove ${x0} ${y0}`); } catch {}
  }

  pointer() {
    try {
      const out = x('xdotool getmouselocation --shell');
      const gx = /X=(-?\d+)/.exec(out), gy = /Y=(-?\d+)/.exec(out);
      return { x: Number(gx[1]), y: Number(gy[1]) };
    } catch { return { x: W / 2, y: H / 2 }; }
  }

  async click(x0, y0, { settle = 90 } = {}) {
    await this.move(x0, y0);
    await sleep(settle);
    x('xdotool click 1');
  }

  async clickSel(selector, opts) {
    const r = await this.rect(selector);
    if (!r) throw new Error('no element: ' + selector);
    await this.click(r.x, r.y, opts);
    return r;
  }

  async clickText(text, opts = {}) {
    const r = await this.rectByText(text, opts);
    if (!r) throw new Error('no text: ' + text);
    await this.click(r.x, r.y, opts);
    return r;
  }

  async rightClickText(text, opts = {}) {
    const r = await this.rectByText(text, opts);
    if (!r) throw new Error('no text: ' + text);
    await this.move(r.x, r.y);
    await sleep(200);
    x('xdotool click 3');
    return r;
  }

  async hoverText(text, opts = {}) {
    const r = await this.rectByText(text, opts);
    if (!r) throw new Error('no text: ' + text);
    await this.move(r.x, r.y);
    return r;
  }

  async type(text, { delay = 45 } = {}) {
    const safe = text.replace(/'/g, `'\\''`);
    try {
      x(`xdotool type --delay ${delay} --clearmodifiers '${safe}'`);
    } catch (e) {
      // fall back to a synthetic insert for anything xdotool cannot map
      await this.js(`(() => { const el = document.activeElement; if (!el) return; el.value = (el.value || '') + ${JSON.stringify(text)}; el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    }
  }

  async key(name) {
    x(`xdotool key ${name}`);
  }

  async wheel(clicks, dir = 'down', { gap = 90 } = {}) {
    const btn = dir === 'down' ? 5 : 4;
    for (let i = 0; i < clicks; i++) {
      x(`xdotool click ${btn}`);
      await sleep(gap);
    }
  }

  async goto(hash, wait = 1500) {
    await this.js(`location.hash = ${JSON.stringify(hash)}`);
    await sleep(wait);
  }

  // --- capture -----------------------------------------------------------------
  async startCapture(file) {
    this.grab = spawn('python3', [path.join(ROOT, 'tools', 'rec', 'grab.py'),
      '--width', String(W), '--height', String(H), '--fps', '30', '--cursor'], {
      stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, DISPLAY },
    });
    this.ff = spawn(FFMPEG, ['-y', '-f', 'rawvideo', '-pix_fmt', 'bgra', '-s', `${W}x${H}`, '-r', '30', '-i', '-',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', file],
    { stdio: ['pipe', 'ignore', 'ignore'] });
    this.grab.stdout.pipe(this.ff.stdin);
    this.file = file;
    this.t0 = Date.now();
  }

  async stopCapture() {
    try { this.grab.kill('SIGTERM'); } catch {}
    await new Promise((res) => { this.ff.on('exit', res); setTimeout(res, 8000); });
    await sleep(400);
    return { file: this.file, seconds: (Date.now() - this.t0) / 1000 };
  }

  async shutdown() {
    try { this.chrome && this.chrome.kill('SIGKILL'); } catch {}
    try { this.server && this.server.close(); } catch {}
    await sleep(400);
  }
}
