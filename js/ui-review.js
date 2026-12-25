// The review: a sitting of cards, or of chapters to tell back from memory, on a layer of its own over the whole room.
// One thing is shown at a time, and while the layer is up the keyboard is its own (main.js onKey hands it every key).
// A grade goes to the study records the moment it is given (js/study/study.js), so a sitting can be left at any point
// and nothing of it has to be saved; what is typed into a recall is never kept. Mixed into UI (ui.js).

import { cardWhole } from './study/cards.js';
import { $, ask, binRow, esc } from './ui-common.js';
import { ICON } from './icons.js';
import { Numbers } from './text.js';
import { firstOf, pagesOf } from './ui-plan.js';
import { recallCues } from './study/cues.js';
import { blankCard, canRecord, longest } from './study/db.js';
import * as say from './study/say.js';
import { LADDER, preview, recallResult } from './study/schedule.js';

const GRADES = [[1, 'Again'], [2, 'Hard'], [3, 'Good'], [4, 'Easy']];
const TOLD = [['got', 'Got it'], ['part', 'Part of it'], ['lost', 'Lost it']];
const LATER = 3; // a card graded Again comes back after this many others (at the end, when fewer are left)
const LONG = 360; // letters: a side longer than this is set smaller

// How lengths of time and days are written is say.js's business. These three are all this file asks of it.
const span = (days) => say.span(days); // '4 days', '3 weeks': how long until a card comes again
const gap = (days) => say.gap(days); // 'today', 'yesterday', '7 days ago': a day, counted from today
const onDay = (day, today) => say.on(day, today); // 'tomorrow', 'on Thursday', 'on 14 January': a day to come

export class ReviewUI {
  initReview() {
    const layer = $('review');
    this.reviewing = false; // the layer is up (main.js asks; so does the reading clock, which stands still meanwhile)
    this.review = null; // the sitting: see openReview
    this.begun = new Map(); // what was written on recalls that were left unanswered: “book part” → the words (reviewBegun)
    // the app listens for these on the window (main.js:1236-1238): under the layer no page's edge may rise and no bar come
    for (const type of ['pointermove', 'pointerup', 'pointercancel']) layer.addEventListener(type, (e) => e.stopPropagation());
    layer.addEventListener('click', (e) => this.reviewClick(e));
    // (a click on “Copy my recall”, or beside the field, while the recall is being written leaves the cursor in it: the next
    // letters would be taken for the sitting's keys, and a space shows the answer. Once that is shown a click beside the field
    // leaves it, as anywhere: 1, 2 and 3 are the answers then, and the headings can be marked with the mouse)
    layer.addEventListener('mousedown', (e) => {
      if (document.activeElement !== $('rv-told')) return;
      if (e.target.closest('.rv-more button') || !(this.review && this.review.shown) && !e.target.closest('textarea')) e.preventDefault();
    });
    // keys typed into the layer's own fields are the fields' (as the sticky note's are: ui-notes.js:25-32)
    layer.addEventListener('keydown', (e) => {
      if (e.target.tagName !== 'TEXTAREA') return;
      e.stopPropagation();
      if (e.isComposing || e.keyCode === 229) return; // (Esc and Enter belong to the accent or the Chinese character being typed just now)
      const go = e.key === 'Enter' && (e.metaKey || e.ctrlKey);
      if (e.key !== 'Escape' && !go) return;
      e.preventDefault();
      this.reviewField(e.target, go);
    });
    // the window is put away or closed in the middle of an edit: what stands in the fields is kept
    const keep = () => this.review && this.review.edit && this.reviewKeep();
    window.addEventListener('pagehide', keep);
    document.addEventListener('visibilitychange', () => document.hidden && keep());
  }

  // ------------------------------------------------------------------ a sitting
  /**
   * A sitting. kind 'cards': the cards that are due, of everything or of one book or shelf (drill: every card there,
   * whatever its date). kind 'recall': the chapters to tell back. False: the study records are not there yet.
   */
  openReview({ kind = 'cards', book = null, shelf = null, drill = false } = {}) {
    const { app } = this;
    const { study } = app;
    if (!study || !study.loaded) return false;
    if (this.reviewing) this.closeReview();
    app.saveNow(); // the last strokes and notes are in the store before the cues are read from it
    this.closePopovers();
    this.closePanel();
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
    const list =
      kind === 'recall'
        ? study.recallsDue({ book, shelf }).filter((x) => x && x.meta && x.row).map((x) => ({ id: x.meta.id, k: x.row.k }))
        : study.queue({ book, shelf, drill }).filter((c) => c && !c.off).map((c) => c.id);
    // list: what is still to come (card ids, or { id, k } of a book's part); at: the one showing, item: what it is now;
    // shown: the answer (or what the part held) can be seen; said: a recall was answered, and what comes of it; turn:
    // counts the things shown, so that what arrives late for an earlier one is dropped; ready: the one showing is drawn;
    // past: the grades and answers given, each with how the sitting stood before it (reviewPast), to be taken back;
    // wrote: what was written on each recall of this sitting (reviewWrote)
    this.review = { kind, book, shelf, drill, list, at: null, item: null, shown: false, edit: false, said: '', ready: false, turn: 0, pics: {}, urls: [], empty: !list.length, done: 0, again: new Set(), practice: 0, told: { got: 0, part: 0, lost: 0 }, past: [], wrote: new Map() };
    this.reviewing = true;
    $('rv-name').textContent = this.reviewName();
    $('rv-left').textContent = '';
    this.body.dataset.review = kind;
    this.reviewInert(true);
    $('review').hidden = false;
    app.paused = true; // (nothing is drawn behind the layer: main.js frame)
    $('rv-body').focus({ preventScroll: true });
    this.reviewNext();
    return true;
  }

  /** Away with the layer. Grades are saved as they are given; a card being edited is kept as it stands. True if it was up. */
  closeReview() {
    if (!this.reviewing) return false;
    const { app } = this;
    const s = this.review;
    if (s.edit && this.reviewKeep()) this.reviewWrite(app.study.dropCard(s.at), 'Could not delete the card'); // (left with nothing on it at all)
    if (s.kind === 'recall') this.reviewBegun();
    this.reviewFree();
    this.reviewing = false;
    this.review = null;
    $('review').hidden = true;
    $('rv-body').innerHTML = $('rv-foot').innerHTML = '';
    delete this.body.dataset.review;
    this.reviewInert(false);
    app.paused = false;
    app.invalidate();
    if (this.reading) this.pokeChrome(); // (back at a book: its bars are there to begin with)
    return true;
  }

  /** The study records changed (ui-study.js onStudy passes it on). If what is showing has gone meanwhile, the sitting goes on. */
  onReview(kind) {
    const s = this.review;
    if (!this.reviewing || !s.ready || !s.at || s.edit || s.said) return;
    if (kind === 'time' || kind === 'set' || !this.app.study.loaded) return;
    // what was still to come and has gone meanwhile (a book removed, and its cards with it) is no longer counted
    s.list = s.list.filter((x) => this.reviewStill(x));
    this.reviewCount();
    const still = this.reviewStill(s.at);
    if (still) return void (s.item = still);
    const told = $('rv-told');
    if (told && told.value.trim()) return; // (never from under the hands: what was typed stays until the reader goes on)
    this.reviewNext();
  }

  /** What the sitting is called, at the head of the layer. */
  reviewName() {
    const { kind, book, shelf, drill } = this.review;
    const what = kind === 'recall' ? 'Recall' : drill ? 'Drill' : 'Review';
    const meta = book && this.reviewMeta(book);
    const shelves = this.app.shelves || [];
    const s = shelf && shelves.find((x) => x.id === shelf);
    // (shelf '': the books that stand on no shelf, called what the bookcase calls them: arrange.js:179)
    const of = meta ? meta.title : s ? s.name : shelf === '' && shelves.length ? 'Not on a shelf' : '';
    return of ? `${what} · ${of}` : what;
  }

  /** The book as it is now: the open one from the reader (whose record is the one that gets saved), else from the library. */
  reviewMeta(id) {
    const r = this.app.reader;
    return r.isOpen && r.meta && r.meta.id === id ? r.meta : this.app.metas.find((m) => m.id === id) || null;
  }

  /** How a book names its pages: (n) → what is printed on page n. */
  reviewPages(meta) {
    const r = this.app.reader;
    if (!meta) return (n) => String(n);
    if (r.isOpen && r.meta && r.meta.id === meta.id) return (n) => r.pageName(n);
    const nums = new Numbers(meta);
    return (n) => nums.name(n);
  }

  /** Everything behind the layer is out of reach while it is up, and comes back as it was. (Not the toast, nor the veil for dropped files.) */
  reviewInert(on) {
    for (const el of document.body.children) {
      if (el.id === 'review' || el.id === 'toast' || el.id === 'drop' || el.tagName === 'SCRIPT') continue;
      if (on && !el.inert) {
        el.inert = true;
        el.dataset.rvInert = '';
      } else if (!on && 'rvInert' in el.dataset) {
        el.inert = false;
        delete el.dataset.rvInert;
      }
    }
  }

  /** A card that can still be asked: there, with something on both sides, and not put aside. */
  reviewCard(id) {
    const c = this.app.study.card(id);
    return c && !c.off && cardWhole(c) ? c : null;
  }

  /** A recall that can still be asked, as the records have it now: { meta, row, state }. (A part the outline no longer has is not among them.) */
  reviewRecall({ id, k }) {
    return this.app.study.recallsDue({ book: id, shelf: null }).find((x) => x && x.meta && x.row && x.row.k === k) || null;
  }

  /** One of the list, as it is now; null if it can no longer be asked. */
  reviewStill(x) {
    return this.review.kind === 'cards' ? this.reviewCard(x) : this.reviewRecall(x);
  }

  /** How many are left, the one showing among them. */
  reviewCount() {
    const s = this.review;
    const n = s.list.length + (s.at ? 1 : 0);
    $('rv-left').textContent = n ? `${n} left` : '';
  }

  /** The pictures' addresses are given back. */
  reviewFree() {
    const s = this.review;
    for (const url of s.urls) URL.revokeObjectURL(url);
    s.urls = [];
    s.pics = {};
  }

  /** A change to a card that could not be written is said. */
  reviewWrite(written, sorry) {
    Promise.resolve(written).catch(() => this.toast(sorry, 2600));
  }

  /** The next one of the sitting, or its end. What has gone meanwhile (a card deleted, a part the outline no longer has) is passed over. */
  reviewNext() {
    const s = this.review;
    if (!s) return;
    s.ready = false;
    if (s.said) this.reviewWrote(); // (an answer taken back finds its words again)
    s.at = s.item = null;
    while (!s.item && s.list.length) {
      s.at = s.list.shift();
      s.item = this.reviewStill(s.at);
    }
    if (!s.item) s.at = null;
    this.reviewPut();
  }

  /** The one at hand (s.at, s.item; or none: the end) is shown, once its pictures are there. open: with its answer. */
  async reviewPut(open = false) {
    const s = this.review;
    const turn = ++s.turn;
    s.ready = s.shown = s.edit = false;
    s.said = '';
    let got = [null, null];
    if (s.item && s.kind === 'cards') {
      const card = s.item;
      const pic = (side, has) => (has ? Promise.resolve(this.app.study.pic(card.id, side)).catch(() => null) : null);
      got = await Promise.all([pic('f', card.front.pic), pic('b', card.back.pic)]);
      if (this.review !== s || s.turn !== turn) return;
    }
    this.reviewFree();
    ['f', 'b'].forEach((side, i) => {
      if (!got[i] || !got[i].blob) return;
      const url = URL.createObjectURL(got[i].blob);
      s.urls.push(url);
      s.pics[side] = url;
    });
    s.ready = true;
    s.shown = open && !!s.at;
    this.reviewDraw();
    if (s.shown && s.kind === 'recall') this.reviewCues();
  }

  // ------------------------------------------------------------------ what is drawn
  /** What is showing, drawn afresh: a card, a recall, or the line a sitting ends with. */
  reviewDraw() {
    const s = this.review;
    const body = $('rv-body');
    this.reviewCount();
    $('review').toggleAttribute('data-dark', !!this.app.lighting.dark); // (a picture of a page is shown as the pages are: light on dark with "dark pages")
    if (!s.at) body.innerHTML = this.reviewEnd();
    else if (s.kind === 'cards') this.reviewDrawCard(body);
    else this.reviewDrawRecall(body);
    body.scrollTop = 0;
    this.reviewFoot();
    this.reviewTell(!s.at ? '.rv-end' : s.edit ? null : s.kind !== 'cards' ? '.rv-title' : s.shown ? '.rv-back' : '.rv-side');
    if (!body.contains(document.activeElement)) body.focus({ preventScroll: true });
  }

  /** What has just come up is said to who cannot see it. sel: where it stands. */
  reviewTell(sel) {
    const box = sel && $('rv-body').querySelector(sel);
    $('rv-say').textContent = box ? [...[...box.querySelectorAll('img')].map((x) => x.alt), box.innerText.trim()].filter(Boolean).join('. ') : '';
  }

  /** One side of a card: its picture, its words; with `field`, its words in a field of that id. */
  reviewSide(card, side, field = '') {
    const x = side === 'f' ? card.front : card.back;
    const url = this.review.pics[side];
    const t = (x.t || '').trim();
    const what = side === 'f' ? 'Question' : 'Answer';
    const page = esc(this.reviewPages(this.reviewMeta(card.book))(card.page));
    let html = '';
    // One pixel of the picture to one of the screen at most, which is what keeps it sharp: the same address is offered
    // for every density, and the browser takes the picture to be as dense as the screen it is on.
    if (x.pic) html += url ? `<img class="rv-pic" src="${url}" srcset="${url} 1x, ${url} 2x, ${url} 3x" alt="Picture from page ${page}" draggable="false" data-act="rv-pic">` : `<p class="rv-gone quiet">The picture from page ${page} is missing</p>`;
    if (field) return `${html}<textarea id="${field}" rows="3" aria-label="${what}" placeholder="${what}">${esc(x.t || '')}</textarea>`;
    if (t) html += `<p class="rv-text${t.length > LONG ? ' long' : ''}">${esc(t)}</p>`;
    return html || `<p class="rv-gone quiet">${side === 'f' ? 'No question was written' : 'No answer was written'}</p>`;
  }

  reviewDrawCard(body) {
    const s = this.review;
    const card = s.item;
    const meta = this.reviewMeta(card.book);
    const where = `<p class="rv-where quiet">${esc(meta ? meta.title : '')}</p>`;
    if (s.edit) {
      body.innerHTML = `<article class="rv-face rv-edit">${where}<div class="rv-side">${this.reviewSide(card, 'f', 'rv-front')}</div><div class="rv-side">${this.reviewSide(card, 'b', 'rv-back')}</div></article>`;
    } else {
      body.innerHTML = `<article class="rv-face">${where}<div class="rv-side">${this.reviewSide(card, 'f')}</div><div class="rv-side rv-back"${s.shown ? '' : ' hidden'}>${this.reviewSide(card, 'b')}</div></article>
        <div class="rv-more"><button type="button" class="btn" data-act="rv-edit">Edit</button><button type="button" class="btn" data-act="rv-aside" data-of="${esc(card.id)}">Put aside</button><button type="button" class="btn" data-act="rv-open">Open at the page</button>${binRow('rv-del', 'Delete this card', 'Delete it')}</div>`;
      ask(body, 'rv-del', () => this.reviewDelete());
    }
    // a picture that will not load is a picture that is missing
    const gone = `<p class="rv-gone quiet">The picture from page ${esc(this.reviewPages(meta)(card.page))} is missing</p>`;
    for (const img of body.querySelectorAll('.rv-pic')) img.addEventListener('error', () => (img.outerHTML = gone));
  }

  reviewDrawRecall(body) {
    const s = this.review;
    const { meta, row, state } = s.item;
    const { study } = this.app;
    const read = study.rec(meta.id).done[row.k];
    const days = study.today() - (Number.isFinite(read) ? read : state.t0);
    const name = this.reviewPages(meta);
    const pages = `${row.from === row.to ? 'page' : 'pages'} ${pagesOf({ name }, row, !!meta.rtl)}`; // (as the Chapters list writes them)
    const rung = Math.min(state.step, LADDER.length - 1) + 1;
    const key = `${meta.id} ${row.k}`; // (what was begun on it stands there again: reviewWrote, reviewBegun)
    // (the two that hand something to the tutor are the hand-off's, in ui-study.js: without them the buttons are left out)
    const copy = typeof this.studyCopyRecall === 'function' ? '<button type="button" class="btn" data-act="rv-copy">Copy my recall</button>' : '';
    const pdf = typeof this.studyPagesPdf === 'function' ? `<button type="button" class="btn" data-act="rv-pdf">${window.folioNative ? 'Copy the pages as a PDF' : 'Save the pages as a PDF'}</button>` : '';
    body.innerHTML = `<article class="rv-face">
        <p class="rv-where quiet">${esc(meta.title)}</p>
        <h3 class="rv-title">${esc(row.title)}</h3>
        <p class="rv-when quiet">${esc(`${pages} · read ${gap(-days)} · recall ${rung} of ${LADDER.length}`)}</p>
        <textarea id="rv-told" rows="6" aria-label="What you remember of it" placeholder="Write down everything you remember of it">${esc(s.wrote.get(key) ?? this.begun.get(key) ?? '')}</textarea>
        <div id="rv-cues" hidden></div>
      </article>
      <div class="rv-more">${copy}${pdf}<button type="button" class="btn" data-act="rv-open">Open the chapter</button>
        <div class="confirm" data-ask="rv-drop"><button type="button" class="btn" data-act="rv-drop">Drop it</button><button type="button" class="btn red" data-act="rv-drop-yes" hidden>Never ask about it again</button><button type="button" class="btn" data-act="rv-drop-no" aria-label="Keep it" title="Keep it" hidden>${ICON.close}</button></div></div>`;
    ask(body, 'rv-drop', () => this.reviewDrop());
    const told = $('rv-told');
    told.setSelectionRange(told.value.length, told.value.length); // (what was begun goes on where it stopped)
    told.scrollTop = told.scrollHeight;
    const to = () => this.review === s && told.isConnected && !s.shown && told.focus({ preventScroll: true });
    to(); // (what is typed right after “Next” goes in here)
    if (document.activeElement !== told) setTimeout(to, 40); // (the layer itself may only just be coming up)
  }

  /** The foot of the layer: what there is to do next. It stands still while the things above it change. */
  reviewFoot() {
    const s = this.review;
    const foot = $('rv-foot');
    const { study } = this.app;
    $('rv-undo').hidden = !s.past.length || s.edit;
    if (!s.at) foot.innerHTML = '<button type="button" class="btn main" data-act="rv-close" title="Close (Esc)">Close</button>';
    else if (s.edit) foot.innerHTML = '<button type="button" class="btn main" data-act="rv-done" title="Done (Esc)">Done</button>';
    else if (s.kind === 'cards') {
      const card = s.item;
      const today = study.today();
      const real = canRecord(card, today); // (new or due: a grade is recorded. The rule is the one study.grade goes by: db.js)
      const days = real ? preview(card.sched, today, longest(card.sched)) : null;
      const quiet = real ? '' : '<p class="quiet">Practice only: nothing is recorded</p>';
      foot.innerHTML = s.shown
        ? `<div class="rv-grades" role="group" aria-label="How well you knew it">${GRADES.map(([g, name]) => `<button type="button" class="btn" data-act="rv-grade" data-g="${g}" title="${name} (${g})" aria-keyshortcuts="${g}"><b>${name}</b>${days ? `<small>${esc(days[g] ? span(days[g]) : gap(0))}</small>` : ''}</button>`).join('')}</div>${quiet}`
        : `<button type="button" class="btn main" data-act="rv-show" title="Show the answer (Space)" aria-keyshortcuts="Space Enter">Show the answer</button>${quiet}`;
    } else if (s.said) foot.innerHTML = `<div class="rv-next"><p class="rv-said">${esc(s.said)}</p><button type="button" class="btn main" data-act="rv-next" title="Next (Space)" aria-keyshortcuts="Space Enter">Next</button></div>`;
    else if (s.shown) foot.innerHTML = `<div class="rv-grades three" role="group" aria-label="How much of it you remembered">${TOLD.map(([a, name], i) => `<button type="button" class="btn" data-act="rv-told" data-a="${a}" title="${name} (${i + 1})" aria-keyshortcuts="${i + 1}"><b>${name}</b></button>`).join('')}</div>`;
    else foot.innerHTML = '<button type="button" class="btn main" data-act="rv-show" title="Show what was in it (⌘ Enter)" aria-keyshortcuts="Meta+Enter">Show what was in it</button>';
  }

  /** The line a sitting ends with: what was done, in numbers. Or that there was nothing to do. */
  reviewEnd() {
    const s = this.review;
    let line;
    let more = '';
    if (s.kind === 'cards') {
      const back = [...s.again].filter((id) => this.reviewCard(id)).length; // (not those deleted or put aside after all)
      if (s.done) line = `${s.done} card${s.done === 1 ? '' : 's'}${back ? `, ${s.done === 1 ? '' : `${back} of them `}more than once` : ''}${!s.practice ? '' : s.practice === s.done ? ', for practice only' : `, ${s.practice} for practice only`}`;
      else if (!s.empty) line = 'Nothing left here';
      else {
        line = s.drill ? 'No cards here' : 'No cards are due';
        const next = s.drill ? null : this.reviewComing();
        if (next != null) more = `The next one is due ${onDay(next, this.app.study.today())}`;
      }
    } else {
      const { got, part, lost } = s.told;
      const n = got + part + lost;
      if (n) line = `${n} chapter${n === 1 ? '' : 's'}: ${[[got, 'got'], [part, 'in part'], [lost, 'lost']].filter(([k]) => k).map(([k, w]) => `${k} ${w}`).join(', ')}`;
      else line = s.empty ? 'Nothing to recall today' : 'Nothing left here';
    }
    return `<div class="rv-end"><p class="rv-line">${esc(line)}</p>${more ? `<p class="quiet">${esc(more)}</p>` : ''}</div>`;
  }

  /** The day the next card within this sitting's reach comes due; null when none is to come. */
  reviewComing() {
    const { study } = this.app;
    const { book, shelf } = this.review;
    const today = study.today();
    let next = Infinity;
    for (const c of study.queue({ book, shelf, drill: true })) {
      if (c.off) continue;
      const day = c.sched.reps === 0 ? c.day + 1 : c.sched.due; // (a card never graded joins the day after it was made: db.js inReview)
      if (day > today) next = Math.min(next, day);
    }
    return Number.isFinite(next) ? next : null;
  }

  // ------------------------------------------------------------------ what is done
  reviewClick(e) {
    const b = e.target.closest('[data-act]');
    if (!b || !this.review) return;
    // A click with the pointer leaves the keys with the sitting. (In the Mac app a click never gives a button the focus;
    // in a browser it does, and Space would then press that button again.) A button pressed from the keyboard keeps it.
    if (e.detail && document.activeElement && document.activeElement.tagName === 'BUTTON') $('rv-body').focus({ preventScroll: true });
    const act = b.dataset.act;
    if (act === 'rv-close') this.closeReview();
    else if (act === 'rv-undo') this.reviewBack();
    else if (act === 'rv-show') this.reviewShow();
    else if (act === 'rv-grade') this.reviewGrade(+b.dataset.g);
    else if (act === 'rv-told') this.reviewAnswer(b.dataset.a);
    else if (act === 'rv-next') this.reviewNext();
    else if (act === 'rv-edit') this.reviewEdit(true);
    else if (act === 'rv-done') this.reviewEdit(false);
    else if (act === 'rv-aside') this.reviewAside();
    else if (act === 'rv-open') this.reviewOpen();
    else if (act === 'rv-copy') this.reviewCopy();
    else if (act === 'rv-pdf') this.reviewPdf();
    else if (act === 'rv-pic') b.classList.toggle('big'); // (a picture cut down to the window's height: at its full size, and back)
  }

  /** Every key, while the layer is up (main.js onKey hands them over; keys typed into the layer's fields never come here). */
  reviewKey(e) {
    const s = this.review;
    if (!s || e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      if (!e.repeat) this.reviewEscape(); // (held down, it must not leave an edit and then the layer)
      return;
    }
    const cmd = (e.metaKey || e.ctrlKey) && !e.altKey;
    if ((e.key === 'z' || e.key === 'Z') && !e.altKey && !e.shiftKey) {
      e.preventDefault();
      if (!e.repeat) this.reviewBack();
      return;
    }
    // (⌘Enter goes on, as the button says, also when the field has been left with Esc)
    if (cmd && e.key === 'Enter') {
      e.preventDefault();
      if (!e.repeat) this.reviewMain();
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return; // (⌘C copies what is selected on a card; the rest is the system's)
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      // a card higher than the window (left to itself, WebKit hardly moves it at a short press)
      e.preventDefault();
      const body = $('rv-body');
      const from = this.glide && this.glide.until > e.timeStamp ? this.glide.to : body.scrollTop; // (pressed again while it still moves)
      const to = Math.max(0, Math.min(body.scrollHeight - body.clientHeight, from + (e.key === 'ArrowDown' ? 90 : -90)));
      this.glide = { to, until: e.timeStamp + 300 };
      body.scrollTo({ top: to, behavior: e.repeat ? 'auto' : 'smooth' });
      return;
    }
    const main = e.key === ' ' || e.key === 'Enter';
    // a button that has the focus is pressed by Space and Enter, as anywhere
    if (main && e.target instanceof Element && e.target.closest('#review button')) return;
    const g = e.key.length === 1 && e.key >= '1' && e.key <= '4' ? +e.key : 0;
    if (!main && !g) return;
    e.preventDefault();
    if (e.repeat) return;
    if (main) return void this.reviewMain();
    if (!s.ready || !s.at || s.edit || !s.shown || s.said) return;
    if (s.kind === 'cards') this.reviewGrade(g);
    else if (g <= TOLD.length) this.reviewAnswer(TOLD[g - 1][0]);
  }

  /** Esc, one step at a time: a question that is open is taken back, an edit is left (and kept), else the layer goes. False: it is not up. */
  reviewEscape() {
    if (!this.reviewing) return false;
    const no = $('rv-body').querySelector('[data-ask] [data-act$="-no"]:not([hidden])');
    if (no) no.click();
    else if (this.review.edit) this.reviewEdit(false);
    else this.closeReview();
    return true;
  }

  /** Esc or ⌘Enter in one of the layer's fields. A card's fields are left and kept by either; the recall's is left, and ⌘Enter goes on. */
  reviewField(field, go) {
    const s = this.review;
    if (!s) return;
    if (s.edit) return void this.reviewEdit(false);
    field.blur();
    $('rv-body').focus({ preventScroll: true });
    if (go) this.reviewMain();
  }

  /** What Space and Enter do: the answer, what the part held, the next one; away, when the sitting is over. */
  reviewMain() {
    const s = this.review;
    if (!s || !s.ready || s.edit) return;
    if (!s.at) return void this.closeReview();
    if (s.kind === 'recall' && s.said) return void this.reviewNext();
    if (!s.shown) this.reviewShow();
  }

  /** The answer under the question; or, for a recall, what the part held under what was written. */
  reviewShow() {
    const s = this.review;
    if (!s || !s.ready || !s.at || s.edit || s.shown) return;
    s.shown = true;
    this.reviewFoot();
    if (s.kind === 'cards') {
      const back = $('rv-body').querySelector('.rv-back');
      back.hidden = false;
      back.scrollIntoView({ block: 'nearest' });
      this.reviewTell('.rv-back');
      return;
    }
    $('rv-told').blur(); // (so that 1, 2 and 3 are answers and not letters)
    $('rv-body').focus({ preventScroll: true });
    this.reviewCues();
  }

  /** What the part held: its headings, what was highlighted in its pages, the notes stuck there. */
  async reviewCues() {
    const s = this.review;
    const { turn } = s;
    const { meta, row } = s.item;
    let c = null;
    try {
      c = await recallCues(this.reviewMeta(meta.id) || meta, row);
    } catch {
      c = null;
    }
    const box = $('rv-cues');
    if (this.review !== s || s.turn !== turn || !box) return;
    const pages = this.reviewPages(meta);
    const name = (n) => esc(pages(n));
    const more = (n) => (n ? `<p class="quiet">and ${n} more</p>` : '');
    let html = '';
    if (c && c.heads.length) html += `<h4>Headings</h4><ul class="rv-heads">${c.heads.map((h) => `<li class="d${esc(h.depth)}"><span class="w">${esc(h.title)}</span></li>`).join('')}</ul>${more(c.cut.heads)}`;
    if (c && c.marks.length) html += `<h4>Highlighted</h4><ul class="rv-marks">${c.marks.map((m) => `<li><span class="w">${esc(m.text)}</span><span class="n">${name(m.page)}</span></li>`).join('')}</ul>${more(c.cut.marks)}`;
    if (c && c.notes.length) html += `<h4>Notes</h4><ul class="rv-notes">${c.notes.map((n) => `<li><span class="w">${esc(n.text)}${n.quote ? `<small>“${esc(n.quote)}”</small>` : ''}</span><span class="n">${name(n.page)}</span></li>`).join('')}</ul>${more(c.cut.notes)}`;
    box.innerHTML = html || '<p class="quiet">No headings, highlights or notes in these pages</p>';
    box.hidden = false;
    box.scrollIntoView({ block: 'nearest' });
    this.reviewTell('#rv-cues');
  }

  /** What was written on the recall that is showing is kept for the sitting: it stands there again if the recall comes back. */
  reviewWrote() {
    const s = this.review;
    if (s.kind === 'recall' && s.at && $('rv-told')) s.wrote.set(`${s.at.id} ${s.at.k}`, $('rv-told').value);
  }

  /** The sitting ends: what was begun on a recall and not answered is there again the next time (until the app is quit). */
  reviewBegun() {
    const s = this.review;
    this.reviewWrote();
    const told = new Set(s.past.filter((p) => p.was).map((p) => `${p.at.id} ${p.at.k}`));
    for (const [key, words] of s.wrote) told.has(key) || !words.trim() ? this.begun.delete(key) : this.begun.set(key, words);
  }

  /** How the sitting stands, before a grade or an answer is given: what reviewBack goes back to. */
  reviewPast() {
    const s = this.review;
    return { at: s.at, list: [...s.list], done: s.done, practice: s.practice, again: new Set(s.again), told: { ...s.told }, was: null };
  }

  /**
   * The wrong key: the last grade or answer is taken back, and the one it was given to is there again, its answer to be
   * seen, so that nothing but the right key is missing. Pressed again, the one before it. False: there is none.
   */
  reviewBack() {
    const s = this.review;
    if (!s || !s.ready || s.edit || !s.past.length) return false;
    const { study } = this.app;
    const p = s.past.pop();
    const here = s.at; // (a recall that was answered and not left yet stays as it stands, with what was written)
    this.reviewWrote();
    s.ready = false; // (Study tells of the change before it returns: see reviewAnswer)
    if (p.was) s.kind === 'cards' ? study.ungrade(p.at, p.was) : study.unanswerRecall(p.was.meta, p.at.k, p.was.state);
    Object.assign(s, { done: p.done, practice: p.practice, again: p.again, told: p.told });
    s.list = p.list.filter((x) => this.reviewStill(x)); // (without what was deleted or put aside since)
    s.at = p.at;
    s.item = this.reviewStill(p.at);
    if (!s.item) this.reviewNext(); // (it has gone meanwhile itself)
    else if (s.said && here && here.id === p.at.id && here.k === p.at.k) {
      s.ready = true;
      s.said = '';
      this.reviewCount();
      this.reviewFoot();
    } else this.reviewPut(true);
    return true;
  }

  /** A card is graded: 1 again, 2 hard, 3 good, 4 easy. Again brings it back later in this sitting. */
  reviewGrade(g) {
    const s = this.review;
    if (!s || !s.ready || !s.at || s.kind !== 'cards' || s.edit || !s.shown) return;
    const card = s.item;
    const past = this.reviewPast();
    const { recorded, was } = this.app.study.grade(card, g) || {};
    s.past.push({ ...past, was });
    if (g === 1) {
      s.again.add(card.id);
      s.list.splice(Math.min(LATER, s.list.length), 0, card.id);
    } else {
      s.done++;
      if (!recorded) s.practice++;
    }
    this.reviewNext();
  }

  /** A recall is answered: 'got', 'part' or 'lost'. What comes of it is said, and stays until the reader goes on. */
  reviewAnswer(a) {
    const s = this.review;
    if (!s || !s.ready || !s.at || s.kind !== 'recall' || !s.shown || s.said) return;
    const { study } = this.app;
    const { meta, row, state } = s.item;
    const past = this.reviewPast();
    s.ready = false; // (Study tells of the change before it returns: onReview must not take the recall, no longer due, for gone)
    const kept = study.answerRecall(meta, row.k, a);
    s.ready = true;
    // What Study made of it is what is said. null: it was no longer due, so no answer was taken and none is counted.
    // A Study that hands nothing back is taken at its word: schedule.js works it out the same way for both.
    const next = kept && typeof kept === 'object' ? kept : kept === null || kept === false ? null : recallResult(state, a, study.today());
    if (!next) return void this.reviewNext();
    s.past.push({ ...past, was: { meta, state } });
    s.told[a]++;
    s.said = next.done ? 'That was the last time' : `Comes back ${onDay(next.due, study.today())}`;
    this.reviewFoot();
    $('rv-say').textContent = s.said;
  }

  /**
   * A card's words are changed where it stands (its pictures are changed in the book, with the composer). Leaving keeps
   * what was typed; a card left with nothing on it at all is deleted, as an empty sticky note is.
   */
  reviewEdit(on) {
    const s = this.review;
    if (!s || !s.ready || !s.at || s.kind !== 'cards' || s.edit === on) return;
    if (on) {
      s.edit = true;
      this.reviewDraw();
      const field = $('rv-front');
      field.setSelectionRange(field.value.length, field.value.length); // (what is added goes after what is there)
      const to = () => this.review === s && s.edit && field.isConnected && field.focus({ preventScroll: true });
      to();
      if (document.activeElement !== field) setTimeout(to, 40);
      return;
    }
    const gone = !this.reviewCard(s.at); // (deleted while it was being edited, with its book)
    const empty = !gone && this.reviewKeep();
    s.edit = false;
    s.shown = true; // (the answer has been seen)
    if (gone || (!empty && !this.reviewCard(s.at))) return void this.reviewNext(); // (one side is empty now: it is not asked until it has both)
    if (!empty) {
      s.item = this.reviewCard(s.at) || s.item; // (the card as Study keeps it now)
      return void this.reviewDraw();
    }
    const id = s.at;
    this.toast('Empty card deleted', 2200);
    this.reviewNext();
    this.reviewWrite(this.app.study.dropCard(id), 'Could not delete the card');
  }

  /** What stands in the two fields goes onto the card and is saved. True: nothing is left on the card at all (then nothing was saved). */
  reviewKeep() {
    const s = this.review;
    const card = s.item;
    const f = $('rv-front');
    const b = $('rv-back');
    if (!card || !f || !b || !this.app.study.card(card.id)) return false; // (a card that has gone meanwhile is not written back)
    const front = f.value.trim();
    const back = b.value.trim();
    // a card is changed by Study alone: it is handed a copy with the new words and takes them from it
    const next = { ...card, front: { ...card.front, t: front }, back: { ...card.back, t: back } };
    if (blankCard(next)) return true;
    if (front === (card.front.t || '') && back === (card.back.t || '')) return false;
    this.reviewWrite(this.app.study.saveCard(next), 'Could not save the card');
    return false;
  }

  /** The card is put aside: it stays with its book and is not asked until it is brought back there. */
  reviewAside() {
    const s = this.review;
    if (!s || !s.ready || !s.at || s.kind !== 'cards' || s.edit) return;
    const card = s.item;
    this.toast('Put aside: not asked until you bring it back', 2600);
    this.reviewNext();
    this.reviewWrite(this.app.study.saveCard({ ...card, off: true }), 'Could not save the card');
  }

  /** The card is deleted (the bin has asked). */
  reviewDelete() {
    const s = this.review;
    if (!s || !s.ready || !s.at || s.kind !== 'cards') return;
    const id = s.at;
    this.reviewNext();
    this.reviewWrite(this.app.study.dropCard(id), 'Could not delete the card');
  }

  /** The part is never asked about again (the button has asked). */
  reviewDrop() {
    const s = this.review;
    if (!s || !s.ready || !s.at || s.kind !== 'recall') return;
    const { meta, row } = s.item;
    this.begun.delete(`${meta.id} ${row.k}`);
    this.reviewNext();
    this.app.study.dropRecall(meta, row.k);
  }

  /** What was written, for the tutor (the framing line is the hand-off's). */
  reviewCopy() {
    const s = this.review;
    if (!s || !s.ready || !s.at || s.kind !== 'recall') return;
    const text = $('rv-told').value.trim();
    if (!text) return void this.toast('Nothing written yet', 1800);
    this.studyCopyRecall(s.item.meta, s.item.row, text);
  }

  reviewPdf() {
    const s = this.review;
    if (s && s.ready && s.at && s.kind === 'recall') this.studyPagesPdf(s.item.meta, s.item.row);
  }

  /** To the book: at the page a card was made from, or where a part begins. */
  reviewOpen() {
    const s = this.review;
    if (!s || !s.ready || !s.at) return;
    if (s.kind === 'cards') this.reviewGo(s.item.book, s.item.page);
    else this.reviewGo(s.item.meta.id, firstOf(s.item.row, !!s.item.meta.rtl));
  }

  /** Leave the review and open that book at that page. */
  reviewGo(id, page) {
    const { app } = this;
    this.closeReview();
    const r = app.reader;
    if (!app.metas.some((m) => m.id === id)) return void this.toast('That book is no longer here', 2600);
    if (r.isOpen && r.meta.id === id && r.phase !== 'reading') {
      // the same book, on its way open or shut: it goes nowhere until it lies open (reader.js:883-887, turning.js:214-216)
      if (r.phase === 'closing') return void (app.pending = { id, page }); // (opened again there once it is shut: main.js:845-849)
      const { visit } = r;
      const go = (tries) => {
        if (!r.isOpen || r.visit !== visit) return;
        if (r.phase === 'reading') r.goToPage(page);
        else if (tries) setTimeout(() => go(tries - 1), 150);
      };
      return void go(40);
    }
    app.openBookById(id, page);
    // On the shelf the opening waits for the book to stand face-out (main.js:820-821, 1615-1622). One that stands on no
    // row (shelf.js:546-552) would wait for good, and open by itself whenever it came to stand there: the wish is taken back.
    if (!r.isOpen && !app.shelf.rows.some((row) => row.entries.some((e) => e.meta.id === id))) {
      app.pending = null;
      this.toast('That book is not on the shelf', 2600);
    }
  }
}
