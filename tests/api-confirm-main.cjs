// Runs the confirmation end-to-end step inside Electron.
const { app } = require('electron');
app.disableHardwareAcceleration();

app.whenReady().then(async () => {
  try {
    await import('./api-confirm-e2e.mjs');
    app.exit(0);
  } catch (e) {
    console.error('confirm e2e error:', (e && e.stack) || e);
    app.exit(1);
  }
});
