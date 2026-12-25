'use strict';
// Opening hours for one branch.
//
// The shop keeps its week here, in its own timezone: several periods a day if it wants
// (12:00-16:00 and 19:00-24:00), periods that cross midnight (19:00-02:00), holiday closures
// with dates, and a temporary close with an end time. The same rules are used by the public
// menu page and by the developer API, so the shop is never "open" in one place and closed in
// another.
//
// A shop that has not set hours at all is open all the time - that is what every shop did
// before this existed, and nothing should change for it.

const WEEK = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const WEEK_AR = { sun: 'الأحد', mon: 'الاتنين', tue: 'الثلاثاء', wed: 'الأربعاء', thu: 'الخميس', fri: 'الجمعة', sat: 'السبت' };

function localParts(ms, tz) {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz || 'Africa/Cairo', hour12: false,
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short',
  });
  const out = {};
  for (const p of fmt.formatToParts(new Date(ms))) out[p.type] = p.value;
  const weekday = WEEK[(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(out.weekday) + 7) % 7];
  const hour = Number(out.hour) % 24;
  return { date: `${out.year}-${out.month}-${out.day}`, weekday, minutes: hour * 60 + Number(out.minute) };
}

function hhmm(value) {
  const m = String(value || '').match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 24 || min > 59 || (h === 24 && min > 0)) return null;
  return h * 60 + min;
}

function periodsFor(week, weekday) {
  const list = (week && week[weekday]) || [];
  return list.map((p) => ({ from: hhmm(p.from), to: hhmm(p.to) })).filter((p) => p.from !== null && p.to !== null);
}

function closureOn(closures, date) {
  for (const c of closures || []) {
    const from = String(c.from || '').slice(0, 10);
    const to = String(c.to || c.from || '').slice(0, 10);
    if (from && date >= from && date <= to) return c;
  }
  return null;
}

// hours = { tz, week: { sun:[{from,to}], ... }, closures:[{from,to,reason}], closed_until }
function isOpen(hours, ms = Date.now()) {
  if (!hours || !hours.week) return { open: true, reason: 'no_schedule' };
  const now = localParts(ms, hours.tz);

  const closure = closureOn(hours.closures, now.date);
  if (closure) return { open: false, reason: 'holiday', detail: closure.reason || null };

  if (hours.closed_until && ms < Date.parse(hours.closed_until)) {
    return { open: false, reason: 'temporarily_closed', until: hours.closed_until };
  }

  const yesterday = WEEK[(WEEK.indexOf(now.weekday) + 6) % 7];
  for (const p of periodsFor(hours.week, now.weekday)) {
    if (p.to > p.from && now.minutes >= p.from && now.minutes < p.to) return { open: true };
    if (p.to <= p.from && now.minutes >= p.from) return { open: true };
  }
  for (const p of periodsFor(hours.week, yesterday)) {
    if (p.to <= p.from && now.minutes < p.to) return { open: true };
  }
  return { open: false, reason: 'outside_hours' };
}

function nextOpen(hours, from = Date.now(), maxDays = 14) {
  if (!hours || !hours.week) return null;
  const step = 5 * 60 * 1000;
  for (let ms = from; ms <= from + maxDays * 86400000; ms += step) {
    if (isOpen(hours, ms).open) return new Date(ms).toISOString();
  }
  return null;
}

// The shape that goes out with the menu snapshot and to the API.
// The shape that goes out with the snapshot: plain periods per day, exactly what the API and
// the public menu read. The Arabic day names stay in this app for the screen.
function summarise(hours) {
  const week = {};
  for (const d of WEEK) {
    week[d] = periodsFor((hours && hours.week) || {}, d).map((p) => ({ from: fmt(p.from), to: fmt(p.to) }));
  }
  return { tz: (hours && hours.tz) || 'Africa/Cairo', week, closures: (hours && hours.closures) || [], closed_until: (hours && hours.closed_until) || null };
}

function fmt(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
}

// Validation for what the screen saves: refuse a time that is not a time, and a day that is
// not a day, instead of storing something that silently never opens.
function clean(input) {
  const tz = String((input && input.tz) || 'Africa/Cairo');
  const week = {};
  for (const d of WEEK) {
    const list = Array.isArray(input && input.week && input.week[d]) ? input.week[d] : [];
    const periods = [];
    for (const p of list) {
      const from = hhmm(p && p.from);
      const to = hhmm(p && p.to);
      if (from === null || to === null) throw new Error('الوقت لازم يكون بالشكل 12:00');
      if (from === to) throw new Error('وقت الفتح ووقت القفل متطابقين');
      periods.push({ from: String(p.from), to: String(p.to) });
    }
    week[d] = periods;
  }
  const closures = (Array.isArray(input && input.closures) ? input.closures : [])
    .map((c) => ({ from: String((c && c.from) || '').slice(0, 10), to: String((c && (c.to || c.from)) || '').slice(0, 10), reason: String((c && c.reason) || '').slice(0, 80) }))
    .filter((c) => /^\d{4}-\d{2}-\d{2}$/.test(c.from));
  const closedUntil = input && input.closed_until ? new Date(input.closed_until) : null;
  return {
    tz,
    week,
    closures,
    closed_until: closedUntil && !Number.isNaN(closedUntil.getTime()) ? closedUntil.toISOString() : null,
  };
}

function getHours(db) {
  try {
    const raw = db.prepare("SELECT value FROM settings WHERE key='opening_hours'").get();
    if (!raw) return null;
    let value = raw.value;
    try { value = JSON.parse(value); } catch (e) { return null; }
    if (!value || !value.week) return null;
    return value;
  } catch (e) { return null; }
}

function setHours(db, hours) {
  db.prepare("INSERT INTO settings(key,value) VALUES('opening_hours',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
    .run(JSON.stringify(hours));
  return hours;
}

function state(db, at = Date.now()) {
  const hours = getHours(db);
  const s = isOpen(hours, at);
  return {
    configured: !!hours,
    open: s.open,
    reason: s.reason || null,
    until: s.until || null,
    next_open_at: s.open ? null : nextOpen(hours, at),
    hours: summarise(hours || {}),
  };
}

module.exports = { WEEK, WEEK_AR, isOpen, nextOpen, summarise, clean, getHours, setHours, state, localParts };
