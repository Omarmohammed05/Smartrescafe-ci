import { spawn, execSync } from 'node:child_process';
import { serve } from './serve.mjs';
const PORT = 4312, W = 1920, H = 1080, DISPLAY = ':99';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const env = { ...process.env, DISPLAY };
try { execSync('pkill -x Xvfb', { env }); } catch {}
try { execSync('rm -f /tmp/.X99-lock', { env }); } catch {}
await sleep(500);
const xvfb = spawn('Xvfb', [DISPLAY, '-screen', '0', `${W}x${H}x24`, '-nolisten', 'tcp'], { stdio: 'ignore' });
await sleep(1500);
const s = await serve({ port: PORT, dbFile: '/tmp/rec-t3.db' });
const chrome = spawn('/usr/bin/google-chrome', ['--disable-gpu','--hide-scrollbars','--no-first-run','--no-default-browser-check','--disable-translate','--disable-features=Translate,TranslateUI,OptimizationHints,MediaRouter','--app=' + `http://127.0.0.1:${PORT}/?t=${s.token}#/home`,'--window-position=0,0',`--window-size=${W},${H}`,'--remote-debugging-port=9412'], { stdio: 'ignore', env });
await sleep(6000);
execSync('xdotool mousemove 960 540', { env });
const grab = spawn('python3', ['tools/rec/grab.py','--width','1920','--height','1080','--fps','30','--duration','6','--cursor'], { env, stdio: ['ignore','pipe','inherit'] });
const ff = spawn('/opt/instinct/media/bin/ffmpeg', ['-y','-f','rawvideo','-pix_fmt','bgra','-s','1920x1080','-r','30','-i','-','-c:v','libx264','-preset','veryfast','-crf','20','-pix_fmt','yuv420p','/tmp/t3.mp4'], { stdio: ['pipe','ignore','inherit'] });
grab.stdout.pipe(ff.stdin);
await sleep(1500);
for (let i = 1; i <= 25; i++) { execSync(`xdotool mousemove ${960 - i*10} ${540 + i*6}`, { env }); await sleep(80); }
await sleep(3000);
console.log('grab done');
chrome.kill('SIGKILL'); xvfb.kill('SIGKILL');
setTimeout(() => process.exit(0), 2000);
