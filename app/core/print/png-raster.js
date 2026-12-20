'use strict';
const { PNG } = require('pngjs');

function pngToRaster(buffer, opts = {}) {
  const threshold = opts.threshold == null ? 160 : opts.threshold;
  const png = PNG.sync.read(buffer);
  const width = png.width;
  const height = png.height;
  const bytesPerRow = Math.ceil(width / 8);
  const out = Buffer.alloc(bytesPerRow * height, 0xff);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const r = png.data[idx], g = png.data[idx + 1], b = png.data[idx + 2], a = png.data[idx + 3];
      const lum = a < 128 ? 255 : 0.299 * r + 0.587 * g + 0.114 * b;
      if (lum < threshold) {
        const byteIndex = y * bytesPerRow + (x >> 3);
        out[byteIndex] &= ~(0x80 >> (x & 7));
      }
    }
  }
  return { bits: out, width, height, bytesPerRow };
}

module.exports = { pngToRaster };
