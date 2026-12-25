// The Chapters list: a book's parts, each with a tick for "read", its pages, how long you read in it, how much of it has
// lain open, and the day by which you mean to have read it. The same list stands in an open book's panel (a tab of
// ui-book.js) and in a closed book's details (ui-panel.js): fillPlan makes it, onPlan keeps it up to date where it
// stands, without scrolling it and without shutting what is open in it. What it shows, and every change made in it, goes
// through the study layer (js/study/study.js, here app.study).

import { ICON } from './icons.js';
import { fromOf, pageOf } from './leaves.js';
import { Numbers } from './text.js';
import { ask, binRow, esc, typing } from './ui-common.js';
import { doneAll, namesKnown, pageTyped, under } from './study/plan.js';
import * as say from './study/say.js';
import { LADDER } from './study/schedule.js';

/** The fields for a day: true, the system's own (<input type="date">); false, a plain field into which the day is typed. */
const DATE_FIELD = true;
const DAY = 86400000;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
// how deep the list goes: what each choice sets (Rec.deep), what it is called, and its full name
const DEPTHS = [
  [0, 'Chapters', 'Chapters only'],
  [1, 'Sections', 'With sections'],
  [3, 'All', 'Everything'],
];

// How times, days and counts are written is say.js's business. These four lines are all this file asks of it.
const readFor = (secs) => say.time(secs); // '50 min', '1 h 12 min': time that was read
const toRead = (secs) => say.about(secs); // 'about 8 h 50 min': time it will take to read what is left
const pageCount = (n) => say.pages(n); // '212 pages', '1 page'
const readBy = (day, today) => say.due(day, today); // 'by Dec 28', 'today', '3 days late': the day a part is to be read by

// ------------------------------------------------------------------ days, as a field holds them
const pad = (n) => String(n).padStart(2, '0');

/** A day (as js/study/schedule.js counts them: whole days since 1970) the way a date field holds it: 2027-01-08. */
export const isoOf = (day) => new Date(day * DAY).toISOString().slice(0, 10);

/** … and back. null: it is no date. */
export function dayOfIso(s) {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(String(s).trim());
  if (!m) return null;
  const day = Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY;
  return isoOf(day) === m[0] ? day : null; // (the 31st of a month that has 30 is no date)
}

/** A day typed into the plain field: 8 Jan, Jan 8, 2027, 1/8, 8.1.2027, 2027-01-08. Without a year it is the next such
 *  day from today on. `monthFirst`: 1/8 is January the 8th, as dates are written in the United States.
 *  → the day; null: nothing was typed; undefined: it is no date. */
export function typedDay(text, today, monthFirst = true) {
  const s = String(text).trim().toLowerCase().replace(/(\d)(st|nd|rd|th)\b/g, '$1');
  if (!s) return null;
  const parts = s.split(/[\s,./-]+/).filter(Boolean);
  if (parts.length < 2 || parts.length > 3) return undefined;
  const word = parts.findIndex((p) => /^[a-z]/.test(p));
  let d;
  let m;
  let y;
  if (word >= 0) {
    m = String(MONTHS.findIndex((x) => parts[word].startsWith(x)) + 1);
    const rest = parts.filter((_, i) => i !== word);
    [d, y] = rest[0].length === 4 ? [rest[1], rest[0]] : rest;
  } else if (parts[0].length === 4) [y, m, d] = parts;
  else if (monthFirst) [m, d, y] = parts;
  else [d, m, y] = parts;
  if (![d, m].every((x) => /^\d{1,2}$/.test(x || '')) || !/^(\d\d|\d{4})$/.test(y ?? '00')) return undefined;
  const at = (year) => dayOfIso(`${String(year).padStart(4, '0')}-${pad(m)}-${pad(d)}`);
  if (y !== undefined) return at(y.length <= 2 ? 2000 + +y : y) ?? undefined;
  const year = new Date(today * DAY).getUTCFullYear();
  const soon = at(year);
  return soon != null && soon >= today ? soon : at(year + 1) ?? undefined;
}

/** A day as the plain field shows it: 8 Jan 2027 (typedDay reads that back). */
export function shownDay(day) {
  const t = new Date(day * DAY);
  const m = MONTHS[t.getUTCMonth()];
  return `${t.getUTCDate()} ${m[0].toUpperCase()}${m.slice(1)} ${t.getUTCFullYear()}`;
}

/** Does this computer write the month before the day (12/28)? */
function monthFirst() {
  try {
    const parts = new Intl.DateTimeFormat(undefined, { month: 'numeric', day: 'numeric' }).formatToParts(new Date(2001, 1, 3));
    return parts.findIndex((p) => p.type === 'month') < parts.findIndex((p) => p.type === 'day');
  } catch {
    return true;
  }
}

/** A field for a day. `min`: no day before that one can be picked. */
const dateField = (id, name, min = null) =>
  DATE_FIELD
    ? `<input type="date" class="pl-date empty" id="${id}"${min == null ? '' : ` min="${isoOf(min)}"`} aria-label="${name}">`
    : `<input class="pl-date" id="${id}" placeholder="8 Jan" aria-label="${name}" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done">`;

/** The day a field holds. null: none; undefined: what stands in it is no date. */
function dayIn(f, today) {
  const day = DATE_FIELD ? (f.value ? dayOfIso(f.value) ?? undefined : null) : typedDay(f.value, today, monthFirst());
  return day != null && Math.abs(day - today) > 36525 ? undefined : day; // (the year 0202 was not meant)
}

/** A day into a field (null: none). */
function dayInto(f, day) {
  f.value = day == null ? '' : DATE_FIELD ? isoOf(day) : shownDay(day);
  f.classList.toggle('empty', !f.value);
}

/** What is said of a field whose day could not be made out. (The system's own field holds a date or nothing: all
 *  that can be wrong with it is a year like 0202, read while it was being typed.) */
const noDay = (f) => (DATE_FIELD ? 'That year is too far off' : `Not a date: “${f.value.trim()}”`);

// ------------------------------------------------------------------ pages, as they are printed
/** The page a part begins with. In a book read from right to left (js/leaves.js: it begins at the other end) that is
 *  the higher one of its two ends. */
export const firstOf = (row, rtl = false) => (rtl ? Math.max(row.from, row.to) : row.from);

/** A part's pages by their printed names, the way the book is read: 12–18, or 12 when it is one page. */
export function pagesOf(nums, row, rtl = false) {
  const first = firstOf(row, rtl);
  const last = rtl ? Math.min(row.from, row.to) : Math.max(row.from, row.to);
  return first === last ? nums.name(first) : `${nums.name(first)}–${nums.name(last)}`;
}

/** Words into an element, only when they are other words (the list is gone through every few seconds while you read). */
const put = (el, text) => {
  if (el.textContent !== text) el.textContent = text;
};

/** Does it show the ring of the keyboard (css/app.css :focus-visible)? A browser that does not know the word: yes. */
const ringed = (el) => {
  try {
    return el.matches(':focus-visible');
  } catch {
    return true;
  }
};

export class PlanUI {
  // ------------------------------------------------------------------ once
  /** The panel's body stays when what is in it goes: the list is listened to there, once. */
  initPlan() {
    this.planAt = null; // the list that stands in the panel: { el, id, sig, open, syncs, nums, own }
    const body = this.panelBody;
    body.addEventListener('click', (e) => this.planClick(e));
    body.addEventListener('change', (e) => this.planChange(e));
    body.addEventListener('keydown', (e) => this.planKey(e));
  }

  // ------------------------------------------------------------------ the list
  /** A book's Chapters list, into `el`: an open book's tab, or a section of a closed book's details. */
  fillPlan(el, meta) {
    if (!el || !meta) return;
    const was = this.planAt;
    // (the strip that was open under a row of this book opens again)
    this.planAt = { el, id: meta.id, sig: null, open: was && was.id === meta.id ? was.open : null, syncs: 0, nums: null, own: null };
    this.planDraw();
  }

  /** The book whose list stands, as it is now: after the library was read anew a book's record is another object. */
  planMeta() {
    const at = this.planAt;
    if (!at) return null;
    const r = this.app.reader;
    if (r.isOpen && r.meta && r.meta.id === at.id) return r.meta;
    return this.app.metas.find((m) => m.id === at.id) || null;
  }

  /** The page that book is at: where it lies open, or where it was left. */
  planPage(meta) {
    const r = this.app.reader;
    return r.isOpen && r.meta && r.meta.id === meta.id ? r.pageHere() : pageOf(fromOf(meta), meta.pages, meta.spread || 0);
  }

  /** A row of the list, by its part's key. */
  planLi(k) {
    return [...this.planAt.el.querySelectorAll('.pl-row')].find((li) => li.dataset.k === k) || null;
  }

  /** Everything but the rows. It is made once; from then on planSync keeps it up to date. */
  planDraw() {
    const at = this.planAt;
    const meta = this.planMeta();
    const { study } = this.app;
    at.sig = null;
    if (!meta) return at.el.replaceChildren(); // (the book is gone)
    // (before the study layer has read its records there is nothing to show: onPlan('load') comes here again)
    if (!study || !study.loaded) return void (at.el.innerHTML = '<p class="quiet" id="pl-wait">Reading your records…</p>');
    at.el.innerHTML = `<div class="pl">
      <p class="pl-sum" id="pl-sum" aria-live="polite"></p>
      <p class="quiet" id="pl-time"></p>
      <div class="seg" id="pl-deep" role="radiogroup" aria-label="How deep the list goes">${DEPTHS.map(([d, name, full]) => `<button type="button" role="radio" data-deep="${d}" aria-checked="false" aria-label="${full}" title="${full}">${name}</button>`).join('')}</div>
      <details id="pl-dates"><summary>${ICON.right}<span>Read-by dates</span></summary>
        <div class="line"><span>Finish by</span>${dateField('pl-end', 'Finish by', study.today())}</div>
        <button type="button" class="btn main" data-act="pl-spread">Set the dates</button>
        <div class="confirm" data-ask="pl-clear"><button type="button" class="btn" data-act="pl-clear">Clear the dates</button><button type="button" class="btn red" data-act="pl-clear-yes" hidden>Clear them</button><button type="button" class="btn" data-act="pl-clear-no" hidden>Keep them</button></div>
        <p class="quiet" id="pl-dates-say" role="status" hidden></p>
      </details>
      <p class="quiet" id="pl-none" hidden>This book names no chapters. Add parts of your own.</p>
      <ul class="rows pl-list" id="pl-list"></ul>
      <details id="pl-own"><summary>${ICON.right}<span>Add a part</span></summary>
        <div class="card"><input id="pl-own-title" placeholder="Title" aria-label="Title of the part" maxlength="200" autocomplete="off" enterkeyhint="next"><div class="pl-range"><input id="pl-own-from" placeholder="First page" aria-label="First page, as it is printed" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="next"><input id="pl-own-to" placeholder="Last page" aria-label="Last page, as it is printed" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done"></div></div>
        <p class="quiet" id="pl-own-nums" hidden></p>
        <button type="button" class="btn main" data-act="pl-own-add">Add it</button>
        <p class="quiet" id="pl-own-say" role="status" hidden></p>
      </details>
    </div>`;
    const q = (sel) => at.el.querySelector(sel);
    for (const d of at.el.querySelectorAll('details')) d.addEventListener('toggle', () => d.open && d.scrollIntoView({ block: 'nearest' })); // (at the foot of the list it would open out of sight)
    typing(q('#pl-end'));
    typing(q('#pl-own-title'), () => q('#pl-own-from').focus());
    typing(q('#pl-own-from'), () => q('#pl-own-to').focus());
    typing(q('#pl-own-to'), () => this.planAdd());
    ask(at.el, 'pl-clear', () => {
      this.planDo(() => study.clearDates(this.planMeta()));
      q('#pl-dates-say').hidden = true; // (what it said of days that stayed is over)
      // (asked and answered: the row is as it was)
      const [bin, yes, no] = q('[data-ask="pl-clear"]').children;
      bin.hidden = false;
      yes.hidden = no.hidden = true;
    });
    // the day to finish by: the last one of the days that were laid, as long as it is not past
    study.rows(meta); // (its record is made to fit first)
    const { due = {}, hand = {} } = study.rec(meta.id);
    const last = Math.max(...Object.keys(due).filter((k) => !hand[k]).map((k) => due[k]));
    if (last >= study.today()) dayInto(q('#pl-end'), last);
    this.planSync();
    // a book with nothing in its list: in its own panel the way to add a part stands open
    if (!q('.pl-row') && this.panelMode === 'book') q('#pl-own').open = true;
  }

  /** The rows, made anew: only when they are other rows than before (another depth, a part added or removed, an
   *  outline that was read late). Where the panel is scrolled to stays, and so does the open strip. */
  planRows(rows, rtl) {
    const at = this.planAt;
    const list = at.el.querySelector('#pl-list');
    const top = this.panelBody.scrollTop;
    list.innerHTML = rows
      .map(
        (row) => `<li class="pl-row" data-k="${esc(row.k)}" data-d="${Math.min(3, row.depth)}"><div class="pl-line"><label class="pl-tick"><input type="checkbox" aria-label="Read: ${esc(row.title)}"><span class="tick" aria-hidden="true">${ICON.check}</span></label><button type="button" class="pl-go" data-page="${esc(firstOf(row, rtl))}" title="${esc(row.title)}"><span class="w"><b>${esc(row.title)}</b><small><span></span><span></span><span></span></small><span class="meter" aria-hidden="true"><i style="width:0"></i></span></span></button><button type="button" class="ib" data-act="pl-more" aria-expanded="false" aria-label="More: ${esc(row.title)}" title="More">${ICON.dots}</button></div></li>`,
      )
      .join('');
    this.panelBody.scrollTop = top;
    const { open } = at;
    at.open = null;
    if (open != null) this.planStrip(open);
  }

  /** What the list shows is put right where it stands. */
  planSync() {
    const at = this.planAt;
    if (!at || !at.el.isConnected) return;
    const meta = this.planMeta();
    const { study } = this.app;
    const box = at.el.querySelector('.pl');
    // (the book is gone, the records are not read yet, or nothing is drawn yet: planDraw knows what stands then)
    if (!meta || !study || !study.loaded || !box) return this.planDraw();
    at.syncs++;
    const v = study.planOf(meta);
    const rec = study.rec(meta.id);
    const today = study.today();
    const rtl = !!meta.rtl;
    const q = (sel) => box.querySelector(sel);
    const list = q('#pl-list');

    const sig = (rtl ? 'rtl\n' : '') + v.rows.map((r) => `${r.k}\t${r.depth}\t${r.from}\t${r.to}\t${r.own ? 1 : 0}\t${r.title}`).join('\n');
    if (sig !== at.sig) {
      // (a date being typed under a row is kept first: it is saved as its field is left, and that comes here again)
      if (list.contains(document.activeElement)) {
        document.activeElement.blur();
        if (!list.contains(document.activeElement)) return this.planSync();
      }
      at.sig = sig;
      this.planRows(v.rows, rtl);
    }

    // the head
    const none = !v.rows.length;
    q('#pl-none').hidden = !none;
    q('#pl-sum').hidden = q('#pl-dates').hidden = none;
    put(q('#pl-sum'), `${v.read} of ${v.parts} read${v.pagesLeft ? ` · ${pageCount(v.pagesLeft)} left · ${toRead(v.secsLeft)}` : ''}`);
    const secs = study.bookSecs(meta.id);
    q('#pl-time').hidden = !(secs >= 60);
    put(q('#pl-time'), `${readFor(secs)} so far`);
    const deep = q('#pl-deep');
    const now = Math.min(v.deep, v.deepMax);
    deep.hidden = none || v.deepMax < 1;
    deep.lastElementChild.hidden = v.deepMax < 2;
    for (const b of deep.children) b.setAttribute('aria-checked', String(+b.dataset.deep === (now > 1 ? 3 : now)));
    q('[data-act="pl-clear"]').disabled = !Object.keys(rec.due || {}).length;
    // (a page typed by the number printed on it would be taken for another one as long as those are not known: js/words.js)
    const r = this.app.reader;
    const known = namesKnown(meta);
    q('#pl-own-nums').hidden = known;
    if (!known) put(q('#pl-own-nums'), r.isOpen && r.meta.id === meta.id ? 'Study Shelf is still reading the page numbers printed in this book. Type them as they are printed: the part finds its pages as soon as that is done.' : 'Study Shelf reads the page numbers printed in a book when you first open it. Type them as they are printed: the part finds its pages then.');

    // the rows
    const nums = new Numbers(meta);
    at.nums = meta.nums; // (what the pages are called by: when that is other, planHere comes here again)
    at.own = meta.own;
    const lis = list.children;
    const all = study.rows(meta);
    const read = doneAll(rec, all);
    const dates = rec.due || {};
    v.rows.forEach((row, n) => {
      const li = lis[n];
      const done = !!v.done[n];
      let due = dates[row.k];
      let of = '';
      if (due == null && row.depth === v.deep && !done) {
        // (dates that were given to what is under it, which is not shown at this depth: the first of them)
        const days = under(all, row.i).filter((i) => !read[i]).map((i) => dates[all[i].k]).filter(Number.isFinite);
        if (days.length) [due, of] = [Math.min(...days), 'next part '];
      }
      li.classList.toggle('pl-done', done);
      li.querySelector('input').checked = done;
      const [pp, time, when] = li.querySelector('small').children;
      put(pp, pagesOf(nums, row, rtl));
      put(time, v.secs[n] >= 60 ? readFor(v.secs[n]) : '');
      // (what is read is not waited for any more)
      put(when, due == null || done ? '' : of + readBy(due, today));
      when.classList.toggle('pl-late', due != null && !done && due < today);
      li.querySelector('.meter i').style.width = `${Math.round(100 * Math.min(1, Math.max(0, v.seen[n] || 0)))}%`;
    });
    this.planStripSync();
    this.planHere();
  }

  /** Something is changed through the study layer. Study says so itself when it did change (onPlan); when it did not,
   *  or when it failed, the list is put right all the same: a tick that did not take is not left ticked. */
  planDo(go) {
    const at = this.planAt;
    const n = at.syncs;
    try {
      go();
    } finally {
      if (this.planAt === at && at.syncs === n) this.planSync();
    }
  }

  /** The study layer says something changed (ui-study.js: onStudy passes it on). `id`: the book; none: any. */
  onPlan(kind, id) {
    const at = this.planAt;
    if (!at || this.panel.hidden || !at.el.isConnected) return;
    if (kind !== 'load' && id != null && id !== at.id) return;
    if (kind === 'recall' || kind === 'set') return this.planStripSync(); // (the open strip says when a part is asked back)
    if (kind !== 'load' && kind !== 'plan' && kind !== 'time') return; // (of cards nothing is shown here)
    this.planSync();
  }

  /** The row you are in is marked, and the mark goes along as pages are turned (ui.js: updateReaderBar). */
  planHere() {
    const at = this.planAt;
    if (!at || this.panel.hidden || !at.el.isConnected) return;
    const list = at.el.querySelector('#pl-list');
    const meta = this.planMeta();
    const { study } = this.app;
    if (!list || !meta || !study || !study.loaded) return;
    // (the pages have got other names: js/words.js readNumbers and numberPage end in updateBar, which comes here)
    if (meta.nums !== at.nums || meta.own !== at.own) return this.planSync();
    const now = list.children[study.rowAt(meta, this.planPage(meta))] || null;
    const was = list.querySelector('.here');
    if (was === now) return;
    if (was) was.classList.remove('here');
    if (now) now.classList.add('here');
  }

  // ------------------------------------------------------------------ under a row
  /** The strip under a row: by when to read it, its pages as a PDF, and for a part of your own the way to take it off
   *  the list. One at a time; asked for where it is open, it shuts. show: the list moves so that it is in view. */
  planStrip(k, show = false) {
    const at = this.planAt;
    const list = at.el.querySelector('#pl-list');
    // (a date being typed under the other row is kept: it is saved as its field is left)
    if (list.contains(document.activeElement) && document.activeElement.matches('.pl-strip input')) document.activeElement.blur();
    const old = list.querySelector('.pl-strip');
    if (old) {
      old.parentNode.querySelector('[data-act="pl-more"]').setAttribute('aria-expanded', 'false');
      old.remove();
    }
    const was = at.open;
    at.open = null;
    const li = this.planLi(k);
    const meta = this.planMeta();
    const row = meta && this.app.study.planOf(meta).rows.find((r) => r.k === k);
    if (was === k || !li || !row) return;
    at.open = k;
    li.querySelector('[data-act="pl-more"]').setAttribute('aria-expanded', 'true');
    li.insertAdjacentHTML(
      'beforeend',
      `<div class="pl-strip">
        <div class="line"><span class="pl-when"></span><span class="pl-set">${dateField('pl-due', 'Read by')}<button type="button" class="ib" data-act="pl-nodate" aria-label="No date" title="No date">${ICON.close}</button></span></div>
        <p class="quiet" id="pl-due-say" role="status" hidden></p>
        <p class="quiet" id="pl-recall" hidden></p>
        ${this.studyPagesPdf ? `<button type="button" class="btn" data-act="pl-pdf">${window.folioNative ? 'Copy' : 'Save'} the pages as a PDF</button>` : ''}
        ${row.own ? binRow('pl-drop', 'Remove this part', 'Remove it') : ''}
      </div>`,
    );
    const strip = li.lastElementChild;
    typing(strip.querySelector('#pl-due'));
    if (row.own) ask(strip, 'pl-drop', () => this.planDo(() => this.app.study.removeOwn(this.planMeta(), k)));
    this.planStripSync();
    if (show) li.scrollIntoView({ block: 'nearest' }); // (under the last row in view it would open out of sight)
  }

  /** The open strip says what holds now. */
  planStripSync() {
    const at = this.planAt;
    const strip = at.el.querySelector('.pl-strip');
    if (!strip) return;
    const due = (this.app.study.rec(at.id).due || {})[at.open];
    const when = strip.querySelector('.pl-when');
    // (an empty date field shows today's date in grey: the words beside it say that none is set)
    put(when, due == null ? 'No date set' : 'Read by');
    when.classList.toggle('quiet', due == null);
    strip.querySelector('[data-act="pl-nodate"]').hidden = due == null;
    const f = strip.querySelector('#pl-due');
    if (document.activeElement !== f) dayInto(f, due ?? null);
    // (how the recall stands that its tick began)
    const { study } = this.app;
    const r = study.set.recall === false ? null : (study.rec(at.id).recall || {})[at.open];
    const tell = strip.querySelector('#pl-recall');
    tell.hidden = !r;
    if (r) put(tell, !r.done ? `Recall ${r.step + 1} of ${LADDER.length} ${r.due <= study.today() ? 'is due' : say.on(r.due, study.today())}` : r.step < LADDER.length ? 'Not asked for any more. Tick it anew to change that.' : `Recalled ${LADDER.length} times`);
  }

  // ------------------------------------------------------------------ what is done in it
  planClick(e) {
    const at = this.planAt;
    if (!at || !at.el.contains(e.target)) return;
    const b = e.target.closest('button');
    const meta = this.planMeta();
    const { study } = this.app;
    if (!b || !at.el.contains(b)) return;
    if (!meta || !study) return this.planSync(); // (the book is gone: so is its list)
    const li = b.closest('.pl-row');
    const k = li && li.dataset.k;
    if (b.dataset.deep) return this.planDo(() => study.setDeep(meta, +b.dataset.deep));
    switch (b.dataset.act) {
      case 'pl-more':
        return this.planStrip(k, true);
      case 'pl-nodate':
        at.el.querySelector('#pl-dates-say').hidden = true; // (what it said of days that stayed may not be so any more)
        return this.planDo(() => study.setDue(meta, k, null));
      case 'pl-pdf':
        return this.planPdf(b, k);
      case 'pl-spread':
        return this.planSpread();
      case 'pl-own-add':
        return this.planAdd();
    }
    // (a row's own button carries data-page: the panel it stands in goes there, ui-book.js goInBook or ui-panel.js goPage)
  }

  planChange(e) {
    const at = this.planAt;
    const f = e.target;
    if (!at || !at.el.contains(f)) return;
    const meta = this.planMeta();
    const { study } = this.app;
    if (!meta || !study) return this.planSync(); // (the book is gone: so is its list)
    if (f.type === 'checkbox') {
      const { k } = f.closest('.pl-row').dataset;
      this.planDo(() => study.tick(meta, k, f.checked));
      // (ticked with the pointer: the keyboard goes back to the book, and Space turns its page again)
      if (document.activeElement === f && !ringed(f)) f.blur();
      return;
    }
    if (f.classList.contains('pl-date')) f.classList.toggle('empty', !f.value);
    if (f.id !== 'pl-due') return;
    const day = dayIn(f, study.today());
    const no = at.el.querySelector('#pl-due-say');
    no.hidden = day !== undefined;
    if (day === undefined) return put(no, noDay(f));
    this.planDo(() => study.setDue(meta, at.open, day));
  }

  /** Space and Enter on a button of the list that shows the ring of the keyboard press that button, and nothing else:
   *  left to js/main.js onKey they would turn a page or open a book instead. A button that was only clicked has no
   *  ring, and the keys stay the book's, as everywhere in the app. Esc on a tick shuts the panel, as it does anywhere else
   *  in it (a tick is an INPUT, and onKey leaves those alone). */
  planKey(e) {
    const at = this.planAt;
    const t = e.target;
    if (!at || !at.el.contains(t)) return;
    if ((e.key !== ' ' && e.key !== 'Enter') || e.metaKey || e.ctrlKey || e.altKey) return;
    if (t.matches('button, summary') && ringed(t)) e.stopPropagation();
  }

  /** A part's pages as a PDF: the hand-off does it (js/study/handoff.js, through ui.studyPagesPdf). */
  planPdf(b, k) {
    const meta = this.planMeta();
    const row = this.app.study.planOf(meta).rows.find((r) => r.k === k);
    if (!row || !this.studyPagesPdf) return;
    b.disabled = true; // (not twice at once)
    Promise.resolve(this.studyPagesPdf(meta, row))
      .catch((err) => console.error(err))
      .finally(() => (b.disabled = false));
  }

  /** Read-by dates for all that is unticked, from today to the day picked. */
  planSpread() {
    const at = this.planAt;
    const meta = this.planMeta();
    const { study } = this.app;
    if (!meta || !study) return this.planSync(); // (the book is gone: so is its list)
    const today = study.today();
    const no = at.el.querySelector('#pl-dates-say');
    const tell = (msg) => {
      put(no, msg);
      no.hidden = !msg;
    };
    const f = at.el.querySelector('#pl-end');
    const last = dayIn(f, today);
    if (last === null) return tell('Pick the day to finish by');
    if (last === undefined) return tell(noDay(f));
    if (last < today) return tell('That day is past');
    const v = study.planOf(meta);
    if (v.read >= v.parts) return tell('Nothing is left to read');
    this.planDo(() => study.planDates(meta, last));
    // (the rows show their days. Only of those that stayed as they were something is said)
    const rec = study.rec(meta.id);
    const rows = study.rows(meta);
    const read = doneAll(rec, rows);
    const kept = rows.filter((r, i) => rec.hand[r.k] && !read[i]).length;
    tell(kept ? `${kept} ${kept === 1 ? 'day you set by hand stays as it is' : 'days you set by hand stay as they are'}` : '');
  }

  /** A part of your own: a title, and its pages by the names that are printed on them. */
  planAdd() {
    const at = this.planAt;
    const meta = this.planMeta();
    const { study } = this.app;
    if (!meta || !study) return this.planSync(); // (the book is gone: so is its list)
    const q = (id) => at.el.querySelector(`#${id}`);
    const [title, from, to, no] = [q('pl-own-title'), q('pl-own-from'), q('pl-own-to'), q('pl-own-say')];
    const tell = (msg, f) => {
      put(no, msg);
      no.hidden = false;
      f.focus();
    };
    const nums = new Numbers(meta);
    const known = namesKnown(meta);
    const none = (f) => (known ? `No page is called “${f.value.trim()}”` : `Study Shelf does not know a page “${f.value.trim()}” yet`);
    const name = title.value.trim().replace(/\s+/g, ' ').slice(0, 200);
    if (!name) return tell('Give it a title', title);
    if (!from.value.trim()) return tell('Type its first page', from);
    const a = pageTyped(nums, from.value, this.planPage(meta));
    if (a == null) return tell(none(from), from);
    const b = to.value.trim() ? pageTyped(nums, to.value, a, true, !!meta.rtl) : a;
    if (b == null) return tell(none(to), to);
    // (as long as the printed numbers are not known, what was typed is kept with it: study.js, fit)
    const part = { title: name, from: Math.min(a, b), to: Math.max(a, b), ...(!known && { typed: [from.value.trim(), to.value.trim()] }) };
    let k = null;
    this.planDo(() => (k = study.addOwn(meta, part)));
    if (k == null) return void (no.hidden = true); // (it was not taken: what was typed stays, and nothing is claimed)
    title.value = from.value = to.value = '';
    // (said back, with the pages as they were understood)
    tell(`Added “${name}”, ${a === b ? 'page' : 'pages'} ${pagesOf(nums, part, !!meta.rtl)}`, title);
  }
}
