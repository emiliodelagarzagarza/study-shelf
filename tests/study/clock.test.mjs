// What js/study/clock.js promises, put to the test: what a gap between two touches is worth, when it is counted, and
// that no order of calls counts a second twice or loses one.
//
//   node --test "tests/study/*.test.mjs"
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Clock, GRACE, IDLE } from '../../js/study/clock.js';

const T0 = 1798131600000; // some afternoon; the clock only ever looks at differences
/** A clock put through calls, each [what, at so many seconds after T0] → what each call answered. */
function run(calls, clock = new Clock()) {
  return calls.map(([what, at]) => clock[what](T0 + Math.round(at * 1000)));
}
const sum = (list) => list.reduce((a, b) => a + b, 0);

describe('the rule', () => {
  test('five minutes, and a minute for a longer gap, unless told otherwise', () => {
    assert.equal(IDLE, 5);
    assert.equal(GRACE, 60);
    const c = new Clock();
    assert.deepEqual([c.idle, c.grace, c.on, c.last, c.held, c.rest], [300000, 60000, false, 0, 0, 0]);
  });

  test('what a gap is worth: all of it up to idle, grace beyond', () => {
    const c = new Clock();
    assert.equal(c.worth(0), 0);
    assert.equal(c.worth(-5000), 0);
    assert.equal(c.worth(NaN), 0);
    assert.equal(c.worth(1), 1);
    assert.equal(c.worth(299999), 299999);
    assert.equal(c.worth(300000), 300000);
    assert.equal(c.worth(300001), 60000);
    assert.equal(c.worth(8.64e7), 60000);
  });

  test('touches close together: every second counts', () => {
    assert.deepEqual(run([['start', 0], ['touch', 10], ['touch', 15], ['stop', 20]]), [0, 10, 5, 5]);
  });

  test('a gap of exactly idle counts in full, a millisecond more counts as grace', () => {
    assert.deepEqual(run([['start', 0], ['touch', 300]]), [0, 300]);
    assert.deepEqual(run([['start', 0], ['touch', 300.001]]), [0, 60]);
  });

  test('a long gap counts as grace, and reading goes on after it', () => {
    assert.deepEqual(run([['start', 0], ['touch', 3600], ['touch', 3610]]), [0, 60, 10]);
    assert.deepEqual(run([['start', 0], ['touch', 86400 * 3], ['stop', 86400 * 3 + 7]]), [0, 60, 7]); // a weekend asleep
  });

  test('the stop closes the open gap by the same rule', () => {
    assert.deepEqual(run([['start', 0], ['stop', 299]]), [0, 299]);
    assert.deepEqual(run([['start', 0], ['stop', 301]]), [0, 60]);
    assert.deepEqual(run([['start', 0], ['stop', 0]]), [0, 0]);
  });
});

describe('flush', () => {
  test('hands out what is certain of the open gap: up to grace, and never twice', () => {
    assert.deepEqual(run([['start', 0], ['flush', 30], ['flush', 60], ['flush', 90], ['flush', 240]]), [0, 30, 30, 0, 0]);
  });

  test('… and the touch that closes the gap gets the rest: 250 seconds in all', () => {
    const got = run([['start', 0], ['flush', 30], ['flush', 60], ['flush', 90], ['flush', 240], ['touch', 250]]);
    assert.deepEqual(got, [0, 30, 30, 0, 0, 190]);
    assert.equal(sum(got), 250);
  });

  test('… or nothing more, where the gap grew long: grace in all', () => {
    const got = run([['start', 0], ['flush', 30], ['flush', 60], ['flush', 600], ['touch', 900], ['touch', 905]]);
    assert.deepEqual(got, [0, 30, 30, 0, 0, 5]);
    assert.deepEqual(run([['start', 0], ['flush', 45], ['stop', 1000]]), [0, 45, 15]);
    assert.deepEqual(run([['start', 0], ['flush', 400], ['touch', 401]]), [0, 60, 0]);
  });

  test('a stop soon after a flush', () => {
    assert.deepEqual(run([['start', 0], ['flush', 20], ['stop', 25]]), [0, 20, 5]);
  });

  test('it moves nothing: the gap still runs from the last touch', () => {
    const c = new Clock();
    run([['start', 0], ['flush', 30]], c);
    assert.deepEqual([c.last, c.held, c.on], [T0, 30000, true]);
    assert.deepEqual(run([['touch', 40]], c), [10]);
    assert.deepEqual([c.last, c.held], [T0 + 40000, 0]);
  });
});

describe('whole seconds', () => {
  test('parts of a second are kept for the next answer', () => {
    assert.deepEqual(run([['start', 0], ['touch', 0.4], ['touch', 0.8], ['touch', 1.2], ['touch', 1.6], ['touch', 2.0], ['touch', 2.4]]), [0, 0, 0, 1, 0, 1, 0]);
  });

  test('… also over a stop and the next start: a pointer moving all the while loses nothing', () => {
    const c = new Clock();
    assert.deepEqual(run([['start', 0], ['touch', 0.4], ['stop', 0.6]], c), [0, 0, 0]);
    assert.equal(c.rest, 600);
    assert.deepEqual(run([['start', 10], ['touch', 10.4]], c), [0, 1]);
    assert.equal(c.rest, 0);
    // a thousand moves 16 ms apart are 16 seconds
    assert.equal(sum(run([['start', 0], ...Array.from({ length: 1000 }, (x, i) => ['touch', (i + 1) * 0.016])])), 16);
  });
});

describe('what cannot go wrong', () => {
  test('asking twice starts nothing twice: a second start is a touch', () => {
    assert.deepEqual(run([['start', 0], ['start', 40], ['start', 45], ['stop', 50]]), [0, 40, 5, 5]);
  });

  test('outside a stretch nothing counts and nothing begins', () => {
    const c = new Clock();
    assert.deepEqual(run([['touch', 5], ['flush', 5], ['stop', 5]], c), [0, 0, 0]);
    assert.equal(c.on, false);
    assert.deepEqual(run([['start', 10], ['stop', 20], ['stop', 30], ['touch', 40], ['flush', 50]], c), [0, 10, 0, 0, 0]);
    assert.deepEqual(run([['start', 100], ['touch', 104]], c), [0, 4]); // (not the 84 seconds since the stop)
  });

  test('a clock set back: the gap counts as nothing, and the next one runs from the new time', () => {
    assert.deepEqual(run([['start', 100], ['touch', 90], ['touch', 95]]), [0, 0, 5]);
    // what a flush had handed out stays handed out: at most grace too much
    assert.deepEqual(run([['start', 100], ['flush', 130], ['touch', 90], ['touch', 100]]), [0, 30, 0, 10]);
    assert.deepEqual(run([['start', 100], ['flush', 130], ['flush', 110], ['touch', 140]]), [0, 30, 0, 10]);
  });

  test('a time that is no number counts as no time gone by', () => {
    const c = new Clock();
    c.start(T0);
    assert.equal(c.touch(NaN), 0);
    assert.equal(c.flush(undefined), 0);
    assert.equal(c.touch(T0 + 10000), 10);
    assert.equal(c.stop(Infinity), 0);
    assert.equal(c.on, false);
  });

  test('… and takes back nothing a flush has handed out, nor lets it be handed out again', () => {
    const c = new Clock();
    assert.deepEqual(run([['start', 0], ['flush', 30]], c), [0, 30]);
    assert.equal(c.touch(NaN), 0);
    assert.deepEqual([c.last, c.held], [T0, 30000]);
    assert.deepEqual(run([['flush', 35], ['touch', 40]], c), [5, 5]);
  });

  test('a start at no time starts nothing', () => {
    const c = new Clock();
    assert.equal(c.start(NaN), 0);
    assert.equal(c.on, false);
    assert.equal(c.touch(T0 + 10000), 0);
    assert.deepEqual(run([['start', 20], ['touch', 25]], c), [0, 5]);
  });

  test('idle may be changed while a gap is open: the gap is weighed as it closes', () => {
    const c = new Clock(120000);
    assert.deepEqual(run([['start', 0], ['touch', 200]], c), [0, 60]);
    c.idle = 600000;
    assert.deepEqual(run([['touch', 700]], c), [500]);
  });

  test('grace is never more than idle', () => {
    assert.deepEqual(run([['start', 0], ['touch', 31]], new Clock(30000, 60000)), [0, 30]);
    assert.deepEqual(run([['start', 0], ['flush', 100], ['stop', 200]], new Clock(30000, 60000)), [0, 30, 0]);
  });
});

describe('no order of calls counts twice or loses', () => {
  /** A random source that can be replayed (mulberry32). */
  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  test('after every call: the seconds given are the whole seconds of what the closed gaps are worth and of what is certain of the open one', () => {
    const worth = (gap) => (gap <= 0 ? 0 : gap <= 300000 ? gap : 60000); // the rule, written out a second time
    for (let seed = 1; seed <= 500; seed++) {
      const r = rng(seed * 7919);
      const c = new Clock();
      let t = T0;
      let on = false;
      let last = 0;
      let closed = 0; // ms the closed gaps are worth
      let sure = 0; // ms of the open gap that a flush has seen to be certain
      let given = 0;
      for (let n = 0; n < 80; n++) {
        // mostly small steps, sometimes a long sit, sometimes the very edge of idle, sometimes a night
        t += r() < 0.6 ? Math.floor(r() * 4000) : r() < 0.7 ? Math.floor(r() * 290000) : r() < 0.8 ? 299999 + Math.floor(r() * 3) : Math.floor(r() * 4e7);
        const what = r() < 0.08 ? 'start' : r() < 0.55 ? 'touch' : r() < 0.88 ? 'flush' : 'stop';
        given += c[what](t);
        if (what === 'flush') {
          if (on) sure = Math.max(sure, Math.min(t - last, 60000));
        } else {
          if (on) closed += worth(t - last);
          sure = 0;
          last = t;
          if (what === 'start') on = true;
          if (what === 'stop') on = false;
        }
        assert.equal(given, Math.floor((closed + (on ? sure : 0)) / 1000), `seed ${seed}, call ${n} (${what})`);
        assert.equal(c.on, on);
      }
    }
  });
});
