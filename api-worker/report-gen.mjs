// Builds a one-page HTML report of the Phase 1 acceptance run for a screenshot.
import fs from 'node:fs';

const dir = new URL('./', import.meta.url);
const results = JSON.parse(fs.readFileSync(new URL('./test-results.json', dir), 'utf8'));
const good = fs.readFileSync(new URL('./sample-good.json', dir), 'utf8');
const refused = fs.readFileSync(new URL('./sample-refused.json', dir), 'utf8');

const rows = results.results.map((r, i) => `
  <tr class="${r.ok ? 'pass' : 'fail'}">
    <td class="n">${i + 1}</td>
    <td>${r.name}</td>
    <td class="c">${r.expect}</td>
    <td class="c">${r.got}</td>
    <td class="code">${r.code || ''}</td>
    <td class="c">${r.ok ? 'PASS' : 'FAIL'}</td>
  </tr>`).join('');

const passed = results.results.filter((r) => r.ok).length;
const total = results.results.length;

const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<style>
  :root{--ink:#0e2017;--dim:#5f7066;--line:#e3ebe4;--deep:#0f5c3a;--green:#1c7a4f;--mint:#eff7f1;--bad:#a4342a}
  *{box-sizing:border-box}
  body{margin:0;background:#f7faf7;color:var(--ink);font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;padding:34px 40px 40px}
  h1{font-size:26px;margin:0 0 6px}
  .sub{color:var(--dim);font-size:14px;margin-bottom:22px}
  .badges{display:flex;gap:10px;margin-bottom:22px;flex-wrap:wrap}
  .badge{background:#fff;border:1px solid var(--line);border-radius:999px;padding:8px 14px;font-size:13px}
  .badge b{color:var(--deep)}
  .ok{background:var(--mint);border-color:#cfe3d6}
  table{width:100%;border-collapse:collapse;background:#fff;border:1px solid var(--line);border-radius:14px;overflow:hidden;font-size:13.5px}
  th,td{padding:9px 12px;text-align:left;border-bottom:1px solid #eef4ef}
  th{background:#f3f8f4;font-size:12px;letter-spacing:.04em;text-transform:uppercase;color:#3a4d42}
  tr:last-child td{border-bottom:none}
  td.n{color:var(--dim);width:34px}
  td.c{width:70px}
  td.code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;color:var(--dim)}
  tr.pass td:last-child{color:var(--green);font-weight:700}
  tr.fail td:last-child{color:var(--bad);font-weight:700}
  .cols{display:grid;grid-template-columns:1fr 1fr;gap:18px;margin-top:24px}
  .card{background:#fff;border:1px solid var(--line);border-radius:14px;padding:14px 16px}
  .card h2{font-size:13px;margin:0 0 10px;color:#3a4d42;letter-spacing:.03em;text-transform:uppercase}
  pre{margin:0;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11.5px;line-height:1.55;white-space:pre-wrap;unicode-bidi:plaintext;max-height:330px;overflow:hidden}
  .foot{margin-top:20px;color:var(--dim);font-size:12.5px;line-height:1.7}
</style></head><body>
  <h1>Smart ResCafe API — phase 1 acceptance run</h1>
  <div class="sub">${new Date(results.at).toLocaleString('en-GB', { timeZone: 'Africa/Cairo' })} · real Cloudflare Workers runtime (wrangler dev) · real D1 database · nothing deployed</div>
  <div class="badges">
    <div class="badge ok"><b>${passed}/${total}</b> cases passed</div>
    <div class="badge">key <b>${'sk_live_…'}</b> · scope read.menu · 20 req/min</div>
    <div class="badge">signing <b>HMAC-SHA256</b></div>
    <div class="badge">replay window <b>5 min</b> · nonce once</div>
  </div>
  <table>
    <thead><tr><th>#</th><th>Case</th><th>Expect</th><th>Got</th><th>Error code</th><th>Result</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <div class="cols">
    <div class="card"><h2>200 — GET /v1/menu, signed</h2><pre>${good.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]))}</pre></div>
    <div class="card"><h2>401 — the same endpoint with a bad signature</h2><pre>${refused.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]))}</pre></div>
  </div>
  <div class="foot">Every case is a real HTTP request carrying a real HMAC signature against the worker's own code and database.
  The key's secret is stored encrypted (AES-GCM with a worker secret), never in the clear; the request log and rate counters are in D1.</div>
</body></html>`;

fs.writeFileSync(new URL('./report.html', dir), html);
console.log('report.html written', html.length, 'bytes');
