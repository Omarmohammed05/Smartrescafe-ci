'use strict';
const fs = require('node:fs');
const path = require('node:path');

const CP1256 = JSON.parse(fs.readFileSync(path.join(__dirname, 'cp1256.json'), 'utf8'));

const ESC = 0x1b, GS = 0x1d, LF = 0x0a;

function encodeCp1256(text) {
  const out = [];
  for (const ch of String(text)) {
    if (ch === '\n') { out.push(LF); continue; }
    const b = CP1256[ch];
    out.push(typeof b === 'number' ? b : 0x3f);
  }
  return Buffer.from(out);
}

class EscPos {
  constructor(opts = {}) {
    this.widthMm = opts.widthMm || 80;
    this.charsPerLine = opts.charsPerLine || (this.widthMm === 58 ? 32 : 48);
    this.codePage = opts.codePage == null ? 22 : opts.codePage;
    this.chunks = [];
  }

  raw(buf) { this.chunks.push(Buffer.isBuffer(buf) ? buf : Buffer.from(buf)); return this; }
  cmd(...bytes) { this.chunks.push(Buffer.from(bytes)); return this; }

  init() { return this.cmd(ESC, 0x40); }
  codePageSelect(n) { return this.cmd(ESC, 0x74, n); }
  align(dir) { return this.cmd(ESC, 0x61, dir === 'center' ? 1 : dir === 'right' ? 2 : 0); }
  bold(on) { return this.cmd(ESC, 0x45, on ? 1 : 0); }
  size(w = 1, h = 1) { return this.cmd(GS, 0x21, ((w - 1) << 4) | (h - 1)); }
  feed(n = 1) { return this.cmd(ESC, 0x64, n); }
  cut(partial = true) { return this.cmd(GS, 0x56, partial ? 66 : 65, 0); }
  drawer(pin = 2) { return this.cmd(ESC, 0x70, pin === 2 ? 0 : 1, 60, 120); }

  text(s) { return this.raw(encodeCp1256(s)); }
  line(s = '') { this.text(s); return this.cmd(LF); }
  hr(ch = '-') { return this.line(ch.repeat(this.charsPerLine)); }

  cols(rightText, leftText, width) {
    const w = width || this.charsPerLine;
    const a = String(rightText); const b = String(leftText);
    const gap = Math.max(1, w - a.length - b.length);
    return this.line(a + ' '.repeat(gap) + b);
  }

  qr(data, size = 6) {
    const bytes = Buffer.from(String(data), 'utf8');
    const len = bytes.length + 3;
    const pL = len & 0xff, pH = (len >> 8) & 0xff;
    this.cmd(GS, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00);
    this.cmd(GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, size);
    this.cmd(GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31);
    this.cmd(GS, 0x28, 0x6b, pL, pH, 0x31, 0x50, 0x30);
    this.raw(bytes);
    return this.cmd(GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30);
  }

  barcode(code128, data) {
    const bytes = Buffer.from(String(data), 'ascii');
    this.cmd(GS, 0x68, 0x50);
    this.cmd(GS, 0x77, 0x02);
    this.cmd(GS, 0x48, 0x02);
    this.cmd(GS, 0x6b, code128, bytes.length);
    this.raw(bytes);
    return this.cmd(LF);
  }

  raster(bits, width, height) {
    const bytesPerRow = Math.ceil(width / 8);
    const header = Buffer.from([GS, 0x76, 0x30, 0x00, bytesPerRow & 0xff, (bytesPerRow >> 8) & 0xff, height & 0xff, (height >> 8) & 0xff]);
    this.chunks.push(header);
    this.chunks.push(bits);
    return this;
  }

  bytes() { return Buffer.concat(this.chunks); }
}

module.exports = { EscPos, encodeCp1256, CP1256 };
