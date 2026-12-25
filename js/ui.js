// The interface over the room: the bar, the tray under an open book, what opens from them, and messages. Its parts: light and room (ui-room.js), arranging and adding (ui-shelf.js), the tools (ui-ink.js), the
// panel with every book, one book, a shelf or the settings (ui-panel.js), an open book's search, contents and notes
// (ui-book.js), its sticky notes and bookmarks (ui-notes.js), how a book made from a text is set (ui-type.js). Its pictures: ui-pictures.js.

import { ICON, setIcon, nameIt } from './icons.js';
import { clamp } from './anim.js';
import { pageOf } from './leaves.js';
import { $, cursorIn, esc, fill, overTop, typing } from './ui-common.js';
import { RoomUI } from './ui-room.js';
import { ShelfUI } from './ui-shelf.js';
import { InkUI } from './ui-ink.js';
import { PanelUI } from './ui-panel.js';
import { BookUI } from './ui-book.js';
import { NotesUI } from './ui-notes.js';
import { TypeUI } from './ui-type.js';
import { PlanUI } from './ui-plan.js'; // study: the Chapters list
import { CardsUI } from './ui-cards.js'; // study: cards, their composer, the snip button
import { ReviewUI } from './ui-review.js'; // study: the review layer
import { VoiceUI } from './ui-voice.js'; // study: what a screen reader is told
import { StudyUI } from './ui-study.js'; // study: the Study panel

// what opens from a button, and that button
const POPS = { 'add-menu': 'add-btn', 'arrange-pop': 'sort-btn', 'light-pop': 'light-btn', goto: 'rb-pages', 'ink-pop': null, 'note-pop': null };
POPS['card-pop'] = null; // study: the card composer is a popover without a button, like a sticky note's (ui-cards.js)

export class UI {
  constructor(app) {
    this.app = app;
    this.body = document.body;
    this.panel = $('panel');
    this.panelBody = $('panel-body');
    this.panelMode = null;
    this.popped = null; // the popover that is open: { id, by }
    for (const el of document.querySelectorAll('[data-i]')) setIcon(el, el.dataset.i, el.dataset.n);
    this.bind();
    this.initShelf();
    this.initRoom();
    this.initInk();
    this.initPanel();
    this.initBook();
    this.initNotes();
    this.initPlan(); // study
    this.initCards(); // study
    this.initReview(); // study
    this.initStudy(); // study
  }

  bind() {
    const r = () => this.app.reader;
    const on = (id, fn) => $(id).addEventListener('click', fn);
    on('rb-close', () => r().close());
    on('rb-prev', () => r().prev());
    on('rb-next', () => r().next());
    on('rb-bookmark', () => r().toggleBookmark());
    on('rb-back', () => r().returnToFinger());
    on('rb-undo', () => r().undo());
    on('rb-redo', () => r().undo(true));
    on('rb-mag', () => this.app.toggleMagnifier());
    on('rb-pages', () => this.toggleGoto());
    on('bar-name', () => {
      if (this.app.reader.isOpen) this.openBook();
      else this.openShelfPanel(this.app.shelf.rows[this.app.shelf.r]);
    });
    on('flag-tip', () => this.flagTipGo && this.flagTipGo());

    // to a page: slide, or type its number
    const range = $('goto-range');
    const num = $('goto-num');
    const go = () => {
      this.toggleGoto(false);
      r().goToPage(+range.value);
    };
    range.addEventListener('input', () => {
      num.value = r().pageName(+range.value);
      fill(range);
    });
    num.addEventListener('input', () => {
      if (!num.value.trim()) return this.syncGoto(); // (study: all of it rubbed out. Enter went to the page that had been typed)
      const p = r().nums.page(num.value, +range.value);
      if (!p) return;
      this.gotoTo = true; // (study: where Enter goes. Without it Enter goes nowhere: see syncGoto)
      range.value = p;
      fill(range);
    });
    // a tap on the number empties it for a new one (the old one stays in grey, and comes back if none is typed)
    num.addEventListener('focus', () => {
      num.placeholder = num.value;
      num.value = '';
    });
    num.addEventListener('blur', () => (num.value ||= num.placeholder));
    // what is printed on this page, where Folio couldn't tell: from here on the pages are called by that
    const own = $('goto-own');
    typing(own);
    own.addEventListener('change', () => {
      const v = parseInt(own.value, 10);
      const { left, right } = this.barState; // (study: the page that lies open. A number typed above has moved the slider)
      r().numberPage(right || left || 1, Number.isFinite(v) ? v : null);
      this.syncGoto();
    });
    range.addEventListener('change', go);
    typing(num, () => (this.gotoTo ? go() : this.toggleGoto(false)));
    // (study: the cursor stands in the field from the start. So Esc puts the whole thing away, and as long as nothing has
    // been typed the keys that turn a page still do)
    num.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      if ((e.metaKey || (e.ctrlKey && !window.folioNative)) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        return this.openSearch(); // (as with the cursor nowhere: main.js, onKey. On a Mac Control-F is the system's, one letter on)
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        this.toggleGoto(false);
      } else if (!num.value && /^(?:Arrow(?:Left|Right)|Page(?:Up|Down))$/.test(e.key) && r().key(e)) e.preventDefault();
    });
    range.addEventListener('keydown', (e) => e.key !== 'Escape' && e.stopPropagation());
    window.addEventListener('keydown', (e) => e.key === 'Tab' && this.passCovered(), true); // study

    // the bars stay while the mouse is on them, or a finger holds a button
    for (const el of [$('bar'), $('tray')]) {
      el.addEventListener('pointerdown', () => this.reading && this.pokeChrome());
      el.addEventListener('pointerover', (e) => {
        if (e.pointerType === 'mouse') this.chromeHover = true;
      });
      el.addEventListener('pointerleave', () => {
        this.chromeHover = false;
        if (this.reading) this.pokeChrome(1800);
      });
    }
  }

  get reading() {
    return this.body.dataset.mode === 'reading';
  }

  // ------------------------------------------------------------------ what opens from a button
  /** Open or close a popover beside the button it belongs to; opening one closes the others. */
  pop(id, force, by = POPS[id]) {
    const el = $(id);
    const show = force ?? el.hidden;
    for (const k in POPS) if (!show ? k === id : k !== id) this.shut(k);
    if (!show) return false;
    el.hidden = false;
    this.popped = { id, by };
    if ($(by)) $(by).setAttribute('aria-expanded', 'true');
    return true;
  }

  shut(id) {
    const el = $(id);
    if (el.hidden) return;
    el.hidden = true;
    const by = this.popped && this.popped.id === id ? this.popped.by : POPS[id];
    if ($(by)) $(by).setAttribute('aria-expanded', 'false');
    if (this.popped && this.popped.id === id) this.popped = null;
    if (id === 'note-pop') this.noteShut();
    if (id === 'card-pop') this.cardShut(); // study: shutting the composer keeps the card (ui-cards.js)
  }

  /** Stand it by its button: under one in the bar, over one in the tray. (Once its content is there.) */
  placePop() {
    if (!this.popped) return;
    if (this.popped.id === 'note-pop') return this.placeNote();
    if (this.popped.id === 'card-pop') return this.placeCard(); // study: it has no button to stand by (ui-cards.js)
    const el = $(this.popped.id);
    const b = $(this.popped.by).getBoundingClientRect();
    const W = window.innerWidth;
    const H = window.innerHeight;
    const w = el.offsetWidth;
    const top = b.top < H / 2;
    const x = !top ? b.left + b.width / 2 - w / 2 : b.left < W / 2 ? b.left - 4 : b.right - w + 4;
    el.style.left = `${Math.round(clamp(x, 10, Math.max(10, W - w - 10)))}px`;
    el.style.top = top ? `${Math.round(b.bottom + 9)}px` : 'auto';
    el.style.bottom = top ? 'auto' : `${Math.round(H - $('tray').getBoundingClientRect().top + (this.popped.id === 'ink-pop' ? 26 : 10))}px`;
    el.style.setProperty('--from', top ? '-8px' : '8px');
  }

  /** Close whatever popover is open. True if one was. */
  closePopovers() {
    const was = !!this.popped;
    for (const k in POPS) this.shut(k);
    return was;
  }

  /** Esc: close the last thing opened. True if there was one. */
  escape() {
    if (this.reviewEscape()) return true; // study: the review layer is on top, so Escape is its own first
    if (this.closePopovers()) return true;
    if (!this.panelMode) return false;
    this.closePanel();
    return true;
  }

  // ------------------------------------------------------------------ the bar
  /** In a bookcase, the name of the shelf you are at stands in the bar. */
  setShelfName(name) {
    this.shelfName = name || '';
    this.syncName();
  }

  syncName() {
    const m = this.reading && this.app.reader.meta;
    const name = m ? m.title : this.reading ? '' : this.shelfName;
    $('bar-name').textContent = name || '';
    $('bar-name').hidden = !name;
    this.syncFinder();
    $('type-btn').hidden = !(m && m.text);
    nameIt($('now-btn'), this.reading ? 'Contents and notes' : 'All books');
    nameIt($('find-btn'), this.reading ? 'Search in this book' : 'Search your books');
  }

  setCount(n) {
    $('empty').hidden = n > 0;
    for (const id of ['details-btn', 'now-btn', 'find-btn', 'sort-btn']) $(id).disabled = n === 0;
    $('study-btn').disabled = n === 0; // (study) an empty library has nothing to study
  }

  /** (study) The library cannot be opened now. why: what the browser says. */
  shutOut(why) {
    let box = $('shut-out');
    if (!box) {
      box = document.createElement('section');
      box.id = 'shut-out';
      box.setAttribute('role', 'alert');
      document.body.append(box);
      this.body.toggleAttribute('data-shut-out', true);
    }
    box.innerHTML = `<h2>Your library cannot be opened right now</h2><p>Study Shelf goes on trying. If the disk is full, make a little room on it: then your books come by themselves.</p><p class="quiet">${esc(why)}</p>`;
  }

  setTheme(theme) {
    this.body.dataset.theme = theme;
    this.syncRoom();
  }

  // ------------------------------------------------------------------ the bars over an open book
  // They fade after a few seconds of reading, at once when you turn a page or begin to write. Back they come for a tap in
  // the middle of the page, a touch at the top or bottom edge, the mouse near either, or a key. With a tool in hand, its
  // tip stays in view at the foot of the page; a tap on it brings back the tray.
  setReading(on) {
    this.body.dataset.mode = on ? 'reading' : 'shelf';
    if (!on && this.app.study && this.app.study.track) this.app.study.track.closed(); // study: the book is being shut, its reading time ends
    if (!on) delete this.body.dataset.tool;
    this.closePopovers();
    $('tray').hidden = !on;
    this.syncName();
    if (!on) this.voicePages(); // study
    this.pokeChrome();
  }

  setChrome(shown) {
    if (shown) return void delete this.body.dataset.chrome;
    this.body.dataset.chrome = 'hidden';
    // (a button the Tab key went to goes with them: Space and Enter are the book's again)
    const at = document.activeElement;
    if (at && at.closest('#bar, #tray')) at.blur();
  }

  get chromeHidden() {
    return this.body.dataset.chrome === 'hidden';
  }

  /** Show the bars, and let them fade after `ms` of quiet. */
  pokeChrome(ms = 3200) {
    this.setChrome(true);
    clearTimeout(this.chromeT);
    if (this.reading) this.chromeT = setTimeout(() => this.restChrome(), ms);
  }

  /** Let the bars fade now, unless something holds them. */
  restChrome() {
    clearTimeout(this.chromeT);
    if (!this.reading) return this.setChrome(true);
    if (this.chromeHeld()) this.chromeT = setTimeout(() => this.restChrome(), 1200);
    else this.setChrome(false);
  }

  toggleChrome() {
    if (this.chromeHidden) this.pokeChrome();
    else if (!this.chromeHeld()) {
      clearTimeout(this.chromeT);
      this.setChrome(false);
    }
  }

  chromeHeld() {
    const r = this.app.reader;
    return !!(this.panelMode || this.chromeHover || this.popped || !r || !r.isOpen || r.phase !== 'reading');
  }

  /** (study) Tab goes to what can be seen: the buttons an open panel lies over are left out, as long as it does. */
  passCovered() {
    const over = this.panelMode ? this.panel.getBoundingClientRect() : null;
    for (const b of document.querySelectorAll(':is(#bar, #tray) button')) {
      const r = b.getBoundingClientRect();
      const [x, y] = [(r.left + r.right) / 2, (r.top + r.bottom) / 2];
      b.tabIndex = over && x > over.left && x < over.right && y > over.top && y < over.bottom ? -1 : 0;
    }
  }

  /** A stroke begins: everything makes room. */
  writing() {
    this.closePopovers();
    clearTimeout(this.chromeT);
    this.setChrome(false);
    // (study: while writing goes on, a stroke that begins where the tool's tip stands is the page's)
    const mini = $('tray-mini');
    mini.style.pointerEvents = 'none';
    clearTimeout(this.miniT);
    this.miniT = setTimeout(() => (mini.style.pointerEvents = ''), 2000);
  }

  updateReaderBar(s) {
    this.barState = s;
    this.app.study && this.app.study.track && this.app.study.track.paged(); // study: do other pages lie open now? (reading time)
    const { left, right } = s;
    const name = (n) => (n ? this.app.reader.pageName(n) : '');
    $('rb-left').textContent = name(left ?? right);
    $('rb-right').textContent = left && right ? name(right) : '';
    $('rb-pages').querySelector('i').hidden = !(left && right);
    $('rb-bookmark').setAttribute('aria-pressed', String(s.bookmarked));
    $('rb-prev').disabled = !s.canPrev;
    $('rb-next').disabled = !s.canNext;
    $('rb-undo').disabled = !s.undo;
    // (they come as a pair: were one alone, undoing would shift the other under your finger)
    $('rb-redo').hidden = !s.undo && !s.redo;
    $('rb-redo').disabled = !s.redo;
    this.syncTools(s.tool);
    if (this.popped && this.popped.id === 'goto') this.syncGoto();
    this.planHere(); // study: the Chapters list marks the part you are in
    this.voicePages(); // study
  }

  /** After a jump: `page` is where you were reading, to go back to (null: you are there). */
  setFinger(page) {
    const b = $('rb-back');
    b.hidden = page == null;
    if (page == null) return;
    b.innerHTML = `${ICON.open}<span>${esc(page)}</span>`;
    nameIt(b, `Back to page ${page}, where you were reading`);
  }

  setMagnifier(on) {
    $('rb-mag').setAttribute('aria-pressed', String(on));
  }

  toggleGoto(force) {
    if (!this.pop('goto', force)) return;
    // (study) the fields are as wide as the longest name a page has, and stay so while the slider is drawn along
    let long = 0;
    for (let n = 1; this.barState && n <= this.barState.pages; n++) long = Math.max(long, this.app.reader.pageName(n).length);
    $('goto').style.setProperty('--name', `${Math.min(18, long)}ch`);
    this.syncGoto();
    this.placePop();
    // (study: a number can be typed at once. Without the cursor in the field its first figure was lost: 214 led to page 14)
    if (!this.app.isTouch) cursorIn($('goto-num'), () => !$('goto').hidden);
  }

  syncGoto() {
    const s = this.barState;
    if (!s) return;
    const at = s.right || s.left || 1;
    const num = $('goto-num');
    const name = (n) => this.app.reader.pageName(n);
    $('goto-range').min = s.first;
    $('goto-range').max = s.pages;
    // (study: Enter goes by the slider. A number that is being typed has moved it, and a leaf that lands meanwhile leaves it there:
    // at the page that is called so now, should the printed numbers have been read since. What names no page has not moved it)
    const typed = document.activeElement === num ? num.value.trim() : '';
    if (!typed) this.gotoTo = false;
    const { nums } = this.app.reader;
    if (!this.gotoTo) $('goto-range').value = at;
    else $('goto-range').value = (nums && nums.page(typed, at)) || $('goto-range').value;
    if (document.activeElement === num) num.placeholder = name(at); // (a number is being typed)
    else num.value = name(at);
    fill($('goto-range'));
    $('goto-of').textContent = `/ ${name(this.app.reader.meta.rtl ? s.first : s.pages)}`;
    if (document.activeElement !== $('goto-own')) $('goto-own').value = /^\(/.test(name(at)) ? '' : name(at);
    const flags = (this.app.reader.meta && this.app.reader.meta.bookmarks) || [];
    const { from } = this.app.reader.d;
    $('goto-flags').innerHTML = flags.map((k) => `<i style="left:${((100 * (pageOf(from, s.pages, k) - s.first)) / Math.max(1, s.pages - s.first)).toFixed(2)}%"></i>`).join('');
  }

  // ------------------------------------------------------------------ a raised flag's label
  showFlagTip(flag, go) {
    const t = $('flag-tip');
    t.innerHTML = `${flag.name ? `<span class="name">${esc(flag.name)}</span><span class="n">${esc(flag.label)}</span>` : esc(flag.label)}${ICON.right}`;
    nameIt(t, `Go to page ${flag.label}`);
    this.flagTipGo = go;
    t.hidden = false;
    t.classList.remove('on');
  }

  hideFlagTip() {
    $('flag-tip').hidden = true;
    this.flagTipGo = null;
  }

  /** Beside the flag: to its right, or its left near the screen's edge. */
  placeFlagTip(box) {
    const t = $('flag-tip');
    if (t.hidden) return;
    const w = t.offsetWidth;
    const x = box.r + 10 + w < window.innerWidth - 8 ? box.r + 10 : box.l - 10 - w;
    t.style.transform = `translate(${Math.round(x)}px, ${Math.round(clamp(box.t - 4, overTop() + 8, window.innerHeight - 60))}px)`;
    t.classList.add('on');
  }

  // ------------------------------------------------------------------ messages
  /** A few words at the foot of the screen; `done` (0 … 1): how far along something is. */
  toast(msg, ms = 2200, done = null) {
    const t = $('toast');
    this.taken && this.taken(false);
    t.firstElementChild.textContent = msg;
    t.style.setProperty('--p', done == null ? 0 : clamp(done, 0, 1).toFixed(3));
    t.classList.toggle('going', done != null); // study
    t.classList.add('on');
    clearTimeout(this.toastT);
    this.toastT = setTimeout(() => t.classList.remove('on'), ms);
  }

  hideToast() {
    clearTimeout(this.toastT);
    this.taken && this.taken(false);
    $('toast').classList.remove('on');
  }

  /** A file that is ready and waits for a tap. → true once it's tapped, false if something else was said since. */
  offer(name) {
    this.toast(name, 300000);
    const t = $('toast');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn';
    b.textContent = 'Save';
    t.append(b);
    t.classList.add('offer');
    return new Promise((done) => {
      this.taken = (yes) => {
        this.taken = null;
        b.remove();
        t.classList.remove('offer');
        done(yes);
        if (yes) this.hideToast();
      };
      b.addEventListener('click', () => this.taken && this.taken(true));
    });
  }

  nudge(which) {
    this.toast(which === 'end' ? 'The end' : 'Front cover', 1400);
  }
}

for (const part of [ShelfUI, RoomUI, InkUI, PanelUI, BookUI, NotesUI, TypeUI, PlanUI, CardsUI, ReviewUI, StudyUI, VoiceUI]) {
  const props = Object.getOwnPropertyDescriptors(part.prototype);
  delete props.constructor;
  Object.defineProperties(UI.prototype, props);
}
