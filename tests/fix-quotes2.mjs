import fs from 'node:fs';
const p = '/downloads/smartrescafe/app/core/online.js';
let s = fs.readFileSync(p, 'utf8');
const before = s.split('\n').filter((l) => l.includes('"void"') || l.includes('status="'));
console.log('damaged lines before:', before.length);
before.forEach((l) => console.log('  ', l.trim().slice(0, 120)));
// every SQL literal that lost its single quotes gets them back
s = s.replace(/status="void"/g, "status='void'");
s = s.replace(/status="confirm"/g, "status='confirm'");
s = s.replace(/status="open"/g, "status='open'");
s = s.replace(/status="new"/g, "status='new'");
s = s.replace(/status="sent"/g, "status='sent'");
fs.writeFileSync(p, s);
const after = s.split('\n').filter((l) => l.includes('"void"') || l.includes('status="'));
console.log('damaged lines after:', after.length);
after.forEach((l) => console.log('  ', l.trim().slice(0, 120)));
