// How the study features write a time, a day and a number of pages. One way each, so that the list of chapters, the
// overview and the cards say the same thing in the same words. Plain functions: text in, text out.
//
// A time is written 25 min, and from an hour on 8 h 50 min.
// A day is a whole number as js/study/schedule.js counts them: the calendar date, counted in days from 1970-01-01.
// Where a function sees a day from today and is not told what day today is, it asks schedule.js.

import { dayOf } from './schedule.js';

const DAY_MS = 86400000;
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** The language dates are written in: the system's where that is English (so the day and the month stand in its own
 *  order), British English where it is not, since every other word here is English. */
export const LOCALE = (() => {
  const l = (typeof navigator !== 'undefined' && navigator.language) || '';
  return /^en\b/i.test(l) ? l : 'en-GB';
})();

// ------------------------------------------------------------------ times
const minutes = (secs) => Math.max(0, Math.round((Number(secs) || 0) / 60));

/** So long: 0 min, 25 min, 1 h, 8 h 50 min (to the nearest minute). */
export function time(secs) {
  const m = minutes(secs);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
}

/** About so long, for what is only reckoned: to the minute below ten minutes, to five below an hour, to ten below ten
 *  hours, to the hour above. Nothing at all for no time. */
export function about(secs) {
  const m = (Number(secs) || 0) / 60;
  if (!(m > 0)) return '';
  const step = m < 10 ? 1 : m < 60 ? 5 : m < 600 ? 10 : 60;
  return `about ${time(Math.max(1, Math.round(m / step)) * step * 60)}`;
}

/** The same in words, for what is read out: 25 minutes, 1 hour, 8 hours 50 minutes. */
export function spoken(secs) {
  const m = minutes(secs);
  const h = Math.floor(m / 60);
  const parts = [];
  if (h) parts.push(`${h} hour${h === 1 ? '' : 's'}`);
  if (m % 60 || !h) parts.push(`${m % 60} minute${m % 60 === 1 ? '' : 's'}`);
  return parts.join(' ');
}

// ------------------------------------------------------------------ lengths in days
const some = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** So many days, as a length of time: 1 day, 13 days, 3 weeks, 2 months, 1 year. In days below two weeks, in weeks
 *  below eight, in months below two years (twelve of them are a year), in years from there. */
export function span(days) {
  if (!Number.isFinite(days)) return '';
  const n = Math.max(0, Math.round(days));
  if (n < 14) return some(n, 'day');
  if (n < 56) return some(Math.round(n / 7), 'week');
  if (n >= 730) return some(Math.round(n / 365.25), 'year');
  const months = Math.round(n / 30.44);
  return months % 12 ? some(months, 'month') : some(months / 12, 'year');
}

/** A day by how far off it is, counted in days from today: today, tomorrow, yesterday, in 5 days, 3 weeks ago. */
export function gap(days) {
  if (!Number.isFinite(days)) return '';
  const n = Math.round(days);
  if (n === 0) return 'today';
  if (n === 1) return 'tomorrow';
  if (n === -1) return 'yesterday';
  return n > 0 ? `in ${span(n)}` : `${span(-n)} ago`;
}

/** When a card comes that has been rated, by the days from today to its day: 3 days late, due today, tomorrow,
 *  in 5 days, in 3 weeks. */
export function dueSay(days) {
  if (!Number.isFinite(days)) return '';
  const n = Math.round(days);
  return n < 0 ? `${some(-n, 'day')} late` : n === 0 ? 'due today' : gap(n);
}

// ------------------------------------------------------------------ days
const dates = new Map();
/** 24 Dec, or with its year: as the language writes it. The day is read off in UTC, where it was counted. */
function shortDate(day, year, locale) {
  const key = `${locale}|${year}`;
  if (!dates.has(key)) dates.set(key, new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}), timeZone: 'UTC' }));
  return dates.get(key).format(new Date(day * DAY_MS));
}

/** The weekday of a day, 0 Monday … 6 Sunday (1970-01-01 was a Thursday). */
export const weekday = (day) => (((day + 3) % 7) + 7) % 7;

/** The Monday of the week a day is in. */
export const weekOf = (day) => day - weekday(day);

/** A day by its name, as it stands after "on" and "by": the weekday for the six days after today, else the date, with
 *  its year where that is more than half a year away. Never today or tomorrow: that is when(). */
export function day(d, today = dayOf(), locale = LOCALE) {
  if (!Number.isFinite(d) || !Number.isFinite(today)) return '';
  const n = d - today;
  if (n >= 1 && n <= 6) return WEEKDAYS[weekday(d)];
  return shortDate(d, Math.abs(n) > 180, locale);
}

/** A day, seen from today: today, tomorrow, yesterday; else by its name. */
export function when(d, today = dayOf(), locale = LOCALE) {
  const n = d - today;
  return n === 0 ? 'today' : n === 1 ? 'tomorrow' : n === -1 ? 'yesterday' : day(d, today, locale);
}

/** How long past its day: 1 day late, 12 days late. Nothing for a day that has not gone by. */
export const late = (d, today = dayOf()) => (Number.isFinite(d) && today - d >= 1 ? `${some(today - d, 'day')} late` : '');

/** To be read by a day: today, by tomorrow, by Thursday, by 24 Dec; and once the day has gone by, how late it is. */
export function due(d, today = dayOf(), locale = LOCALE) {
  const name = when(d, today, locale);
  return !name ? '' : d < today ? late(d, today) : d === today ? name : `by ${name}`;
}

/** Something happens on a day: today, tomorrow, yesterday, on Thursday, on 24 Dec. */
export function on(d, today = dayOf(), locale = LOCALE) {
  const name = when(d, today, locale);
  return !name || Math.abs(d - today) <= 1 ? name : `on ${name}`;
}

/** The value an <input type="date"> has for a day, 'YYYY-MM-DD' ('' for none). */
export const toInput = (d) => (Number.isInteger(d) ? new Date(d * DAY_MS).toISOString().slice(0, 10) : '');

/** The day an <input type="date"> holds (null: none, or no date that there is). */
export function fromInput(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text == null ? '' : text).trim());
  if (!m) return null;
  const ms = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  const d = new Date(ms);
  if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) return null; // (31 February; a year below 100)
  return ms / DAY_MS;
}

// ------------------------------------------------------------------ pages and counts
/** 1 page, 212 pages. */
export const pages = (n) => some(n, 'page');

/** 12–18, or 12 where both are the same. a and b are the pages as they are called (numbers, or their printed names). */
export const range = (a, b) => (b == null || String(a) === String(b) ? `${a}` : `${a}–${b}`);

/** page 12, pages 12–18. */
export const pageRange = (a, b) => (b == null || String(a) === String(b) ? `page ${a}` : `pages ${a}–${b}`);

/** 7 of 23. */
export const of = (n, m) => `${n} of ${m}`;

/** The line over a list of chapters: 7 of 23 read · 212 pages left · about 8 h 50 min. secs: what the pages left will
 *  take. Nothing for a list without rows; no pages and no time once nothing is left. */
export function header({ read = 0, of: all = 0, left = 0, secs = 0 } = {}) {
  if (!all) return '';
  const parts = [`${of(read, all)} read`];
  if (left > 0) {
    parts.push(`${pages(left)} left`);
    if (about(secs)) parts.push(about(secs));
  }
  return parts.join(' · ');
}

/** With a capital, for the start of a line. */
export const cap = (text) => (text ? text[0].toUpperCase() + text.slice(1) : '');
