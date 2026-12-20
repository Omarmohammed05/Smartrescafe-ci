'use strict';
// Reading an item list out of the file a shop actually has: an Excel sheet with four columns
// (code, name, category, price), or the same thing saved as CSV. No dependencies: an .xlsx is
// a zip of XML, so this unzips the two parts it needs and reads the cells.

const zlib = require('node:zlib');

// Minimal zip reader: walk the central directory and inflate each entry we care about.
function unzip(buf) {
  const out = new Map();
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0 && i > buf.length - 66000; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('الملف مش ملف Excel صالح');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count && p + 46 <= buf.length; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOff = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nameLen).toString('utf8');
    const lNameLen = buf.readUInt16LE(localOff + 26);
    const lExtraLen = buf.readUInt16LE(localOff + 28);
    const dataStart = localOff + 30 + lNameLen + lExtraLen;
    const raw = buf.slice(dataStart, dataStart + compSize);
    if (method === 0) out.set(name, raw);
    else if (method === 8) {
      try { out.set(name, zlib.inflateRawSync(raw)); } catch { /* skip a part we cannot read */ }
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

function decodeXml(s) {
  return String(s)
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}

function sharedStrings(xml) {
  if (!xml) return [];
  const out = [];
  const re = /<si>([\s\S]*?)<\/si>/g;
  let m;
  while ((m = re.exec(xml))) {
    const parts = [...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((x) => decodeXml(x[1]));
    out.push(parts.join(''));
  }
  return out;
}

function colIndex(ref) {
  const letters = String(ref).replace(/[0-9]/g, '');
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function sheetRows(xml, shared) {
  const rows = [];
  const rowRe = /<row[^>]*>([\s\S]*?)<\/row>/g;
  let r;
  while ((r = rowRe.exec(xml))) {
    const cells = [];
    const cellRe = /<c([^>]*)>([\s\S]*?)<\/c>/g;
    let c;
    while ((c = cellRe.exec(r[1]))) {
      const attrs = c[1];
      const body = c[2];
      const ref = (attrs.match(/r="([A-Z]+\d+)"/) || [])[1];
      const type = (attrs.match(/t="([^"]+)"/) || [])[1];
      let value = '';
      if (type === 's') {
        const idx = Number((body.match(/<v>([\s\S]*?)<\/v>/) || [])[1]);
        value = shared[idx] == null ? '' : shared[idx];
      } else if (type === 'inlineStr') {
        value = decodeXml((body.match(/<t[^>]*>([\s\S]*?)<\/t>/) || [])[1] || '');
      } else {
        value = decodeXml((body.match(/<v>([\s\S]*?)<\/v>/) || [])[1] || '');
      }
      if (ref) cells[colIndex(ref)] = value;
      else cells.push(value);
    }
    rows.push(cells.map((v) => (v == null ? '' : v)));
  }
  return rows;
}

function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (ch !== '\r') cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

// Four columns, in this order: code, name, category, price. A header row is skipped when its
// first cell is a word rather than a code.
function toItems(rows) {
  const out = [];
  const seen = new Set();
  for (const cells of rows) {
    const clean = (cells || []).map((v) => String(v == null ? '' : v).trim());
    if (!clean.some((v) => v)) continue;
    const [code, name, category, price] = clean;
    if (!name) continue;
    if (/^(code|كود|باركود)$/i.test(code) || /^(name|الاسم|اسم الصنف|الصنف)$/i.test(name)) continue;
    const key = (code || name).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ code, name, category: category || 'منيو مستورد', price: Number(String(price).replace(/[^\d.-]/g, '')) || 0 });
  }
  return out;
}

function parseItemFile(buffer, filename = '') {
  const name = String(filename).toLowerCase();
  if (name.endsWith('.csv') || name.endsWith('.txt')) {
    return toItems(parseCsv(buffer.toString('utf8')));
  }
  // anything else is treated as xlsx: unzip and read the first sheet
  const files = unzip(buffer);
  const shared = sharedStrings((files.get('xl/sharedStrings.xml') || Buffer.from('')).toString('utf8'));
  let sheetName = [...files.keys()].find((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k));
  if (!sheetName) throw new Error('الملف مفيهوش شيت');
  const xml = files.get(sheetName).toString('utf8');
  return toItems(sheetRows(xml, shared));
}

const TEMPLATE_CSV = '\ufeffcode,name,category,price\n1001,شاي,مشروبات ساخنة,15\n1002,لاتيه,مشروبات ساخنة,50\n1003,بيبسي,مشروبات باردة,20\n';

module.exports = { parseItemFile, toItems, parseCsv, unzip, TEMPLATE_CSV };
