// Renders the download page and pictures the new per-feature guide, so the section is checked
// by eye rather than by trusting the HTML.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import WebSocket from 'ws';
const CDP = 9345, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn('/usr/bin/google-chrome', ['--headless=new','--no-sandbox','--disable-gpu','--hide-scrollbars',`--remote-debugging-port=${CDP}`,'--window-size=1400,1000','about:blank'], { stdio: 'ignore' });
let ws, id = 0; const pending = new Map();
for (let i = 0; i < 40; i++) {
  try { const l = await fetch(`http://127.0.0.1:${CDP}/json`).then(x=>x.json()); const p = l.find(t=>t.type==='page');
    if (p) { ws = new WebSocket(p.webSocketDebuggerUrl,{perMessageDeflate:false}); await new Promise((res,rej)=>{ws.on('open',res);ws.on('error',rej);});
      ws.on('message',(raw)=>{const m=JSON.parse(raw.toString()); if(m.id&&pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id);}}); break; } } catch {}
  await sleep(250);
}
const send = (method, params={}) => new Promise((res)=>{const i=++id;pending.set(i,res);ws.send(JSON.stringify({id:i,method,params}));});
await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride',{width:1400,height:1000,deviceScaleFactor:1,mobile:false});
await send('Page.navigate',{url:'file:///downloads/smartrescafe/site/index.html#guide'});
await sleep(2500);
await send('Runtime.evaluate',{expression:`(()=>{const d=document.querySelector('#g-pos'); if(d) d.open=true; const g=document.querySelector('#guide'); if(g) g.scrollIntoView(); return 'ok';})()`,returnByValue:true});
await sleep(1200);
let r = await send('Page.captureScreenshot',{format:'png'});
fs.writeFileSync('/downloads/smartrescafe/shots/90-site-guide.png', Buffer.from(r.result.data,'base64'));
await send('Runtime.evaluate',{expression:`(()=>{const d=document.querySelector('#g-assistant'); if(d){d.open=true; d.scrollIntoView();} return 'ok';})()`,returnByValue:true});
await sleep(1500);
r = await send('Page.captureScreenshot',{format:'png'});
fs.writeFileSync('/downloads/smartrescafe/shots/91-site-guide-2.png', Buffer.from(r.result.data,'base64'));
const check = await send('Runtime.evaluate',{expression:`(()=>{const imgs=[...document.querySelectorAll('#guide img')]; return JSON.stringify({blocks:document.querySelectorAll('#guide details').length, imgs:imgs.length, broken:imgs.filter(i=>!i.complete||i.naturalWidth===0).length});})()`,returnByValue:true});
console.log(check.result.result.value);
chrome.kill('SIGKILL'); process.exit(0);
