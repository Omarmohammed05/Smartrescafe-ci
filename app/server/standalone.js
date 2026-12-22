'use strict';
// Dev harness: runs the same API the Electron app runs, plus the renderer over HTTP,
// so the app can be exercised and screenshotted in a plain browser.
const path = require('node:path');
const { openDb } = require('../core/db');
const { seed, seedBase } = require('../core/seed');
const { createServer } = require('./api');

const port = Number(process.env.PORT || 4173);
const host = process.env.SRCF_HOST || '0.0.0.0';
const dbFile = process.env.SRCF_DB || path.join(__dirname, '..', '..', 'data', 'smartrescafe.db');
const db = openDb(dbFile);
// SRCF_EMPTY=1 gives the dev harness the same empty first run a buyer's install gets
if (process.env.SRCF_EMPTY === '1') seedBase(db); else seed(db);
const lan = require('../core/lan');
const { getSetting, setSetting } = require('../core/db');
if (!getSetting(db, 'device_fingerprint', '')) {
  setSetting(db, 'device_fingerprint', 'dev-' + require('node:crypto').randomBytes(6).toString('hex'));
}
if (!getSetting(db, 'device_name', '')) setSetting(db, 'device_name', 'الجهاز الرئيسي');
const server = createServer({ db, outDir: path.join(__dirname, '..', '..', 'data', 'print-outs'), deviceName: getSetting(db, 'device_name', '') });
server.listen(port, host, () => {
  const info = lan.startBeacon({
    fingerprint: getSetting(db, 'device_fingerprint', ''), name: getSetting(db, 'device_name', ''),
    port, branch: (db.prepare('SELECT name FROM branches LIMIT 1').get() || {}).name || '',
  });
  console.log(`smartrescafe api on http://${host}:${port} db=${dbFile} beacon=${info.port} lan=${info.addresses.join(',')}`);
  // the owner dashboard answers the relay only while it is turned on in the settings screen
  require('../core/dashboard').start(db);
  // online orders: collect what the relay is holding while the feature is on
  require('../core/online').start(db);
  // the tunnel belongs to this process: when it ends, the public link ends with it
  const tunnel = require('../core/tunnel');
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { tunnel.stop(null); process.exit(0); });
  process.on('exit', () => tunnel.stop(null));
});
