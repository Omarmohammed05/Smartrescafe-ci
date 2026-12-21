import { spawn, execSync } from 'node:child_process';
import { startScreen, stopScreen, sleep, x } from './recorder.mjs';
const { prof } = await startScreen();
const chrome = spawn('/usr/bin/google-chrome', ['--disable-gpu','--hide-scrollbars','--no-first-run','--no-default-browser-check',
  `--user-data-dir=${prof}`, '--app=https://smartrescafe-menu.gym-software.workers.dev/m/3d2b25995a15f43aaf7d6cbc',
  '--window-position=0,0', '--window-size=390,844'], { stdio: 'ignore', env: { ...process.env, DISPLAY: ':99' } });
await sleep(9000);
const w = x('xdotool search --onlyvisible --name "." | tail -1').trim();
if (w) { x(`xdotool windowsize ${w} 390 844`); x(`xdotool windowmove ${w} 0 0`); x(`xdotool windowraise ${w}`); }
await sleep(2500);
x('scrot -o -a 0,0,390,844 /downloads/menu-live-390.png');
try { chrome.kill('SIGKILL'); } catch {}
await stopScreen();
process.exit(0);
