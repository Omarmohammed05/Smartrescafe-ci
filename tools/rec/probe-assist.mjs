import { spawn } from 'node:child_process';
import { startScreen, stopScreen, sleep } from '/downloads/smartrescafe/tools/rec/recorder.mjs';
const log=(...a)=>process.stdout.write(a.join(' ')+'\n');
await startScreen();
const child = spawn(process.env.BIN, ['--no-sandbox','--remote-debugging-port=9352'], { env:{...process.env, DISPLAY:':99', SRCF_DATA:'/tmp/blocks-data'}, stdio:'ignore' });
const { WebSocket } = await import('ws');
let page=null;
for (let i=0;i<60&&!page;i++){ try{const l=await fetch('http://127.0.0.1:9352/json').then(r=>r.json());page=l.find(t=>t.type==='page'&&/127\.0\.0\.1:\d+/.test(t.url));}catch{} if(!page) await sleep(300); }
const ws=new WebSocket(page.webSocketDebuggerUrl,{perMessageDeflate:false,maxPayload:64*1024*1024});
await new Promise((res,rej)=>{ws.on('open',res);ws.on('error',rej);});
let id=0;const pending=new Map();
ws.on('message',raw=>{const m=JSON.parse(raw.toString());if(m.id&&pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id);}});
const send=(method,params={})=>new Promise(res=>{const i=++id;pending.set(i,res);ws.send(JSON.stringify({id:i,method,params}));});
const js=async e=>{const r=await send('Runtime.evaluate',{expression:e,returnByValue:true,awaitPromise:true});return r.result&&r.result.result?r.result.result.value:undefined;};
for(let i=0;i<40;i++){ if(await js('document.querySelector("#app") && document.querySelector("#app").children.length>0')) break; await sleep(250); }
await js(`(async()=>{const r=await api('/login',{method:'POST',body:{userId:1,pin:'1234'}});S.token=r.token;sessionStorage.setItem('srcf_token',r.token);await boot();})()`);
await sleep(1500);
await js(`(typeof assistToggle==='function') ? assistToggle(true) : null`);
await sleep(1200);
log('PANEL ' + await js(`JSON.stringify([...document.querySelectorAll('input,textarea,button')].filter(e=>e.offsetParent!==null).slice(0,14).map(e=>e.tagName+'|'+(e.placeholder||'')+'|'+(e.innerText||'').trim().slice(0,22)))`));
await js(`go('#/purchases')`); await sleep(1500);
await js(`(()=>{const b=[...document.querySelectorAll('button')].find(e=>(e.innerText||'').trim()==='ضيف مادة'); if(b) b.click(); return !!b;})()`);
await sleep(1200);
log('ROW ' + await js(`JSON.stringify((()=>{const sel=[...document.querySelectorAll('select')].filter(s=>[...s.options].some(o=>/فراخ/.test(o.textContent)))[0]; if(!sel) return 'no select'; const row=sel.closest('tr')||sel.parentElement.parentElement; return {opts:[...sel.options].slice(0,6).map(o=>o.textContent.trim()), html:row.outerHTML.replace(/\\s+/g,' ').slice(0,500)};})())`));
try{child.kill('SIGKILL');}catch{}
await stopScreen(); process.exit(0);
