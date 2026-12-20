'use strict';
const net = require('node:net');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

function sendNetwork(printer, buffer, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const socket = new net.Socket();
    let done = false;
    const finish = (err) => {
      if (done) return; done = true;
      socket.destroy();
      if (err) reject(err); else resolve({ ok: true, transport: 'network' });
    };
    socket.setTimeout(timeoutMs);
    socket.on('timeout', () => finish(new Error(`الطابعة ${printer.host}:${printer.port} مش بترد`)));
    socket.on('error', (e) => finish(new Error(`مش قادر أوصل للطابعة ${printer.host}:${printer.port} (${e.code || e.message})`)));
    socket.connect(printer.port || 9100, printer.host, () => {
      socket.write(buffer, () => socket.end(() => finish(null)));
    });
  });
}

function sendFile(printer, buffer, outDir) {
  const dir = outDir || path.join(process.cwd(), 'data', 'print-outs');
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const file = path.join(dir, `${stamp}-${printer.kind || 'receipt'}.bin`);
  fs.writeFileSync(file, buffer);
  return Promise.resolve({ ok: true, transport: 'file', file });
}

function sendSpooler(printer, buffer) {
  return new Promise((resolve, reject) => {
    const tmp = path.join(os.tmpdir(), `srcf-${Date.now()}.bin`);
    fs.writeFileSync(tmp, buffer);
    if (process.platform === 'win32') {
      execFile('powershell', ['-NoProfile', '-Command',
        `Get-Content -Encoding Byte -Path '${tmp}' | Out-Printer -Name '${printer.name}'`],
        (err) => (err ? reject(err) : resolve({ ok: true, transport: 'spooler' })));
      return;
    }
    execFile('lp', ['-d', printer.name || 'default', tmp], (err) => (err ? reject(err) : resolve({ ok: true, transport: 'spooler' })));
  });
}

async function send(printer, buffer, opts = {}) {
  switch (printer.transport) {
    case 'network': return sendNetwork(printer, buffer, opts.timeoutMs);
    case 'file': return sendFile(printer, buffer, opts.outDir);
    case 'spooler':
    case 'usb': return sendSpooler(printer, buffer);
    default: throw new Error('نوع الاتصال بالطابعة مش معروف: ' + printer.transport);
  }
}

module.exports = { send, sendNetwork, sendFile, sendSpooler };
