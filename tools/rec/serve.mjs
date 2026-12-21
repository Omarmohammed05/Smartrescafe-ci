// Starts the app's API server on a fresh demo database, for the recorder.
import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { createServer } = require('../../app/server/api.js');
const { demoData } = require('../demo-data.mjs');
const { startBeacon } = require('../../app/core/lan.js');

export async function serve({ port, dbFile, keep = false }) {
  if (!keep) for (const f of [dbFile, dbFile + '-wal', dbFile + '-shm']) fs.rmSync(f, { force: true });
  const r = demoData(dbFile);
  const server = createServer({ db: r.db, outDir: path.join(path.dirname(dbFile), 'print-outs') });
  await new Promise((res) => server.listen(port, '0.0.0.0', res));
  try { startBeacon({ fingerprint: 'rec-main-device', name: 'الجهاز الرئيسي', port, branch: 'الفرع الرئيسي' }); } catch {}
  // skip the one-time shop-details screen: the recording starts on real screens
  r.db.prepare("INSERT INTO settings(key,value) VALUES('profile_done','1') ON CONFLICT(key) DO UPDATE SET value='1'").run();
  const login = await fetch(`http://127.0.0.1:${port}/api/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ userId: 1, pin: '1234' }),
  }).then((x) => x.json());
  return { db: r.db, openOrder: r.openOrder, token: login.token, server };
}
