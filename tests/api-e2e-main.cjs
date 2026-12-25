// Runs the end-to-end step inside Electron, because the database driver is built for Electron.
const { app } = require('electron');
app.disableHardwareAcceleration();

app.whenReady().then(async () => {
  try {
    await import('./api-e2e.mjs');
    app.exit(0);
  } catch (e) {
    console.error('e2e error:', (e && e.stack) || e);
    app.exit(1);
  }
});
