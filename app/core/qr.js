'use strict';
// A small QR encoder, no dependency.
//
// Byte mode, error correction level L, versions 1 to 10 — that covers any menu link (a few
// dozen characters) and leaves room to spare. The app has to work on a shop machine with no
// internet and inside the packaged app, so the code is here rather than in node_modules.
//
// Usage:
//   const qr = require('./qr');
//   qr.svg('https://smartrescafe.pages.dev/m/abc123', { scale: 8, margin: 4 })  // <svg …> string
//   qr.matrix('…')                                                             // boolean rows

// ---- the sizes this encoder supports: total codewords, EC codewords per block, block groups
const VERSIONS = {
  1: { ec: 7, groups: [[1, 19]] },
  2: { ec: 10, groups: [[1, 34]] },
  3: { ec: 15, groups: [[1, 55]] },
  4: { ec: 20, groups: [[1, 80]] },
  5: { ec: 26, groups: [[1, 108]] },
  6: { ec: 18, groups: [[2, 68]] },
  7: { ec: 20, groups: [[2, 78]] },
  8: { ec: 24, groups: [[2, 97]] },
  9: { ec: 30, groups: [[2, 116]] },
  10: { ec: 18, groups: [[2, 68], [2, 69]] },
};

const ALIGN = {
  1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30],
  6: [6, 34], 7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50],
};

// ---- GF(256), primitive polynomial 0x11d
const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
(function buildTables() {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
})();

const gfMul = (a, b) => (a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]]);

function rsGenerator(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], EXP[i]);
    }
    poly = next;
  }
  return poly; // length degree + 1, leading 1
}

function rsRemainder(data, degree) {
  const gen = rsGenerator(degree);
  const out = new Uint8Array(degree);
  for (const byte of data) {
    const factor = byte ^ out[0];
    out.copyWithin(0, 1);
    out[degree - 1] = 0;
    for (let i = 0; i < degree; i++) out[i] ^= gfMul(gen[i + 1], factor);
  }
  return out;
}

// ---- bit stream
function bitsToBytes(bits) {
  const out = [];
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | (bits[i + j] || 0);
    out.push(b);
  }
  return out;
}

function pickVersion(byteLength) {
  for (let v = 1; v <= 10; v++) {
    const dataCodewords = VERSIONS[v].groups.reduce((s, [n, c]) => s + n * c, 0);
    const header = 4 + (v >= 10 ? 16 : 8);
    if (byteLength * 8 + header <= dataCodewords * 8) return v;
  }
  throw new Error('النص طويل على كود QR');
}

function encodeData(bytes, version) {
  const dataCodewords = VERSIONS[version].groups.reduce((s, [n, c]) => s + n * c, 0);
  const bits = [];
  const push = (value, len) => { for (let i = len - 1; i >= 0; i--) bits.push((value >>> i) & 1); };
  push(0b0100, 4);                              // byte mode
  push(bytes.length, version >= 10 ? 16 : 8);   // character count
  for (const b of bytes) push(b, 8);
  const capacity = dataCodewords * 8;
  for (let i = 0; i < 4 && bits.length < capacity; i++) bits.push(0);
  while (bits.length % 8) bits.push(0);
  const out = bitsToBytes(bits);
  const pad = [0xec, 0x11];
  for (let i = 0; out.length < dataCodewords; i++) out.push(pad[i % 2]);
  return out;
}

function interleave(data, version) {
  const { ec, groups } = VERSIONS[version];
  const blocks = [];
  let offset = 0;
  for (const [count, size] of groups) {
    for (let i = 0; i < count; i++) {
      const chunk = data.slice(offset, offset + size);
      offset += size;
      blocks.push({ data: chunk, ec: rsRemainder(chunk, ec) });
    }
  }
  const out = [];
  const maxData = Math.max(...blocks.map((b) => b.data.length));
  for (let i = 0; i < maxData; i++) for (const b of blocks) if (i < b.data.length) out.push(b.data[i]);
  for (let i = 0; i < ec; i++) for (const b of blocks) out.push(b.ec[i]);
  return out;
}

// ---- the grid
function blankGrid(size) {
  return Array.from({ length: size }, () => new Array(size).fill(null));
}

function placeFinder(grid, row, col) {
  for (let r = -1; r <= 7; r++) {
    for (let c = -1; c <= 7; c++) {
      const rr = row + r;
      const cc = col + c;
      if (rr < 0 || cc < 0 || rr >= grid.length || cc >= grid.length) continue;
      const inRing = (r >= 0 && r <= 6 && (c === 0 || c === 6)) || (c >= 0 && c <= 6 && (r === 0 || r === 6));
      const inCore = r >= 2 && r <= 4 && c >= 2 && c <= 4;
      grid[rr][cc] = inRing || inCore;
    }
  }
}

function placeAlignment(grid, version) {
  const centers = ALIGN[version];
  for (const r of centers) {
    for (const c of centers) {
      if ((r === 6 && c === 6) || (r === 6 && c === grid.length - 7) || (r === grid.length - 7 && c === 6)) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const ring = Math.max(Math.abs(dr), Math.abs(dc));
          grid[r + dr][c + dc] = ring !== 1;
        }
      }
    }
  }
}

function placeTiming(grid) {
  const size = grid.length;
  for (let i = 8; i < size - 8; i++) {
    const bit = i % 2 === 0;
    if (grid[6][i] === null) grid[6][i] = bit;
    if (grid[i][6] === null) grid[i][6] = bit;
  }
}

function reserveFormat(grid) {
  const size = grid.length;
  for (let i = 0; i < 9; i++) {
    if (grid[8][i] === null) grid[8][i] = false;
    if (grid[i][8] === null) grid[i][8] = false;
  }
  for (let i = 0; i < 8; i++) {
    if (grid[8][size - 1 - i] === null) grid[8][size - 1 - i] = false;
    if (grid[size - 1 - i][8] === null) grid[size - 1 - i][8] = false;
  }
  grid[size - 8][8] = true; // the dark module
}

function placeData(grid, codewords) {
  const size = grid.length;
  let bitIndex = 0;
  const totalBits = codewords.length * 8;
  const bitAt = (i) => (i < totalBits ? (codewords[i >> 3] >> (7 - (i & 7))) & 1 : 0);
  let upward = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col--; // the timing column is not part of the data region
    for (let i = 0; i < size; i++) {
      const row = upward ? size - 1 - i : i;
      for (const c of [col, col - 1]) {
        if (grid[row][c] !== null) continue;
        grid[row][c] = bitAt(bitIndex) === 1;
        bitIndex++;
      }
    }
    upward = !upward;
  }
}

const MASKS = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (r, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

function applyMask(grid, mask, reserved) {
  const size = grid.length;
  const out = grid.map((row) => row.slice());
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (reserved[r][c]) continue;
      if (MASKS[mask](r, c)) out[r][c] = !out[r][c];
    }
  }
  return out;
}

function bch(value, poly, bits) {
  let v = value << (bits - 1);
  for (let i = bits - 1 + Math.floor(Math.log2(value || 1)) + 1; i >= bits - 1; i--) {
    if ((v >> i) & 1) v ^= poly << (i - (bits - 1));
  }
  return v;
}

function formatBits(mask) {
  const data = (0b01 << 3) | mask; // level L
  let rem = data << 10;
  for (let i = 14; i >= 10; i--) if ((rem >> i) & 1) rem ^= 0x537 << (i - 10);
  return ((data << 10) | rem) ^ 0x5412;
}

function versionBits(version) {
  let rem = version << 12;
  for (let i = 17; i >= 12; i--) if ((rem >> i) & 1) rem ^= 0x1f25 << (i - 12);
  return (version << 12) | rem;
}

function drawFormat(grid, mask) {
  const size = grid.length;
  const bits = formatBits(mask);
  const bit = (i) => ((bits >> i) & 1) === 1;
  // the two copies sit in a fixed order: bit 0 first, up column 8 and along row 8
  for (let i = 0; i < 15; i++) {
    if (i < 6) grid[i][8] = bit(i);
    else if (i < 8) grid[i + 1][8] = bit(i);
    else grid[size - 15 + i][8] = bit(i);
  }
  for (let i = 0; i < 15; i++) {
    if (i < 8) grid[8][size - i - 1] = bit(i);
    else if (i < 9) grid[8][15 - i - 1 + 1] = bit(i);
    else grid[8][15 - i - 1] = bit(i);
  }
  grid[size - 8][8] = true;
}

function drawVersion(grid, version) {
  if (version < 7) return;
  const size = grid.length;
  const bits = versionBits(version);
  for (let i = 0; i < 18; i++) {
    const b = ((bits >> i) & 1) === 1;
    const r = Math.floor(i / 3);
    const c = i % 3;
    grid[size - 11 + c][r] = b;
    grid[r][size - 11 + c] = b;
  }
}

function penalty(grid) {
  const size = grid.length;
  let score = 0;
  const run = (get) => {
    for (let i = 0; i < size; i++) {
      let last = null;
      let len = 0;
      for (let j = 0; j < size; j++) {
        const v = get(i, j);
        if (v === last) len++;
        else { if (len >= 5) score += 3 + (len - 5); last = v; len = 1; }
      }
      if (len >= 5) score += 3 + (len - 5);
    }
  };
  run((i, j) => grid[i][j]);
  run((i, j) => grid[j][i]);
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = grid[r][c];
      if (v === grid[r][c + 1] && v === grid[r + 1][c] && v === grid[r + 1][c + 1]) score += 3;
    }
  }
  const pattern = [true, false, true, true, true, false, true, false, false, false, false];
  const pattern2 = [false, false, false, false, true, false, true, true, true, false, true];
  const matches = (get, i, j, p) => { for (let k = 0; k < 11; k++) if (get(i, j + k) !== p[k]) return false; return true; };
  for (let i = 0; i < size; i++) {
    for (let j = 0; j <= size - 11; j++) {
      if (matches((a, b) => grid[a][b], i, j, pattern)) score += 40;
      if (matches((a, b) => grid[a][b], i, j, pattern2)) score += 40;
      if (matches((a, b) => grid[b][a], i, j, pattern)) score += 40;
      if (matches((a, b) => grid[b][a], i, j, pattern2)) score += 40;
    }
  }
  let dark = 0;
  for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) if (grid[r][c]) dark++;
  const pct = (dark * 100) / (size * size);
  score += Math.floor(Math.abs(pct - 50) / 5) * 10;
  return score;
}

function matrix(text) {
  const bytes = [...Buffer.from(String(text), 'utf8')];
  const version = pickVersion(bytes.length);
  const codewords = interleave(encodeData(bytes, version), version);
  const size = version * 4 + 17;

  const base = blankGrid(size);
  placeFinder(base, 0, 0);
  placeFinder(base, 0, size - 7);
  placeFinder(base, size - 7, 0);
  placeAlignment(base, version);
  placeTiming(base);
  reserveFormat(base);
  placeData(base, codewords);

  // which cells belong to function patterns: those keep their value through the mask
  const reserved = base.map((row, r) => row.map((v, c) => {
    if (r === 6 || c === 6) return true;
    // a finder plus its separator is 8 modules; the column just outside it is data
    const nearFinder = (r < 8 && c < 8) || (r < 8 && c >= size - 8) || (r >= size - 8 && c < 8);
    if (nearFinder) return true;
    if (version >= 7 && ((r < 6 && c > size - 12) || (c < 6 && r > size - 12))) return true;
    const centers = ALIGN[version];
    for (const ar of centers) for (const ac of centers) {
      if (Math.abs(r - ar) <= 2 && Math.abs(c - ac) <= 2) {
        if ((ar === 6 && ac === 6) || (ar === 6 && ac === size - 7) || (ar === size - 7 && ac === 6)) continue;
        return true;
      }
    }
    return false;
  }));

  let best = null;
  for (let mask = 0; mask < 8; mask++) {
    const grid = applyMask(base, mask, reserved);
    drawFormat(grid, mask);
    drawVersion(grid, version);
    const score = penalty(grid);
    if (!best || score < best.score) best = { score, grid };
  }
  return best.grid;
}

function svg(text, opts = {}) {
  const grid = matrix(text);
  const scale = opts.scale || 8;
  const margin = opts.margin == null ? 4 : opts.margin;
  const size = grid.length + margin * 2;
  let path = '';
  for (let r = 0; r < grid.length; r++) {
    for (let c = 0; c < grid.length; c++) {
      if (grid[r][c]) path += `M${c + margin} ${r + margin}h1v1h-1z`;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size * scale}" height="${size * scale}" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges">` +
    `<rect width="${size}" height="${size}" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
}

module.exports = { matrix, svg, pickVersion, VERSIONS };
