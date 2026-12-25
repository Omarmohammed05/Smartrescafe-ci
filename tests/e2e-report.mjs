// Report page for the end-to-end run (screenshot target).
import fs from 'node:fs';

const run = JSON.parse(fs.readFileSync('/tmp/e2e/result.json', 'utf8'));
const menu = JSON.parse(fs.readFileSync('/tmp/e2e/menu.json', 'utf8'));
const esc = (s) => String(s).replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]));

const rows = run.results.map((r, i) => `
  <tr class="${r.ok ? 'pass' : 'fail'}">
    <td class="n">${i + 1}</td><td>${esc(r.name)}</td><td class="c">${r.ok ? 'PASS' : 'FAIL'}</td>
  </tr>`).join('');

const passed = run.results.filter((r) => r.ok).length;

const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<style>
  :root{--ink:#0e2017;--dim:#5f7066;--line:#e3ebe4;--deep:#0f5c3a;--green:#1c7a4f;--mint:#eff7f1}
  *{box-sizing:border-box}
  body{margin:0;background:#f7faf7;color:var(--ink);font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;padding:32px 40px}
  h1{font-size:25px;margin:0 0 6px}
  .sub{color:var(--dim);font-size:13.5px;margin-bottom:18px}
  .badges{display:flex;gap:9px;margin-bottom:18px;flex-wrap:wrap}
  .badge{background:#fff;border:1px solid var(--line);border-radius:999px;padding:7px 13px;font-size:12.5px}
  .ok{background:var(--mint);border-color:#cfe3d6}
  .badge b{color:var(--deep)}
  table{width:100%;border-collapse:collapse;background:#fff;border:1px solid var(--line);border-radius:14px;overflow:hidden;font-size:13.5px}
  th,td{padding:10px 13px;text-align:left;border-bottom:1px solid #eef4ef}
  th{background:#f3f8f4;font-size:11.5px;letter-spacing:.04em;text-transform:uppercase;color:#3a4d42}
  tr:last-child td{border-bottom:none}
  td.n{color:var(--dim);width:32px}
  td.c{width:70px}
  tr.pass td:last-child{color:var(--green);font-weight:700}
  .foot{margin-top:18px;color:var(--dim);font-size:12.5px;line-height:1.7}
  .flow{display:flex;gap:8px;align-items:center;margin:14px 0 18px;flex-wrap:wrap;font-size:12.5px;color:#3a4d42}
  .step{background:#fff;border:1px solid var(--line);border-radius:10px;padding:8px 12px}
  .arrow{color:#9db3a5}
</style></head><body>
  <h1>Smart ResCafe — end-to-end: a partner's order into the app</h1>
  <div class="sub">${new Date(run.at).toLocaleString('en-GB', { timeZone: 'Africa/Cairo' })} · real worker (Workers runtime + D1) · the app's own collector and database · nothing deployed</div>
  <div class="badges">
    <div class="badge ok"><b>${passed}/${run.results.length}</b> cases passed</div>
    <div class="badge">order <b>#${esc(run.order.number)}</b> · total <b>${esc(run.order.total)}</b> ج.م</div>
    <div class="badge">priced by the app, not the partner</div>
  </div>
  <div class="flow">
    <span class="step">partner site</span><span class="arrow">→</span>
    <span class="step">API worker (signed, idempotent, hours checked)</span><span class="arrow">→</span>
    <span class="step">the app pulls with its push key</span><span class="arrow">→</span>
    <span class="step">app prices from its own menu</span><span class="arrow">→</span>
    <span class="step">app answers with its number and total</span><span class="arrow">→</span>
    <span class="step">partner reads confirmed</span>
  </div>
  <table><thead><tr><th>#</th><th>Case</th><th>Result</th></tr></thead><tbody>${rows}</tbody></table>
  <div class="foot">The shop's menu in this run: ${menu.items.length} items, ${menu.categories.length} categories, hours pushed with the snapshot, confirmation window 10 minutes.
  The order carried only item ids and quantities; the total (${esc(run.order.total)}) was computed by the app from its own prices, and the number ${esc(run.order.number)} came from the app's own sequence.</div>
</body></html>`;

fs.writeFileSync('/downloads/smartrescafe/tests/e2e-report.html', html);
console.log('e2e report written');
