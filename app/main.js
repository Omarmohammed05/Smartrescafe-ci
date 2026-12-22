'use strict';
// Smart ResCafe desktop shell: one window, the local API on a private port, and the
// receipt renderer used by the raster print path.
const { app, BrowserWindow, shell, Menu, dialog, ipcMain } = require('electron');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const { openDb, getSetting, setSetting } = require('./core/db');
const { seed, seedBase } = require('./core/seed');
const { createServer } = require('./server/api');
const relay = require('./core/relay');
const lan = require('./core/lan');
const tunnel = require('./core/tunnel');

app.disableHardwareAcceleration();
const ICON = path.join(__dirname, 'renderer', 'img', 'icon.png');
let win = null;
let server = null;
let baseUrl = '';

function dataDir() {
  const dir = process.env.SRCF_DATA || path.join(app.getPath('userData'), 'data');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

async function renderPng(html, widthPx) {
  const off = new BrowserWindow({
    show: false, width: widthPx, height: 400, webPreferences: { offscreen: true, javascript: false },
  });
  try {
    await off.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
    await new Promise((r) => setTimeout(r, 120));
    const image = await off.webContents.capturePage();
    return image.toPNG();
  } finally { off.destroy(); }
}

async function start() {
  const dbFile = path.join(dataDir(), 'smartrescafe.db');
  const db = openDb(dbFile);
  // A buyer's install starts empty and asks for the shop in the setup screen. Our own runs
  // (and the recording rigs) ask for the demo café with SRCF_DEMO=1.
  if (process.env.SRCF_DEMO === '1') seed(db); else seedBase(db);
  // the port is filled in once the server is listening, so the app can print the address a
  // phone or a tablet has to open, port and all
  // dataDir travels with the server: the backups folder, the restore safety copies and the
  // print-outs all belong beside the database, not wherever the process happened to start
  const serverOpts = { db, dataDir: dataDir(), renderPng, outDir: path.join(dataDir(), 'print-outs'), deviceName: getSetting(db, 'device_name', 'الجهاز الرئيسي') };
  server = createServer(serverOpts);
  // listen on the shop network, not just this machine, so a second device can open this one;
  // the window itself still talks to 127.0.0.1
  const wantedPort = Number(getSetting(db, 'lan_port', 4173)) || 4173;
  await new Promise((resolve) => {
    server.once('error', () => server.listen(0, '0.0.0.0', resolve));
    server.listen(wantedPort, '0.0.0.0', resolve);
  });
  const lanPort = server.address().port;
  serverOpts.port = lanPort;
  baseUrl = `http://127.0.0.1:${lanPort}`;
  if (!getSetting(db, 'device_fingerprint', '')) {
    setSetting(db, 'device_fingerprint', 'dev-' + require('node:crypto').randomBytes(6).toString('hex'));
  }
  // the online collector: publishes the menu and drains the customer's orders. A shop with no
  // internet must not notice it failing, so it is started and forgotten.
  try { const online = require('./core/online'); online.start(db); online.schedulePush(db); } catch (e) { /* offline is normal */ }
  // the branch link: this device holds the database, so if it is the main one it keeps the
  // outbound socket open for the branch's other devices. No internet just means no link.
  try {
    const bl = require('./core/branchlink');
    if (getSetting(db, 'branch_link', false) && bl.state(db).role === 'main') {
      bl.startMain(db, { port: lanPort, token: bl.internalToken(db) }).catch(() => {});
    }
  } catch (e) { /* offline is normal */ }
  lan.startBeacon({
    fingerprint: getSetting(db, 'device_fingerprint', ''), name: getSetting(db, 'device_name', 'الجهاز الرئيسي'),
    port: lanPort, branch: (db.prepare('SELECT name FROM branches LIMIT 1').get() || {}).name || '',
  });

  // Ask the licence relay in the background. A shop with no internet, a pending approval or
  // a dead relay all just leave the device on what it already has.
  const refreshLicence = () => relay.refresh(db, { version: app.getVersion(), dataDir: dataDir() }).catch(() => {});
  refreshLicence();
  setInterval(refreshLicence, 6 * 3600 * 1000);

  win = new BrowserWindow({
    width: 1366, height: 768, minWidth: 1180, minHeight: 700,
    backgroundColor: '#2B2358', show: false, icon: fs.existsSync(ICON) ? ICON : undefined,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  Menu.setApplicationMenu(null);
  win.loadURL(baseUrl);
  win.once('ready-to-show', () => win.show());
  // SRCF_SHOT=/path/to.png makes the packaged shell photograph its own window and quit,
  // so the desktop build can be verified without a person sitting in front of it.
  if (process.env.SRCF_SHOT) {
    let shot = false;
    const shoot = async () => {
      if (shot) return; shot = true;
      try {
        const img = await win.webContents.capturePage();
        fs.writeFileSync(process.env.SRCF_SHOT, img.toPNG());
        console.log('shot written', process.env.SRCF_SHOT, img.getSize());
      } catch (e) { console.error('shot failed', e.message); }
      app.quit();
    };
    win.webContents.once('did-finish-load', () => { console.log('loaded', baseUrl); setTimeout(shoot, 2500); });
    setTimeout(shoot, 12000);
  }
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  win.on('closed', () => { win = null; });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  // a restore changes the data under the running program, so the screen asks the shell to
  // start again instead of reloading a page that still holds old rows in memory
  ipcMain.handle('srcf:relaunch', () => { app.relaunch(); setTimeout(() => app.exit(0), 60); return true; });
  // a start-up failure must leave a trace on disk: an error box on a headless machine just
  // sits there, and the shop only sees a program that never opened
  app.whenReady().then(start).catch((e) => {
    try { fs.writeFileSync(path.join(dataDir(), 'startup-error.log'), String((e && e.stack) || e)); } catch {}
    try { fs.writeFileSync(path.join(require('os').tmpdir(), 'smartrescafe-startup-error.log'), String((e && e.stack) || e)); } catch {}
    dialog.showErrorBox('Smart ResCafe', e.message);
    app.quit();
  });
  app.on('window-all-closed', () => { if (server) server.close(); if (process.platform !== 'darwin') app.quit(); });
  // the public link exists only while the program is open: quitting kills the tunnel with it
  app.on('before-quit', () => { tunnel.stop(null); });
  app.on('will-quit', () => { tunnel.stop(null); });
  process.on('exit', () => { tunnel.stop(null); });
  app.on('activate', () => { if (!win && baseUrl) start(); });
}
