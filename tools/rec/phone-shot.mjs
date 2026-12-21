import { spawn, execSync } from 'node:child_process';
import { startScreen, stopScreen, sleep, x } from './recorder.mjs';
const BIN = '/downloads/smartrescafe/dist/linux-unpacked/smartrescafe';
const { prof } = await startScreen();
const app = spawn(BIN, ['--no-sandbox'], { env: { ...process.env, DISPLAY: ':99', SRCF_DATA: '/tmp/blocks-data' }, stdio: 'ignore' });
await sleep(9000);
const tok = execSync(`python3 -c "import sqlite3;d=sqlite3.connect('/tmp/blocks-data/smartrescafe.db');print(d.execute(\\"select value from settings where key='online_token'\\").fetchone()[0])"`).toString().trim();
console.log('TOKEN', tok);
const chrome = spawn('/usr/bin/google-chrome', ['--disable-gpu','--hide-scrollbars','--no-first-run','--no-default-browser-check',
  `--user-data-dir=${prof}`, `--app=http://127.0.0.1:4173/m/${tok}`, '--window-position=0,0', '--window-size=390,844'],
  { stdio: 'ignore', env: { ...process.env, DISPLAY: ':99' } });
await sleep(7000);
const w = x('xdotool search --onlyvisible --name "." | tail -1').trim();
if (w) { x(`xdotool windowsize ${w} 390 844`); x(`xdotool windowmove ${w} 0 0`); x(`xdotool windowraise ${w}`); }
await sleep(2000);
x('scrot -o -a 0,0,390,844 /downloads/customer-phone.png');
try { chrome.kill('SIGKILL'); } catch {}
try { app.kill('SIGKILL'); } catch {}
try { execSync('pkill -f linux-unpacked/smartrescafe'); } catch {}
await stopScreen();
process.exit(0);
