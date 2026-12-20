'use strict';
// Dev harness: runs the same API the Electron app runs, plus the renderer over HTTP,
// so the app can be exercised and screenshotted in a plain browser.
const path = require('node:path');
const { openDb } = require('../core/db');
const { seed } = require('../core/seed');
const { createServer } = require('./api');

const port = Number(process.env.PORT || 4173);
const dbFile = process.env.SRCF_DB || path.join(__dirname, '..', '..', 'data', 'smartrescafe.db');
const db = openDb(dbFile);
seed(db);
const server = createServer({ db, outDir: path.join(__dirname, '..', '..', 'data', 'print-outs') });
server.listen(port, '127.0.0.1', () => console.log(`smartrescafe api on http://127.0.0.1:${port} db=${dbFile}`));
