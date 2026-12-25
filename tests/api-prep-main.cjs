// Runs the prep step inside Electron, because the database driver is built for Electron.
const { app } = require('electron');
app.disableHardwareAcceleration();

app.whenReady().then(async () => {
  try {
    await import('./api-prep.mjs');
    app.exit(0);
  } catch (e) {
    console.error('prep error:', (e && e.stack) || e);
    app.exit(1);
  }
});
