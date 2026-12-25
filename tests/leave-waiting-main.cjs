// Runs the "leave one waiting" step inside Electron.
const { app } = require('electron');
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  try { await import('./leave-waiting.mjs'); app.exit(0); }
  catch (e) { console.error('leave-waiting error:', (e && e.stack) || e); app.exit(1); }
});
