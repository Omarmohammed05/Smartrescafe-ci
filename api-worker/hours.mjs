// Opening hours, judged by the system rather than by the partner's website.
//
// The shop pushes its week (one or more periods per day, periods may cross midnight), its
// holiday closures and any temporary close. Everything here works in the shop's own timezone,
// so a DST change or a phone on 4G cannot make the shop look open when it is shut.

const WEEK = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const WEEK_AR = { sun: 'الأحد', mon: 'الاتنين', tue: 'الثلاثاء', wed: 'الأربعاء', thu: 'الخميس', fri: 'الجمعة', sat: 'السبت' };

function parts(ms, tz) {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz, hour12: false,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', weekday: 'short',
  });
  const out = {};
  for (const p of fmt.formatToParts(new Date(ms))) out[p.type] = p.value;
  const weekday = WEEK[(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(out.weekday) + 7) % 7];
  const hour = Number(out.hour) % 24;
  return {
    date: `${out.year}-${out.month}-${out.day}`,
    weekday,
    minutes: hour * 60 + Number(out.minute),
  };
}

function hhmm(value) {
  const m = String(value || '').match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 24 || min > 59) return null;
  return h * 60 + min;
}

function periodsFor(week, weekday) {
  const list = (week && week[weekday]) || [];
  return list
    .map((p) => ({ from: hhmm(p.from), to: hhmm(p.to) }))
    .filter((p) => p.from !== null && p.to !== null);
}

function closedByDate(closures, date) {
  for (const c of closures || []) {
    const from = String(c.from || '').slice(0, 10);
    const to = String(c.to || c.from || '').slice(0, 10);
    if (from && date >= from && date <= to) return c;
  }
  return null;
}

function openAt(hours, ms) {
  const tz = (hours && hours.tz) || 'Africa/Cairo';
  const week = (hours && hours.week) || {};
  const now = parts(ms, tz);

  const closure = closedByDate(hours && hours.closures, now.date);
  if (closure) return { open: false, reason: 'holiday', detail: closure.reason || null };

  if (hours && hours.closed_until && ms < Date.parse(hours.closed_until)) {
    return { open: false, reason: 'temporarily_closed', until: hours.closed_until };
  }

  // Today's periods, plus yesterday's when a period runs past midnight.
  const yesterday = WEEK[(WEEK.indexOf(now.weekday) + 6) % 7];
  for (const p of periodsFor(week, now.weekday)) {
    if (p.to > p.from && now.minutes >= p.from && now.minutes < p.to) return { open: true };
    if (p.to <= p.from && now.minutes >= p.from) return { open: true }; // runs into tomorrow
  }
  for (const p of periodsFor(week, yesterday)) {
    if (p.to <= p.from && now.minutes < p.to) return { open: true };
  }

  return { open: false, reason: 'outside_hours' };
}

function nextOpen(hours, fromMs, maxDays = 14) {
  const step = 5 * 60 * 1000;
  for (let ms = fromMs; ms <= fromMs + maxDays * 86400000; ms += step) {
    if (openAt(hours, ms).open) return new Date(ms).toISOString();
  }
  return null;
}

function describe(hours) {
  const tz = (hours && hours.tz) || 'Africa/Cairo';
  const week = (hours && hours.week) || {};
  const out = {};
  for (const d of WEEK) {
    out[d] = { ar: WEEK_AR[d], periods: periodsFor(week, d).map((p) => ({ from: p.from, to: p.to })) };
  }
  return { tz, week: out, closures: (hours && hours.closures) || [], closed_until: (hours && hours.closed_until) || null };
}

export { openAt, nextOpen, describe, parts, WEEK, WEEK_AR };
