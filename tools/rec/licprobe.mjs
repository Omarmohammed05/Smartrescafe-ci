import { spawn, execSync } from 'node:child_process';
import { startScreen, stopScreen, sleep } from './recorder.mjs';
const log=(...a)=>process.stdout.write(a.join(' ')+'\n');
const BIN = process.env.BIN;
await startScreen();
const app = spawn(BIN, ['--no-sandbox','--remote-debugging-port=9360'], { env:{...process.env, DISPLAY:':99', SRCF_DATA:'/tmp/lic-data'}, stdio:'ignore' });
const { WebSocket } = await import('ws');
let page=null;
for (let i=0;i<60&&!page;i++){ try{const l=await fetch('http://127.0.0.1:9360/json').then(r=>r.json());page=l.find(t=>t.type==='page'&&/127\.0\.0\.1:\d+/.test(t.url));}catch{} if(!page) await sleep(300); }
const ws=new WebSocket(page.webSocketDebuggerUrl,{perMessageDeflate:false,maxPayload:64*1024*1024});
await new Promise((res,rej)=>{ws.on('open',res);ws.on('error',rej);});
let id=0;const pending=new Map();
ws.on('message',raw=>{const m=JSON.parse(raw.toString());if(m.id&&pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id);}});
const send=(method,params={})=>new Promise(res=>{const i=++id;pending.set(i,res);ws.send(JSON.stringify({id:i,method,params}));});
const js=async e=>{const r=await send('Runtime.evaluate',{expression:e,returnByValue:true,awaitPromise:true});return r.result&&r.result.result?r.result.result.value:undefined;};
for(let i=0;i<40;i++){ if(await js('document.querySelector("#app") && document.querySelector("#app").children.length>0')) break; await sleep(250); }
await js(`(async()=>{const r=await api('/login',{method:'POST',body:{userId:1,pin:'1234'}});S.token=r.token;sessionStorage.setItem('srcf_token',r.token);await boot();go('#/license');})()`);
await sleep(2500);
log('LIC1 ' + String(await js(`(async()=>JSON.stringify(await api('/license')))()`)).slice(0,400));
const r = await js(`(async()=>{ try { const b=[...document.querySelectorAll('button')].find(e=>(e.innerText||'').trim()==='اسأل السيرفر دلوقتي'); if(!b) return 'nobtn'; b.click(); await new Promise(r=>setTimeout(r,6000)); return JSON.stringify(await api('/license')); } catch(e){ return 'ERR '+e.message; } })()`);
log('LIC2 ' + String(r).slice(0,600));
const codeRes = await js(`(async()=>{ try { const out = await api('/dashboard-phone/code', { method:'POST' }); return JSON.stringify(out).slice(0,300); } catch(e){ return 'ERR '+e.message; } })()`);
log('DASHCODE ' + String(codeRes));
await sleep(1500);
const a = await js(`(async()=>{ try { const out = await api('/assistant/ask', { method:'POST', body:{ prompt:'كام مبيعات النهاردة؟' } }); return JSON.stringify(out).slice(0,300); } catch(e){ return 'ERR '+e.message; } })()`);
log('ASST ' + String(a));
try { app.kill('SIGKILL'); } catch {}
try { execSync('pkill -f squashfs-root/smartrescafe'); } catch {}
await stopScreen();
process.exit(0);
