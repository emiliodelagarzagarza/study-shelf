// When to ask again. Three things the study features share: the days they count in, the memory model behind a flash card
// (FSRS-7), and the ladder on which a chapter is recalled after it was read. Plain functions over plain JSON: nothing here
// touches the page or the disk, and nothing that is handed in is changed.
//
// A day is a whole number: the local calendar days since 1970-01-01, turning over at 04:00 instead of at midnight.
// Wherever a day is asked for and none is given, it is today.
//
// A number may also come as text that reads as one ('3', '0.85': what a key or a form field hands over). Whatever else
// comes for a day, a setting or a grade (NaN and the infinities too) counts as not given: the day is then today, the
// setting its default, and the grade no rating.
//
// A card's schedule   { s, sf, d, reps, lapses, last, due }
//   s, sf         the two stabilities FSRS-7 keeps, in days: how long the slow and the fast trace of the memory hold
//   d             how hard the card is, 1 … 10
//   reps, lapses  how often it was rated; how often it was forgotten on a later day than it was last rated
//   last, due     the day it was last rated, and the day to ask again (both null, and s, sf, d all 0: never rated)
//
// A chapter's recall  { t0, step, due, done }: read (or last lost) on day t0, to be recalled LADDER[step] days after it.
//
// Where no schedule is handed in at all, it is a card never rated (and so is one without a day it was last rated on,
// whatever else it holds); where no recall is, it is one that begins on the day it is answered.
//
// Two things to know before building on this:
//   A schedule is to be stored whole, all seven fields. One that has lost sf is still taken (its fast trace is then four
//   fifths of the slow one, as at a first rating), but every interval after that comes out a little different.
//   Again brings a card back the same day, and every rating that day counts, as it does in the reference: each further
//   again cuts the memory once more, and a good that day adds next to nothing back, since no time has gone by. A review
//   screen on which a slip is to cost once only passes on the first again of a sitting, and not the ones after it.

// ------------------------------------------------------------------ numbers
/** What was handed in, as a number: a number as it is, text that reads as one as that number, anything else NaN. */
const num = (x) => (typeof x === 'number' ? x : typeof x === 'string' && x.trim() !== '' ? Number(x) : NaN);

/** … and where that is no finite number, what to take in its place. */
function numOr(x, or) {
  const n = num(x);
  return Number.isFinite(n) ? n : or;
}

/** x held between lo and hi. What is no number becomes lo, so nothing kept in a schedule can turn into NaN. */
const clamp = (x, lo, hi) => (x >= lo ? Math.min(x, hi) : lo);

/** What was handed in for a schedule or a recall, if it is one; else `none`, which stands for there being none. */
const held = (x, none) => (x !== null && typeof x === 'object' ? x : none);

// ------------------------------------------------------------------ days
const DAY_MS = 86400000;
const HOUR_MS = 3600000;

/** The day an instant belongs to: dayOf(ms = now, rollHour = 4), the instant in milliseconds or as a Date. The night up
 *  to rollHour still counts to the day before. The date is read off the local calendar, rollHour hours earlier, and its
 *  days are then counted in UTC, where every day has 24 hours: so no time zone and no changed clock can shift it, and
 *  the count never steps back. (The night the clocks are changed, the day turns over at 05:00 or 03:00 by the clock:
 *  four hours after midnight, as they really pass. And further than the calendar reaches, some 270,000 years either
 *  way, there is no day: NaN.) */
export function dayOf(ms, rollHour) {
  const t = new Date(numOr(ms instanceof Date ? ms.getTime() : ms, Date.now()) - numOr(rollHour, 4) * HOUR_MS);
  // (counted so, and not with Date.UTC, which takes the years 0 to 99 for 1900 to 1999)
  return new Date(0).setUTCFullYear(t.getFullYear(), t.getMonth(), t.getDate()) / DAY_MS;
}

/** The day that was given; today where none was. */
function orToday(day) {
  const n = num(day);
  return Number.isFinite(n) ? n : dayOf();
}

/** Noon of that day, local time: for showing it. */
export const dateOf = (day) => new Date(1970, 0, 1 + Math.floor(orToday(day)), 12);

// ------------------------------------------------------------------ cards: FSRS-7
// The model as ts-fsrs and fsrs-rs compute it, with their own weights, bounds and rounding; of the scheduling around it
// only the long term: no learning steps, no fuzz, whole days. A memory has two traces, a slow and a fast one, that fade
// at their own speeds; the chance of recall is a mixture of both. A rating made the same day as the last goes through
// the same sums with no time gone by, as it does there.

/** The weights FSRS-7 comes with (FSRS7_DEFAULT_WEIGHTS in ts-fsrs). */
export const DEFAULT_W = Object.freeze([
  0.1104, 2.2395, 3.9221, 11.7841, // 0–3    the first stability, by grade
  6.1686, 0.6457, 3.6807, // 4–6    difficulty: at first, how much less for a better first grade, how far a later grade moves it
  1.9795, 0, 1.3826, 0.7024, 0.5999, 0.8146, 0.6398, 1, // 7–14   the slow trace: growing (3), after forgetting (3), hard, easy
  1.3207, 0.6707, 3.8668, 0.4416, 0.0934, 1.8631, 0.6162, 1.0869, // 15–22  the fast trace: the same eight
  0.1567, 0.0801, 0.2421, 0.9464, // 23–26  fading: how steeply fast and slow do, and the recall left of each once its stability has gone by
  0.1433, 0.7145, 0, 0.5667, 0.3734, // 27–31  what each trace counts for in the mixture: fast, slow, and how stability and difficulty shift that
  0.5333, 0.3048, // 32–33  how difficulty hastens the fading of the slow trace, and stability that of the fast one
]);

const GRADES = [1, 2, 3, 4]; // again, hard, good, easy
const S_MIN = 0.0001; // days: no stability is shorter,
const S_MAX = 36500; //        and neither a stability nor an interval is longer
const D_MIN = 1;
const D_MAX = 10;
const R_MIN = 0.0001; // the retention that can be asked for
const R_MAX = 0.9999;
const T_MIN = 1 / 86400; // one second, in days

const round8 = (x) => Math.round(x * 1e8) / 1e8;

/** The settings of a rating; what was left out or cannot be used is the default. (Weights: all 34, or none of them.) */
function settings(opts) {
  const { retention, maxInterval, w } = opts || {};
  const list = Array.isArray(w) || ArrayBuffer.isView(w) ? Array.from(w, num) : [];
  return {
    want: clamp(numOr(retention, 0.9), R_MIN, R_MAX),
    cap: clamp(Math.floor(numOr(maxInterval, S_MAX)), 1, S_MAX),
    w: list.length === DEFAULT_W.length && list.every(Number.isFinite) ? list : DEFAULT_W,
  };
}

/** Was the card never rated? (That is: has it no day of a last rating?) */
const fresh = (sched) => !Number.isFinite(num(sched.last));

/** What is remembered of a card, { s, sf, d }, held within the model's bounds. (A schedule without a fast trace gets
 *  the one a new memory has: four fifths of the slow one.) */
function memory(sched) {
  const s = clamp(num(sched.s), S_MIN, S_MAX);
  const sf = num(sched.sf);
  return { s, sf: clamp(sf > 0 ? sf : 0.8 * s, S_MIN, S_MAX), d: clamp(num(sched.d), D_MIN, D_MAX) };
}

/** The days since a card was last rated (none, should the clock have gone back). */
function since(sched, day) {
  const last = num(sched.last);
  return day > last ? day - last : 0;
}

/** How often: a whole number, from 0 up. */
function count(x) {
  const n = Math.floor(num(x));
  return n > 0 && Number.isFinite(n) ? n : 0;
}

/** How a memory fades: a function of the days gone by, giving { r, slope, fast }: the chance of recall, how steeply
 *  it is falling, and what the fast trace alone would recall. */
function fading({ s, sf, d }, w) {
  // each trace recalls (1 + c · days) ^ k, with k below 0; wf and ws are what the two count for
  const kf = -clamp(w[23] * Math.pow(sf, w[33] - 0.3), 0.01, 0.95);
  const cf = (Math.exp(Math.min(Math.log(w[25]) / kf, 60)) - 1) / sf;
  const ks = -clamp(w[24], 0.01, 0.95);
  const cs = ((Math.pow(w[26], 1 / ks) - 1) * Math.exp((d - 5) * (w[32] - 0.3))) / s;
  const wf = w[27] * Math.pow(sf, -w[29]);
  const ws = w[28] * Math.pow(s, w[30]) * Math.exp((d - 5) * (w[31] - 0.5));
  return (days) => {
    const t = Math.max(days, 0);
    const bf = 1 + cf * t;
    const bs = 1 + cs * t;
    const fast = Math.pow(bf, kf);
    const slow = Math.pow(bs, ks);
    return {
      fast,
      r: ((wf * fast + ws * slow) / (wf + ws)) * (1 - 2e-5) + 1e-5,
      slope: ((wf * (kf * Math.pow(bf, kf - 1) * cf) + ws * (ks * Math.pow(bs, ks - 1) * cs)) / (wf + ws)) * (1 - 2e-5),
    };
  };
}

/** One trace's stability after a rating, by the eight weights from w[p] on: p = 7 for the slow trace, 15 for the fast.
 *  Forgotten, it falls, and never rises; recalled, it grows: the more, the nearer the card was to being forgotten. */
function stability(w, p, s, d, r, grade) {
  const fallen = Math.min(s, w[p + 3] * (Math.pow(s + 1, w[p + 4]) - 1) * Math.exp((1 - r) * w[p + 5]));
  if (grade === 1) return fallen;
  const hard = grade === 2 ? w[p + 6] : 1;
  const easy = grade === 4 ? w[p + 7] : 1;
  const grown = Math.exp(w[p] - 1.5) * (11 - d) * Math.pow(s, -w[p + 1]) * (Math.exp((1 - r) * w[p + 2]) - 1) * hard * easy + 1;
  return Math.max(fallen, s * grown);
}

/** The difficulty a first rating gives (not yet held within 1 … 10: the one for easy is what every difficulty drifts to). */
const firstDifficulty = (w, grade) => w[4] - Math.exp(w[5] * (grade - 1)) + 1;

/** The memory after a rating: `was` is what was remembered `gone` days before, or null at the first rating ever. */
function remember(was, grade, gone, w) {
  let m;
  if (!was) {
    const s = clamp(w[grade - 1], S_MIN, S_MAX);
    m = { s, sf: s * 0.8, d: firstDifficulty(w, grade) };
  } else {
    const { r, fast } = fading(was, w)(gone);
    const s = stability(w, 7, was.s, was.d, r, grade);
    const sf = stability(w, 15, was.sf, was.d, fast, grade);
    // difficulty: moved by the grade (the less, the harder the card already is), then drawn a hundredth towards easy
    const turn = -w[6] * (grade - 3) * (grade === 1 ? r + 0.1 : 1);
    const d = 0.01 * firstDifficulty(w, 4) + 0.99 * (was.d + ((10 - was.d) * turn) / 9);
    m = { s, sf: grade === 1 ? Math.min(sf, s * 0.8) : sf, d };
  }
  return { s: clamp(round8(m.s), S_MIN, S_MAX), sf: clamp(round8(m.sf), S_MIN, S_MAX), d: clamp(round8(m.d), D_MIN, D_MAX) };
}

/** The days, not rounded, after which the chance of recall has fallen to `want`. There is no formula for it: Newton's
 *  method on the logarithm of the time, seven steps as the reference takes them, and where that has not arrived, the
 *  span is halved until it has. */
function span(m, want, w) {
  if (want >= R_MAX) return 0;
  const at = fading(m, w);
  const top = Math.max(m.s, m.sf);
  let x = Math.log(top);
  for (let i = 0; i < 7 && Number.isFinite(x); i++) {
    x = clamp(x, Math.log(T_MIN), Math.log(S_MAX));
    const t = clamp(Math.exp(x), T_MIN, S_MAX);
    const { r, slope } = at(t);
    x -= Math.min(Math.max((r - want) / Math.min(slope * t, -1e-12), -4), 4); // (a NaN passes through these, and ends the loop)
  }
  const t = Math.min(Math.max(Math.exp(x), 0), S_MAX);
  if (Math.abs(at(t).r - want) <= 1e-3) return t;
  let lo = 0;
  let hi = Math.min(Math.max(top, 1), S_MAX);
  while (at(hi).r > want && hi < S_MAX) hi = Math.min(hi * 2, S_MAX);
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2;
    if (at(mid).r > want) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** A card that was never rated. */
export const newSched = () => ({ s: 0, sf: 0, d: 0, reps: 0, lapses: 0, last: null, due: null });

/** The schedule after a rating on `day`: grade 1 again, 2 hard, 3 good, 4 easy. Again comes back the same day; the
 *  others on the day the chance of recall will have fallen to the retention wanted, tomorrow at the earliest. A grade
 *  that is none of the four is no rating: the schedule comes back as it was (a copy of it all the same).
 *  opts { retention = 0.9, maxInterval = 36500 (days), w = DEFAULT_W } */
export function review(sched, grade, day, opts) {
  const was = held(sched, newSched());
  const g = num(grade);
  if (!GRADES.includes(g)) return { ...was };
  const { want, cap, w } = settings(opts);
  const on = orToday(day);
  const gone = fresh(was) ? 0 : since(was, on);
  const m = remember(fresh(was) ? null : memory(was), g, gone, w);
  return {
    ...m,
    reps: count(was.reps) + 1,
    lapses: count(was.lapses) + (g === 1 && gone >= 1 ? 1 : 0),
    last: on,
    due: g === 1 ? on : on + clamp(Math.round(span(m, want, w)), 1, cap),
  };
}

/** In how many days the card would come again for each grade, were it rated on `day`: { 1: 0, 2: n, 3: n, 4: n }. */
export function preview(sched, day, opts) {
  const on = orToday(day);
  const n = (grade) => review(sched, grade, on, opts).due - on;
  return { 1: 0, 2: n(2), 3: n(3), 4: n(4) };
}

/** The chance (0 … 1) that the card is recalled on `day`; null for one never rated. */
export function retrievability(sched, day, opts) {
  const was = held(sched, newSched());
  return fresh(was) ? null : clamp(fading(memory(was), settings(opts).w)(since(was, orToday(day))).r, 0, 1);
}

/** The days, not rounded, from the last rating until the chance of recall has fallen to the retention wanted; null for
 *  a card never rated. (review rounds this to whole days.) */
export function intervalOf(sched, opts) {
  const was = held(sched, newSched());
  const { want, w } = settings(opts);
  return fresh(was) ? null : span(memory(was), want, w);
}

/** Is it time to ask? (A card, or a chapter's recall. What has no day to ask on is never due: NaN is before nothing.) */
export const isDue = (sched, day) => num(held(sched, {}).due) <= orToday(day);

// ------------------------------------------------------------------ chapters: the recall ladder
// A chapter that was read is told back from memory, the book shut: 2, 7 and 21 days after reading it.
export const LADDER = Object.freeze([2, 7, 21]);
const SOONEST = 2; // days: nothing is asked again sooner
const ANSWERS = ['got', 'part', 'lost'];

/** A chapter read on `day`. */
export function startRecall(day) {
  const on = orToday(day);
  return { t0: on, step: 0, due: on + LADDER[0], done: false };
}

/** After telling it back on `day`. 'got': up a rung, counted from the day it was read; past the last rung it is done.
 *  'part': the same rung again in two days. 'lost': the ladder begins anew, as if read today. A recall that is done
 *  stays as it is, and so does any after an answer that is none of these three; what comes back is a copy all the same. */
export function recallResult(state, grade, day) {
  const was = held(state, {});
  if (was.done || !ANSWERS.includes(grade)) return { ...was };
  const on = orToday(day);
  if (grade === 'lost') return { ...was, ...startRecall(on) };
  // the day it was read and the rung it is on: where a recall has neither it was never begun, and begins today
  const t0 = numOr(was.t0, on);
  const rung = clamp(Math.floor(num(was.step)), 0, LADDER.length - 1);
  if (grade === 'part') return { ...was, t0, step: rung, due: on + SOONEST, done: false };
  const step = rung + 1;
  if (step === LADDER.length) return { ...was, t0, step, due: null, done: true };
  return { ...was, t0, step, due: Math.max(t0 + LADDER[step], on + SOONEST), done: false };
}
