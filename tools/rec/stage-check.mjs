import { spawn, execSync } from 'node:child_process';
import { startScreen, stopScreen, sleep, x, W, H } from './recorder.mjs';
const BIN = '/downloads/smartrescafe/dist/linux-unpacked/smartrescafe';
const { prof } = await startScreen();
const app = spawn(BIN, ['--no-sandbox'], { env: { ...process.env, DISPLAY: ':99', SRCF_DATA: '/tmp/blocks-data' }, stdio: 'ignore' });
const srv = spawn('python3', ['-m', 'http.server', '4599', '--directory', '/tmp/phone-stage'], { stdio: 'ignore' });
await sleep(9000);
const chrome = spawn('/usr/bin/google-chrome', ['--disable-gpu','--hide-scrollbars','--no-first-run','--no-default-browser-check',
  `--user-data-dir=${prof}`, '--app=http://127.0.0.1:4599/index.html', '--window-position=0,0', `--window-size=${W},${H}`,
  '--remote-debugging-port=9399'], { stdio: 'ignore', env: { ...process.env, DISPLAY: ':99' } });
await sleep(6000);
x('scrot -o /downloads/stage-check.png');
console.log('WINDOWS', x('xdotool search --onlyvisible --name "." 2>/dev/null | wc -l').trim());
try { chrome.kill('SIGKILL'); } catch {}
try { app.kill('SIGKILL'); } catch {}
try { srv.kill('SIGKILL'); } catch {}
try { execSync('pkill -f linux-unpacked/smartrescafe'); } catch {}
try { execSync('pkill -f "http.server 4599"'); } catch {}
await stopScreen();
process.exit(0);
