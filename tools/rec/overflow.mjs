import { spawn } from 'node:child_process';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const W = Number(process.argv[3] || 390);
const chrome = spawn('/usr/bin/google-chrome', ['--headless=new','--disable-gpu','--hide-scrollbars','--no-first-run','--no-default-browser-check','--window-size=390,900','--remote-debugging-port=9599','about:blank'], { stdio: 'ignore' });
await sleep(2200);
const list = await fetch('http://127.0.0.1:9599/json').then(r=>r.json());
const page = list.find(t=>t.type==='page');
const { WebSocket } = await import('ws');
const ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate:false });
await new Promise(r=>ws.on('open',r));
let id=0; const pending=new Map();
ws.on('message',(raw)=>{const m=JSON.parse(raw.toString()); if(m.id&&pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id);}});
const send=(m,p={})=>new Promise(res=>{const i=++id;pending.set(i,res);ws.send(JSON.stringify({id:i,method:m,params:p}));});
const js=async(e)=>(await send('Runtime.evaluate',{expression:e,returnByValue:true,awaitPromise:true})).result.result.value;
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride',{width:W,height:900,deviceScaleFactor:1,mobile:true});
await send('Page.navigate',{url:process.argv[2]});
await sleep(3500);
console.log(await js(`(() => {
  const vw = document.documentElement.clientWidth;
  const bad = [...document.querySelectorAll('*')].filter(e=>{const r=e.getBoundingClientRect(); return r.width>vw+2 || r.left<-2 || r.right>vw+2;})
    .map(e=>({tag:e.tagName.toLowerCase(),cls:(e.className||'').toString().slice(0,40),w:Math.round(e.getBoundingClientRect().width),l:Math.round(e.getBoundingClientRect().left),r:Math.round(e.getBoundingClientRect().right),txt:(e.innerText||'').trim().slice(0,30)}))
    .filter(x=>x.w>0).slice(0,25);
  return JSON.stringify({vw, scrollW: document.documentElement.scrollWidth, bodyScrollW: document.body.scrollWidth, bad}, null, 1);
})()`));
chrome.kill(); process.exit(0);
