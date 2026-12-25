// What js/study/say.js promises, put to the test: every way it writes a time, a day and a count of pages, and the two
// conversions between a day and the value of a date field, also where and when the clocks change.
//
//   node --test "tests/study/*.test.mjs"
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as say from '../../js/study/say.js';
import { dayOf } from '../../js/study/schedule.js';

const DAY = 86400000;
/** The day number of a calendar date, 'YYYY-MM-DD'. */
const D = (iso) => Date.parse(`${iso}T00:00:00Z`) / DAY;
const TODAY = D('2026-12-24'); // a Thursday

describe('times', () => {
  test('minutes with a prime; from an hour on, hours and minutes', () => {
    const cases = [[0, '0 min'], [29, '0 min'], [30, '1 min'], [89, '1 min'], [90, '2 min'], [1500, '25 min'], [3540, '59 min'], [3569, '59 min'], [3570, '1 h'], [3600, '1 h'], [3660, '1 h 1 min'], [7140, '1 h 59 min'], [31800, '8 h 50 min'], [86400, '24 h'], [359999, '100 h']];
    for (const [secs, text] of cases) assert.equal(say.time(secs), text, `time(${secs})`);
  });

  test('what is no time is no minutes', () => {
    for (const x of [-5, NaN, undefined, null, 'x']) assert.equal(say.time(x), '0 min');
  });

  test('about: to the minute, to five minutes, to ten, to the hour', () => {
    const cases = [[0, ''], [-60, ''], [NaN, ''], [1, 'about 1 min'], [20, 'about 1 min'], [400, 'about 7 min'], [580, 'about 10 min'], [590, 'about 10 min'], [720, 'about 10 min'], [780, 'about 15 min'], [1500, 'about 25 min'], [3450, 'about 1 h'], [3500, 'about 1 h'], [3900, 'about 1 h 10 min'], [5000, 'about 1 h 20 min'], [31620, 'about 8 h 50 min'], [31800, 'about 8 h 50 min'], [35900, 'about 10 h'], [36100, 'about 10 h'], [37700, 'about 10 h'], [37900, 'about 11 h'], [200000, 'about 56 h']];
    for (const [secs, text] of cases) assert.equal(say.about(secs), text, `about(${secs})`);
  });

  test('spoken: the same in words', () => {
    const cases = [[0, '0 minutes'], [60, '1 minute'], [1500, '25 minutes'], [3600, '1 hour'], [3660, '1 hour 1 minute'], [7200, '2 hours'], [31800, '8 hours 50 minutes']];
    for (const [secs, text] of cases) assert.equal(say.spoken(secs), text, `spoken(${secs})`);
  });
});

describe('lengths in days', () => {
  test('span: days below two weeks, weeks below eight, months below two years, then years', () => {
    const cases = [[0, '0 days'], [1, '1 day'], [5, '5 days'], [13, '13 days'], [14, '2 weeks'], [17, '2 weeks'], [18, '3 weeks'], [21, '3 weeks'], [54, '8 weeks'], [55, '8 weeks'],
      [56, '2 months'], [76, '2 months'], [77, '3 months'], [100, '3 months'], [350, '11 months'], [351, '1 year'], [365, '1 year'], [380, '1 year'], [381, '13 months'], [548, '18 months'],
      [729, '2 years'], [730, '2 years'], [1000, '3 years'], [36500, '100 years']];
    for (const [n, text] of cases) assert.equal(say.span(n), text, `span(${n})`);
  });

  test('what is no length is nothing; less than none is none', () => {
    assert.equal(say.span(NaN), '');
    assert.equal(say.span(undefined), '');
    assert.equal(say.span(-3), '0 days');
    assert.equal(say.span(4.4), '4 days');
  });

  test('gap: a day by how far off it is', () => {
    const cases = [[0, 'today'], [1, 'tomorrow'], [-1, 'yesterday'], [2, 'in 2 days'], [5, 'in 5 days'], [-2, '2 days ago'], [-7, '7 days ago'], [21, 'in 3 weeks'], [-60, '2 months ago'], [365, 'in 1 year'], [-800, '2 years ago']];
    for (const [n, text] of cases) assert.equal(say.gap(n), text, `gap(${n})`);
    assert.equal(say.gap(NaN), '');
    assert.equal(say.gap(null), '');
  });

  test('dueSay: when a rated card comes', () => {
    const cases = [[-400, '400 days late'], [-12, '12 days late'], [-1, '1 day late'], [0, 'due today'], [1, 'tomorrow'], [2, 'in 2 days'], [5, 'in 5 days'], [13, 'in 13 days'], [14, 'in 2 weeks'], [54, 'in 8 weeks'], [100, 'in 3 months'], [365, 'in 1 year']];
    for (const [n, text] of cases) assert.equal(say.dueSay(n), text, `dueSay(${n})`);
    assert.equal(say.dueSay(0.4), 'due today');
    for (const x of [NaN, undefined, null, Infinity]) assert.equal(say.dueSay(x), '');
  });
});

describe('days', () => {
  test('when: today, tomorrow, yesterday; the weekday for the five days after tomorrow; else the date', () => {
    const cases = [[-2, '22 Dec'], [-1, 'yesterday'], [0, 'today'], [1, 'tomorrow'], [2, 'Saturday'], [3, 'Sunday'], [4, 'Monday'], [5, 'Tuesday'], [6, 'Wednesday'], [7, '31 Dec'], [8, '1 Jan'], [40, '2 Feb']];
    for (const [n, text] of cases) assert.equal(say.when(TODAY + n, TODAY, 'en-GB'), text, `when(today + ${n})`);
  });

  test('day: a day by its name, for after "on" and "by": the weekday for the six days after today, else the date; never today or tomorrow', () => {
    const cases = [[-2, '22 Dec'], [-1, '23 Dec'], [0, '24 Dec'], [1, 'Friday'], [2, 'Saturday'], [3, 'Sunday'], [4, 'Monday'], [5, 'Tuesday'], [6, 'Wednesday'], [7, '31 Dec'], [8, '1 Jan'], [21, '14 Jan'], [40, '2 Feb']];
    for (const [n, text] of cases) assert.equal(say.day(TODAY + n, TODAY, 'en-GB'), text, `day(today + ${n})`);
  });

  test('the year, where the day is more than half a year away', () => {
    assert.equal(say.day(TODAY + 180, TODAY, 'en-GB'), '22 Jun');
    assert.equal(say.day(TODAY + 181, TODAY, 'en-GB'), '23 Jun 2027');
    assert.equal(say.day(TODAY - 180, TODAY, 'en-GB'), '27 Jun');
    assert.equal(say.day(TODAY - 181, TODAY, 'en-GB'), '26 Jun 2026');
    assert.equal(say.day(TODAY - 400, TODAY, 'en-GB'), '19 Nov 2025');
  });

  test('where the system writes its dates the American way, so does this', () => {
    assert.equal(say.day(TODAY + 7, TODAY, 'en-US'), 'Dec 31');
    assert.equal(say.day(TODAY + 181, TODAY, 'en-US'), 'Jun 23, 2027');
    assert.match(say.LOCALE, /^en\b/i);
  });

  test('what is no day is nothing', () => {
    assert.equal(say.day(NaN, TODAY), '');
    assert.equal(say.day(TODAY, NaN), '');
    assert.equal(say.day(null, TODAY), '');
    for (const d of [NaN, null, undefined, Infinity, 'x']) assert.deepEqual([say.when(d, TODAY), say.due(d, TODAY), say.on(d, TODAY), say.late(d, TODAY)], ['', '', '', ''], String(d));
    assert.deepEqual([say.when(TODAY, NaN), say.due(TODAY, NaN), say.on(TODAY, NaN), say.late(TODAY, NaN)], ['', '', '', '']);
  });

  test('not told what day today is, it asks schedule.js', () => {
    const now = dayOf();
    const got = [say.when(now), say.when(now + 1), say.day(now + 1), say.day(now + 3), say.day(now + 30), say.due(now), say.due(now + 1), say.due(now - 2), say.late(now - 1), say.on(now), say.on(now + 3)];
    if (dayOf() !== now) return; // (four in the morning came while this ran)
    assert.deepEqual(got, ['today', 'tomorrow', say.day(now + 1, now), say.day(now + 3, now), say.day(now + 30, now), 'today', 'by tomorrow', '2 days late', '1 day late', 'today', say.on(now + 3, now)]);
    assert.match(say.day(now + 1), /day$/); // (a weekday: Friday, not "tomorrow")
  });

  test('weekdays are counted, not looked up: 1970-01-01 was a Thursday', () => {
    assert.equal(say.weekday(0), 3);
    assert.equal(say.weekday(-1), 2);
    assert.equal(say.weekday(4), 0);
    assert.equal(say.weekday(TODAY), 3);
    assert.equal(say.weekday(D('2028-02-29')), 1); // a Tuesday
    assert.equal(say.weekOf(TODAY), D('2026-12-21'));
    assert.equal(say.weekOf(D('2026-12-21')), D('2026-12-21'));
    assert.equal(say.weekOf(D('2026-12-27')), D('2026-12-21'));
    assert.equal(say.weekOf(D('2026-12-28')), D('2026-12-28'));
    assert.equal(say.weekOf(-1), -3);
  });

  test('due: to be read by a day; today as it is; and late once the day has gone by', () => {
    const cases = [[-12, '12 days late'], [-1, '1 day late'], [0, 'today'], [1, 'by tomorrow'], [4, 'by Monday'], [6, 'by Wednesday'], [7, 'by 31 Dec'], [9, 'by 2 Jan'], [200, 'by 12 Jul 2027']];
    for (const [n, text] of cases) assert.equal(say.due(TODAY + n, TODAY, 'en-GB'), text, `due(today + ${n})`);
    assert.equal(say.due(TODAY + 4, TODAY, 'en-US'), 'by Monday');
    assert.equal(say.due(TODAY + 15, TODAY, 'en-US'), 'by Jan 8');
    assert.equal(say.late(TODAY - 3, TODAY), '3 days late');
    assert.equal(say.late(TODAY, TODAY), '');
    assert.equal(say.late(TODAY + 1, TODAY), '');
  });

  test('on a day', () => {
    const cases = [[-3, 'on 21 Dec'], [-1, 'yesterday'], [0, 'today'], [1, 'tomorrow'], [2, 'on Saturday'], [9, 'on 2 Jan']];
    for (const [n, text] of cases) assert.equal(say.on(TODAY + n, TODAY, 'en-GB'), text, `on(today + ${n})`);
  });
});

describe('the date field', () => {
  test('a day and the value of an <input type="date">', () => {
    assert.equal(say.toInput(TODAY), '2026-12-24');
    assert.equal(say.toInput(0), '1970-01-01');
    assert.equal(say.toInput(-1), '1969-12-31');
    assert.equal(say.toInput(D('2028-02-29')), '2028-02-29');
    assert.equal(say.fromInput('2026-12-24'), TODAY);
    assert.equal(say.fromInput(' 2028-02-29 '), D('2028-02-29'));
    assert.equal(say.fromInput('1970-01-01'), 0);
  });

  test('what is no day is the empty field, and what is no date is no day', () => {
    for (const x of [NaN, undefined, null, 1.5, '20811']) assert.equal(say.toInput(x), '');
    for (const x of ['', null, undefined, '2026-02-31', '2027-02-29', '2026-13-01', '2026-00-10', '0026-12-24', '24/12/2026', '2026-12-24T10:00', '2026-1-5']) assert.equal(say.fromInput(x), null, `fromInput(${x})`);
  });

  test('there and back, for every day of twenty years', () => {
    for (let d = D('2016-01-01'); d <= D('2036-12-31'); d++) assert.equal(say.fromInput(say.toInput(d)), d);
  });

  // ---------------------------------------------------------------- … in other time zones
  // A day is the local calendar date counted in UTC days (schedule.js: dayOf). The date field holds a calendar date with
  // no zone. Neither conversion looks at a local clock, so no zone and no changed clock can shift the date: the day of
  // an instant, written for the field, is the date the calendar on the wall showed four hours before that instant.
  const SAY = new URL('../../js/study/say.js', import.meta.url).href;
  const SCHEDULE = new URL('../../js/study/schedule.js', import.meta.url).href;
  const PROBE = `
    import { toInput, fromInput, day, weekday } from ${JSON.stringify(SAY)};
    import { dayOf } from ${JSON.stringify(SCHEDULE)};
    const ask = JSON.parse(process.argv[1]);
    const out = [];
    for (let ms = ask.from; ms < ask.to; ms += ask.step) {
      const d = dayOf(ms);
      out.push([toInput(d), fromInput(toInput(d)) === d, day(d, d + 30, 'en-GB'), weekday(d)]);
    }
    console.log(JSON.stringify(out));
  `;
  function inZone(zone, ask) {
    const run = spawnSync(process.execPath, ['--input-type=module', '-e', PROBE, JSON.stringify(ask)], { env: { ...process.env, TZ: zone }, encoding: 'utf8', maxBuffer: 1 << 26 });
    assert.equal(run.status, 0, run.stderr || String(run.error));
    return JSON.parse(run.stdout);
  }

  for (const [zone, from, to] of [
    ['America/New_York', '2026-03-06', '2026-03-10'], // the clocks go forward on 8 March
    ['America/New_York', '2026-10-30', '2026-11-03'], // … and back on 1 November
    ['Europe/London', '2027-03-26', '2027-03-30'],
    ['Australia/Lord_Howe', '2026-10-02', '2026-10-06'], // by half an hour
    ['Pacific/Apia', '2011-12-28', '2012-01-01'], // the 30 December that was left out
    ['Asia/Kolkata', '2026-06-01', '2026-06-03'],
    ['UTC', '2026-12-23', '2026-12-26'],
  ]) {
    test(`${zone}, ${from} … ${to}: the field shows the date on the wall four hours before`, () => {
      const ask = { from: Date.parse(`${from}T00:00:00Z`), to: Date.parse(`${to}T00:00:00Z`), step: 17 * 60000 };
      const wall = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' });
      const short = new Intl.DateTimeFormat('en-GB', { timeZone: zone, day: 'numeric', month: 'short' });
      const name = new Intl.DateTimeFormat('en-GB', { timeZone: zone, weekday: 'long' });
      const names = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
      const got = inZone(zone, ask);
      let n = 0;
      for (let ms = ask.from; ms < ask.to; ms += ask.step, n++) {
        const then = new Date(ms - 4 * 3600000);
        assert.deepEqual(got[n], [wall.format(then), true, short.format(then), names.indexOf(name.format(then))], `${zone} at ${new Date(ms).toISOString()}`);
      }
      assert.ok(n > 100);
    });
  }
});

describe('pages and counts', () => {
  test('pages', () => {
    assert.equal(say.pages(0), '0 pages');
    assert.equal(say.pages(1), '1 page');
    assert.equal(say.pages(2), '2 pages');
    assert.equal(say.pages(212), '212 pages');
    assert.equal(say.pages(1204), '1204 pages');
  });

  test('a range has an en dash and no spaces; one page is one number', () => {
    assert.equal(say.range(12, 18), '12–18');
    assert.equal(say.range(12, 12), '12');
    assert.equal(say.range(12), '12');
    assert.equal(say.range('xii', 'xiv'), 'xii–xiv');
    assert.equal(say.range('12', 12), '12');
    assert.equal(say.range(12, 18).charCodeAt(2), 0x2013);
    assert.equal(say.pageRange(12, 18), 'pages 12–18');
    assert.equal(say.pageRange(12, 12), 'page 12');
    assert.equal(say.pageRange('(3)'), 'page (3)');
  });

  test('n of m', () => {
    assert.equal(say.of(7, 23), '7 of 23');
    assert.equal(say.of(0, 1), '0 of 1');
  });

  test('the line over a list of chapters', () => {
    assert.equal(say.header({ read: 7, of: 23, left: 212, secs: 31800 }), '7 of 23 read · 212 pages left · about 8 h 50 min');
    assert.equal(say.header({ read: 0, of: 1, left: 1, secs: 150 }), '0 of 1 read · 1 page left · about 3 min');
    assert.equal(say.header({ read: 23, of: 23, left: 0, secs: 0 }), '23 of 23 read');
    assert.equal(say.header({ read: 22, of: 23, left: 0, secs: 900 }), '22 of 23 read'); // all its pages were seen
    assert.equal(say.header({ read: 2, of: 9, left: 40, secs: 0 }), '2 of 9 read · 40 pages left');
    assert.equal(say.header({ read: 0, of: 0, left: 0, secs: 0 }), '');
    assert.equal(say.header(), '');
  });

  test('a capital for the start of a line', () => {
    assert.equal(say.cap('today'), 'Today');
    assert.equal(say.cap('by Monday'), 'By Monday');
    assert.equal(say.cap('12 days late'), '12 days late');
    assert.equal(say.cap(''), '');
  });

  test('no em dash, no exclamation mark, no full stop at the end, in anything this file writes', () => {
    const all = [say.time(31800), say.about(31800), say.spoken(31800), say.header({ read: 7, of: 23, left: 212, secs: 31800 }), say.pages(3), say.pageRange(1, 2), say.of(1, 2)];
    for (let n = -400; n <= 400; n += 7) all.push(say.day(TODAY + n, TODAY, 'en-GB'), say.when(TODAY + n, TODAY, 'en-GB'), say.due(TODAY + n, TODAY, 'en-GB'), say.on(TODAY + n, TODAY, 'en-GB'), say.span(n + 400), say.gap(n), say.dueSay(n));
    for (const text of all) assert.doesNotMatch(text, /[\u2014!]|\.$/, text);
  });
});
