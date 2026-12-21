// Block 22a: the customer's menu at phone size, recorded from the page the table QR opens.
import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import { startScreen, stopScreen, sleep, x, W, H } from './recorder.mjs';

const BIN = process.env.BIN || '/tmp/art/squashfs-root/smartrescafe';
const OUT = '/downloads/blocks';
const DATA = '/tmp/blocks-data';
fs.mkdirSync(OUT, { recursive: true });
const Database = (await import('better-sqlite3')).default;
const db = new Database(DATA + '/smartrescafe.db', { readonly: true });
const tok = db.prepare("SELECT value FROM settings WHERE key='online_token'").get().value;
const on = db.prepare("SELECT value FROM settings WHERE key='online_ordering'").get();
console.log('token', tok, 'online_ordering', on && on.value, 'size', W + 'x' + H);

const { prof } = await startScreen();
const app = spawn(BIN, ['--no-sandbox'], { env: { ...process.env, DISPLAY: ':99', SRCF_DATA: DATA }, stdio: 'ignore' });
await sleep(8000);

const url = `http://127.0.0.1:4173/`;
const chrome = spawn('/usr/bin/google-chrome', ['--disable-gpu','--hide-scrollbars','--no-first-run','--no-default-browser-check','--disable-translate',
  `--user-data-dir=${prof}`, `--app=${url}`, '--window-position=0,0', `--window-size=${W},${H}`, '--remote-debugging-port=9354'],
  { stdio: 'ignore', env: { ...process.env, DISPLAY: ':99' } });
const { WebSocket } = await import('ws');
let page=null;
for (let i=0;i<60&&!page;i++){ try{const l=await fetch('http://127.0.0.1:9354/json').then(r=>r.json());page=l.find(t=>t.type==='page'&&/127\.0\.0\.1:4173/.test(t.url));}catch{} if(!page) await sleep(300); }
console.log('page', page ? page.url : 'NONE');
if (page) {
  const w = x('xdotool search --onlyvisible --name "." | tail -1').trim();
  if (w) { x(`xdotool windowsize ${w} ${W} ${H}`); x(`xdotool windowmove ${w} 0 0`); x(`xdotool windowraise ${w}`); }
  await sleep(1500);
  const ws=new WebSocket(page.webSocketDebuggerUrl,{perMessageDeflate:false,maxPayload:64*1024*1024});
  await new Promise((res,rej)=>{ws.on('open',res);ws.on('error',rej);});
  let id=0;const pending=new Map();
  ws.on('message',raw=>{const m=JSON.parse(raw.toString());if(m.id&&pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id);}});
  const send=(method,params={})=>new Promise(res=>{const i=++id;pending.set(i,res);ws.send(JSON.stringify({id:i,method,params}));});
  const js=async e=>{const r=await send('Runtime.evaluate',{expression:e,returnByValue:true,awaitPromise:true});return r.result&&r.result.result?r.result.result.value:undefined;};
  for(let i=0;i<40;i++){ if(await js('document.querySelector("#app") && document.querySelector("#app").children.length>0')) break; await sleep(250); }
  const ok = await js(`(async()=>{const r=await api('/login',{method:'POST',body:{userId:1,pin:'1234'}});S.token=r.token;sessionStorage.setItem('srcf_token',r.token);await boot();go('#/orders');return true;})()`);
  console.log('login', ok);
  await sleep(3000);
  console.log('screen', await js(`document.body.innerText.replace(/\\s+/g,' ').slice(0,120)`));
  const file = `${OUT}/block-22b.mp4`;
  const grab = spawn('python3', ['/downloads/smartrescafe/tools/rec/grab.py','--width',String(W),'--height',String(H),'--fps','30','--cursor'], { stdio:['ignore','pipe','ignore'], env:{...process.env, DISPLAY:':99'} });
  const ff = spawn('/opt/instinct/media/bin/ffmpeg', ['-y','-f','rawvideo','-pix_fmt','bgra','-s',`${W}x${H}`,'-r','30','-i','-','-c:v','libx264','-preset','veryfast','-crf','20','-pix_fmt','yuv420p','-movflags','+faststart',file], { stdio:['pipe','ignore','ignore'] });
  grab.stdout.pipe(ff.stdin);
  const t0 = Date.now();
  await sleep(2500);
  const menu = await fetch(`http://127.0.0.1:4173/api/menu/${tok}`).then(r=>r.json());
  const item = (menu.items||[])[0];
  const placed = await fetch(`http://127.0.0.1:4173/api/menu/${tok}/order`, { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({ customer:'عميل أونلاين', phone:'01000000000', note:'من غير سكر', type:'takeaway', lines:[{ itemId:item.id, qty:1 }] }) }).then(r=>r.json());
  console.log('placed', JSON.stringify(placed), 'item', item && item.name);
  await sleep(9000);
  console.log('end text', await js(`document.body.innerText.replace(/\\s+/g,' ').slice(0,200)`));
  const left = 15000 - (Date.now() - t0);
  if (left > 0) await sleep(left);
  try { grab.kill('SIGTERM'); } catch {}
  await new Promise((res)=>{ ff.on('exit',res); setTimeout(res,6000); });
  console.log('captured', file, ((Date.now()-t0)/1000).toFixed(1)+'s');
}
try { chrome.kill('SIGKILL'); } catch {}
try { app.kill('SIGKILL'); } catch {}
try { execSync('pkill -f squashfs-root/smartrescafe'); } catch {}
await stopScreen();
process.exit(0);
