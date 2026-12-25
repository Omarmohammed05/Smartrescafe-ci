import fs from 'node:fs';
const p = '/downloads/smartrescafe/app/renderer/js/app.js';
let s = fs.readFileSync(p, 'utf8');

// a time input cannot hold 24:00, so an "all day" period shows 23:59 and is saved back as 24:00
const oldFrom = `        <input type="time" data-from="\${key}" data-i="\${i}" value="\${esc(p.from || '')}" style="padding:4px">`;
const newFrom = `        <input type="time" data-from="\${key}" data-i="\${i}" value="\${esc(p.from === '24:00' ? '23:59' : (p.from || ''))}" style="padding:4px" lang="ar-EG">`;
const oldTo = `        <input type="time" data-to="\${key}" data-i="\${i}" value="\${esc(p.to || '')}" style="padding:4px">`;
const newTo = `        <input type="time" data-to="\${key}" data-i="\${i}" value="\${esc(p.to === '24:00' ? '23:59' : (p.to || ''))}" style="padding:4px" lang="ar-EG">`;
if (!s.includes(oldFrom) || !s.includes(oldTo)) throw new Error('time inputs not found');
s = s.replace(oldFrom, newFrom).replace(oldTo, newTo);

const oldCollect = `        if (inp.value && to && to.value) periods.push({ from: inp.value, to: to.value });`;
const newCollect = `        if (inp.value && to && to.value) {
          // 23:59 as the end of a day that starts at midnight means "to the end of the day"
          const from = inp.value;
          const end = (from === '00:00' && to.value === '23:59') ? '24:00' : to.value;
          periods.push({ from, to: end });
        }`;
if (!s.includes(oldCollect)) throw new Error('collect line not found');
s = s.replace(oldCollect, newCollect);

fs.writeFileSync(p, s);
console.log('all-day periods fixed for the time inputs');
