// What js/study/schedule.js promises, put to the test: its days, also where and when the clocks change; FSRS-7 against
// the numbers its reference implementations test themselves with; the recall ladder, rule by rule.
//
//   node --test "tests/study/*.test.mjs"        (in the repository's root)
//
// (With the pattern, and not with the folder alone: node 26 takes what it is handed for patterns of file names, and a
// folder that is named there for the test file itself, on which it fails before any test is run.)
//
// The days are tested in other time zones than this machine's, each in a node of its own that is started with TZ already
// set: no date is ever made there before the zone is known. That is all node:child_process is here for; the tests
// themselves need node:test and node:assert, and nothing else. A test that has to know what time it is sets the clock
// (node:test can), so that nothing here depends on the hour or the day it is run at.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  DEFAULT_W,
  LADDER,
  dateOf,
  dayOf,
  intervalOf,
  isDue,
  newSched,
  preview,
  recallResult,
  retrievability,
  review,
  startRecall,
} from '../../js/study/schedule.js';

const DAY = 86400000;
const HOUR = 3600000;
/** The day number of a calendar date, 'YYYY-MM-DD'. */
const D = (iso) => Date.parse(`${iso}T00:00:00Z`) / DAY;
const TODAY = D('2026-12-24');

/** The same number by arithmetic alone, with no Date in it, for any year (also 0 and before): year, month 1 … 12, day.
 *  (The year is taken to begin with March, so that a leap day comes last; 146097 days are 400 years.) */
function civil(y, m, d) {
  const year = m > 2 ? y : y - 1;
  const era = Math.floor(year / 400);
  const of400 = year - era * 400;
  const ofYear = Math.floor((153 * (m > 2 ? m - 3 : m + 9) + 2) / 5) + d - 1;
  return era * 146097 + of400 * 365 + Math.floor(of400 / 4) - Math.floor(of400 / 100) + ofYear - 719468;
}

/** An instant by this machine's own clock on 15 June 2026: a day on and around which no clock anywhere is changed. */
const june15 = (h, min = 0, s = 0, ms = 0) => new Date(2026, 5, 15, h, min, s, ms).getTime();
const JUNE_15 = D('2026-06-15');

/** The clock, for the length of one test: what comes back sets the time. */
function clock(t) {
  t.mock.timers.enable({ apis: ['Date'] });
  return (ms) => t.mock.timers.setTime(ms);
}

/** What is no number, though it is handed in where one belongs … */
const NOT_NUMBERS = [undefined, null, NaN, Infinity, -Infinity, '', ' ', 'x', '12px', '1,5', true, false, {}, [], [7], 7n, Symbol('7')];
/** … and a name for any of it, in a message. */
function show(x) {
  if (typeof x === 'string') return JSON.stringify(x);
  if (typeof x === 'symbol' || typeof x === 'bigint') return `a ${typeof x}`;
  if (Array.isArray(x)) return `[${x}]`;
  return x && typeof x === 'object' ? '{}' : String(x);
}

/** x, and everything in it, made unchangeable: whoever writes to it now throws. */
function frozen(x) {
  if (x && typeof x === 'object') {
    Object.values(x).forEach(frozen);
    Object.freeze(x);
  }
  return x;
}
const copy = (x) => JSON.parse(JSON.stringify(x));

// ------------------------------------------------------------------ days
describe('days', () => {
  test('a day is a whole number, counted from 1970-01-01', () => {
    assert.equal(D('1970-01-01'), 0);
    assert.equal(TODAY, 20811);
    for (const ms of [0, 1, -1, 1e12, Date.parse('2026-12-24T18:00:00Z'), Date.parse('2028-02-29T12:00:00Z')]) {
      assert.ok(Number.isInteger(dayOf(ms)), `dayOf(${ms})`);
      assert.ok(Number.isInteger(dayOf(ms, 0)), `dayOf(${ms}, 0)`);
    }
    // (the count by arithmetic alone, which the days are held against further down, is the same count)
    for (const iso of ['1970-01-01', '1969-12-31', '2026-12-24', '2028-02-29', '2000-03-01', '1900-02-28', '1600-12-31', '0100-01-01', '9999-12-31']) {
      const [y, m, d] = iso.split('-').map(Number);
      assert.equal(civil(y, m, d), D(iso), iso);
    }
  });

  test('without an instant it is now, and the day turns over at 04:00 unless told otherwise', (t) => {
    // (by this machine's own clock)
    assert.equal(dayOf(june15(1, 30)), JUNE_15 - 1);
    assert.equal(dayOf(june15(3, 59, 59, 999)), JUNE_15 - 1);
    assert.equal(dayOf(june15(4)), JUNE_15);
    assert.equal(dayOf(june15(1, 30), 0), JUNE_15);
    assert.equal(dayOf(june15(5, 59), 6), JUNE_15 - 1);
    assert.equal(dayOf(june15(6), 6), JUNE_15);
    assert.equal(dayOf(june15(4, 29), 4.5), JUNE_15 - 1);
    assert.equal(dayOf(june15(4, 30), 4.5), JUNE_15);
    // now: the clock is set to either side of the hour
    const setClock = clock(t);
    setClock(june15(3, 59, 59, 999));
    assert.equal(dayOf(), JUNE_15 - 1);
    assert.equal(dayOf(undefined, 0), JUNE_15);
    assert.equal(dayOf(undefined, 6), JUNE_15 - 1);
    setClock(june15(4));
    assert.equal(dayOf(), JUNE_15);
    assert.equal(dayOf(undefined, 6), JUNE_15 - 1);
    setClock(june15(6));
    assert.equal(dayOf(undefined, 6), JUNE_15);
    setClock(june15(0));
    assert.equal(dayOf(), JUNE_15 - 1);
    assert.equal(dayOf(undefined, 0), JUNE_15);
  });

  test('an instant may be a Date, an instant or an hour may come as text; what is neither is not given', (t) => {
    const night = june15(1, 30); // the day before, unless the day turns over before half past one
    assert.equal(dayOf(new Date(night)), JUNE_15 - 1);
    assert.equal(dayOf(new Date(night), 0), JUNE_15);
    assert.equal(dayOf(String(night)), JUNE_15 - 1);
    assert.equal(dayOf(` ${night} `, ' 0 '), JUNE_15);
    assert.equal(dayOf(night, '1.5'), JUNE_15);
    assert.equal(dayOf(night, '1.75'), JUNE_15 - 1);
    assert.equal(dayOf(String(june15(12)), '4'), JUNE_15);
    // no hour: 04:00 (and not midnight, which nothing would be)
    for (const none of NOT_NUMBERS) assert.equal(dayOf(night, none), JUNE_15 - 1, `the hour ${show(none)}`);
    // no instant: now
    clock(t)(june15(12));
    for (const none of [...NOT_NUMBERS, new Date(NaN)]) {
      assert.equal(dayOf(none), JUNE_15, `the instant ${show(none)}`);
      assert.equal(dayOf(none, 13), JUNE_15 - 1, `the instant ${show(none)}, the hour 13`);
    }
    // further than the calendar reaches there is no day
    for (const ms of [9e15, -9e15, 1e300]) assert.ok(Number.isNaN(dayOf(ms)), `dayOf(${ms})`);
  });

  test('dateOf is noon of the day, and leads back to it', (t) => {
    for (let day = TODAY - 400; day <= TODAY + 400; day++) {
      const noon = dateOf(day);
      const utc = new Date(day * DAY);
      assert.deepEqual(
        [noon.getFullYear(), noon.getMonth(), noon.getDate(), noon.getHours(), noon.getMinutes(), noon.getSeconds(), noon.getMilliseconds()],
        [utc.getUTCFullYear(), utc.getUTCMonth(), utc.getUTCDate(), 12, 0, 0, 0],
      );
      assert.equal(dayOf(noon.getTime()), day);
      assert.equal(dayOf(noon.getTime(), 0), day);
      assert.equal(dayOf(noon), day);
    }
    // a day that comes as text (the key of an object, say) is that day, and no other
    assert.equal(dateOf(String(TODAY)).getTime(), dateOf(TODAY).getTime());
    assert.deepEqual(Object.keys({ [TODAY]: 1, 0: 1 }).map((key) => dayOf(dateOf(key))), [0, TODAY]);
    // part of a day is that day
    assert.equal(dateOf(TODAY + 0.75).getTime(), dateOf(TODAY).getTime());
    assert.equal(dateOf(-0.25).getTime(), dateOf(-1).getTime());
    assert.equal(dateOf(-1.5).getTime(), dateOf(-2).getTime());
    // no day: today
    const setClock = clock(t);
    setClock(june15(3, 59, 59, 999));
    for (const none of NOT_NUMBERS) assert.equal(dateOf(none).getTime(), new Date(2026, 5, 14, 12).getTime(), `the day ${show(none)}`);
    setClock(june15(4));
    assert.equal(dateOf().getTime(), new Date(2026, 5, 15, 12).getTime());
  });

  test('a year from 0 to 99 is that year, and not one of the nineteen hundreds', () => {
    // (the calendar dates of this machine's zone; the other zones follow below)
    for (const [y, m, d] of [[0, 1, 1], [0, 2, 29], [1, 1, 1], [33, 4, 3], [99, 6, 15], [99, 12, 31], [100, 1, 1], [-1, 12, 31], [-4000, 2, 29], [1582, 10, 10], [1900, 1, 1], [1999, 6, 15], [9999, 12, 31], [-270000, 7, 4], [275000, 7, 4]]) {
      const day = civil(y, m, d);
      const noon = dateOf(day);
      assert.deepEqual([noon.getFullYear(), noon.getMonth() + 1, noon.getDate()], [y, m, d], `dateOf(${day})`);
      assert.equal(dayOf(noon.getTime()), day, `${y}-${m}-${d}`);
      assert.equal(dayOf(noon.getTime(), 0), day, `${y}-${m}-${d}, from midnight`);
    }
    // the days run on through those years without a break
    for (let day = civil(-1, 12, 25); day <= civil(100, 1, 7); day++) {
      if (dayOf(dateOf(day).getTime()) !== day) assert.fail(`day ${day} comes back as ${dayOf(dateOf(day).getTime())}`);
    }
  });

  // ---------------------------------------------------------------- … in other time zones
  const MODULE = new URL('../../js/study/schedule.js', import.meta.url).href;

  /** The instants looked at beside a change of the clock: every minute for 30 hours either side of it, and the
   *  millisecond before every half hour, in the order of time. */
  function beside(change) {
    const list = [];
    for (let min = -1800; min <= 1800; min++) {
      if (min % 30 === 0) list.push(change + min * 60000 - 1);
      list.push(change + min * 60000);
    }
    return list;
  }

  // What the node in another zone runs. It answers with: how far its clock is from UTC at two instants (is it where it
  // should be?); the days of a sweep of instants, turning over at 04:00 and at midnight; the days of single instants, and
  // of times given by its own clock; the days beside each change of its clock, turning over at several hours; the days
  // of instants far from now, each with the date its own calendar shows four hours earlier; and dateOf for a run of days.
  const PROBE = `
    import { dayOf, dateOf } from ${JSON.stringify(MODULE)};
    const ask = JSON.parse(process.argv[1]);
    const beside = ${beside};
    const sweep = [];
    const midnight = [];
    for (let ms = ask.from; ms < ask.to; ms += ask.step) {
      sweep.push(dayOf(ms));
      midnight.push(dayOf(ms, 0));
    }
    const fine = [];
    for (const change of ask.changes) for (const hour of ask.hours) for (const ms of beside(change)) fine.push(dayOf(ms, hour));
    const noons = [];
    for (let day = ask.dayFrom; day <= ask.dayTo; day++) {
      const t = dateOf(day);
      noons.push([t.getFullYear(), t.getMonth() + 1, t.getDate(), t.getHours(), t.getMinutes(), t.getSeconds(), t.getMilliseconds(), dayOf(t.getTime())]);
    }
    console.log(JSON.stringify({
      offsets: ask.seasons.map((ms) => -new Date(ms).getTimezoneOffset()),
      sweep,
      midnight,
      fine,
      at: ask.at.map((ms) => dayOf(ms)),
      walls: ask.walls.map((w) => dayOf(new Date(...w).getTime())),
      far: ask.far.map((ms) => { const t = new Date(ms - 4 * 3600000); return [dayOf(ms), t.getFullYear(), t.getMonth() + 1, t.getDate()]; }),
      noons,
    }));
  `;

  function inZone(zone, ask) {
    const run = spawnSync(process.execPath, ['--input-type=module', '-e', PROBE, JSON.stringify(ask)], {
      env: { ...process.env, TZ: zone },
      encoding: 'utf8',
      maxBuffer: 1 << 26,
    });
    assert.equal(run.status, 0, run.stderr || String(run.error));
    return JSON.parse(run.stdout);
  }

  /** The same days worked out another way, with neither the module nor a local clock: Intl says what date it is in the
   *  zone, rollHour hours before the instant, and the days up to that date are counted by arithmetic. And how far the
   *  zone is from UTC at an instant, in minutes; and the instants in 2026 at which that changes. */
  function zoneFacts(zone) {
    const format = new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: 'numeric', day: 'numeric' });
    const name = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longOffset' });
    const date = (ms) => {
      const [m, d, y] = format.format(ms).split('/').map(Number);
      return [y, m, d];
    };
    const offset = (ms) => {
      const [, sign, h, min] = /GMT(?:([+-])(\d\d):(\d\d))?/.exec(name.format(ms));
      return sign ? (sign === '-' ? -1 : 1) * (h * 60 + +min) : 0;
    };
    return {
      date,
      offset,
      day: (ms, rollHour = 4) => civil(...date(ms - rollHour * HOUR)),
      changes() {
        const found = [];
        for (let ms = Date.UTC(2026, 0, 1), was = offset(ms); ms < Date.UTC(2027, 0, 1); ms += HOUR) {
          const then = offset(ms + HOUR);
          if (then === was) continue;
          let before = ms; // the last instant known to be on the old side, and the first known to be on the new one
          let after = ms + HOUR;
          while (after - before > 1) {
            const mid = Math.floor((before + after) / 2);
            if (offset(mid) === was) before = mid;
            else after = mid;
          }
          found.push(after);
          was = then;
        }
        return found;
      },
    };
  }

  // Minutes from UTC in the middle of January and of July; the instants at which the clock is changed in 2026; and
  // instants beside each turn of the day that matters, with the day they belong to: beside 04:00 on a plain day, and
  // around the spring and the autumn change. That night the day turns over four hours after midnight as they really
  // passed: at 05:00 by the clock in spring, at 03:00 in autumn.
  const ZONES = {
    'America/New_York': {
      offsets: [-300, -240],
      changes: ['2026-03-08T07:00:00.000Z', '2026-11-01T06:00:00.000Z'],
      at: [
        ['2026-06-15T05:30:00.000Z', '2026-06-14'], // 01:30 at night
        ['2026-06-15T07:59:59.999Z', '2026-06-14'], // 03:59:59.999
        ['2026-06-15T08:00:00.000Z', '2026-06-15'], // 04:00
        ['2026-03-08T06:59:59.999Z', '2026-03-07'], // spring, 8 March: 01:59:59.999, then the clock jumps to 03:00
        ['2026-03-08T07:00:00.000Z', '2026-03-07'], // 03:00
        ['2026-03-08T08:00:00.000Z', '2026-03-07'], // 04:00 by the clock, three hours after midnight
        ['2026-03-08T08:59:59.999Z', '2026-03-07'], // 04:59:59.999
        ['2026-03-08T09:00:00.000Z', '2026-03-08'], // 05:00
        ['2026-03-09T07:59:59.999Z', '2026-03-08'], // the next night, 03:59:59.999
        ['2026-03-09T08:00:00.000Z', '2026-03-09'], // 04:00
        ['2026-11-01T05:59:59.999Z', '2026-10-31'], // autumn, 1 November: 01:59:59.999, then it is 01:00 once more
        ['2026-11-01T06:00:00.000Z', '2026-10-31'], // 01:00 for the second time
        ['2026-11-01T07:59:59.999Z', '2026-10-31'], // 02:59:59.999
        ['2026-11-01T08:00:00.000Z', '2026-11-01'], // 03:00 by the clock, four hours after midnight
        ['2026-11-02T08:59:59.999Z', '2026-11-01'], // the next night, 03:59:59.999
        ['2026-11-02T09:00:00.000Z', '2026-11-02'], // 04:00
      ],
    },
    'Europe/Berlin': {
      offsets: [60, 120],
      changes: ['2026-03-29T01:00:00.000Z', '2026-10-25T01:00:00.000Z'],
      at: [
        ['2026-01-15T02:59:59.999Z', '2026-01-14'], // winter, 03:59:59.999
        ['2026-01-15T03:00:00.000Z', '2026-01-15'], // 04:00
        ['2026-06-15T01:59:59.999Z', '2026-06-14'], // summer, 03:59:59.999
        ['2026-06-15T02:00:00.000Z', '2026-06-15'], // 04:00
        ['2026-03-29T00:59:59.999Z', '2026-03-28'], // spring, 29 March: 01:59:59.999, then the clock jumps to 03:00
        ['2026-03-29T02:00:00.000Z', '2026-03-28'], // 04:00 by the clock
        ['2026-03-29T02:59:59.999Z', '2026-03-28'], // 04:59:59.999
        ['2026-03-29T03:00:00.000Z', '2026-03-29'], // 05:00
        ['2026-03-30T01:59:59.999Z', '2026-03-29'], // the next night, 03:59:59.999
        ['2026-03-30T02:00:00.000Z', '2026-03-30'], // 04:00
        ['2026-10-25T00:59:59.999Z', '2026-10-24'], // autumn, 25 October: 02:59:59.999, then it is 02:00 once more
        ['2026-10-25T01:59:59.999Z', '2026-10-24'], // 02:59:59.999 for the second time
        ['2026-10-25T02:00:00.000Z', '2026-10-25'], // 03:00
        ['2026-10-26T02:59:59.999Z', '2026-10-25'], // the next night, 03:59:59.999
        ['2026-10-26T03:00:00.000Z', '2026-10-26'], // 04:00
      ],
    },
    'Asia/Kolkata': {
      offsets: [330, 330], // five and a half hours, and no change of clocks
      changes: [],
      at: [
        ['2026-06-14T18:30:00.000Z', '2026-06-14'], // midnight
        ['2026-06-14T22:29:59.999Z', '2026-06-14'], // 03:59:59.999
        ['2026-06-14T22:30:00.000Z', '2026-06-15'], // 04:00
        ['2026-06-15T18:29:59.999Z', '2026-06-15'], // 23:59:59.999
        ['2026-12-31T22:29:59.999Z', '2026-12-31'], // new year's night, 03:59:59.999
        ['2026-12-31T22:30:00.000Z', '2027-01-01'], // 04:00
      ],
    },
    'Pacific/Auckland': {
      offsets: [780, 720], // summer in January
      changes: ['2026-04-04T14:00:00.000Z', '2026-09-26T14:00:00.000Z'],
      at: [
        ['2026-01-14T14:59:59.999Z', '2026-01-14'], // summer, 03:59:59.999 of the 15th
        ['2026-01-14T15:00:00.000Z', '2026-01-15'], // 04:00
        ['2026-06-14T15:59:59.999Z', '2026-06-14'], // winter, 03:59:59.999 of the 15th
        ['2026-06-14T16:00:00.000Z', '2026-06-15'], // 04:00
        ['2026-04-04T13:59:59.999Z', '2026-04-04'], // autumn, 5 April: 02:59:59.999, then it is 02:00 once more
        ['2026-04-04T14:59:59.999Z', '2026-04-04'], // 02:59:59.999 for the second time
        ['2026-04-04T15:00:00.000Z', '2026-04-05'], // 03:00
        ['2026-04-05T15:59:59.999Z', '2026-04-05'], // the next night, 03:59:59.999
        ['2026-04-05T16:00:00.000Z', '2026-04-06'], // 04:00
        ['2026-09-26T13:59:59.999Z', '2026-09-26'], // spring, 27 September: 01:59:59.999, then the clock jumps to 03:00
        ['2026-09-26T15:00:00.000Z', '2026-09-26'], // 04:00 by the clock
        ['2026-09-26T15:59:59.999Z', '2026-09-26'], // 04:59:59.999
        ['2026-09-26T16:00:00.000Z', '2026-09-27'], // 05:00
        ['2026-09-27T14:59:59.999Z', '2026-09-27'], // the next night, 03:59:59.999
        ['2026-09-27T15:00:00.000Z', '2026-09-28'], // 04:00
      ],
    },
    // and where the clock is off UTC by an odd amount, or changes by half an hour, or is as far from UTC as it gets
    'Australia/Lord_Howe': { offsets: [660, 630], changes: ['2026-04-04T15:00:00.000Z', '2026-10-03T15:30:00.000Z'], at: [] },
    'America/St_Johns': { offsets: [-210, -150], changes: ['2026-03-08T05:30:00.000Z', '2026-11-01T04:30:00.000Z'], at: [] },
    'Asia/Kathmandu': { offsets: [345, 345], changes: [], at: [] },
    'Pacific/Kiritimati': { offsets: [840, 840], changes: [], at: [] },
    'Pacific/Pago_Pago': { offsets: [-660, -660], changes: [], at: [] },
  };
  // … and where this machine is, if that is none of these: nothing is known of that zone beforehand, Intl is asked
  const here = new Intl.DateTimeFormat().resolvedOptions().timeZone;
  try {
    if (typeof here === 'string' && !(here in ZONES) && zoneFacts(here)) ZONES[here] = { here: true, at: [] };
  } catch {
    // (a zone without a name, or with one Intl does not take: then there is nothing to hold the days against)
  }

  // times by the zone's own clock on days when none of these zones changes it: [hour, minute, second, ms, days from that date]
  const PLAIN_DAYS = [[2026, 1, 15], [2026, 6, 15], [2026, 12, 24], [2027, 7, 15], [2028, 2, 29]];
  const CLOCK = [
    [0, 0, 0, 0, -1],
    [1, 30, 0, 0, -1],
    [3, 59, 59, 999, -1],
    [4, 0, 0, 0, 0],
    [12, 0, 0, 0, 0],
    [23, 59, 59, 999, 0],
    [24, 0, 0, 0, 0],
    [27, 59, 59, 999, 0],
    [28, 0, 0, 0, 1],
  ];
  // the hours at which a day is made to turn over beside a change of the clock: 04:00, midnight, and hours inside the
  // hour that comes twice in autumn (01:00 to 02:00 in America, 02:00 to 03:00 in Europe and New Zealand, 01:30 to
  // 02:00 on Lord Howe), where a day told by the clock's face alone would step back
  const HOURS = [4, 0, 1.5, 1.75, 2.5];
  // instants far from now: the first and the last millisecond of a year and the middle of its June, for years from
  // the far end of the calendar to the other, those from 0 to 99 among them
  const FAR = [-270000, -5000, -1, 0, 1, 2, 50, 98, 99, 100, 101, 1000, 1582, 1883, 1900, 1969, 1970, 2000, 9999, 100000, 275000].flatMap((year) =>
    [Date.UTC(2000, 0, 1), Date.UTC(2000, 5, 15, 12), Date.UTC(2000, 11, 31, 23, 59, 59, 999)].map((ms) => new Date(ms).setUTCFullYear(year)),
  );

  for (const [zone, known] of Object.entries(ZONES)) {
    test(known.here ? "in this machine's own zone" : `in ${zone}`, () => {
      const facts = zoneFacts(zone);
      const seasons = [Date.parse('2026-01-15T12:00:00Z'), Date.parse('2026-07-15T12:00:00Z')];
      const changes = facts.changes();
      const ask = {
        seasons,
        from: Date.parse('2024-01-01T00:00:00Z'), // five years, two of them leap years, at instants of no particular kind
        to: Date.parse('2029-01-01T00:00:00Z'),
        step: 97 * 60000,
        changes,
        hours: HOURS,
        at: known.at.map(([iso]) => Date.parse(iso)),
        walls: PLAIN_DAYS.flatMap(([y, m, d]) => CLOCK.map(([h, min, s, ms]) => [y, m - 1, d, h, min, s, ms])),
        far: FAR,
        dayFrom: D('2025-12-01'),
        dayTo: D('2027-02-01'),
      };
      const got = inZone(zone, ask);

      // the other node is where it should be, in winter and in summer, and its clock is changed when it should be
      if (known.offsets) assert.deepEqual(got.offsets, known.offsets);
      assert.deepEqual(got.offsets, seasons.map(facts.offset));
      if (known.changes) assert.deepEqual(changes, known.changes.map((iso) => Date.parse(iso)));

      // instant by instant the day is the one Intl finds; it is whole, never goes back and never skips
      let n = 0;
      for (let ms = ask.from; ms < ask.to; ms += ask.step, n++) {
        if (got.sweep[n] !== facts.day(ms) || got.midnight[n] !== facts.day(ms, 0)) {
          assert.fail(`${new Date(ms).toISOString()}: ${got.sweep[n]} and ${got.midnight[n]}, not ${facts.day(ms)} and ${facts.day(ms, 0)}`);
        }
      }
      assert.equal(got.sweep.length, n);
      assert.ok(got.sweep.every((day, i) => Number.isInteger(day) && (i === 0 || day === got.sweep[i - 1] || day === got.sweep[i - 1] + 1)));

      // beside the turns of the day: what was worked out by hand, and Intl agrees with that too
      known.at.forEach(([iso, date], i) => {
        assert.equal(got.at[i], D(date), `${iso} belongs to ${date}`);
        assert.equal(facts.day(Date.parse(iso)), D(date), `${iso} (Intl)`);
      });

      // beside each change of the clock, minute by minute, whatever the hour the day turns over at: the day is the one
      // Intl finds that many hours earlier, as they really pass, and it never steps back
      let k = 0;
      for (const change of changes) {
        for (const hour of HOURS) {
          let before = -Infinity;
          for (const ms of beside(change)) {
            const day = got.fine[k++];
            if (day !== facts.day(ms, hour) || day < before) assert.fail(`${new Date(ms).toISOString()}, turning over at ${hour}: ${day}, not ${facts.day(ms, hour)} (the instant before: ${before})`);
            before = day;
          }
        }
      }
      assert.equal(got.fine.length, k);

      // by the zone's own clock: 01:30 at night is still the day before, 03:59:59.999 too, 04:00 is not
      // (on the plain days; that they are plain is known of the zones above, and looked up for this machine's)
      PLAIN_DAYS.forEach(([y, m, d], i) => {
        const noon = Date.UTC(y, m - 1, d, 12);
        const plain = [-1, 1, 2].every((days) => facts.offset(noon + days * DAY) === facts.offset(noon));
        if (!known.here) assert.ok(plain, `${y}-${m}-${d}: no clock is changed`);
        if (plain) CLOCK.forEach(([h, min, , , add], j) => assert.equal(got.walls[i * CLOCK.length + j], Date.UTC(y, m - 1, d) / DAY + add, `${y}-${m}-${d} ${h}:${min}`));
      });

      // far from now, the years 0 to 99 among them: the day is the count of the days up to the date the zone's own
      // calendar shows four hours earlier; and where Intl can be asked plainly (the years 1 to 9999), it shows that date too
      got.far.forEach(([day, y, m, d], i) => {
        assert.equal(day, civil(y, m, d), `${new Date(FAR[i]).toISOString()}: day ${day}, the date being ${y}-${m}-${d}`);
        if (y >= 1 && y <= 9999) assert.deepEqual(facts.date(FAR[i] - 4 * HOUR), [y, m, d], new Date(FAR[i]).toISOString());
      });
      assert.equal(got.far.length, FAR.length);

      // dateOf: noon of that very date, through every change of the clock, and dayOf leads back
      got.noons.forEach((noon, i) => {
        const day = ask.dayFrom + i;
        const utc = new Date(day * DAY);
        assert.deepEqual(noon, [utc.getUTCFullYear(), utc.getUTCMonth() + 1, utc.getUTCDate(), 12, 0, 0, 0, day]);
      });
    });
  }
});

// ------------------------------------------------------------------ cards
describe('cards', () => {
  /** A new card rated through a history of [days since the last rating, grade]: every schedule on the way. */
  function replay(history, opts, start = TODAY) {
    let sched = newSched();
    let day = start;
    return history.map(([gone, grade]) => {
      day += gone;
      sched = review(sched, grade, day, opts);
      return sched;
    });
  }

  /** One rating by the model's own clock, which also counts parts of a day (the app never hands it any, the reference
   *  numbers do): the memory { s, sf, d }, or null for a new card, rated `gone` days after its last rating. */
  const rate = (mem, gone, grade, opts) => review(mem ? { ...newSched(), ...mem, reps: 1, last: 0, due: 0 } : newSched(), grade, gone, opts);
  const card = (mem, last = TODAY) => ({ ...newSched(), ...mem, reps: 1, last, due: last });

  /** As near as the reference asks of itself: a ten-thousandth of the number, or 1e-7. */
  function near(actual, expected, what) {
    assert.ok(Math.abs(actual - expected) <= Math.max(1e-7, 1e-4 * Math.abs(expected)), `${what}: ${actual}, not ${expected}`);
  }

  test('a new card', () => {
    assert.deepEqual(newSched(), { s: 0, sf: 0, d: 0, reps: 0, lapses: 0, last: null, due: null });
    assert.notEqual(newSched(), newSched());
    assert.equal(DEFAULT_W.length, 34);
    assert.ok(Object.isFrozen(DEFAULT_W) && DEFAULT_W.every(Number.isFinite));
    assert.equal(retrievability(newSched(), TODAY), null);
    assert.equal(intervalOf(newSched()), null);
    assert.equal(isDue(newSched(), TODAY), false);
  });

  // ts-fsrs, models/fsrs-7/algorithm.spec.ts, "matches FSRS-7 memory-state progression from fsrs-rs and benchmark":
  // [days since the last rating, grade, difficulty, stability, fast stability], compared to four decimals
  const PROGRESSION = [
    [0, 1, 6.1686, 0.1104, 0.0883],
    [0, 3, 6.1092, 0.1104, 0.0883],
    [1, 3, 6.0504, 0.9169, 44.4442],
    [3, 3, 5.9922, 3.5338, 193.5973],
    [8, 3, 5.9346, 10.186, 407.6265],
    [21, 3, 5.8775, 25.9857, 700.5589],
  ];

  test('the reference progression of memory states, to four decimals', () => {
    const got = replay(PROGRESSION).map((x) => [x.d, x.s, x.sf].map((v) => v.toFixed(4)));
    assert.deepEqual(got, PROGRESSION.map(([, , ...memory]) => memory.map((v) => v.toFixed(4))));
  });

  // ts-fsrs, models/fsrs-7/model.spec.ts: histories replayed from a new card, the times also in parts of a day.
  // [days since the last rating, grade, stability, fast stability, difficulty]. These numbers are out of fsrs-rs, which
  // counts in single precision: they are compared as that file compares them (near, above).
  const HISTORIES = {
    'again, then good on': [
      [0, 1, 0.1104, 0.08832, 6.1686],
      [0, 3, 0.11041191, 0.08832, 6.109214],
      [1, 3, 0.91686124, 44.444206, 6.0504217],
      [3, 3, 3.5337858, 193.5973, 5.9922175],
      [8, 3, 10.186002, 407.62646, 5.934595],
      [21, 3, 25.985723, 700.5589, 5.877549],
    ],
    'forgotten four times running': [
      [0, 1, 0.1104, 0.08832, 6.1686],
      [0.99791664, 1, 0.06706447, 0.016565936, 8.047908],
      [0.82361114, 1, 0.04536918, 0.0034119464, 8.764432],
      [1.0388889, 1, 0.0329967, 0.00074974925, 9.098293],
      [0.0013888889, 3, 0.14780034, 2.8802187, 9.009611],
      [0.0020833334, 3, 0.24254547, 7.019944, 8.921815],
      [0.0020833334, 3, 0.3307042, 10.166433, 8.834897],
      [0.0027777778, 3, 0.4365655, 13.619719, 8.748848],
    ],
    'all four grades': [
      [0, 4, 11.7841, 9.427279, 1],
      [0.001, 2, 12.22947, 13.9512825, 4.636193],
      [0.25, 1, 2.6588404, 0.3485167, 9.259369],
      [0, 3, 2.6589437, 0.3485167, 9.169076],
      [1.5, 4, 5.028668, 25.826185, 8.743264],
      [2.75, 2, 7.37282, 65.00047, 9.166955],
      [100.5, 1, 2.3163264, 0.89478546, 9.615685],
    ],
  };

  for (const [name, history] of Object.entries(HISTORIES)) {
    test(`the reference history "${name}"`, () => {
      let mem = null;
      history.forEach(([gone, grade, s, sf, d], i) => {
        mem = rate(mem, gone, grade);
        near(mem.s, s, `rating ${i + 1}, stability`);
        near(mem.sf, sf, `rating ${i + 1}, fast stability`);
        near(mem.d, d, `rating ${i + 1}, difficulty`);
      });
    });
  }

  // The same file's single steps: a memory (null: a new card), the days gone by since its last rating, the chance of
  // recall then, and for each grade from again to easy the memory after it [stability, fast stability, difficulty] with
  // the days until recall has fallen to 0.1, 0.65, 0.9, 0.99 and 0.9999.
  const RETENTIONS = [0.1, 0.65, 0.9, 0.99, 0.9999];
  const STEPS = [
    {
      name: 'a first rating',
      from: null,
      gone: 0,
      r: null,
      to: [
        [0.1104, 0.08832, 6.1686, [36500, 0.05082268, 0.000038275626, 0.0000014600521, 0]],
        [2.2395, 1.7916001, 5.261278, [36500, 128.5822, 0.5974598, 0.00016643705, 0]],
        [3.9221, 3.13768, 3.5307243, [36500, 551.4476, 4.7777247, 0.0006202255, 0]],
        [11.7841, 9.427279, 1, [36500, 4747.62, 53.869392, 0.0160555, 0]],
      ],
    },
    {
      name: 'a second rating the same day',
      from: { s: 10, sf: 8, d: 5 },
      gone: 0,
      r: 0.99999,
      to: [
        [2.2577837, 0.100594744, 9.405907, [36500, 20.48605, 0.0018849585, 0.000004721809, 0]],
        [10.000857, 8, 6.9766846, [36500, 684.7744, 6.4759326, 0.0018957761, 0]],
        [10.00134, 8, 4.9522996, [36500, 1267.4237, 12.954835, 0.0029926773, 0]],
        [10.00134, 8, 2.927915, [36500, 2281.588, 24.618153, 0.005193322, 0]],
      ],
    },
    {
      name: 'half a day on',
      from: { s: 10, sf: 8, d: 5 },
      gone: 0.5,
      r: 0.96410644,
      to: [
        [2.3247545, 0.32210514, 9.260623, [36500, 24.85494, 0.0075385687, 0.000016371883, 0]],
        [13.15481, 70.479515, 6.9766846, [36500, 1035.9792, 11.1759, 0.022712797, 0]],
        [14.930931, 109.39487, 4.9522996, [36500, 2184.7634, 24.830954, 0.066923104, 0]],
        [14.930931, 118.20608, 2.927915, [36500, 3812.6233, 44.30529, 0.135339, 0]],
      ],
    },
    {
      name: 'three weeks on',
      from: { s: 10, sf: 8, d: 5 },
      gone: 21,
      r: 0.8774615,
      to: [
        [2.4947672, 0.4401131, 8.909818, [36500, 33.78813, 0.018415969, 0.000024697547, 0]],
        [21.447685, 133.01303, 6.9766846, [36500, 1928.8544, 21.950428, 0.07205106, 0]],
        [27.8926, 210.87737, 4.9522996, [36500, 4599.419, 54.32485, 0.2915443, 0]],
        [27.8926, 228.5074, 2.927915, [36500, 7835.2026, 93.77022, 0.6741429, 0]],
      ],
    },
    {
      name: 'the weakest memory there can be, a second on',
      from: { s: 0.0001, sf: 0.0001, d: 10 },
      gone: 0.000011574074,
      r: 0.34352458,
      to: [
        [0.0001, 0.0001, 9.9023, [0.05710887, 1.373549e-7, 8.1039175e-9, 5.47304e-10, 0]],
        [0.0002527925, 0.30059442, 9.9023, [125.090706, 0.00052409014, 0.000033155135, 0.0000022697163, 0]],
        [0.0003388129, 0.48775733, 9.9023, [211.37048, 0.00086739927, 0.000054908778, 0.0000037600585, 0]],
        [0.0003388129, 0.53013474, 9.9023, [228.3057, 0.00094360433, 0.000059806927, 0.0000040970463, 0]],
      ],
    },
    {
      name: 'the strongest, a hundred years on',
      from: { s: 36500, sf: 0.01, d: 1 },
      gone: 36500,
      r: 0.973712,
      to: [
        [390.85403, 0.0025306938, 8.817285, [36500, 30587.924, 367.7285, 0.50528693, 0]],
        [36500, 48.136513, 4.636193, [36500, 36500, 36500, 5114.481, 0]],
        [36500, 78.11211, 1, [36500, 36500, 36500, 12157.432, 0]],
        [36500, 84.89918, 1, [36500, 36500, 36500, 12158.069, 0]],
      ],
    },
  ];

  for (const { name, from, gone, r, to } of STEPS) {
    test(`the reference step "${name}": recall, all four grades and their intervals`, () => {
      if (from) assert.ok(Math.abs(retrievability(card(from, 0), gone) - r) < 5e-6, `recall ${retrievability(card(from, 0), gone)}, not ${r}`);
      to.forEach(([s, sf, d, days], i) => {
        const grade = i + 1;
        const got = rate(from, gone, grade);
        near(got.s, s, `grade ${grade}, stability`);
        near(got.sf, sf, `grade ${grade}, fast stability`);
        near(got.d, d, `grade ${grade}, difficulty`);
        RETENTIONS.forEach((retention, k) => {
          // of the memory the reference has, as it does, and of the one arrived at here
          for (const mem of [{ s, sf, d }, got]) {
            const n = intervalOf(card(mem), { retention });
            assert.ok(Math.abs(n - days[k]) <= Math.max(1e-8, 0.002 * days[k]), `grade ${grade}, ${retention}: ${n} days, not ${days[k]}`);
          }
        });
      });
    });
  }

  // For weights other than the ones FSRS-7 comes with there are no reference numbers, and two of those weights are 0,
  // which leaves parts of the sums untried. So here the model is written out a second time, the way the FSRS wiki
  // states its formulas (with the bounds, the rounding to eight decimals and the small offset on recall that the
  // implementations add). Where there are reference numbers this second writing has to meet them; and for other
  // weights the module has to agree with it.
  function written(w) {
    const hold = (x, lo, hi) => Math.min(Math.max(x, lo), hi);
    const eight = (x) => Math.round(x * 1e8) / 1e8;
    const first = (g) => w[4] - Math.exp(w[5] * (g - 1)) + 1;
    function recall({ s, sf, d }, t) {
      const dShort = hold(w[23] * sf ** (w[33] - 0.3), 0.01, 0.95);
      const fShort = Math.min(w[25] ** (-1 / dShort), Math.exp(60)) - 1;
      const short = (1 + (fShort * t) / sf) ** -dShort;
      const dLong = hold(w[24], 0.01, 0.95);
      const fLong = w[26] ** (-1 / dLong) - 1;
      const long = (1 + fLong * (t / s) * Math.exp((w[32] - 0.3) * (d - 5))) ** -dLong;
      const wShort = w[27] * sf ** -w[29];
      const wLong = w[28] * s ** w[30] * Math.exp((w[31] - 0.5) * (d - 5));
      return { short, both: ((wShort * short + wLong * long) / (wShort + wLong)) * (1 - 2e-5) + 1e-5 };
    }
    function stability(a, s, d, r, g) {
      const failed = Math.min(s, w[a + 3] * ((s + 1) ** w[a + 4] - 1) * Math.exp((1 - r) * w[a + 5]));
      if (g === 1) return failed;
      const increase = 1 + Math.exp(w[a] - 1.5) * (11 - d) * s ** -w[a + 1] * (Math.exp((1 - r) * w[a + 2]) - 1) * (g === 2 ? w[a + 6] : 1) * (g === 4 ? w[a + 7] : 1);
      return Math.max(failed, s * increase);
    }
    function rate(m, t, g) {
      let s = hold(w[g - 1], 0.0001, 36500);
      let sf = 0.8 * s;
      let d = first(g);
      if (m) {
        const { short, both } = recall(m, t);
        s = stability(7, m.s, m.d, both, g);
        sf = stability(15, m.sf, m.d, short, g);
        if (g === 1) sf = Math.min(sf, 0.8 * s);
        d = 0.01 * first(4) + 0.99 * (m.d - w[6] * (g - 3) * ((10 - m.d) / 9) * (g === 1 ? both + 0.1 : 1));
      }
      return { s: hold(eight(s), 0.0001, 36500), sf: hold(eight(sf), 0.0001, 36500), d: hold(eight(d), 1, 10) };
    }
    return { recall, rate };
  }

  /** As near as two ways of doing the same sums in the same arithmetic come: they differ in the order of them only. */
  const same = (actual, expected, what) => assert.ok(Math.abs(actual - expected) <= 2e-8 + 1e-9 * Math.abs(expected), `${what}: ${actual}, not ${expected}`);

  test('other weights: the module agrees with the model written out a second time', () => {
    // the second writing meets the reference numbers …
    const byDefault = written(DEFAULT_W);
    let mem = null;
    for (const [gone, grade, d, s, sf] of PROGRESSION) {
      mem = byDefault.rate(mem, gone, grade);
      assert.deepEqual([mem.d, mem.s, mem.sf].map((v) => v.toFixed(4)), [d, s, sf].map((v) => v.toFixed(4)));
    }
    for (const { from, gone, r, to } of STEPS) {
      if (from) assert.ok(Math.abs(byDefault.recall(from, gone).both - r) < 5e-6);
      to.forEach(([s, sf, d], i) => {
        const got = byDefault.rate(from, gone, i + 1);
        near(got.s, s, 'stability');
        near(got.sf, sf, 'fast stability');
        near(got.d, d, 'difficulty');
      });
    }
    // … and the module agrees with it: weights around the default ones (those that are 0 there as well), any memory,
    // any time gone by, every grade.
    let seed = 34;
    const rnd = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    let grown = 0;
    for (let run = 0; run < 500; run++) {
      const w = DEFAULT_W.map((v, i) => (v === 0 ? 0.6 * rnd() : Math.min(v * (0.75 + 0.5 * rnd()), i === 26 ? 0.99 : Infinity)));
      const model = written(w);
      for (const grade of [1, 2, 3, 4]) {
        const got = rate(null, 0, grade, { w });
        const want = model.rate(null, 0, grade);
        for (const k of ['s', 'sf', 'd']) same(got[k], want[k], `first rating, grade ${grade}, ${k}, weights ${w}`);
      }
      for (let i = 0; i < 8; i++) {
        const from = { s: 10 ** (-2 + 5 * rnd()), sf: 10 ** (-2 + 5 * rnd()), d: 1 + 9 * rnd() };
        const gone = [0, 0.25, 1, 2, 7, 30, 365, 5000][Math.floor(8 * rnd())] * (rnd() < 0.5 ? 1 : rnd());
        const what = `${JSON.stringify(from)} after ${gone} days, weights ${w}`;
        assert.ok(Math.abs(retrievability(card(from, 0), gone, { w }) - model.recall(from, gone).both) <= 1e-12, `recall, ${what}`);
        for (const grade of [1, 2, 3, 4]) {
          const got = rate(from, gone, grade, { w });
          const want = model.rate(from, gone, grade);
          for (const k of ['s', 'sf', 'd']) same(got[k], want[k], `grade ${grade}, ${k}, ${what}`);
          if (grade > 1 && want.s > from.s * 1.001) grown++;
        }
        // and the interval is where the second writing, too, finds recall fallen to what was wanted
        const retention = [0.7, 0.8, 0.9, 0.95][Math.floor(4 * rnd())];
        const days = intervalOf(card(from), { retention, w });
        assert.ok(days > 0 && days <= 36500, `interval ${days}, ${what}`);
        if (days < 36499.99) assert.ok(Math.abs(model.recall(from, days).both - retention) <= 1e-3, `interval at ${retention}, ${what}`);
      }
    }
    assert.ok(grown > 4000, `(a check on this test: memories did grow, ${grown} times)`);
  });

  // The bounds inside the forgetting curve, and the floor under a memory that was recalled. With the weights FSRS-7
  // comes with none of them is ever reached (the fast trace fades with an exponent between 0.150 and 0.165, the slow
  // one with 0.0801, and no factor comes near e^60), so here are weights by which each is. What is expected was worked
  // out with another implementation than this one: a port of the model to Python, written from the reference's
  // description alone. Each line: the weights that differ, a memory, the days gone by; then the chance of recall, the
  // memory after each grade from again to easy [stability, fast stability, difficulty], the days until recall has fallen
  // to 0.7, 0.9 and 0.97, and the days until due after each grade.
  const BOUNDS = [
    {
      name: 'the fast trace fades more steeply than it may (w23 = 5): 0.95 at most',
      w: { 23: 5 },
      from: { s: 10, sf: 8, d: 5 },
      gone: 3,
      r: 0.9523061060510061,
      to: [[2.34720909, 0.27799789, 9.21284539], [14.2266544, 52.41144473, 6.976685], [16.60621194, 80.07310082, 4.9523], [16.60621194, 86.33625328, 2.927915]],
      days: [440.7705878466538, 11.981103937731026, 1.5044008659370458],
      due: [0, 16, 32, 52],
    },
    {
      name: 'the fast trace hardly fades at all (w23 = 0.001): 0.01 at least, and its factor e^60 at most',
      w: { 23: 0.001 },
      from: { s: 10, sf: 8, d: 5 },
      gone: 3,
      r: 0.9574556499155151,
      to: [[2.33738359, 0.23081833, 9.23369471], [13.75676251, 36.22688229, 6.976685], [15.87177635, 53.80798814, 4.9523], [15.87177635, 57.78870231, 2.927915]],
      days: [722.9389667564068, 18.766581579914302, 1.0241543396098216],
      due: [0, 16, 33, 57],
    },
    {
      name: 'the slow trace fades more steeply than it may (w24 = 2): 0.95 at most',
      w: { 24: 2 },
      from: { s: 10, sf: 8, d: 5 },
      gone: 3,
      r: 0.9471292081960356,
      to: [[2.3571284, 0.38276186, 9.19188533], [14.70242662, 100.02199354, 6.976685], [17.34983841, 157.33786683, 4.9523], [17.34983841, 170.31532746, 2.927915]],
      days: [66.23501590341324, 11.954518502154274, 0.18745941520962145],
      due: [0, 12, 26, 44],
    },
    {
      name: 'the slow trace hardly fades at all (w24 = 0.001): 0.01 at least',
      w: { 24: 0.001 },
      from: { s: 10, sf: 8, d: 5 },
      gone: 3,
      r: 0.9229420835445012,
      to: [[2.40403105, 0.38276186, 9.09395722], [16.97097961, 100.02199354, 6.976685], [20.8955605, 157.33786683, 4.9523], [20.8955605, 170.31532746, 2.927915]],
      days: [36499.999999999985, 24.607225509475587, 0.04318558439347283],
      due: [0, 47, 234, 616],
    },
    {
      name: 'the factor of the fast trace alone beyond e^60 (w25 = 0.0001, a fast trace of ten seconds)',
      w: { 25: 0.0001 },
      from: { s: 10, sf: 0.0001, d: 5 },
      gone: 1,
      r: 0.9412663230653792,
      to: [[2.36841275, 0.0001, 9.16814785], [15.24537129, 6.96470123, 6.976685], [18.19845466, 11.30260118, 4.9523], [18.19845466, 12.28478853, 2.927915]],
      days: [437.9614011779823, 9.332893888642246, 4.440892098500626e-15],
      due: [0, 9, 25, 47],
    },
    {
      name: 'w33 at the far end of what the reference lets it be (0.6), and a long fast trace: 0.95 at most again',
      w: { 33: 0.6 },
      from: { s: 100, sf: 30000, d: 5 },
      gone: 30,
      r: 0.9796408874519448,
      to: [[10.66682881, 0.71939325, 9.32351764], [117.70197792, 30001.17108318, 6.976685], [127.66798675, 30001.90049201, 4.9523], [127.66798675, 30002.06564477, 2.927915]],
      days: [8203.888926406684, 280.98093484053516, 47.450196502656574],
      due: [0, 210, 361, 575],
    },
    {
      name: 'weights by which recalling would weaken a memory, and forgetting strengthen it (w9 = w17 = -2, w10 = w18 = 50): it stays as it was',
      w: { 9: -2, 10: 50, 17: -2, 18: 50 },
      from: { s: 10, sf: 8, d: 5 },
      gone: 21,
      r: 0.8774615721634509,
      to: [[10, 8, 8.90981709], [10, 8, 6.976685], [10, 8, 4.9523], [10, 8, 2.927915]],
      days: [493.3443907406999, 12.750801944882769, 0.17322684533777943],
      due: [0, 6, 13, 25],
    },
    {
      name: 'weights by which recalling would weaken a memory (w9 = w17 = -2): no further than forgetting it would',
      w: { 9: -2, 17: -2 },
      from: { s: 10, sf: 8, d: 5 },
      gone: 21,
      r: 0.8774615721634509,
      to: [[2.49476705, 0.44011306, 8.90981709], [2.49476705, 3.12788013, 6.976685], [2.49476705, 0.44011306, 4.9523], [2.49476705, 0.44011306, 2.927915]],
      days: [493.3443907406999, 12.750801944882769, 0.17322684533777943],
      due: [0, 1, 1, 2],
    },
    {
      name: 'the factor of the slow trace has no bound of its own (w24 = 0.001, w26 = 0.3: it is e^120)',
      w: { 24: 0.001, 26: 0.3 },
      from: { s: 10, sf: 8, d: 5 },
      gone: 3,
      r: 0.3025602434587486,
      to: [[3.98489108, 0.38276186, 6.58217384], [110.63086176, 100.02199354, 6.976685], [167.28487302, 157.33786683, 4.9523], [167.28487302, 170.31532746, 2.927915]],
      days: [4.440892098500626e-15, 4.440892098500626e-15, 4.440892098500626e-15],
      due: [0, 1, 1, 1],
    },
  ];

  for (const { name, w: other, from, gone, r, to, days, due } of BOUNDS) {
    test(`bounds: ${name}`, () => {
      const w = DEFAULT_W.map((v, i) => other[i] ?? v);
      const x = card(from, 0);
      const model = written(w);
      assert.ok(Math.abs(retrievability(x, gone, { w }) - r) <= 1e-12, `recall ${retrievability(x, gone, { w })}, not ${r}`);
      assert.ok(Math.abs(model.recall(from, gone).both - r) <= 1e-12, '(and the second writing has the same)');
      to.forEach(([s, sf, d], i) => {
        const grade = i + 1;
        const got = review(x, grade, gone, { w });
        same(got.s, s, `grade ${grade}, stability`);
        same(got.sf, sf, `grade ${grade}, fast stability`);
        same(got.d, d, `grade ${grade}, difficulty`);
        assert.equal(got.due - gone, due[i], `grade ${grade}, days until due`);
        const again = model.rate(from, gone, grade);
        for (const k of ['s', 'sf', 'd']) same(again[k], got[k], `grade ${grade}, ${k} (the second writing)`);
      });
      [0.7, 0.9, 0.97].forEach((retention, k) => {
        const n = intervalOf(x, { retention, w });
        assert.ok(Math.abs(n - days[k]) <= 1e-12 + 1e-9 * days[k], `${retention}: ${n} days, not ${days[k]}`);
      });
    });
  }

  test('bounds: with the weights FSRS-7 comes with, none of them is reached', () => {
    // (a check on the tests above: this is why they need weights of their own)
    for (let e = -4; e <= Math.log10(36500); e += 0.01) {
      const fades = DEFAULT_W[23] * (10 ** e) ** (DEFAULT_W[33] - 0.3);
      assert.ok(fades > 0.14 && fades < 0.17 && -Math.log(DEFAULT_W[25]) / fades < 10, `a fast trace of ${10 ** e} days`);
    }
    assert.ok(DEFAULT_W[24] > 0.01 && DEFAULT_W[24] < 0.95);
  });

  test('the interval: the steps the reference takes, also where they stop short of the day itself', () => {
    // (what is expected: by that other implementation again; `else` is what a step taken otherwise arrives at)
    const pins = [
      // the first step is taken from the longer of the two traces, not from the slow one (else: 0.13049 and 0.010998)
      [{ s: 0.001, sf: 36000, d: 6 }, 0.97, 0.13053418875742828],
      [{ s: 27.36492023, sf: 568.23510876, d: 3.46503957 }, 0.9995, 0.011100031651051046],
      // at every step the time is held within a hundred years (else: 36000.5, 36500 and 28756.04)
      [{ s: 13000, sf: 1400, d: 5 }, 0.9, 35340.48842451827],
      [{ s: 5200, sf: 2, d: 1 }, 0.9, 35877.71400157844],
      [{ s: 1947.31398955, sf: 162.50827952, d: 1.5043746 }, 0.85, 28744.66825419869],
      // an everyday memory
      [{ s: 10, sf: 8, d: 5 }, 0.9, 12.750801944882769],
      // and one for which the seven steps do not arrive: there the span is halved
      [{ s: 0.0001, sf: 0.0001, d: 10 }, 0.9, 8.101819215511341e-9],
      // no step is taken from less than a second, the least time there is (else, from a tenth of one: 7.706e-7),
      [{ s: 0.1104, sf: 0.08832, d: 6.1686 }, 0.995, 6.986093334937493e-7],
      // and every step begins from within the bounds, not only the first (else: 8.74e-9)
      [{ s: 0.1104, sf: 0.08832, d: 6.1686 }, 0.999, 1.340043840336591e-7],
      // where the steps end within a thousandth of the recall wanted, that is near enough (else, halved: 0.0741)
      [{ s: 0.00012, sf: 31000, d: 9 }, 0.99, 0.07724104192540454],
    ];
    for (const [mem, retention, days] of pins) {
      const n = intervalOf(card(mem), { retention });
      assert.ok(Math.abs(n - days) <= 1e-9 * days, `${JSON.stringify(mem)} at ${retention}: ${n} days, not ${days}`);
    }
    // where a hundred years are within reach, that is the day recall really falls to what was wanted
    for (const [mem, retention, days] of pins.slice(2, 6)) assert.ok(Math.abs(retrievability(card(mem, 0), days) - retention) <= 1e-9, JSON.stringify(mem));
    // … or, at the last of these, falls to within a thousandth of it
    const [nearly, wanted, there] = pins.at(-1);
    const off = Math.abs(retrievability(card(nearly, 0), there) - wanted);
    assert.ok(off > 1e-4 && off <= 1e-3, `off by ${off}`);
    // any retention below 0.9999 gives a time, however short; from 0.9999 on there is none
    const x = card({ s: 27.36492023, sf: 568.23510876, d: 3.46503957 });
    assert.ok(intervalOf(x, { retention: 0.9995 }) > 0.01);
    assert.ok(intervalOf(x, { retention: 0.99985 }) > 0.003);
    assert.equal(intervalOf(x, { retention: 0.9999 }), 0);
    assert.equal(intervalOf(x, { retention: 0.99995 }), 0);
  });

  test('first ratings: the four grades', () => {
    const want = [
      // grade, stability, fast stability, difficulty, days until due
      [1, 0.1104, 0.08832, 6.1686, 0],
      [2, 2.2395, 1.7916, 5.26127831, 1],
      [3, 3.9221, 3.13768, 3.53072398, 5],
      [4, 11.7841, 9.42728, 1, 54],
    ];
    for (const [grade, s, sf, d, days] of want) {
      assert.deepEqual(review(newSched(), grade, TODAY), { s, sf, d, reps: 1, lapses: 0, last: TODAY, due: TODAY + days }, `grade ${grade}`);
      assert.equal(s, DEFAULT_W[grade - 1]);
    }
    // never rated is: no day of a last rating. What else the schedule holds does not matter then,
    assert.deepEqual(review({ ...newSched(), s: 99, sf: 99, d: 9, reps: 5 }, 3, TODAY), { ...review(newSched(), 3, TODAY), reps: 6 });
    for (const last of [null, undefined, NaN, Infinity, '', 'x', true, {}]) {
      const never = { s: 99, sf: 99, d: 9, reps: 5, lapses: 2, last, due: TODAY };
      assert.deepEqual(review(never, 3, TODAY), { ...review(newSched(), 3, TODAY), reps: 6, lapses: 2 }, `last rated: ${show(last)}`);
      assert.equal(retrievability(never, TODAY), null);
      assert.equal(intervalOf(never), null);
      assert.deepEqual(preview(never, TODAY), preview(newSched(), TODAY));
    }
    // … so a schedule with nothing in it at all is a card never rated,
    assert.deepEqual(review({}, 3, TODAY), review(newSched(), 3, TODAY));
    assert.deepEqual(review({ last: undefined, reps: 2 }, 4, TODAY), { ...review(newSched(), 4, TODAY), reps: 3 });
    assert.deepEqual(preview({}, TODAY), preview(newSched(), TODAY));
    assert.equal(retrievability({}, TODAY), null);
    assert.equal(intervalOf({}), null);
    // and with such a day it is a memory, however empty
    assert.notEqual(review({ ...newSched(), last: TODAY - 9 }, 3, TODAY).s, DEFAULT_W[2]);
    // a first stability beyond the bounds is held within them, and the fast trace is four fifths of what it is then
    const far = review(newSched(), 3, TODAY, { w: DEFAULT_W.map((v, i) => (i === 2 ? 50000 : v)) });
    assert.deepEqual([far.s, far.sf], [36500, 29200]);
    const none = review(newSched(), 1, TODAY, { w: DEFAULT_W.map((v, i) => (i === 0 ? -3 : v)) });
    assert.deepEqual([none.s, none.sf], [0.0001, 0.0001]);
    // ts-fsrs, algorithm.spec.ts, "rounds initialized memory fields before applying their bounds": eight decimals are kept
    const w = DEFAULT_W.map((v, i) => (i === 0 ? 1.234567891 : v));
    assert.deepEqual(review(newSched(), 1, TODAY, { w }), { s: 1.23456789, sf: 0.98765431, d: 6.1686, reps: 1, lapses: 0, last: TODAY, due: TODAY });
  });

  test('no schedule at all is a card never rated', () => {
    for (const none of [undefined, null, 0, 'abc', true, 7n, Symbol('card')]) {
      for (const grade of [1, 2, 3, 4]) assert.deepEqual(review(none, grade, TODAY), review(newSched(), grade, TODAY), `${show(none)}, grade ${grade}`);
      assert.deepEqual(preview(none, TODAY), { 1: 0, 2: 1, 3: 5, 4: 54 });
      assert.equal(retrievability(none, TODAY), null);
      assert.equal(intervalOf(none), null);
      assert.equal(isDue(none, TODAY + 1e6), false);
      // and where there is no rating either, a card never rated is what comes back
      assert.deepEqual(review(none, 'good', TODAY), newSched());
      assert.deepEqual(review(none, 0), newSched());
    }
  });

  test('a grade is 1, 2, 3 or 4; anything else is no rating, and the schedule comes back as it was', () => {
    const x = frozen(card({ s: 10, sf: 8, d: 5 }, TODAY - 12));
    const none = [0, 5, 99, -4, -1, 2.4, 2.6, 3.0000001, NaN, Infinity, -Infinity, undefined, null, 'good', 'again', 'easy', '', ' ', '0', '5', '2.5', true, false, [], [3], {}, 3n, Symbol('3')];
    for (const grade of none) {
      const back = review(x, grade, TODAY, { retention: 0.8 });
      assert.deepEqual(back, x, `grade ${show(grade)}`);
      assert.notEqual(back, x, `grade ${show(grade)}: a copy`);
      // a card never rated stays one
      assert.deepEqual(review(newSched(), grade, TODAY), newSched(), `a new card, grade ${show(grade)}`);
    }
    // (in particular it is not taken for "again": nothing is forgotten, no lapse is counted, the card is not harder)
    assert.notDeepEqual(review(x, 1, TODAY), x);
    assert.equal(review(x, 1, TODAY).lapses, 1);
    // whatever the schedule holds comes back, be it six fields or one too many
    const six = { s: 10, d: 5, reps: 3, lapses: 1, last: TODAY - 12, due: TODAY };
    assert.deepEqual(review(six, 'good', TODAY), six);
    assert.deepEqual(review({ ...x, note: 'mine' }, 0, TODAY), { ...x, note: 'mine' });
    // and neither day nor settings matter then
    assert.deepEqual(review(x, 'good', NaN, { retention: 'x', w: [] }), x);
    // the four, as numbers or as text that reads as them (the key that was pressed), do rate
    for (const grade of [1, 2, 3, 4]) {
      const rated = review(x, grade, TODAY);
      assert.equal(rated.reps, x.reps + 1);
      for (const text of [String(grade), ` ${grade} `, `${grade}.0`]) assert.deepEqual(review(x, text, TODAY), rated, `grade ${show(text)}`);
    }
  });

  test('every rating counts, and is dated', () => {
    const states = replay([[0, 3], [5, 3], [0, 2], [30, 4], [200, 1], [0, 1], [0, 3]]);
    assert.deepEqual(states.map((x) => x.reps), [1, 2, 3, 4, 5, 6, 7]);
    assert.deepEqual(states.map((x) => x.last - TODAY), [0, 5, 5, 35, 235, 235, 235]);
    for (const x of states) assert.ok(Number.isInteger(x.due) && x.due >= x.last);
    // what a schedule counts is a whole number from 0 up, whatever it held before
    const x = states[2];
    for (const [held, taken] of [[7, 7], ['7', 7], [0, 0], [-3, 0], [2.9, 2], [NaN, 0], [Infinity, 0], [null, 0], [undefined, 0], ['many', 0], [true, 0]]) {
      const next = review({ ...x, reps: held, lapses: held }, 1, x.last + 9);
      assert.deepEqual([next.reps, next.lapses], [taken + 1, taken + 1], `counts of ${show(held)}`);
      assert.equal(review({ ...x, reps: held, lapses: held }, 3, x.last + 9).lapses, taken);
    }
  });

  test('lapses: forgotten on a later day', () => {
    const [a, b, c] = replay([[0, 3], [5, 3], [18, 3]]);
    assert.deepEqual([a.lapses, b.lapses, c.lapses], [0, 0, 0]);
    const day = c.due;
    const lost = review(c, 1, day);
    assert.equal(lost.lapses, 1);
    assert.equal(lost.reps, 4);
    assert.equal(lost.last, day);
    assert.equal(lost.due, day, 'it comes back in the same sitting');
    assert.ok(isDue(lost, day));
    assert.ok(lost.s < c.s, 'the memory holds less long');
    assert.ok(lost.sf <= 0.8 * lost.s + 1e-8, 'and its fast trace no longer than four fifths of that');
    assert.ok(lost.d > c.d, 'the card is harder');
    // again in the same sitting is the same lapse still; then it is got, and comes again tomorrow at the earliest
    const twice = review(lost, 1, day);
    assert.equal(twice.lapses, 1);
    assert.equal(twice.due, day);
    assert.ok(twice.s <= lost.s && twice.d > lost.d);
    const got = review(twice, 3, day);
    assert.equal(got.lapses, 1);
    assert.ok(got.due >= day + 1);
    // forgotten again another day
    assert.equal(review(got, 1, got.due).lapses, 2);
    // (a later day: by a clock that also counts parts of one, half a day on is the same day still)
    assert.equal(review(c, 1, c.last + 0.5).lapses, 0);
    assert.equal(review(c, 1, c.last + 1).lapses, 1);
    // a card that was never known has not lapsed, however often it is failed the day it is met
    const [x, y, z] = replay([[0, 1], [0, 1], [0, 1]]);
    assert.deepEqual([x.lapses, y.lapses, z.lapses], [0, 0, 0]);
    assert.equal(review(z, 1, TODAY + 1).lapses, 1);
    // forgetting never makes a memory stronger, whenever it happens
    for (const gone of [0, 1, 7, 100, 5000]) {
      for (const s of [0.5, 3, 40, 900, 36500]) {
        const before = card({ s, sf: 2 * s, d: 5 });
        const after = review(before, 1, TODAY + gone);
        assert.ok(after.s <= before.s && after.sf <= before.sf, `s ${s}, ${gone} days`);
      }
    }
    // … nor with weights by which the sums alone would let it grow: then it stays as it was
    const w = DEFAULT_W.map((v, i) => (i === 10 || i === 18 ? 50 : v));
    const kept = review(card({ s: 3, sf: 2, d: 5 }), 1, TODAY + 10, { w });
    assert.deepEqual([kept.s, kept.sf], [3, 2]);
    // and after forgetting the fast trace holds no longer than four fifths of the slow one, however long it held before
    const lopsided = review(card({ s: 0.01, sf: 5000, d: 5 }), 1, TODAY + 10);
    assert.ok(lopsided.s < 0.01 && Math.abs(lopsided.sf - 0.8 * lopsided.s) < 2e-8, `${lopsided.sf} beside ${lopsided.s}`);
  });

  test('same-day ratings: no time has gone by, and difficulty still moves', () => {
    // again and then good on the day a card is met (the second line of the reference progression)
    const [first, second] = replay([[0, 1], [0, 3]]);
    assert.equal(second.d, 6.109214);
    assert.equal(second.s.toFixed(4), first.s.toFixed(4));
    assert.equal(second.sf, first.sf);
    assert.deepEqual([second.reps, second.lapses, second.last, second.due], [2, 0, TODAY, TODAY + 1]);
    // a memory rated a second time that day: recall is as good as certain, so a good grade hardly adds to it
    const before = card({ s: 10, sf: 8, d: 5 });
    assert.ok(Math.abs(retrievability(before, TODAY) - 0.99999) < 1e-12);
    const eased = 0.01 * (DEFAULT_W[4] - Math.exp(3 * DEFAULT_W[5]) + 1) + 0.99 * 5;
    for (const grade of [2, 3, 4]) {
      const after = review(before, grade, TODAY);
      assert.ok(after.s >= 10 && after.s < 10.01, `grade ${grade}: ${after.s}`);
      assert.equal(after.sf, 8);
    }
    assert.ok(Math.abs(review(before, 3, TODAY).d - eased) < 1e-8, 'good only lets it drift towards easy');
    assert.ok(review(before, 2, TODAY).d > eased + 1 && review(before, 4, TODAY).d < eased - 1, 'harder after hard, easier after easy');
    assert.ok(review(before, 1, TODAY).d > review(before, 2, TODAY).d, 'hardest after again');
    // a day before the last rating (the clock was put back) is no time gone by either
    for (const grade of [1, 2, 3, 4]) {
      const { s, sf, d, lapses } = review(before, grade, TODAY);
      const back = review(before, grade, TODAY - 3);
      assert.deepEqual([back.s, back.sf, back.d, back.lapses, back.last], [s, sf, d, lapses, TODAY - 3]);
    }
  });

  test('again more than once in a sitting: each one counts, as in the reference, though only the first is a lapse', () => {
    // a card that is known well: five times good, each on its day
    let known = newSched();
    for (let i = 0, day = TODAY; i < 5; i++, day = known.due) known = review(known, 3, day);
    assert.deepEqual([known.s, known.sf, known.d], [245.15340928, 2160.06363735, 3.40066229]);
    /** It is forgotten on its day, that many times in the one sitting; then known again, that day and on every day
     *  it comes back: the memory after the forgetting, and the days from each coming back to the next. */
    function after(agains, times) {
      let x = known;
      let day = known.due;
      for (let i = 0; i < agains; i++) x = review(x, 1, day);
      const forgotten = [x.s, x.sf, x.d, x.lapses, x.reps];
      const days = [];
      for (let i = 0; i < times; i++) {
        x = review(x, 3, day);
        days.push(x.due - day);
        day = x.due;
      }
      return [forgotten, days];
    }
    // (these numbers, too, are the other implementation's: its ratings zero days after the last)
    assert.deepEqual(after(1, 8), [[19.96068949, 1.7738875, 8.71279799, 1, 6], [10, 22, 41, 75, 134, 237, 420, 745]]);
    assert.deepEqual(after(2, 8), [[3.65571482, 0.04415084, 9.77450826, 1, 7], [1, 1, 2, 4, 7, 11, 18, 30]]);
    assert.deepEqual(after(3, 8), [[1.06490562, 0.00178557, 9.87991348, 1, 8], [1, 1, 1, 1, 2, 4, 6, 11]]);
    assert.deepEqual(after(8, 11), [[0.01077309, 0.0001, 9.89153127, 1, 13], [1, 1, 1, 1, 1, 1, 1, 1, 2, 4, 7]]);
    // and a card that is new: again and then good, against again three times and then good
    const onDue = (agains) => {
      let x = newSched();
      for (let i = 0; i < agains; i++) x = review(x, 1, TODAY);
      const days = [];
      for (let i = 0, day = TODAY; i < 10; i++, day = x.due) {
        x = review(x, 3, day);
        days.push(x.due - day);
      }
      return days;
    };
    assert.deepEqual(onDue(1), [1, 1, 2, 6, 18, 49, 124, 306, 738, 1761]);
    assert.deepEqual(onDue(3), [1, 1, 1, 1, 1, 1, 1, 2, 3, 6]);
  });

  test('early and very late reviews', () => {
    const before = card({ s: 10, sf: 8, d: 5 }); // by itself due in 13 days
    assert.equal(Math.round(intervalOf(before)), 13);
    // the later a card is still known, the more that says: stability grows with the days gone by
    const gaps = [0, 1, 2, 13, 50, 400, 5000, 36500, 1e6, 1e9, 1e15];
    const after = gaps.map((gone) => review(before, 3, TODAY + gone));
    after.forEach((x, i) => {
      assert.ok(Number.isFinite(x.s) && x.s >= 10 && x.s <= 36500 && x.sf >= 8 && x.sf <= 36500, `${gaps[i]} days: ${x.s}, ${x.sf}`);
      assert.equal(x.d, after[0].d, 'how hard a card is does not depend on when it was known');
      assert.ok(i === 0 || (x.s >= after[i - 1].s && x.sf >= after[i - 1].sf), `${gaps[i]} days`);
      assert.ok(Number.isInteger(x.due) && x.due - x.last >= 1 && x.due - x.last <= 36500);
    });
    assert.ok(after[0].s < 10.01, 'the same day: next to nothing is learnt from knowing it');
    assert.ok(after[1].s > 12 && after[1].s < after[3].s - 5, 'a day after, long before it is due: something, but far less than on time');
    assert.ok(after[3].s > 20, 'on time: a good deal');
    // recall falls with the days, from all but certain, fast at first and then ever more slowly
    const recall = gaps.map((gone) => retrievability(before, TODAY + gone));
    recall.forEach((r, i) => assert.ok(r > 0 && r < 1 && (i === 0 || r < recall[i - 1]), `${gaps[i]} days: ${r}`));
    assert.ok(recall[0] > 0.9999 && recall[1] < 0.97 && recall[3] > 0.89 && recall.at(-1) < 0.1, recall.join(' '));
    // forgotten after a very long time counts less against a card than forgotten the day after
    assert.ok(review(before, 1, TODAY + 5000).d < review(before, 1, TODAY + 1).d);
    assert.ok(review(before, 1, TODAY + 5000).d > before.d);
  });

  test('due: the day recall has fallen to the retention wanted', () => {
    for (const mem of [{ s: 10, sf: 8, d: 5 }, { s: 0.9169, sf: 44.4442, d: 6.0504 }, { s: 300, sf: 2000, d: 2 }, { s: 3, sf: 0.5, d: 9 }]) {
      for (const retention of [0.7, 0.8, 0.9, 0.95]) {
        const x = card(mem);
        const days = intervalOf(x, { retention });
        // (a memory can be so strong that a hundred years, the longest there is, are not enough for that)
        if (days < 36499.99) assert.ok(Math.abs(retrievability(x, TODAY + days) - retention) <= 1e-3, `${JSON.stringify(mem)} at ${retention}`);
        else assert.ok(retrievability(x, TODAY + 36500) > retention);
        for (const grade of [2, 3, 4]) {
          const next = review(x, grade, TODAY + 3, { retention });
          const n = next.due - next.last;
          assert.equal(n, Math.max(1, Math.round(intervalOf(next, { retention }))));
          if (n > 1 && n < 36500) assert.ok(retrievability(next, next.due - 1) > retention && retention > retrievability(next, next.due + 1));
        }
      }
    }
  });

  test('settings: retention, the longest interval, the weights', () => {
    const x = replay([[0, 3], [5, 3], [18, 3]]).at(-1);
    const day = x.due;
    const days = (opts, grade = 3) => review(x, grade, day, opts).due - day;
    // nothing given is 0.9 and a hundred years
    assert.equal(days(), days({ retention: 0.9, maxInterval: 36500, w: DEFAULT_W }));
    for (const none of [{}, null, 0, 'opts', true, []]) assert.equal(days(none), days(), `settings: ${show(none)}`);
    // asking for more makes the days fewer
    const byRetention = [0.5, 0.7, 0.8, 0.9, 0.95, 0.99].map((retention) => days({ retention }));
    assert.deepEqual(byRetention, [...byRetention].sort((a, b) => b - a));
    assert.ok(byRetention[0] > byRetention.at(-1));
    // never longer than allowed, never sooner than tomorrow
    assert.ok(days() > 30);
    assert.equal(days({ maxInterval: 30 }), 30);
    assert.equal(days({ maxInterval: 30.9 }), 30);
    assert.equal(days({ maxInterval: 1 }), 1);
    assert.equal(days({ maxInterval: 0 }), 1);
    assert.equal(days({ maxInterval: -7 }), 1);
    assert.equal(days({ retention: 1 }), 1);
    assert.equal(days({ retention: 0.99999 }), 1);
    assert.equal(days({ retention: 0 }), 36500);
    assert.equal(days({ retention: 0, maxInterval: 365 }), 365);
    assert.equal(days({ retention: 0, maxInterval: 1e9 }), 36500);
    // a setting that is no number is not set
    for (const none of NOT_NUMBERS) {
      assert.equal(days({ retention: none }), days(), `retention ${show(none)}`);
      assert.equal(days({ retention: none, maxInterval: 30 }), 30);
      assert.equal(days({ maxInterval: none }), days(), `the longest interval ${show(none)}`);
      assert.equal(days({ retention: 0, maxInterval: none }), 36500);
    }
    // the retention is held within 0.0001 … 0.9999, as the reference holds it: to be seen only with weights by which a
    // memory fades that far within a hundred years
    const steep = DEFAULT_W.map((v, i) => (i === 23 || i === 24 ? 0.95 : v));
    const weak = card({ s: 0.0001, sf: 0.0001, d: 10 });
    const least = intervalOf(weak, { retention: 0.0001, w: steep });
    assert.ok(least > 0.1 && least < 1, `${least} days`);
    assert.ok(intervalOf(weak, { retention: 0.001, w: steep }) < least);
    for (const retention of [0.00005, 0, -1]) assert.equal(intervalOf(weak, { retention, w: steep }), least);
    for (const retention of [0.9999, 0.99995, 1, 2]) assert.equal(intervalOf(weak, { retention, w: steep }), 0);
    // again comes back the same day whatever is set
    assert.equal(days({ retention: 0.5, maxInterval: 9 }, 1), 0);
    // other weights are used, but only a whole set of them
    const w = DEFAULT_W.map((v, i) => (i === 2 ? 8 : v));
    assert.equal(review(newSched(), 3, day, { w }).s, 8);
    assert.notEqual(days({ w: DEFAULT_W.map((v, i) => (i === 9 ? 2 * v : v)) }), days());
    const bad = [[], DEFAULT_W.slice(0, 21), [...DEFAULT_W, 1], DEFAULT_W.map(() => NaN), w.map((v, i) => (i === 33 ? 'x' : v)), w.map((v, i) => (i === 0 ? Infinity : v)), 'weights', 7, {}, { ...w, length: 34 }, new DataView(new ArrayBuffer(34 * 8)), BigInt64Array.from(w, () => 1n)];
    for (const given of bad) {
      assert.equal(days({ w: given }), days());
      assert.equal(review(newSched(), 3, day, { w: given }).s, DEFAULT_W[2]);
    }
    assert.equal(intervalOf(x, { retention: 1 }), 0);
    assert.equal(retrievability(x, day, { w: [] }), retrievability(x, day));
  });

  test('numbers that come as text are those numbers', () => {
    const x = replay([[0, 3], [5, 3], [18, 3]]).at(-1);
    const day = x.due;
    const days = (opts, grade = 3) => review(x, grade, day, opts).due - day;
    // a day
    for (const grade of [1, 2, 3, 4]) assert.deepEqual(review(x, grade, String(day + 7)), review(x, grade, day + 7));
    assert.equal(review(x, 3, '19000').last, 19000);
    assert.deepEqual(preview(x, String(day)), preview(x, day));
    assert.equal(retrievability(x, ` ${day + 30} `), retrievability(x, day + 30));
    assert.deepEqual([String(day - 1), String(day), String(day + 1)].map((on) => isDue(x, on)), [false, true, true]);
    // … days are told apart as numbers, not letter by letter: 9 comes before 10
    assert.equal(isDue({ due: '9' }, '10'), true);
    assert.equal(isDue({ due: '10' }, '9'), false);
    assert.equal(isDue({ due: 10 }, '9'), false);
    assert.equal(isDue({ due: '9' }, 10), true);
    // a setting (what a form field holds)
    for (const retention of [0.5, 0.8, 0.95]) assert.equal(days({ retention: String(retention) }), days({ retention }));
    assert.notEqual(days({ retention: '0.8' }), days());
    assert.ok(days() > 10);
    assert.equal(days({ maxInterval: '10' }), 10);
    assert.equal(days({ maxInterval: ' 10.9 ' }), 10);
    assert.equal(days({ retention: '0.95', maxInterval: '1e9' }), days({ retention: 0.95 }));
    // weights: as text, or in an array of another kind
    const w = DEFAULT_W.map((v, i) => (i === 2 ? 8 : i === 9 ? 2 * v : v));
    assert.notEqual(days({ w }), days());
    for (const given of [w.map(String), Float64Array.from(w)]) {
      assert.equal(review(newSched(), 3, day, { w: given }).s, 8);
      for (const grade of [1, 2, 3, 4]) assert.deepEqual(review(x, grade, day, { w: given }), review(x, grade, day, { w }));
      assert.equal(retrievability(x, day, { w: given }), retrievability(x, day, { w }));
      assert.equal(intervalOf(x, { w: given }), intervalOf(x, { w }));
    }
    assert.equal(review(newSched(), 3, day, { w: Float32Array.from(w) }).s, 8);
    // what a schedule holds
    const text = Object.fromEntries(Object.entries(x).map(([key, value]) => [key, String(value)]));
    assert.equal(text.s, String(x.s));
    for (const grade of [1, 2, 3, 4]) assert.deepEqual(review(text, grade, day), review(x, grade, day));
    assert.deepEqual(preview(text, day), preview(x, day));
    assert.equal(retrievability(text, day), retrievability(x, day));
    assert.equal(intervalOf(text), intervalOf(x));
    assert.deepEqual([isDue(text, day - 1), isDue(text, day)], [false, true]);
    // … and whatever came as text, what comes back is numbers
    const back = review(text, '3', String(day), { retention: '0.8', maxInterval: '99', w: w.map(String) });
    assert.deepEqual(back, review(x, 3, day, { retention: 0.8, maxInterval: 99, w }));
    for (const [key, value] of Object.entries(back)) assert.equal(typeof value, 'number', key);
  });

  test('a schedule of six fields, with no fast trace: taken for a memory whose fast trace is four fifths of the slow one', () => {
    const six = { s: 10, d: 5, reps: 3, lapses: 1, last: TODAY - 12, due: TODAY };
    const seven = { ...six, sf: 8 };
    for (const grade of [1, 2, 3, 4]) assert.deepEqual(review(six, grade, TODAY), review(seven, grade, TODAY));
    assert.deepEqual(Object.keys(review(six, 3, TODAY)), ['s', 'sf', 'd', 'reps', 'lapses', 'last', 'due']);
    assert.equal(retrievability(six, TODAY), retrievability(seven, TODAY));
    assert.equal(intervalOf(six), intervalOf(seven));
    assert.deepEqual(preview(six, TODAY), preview(seven, TODAY));
    for (const sf of [0, -3, NaN, null, 'x', '', true]) assert.deepEqual(review({ ...six, sf }, 3, TODAY), review(seven, 3, TODAY), `a fast trace of ${show(sf)}`);
    // and a card never rated needs none
    assert.deepEqual(review({ s: 0, d: 0, reps: 0, lapses: 0, last: null, due: null }, 3, TODAY), review(newSched(), 3, TODAY));
    assert.deepEqual(preview({ s: 0, d: 0, reps: 0, lapses: 0, last: null, due: null }, TODAY), preview(newSched(), TODAY));
  });

  test('… but a schedule is to be stored whole: without its fast trace every later interval comes out different', () => {
    assert.deepEqual(Object.keys(newSched()), ['s', 'sf', 'd', 'reps', 'lapses', 'last', 'due']);
    /** Good on each day a card is due, six times; between the ratings the schedule is put away and fetched again. */
    function intervals(store) {
      let x = newSched();
      const days = [];
      for (let i = 0, day = TODAY; i < 6; i++, day = x.due) {
        x = store(review(x, 3, day));
        days.push(x.due - day);
      }
      return days;
    }
    assert.deepEqual(intervals((x) => x), [5, 27, 94, 298, 900, 2652]);
    assert.deepEqual(intervals(copy), [5, 27, 94, 298, 900, 2652]);
    assert.deepEqual(intervals(({ sf, ...six }) => six), [5, 27, 96, 310, 945, 2798]);
    // one memory (the last of the reference progression), with its fast trace and without
    const whole = card({ s: 25.98571329, sf: 700.55885595, d: 5.87754952 });
    const { sf, ...six } = whole;
    assert.equal(sf, 700.55885595);
    assert.equal(intervalOf(whole).toFixed(4), '40.6433');
    assert.equal(intervalOf(six).toFixed(4), '36.0153');
  });

  test('preview: what each grade would give, as review gives it', () => {
    assert.deepEqual(preview(newSched(), TODAY), { 1: 0, 2: 1, 3: 5, 4: 54 });
    const history = [[0, 3], [0, 1], [0, 3], [1, 3], [4, 2], [9, 3], [30, 4], [200, 1], [0, 3], [2, 3], [9, 3], [800, 3]];
    for (const opts of [undefined, { retention: 0.8 }, { retention: 0.95, maxInterval: 40 }, { maxInterval: 1 }]) {
      for (const x of [newSched(), ...replay(history, opts)]) {
        for (const ahead of [0, 1, 6, 400]) {
          const day = (x.last ?? TODAY) + ahead;
          const shown = preview(x, day, opts);
          assert.deepEqual(Object.keys(shown), ['1', '2', '3', '4']);
          for (const grade of [1, 2, 3, 4]) assert.equal(shown[grade], review(x, grade, day, opts).due - day);
          assert.equal(shown[1], 0);
          assert.ok(1 <= shown[2] && shown[2] <= shown[3] && shown[3] <= shown[4], JSON.stringify(shown));
        }
      }
    }
  });

  test('isDue', () => {
    const x = review(newSched(), 3, TODAY);
    assert.equal(x.due, TODAY + 5);
    assert.deepEqual([TODAY, TODAY + 4, TODAY + 5, TODAY + 6, TODAY + 500].map((day) => isDue(x, day)), [false, false, true, true, true]);
    assert.equal(isDue(review(newSched(), 1, TODAY), TODAY), true);
    assert.equal(isDue(newSched(), TODAY + 1e6), false);
    // what has no day to ask on is never due
    for (const due of [null, undefined, NaN, 'x', '', {}, true]) assert.equal(isDue({ ...x, due }, TODAY + 1e6), false, `due on ${show(due)}`);
    assert.equal(isDue({}, TODAY + 1e6), false);
  });

  test('where no day is given it is today: by the clock, either side of 04:00', (t) => {
    const setClock = clock(t);
    const x = review(review(newSched(), 3, JUNE_15 - 40), 3, JUNE_15 - 30);
    for (const [now, today] of [[june15(3, 59, 59, 999), JUNE_15 - 1], [june15(4), JUNE_15], [june15(23, 59, 59, 999), JUNE_15]]) {
      setClock(now);
      const rated = review(x, 3);
      assert.deepEqual(rated, review(x, 3, today));
      assert.equal(rated.last, today);
      assert.notDeepEqual(rated, review(x, 3, today + 1));
      assert.deepEqual([review(x, 1).last, review(x, 1).due], [today, today]);
      assert.deepEqual(review(newSched(), 4), review(newSched(), 4, today));
      assert.deepEqual(preview(x), preview(x, today));
      assert.equal(retrievability(x), retrievability(x, today));
      assert.notEqual(retrievability(x), retrievability(x, today + 1));
      // due up to today, not yet tomorrow
      assert.deepEqual([today - 1, today, today + 1].map((due) => isDue({ ...x, due })), [true, true, false]);
      // settings can be given without a day
      assert.equal(review(x, 3, undefined, { maxInterval: 3 }).due, today + 3);
      assert.deepEqual(preview(x, undefined, { maxInterval: 3 }), preview(x, today, { maxInterval: 3 }));
      // and what is no number is no day: nothing of it gets into a schedule
      for (const none of NOT_NUMBERS) {
        assert.deepEqual(review(x, 3, none), rated, `day ${show(none)}`);
        assert.deepEqual(review(x, 1, none), review(x, 1, today), `day ${show(none)}`);
        assert.deepEqual(preview(x, none), preview(x, today), `day ${show(none)}`);
        assert.equal(retrievability(x, none), retrievability(x, today), `day ${show(none)}`);
        assert.deepEqual([today, today + 1].map((due) => isDue({ ...x, due }, none)), [true, false], `day ${show(none)}`);
      }
    }
  });

  test('nothing handed in is changed, and what comes back is new', () => {
    const opts = frozen({ retention: 0.85, maxInterval: 400, w: [...DEFAULT_W] });
    for (const x of [newSched(), ...replay([[0, 3], [5, 1], [0, 3], [3, 2], [20, 4]])]) {
      const sched = frozen(copy(x));
      for (const grade of [1, 2, 3, 4, 'none']) {
        const next = review(sched, grade, TODAY + 60, opts);
        assert.notEqual(next, sched);
        assert.deepEqual(Object.keys(next), ['s', 'sf', 'd', 'reps', 'lapses', 'last', 'due']);
      }
      preview(sched, TODAY + 60, opts);
      retrievability(sched, TODAY + 60, opts);
      intervalOf(sched, opts);
      isDue(sched, TODAY + 60);
      assert.deepEqual(sched, x);
    }
    assert.deepEqual(opts, { retention: 0.85, maxInterval: 400, w: [...DEFAULT_W] });
    assert.throws(() => DEFAULT_W.push(1), TypeError);
    // (… nor is it changed where it could be: not frozen, and odd)
    for (const given of [newSched(), { s: 10, d: 5, last: TODAY }, { s: NaN, sf: -1, d: 99, reps: '2', lapses: null, last: TODAY + 5, due: undefined, more: [1] }]) {
      const loose = { ...given };
      const how = { retention: 2, maxInterval: -1, w: [1, 2, 3], more: {} };
      for (const grade of [1, 3, 'none']) review(loose, grade, TODAY, how);
      preview(loose, TODAY, how);
      retrievability(loose, TODAY, how);
      intervalOf(loose, how);
      isDue(loose, TODAY);
      assert.deepEqual(loose, given);
      assert.deepEqual(how, { retention: 2, maxInterval: -1, w: [1, 2, 3], more: {} });
    }
    // weights that come as text or in an array of another kind stay what they were
    const text = frozen(DEFAULT_W.map(String));
    const floats = Float64Array.from(DEFAULT_W);
    review(newSched(), 3, TODAY, { w: text });
    review(newSched(), 3, TODAY, { w: floats });
    assert.deepEqual(text, DEFAULT_W.map(String));
    assert.deepEqual([...floats], [...DEFAULT_W]);
    // the same in gives the same out
    const x = replay([[0, 3], [5, 3]]).at(-1);
    assert.deepEqual(review(x, 3, TODAY + 30), review(x, 3, TODAY + 30));
  });

  test('a schedule goes through JSON whole', () => {
    const history = [[0, 1], [0, 3], [1, 3], [3, 2], [8, 4], [40, 1], [0, 3], [2, 3]];
    let kept = copy(newSched());
    assert.deepEqual(kept, newSched());
    let day = TODAY;
    replay(history).forEach((x, i) => {
      assert.deepEqual(copy(x), x);
      for (const v of Object.values(x)) assert.ok(Number.isFinite(v));
      // … and a card that is stored after every rating fares as one that never left memory
      day += history[i][0];
      kept = copy(review(kept, history[i][1], day));
      assert.deepEqual(kept, x);
    });
  });

  test('whatever comes in, what comes out is finite and within bounds', () => {
    // a little generator of its own, so that a failure can be had again
    let seed = 20261224;
    const rnd = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const pick = (list) => list[Math.floor(rnd() * list.length)];
    const sound = (x, day, cap, grade, what) => {
      for (const k of ['s', 'sf']) assert.ok(x[k] >= 0.0001 && x[k] <= 36500, `${what}: ${k} ${x[k]}`);
      assert.ok(x.d >= 1 && x.d <= 10, `${what}: d ${x.d}`);
      assert.ok(Number.isInteger(x.reps) && Number.isInteger(x.lapses) && x.lapses >= 0 && x.reps >= 1, `${what}: counts`);
      assert.equal(x.last, day, what);
      assert.ok(Number.isInteger(x.due), `${what}: due ${x.due}`);
      if (grade === 1) assert.equal(x.due, day, what);
      else assert.ok(x.due - day >= 1 && x.due - day <= cap, `${what}: due in ${x.due - day}, at most ${cap}`);
    };

    // any history: any grades, at once or ages later or with the clock put back, under any settings
    for (let run = 0; run < 300; run++) {
      const opts = { retention: pick([0.5, 0.75, 0.9, 0.97, 0.999]), maxInterval: pick([1, 7, 365, 36500]) };
      let x = newSched();
      let day = TODAY;
      for (let i = 0; i < 40; i++) {
        day += pick([0, 0, 0, 1, 1, 2, 5, 30, 365, 36500, 1e7, -3, Math.floor(rnd() * 100)]);
        const grade = pick([1, 2, 3, 4]);
        const next = review(x, grade, day, opts);
        sound(next, day, opts.maxInterval, grade, `run ${run}, rating ${i + 1}`);
        assert.equal(next.reps, x.reps + 1);
        assert.ok(next.lapses === x.lapses || next.lapses === x.lapses + 1);
        const r = retrievability(next, day + pick([0, 1, 10, 1e5]));
        assert.ok(r > 0 && r < 1, `recall ${r}`);
        x = next;
      }
    }

    // any state, also one no rating could have left behind
    const odd = [0, -1, 1e-9, 0.0001, 1, 36500, 1e300, -1e300, Infinity, -Infinity, NaN, undefined, null, '7', 'x', {}, [], true, 7n];
    for (let run = 0; run < 3000; run++) {
      const x = { s: pick(odd), sf: pick(odd), d: pick(odd), reps: pick(odd), lapses: pick(odd), last: pick([TODAY, TODAY - 9, TODAY + 9, 0, String(TODAY - 9)]), due: pick(odd) };
      if (rnd() < 0.2) delete x.sf;
      const grade = pick([1, 2, 3, 4]);
      const next = review(x, grade, TODAY);
      sound(next, TODAY, 36500, grade, `from ${show(x.s)}, ${show(x.sf)}, ${show(x.d)}, ${show(x.reps)}, ${show(x.lapses)}`);
      const r = retrievability(x, TODAY + 5);
      assert.ok(r > 0 && r < 1);
      assert.ok(intervalOf(x) >= 0 && intervalOf(x) <= 36500);
      for (const n of Object.values(preview(x, TODAY))) assert.ok(Number.isInteger(n) && n >= 0 && n <= 36500);
      assert.equal(typeof isDue(x, TODAY), 'boolean');
    }
    // a stored value beyond the bounds is held at the bound it is beyond; one that is no number, at the lower
    const held = [
      [[1e300, Infinity, 99], [36500, 36500, 10]],
      [['1e999', 36500, Infinity], [36500, 36500, 10]],
      [[10, Infinity, 5], [10, 36500, 5]],
      [[10, 1e300, 5], [10, 36500, 5]],
      [[10, 1e-9, 5], [10, 0.0001, 5]],
      [[-Infinity, 1e-9, -5], [0.0001, 0.0001, 1]],
      [[NaN, 0.0001, 'hard'], [0.0001, 0.0001, 1]],
    ];
    for (const [[s, sf, d], [s2, sf2, d2]] of held) {
      const far = { s, sf, d, reps: 1, lapses: 0, last: TODAY, due: TODAY };
      const within = { ...far, s: s2, sf: sf2, d: d2 };
      for (const day of [TODAY, TODAY + 3]) {
        for (const grade of [1, 2, 3, 4]) assert.deepEqual(review(far, grade, day), review(within, grade, day), `${show(s)}, ${show(sf)}, ${show(d)}: grade ${grade}`);
        assert.equal(retrievability(far, day), retrievability(within, day), `${show(s)}, ${show(sf)}, ${show(d)}: recall`);
      }
      assert.equal(intervalOf(far), intervalOf(within), `${show(s)}, ${show(sf)}, ${show(d)}: interval`);
    }

    // any weights, as long as there are 34 numbers
    for (let run = 0; run < 2000; run++) {
      const w = DEFAULT_W.map((v) => pick([v, v, v, 0, -v, 100 * v, 1e-9, 1e300, -1e300, rnd(), 20 * rnd() - 10]));
      let sched = newSched();
      for (const [gone, grade] of [[0, pick([1, 2, 3, 4])], [pick([0, 1, 50]), pick([1, 2, 3, 4])], [pick([0, 3, 1e6]), pick([1, 2, 3, 4])]]) {
        const day = (sched.last ?? TODAY) + gone;
        sched = review(sched, grade, day, { w });
        sound(sched, day, 36500, grade, `weights ${JSON.stringify(w)}`);
        const r = retrievability(sched, day + 1, { w });
        assert.ok(r >= 0 && r <= 1, `recall ${r}`);
        const n = intervalOf(sched, { w });
        assert.ok(n >= 0 && n <= 36500, `interval ${n}`);
      }
    }
  });
});

// ------------------------------------------------------------------ chapters
describe('chapters', () => {
  test('the ladder', () => {
    assert.deepEqual(LADDER, [2, 7, 21]);
    assert.ok(Object.isFrozen(LADDER));
  });

  test('a chapter read today is asked for in two days', () => {
    assert.deepEqual(startRecall(100), { t0: 100, step: 0, due: 102, done: false });
    assert.deepEqual(startRecall(TODAY), { t0: TODAY, step: 0, due: TODAY + 2, done: false });
    const s = startRecall(100);
    assert.deepEqual([101, 102, 103].map((day) => isDue(s, day)), [false, true, true]);
  });

  test('where no day is given it is today: by the clock, either side of 04:00', (t) => {
    const setClock = clock(t);
    const state = { t0: 100, step: 0, due: 102, done: false };
    for (const [now, today] of [[june15(3, 59, 59, 999), JUNE_15 - 1], [june15(4), JUNE_15]]) {
      setClock(now);
      assert.deepEqual(startRecall(), { t0: today, step: 0, due: today + 2, done: false });
      assert.deepEqual(recallResult(state, 'got'), { t0: 100, step: 1, due: today + 2, done: false });
      assert.deepEqual(recallResult(state, 'part'), { t0: 100, step: 0, due: today + 2, done: false });
      assert.deepEqual(recallResult(state, 'lost'), { t0: today, step: 0, due: today + 2, done: false });
      assert.deepEqual([today - 1, today, today + 1].map((due) => isDue({ ...state, due })), [true, true, false]);
      // and what is no number is no day
      for (const none of NOT_NUMBERS) {
        assert.deepEqual(startRecall(none), startRecall(today), `day ${show(none)}`);
        for (const answer of ['got', 'part', 'lost']) assert.deepEqual(recallResult(state, answer, none), recallResult(state, answer, today), `${answer}, day ${show(none)}`);
        assert.deepEqual([today, today + 1].map((due) => isDue({ ...state, due }, none)), [true, false], `day ${show(none)}`);
      }
    }
  });

  test("'got': up a rung, counted from the day it was read", () => {
    // on the day it is due
    assert.deepEqual(recallResult(startRecall(100), 'got', 102), { t0: 100, step: 1, due: 107, done: false });
    assert.deepEqual(recallResult({ t0: 100, step: 1, due: 107, done: false }, 'got', 107), { t0: 100, step: 2, due: 121, done: false });
    // ahead of time: the rung stays where it is counted from
    assert.deepEqual(recallResult(startRecall(100), 'got', 100), { t0: 100, step: 1, due: 107, done: false });
    assert.deepEqual(recallResult(startRecall(100), 'got', 101), { t0: 100, step: 1, due: 107, done: false });
    // … nor does it matter when it was to be asked: only when it was read, and today
    assert.deepEqual(recallResult({ t0: 100, step: 0, due: 150, done: false }, 'got', 140), { t0: 100, step: 1, due: 142, done: false });
    assert.deepEqual(recallResult({ t0: 100, step: 0, due: 150, done: false }, 'got', 103), { t0: 100, step: 1, due: 107, done: false });
  });

  test("'got', but late: never sooner than two days on", () => {
    assert.deepEqual(recallResult(startRecall(100), 'got', 105), { t0: 100, step: 1, due: 107, done: false }); // 107 = 105 + 2
    assert.deepEqual(recallResult(startRecall(100), 'got', 106), { t0: 100, step: 1, due: 108, done: false });
    assert.deepEqual(recallResult(startRecall(100), 'got', 150), { t0: 100, step: 1, due: 152, done: false });
    assert.deepEqual(recallResult({ t0: 100, step: 1, due: 107, done: false }, 'got', 119), { t0: 100, step: 2, due: 121, done: false });
    assert.deepEqual(recallResult({ t0: 100, step: 1, due: 107, done: false }, 'got', 120), { t0: 100, step: 2, due: 122, done: false });
  });

  test("'got' on the last rung: done", () => {
    const last = { t0: 100, step: 2, due: 121, done: false };
    assert.deepEqual(recallResult(last, 'got', 121), { t0: 100, step: 3, due: null, done: true });
    assert.deepEqual(recallResult(last, 'got', 400), { t0: 100, step: 3, due: null, done: true });
    assert.equal(isDue(recallResult(last, 'got', 121), 1e9), false);
  });

  test("'part': the same rung, in two days", () => {
    for (const step of [0, 1, 2]) {
      const state = { t0: 100, step, due: 100 + LADDER[step], done: false };
      for (const day of [state.due - 1, state.due, state.due + 30]) {
        assert.deepEqual(recallResult(state, 'part', day), { t0: 100, step, due: day + 2, done: false });
      }
    }
    // … and got after that: the rung is still counted from the reading, unless that is too soon by now
    const again = recallResult(startRecall(100), 'part', 102);
    assert.deepEqual(again, { t0: 100, step: 0, due: 104, done: false });
    assert.deepEqual(recallResult(again, 'got', 104), { t0: 100, step: 1, due: 107, done: false });
    assert.deepEqual(recallResult(recallResult(again, 'part', 104), 'got', 106), { t0: 100, step: 1, due: 108, done: false });
  });

  test("'lost': the ladder begins anew, as if read today", () => {
    for (const step of [0, 1, 2]) {
      const state = { t0: 100, step, due: 100 + LADDER[step], done: false };
      for (const day of [state.due - 1, state.due, state.due + 30]) {
        assert.deepEqual(recallResult(state, 'lost', day), startRecall(day));
        assert.deepEqual(recallResult(state, 'lost', day), { t0: day, step: 0, due: day + 2, done: false });
      }
    }
    // from there the rungs are counted from the new day
    const anew = recallResult({ t0: 100, step: 2, due: 121, done: false }, 'lost', 121);
    assert.deepEqual(recallResult(anew, 'got', 123), { t0: 121, step: 1, due: 128, done: false });
  });

  test('what is done stays done, and comes back as a copy', () => {
    const done = frozen({ t0: 100, step: 3, due: null, done: true });
    for (const grade of ['got', 'part', 'lost']) {
      const same = recallResult(done, grade, 500);
      assert.deepEqual(same, { t0: 100, step: 3, due: null, done: true });
      assert.notEqual(same, done);
    }
  });

  test('up the whole ladder: 2, 7 and 21 days after reading', () => {
    let state = startRecall(TODAY);
    const asked = [];
    while (!state.done) {
      asked.push(state.due - TODAY);
      state = recallResult(state, 'got', state.due);
    }
    assert.deepEqual(asked, [2, 7, 21]);
    assert.deepEqual(state, { t0: TODAY, step: 3, due: null, done: true });
    // a harder way up: partly, lost, and late
    const way = [['part', 2], ['got', 4], ['lost', 7], ['got', 9], ['part', 14], ['got', 16], ['got', 40]];
    const states = [];
    state = startRecall(0);
    for (const [grade, day] of way) {
      assert.ok(isDue(state, day));
      state = recallResult(state, grade, day);
      states.push([state.t0, state.step, state.due, state.done]);
    }
    assert.deepEqual(states, [[0, 0, 4, false], [0, 1, 7, false], [7, 0, 9, false], [7, 1, 14, false], [7, 1, 16, false], [7, 2, 28, false], [7, 3, null, true]]);
  });

  test('no recall at all is one that begins on the day it is answered', () => {
    for (const none of [undefined, null, {}, 0, 'x', true, 7n, Symbol('recall')]) {
      assert.deepEqual(recallResult(none, 'got', 100), { t0: 100, step: 1, due: 107, done: false }, show(none));
      assert.deepEqual(recallResult(none, 'part', 100), { t0: 100, step: 0, due: 102, done: false }, show(none));
      assert.deepEqual(recallResult(none, 'lost', 100), { t0: 100, step: 0, due: 102, done: false }, show(none));
      for (const answer of ['got', 'part', 'lost']) assert.deepEqual(recallResult(none, answer, 100), recallResult(startRecall(100), answer, 100));
      // an answer that is none, to no recall, leaves nothing; and nothing is never due
      assert.deepEqual(recallResult(none, 'good', 100), {});
      assert.equal(isDue(none, 1e9), false);
    }
    // … and it is not done by one answer
    assert.equal(recallResult({}, 'got', 100).done, false);
    assert.equal(isDue(recallResult(undefined, 'got', 100), 107), true);
  });

  test('a recall with a part missing, or with one that is no number; and one whose numbers come as text', () => {
    // no day it was read on: the day it is answered
    for (const t0 of NOT_NUMBERS) {
      assert.deepEqual(recallResult({ t0, step: 1, due: 107, done: false }, 'got', 150), { t0: 150, step: 2, due: 171, done: false }, `read on ${show(t0)}`);
      assert.deepEqual(recallResult({ t0, step: 1, due: 107, done: false }, 'part', 150), { t0: 150, step: 1, due: 152, done: false }, `read on ${show(t0)}`);
    }
    assert.deepEqual(recallResult({ step: 0, due: 102, done: false }, 'got', 150), { t0: 150, step: 1, due: 157, done: false });
    // no rung: the first; a rung there is none of: the nearest there is
    assert.deepEqual(recallResult({ t0: 100, due: 102, done: false }, 'got', 102), { t0: 100, due: 107, done: false, step: 1 });
    for (const [step, taken] of [[undefined, 0], [null, 0], [NaN, 0], ['x', 0], [true, 0], [-5, 0], [-0.5, 0], [0.9, 0], [1.7, 1], [2.9, 2], [3, 2], [9, 2], [Infinity, 2], [-Infinity, 0], ['1', 1], [' 2 ', 2]]) {
      const state = { t0: 100, step, due: 102, done: false };
      const sound = { t0: 100, step: taken, due: 102, done: false };
      assert.deepEqual(recallResult(state, 'part', 110), { t0: 100, step: taken, due: 112, done: false }, `rung ${show(step)}`);
      assert.deepEqual(recallResult(state, 'got', 110), recallResult(sound, 'got', 110), `rung ${show(step)}`);
      assert.deepEqual(recallResult(state, 'lost', 110), startRecall(110), `rung ${show(step)}`);
    }
    // text
    const text = { t0: '100', step: '0', due: '102', done: false };
    assert.deepEqual(recallResult(text, 'got', '102'), { t0: 100, step: 1, due: 107, done: false });
    assert.deepEqual(recallResult(text, 'got', '110'), { t0: 100, step: 1, due: 112, done: false });
    assert.deepEqual(recallResult(text, 'part', '110'), { t0: 100, step: 0, due: 112, done: false });
    assert.deepEqual(recallResult(text, 'lost', '110'), { t0: 110, step: 0, due: 112, done: false });
    assert.deepEqual(recallResult({ t0: '100', step: '2', due: '121', done: false }, 'got', '121'), { t0: 100, step: 3, due: null, done: true });
    assert.deepEqual(startRecall('100'), { t0: 100, step: 0, due: 102, done: false });
    assert.deepEqual(['101', '102', '103'].map((day) => isDue(text, day)), [false, true, true]);
    // whatever else a recall holds stays with it, whatever the answer
    const mine = { t0: 100, step: 0, due: 102, done: false, chapter: 'ch-4' };
    assert.deepEqual(recallResult(mine, 'got', 102), { t0: 100, step: 1, due: 107, done: false, chapter: 'ch-4' });
    assert.deepEqual(recallResult(mine, 'part', 102), { t0: 100, step: 0, due: 104, done: false, chapter: 'ch-4' });
    assert.deepEqual(recallResult(mine, 'lost', 102), { t0: 102, step: 0, due: 104, done: false, chapter: 'ch-4' });
    assert.deepEqual(recallResult({ ...mine, step: 2 }, 'got', 121), { t0: 100, step: 3, due: null, done: true, chapter: 'ch-4' });
    assert.deepEqual(recallResult({ ...mine, step: 3, due: null, done: true }, 'lost', 500), { t0: 100, step: 3, due: null, done: true, chapter: 'ch-4' });
    assert.deepEqual(recallResult(mine, 'none', 102), mine);
  });

  test('nothing handed in is changed; a state goes through JSON whole; a grade that is none changes nothing', () => {
    for (const state of [startRecall(100), { t0: 100, step: 1, due: 107, done: false }, { t0: 100, step: 2, due: 121, done: false }, { t0: 100, step: 3, due: null, done: true }]) {
      const given = frozen(copy(state));
      for (const grade of ['got', 'part', 'lost']) {
        const next = recallResult(given, grade, 130);
        assert.notEqual(next, given);
        assert.deepEqual(copy(next), next);
        assert.deepEqual(Object.keys(next), ['t0', 'step', 'due', 'done']);
        assert.deepEqual(recallResult(copy(given), grade, 130), next);
      }
      for (const grade of ['good', '', 3, undefined, null, 'GOT', ['got']]) {
        assert.deepEqual(recallResult(given, grade, 130), state);
        assert.notEqual(recallResult(given, grade, 130), given);
      }
      assert.deepEqual(given, state);
    }
    // (… nor a state that could be changed, and is odd)
    const odd = { t0: '100', step: 7, due: 'soon', done: 0, more: [1] };
    for (const grade of ['got', 'part', 'lost', 'none']) recallResult(odd, grade, 130);
    assert.deepEqual(odd, { t0: '100', step: 7, due: 'soon', done: 0, more: [1] });
    assert.throws(() => LADDER.push(60), TypeError);
  });
});
