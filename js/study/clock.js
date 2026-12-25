// How long was read. Nobody says when they stop reading, so the time is taken from what the reader does: every touch
// (a key, the pointer, the wheel, a new page) closes the gap since the touch before it, and the gap counts
//
//   in full       where it was no longer than `idle`  (a page read without a hand on anything),
//   as `grace`    where it was longer                 (the reader went away; a minute of it is still taken for reading).
//
// A stretch begins with start(), every touch() closes a gap, stop() closes the last one. Each of them answers with the
// whole seconds to count now. flush(), called from time to time while nothing is touched, hands out what is certain of
// the gap that is still open: the part up to `grace`, which it is worth however it ends. What flush() has handed out
// is taken off when the gap is closed, so nothing is counted twice; parts of a second are kept for the next answer, so
// nothing is lost either.
//
// Times are milliseconds as Date.now() gives them. They count from 1970 in UTC: no time zone and no changed clock time
// in spring or autumn makes a gap. A clock that is set by hand does: a gap that runs backwards counts as nothing, one
// that leaps ahead as any long gap does, and so does the time a computer was asleep. A time that is no number is not
// listened to at all.

export const IDLE = 5; // minutes, unless the reader chose otherwise (study.js: set.idle)
export const GRACE = 60; // seconds

export class Clock {
  constructor(idle = IDLE * 60000, grace = GRACE * 1000) {
    this.idle = idle; // ms; may be set at any time
    this.grace = grace; // ms
    this.on = false;
    this.last = 0; // when the open gap began: the last touch
    this.held = 0; // ms of the open gap that flush() has handed out already
    this.rest = 0; // ms handed out that have not made a whole second yet
  }

  /** What a gap of that length is worth, in ms. */
  worth(gap) {
    if (!(gap > 0)) return 0;
    return gap <= this.idle ? gap : Math.min(this.grace, this.idle);
  }

  /** ms to count → the whole seconds among them and those kept from before. */
  give(ms) {
    this.rest += ms;
    const secs = Math.floor(this.rest / 1000);
    this.rest -= secs * 1000;
    return secs;
  }

  /** The gap up to t is closed and a new one begins. (A t that is no time closes nothing.) */
  close(t) {
    if (!Number.isFinite(t)) return 0;
    const more = Math.max(0, this.worth(t - this.last) - this.held);
    this.last = t;
    this.held = 0;
    return this.give(more);
  }

  /** Reading begins. Begun already, it is a touch: asking twice starts nothing twice. */
  start(t) {
    if (this.on) return this.close(t);
    if (!Number.isFinite(t)) return 0; // (no time to count from: nothing begins)
    this.on = true;
    this.last = t;
    this.held = 0;
    return 0;
  }

  /** The reader did something. Outside a stretch that counts for nothing and begins nothing. */
  touch(t) {
    return this.on ? this.close(t) : 0;
  }

  /** While nothing is touched: what the open gap is worth whatever becomes of it. */
  flush(t) {
    if (!this.on || !Number.isFinite(t)) return 0;
    const sure = Math.min(Math.max(0, t - this.last), this.grace, this.idle);
    const more = Math.max(0, sure - this.held);
    this.held += more;
    return this.give(more);
  }

  /** Reading ends: the book is shut, the page hidden, the app put away. */
  stop(t) {
    if (!this.on) return 0;
    const secs = this.close(t);
    this.on = false;
    return secs;
  }
}
