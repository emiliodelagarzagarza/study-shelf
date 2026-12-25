// The study side of the interface: the bar's button that says how much is due, and the panel behind it (today, your
// books, your questions); a sticky note made into a question; the lines Study has in the settings; and the ways out to
// the tutor: a part's pages as a PDF, a picture, a text. Mixed into UI (ui.js) like its other parts. What it shows it
// asks of app.study (js/study/study.js); what is pure about it is in js/study/handoff.js.
import { ICON, nameIt } from './icons.js';
import * as store from './store.js';
import { Numbers } from './text.js';
import { $, anew, choose, esc } from './ui-common.js';
import { dateOf, dayOf } from './study/schedule.js';
import * as say from './study/say.js';
import { UNREAD } from './study/study.js';
import { byShelf, pageWords, pagesPdf, pagesWords, questionsOf, questionsText, recallText } from './study/handoff.js';

const TABS = ['today', 'books', 'ask'];
const DAYS = 14; // days of reading time, a bar each
// How times and days are written is say.js's business. These four lines are all this file asks of it.
const long = (secs) => say.time(secs); // '50 min', '1 h 12 min': time that was read
const about = (secs) => say.about(secs); // 'about 25 min': time it will take to read
const readBy = (day, today) => say.due(day, today); // 'by Monday', 'by 31 Dec', 'today', '3 days late': the day a part is to be read by
const ago = (days) => say.gap(days); // 'today', 'yesterday', '5 days ago': a day, counted from today
// say.js writes a time to the nearest minute. Less than half of one would stand there as 0 min, so it is not shown at all.
const told = (secs) => secs >= 30;
const most = (n) => (n > 999 ? '999+' : String(n));
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const bytes = (n) => (n > 1e6 ? `${(n / 1e6).toFixed(n > 1e7 ? 0 : 1)} MB` : `${Math.max(1, Math.round((n || 0) / 1e3))} KB`); // (as the settings write a size: ui-panel.js)
const line = (words) => `<div class="line"><span class="quiet">${words}</span></div>`; // (where there is nothing to show: one quiet line)

/** Is a part read: ticked itself, or everything under it is. (Only for the count that is made here when Study has no
 *  planOf; where it has, the plan's own rule counts.) */
const isRead = (rows, rec, i) => (rec.done || {})[rows[i].k] != null || (rows[i].kids.length > 0 && rows[i].kids.every((j) => isRead(rows, rec, j)));

/** The pages a part takes, as the PDF counts them, the lower first. whole: with the page its successor begins on
 *  (row.end), as the part is handed over. (Whichever way round a book that is read from the right keeps them.) */
const span = (row, whole = false) => {
  const ends = [row.from, row.to, whole ? row.end ?? row.to : row.to];
  return [Math.min(...ends), Math.max(...ends)];
};

/** What pages a … b (a ≤ b) are called, in the order they are read: "51–80", or "51". */
const pagesOf = (meta, nums, a, b) => (a === b ? nums.name(a) : meta.rtl ? `${nums.name(b)}–${nums.name(a)}` : `${nums.name(a)}–${nums.name(b)}`);

/** A picture as PNG, which is what a browser's clipboard takes. */
async function asPng(blob) {
  if (blob.type === 'image/png') return blob;
  const pic = await createImageBitmap(blob);
  const c = document.createElement('canvas');
  c.width = pic.width;
  c.height = pic.height;
  c.getContext('2d').drawImage(pic, 0, 0);
  if (pic.close) pic.close();
  return new Promise((done, fail) => c.toBlob((b) => (b ? done(b) : fail(new Error('no picture'))), 'image/png'));
}

export class StudyUI {
  initStudy() {
    this.studyTab = 'today';
    this.studyAll = false; // the answered questions are listed too
    $('study-btn').addEventListener('click', () => this.studyToggle());
    // whatever of ours stands in the panel (the Study panel, a shelf's questions) is listened to here, once: the panel's
    // body stays while what is in it comes and goes
    this.panelBody.addEventListener('click', (e) => this.studyClicked(e));
    this.panelBody.addEventListener('change', (e) => this.studyChanged(e));
    // (Enter and Space on one of our buttons press that button; they are not the shelf's, which would open a book: main.js, onKey)
    this.panelBody.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && e.target.closest(this.panelMode === 'study' ? 'button' : '.sy button') && e.stopPropagation());
    this.syncStudy();
  }

  // ------------------------------------------------------------------ the bar's button
  /** How much is due today (cards, and chapters to recall): beside the button and in its name. (The same number on
   *  the Dock is Study's to keep: study.js, sync.) */
  syncStudy() {
    const s = this.app.study;
    const c = s ? s.counts() : null;
    const n = c ? (c.cards || 0) + (c.recalls || 0) : 0;
    const text = n ? most(n) : '';
    if (text === this.studyShown) return;
    this.studyShown = text;
    $('study-due').textContent = text;
    nameIt($('study-btn'), n ? `Study: ${text} due` : 'Study');
  }

  /** The button is down while its panel is open. (ui-panel.js: openPanel, closePanel) */
  studyPressed() {
    $('study-btn').setAttribute('aria-pressed', String(this.panelMode === 'study'));
  }

  /** The button, and the key s on the shelf: open the panel, or shut it again. → false if there was nothing to do. */
  studyToggle() {
    if (this.reviewing) return false; // (the review lies over everything, and every key is its own: ui-review.js)
    if (this.panelMode === 'study') this.closePanel();
    else if (this.reading || $('study-btn').disabled || !this.app.study) return false;
    else this.openStudy();
    return true;
  }

  /** Something changed in what is studied (study.js says so after every change): the count, the panel if it is open,
   *  and then the lists of chapters, of cards and the review, each of which looks after itself. */
  onStudy(kind, id) {
    if (kind !== 'time') this.syncStudy(); // (reading time changes nothing that is due)
    // (whether what is done here can be saved: said when that changes, for the Study panel, which says it too, is seldom open,
    // and again of each change made while it cannot be)
    const { safe } = this.app.study;
    const other = this.studySafe !== safe;
    if (other ? this.studySafe != null || !safe : !safe && kind !== 'time' && kind !== 'load') this.app.unsaved(safe, true, this.app.study.kept ? '' : UNREAD);
    this.studySafe = safe;
    // (many changes may come in one go, a plan's dates for one: the panel is written once, after them)
    if (!this.studyStale) {
      this.studyStale = true;
      queueMicrotask(() => {
        this.studyStale = false;
        this.studyFill();
      });
    }
    if (this.onPlan) this.onPlan(kind, id);
    if (this.onCards) this.onCards(kind, id);
    if (this.onReview) this.onReview(kind, id);
  }

  /** A book has opened (ui-panel.js: onOpened): the panel belongs to the shelf, and a question that was on its way to
   *  its note gets there once the last leaves have fallen. */
  studyOpened() {
    if (this.panelMode === 'study') this.closePanel();
    const want = this.studyNote;
    this.studyNote = null;
    const r = this.app.reader;
    if (!want || performance.now() > want.until || !r.isOpen || r.meta.id !== want.book) return;
    const note = (r.meta.notes || []).find((n) => n.id === want.note);
    if (!note) return;
    const { visit } = r;
    const until = performance.now() + 8000;
    const look = () => {
      if (r.visit !== visit || r.phase !== 'reading' || performance.now() > until) return;
      if (r.flights.length || r.fan) setTimeout(look, 90);
      else r.goToNote(note);
    };
    setTimeout(look, 90);
  }

  // ------------------------------------------------------------------ the panel
  /** Today, your books, your questions. `tab`: 'today', 'books' or 'ask' (the one seen last, if none is named). */
  openStudy(tab = this.studyTab) {
    if (!this.app.study) return;
    if (!TABS.includes(tab)) tab = 'today';
    this.studyAll = false;
    const t = (id, icon, name) => `<button type="button" role="tab" data-tab="${id}" aria-label="${name}" title="${name}">${ICON[icon]}</button>`;
    const body = this.openPanel(
      'study',
      'Study',
      `<div class="seg" role="tablist">${t('today', 'clock', 'Today')}${t('books', 'shelf', 'Books')}${t('ask', 'ask', 'Questions')}</div>
       ${TABS.map((id) => `<div class="sy" id="sy-${id}" data-pane="${id}"></div>`).join('')}`,
    );
    this.tabs(body, tab, (now) => {
      this.studyTab = now;
      this.studyFill();
      this.panelBody.scrollTop = 0;
    });
  }

  /** The pane that shows, written anew where it stands: the panel stays scrolled to where it was. */
  studyFill() {
    if (this.panelMode !== 'study' || !this.app.study) return;
    const pane = this.panelBody.querySelector(`[data-pane="${this.studyTab}"]`);
    if (!pane) return;
    const top = this.panelBody.scrollTop;
    // (questions are kept with the books; the rest waits for Study's records, which are read in the app's first moments)
    const { safe, kept } = this.app.study;
    const lost = safe === false ? `<p class="quiet sy-lost" role="status">${kept ? 'What you do here cannot be saved right now. Check that this computer has room left. Study Shelf keeps trying; what is still not saved when you quit is lost.' : `${UNREAD}.`}</p>` : '';
    const html =
      lost +
      (this.studyTab === 'ask' ? this.questionList(this.questionGroups(), true) : this.app.study.loaded === false ? `<section>${line('Reading your records…')}</section>` : this.studyTab === 'books' ? this.studyBooks() : this.studyToday());
    anew(pane, () => (pane.innerHTML = html));
    this.panelBody.scrollTop = top;
  }

  /** Today: what is due, what is to be read by a date that is near, how long you have read. */
  studyToday() {
    const app = this.app;
    const s = app.study;
    const c = s.counts();
    const today = s.today();
    const due = (n, one, many, none, act, label, main) =>
      n ? `<div class="line"><span>${count(n, one, many)}</span><button type="button" class="btn${main ? ' main' : ''} sy-s" data-act="${act}">${label}</button></div>` : line(none);

    // parts with a date that is past or within the week, and not read yet: the earliest first (Study lists them, and
    // counts by the same list)
    const nums = new Map();
    const read = s.partsDue().map(({ meta: m, row, day, late }) => {
      if (!nums.has(m.id)) nums.set(m.id, new Numbers(m));
      const [a, b] = span(row);
      // (what has lain open, or is ticked, takes no more time)
      const left = s.pagesLeft(m, row);
      const todo = left ? `${about(left * s.pace(m.id))}${left < b - a + 1 ? ' left' : ''}` : 'every page seen';
      // (data-go: the page it begins on. The plan's rows say which, row.at; a row without it begins on its first page,
      // the higher one in a book that is read from the right)
      return `<li><button type="button" data-go="${esc(row.at ?? (m.rtl ? b : a))}" data-book="${esc(m.id)}"><span class="w"><b>${esc(row.title)}</b><small>${esc(pagesOf(m, nums.get(m.id), a, b))} · ${esc(todo)} · ${esc(m.title)}</small></span><span class="n${late ? ' sy-late' : ''}">${esc(readBy(day, today))}</span></button></li>`;
    });

    // the last fourteen days, a bar each; this week's (from Monday) stand out
    const monday = today - ((dateOf(today).getDay() + 6) % 7);
    const days = [];
    for (let d = today - DAYS + 1; d <= today; d++) days.push({ d, secs: s.secsOn(d) || 0 });
    const top = Math.max(1800, ...days.map((x) => x.secs)); // (a full bar is half an hour at least)
    const week = days.reduce((sum, x) => sum + (x.d >= monday ? x.secs : 0), 0);
    const bars = days.map(({ d, secs }) => `<i${d >= monday ? ' class="now"' : ''} style="height:${told(secs) ? Math.max(4, Math.round((100 * secs) / top)) : 0}%" title="${esc(say.cap(ago(d - today)))}: ${esc(long(secs))}"></i>`).join('');

    return `<section>${due(c.cards, 'card due', 'cards due', 'No cards due', 'review', 'Review', true)}${s.set && s.set.recall === false ? '' : due(c.recalls, 'chapter to recall', 'chapters to recall', 'No chapters to recall', 'recall', 'Recall', !c.cards)}</section>
      <section><h3>To read</h3>${read.length ? `<ul class="rows books">${read.join('')}</ul>` : line('No reading due in the next 7 days')}</section>
      <section><h3>Time read</h3>${
        days.some((x) => told(x.secs))
          ? `<div class="line"><span>Today</span><span class="quiet">${esc(long(days[DAYS - 1].secs))}</span></div><div class="line"><span>This week</span><span class="quiet">${esc(long(week))}</span></div><div class="sy-days" role="img" aria-label="${esc(`Time read, day by day: ${days.filter((x) => told(x.secs)).map((x) => `${ago(x.d - today)} ${say.spoken(x.secs)}`).reverse().join(', ')}`)}">${bars}</div>`
          : line(`No reading time in the last ${DAYS} days`)
      }</section>`;
  }

  /** Your books, shelf by shelf: those in which anything was read, planned or made into cards. */
  studyBooks() {
    const app = this.app;
    const s = app.study;
    const of = new Map(); // what there is to say of each book that has anything
    for (const m of app.metas) {
      const rec = s.rec(m.id);
      const cards = s.cardsOf(m.id).length;
      const secs = s.bookSecs(m.id) || 0;
      if (!(cards || told(secs) || Object.keys(rec.done || {}).length || Object.keys(rec.due || {}).length || (rec.own || []).length)) continue;
      // (how many parts, and how many of them read: the sum that heads the Chapters list, where Study has it, so that
      // both say the same; else counted here, over the parts that have nothing under them, so none is counted twice)
      const sum = s.planOf ? s.planOf(m) : null;
      const rows = sum ? null : s.rows(m);
      const ends = sum ? null : rows.map((_, i) => i).filter((i) => !rows[i].kids.length);
      // (drill: how many a drill would ask, which are not those put aside, nor those with a side still empty)
      of.set(m.id, { cards, drill: cards ? s.queue({ book: m.id, drill: true }).length : 0, secs, total: sum ? sum.parts : ends.length, read: sum ? sum.read : ends.filter((i) => isRead(rows, rec, i)).length, due: cards ? s.queue({ book: m.id }).length : 0 });
    }
    const groups = byShelf(app.metas, app.shelves, (m) => of.has(m.id));
    if (!groups.length) return `<section>${line('Nothing studied yet')}</section>`;
    const drill = (key, id, name) => `<button type="button" class="btn sy-s" data-act="drill" data-${key}="${esc(id)}" aria-label="Drill: ${esc(name)}">Drill</button>`;
    return groups
      .map((g) => {
        const name = g.id ? g.name : app.shelves.length ? 'Not on a shelf' : '';
        const cards = g.books.some((m) => of.get(m.id).drill);
        return `<section>${name ? `<div class="line"><h3>${esc(name)}</h3>${g.id && cards ? drill('shelf', g.id, name) : ''}</div>` : ''}<ul class="rows books">${g.books
          .map((m) => {
            const x = of.get(m.id);
            const said = [x.total ? `${x.read} of ${x.total} read` : '', x.cards ? `${count(x.cards, 'card')}${x.due ? `, ${x.due} due` : ''}` : '', told(x.secs) ? long(x.secs) : ''].filter(Boolean).join(' · ');
            return `<li class="sy-book"><button type="button" data-act="details" data-book="${esc(m.id)}"><span class="w"><b>${esc(m.title)}</b><small>${esc(said)}</small>${x.total ? `<span class="meter"><i style="width:${Math.round((100 * x.read) / x.total)}%"></i></span>` : ''}</span></button>${x.drill ? drill('book', m.id, m.title) : ''}</li>`;
          })
          .join('')}</ul></section>`;
      })
      .join('');
  }

  /** A book opened from the panel, at a page. */
  studyOpen(id, page) {
    const app = this.app;
    const r = app.reader;
    this.closePanel();
    // (one that is just being shut does not answer: it is asked for again once it has shut, as another book would be:
    // main.js, openBookById and onReaderClosed)
    if (r.isOpen && r.phase === 'closing' && r.meta.id === id) app.pending = { id, page };
    else app.openBookById(id, page);
  }

  /** A click on something of ours in the panel (the Study panel, a shelf's questions). */
  studyClicked(e) {
    if (this.panelMode !== 'study' && this.panelMode !== 'shelf') return;
    const b = e.target.closest('button');
    if (!b || !b.closest('.sy')) return;
    const { act, book, shelf, note, go } = b.dataset;
    if (go) this.studyOpen(book, +go); // (to where a part begins; not by data-page, which the details of a book answer to: ui-panel.js, goPage)
    else if (act === 'review' || act === 'recall') this.openReview && this.openReview({ kind: act === 'review' ? 'cards' : 'recall' });
    else if (act === 'drill') this.openReview && this.openReview({ kind: 'cards', ...(shelf ? { shelf } : { book }), drill: true });
    else if (act === 'details') {
      const meta = this.app.metas.find((m) => m.id === book);
      if (!meta) return;
      this.app.selectBook(book); // (the book it is about comes to the front, as it does from the list of every book)
      this.openDetails(meta);
    } else if (act === 'note') this.questionGo(book, note);
    else if (act === 'copy') this.questionCopy(shelf || null);
    else if (act === 'answered') {
      this.studyAll = !this.studyAll;
      this.questionRefresh();
    }
  }

  /** A tick: a question answered. And in a shelf's panel, a book put on the shelf or taken off it. */
  studyChanged(e) {
    const c = e.target;
    if (!c.matches || !c.matches('input[type="checkbox"]')) return;
    if (c.closest('.sy') && c.dataset.note) return this.questionAnswer(c.dataset.book, c.dataset.note, c.checked);
    if (this.panelMode !== 'shelf' || !c.dataset.id || !this.panelBody.querySelector('.checks')) return;
    // (the shelf's questions come and go with the book; the list of books stays where it is under the finger)
    const top = c.getBoundingClientRect().top;
    this.questionShelf(this.panelBody, this.studyShelf, true);
    this.panelBody.scrollTop += c.getBoundingClientRect().top - top;
  }

  // ------------------------------------------------------------------ questions
  /** A book's record as it is being written: the open book's is the reader's own (the library's may be an older copy). */
  studyMeta(id) {
    const r = this.app.reader;
    return r.isOpen && r.meta.id === id ? r.meta : this.app.metas.find((m) => m.id === id) || null;
  }

  /** Your questions, the answered among them, by shelf and book: [{ id, name, books: [{ meta, notes }] }].
   *  only: one shelf's id, or null for the books on no shelf (left out: every group). */
  questionGroups(only) {
    const app = this.app;
    const r = app.reader;
    const open = r.isOpen ? r.meta : null;
    const metas = app.metas.map((m) => (open && open.id === m.id ? open : m));
    const lists = new Map(metas.map((m) => [m.id, questionsOf(m, true)]));
    return byShelf(metas, app.shelves, (m) => lists.get(m.id).length > 0)
      .filter((g) => only === undefined || g.id === only)
      .map((g) => ({ id: g.id, name: g.name, books: g.books.map((meta) => ({ meta, notes: lists.get(meta.id) })) }));
  }

  /** The list of them: under each book its open questions (and, asked for, the answered), a tick to each, a way to copy
   *  a shelf's, and at the foot how many are answered. heads: each shelf under its name (the Study panel); without, the
   *  one group there is stands under "Questions" (a shelf's own panel), and nothing at all if it has none. */
  questionList(groups, heads) {
    const shelves = this.app.shelves.length;
    let answered = 0;
    const parts = groups.map((g) => {
      let open = 0;
      const books = g.books
        .map(({ meta, notes }) => {
          const nums = new Numbers(meta);
          const still = notes.filter((n) => !n.answered);
          open += still.length;
          answered += notes.length - still.length;
          const shown = this.studyAll ? notes : still;
          if (!shown.length) return '';
          const at = (n) => `data-book="${esc(meta.id)}" data-note="${esc(n.id)}"`;
          return `<p class="sy-of">${esc(meta.title)}</p><ul class="rows">${shown
            .map((n) => `<li class="sy-q${n.answered ? ' done' : ''}"><label title="Answered"><input type="checkbox" ${at(n)}${n.answered ? ' checked' : ''} aria-label="Answered: ${esc(n.t)}"><span class="tick" aria-hidden="true">${ICON.check}</span></label><button type="button" data-act="note" ${at(n)}><span class="w">${esc(n.t)}${n.q ? `<small>${esc(n.q)}</small>` : ''}</span><span class="n">${esc(nums.name(n.page))}</span></button></li>`)
            .join('')}</ul>`;
        })
        .join('');
      return { g, open, books };
    });
    const copy = (g) => `<button type="button" class="ib" data-act="copy" data-shelf="${esc(g.id || '')}" aria-label="Copy these questions" title="Copy these questions">${ICON.copy}</button>`;
    const more = answered ? `<button type="button" class="sy-more" data-act="answered" aria-pressed="${this.studyAll}">${ICON.right}<span>${answered} answered</span></button>` : '';
    const none = line('No open questions');
    if (heads) {
      const html = parts
        .filter((p) => p.books)
        .map((p) => `<section><div class="line"><h3>${esc(p.g.id ? p.g.name : shelves ? 'Not on a shelf' : 'All books')}</h3>${p.open ? copy(p.g) : ''}</div>${p.books}</section>`)
        .join('');
      return `${html || `<section>${none}</section>`}${more}`;
    }
    const p = parts[0];
    return p ? `<div class="line"><h3>Questions</h3>${p.open ? copy(p.g) : ''}</div>${p.books || none}${more}` : '';
  }

  /** The questions asked in one shelf's books, in that shelf's own panel (ui-panel.js: openShelfPanel), above its list
   *  of books. Nothing stands there while the shelf has none. again: it is being written anew, as it was. */
  questionShelf(body, shelfId, again = false) {
    if (!again) this.studyAll = false;
    this.studyShelf = shelfId;
    const old = body.querySelector('#sy-shelf');
    if (old) old.remove();
    const html = this.questionList(this.questionGroups(shelfId), false);
    const list = body.querySelector('.checks');
    if (html && list) list.closest('section').insertAdjacentHTML('beforebegin', `<section class="sy" id="sy-shelf">${html}</section>`);
  }

  /** What shows of the questions, written anew: in the Study panel, or in a shelf's. */
  questionRefresh() {
    if (this.panelMode === 'study') this.studyFill();
    else if (this.panelMode === 'shelf') {
      const top = this.panelBody.scrollTop;
      anew(this.panelBody, () => this.questionShelf(this.panelBody, this.studyShelf, true));
      this.panelBody.scrollTop = top;
    }
  }

  /** A question is answered (or open again): that is written on the note, and the note is saved with its book. */
  questionAnswer(bookId, noteId, on) {
    const app = this.app;
    const r = app.reader;
    const meta = this.studyMeta(bookId);
    const note = meta && (meta.notes || []).find((n) => n.id === noteId);
    if (note) {
      if (on) note.answered = app.study ? app.study.today() : dayOf();
      else delete note.answered;
      if (r.isOpen && r.meta === meta) {
        r.showNotes(); // (its slip loses the mark, or wears it again)
        r.saveNotes();
      } else
        store.putBook(meta).catch((err) => {
          console.warn('save a question', err);
          this.toast(`Your last note could not be saved yet. ${store.NOT_YET}`, 8000);
        });
    }
    this.questionRefresh();
    this.questionTold();
  }

  /** A question came, went or was answered: Study counts them, and is told. (study.js: tell) */
  questionTold() {
    const s = this.app.study;
    if (s && s.tell) s.tell('load', null);
  }

  /** To a question's note: its book opens at the page, and then the note. */
  questionGo(bookId, noteId) {
    const r = this.app.reader;
    const meta = this.studyMeta(bookId);
    const note = meta && (meta.notes || []).find((n) => n.id === noteId);
    if (!note) return;
    if (r.isOpen && r.meta.id === bookId && r.phase === 'reading') {
      this.closePanel();
      r.goToNote(note);
      return;
    }
    // (the book has to open first: once it has, studyOpened goes on to the note)
    this.studyNote = { book: bookId, note: noteId, until: performance.now() + 20000 };
    this.studyOpen(bookId, note.page);
  }

  /** One shelf's open questions onto the clipboard, as text. shelfId null: those of the books on no shelf. */
  questionCopy(shelfId) {
    const g = this.questionGroups(shelfId)[0];
    if (!g) return Promise.resolve(false);
    const books = g.books.map(({ meta, notes }) => {
      const nums = new Numbers(meta);
      return { title: meta.title, author: meta.author, questions: notes.filter((n) => !n.answered).map((n) => ({ t: n.t, q: n.q, at: pageWords(nums.name(n.page), n.page) })) };
    });
    return this.copy(questionsText(g.name, books));
  }

  /** The note that is open gets one more button in its foot: a question, or a plain note. (ui-notes.js: openNote) */
  questionFoot(note) {
    const bin = $('note-foot').querySelector('.confirm');
    if (bin) bin.insertAdjacentHTML('beforebegin', `<button type="button" class="ib" data-act="ask" aria-pressed="${!!note.ask}" aria-label="Question" title="Question">${ICON.ask}</button>`);
  }

  /** … and it was pressed: the note is a question now, or one no more (then it is not an answered one either). */
  questionToggle(note, b) {
    if (note.ask) {
      delete note.ask;
      delete note.answered;
    } else note.ask = true;
    b.setAttribute('aria-pressed', String(!!note.ask));
    const r = this.app.reader;
    r.showNotes();
    r.saveNotesSoon();
    this.questionTold();
  }

  /** In an open book's "Your notes": a question's row wears the mark, an answered one a tick. (ui-book.js: fillNotes) */
  questionMarks(box, rows) {
    for (const b of box.querySelectorAll('[data-sticky]')) {
      const n = rows[+b.dataset.sticky].sticky;
      if (!n.ask) continue;
      const name = n.answered ? 'Answered' : 'Question';
      b.querySelector('.n').insertAdjacentHTML('beforebegin', `<i class="sy-mark" role="img" aria-label="${name}" title="${name}">${n.answered ? ICON.check : ICON.ask}</i>`);
    }
  }

  // ------------------------------------------------------------------ the settings
  /** Study's two lines, above Storage: when reading time pauses, and whether chapters are asked back. (ui-panel.js:
   *  openSettings) */
  studySettings(body) {
    const s = this.app.study;
    const at = body.querySelector('#st-storage');
    if (!s || !at) return;
    const set = s.set || {};
    at.closest('section').insertAdjacentHTML(
      'beforebegin',
      `<section id="sy-set"><h3>Study</h3>
         <div class="line"><span>Reading time pauses after</span><div class="seg" role="radiogroup" aria-label="Reading time pauses after">${[2, 5, 10].map((m) => `<button type="button" role="radio" data-idle="${m}" aria-checked="${m === (set.idle || 5)}" aria-label="${m} minutes">${m} min</button>`).join('')}</div></div>
         <div class="line"><span>Chapter recall</span><button type="button" class="switch" id="sy-recall" role="switch" aria-checked="${set.recall !== false}" aria-label="Chapter recall" aria-describedby="sy-recall-say"></button></div>
         <p class="quiet" id="sy-recall-say">Chapters you tick while this is on are asked back after 2, 7 and 21 days</p>
       </section>`,
    );
    const box = body.querySelector('#sy-set');
    box.querySelector('.seg').addEventListener('click', (e) => {
      const b = e.target.closest('[data-idle]');
      if (!b) return;
      choose(box, 'idle', s.setting('idle', +b.dataset.idle) ?? b.dataset.idle); // (what is in force now, if Study says)
    });
    const recall = box.querySelector('#sy-recall');
    recall.addEventListener('click', () => {
      const on = recall.getAttribute('aria-checked') !== 'true';
      recall.setAttribute('aria-checked', String(s.setting('recall', on) ?? on));
    });
  }

  // ------------------------------------------------------------------ to the tutor
  /** A part's pages as a PDF of their own. In the Mac app they go onto the clipboard, and for a few seconds a button
   *  saves them as a file as well; in a browser they are a download. → true if they went anywhere. */
  async studyPagesPdf(meta, row) {
    if (this.studyOut) return false; // (one at a time)
    if (row.typed) {
      const r = this.app.reader;
      this.toast(r.isOpen && r.meta.id === meta.id ? 'Study Shelf is still reading the page numbers of this book. Try again in a moment' : 'Open the book once: Study Shelf has to read its page numbers first', 5000);
      return false;
    }
    this.studyOut = true;
    const native = window.folioNative;
    const clip = !!(native && native.copyFile);
    let what = 'the pages';
    const say = (f) => this.toast(`${clip ? 'Copying' : 'Exporting'} ${what}…`, 120000, f);
    let file = null;
    let copied = false;
    try {
      say(0);
      // (a text that is being set in another type: where the part begins and ends is asked when that is over, and whether it is
      // still there)
      const { size } = meta;
      await this.app.setRight(meta);
      if (meta.size !== size) row = this.app.study.rows(meta).find((r) => r.k === row.k);
      if (!row) return this.hideToast(), false;
      const [a, b] = span(row, true);
      const pages = pagesOf(meta, new Numbers(meta), a, b);
      what = `${a === b ? 'page' : 'pages'} ${pages}`;
      say(0);
      file = await pagesPdf(meta, a, b, { part: row.title, pages, step: say });
      copied = clip && !!(await native.copyFile(file, file.name));
    } catch (err) {
      console.error(err);
      this.toast(`${clip ? 'Copy' : 'Export'} failed: ${err.message || err}`, 6000);
      return false;
    } finally {
      this.studyOut = false;
    }
    if (clip) {
      // on the clipboard, to be pasted; for a few seconds they can be had as a file as well (or instead, if the
      // clipboard would not take them)
      const asked = this.offer(copied ? `${what[0].toUpperCase()}${what.slice(1)} copied as a PDF, ${bytes(file.size)}` : 'Could not copy the pages');
      const mine = this.taken;
      setTimeout(() => this.taken === mine && this.hideToast(), 8000);
      if (!(await asked)) return copied;
    }
    try {
      const went = await this.app.giveFile(file, meta.title);
      if (went) this.toast(clip ? 'Saved' : 'Exported');
      else this.hideToast();
      return went || copied;
    } catch (err) {
      console.error(err);
      this.toast(`Export failed: ${err.message || err}`, 6000);
      return copied;
    }
  }

  /** A picture (a page, a snip) onto the clipboard. It may still be in the making: a promise of it will do, and in a
   *  browser must do, or the tap no longer counts by the time the picture is there. → true if it was copied. */
  async studyCopyPicture(pic) {
    const native = window.folioNative;
    try {
      if (native && native.copyImage) {
        let blob = await pic;
        if (!/^image\/(png|jpeg)$/.test(blob.type)) blob = await asPng(blob); // (the Mac app reads what macOS reads: anything rarer is drawn anew first)
        if (!(await native.copyImage(blob))) throw new Error('the clipboard did not take it');
      } else {
        if (!navigator.clipboard || !navigator.clipboard.write || !window.ClipboardItem) throw new Error('no clipboard for pictures here');
        let item;
        try {
          item = new ClipboardItem({ 'image/png': Promise.resolve(pic).then(asPng) });
        } catch {
          item = new ClipboardItem({ 'image/png': await asPng(await pic) }); // (a browser that wants the picture itself)
        }
        await navigator.clipboard.write([item]);
      }
      this.toast('Copied', 1200); // (the words and times of a text that is copied: ui-book.js, copy)
      return true;
    } catch (err) {
      console.warn('copy a picture', err);
      this.toast('Could not copy', 2400);
      return false;
    }
  }

  /** What was written down from memory of a part, under a line that says what it is: onto the clipboard, as text. */
  studyCopyRecall(meta, row, text) {
    if (!String(text ?? '').trim()) {
      this.toast('Nothing to copy', 1800);
      return Promise.resolve(false);
    }
    const nums = new Numbers(meta);
    const [a, b] = span(row); // (as the recall names them. The PDF of them takes the next part's first page as well)
    const [p, q] = meta.rtl ? [b, a] : [a, b]; // (in the order they are read)
    return this.copy(recallText({ title: meta.title, author: meta.author, part: row.title, pages: pagesWords(nums.name(p), p, nums.name(q), q), text }));
  }
}
