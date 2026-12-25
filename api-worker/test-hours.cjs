// Opening-hours logic, tested against fixed instants in the shop's timezone.
const hours = require('/downloads/smartrescafe/app/core/hours.js');

const tz = 'Africa/Cairo';
const allDays = (periods) => ({
  sun: periods, mon: periods, tue: periods, wed: periods, thu: periods, fri: periods, sat: periods,
});
const at = (iso) => Date.parse(iso);

let pass = 0;
let fail = 0;
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) pass += 1; else fail += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name.padEnd(56)} got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
}

const twoShifts = { tz, week: allDays([{ from: '12:00', to: '16:00' }, { from: '19:00', to: '24:00' }]), closures: [], closed_until: null };
check('13:00 inside the first shift', hours.isOpen(twoShifts, at('2026-12-25T11:00:00Z')).open, true);
check('17:00 between the two shifts', hours.isOpen(twoShifts, at('2026-12-25T15:00:00Z')).open, false);
check('20:00 inside the second shift', hours.isOpen(twoShifts, at('2026-12-25T18:00:00Z')).open, true);
check('next open after 17:00 is 19:00 Cairo', hours.nextOpen(twoShifts, at('2026-12-25T15:00:00Z')), '2026-12-25T17:00:00.000Z');

const overnight = { tz, week: allDays([{ from: '19:00', to: '02:00' }]), closures: [], closed_until: null };
check('01:00 is still yesterday night', hours.isOpen(overnight, at('2026-12-25T23:00:00Z')).open, true);
check('03:00 the night is over', hours.isOpen(overnight, at('2026-12-26T01:00:00Z')).open, false);

const holiday = { ...twoShifts, closures: [{ from: '2026-12-25', to: '2026-12-26', reason: 'رأس السنة' }] };
const hol = hours.isOpen(holiday, at('2026-12-25T11:00:00Z'));
check('holiday closes the shop', [hol.open, hol.reason], [false, 'holiday']);

const temp = { ...twoShifts, closed_until: '2026-12-25T12:00:00Z' };
const t1 = hours.isOpen(temp, at('2026-12-25T11:00:00Z'));
check('temporary close wins over the schedule', [t1.open, t1.reason], [false, 'temporarily_closed']);
check('after the temporary close, 15:30 Cairo is open', hours.isOpen(temp, at('2026-12-25T13:30:00Z')).open, true);

check('a shop with no schedule is open', hours.isOpen(null, at('2026-12-25T11:00:00Z')).open, true);

let threw = false;
try { hours.clean({ tz, week: { sun: [{ from: '9am', to: '16:00' }] } }); } catch (e) { threw = true; }
check('a time that is not a time is refused', threw, true);

const cleaned = hours.clean({ tz, week: { mon: [{ from: '12:00', to: '16:00' }] }, closures: [{ from: '2027-01-01', reason: 'إجازة' }] });
check('clean keeps what it was given', cleaned.week.mon.length, 1);
check('clean fills the days that were not sent', cleaned.week.fri.length, 0);

console.log(`\n${pass}/${pass + fail} cases passed`);
process.exit(fail ? 1 : 0);
