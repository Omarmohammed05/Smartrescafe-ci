// Release guard: a packaged build must actually start. A native module built for the wrong ABI
// (better-sqlite3 compiled against Node instead of Electron) used to die before the window opened,
// and nothing caught it. This starts the packaged app headless, waits for its own screenshot, and
// fails the build if the app never comes up or writes a start-up error.
// usage: node tools/rec/packaged-boot-check.mjs [binary] [timeoutSeconds]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const BIN = process.argv[2] || 'dist/linux-unpacked/smartrescafe';
const LIMIT = Number(process.argv[3] || 120);
const shot = path.join(os.tmpdir(), 'packaged-boot-' + Date.now() + '.png');
const dataDir = path.join(os.tmpdir(), 'packaged-boot-data-' + Date.now());
const errFile = path.join(os.tmpdir(), 'smartrescafe-startup-error.log');
fs.mkdirSync(dataDir, { recursive: true });
try { fs.rmSync(errFile, { force: true }); } catch {}

if (!fs.existsSync(BIN)) { console.error('BOOT-CHECK no binary at ' + BIN); process.exit(1); }

const child = spawn(BIN, ['--no-sandbox'], {
  env: { ...process.env, SRCF_DATA: dataDir, SRCF_SHOT: shot, ELECTRON_ENABLE_LOGGING: '1' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let log = '';
child.stdout.on('data', (d) => { log += d; });
child.stderr.on('data', (d) => { log += d; });
let exited = null;
child.on('exit', (code) => { exited = code; });

const started = Date.now();
const done = () => fs.existsSync(shot) && fs.statSync(shot).size > 1000;
while (Date.now() - started < LIMIT * 1000) {
  await new Promise((r) => setTimeout(r, 1000));
  if (done()) break;
  if (fs.existsSync(errFile)) break;
  if (exited !== null) break;
}
try { child.kill('SIGKILL'); } catch {}

if (fs.existsSync(errFile)) {
  console.error('BOOT-CHECK FAILED: the packaged app threw while starting:\n' + fs.readFileSync(errFile, 'utf8').split('\n').slice(0, 8).join('\n'));
  process.exit(1);
}
if (!done()) {
  console.error('BOOT-CHECK FAILED: the packaged app did not open a window within ' + LIMIT + 's');
  console.error(log.split('\n').filter((l) => l && !/bus\.cc|dbus|Fontconfig/.test(l)).slice(-6).join('\n'));
  process.exit(1);
}
const kb = Math.round(fs.statSync(shot).size / 1024);
console.log('BOOT-CHECK ok: window rendered, screenshot ' + kb + ' KB, in ' + Math.round((Date.now() - started) / 1000) + 's');
try { fs.rmSync(shot, { force: true }); fs.rmSync(dataDir, { recursive: true, force: true }); } catch {}
process.exit(0);
