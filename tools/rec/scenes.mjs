// Scene scripts for the 27-shot product video. Each scene starts from the state
// it needs (fresh demo database), holds still for two seconds before and after
// the action, and never moves the window or zooms the app.
import { sleep, x } from './recorder.mjs';

const still = 2000;
const xRightClick = () => x('xdotool click 3');

async function drift(rec, points, { per = 900 } = {}) {
  for (const [x0, y0] of points) { await rec.move(x0, y0, { steps: 24, ms: per }); await sleep(320); }
}

const at = (rec, sel) => rec.js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return [Math.round(r.left + r.width/2), Math.round(r.top + r.height/2)]; })()`);

const atText = (rec, text, opts = {}) => rec.js(`(() => {
  const want = ${JSON.stringify(text)};
  const sel = ${JSON.stringify(opts.sel || 'button,a,div,span,li,td,tr,label,th')};
  const els = [...document.querySelectorAll(sel)].filter(e => e.offsetParent !== null);
  const hit = els.find(e => (e.innerText||'').trim() === want) || els.find(e => (e.innerText||'').trim().includes(want));
  if (!hit) return null;
  const r = hit.getBoundingClientRect();
  return [Math.round(r.left + r.width/2), Math.round(r.top + r.height/2)];
})()`);

async function tap(rec, xy, { ms = 620 } = {}) {
  if (!xy) return false;
  await rec.move(xy[0], xy[1], { steps: 22, ms });
  await sleep(180);
  await rec.click(xy[0], xy[1]);
  return true;
}

const tapText = (rec, text, opts) => atText(rec, text, opts).then((xy) => tap(rec, xy, opts));

async function step(fn) { try { await fn(); } catch (e) { console.log('  step failed:', e.message.slice(0, 120)); } }

const firstInput = (rec) => rec.js(`(() => {
  const els = [...document.querySelectorAll('input:not([type=checkbox]):not([type=radio]), textarea')].filter(e => e.offsetParent !== null);
  const e = els[0]; if (!e) return null;
  const r = e.getBoundingClientRect();
  return [Math.round(r.left + r.width/2), Math.round(r.top + r.height/2)];
})()`);

async function fill(rec, xy, text) {
  if (!xy) return;
  await tap(rec, xy, { ms: 420 });
  await rec.key('ctrl+a');
  await rec.type(text, { delay: 70 });
  await sleep(260);
}

async function modalClick(rec, sel, { last = true } = {}) {
  const xy = await rec.js(`(() => {
    const els = [...document.querySelectorAll(${JSON.stringify(sel)})].filter(e => e.offsetParent);
    const e = els[${last ? 'els.length - 1' : '0'}];
    if (!e) return null;
    const r = e.getBoundingClientRect();
    return [Math.round(r.left + r.width/2), Math.round(r.top + r.height/2)];
  })()`);
  if (!xy) throw new Error('no modal button ' + sel);
  await tap(rec, xy, { ms: 520 });
  return xy;
}

const scroll = async (rec, down, up = 0) => {
  await rec.move(1000, 640, { steps: 20, ms: 600 });
  if (down) await rec.wheel(down, 'down', { gap: 250 });
  await sleep(900);
  if (up) await rec.wheel(up, 'up', { gap: 240 });
};


async function phoneStage(rec, hash, { w = 520, h = 1024, zoom = 1.35 } = {}) {
  const url = `http://127.0.0.1:${rec.port}/?t=${rec.token}${hash}`;
  await rec.js(`(() => {
    document.documentElement.innerHTML = \`<head><meta charset="utf-8"><style>
      html,body{margin:0;height:100%;background:#0B0F14;overflow:hidden}
      .stage{position:fixed;inset:0;display:grid;place-items:center}
      .phone{position:relative;width:${w}px;height:${h}px;border-radius:56px;background:#1b1f27;box-shadow:0 0 0 2px #2b3240 inset,0 40px 80px rgba(0,0,0,.6);padding:14px}
      .screen{width:100%;height:100%;border-radius:44px;overflow:hidden;background:#fff;position:relative}
      iframe{width:100%;height:100%;border:0;display:block}
      .notch{position:absolute;top:22px;left:50%;transform:translateX(-50%);width:120px;height:26px;border-radius:16px;background:#12151b;z-index:3}
    </style></head><body><div class="stage"><div class="phone"><div class="notch"></div><div class="screen"><iframe src="${url}"></iframe></div></div></div></body>\`;
    return true;
  })()`);
  await sleep(3000);
  await step(async () => {
    const doc = await rec.js(`(() => {
      const f = document.querySelector('iframe');
      const d = f && f.contentDocument;
      if (!d) return false;
      const st = d.createElement('style');
      st.textContent = '.sidebar,.rail{display:none!important}.topbar{padding:6px 8px!important}.main{padding:8px!important}';
      d.head.appendChild(st);
      d.body.style.zoom = '${zoom}';
      return true;
    })()`);
    if (!doc) console.log('  phone style not injected');
  });
  await sleep(900);
}

export const SCENES = [
  {
    n: 1,
    start: '#/home',
    async run(rec) {
      await sleep(still);
      const cards = await rec.js(`[...document.querySelectorAll('.dash')].map(e => { const r = e.getBoundingClientRect(); return [Math.round(r.left + r.width/2), Math.round(r.top + r.height/2)]; })`);
      await drift(rec, cards, { per: 1100 });
      await rec.move(1200, 640, { steps: 30, ms: 1200 });
      await sleep(600);
      await rec.move(1500, 900, { steps: 20, ms: 800 });
      await sleep(still);
    },
  {
    n: 2,
    start: '#/reports',
    async run(rec) {
      await sleep(still);
      await step(() => tapText(rec, 'إغلاق اليوم'));
      await sleep(900);
      await step(async () => { await fill(rec, await firstInput(rec), '1200'); });
      await sleep(500);
      await step(async () => { const xy = await atText(rec, 'الفرق'); if (xy) await rec.move(xy[0], xy[1], { steps: 20, ms: 700 }); });
      await sleep(still);
    },
  {
    n: 3,
    start: '#/home',
    async run(rec) {
      await sleep(still);
      await scroll(rec, 7, 4);
      await sleep(still);
    },
  {
    n: 4,
    start: '#/tables',
    async run(rec) {
      await sleep(still);
      await step(() => tapText(rec, 'طلب دليفري'));
      await sleep(1100);
      await step(async () => {
        const inputs = await rec.js(`[...document.querySelectorAll('input')].filter(e => e.offsetParent).map(e => { const r = e.getBoundingClientRect(); return [Math.round(r.left+r.width/2), Math.round(r.top+r.height/2)]; })`);
        if (inputs[0]) await fill(rec, inputs[0], 'أحمد سمير');
        if (inputs[1]) await fill(rec, inputs[1], '01001234567');
      });
      await sleep(400);
      await step(() => tapText(rec, 'فتح الطلب'));
      await sleep(1800);
      await step(async () => {
        const tiles = await rec.js(`(() => {
          const els = [...document.querySelectorAll('.main button, .main .item, .main .tile')].filter(e => e.offsetParent && /\\d/.test(e.innerText||'') && (e.innerText||'').length < 70 && !/دفع|خصم|إضافة|طلب/.test(e.innerText||''));
          return els.slice(0, 3).map(e => { const r = e.getBoundingClientRect(); return [Math.round(r.left+r.width/2), Math.round(r.top+r.height/2)]; });
        })()`);
        for (const t of tiles) { await tap(rec, t, { ms: 520 }); await sleep(420); }
      });
      await sleep(900);
      await step(async () => {
        const plus = await rec.js(`(() => { const e = [...document.querySelectorAll('button')].filter(e => e.offsetParent && (e.innerText||'').trim() === '+')[0]; if (!e) return null; const r = e.getBoundingClientRect(); return [Math.round(r.left+r.width/2), Math.round(r.top+r.height/2)]; })()`);
        if (plus) await tap(rec, plus, { ms: 480 });
      });
      await sleep(700);
      await step(() => tapText(rec, 'دليفري'));
      await sleep(1300);
      await step(() => tapText(rec, 'خصم'));
      await sleep(900);
      await step(async () => { await fill(rec, await firstInput(rec), '10'); });
      await sleep(500);
      await step(() => modalClick(rec, '#modal-root .foot .btn.green'));
      await sleep(1000);
      await step(() => tapText(rec, 'دفع'));
      await sleep(1500);
      await step(() => modalClick(rec, '[data-m="cash"]'));
      await sleep(700);
      await step(() => modalClick(rec, '[data-quick="exact"]'));
      await sleep(700);
      await step(() => modalClick(rec, '#confirm'));
      await sleep(2400);
      await rec.move(1400, 780, { steps: 18, ms: 600 });
      await sleep(still);
    },
  {
    n: 5,
    start: '#/tables',
    async run(rec) {
      await sleep(still);
      const busy = await rec.js(`(() => {
        const tiles = [...document.querySelectorAll('.main *')].filter(e => e.offsetParent && /tile|table|card/i.test(e.className || '') && e.innerText && e.innerText.trim().length > 2 && e.innerText.trim().length < 40);
        const pick = tiles.find(e => /مشغول/.test(e.className)) || tiles.find(e => /\\d/.test(e.innerText)) || tiles[0];
        if (!pick) return null;
        const r = pick.getBoundingClientRect();
        return [Math.round(r.left + r.width/2), Math.round(r.top + r.height/2)];
      })()`);
      if (busy) { await rec.move(busy[0], busy[1], { steps: 26, ms: 800 }); await sleep(300); xRightClick(); }
      await sleep(1400);
      await rec.move(busy ? busy[0] + 80 : 900, busy ? busy[1] + 60 : 600, { steps: 14, ms: 500 });
      await sleep(still);
      await step(() => rec.key('Escape'));
      await sleep(still);
    },
  {
    n: 6,
    start: '#/kitchen',
    async run(rec) {
      await sleep(still);
      await step(() => tapText(rec, 'ابدأ التجهيز'));
      await sleep(1600);
      await step(async () => {
        const nxt = await rec.js(`(() => { const els = [...document.querySelectorAll('button')].filter(e => e.offsetParent && /جاهز|خلص|تم/i.test(e.innerText || '')); if (!els.length) return null; const r = els[0].getBoundingClientRect(); return [Math.round(r.left + r.width/2), Math.round(r.top + r.height/2)]; })()`);
        if (nxt) await tap(rec, nxt, { ms: 700 });
      });
      await sleep(1600);
      await rec.move(1400, 700, { steps: 18, ms: 600 });
      await sleep(still);
    },
  {
    n: 7,
    start: '#/menu',
    async run(rec) {
      await sleep(still);
      await scroll(rec, 9, 3);
      await sleep(still);
    },
  {
    n: 8,
    start: '#/menu',
    async run(rec) {
      await sleep(still);
      await step(async () => {
        const row = await rec.js(`(() => { const e = [...document.querySelectorAll('.main *')].filter(e => e.offsetParent && /لاتيه/.test(e.innerText||'') && (e.innerText||'').length < 45)[0]; if (!e) return null; const r = e.getBoundingClientRect(); return [Math.round(r.left+r.width/2), Math.round(r.top+r.height/2)]; })()`);
        if (!row) return;
        await rec.move(row[0], row[1], { steps: 24, ms: 800 });
        await sleep(300);
        xRightClick();
      });
      await sleep(900);
      await step(() => tapText(rec, 'الوصفة والتكلفة'));
      await sleep(1500);
      await step(() => tapText(rec, 'ضيف مادة'));
      await sleep(900);
      await step(async () => {
        const qty = await rec.js(`(() => { const e = [...document.querySelectorAll('[data-rq]')].filter(e => e.offsetParent).pop(); if (!e) return null; const r = e.getBoundingClientRect(); return [Math.round(r.left+r.width/2), Math.round(r.top+r.height/2)]; })()`);
        if (qty) await fill(rec, qty, '18');
      });
      await sleep(1300);
      await rec.move(1250, 700, { steps: 18, ms: 600 });
      await sleep(still);
    },
  {
    n: 9,
    start: '#/buy',
    async run(rec) {
      await sleep(still);
      await step(async () => {
        const row = await rec.js(`(() => { const e = [...document.querySelectorAll('.main tr, .main .row, .main .olist-row, .main .card')].filter(e => e.offsetParent && /بن|حليب|سكر/.test(e.innerText||''))[0]; if (!e) return null; const r = e.getBoundingClientRect(); return [Math.round(r.left+r.width/2), Math.round(r.top+r.height/2)]; })()`);
        if (row) await tap(rec, row, { ms: 800 });
      });
      await sleep(1400);
      await scroll(rec, 3, 5);
      await sleep(still);
    },
  {
    n: 10,
    start: '#/purchases',
    async run(rec) {
      await sleep(still);
      await step(async () => {
        await rec.js(`(() => { const s = [...document.querySelectorAll('select')].filter(e => e.offsetParent).find(s => s.options.length > 1); if (!s) return; s.selectedIndex = 1; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
        await sleep(500);
      });
      await step(async () => {
        const nums = await rec.js(`[...document.querySelectorAll('input[type=text], input:not([type])')].filter(e => e.offsetParent).map(e => { const r = e.getBoundingClientRect(); return [Math.round(r.left+r.width/2), Math.round(r.top+r.height/2)]; })`);
        if (nums[0]) await fill(rec, nums[0], '7');
        if (nums[1]) await fill(rec, nums[1], '62.50');
      });
      await sleep(600);
      await step(() => tapText(rec, 'حفظ الفاتورة'));
      await sleep(1800);
      await rec.move(1300, 720, { steps: 18, ms: 600 });
      await sleep(still);
    },
  {
    n: 11,
    start: '#/customers',
    async run(rec) {
      await sleep(still);
      await step(async () => { const xy = await at(rec, 'input[placeholder*="تليفون"], input[placeholder*="دور"]'); if (xy) { await tap(rec, xy, { ms: 500 }); await rec.type('010', { delay: 140 }); } });
      await sleep(1400);
      await step(async () => {
        const row = await rec.js(`(() => { const e = [...document.querySelectorAll('.main tr, .main .row, .main li')].filter(e => e.offsetParent && /01\\d{5,}/.test(e.innerText||''))[0]; if (!e) return null; const r = e.getBoundingClientRect(); return [Math.round(r.left+r.width/2), Math.round(r.top+r.height/2)]; })()`);
        if (row) await tap(rec, row, { ms: 700 });
      });
      await sleep(1500);
      await rec.move(1250, 640, { steps: 20, ms: 700 });
      await sleep(still);
    },
  {
    n: 12,
    start: '#/delivery',
    async run(rec) {
      await sleep(still);
      await step(() => tapText(rec, 'منطقة'));
      await sleep(900);
      await step(async () => { await fill(rec, await firstInput(rec), 'المعادي'); });
      await sleep(400);
      await step(() => tapText(rec, 'حفظ'));
      await sleep(1400);
      await step(async () => {
        await rec.js(`(() => { const s = [...document.querySelectorAll('select')].filter(e => e.offsetParent).find(s => /درايفر|بدون/.test(s.innerText)); if (!s) return; s.selectedIndex = Math.min(1, s.options.length-1); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      });
      await sleep(1200);
      await rec.move(1250, 720, { steps: 18, ms: 600 });
      await sleep(still);
    },
  {
    n: 13,
    start: '#/reservations',
    async run(rec) {
      await sleep(still);
      await step(() => tapText(rec, 'حجز جديد'));
      await sleep(900);
      await step(async () => {
        const inputs = await rec.js(`[...document.querySelectorAll('.modal input, dialog input, input')].filter(e => e.offsetParent && !['date','time','checkbox'].includes(e.type)).map(e => { const r = e.getBoundingClientRect(); return [Math.round(r.left+r.width/2), Math.round(r.top+r.height/2)]; })`);
        if (inputs[0]) await fill(rec, inputs[0], 'مصطفى عبد الله');
        if (inputs[1]) await fill(rec, inputs[1], '4');
      });
      await sleep(400);
      await step(() => tapText(rec, 'حفظ'));
      await sleep(1600);
      await rec.move(1150, 700, { steps: 18, ms: 600 });
      await sleep(still);
    },
  {
    n: 14,
    start: '#/reports',
    async run(rec) {
      await sleep(still);
      await rec.move(1000, 640, { steps: 20, ms: 600 });
      await rec.wheel(10, 'down', { gap: 250 });
      await sleep(900);
      await step(async () => { const xy = await atText(rec, 'الأكثر ربح'); if (xy) await rec.move(xy[0], xy[1] + 90, { steps: 18, ms: 700 }); });
      await sleep(still);
    },
  {
    n: 15,
    start: '#/home',
    async run(rec) {
      await sleep(still);
      await step(() => tapText(rec, 'إغلاق الوردية'));
      await sleep(1200);
      await step(async () => { await fill(rec, await firstInput(rec), '1500'); });
      await sleep(1200);
      await rec.move(1200, 700, { steps: 18, ms: 600 });
      await sleep(still);
    },
  {
    n: 16,
    start: '#/home',
    async run(rec) {
      await sleep(still);
      await step(() => tapText(rec, 'خروج'));
      await sleep(1500);
      await step(() => tapText(rec, 'كاشير ١'));
      await sleep(700);
      await step(async () => { await rec.type('3333', { delay: 260 }); });
      await sleep(1200);
      await step(() => tapText(rec, 'دخول'));
      await sleep(1800);
      await rec.move(300, 500, { steps: 20, ms: 900 });
      await sleep(1200);
      await step(() => tapText(rec, 'خروج'));
      await sleep(1400);
      await step(() => tapText(rec, 'عمر'));
      await sleep(600);
      await step(async () => { await rec.type('1234', { delay: 260 }); });
      await sleep(1000);
      await step(() => tapText(rec, 'دخول'));
      await sleep(1800);
      await rec.move(900, 500, { steps: 18, ms: 600 });
      await sleep(still);
    },
  {
    n: 17,
    start: '#/audit',
    async run(rec) {
      await sleep(still);
      await step(async () => {
        await rec.js(`(() => { const s = [...document.querySelectorAll('select')].filter(e => e.offsetParent)[0]; if (!s) return; s.selectedIndex = 1; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
        await sleep(400);
      });
      await step(() => tapText(rec, 'تصفية'));
      await sleep(1200);
      await step(() => tapText(rec, 'التفاصيل'));
      await sleep(1400);
      await rec.move(1250, 640, { steps: 18, ms: 600 });
      await sleep(still);
    },
  {
    n: 18,
    start: '#/home',
    async run(rec) {
      await sleep(still);
      await step(async () => { const xy = await atText(rec, 'الفرع الرئيسي', { sel: '.topbar *' }); if (xy) await tap(rec, xy, { ms: 600 }); });
      await sleep(1000);
      await step(async () => {
        const other = await rec.js(`(() => { const e = [...document.querySelectorAll('button, li, div, a')].filter(e => e.offsetParent && /فرع/.test(e.innerText||'') && !/الرئيسي/.test(e.innerText||''))[0]; if (!e) return null; const r = e.getBoundingClientRect(); return [Math.round(r.left+r.width/2), Math.round(r.top+r.height/2)]; })()`);
        if (other) await tap(rec, other, { ms: 700 });
      });
      await sleep(1500);
      await step(() => rec.goto('#/menu', 1400));
      await scroll(rec, 4);
      await sleep(still);
    },
  {
    n: 20,
    start: '#/settings',
    async run(rec) {
      await sleep(still);
      await scroll(rec, 6, 3);
      await sleep(still);
    },
  {
    n: 24,
    start: '#/license',
    async run(rec) {
      await sleep(still);
      await step(async () => { const xy = await atText(rec, 'كود الجهاز'); if (xy) await rec.move(xy[0], xy[1] + 40, { steps: 18, ms: 800 }); });
      await sleep(1200);
      await step(() => tapText(rec, 'تفعيل'));
      await sleep(1600);
      await rec.move(1250, 700, { steps: 18, ms: 600 });
      await sleep(still);
    },
  {
    n: 25,
    start: '#/home',
    async run(rec) {
      await sleep(still);
      await step(async () => { await rec.js(`location.href = 'https://smartrescafe.pages.dev'`); await sleep(4000); });
      await scroll(rec, 8, 6);
      await sleep(still);
    },
  {
    n: 26,
    start: '#/receipt-designer',
    async run(rec) {
      await sleep(still);
      await rec.move(1000, 620, { steps: 20, ms: 700 });
      await step(async () => {
        await rec.js(`(() => { const s = [...document.querySelectorAll('select')].filter(e => e.offsetParent).find(s => /صغير/.test(s.innerText)); if (!s) return; s.selectedIndex = Math.min(2, s.options.length - 1); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      });
      await sleep(1400);
      await step(async () => {
        const cb = await rec.js(`(() => { const e = [...document.querySelectorAll('input[type=checkbox]')].filter(e => e.offsetParent)[0]; if (!e) return null; const r = e.getBoundingClientRect(); return [Math.round(r.left+r.width/2), Math.round(r.top+r.height/2)]; })()`);
        if (cb) await tap(rec, cb, { ms: 600 });
      });
      await sleep(1500);
      await rec.move(1150, 700, { steps: 18, ms: 700 });
      await sleep(still);
    },
  {
    n: 19,
    start: '#/home',
    prepare: async (rec) => { await phoneStage(rec, '#/home'); },
    async run(rec) {
      await sleep(still);
      await rec.move(960, 460, { steps: 24, ms: 900 });
      await sleep(600);
      await rec.move(960, 700, { steps: 18, ms: 700 });
      await sleep(still);
    },
  },
  {
    n: 21,
    start: '#/menu',
    prepare: async (rec) => { await phoneStage(rec, '#/menu'); },
    async run(rec) {
      await sleep(still);
      await rec.move(960, 460, { steps: 24, ms: 900 });
      await sleep(600);
      await rec.move(960, 720, { steps: 18, ms: 700 });
      await sleep(still);
    },
  },
  {
    n: 22,
    start: '#/kitchen',
    prepare: async (rec) => { await phoneStage(rec, '#/kitchen'); },
    async run(rec) {
      await sleep(still);
      await rec.move(960, 480, { steps: 24, ms: 900 });
      await sleep(600);
      await rec.move(960, 720, { steps: 18, ms: 700 });
      await sleep(still);
    },
  },
  {
    n: 23,
    start: '#/buy',
    prepare: async (rec) => {
      await step(async () => {
        await rec.js(`document.body.style.zoom = '1.3'`);
        const xy = await rec.js(`(() => { const e = document.getElementById('assist-fab'); if (!e) return null; const r = e.getBoundingClientRect(); return [Math.round(r.left+r.width/2), Math.round(r.top+r.height/2)]; })()`);
        if (xy) await tap(rec, xy, { ms: 600 });
        await sleep(1800);
      });
    },
    async run(rec) {
      await sleep(still);
      await rec.move(1450, 700, { steps: 22, ms: 900 });
      await sleep(700);
      await rec.move(1520, 880, { steps: 18, ms: 700 });
      await sleep(still);
    },
  },
];
