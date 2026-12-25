// Builds the Phase 2 report page (screenshot target).
import fs from 'node:fs';

const dir = new URL('./', import.meta.url);
const run = JSON.parse(fs.readFileSync(new URL('./test2-results.json', dir), 'utf8'));
const esc = (s) => String(s).replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]));

const rows = run.results.map((r, i) => `
  <tr class="${r.ok ? 'pass' : 'fail'}">
    <td class="n">${i + 1}</td><td>${esc(r.name)}</td>
    <td class="c">${esc(r.expect)}</td><td class="c">${esc(r.got)}</td>
    <td class="code">${esc(r.code || '')}</td>
    <td class="c">${r.ok ? 'PASS' : 'FAIL'}</td>
  </tr>`).join('');

const closed = run.results.find((r) => r.code === 'shop_closed');
const accepted = run.results.find((r) => r.name === 'partner reads the order');
const passed = run.results.filter((r) => r.ok).length;

const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<style>
  :root{--ink:#0e2017;--dim:#5f7066;--line:#e3ebe4;--deep:#0f5c3a;--green:#1c7a4f;--mint:#eff7f1;--bad:#a4342a}
  *{box-sizing:border-box}
  body{margin:0;background:#f7faf7;color:var(--ink);font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;padding:30px 40px 36px}
  h1{font-size:25px;margin:0 0 6px}
  .sub{color:var(--dim);font-size:13.5px;margin-bottom:18px}
  .badges{display:flex;gap:9px;margin-bottom:18px;flex-wrap:wrap}
  .badge{background:#fff;border:1px solid var(--line);border-radius:999px;padding:7px 13px;font-size:12.5px}
  .badge b{color:var(--deep)}
  .ok{background:var(--mint);border-color:#cfe3d6}
  table{width:100%;border-collapse:collapse;background:#fff;border:1px solid var(--line);border-radius:14px;overflow:hidden;font-size:13px}
  th,td{padding:8px 11px;text-align:left;border-bottom:1px solid #eef4ef}
  th{background:#f3f8f4;font-size:11.5px;letter-spacing:.04em;text-transform:uppercase;color:#3a4d42}
  tr:last-child td{border-bottom:none}
  td.n{color:var(--dim);width:30px}
  td.c{width:62px}
  td.code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11.5px;color:var(--dim)}
  tr.pass td:last-child{color:var(--green);font-weight:700}
  .cols{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-top:20px}
  .card{background:#fff;border:1px solid var(--line);border-radius:14px;padding:13px 15px}
  .card h2{font-size:12px;margin:0 0 9px;color:#3a4d42;letter-spacing:.03em;text-transform:uppercase}
  pre{margin:0;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;line-height:1.5;white-space:pre-wrap;unicode-bidi:plaintext;max-height:250px;overflow:hidden}
  .foot{margin-top:16px;color:var(--dim);font-size:12.5px;line-height:1.65}
</style></head><body>
  <h1>Smart ResCafe API — phase 2 acceptance run (with order confirmation)</h1>
  <div class="sub">${new Date(run.at).toLocaleString('en-GB', { timeZone: 'Africa/Cairo' })} · real Workers runtime · real D1 · real webhook receiver on a socket · nothing deployed</div>
  <div class="badges">
    <div class="badge ok"><b>${passed}/${run.results.length}</b> cases passed</div>
    <div class="badge">orders <b>pending_confirmation → confirmed</b> · shop pulls, rings and confirms</div>
    <div class="badge">idempotency <b>24h</b> · one order, not two</div>
    <div class="badge">webhooks <b>signed + retried</b></div>
    <div class="badge">closed shop <b>409 shop_closed</b></div>
    <div class="badge">orders wait for <b>confirmation</b> · auto-refused after the shop's window</div>
  </div>
  <table><thead><tr><th>#</th><th>Case</th><th>Expect</th><th>Got</th><th>Detail</th><th>Result</th></tr></thead><tbody>${rows}</tbody></table>
  <div class="cols">
    <div class="card"><h2>409 — an order while the shop is closed</h2><pre>${esc(JSON.stringify(closed && closed.parsed, null, 2))}</pre></div>
    <div class="card"><h2>200 — the order after the shop accepted it</h2><pre>${esc(JSON.stringify(accepted && accepted.parsed, null, 2))}</pre></div>
  </div>
  <div class="foot">Webhooks that arrived during the run: ${esc((run.webhooks || []).map((w) => w.event).join(', '))} — each one verified against the partner's secret.
  Opening hours were judged by the worker in the shop's timezone: the open shop accepted the order, the closed one refused it and said when it opens next.</div>
</body></html>`;

fs.writeFileSync(new URL('./report2.html', dir), html);
console.log('report2.html written');
