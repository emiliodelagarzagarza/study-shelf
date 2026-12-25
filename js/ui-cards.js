// Flash cards on the screen: the composer a card is made and changed in (#card-pop, a popover handled like a sticky
// note's: ui-notes.js), the open book's list of its cards (the “Cards” tab of the book's panel) and the tray's button for
// snipping. What a card is: study/cards.js. Where cards are kept: study/study.js. The snip itself: study/snip.js.
import { clamp } from './anim.js';
import { ICON } from './icons.js';
import { GAP, clozeOf, countsOf, dueOf, lineOf } from './study/cards.js';
import * as say from './study/say.js';
import { $, ask, binRow, cursorIn, esc, overTop } from './ui-common.js';

const MOST = 2000; // letters taken from a page onto a side (what you write yourself is kept whole)
const SIDES = { f: 'front', b: 'back' }; // a side here, and what it is called on a card
const NAMES = { f: 'Question', b: 'Answer' };
const FIELD = { f: 'cd-front', b: 'cd-back' };
const SLOT = { f: 'cd-pic-f', b: 'cd-pic-b' };
const other = (s) => (s === 'f' ? 'b' : 'f');
/** When a rated card comes: days is its due day less today (0 or less: it is due). */
const dueWords = (days) => say.dueSay(days);

/** A picture as a PNG (a clipboard takes nothing else): as it is, if it is one. */
async function toPng(blob) {
  if (blob.type === 'image/png') return blob;
  const img = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = img.width;
  canvas.height = img.height;
  canvas.getContext('2d').drawImage(img, 0, 0);
  img.close();
  const png = await new Promise((done) => canvas.toBlob(done, 'image/png'));
  canvas.width = canvas.height = 0;
  if (!png) throw new Error('no picture');
  return png;
}

export class CardsUI {
  initCards() {
    const r = () => this.app.reader;
    // what stands in the composer, a draft: { card (the kept card it is of; null: a new one), book, page, box,
    // f, b: { t, pic }, at (what it stands beside: { page, box }), cloze, blank, other, off, waiting }
    //   pic     null, or { blob, bytes, w, h, url (while it is shown), from (the side it is kept under), busy (a promise, while
    //           it is being made or read), missing (it should be in the database and is not) }
    //   cloze   what “Blank it out” makes of it: { front, back }; null where it was not made from words
    //   blank   it is blanked out
    //   other   the two texts it has the other way (blanked out, or not), as they were left: { f, b }; null: never yet
    //   waiting the side that waits for a snip, while the composer is out of the way for it
    this.cardOpen = null;
    this.cardSideLast = 'b'; // the side a snip's picture was given last: the answer, until you say otherwise
    $('rb-snip').addEventListener('click', () => {
      r().startSnip();
      this.pokeChrome();
    });
    const pop = $('card-pop');
    // (keys pressed on its buttons are the card's, not the reader's; Esc goes on, and shuts it: main.js, onKey)
    pop.addEventListener('keydown', (e) => e.key !== 'Escape' && e.stopPropagation());
    pop.addEventListener('click', (e) => this.cardClick(e));
    // a press on anything but a field leaves the cursor in its field. (A button takes no focus in WebKit, the field would
    // lose it all the same, and what is typed next would go to the reader as keys of its own.)
    pop.addEventListener('mousedown', (e) => !e.target.closest('textarea') && e.preventDefault());
    // … and so does a press on the bars or in the panel. (Only while it is in the composer: a name typed in the panel is
    // kept as its field is left)
    for (const id of ['bar', 'tray', 'panel']) $(id).addEventListener('mousedown', (e) => pop.contains(document.activeElement) && !e.target.closest('input, select, textarea') && e.preventDefault());
    $('lp-dark').addEventListener('click', () => this.cardsDark()); // (after ui-room.js has turned the pages dark or light)
    window.addEventListener('pagehide', () => this.closeCard()); // (the app is left with a card open: it is kept)
  }

  /** The composer's two fields, new ones for whatever is written into them: what can be undone and done again belongs to
   *  the field, and brought another card's words into this one. */
  cardFields() {
    for (const s of ['f', 'b']) {
      const text = $(FIELD[s]).cloneNode();
      text.value = ''; // (else the cursor stays before the words, should the same ones be written into it: ui-notes.js, noteField)
      $(FIELD[s]).replaceWith(text);
      text.addEventListener('input', () => {
        const d = this.cardOpen;
        if (!d || !text.isConnected) return; // (nothing done in the fields of the card before counts for this one)
        d[s].t = text.value;
        this.cardGrow(text);
      });
      text.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.isComposing || e.keyCode === 229) return; // (Esc and Enter belong to the accent or the Chinese character being typed just now)
        if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
          e.preventDefault();
          this.closeCard();
        } else if (e.key === 'Tab' && !e.altKey && !e.metaKey && !e.ctrlKey && (s === 'f' ? !e.shiftKey : e.shiftKey && !(this.cardOpen && this.cardOpen.b.pic))) {
          // Tab goes from the question straight to the answer, ⇧Tab back (the buttons of a picture on the answer lie between
          // them: ⇧Tab from the answer goes to those first)
          e.preventDefault();
          this.cardTo(other(s));
        }
      });
    }
  }

  syncSnipping(on) {
    $('rb-snip').setAttribute('aria-pressed', String(on));
  }

  /** Pictures of pages are shown as the pages are: light on dark while “Dark pages” is on. (The lighting leaves no mark
   *  in the document: this puts one on the body, for css/cards.css.) */
  cardsDark() {
    const L = this.app.lighting;
    this.body.toggleAttribute('data-cd-dark', !!(L && L.dark));
  }

  // ------------------------------------------------------------------ a card is made
  /** “Make a card of it”: the words picked up are the answer, and the question is yours to write. (ui-book.js) */
  cardFromPicked() {
    const r = this.app.reader;
    const P = r.picked;
    if (!P) return;
    const all = r.pickedText();
    const words = all.slice(0, MOST);
    if (all.length > MOST) this.toast(`Only the first ${MOST} letters were taken`, 3200);
    const cloze = clozeOf(P.t.str, P.a, P.b);
    const box = [Math.min(...P.wash.map((w) => w.x0)), Math.min(...P.wash.map((w) => w.y0)), Math.max(...P.wash.map((w) => w.x1)), Math.max(...P.wash.map((w) => w.y1))];
    const { page } = P;
    r.dropPicked();
    this.cardShow({ card: null, book: r.meta.id, page, box: null, v: (box[1] + box[3]) / 2, u: (box[0] + box[2]) / 2, f: { t: '', pic: null }, b: { t: words, pic: null }, at: { page, box }, cloze: cloze.front === GAP ? null : { front: cloze.front.slice(0, MOST), back: cloze.back.slice(0, MOST) }, blank: false, other: null, off: false, waiting: null });
  }

  /** A box was snipped (study/snip.js: dropSnip): a card with its picture on one side. got: { page, box }. */
  cardFromSnip(got) {
    const d = { card: null, book: this.app.reader.meta.id, page: got.page, box: got.box, f: { t: '', pic: null }, b: { t: '', pic: null }, at: got, cloze: null, blank: false, other: null, off: false, waiting: null };
    this.cardTake(d, this.cardSideLast, got);
    this.cardShow(d);
  }

  /** A kept card, to change it: from the list, or for anyone else with a kept card in hand. */
  openCard(card) {
    if (!card) return;
    const now = this.cardOpen;
    if (now && now.card && now.card.id === card.id) {
      // it stands there already, as you left it; or it is out of the way for a snip: that is over, which brings it back
      if (now.waiting) this.app.reader.startSnip(false);
      return;
    }
    const d = { card, book: card.book, page: card.page, box: card.box || null, f: { t: card.front.t || '', pic: null }, b: { t: card.back.t || '', pic: null }, at: card.box ? { page: card.page, box: card.box } : null, cloze: null, blank: false, other: null, off: !!card.off, waiting: null };
    for (const s of ['f', 'b']) if (card[SIDES[s]].pic) this.cardLoad(d, s);
    this.cardShow(d);
  }

  /** Shut the composer, if it is open: the card is kept (cardShut). */
  closeCard() {
    const d = this.cardOpen;
    if (!d) return;
    if (d.waiting) {
      // (out of the way for a snip: that is over, which brings it back, and then it is shut like any other)
      this.app.reader.startSnip(false);
      if (d.waiting) this.cardSnipBack(d, null);
    }
    if (this.cardOpen) this.closePopovers();
  }

  /** The draft d stands in the composer. (A card that stood there is kept first.) */
  cardShow(d) {
    this.closeCard();
    this.pop('card-pop', true, null);
    this.cardOpen = d;
    this.cardsDark();
    this.cardWrite();
    this.cardPics();
    this.cardActs();
    $('cd-foot').innerHTML = `${binRow('card-del', 'Delete this card', 'Delete it')}${
      d.card ? `<label class="cd-aside"><span class="quiet">Put aside</span><button type="button" class="switch" role="switch" data-act="aside" aria-checked="${d.off}" aria-label="Put aside"></button></label>` : ''
    }<button type="button" class="btn main" data-act="done" aria-label="Done" title="Done">${ICON.check}</button>`;
    ask($('cd-foot'), 'card-del', () => {
      this.cardOpen = null; // (so that shutting it keeps nothing)
      this.closePopovers();
      this.cardClear(d);
      // (asked for twice over: nothing more is said, as for a note, unless it did not work)
      if (d.card) this.app.study.dropCard(d.card.id).catch(() => this.toast('Could not delete the card', 2600));
    });
    this.placePop();
    // a new card: the cursor stands where there is something to write; a kept one is there to be read first
    const first = d.card ? 'f' : d.f.t || d.f.pic ? 'b' : 'f';
    if (!d.card || !this.app.isTouch) cursorIn($(FIELD[first]), () => this.cardOpen === d && !d.waiting);
  }

  /** It has been shut (ui.js: shut): the card is kept, unless both its sides are empty. Not while it is only out of the
   *  way for a snip of its other side. */
  cardShut() {
    const d = this.cardOpen;
    if (!d || d.waiting) return;
    this.cardOpen = null;
    for (const s of ['f', 'b']) $(FIELD[s]).blur();
    this.cardClear(d);
    // (its picture may still be being made: the Mac app waits for that when it quits, macos/Resources/shim.js: flush)
    this.keeping = Promise.allSettled([this.keeping, this.cardKeep(d)]);
  }

  /** Nothing of d is on the screen any more: its pictures' addresses are given back. */
  cardClear(d) {
    for (const s of ['f', 'b']) {
      const pic = d[s].pic;
      if (pic && pic.url) URL.revokeObjectURL(pic.url);
      if (pic) pic.url = '';
      $(SLOT[s]).innerHTML = '';
    }
  }

  /** Keep what the draft says: a new card, a changed one; one emptied goes. */
  async cardKeep(d) {
    const { study } = this.app;
    await Promise.all(['f', 'b'].map((s) => d[s].pic && d[s].pic.busy)); // (a picture on its way: these never reject)
    // (one that could not be read when the card was opened stays where it is. Moved to the other side it is asked for once more)
    for (const s of ['f', 'b']) {
      const pic = d[s].pic;
      const got = pic && pic.missing && pic.from !== s ? await study.pic(d.card.id, pic.from) : null;
      if (got) Object.assign(pic, got, { missing: false });
    }
    const text = (s) => d[s].t.trim();
    const has = (s) => !!d[s].pic && (!!d[s].pic.blob || (!!d[s].pic.missing && d[s].pic.from === s));
    const give = (s) => ({ blob: d[s].pic.blob, bytes: d[s].pic.bytes, w: d[s].pic.w, h: d[s].pic.h });
    const sides = ['f', 'b'].filter((s) => text(s) || has(s)).length;
    const empty = !sides;
    // (a card with one side empty is kept, and no sitting asks it until it is finished: the toast says so)
    const tell = (ok) => (ok ? this.toast(sides === 2 ? 'Card kept' : 'Card kept. One side is still empty', sides === 2 ? 1400 : 2600) : this.toast('Could not save the card', 2600));
    try {
      if (!d.card) {
        if (empty) return;
        const made = await study.addCard({ book: d.book, page: d.page, box: d.box, v: d.v, u: d.u, front: { t: text('f') }, back: { t: text('b') }, pics: { f: has('f') ? give('f') : null, b: has('b') ? give('b') : null } });
        tell(made);
        return;
      }
      if (empty) {
        await study.dropCard(d.card.id).then(() => this.toast('Empty card deleted', 2200), () => this.toast('Could not delete the card', 2600));
        return;
      }
      // only the pictures that changed are written: one put there or moved there (its blob), one taken off (null)
      const pics = {};
      for (const s of ['f', 'b']) {
        const kept = has(s) && d[s].pic.from === s;
        if (has(s) && !kept) pics[s] = give(s);
        else if (!has(s) && d.card[SIDES[s]].pic) pics[s] = null;
      }
      const same = !Object.keys(pics).length && text('f') === d.card.front.t && text('b') === d.card.back.t && d.off === !!d.card.off;
      if (same) return;
      const kept = await study.saveCard({ ...d.card, box: d.box, front: { t: text('f'), pic: has('f') }, back: { t: text('b'), pic: has('b') }, off: d.off }, pics);
      tell(kept);
    } catch (err) {
      console.warn(err);
      tell(false);
    }
  }

  // ------------------------------------------------------------------ its pictures
  /** A snip's picture for side s of d: asked for now, there when it is made. got: { page, box }. */
  cardTake(d, s, got) {
    const pic = { blob: null, w: 0, h: 0, url: '', from: null, busy: null, missing: false };
    d[s].pic = pic;
    pic.busy = this.app.reader.snipPicture(got.page, got.box).then(
      (p) => Object.assign(pic, { blob: p.blob, bytes: p.bytes, w: p.w, h: p.h, busy: null }),
      (err) => {
        pic.busy = null;
        for (const k of ['f', 'b']) if (d[k].pic === pic) d[k].pic = null; // (wherever it has been moved to since)
        // (the book was closed over it: nothing to say)
        if (!['stale', 'cancelled'].includes(err && err.message)) this.toast(err && err.message === 'empty' ? 'No page in that box' : 'Could not take the picture', 2600);
      },
    ).then(() => this.cardCame(d));
  }

  /** The kept picture of side s of the card d is of, read from the database. */
  cardLoad(d, s) {
    const pic = { blob: null, w: 0, h: 0, url: '', from: s, busy: null, missing: false };
    d[s].pic = pic;
    pic.busy = this.app.study.pic(d.card.id, s).then((p) => p, () => null).then((p) => {
      pic.busy = null;
      if (p) Object.assign(pic, { blob: p.blob, bytes: p.bytes, w: p.w, h: p.h });
      else pic.missing = true;
      this.cardCame(d);
    });
  }

  /** A picture of d has come, or will not: the composer shows it. A new card with nothing at all on it is shut. */
  cardCame(d) {
    if (this.cardOpen !== d || d.waiting) return;
    if (!d.card && !d.f.t.trim() && !d.b.t.trim() && !d.f.pic && !d.b.pic) return this.closeCard();
    const at = document.activeElement;
    const box = at && at.closest('#card-pop [id]');
    this.cardPics();
    this.cardActs();
    this.placePop();
    if (at === $(FIELD.f) || at === $(FIELD.b)) at.scrollIntoView({ block: 'nearest' }); // (the picture has pushed it down)
    else if (box && !at.isConnected) (box.querySelector(`[data-act="${at.dataset.act}"]${at.dataset.to ? `[data-to="${at.dataset.to}"]` : ''}`) || $(FIELD.f)).focus({ preventScroll: true }); // (a button the keyboard was on was written anew)
  }

  /** “Copy the picture”. A new card that is this one picture and nothing else was only wanted for the clipboard: no card is kept. */
  cardCopy(s) {
    const d = this.cardOpen;
    const pic = d && d[s].pic;
    if (!pic || !pic.blob) return;
    const only = !d.card && !d.f.t.trim() && !d.b.t.trim() && !d[other(s)].pic;
    const png = toPng(pic.blob);
    if (this.studyCopyPicture) this.studyCopyPicture(png);
    else {
      png.catch(() => {});
      this.toast('Could not copy', 2400);
    }
    if (!only) return;
    this.cardOpen = null;
    this.closePopovers();
    this.cardClear(d);
  }

  /** May a part of a page be snipped for d now? Its book is open and being read. */
  cardCanSnip(d) {
    const r = this.app.reader;
    return r.isOpen && r.phase === 'reading' && r.meta.id === d.book;
  }

  /** “Snip the other side”: the composer goes out of the way while a box is drawn, and comes back with it. */
  cardSnipOther() {
    const d = this.cardOpen;
    const r = this.app.reader;
    if (!d || !this.cardCanSnip(d)) return;
    const s = !d.f.pic && !d.b.pic ? this.cardSideLast : !d.b.pic ? 'b' : !d.f.pic ? 'f' : null;
    if (!s) return;
    d.waiting = s;
    this.shut('card-pop'); // (cardShut sees `waiting`, and keeps its hands off the card)
    r.startSnip(true, (got) => this.cardSnipBack(d, got));
    if (!r.snipping && d.waiting) this.cardSnipBack(d, null); // (it would not begin)
  }

  /** Back from it. got: { page, box }; null: nothing was taken (Esc, the book closed, the picture copied instead). */
  cardSnipBack(d, got) {
    const s = d.waiting;
    d.waiting = null;
    if (this.cardOpen !== d) return;
    if (got && s && !d[s].pic) {
      if (!d.box && got.page === d.page) d.box = got.box; // (where on its page the first snip was taken)
      d.at = got;
      this.cardTake(d, s, got);
    }
    this.pop('card-pop', true, null);
    this.cardPics();
    this.cardActs();
    this.placePop();
    this.cardTo(got && s ? other(s) : 'f');
  }

  /** The cursor goes to side s, and in a low window, where the composer scrolls, the field comes into view. */
  cardTo(s) {
    $(FIELD[s]).focus({ preventScroll: true });
    $(FIELD[s]).scrollIntoView({ block: 'nearest' });
  }

  // ------------------------------------------------------------------ the composer's parts
  /** The two texts, into their fields. */
  cardWrite() {
    const d = this.cardOpen;
    const at = ['f', 'b'].find((s) => document.activeElement === $(FIELD[s]));
    this.cardFields();
    for (const s of ['f', 'b']) {
      const text = $(FIELD[s]);
      text.value = d[s].t;
      this.cardGrow(text);
    }
    if (at) $(FIELD[at]).focus({ preventScroll: true });
  }

  /** A field is as high as what is written in it (css/cards.css sets the least and the most). The composer grows
   *  downwards; at the foot of the window it moves up instead. */
  cardGrow(text) {
    text.style.height = 'auto';
    text.style.height = `${text.scrollHeight}px`;
    const el = $('card-pop');
    const over = el.getBoundingClientRect().bottom - (window.innerHeight - 86);
    if (over > 0 && el.style.top !== 'auto') el.style.top = `${Math.max(overTop() + 70, el.offsetTop - Math.ceil(over))}px`;
  }

  /** The pictures, each over its side's field: the picture (or what is the matter with it), which side it is, copy, off. */
  cardPics() {
    const d = this.cardOpen;
    for (const s of ['f', 'b']) {
      const slot = $(SLOT[s]);
      const pic = d[s].pic;
      slot.hidden = !pic;
      if (!pic) {
        slot.innerHTML = '';
        continue;
      }
      if (pic.blob && !pic.url) pic.url = URL.createObjectURL(pic.blob);
      slot.innerHTML = `${pic.blob ? `<img src="${pic.url}" width="${esc(pic.w)}" height="${esc(pic.h)}" alt="A part of the page">` : `<p class="quiet">${pic.missing ? 'This picture is missing' : 'Taking the picture…'}</p>`}
        <div class="cd-bar"><div class="seg" role="radiogroup" aria-label="The picture is the">${['f', 'b'].map((k) => `<button type="button" role="radio" data-act="to" data-to="${k}" aria-checked="${k === s}">${NAMES[k]}</button>`).join('')}</div>
        <button type="button" class="ib" data-act="copy" aria-label="Copy the picture" title="Copy the picture"${pic.blob ? '' : ' disabled'}>${ICON.copy}</button>
        <button type="button" class="ib" data-act="unpic" aria-label="Take the picture off" title="Take the picture off">${ICON.close}</button></div>`;
    }
  }

  /** What can be done to the card as it stands. */
  cardActs() {
    const d = this.cardOpen;
    const snip = this.cardCanSnip(d) && (!d.f.pic || !d.b.pic);
    $('cd-acts').innerHTML = `${d.cloze ? `<button type="button" data-act="blank" aria-pressed="${d.blank}">Blank it out</button>` : ''}<button type="button" data-act="swap">Swap sides</button>${
      snip ? `<button type="button" data-act="snip">${d.f.pic || d.b.pic ? 'Snip the other side' : 'Snip a picture'}</button>` : ''
    }`;
  }

  cardClick(e) {
    const b = e.target.closest('button');
    const d = this.cardOpen;
    if (!b || !d) return;
    const act = b.dataset.act;
    const s = b.closest(`#${SLOT.f}`) ? 'f' : b.closest(`#${SLOT.b}`) ? 'b' : null; // (a picture's buttons: the side it is on)
    // (pressed from the keyboard, it has the focus: what is written anew below must not leave that to the page behind)
    const keep = document.activeElement !== b ? '' : act === 'unpic' ? `#${FIELD[s]}` : `[data-act="${act}"]${act === 'to' ? `[data-to="${b.dataset.to}"][aria-checked="true"]` : ''}`;
    const back = () => {
      const el = keep && $('card-pop').querySelector(keep);
      if (el) el.focus({ preventScroll: true });
    };
    if (act === 'done') return this.closeCard();
    if (act === 'copy' && s) return this.cardCopy(s);
    if (act === 'snip') return this.cardSnipOther();
    if (act === 'aside') {
      d.off = !d.off;
      b.setAttribute('aria-checked', String(d.off));
      return;
    }
    if (act === 'blank' && d.cloze) {
      // the sentence with a gap asks, the words answer; pressed again, what stood there before is back. What was typed
      // the one way or the other is kept with it: the button takes nothing away that another press would not bring back.
      const next = d.other || { f: d.cloze.front, b: d.cloze.back };
      d.other = { f: d.f.t, b: d.b.t };
      [d.f.t, d.b.t] = [next.f, next.b];
      d.blank = !d.blank;
      this.cardWrite();
      this.cardActs();
      return void back();
    }
    if (act === 'swap') {
      [d.f, d.b] = [d.b, d.f];
      if (d.other) d.other = { f: d.other.b, b: d.other.f };
      this.cardWrite();
    } else if (act === 'to' && s && b.dataset.to !== s) {
      // the picture changes sides (with the other side's picture, if it has one); the words stay
      [d.f.pic, d.b.pic] = [d.b.pic, d.f.pic];
      if (!d.card) this.cardSideLast = b.dataset.to;
    } else if (act === 'unpic' && s) {
      if (d[s].pic.url) URL.revokeObjectURL(d[s].pic.url);
      d[s].pic = null;
    } else return;
    this.cardPics();
    this.cardActs();
    this.placePop();
    back();
  }

  // ------------------------------------------------------------------ where it stands
  /** Where the words or the box the card was made from are on the screen: { l, r, t, b }. Null while their page is not
   *  one of the two that lie open, or is in the air. */
  cardSpot(d) {
    const r = this.app.reader;
    if (!d.at || !this.cardCanSnip(d) || !Object.values(r.spreadPages()).includes(d.at.page)) return null;
    const [u0, v0, u1, v1] = d.at.box;
    const out = { l: Infinity, r: -Infinity, t: Infinity, b: -Infinity };
    for (const [u, v] of [[u0, v0], [u1, v0], [u0, v1], [u1, v1]]) {
      const q = r.pagePx(d.at.page, u, v);
      if (!q) return null;
      out.l = Math.min(out.l, q[0]);
      out.r = Math.max(out.r, q[0]);
      out.t = Math.min(out.t, q[1]);
      out.b = Math.max(out.b, q[1]);
    }
    return out;
  }

  /** Beside a panel that is open; else beside what the card was made from; else in the middle. On a small screen at the
   *  top, clear of the keyboard. (ui.js: placePop) */
  placeCard() {
    const el = $('card-pop');
    const d = this.cardOpen;
    const W = window.innerWidth;
    const H = window.innerHeight;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const top = overTop() + 70; // (under the bar)
    let x = (W - w) / 2;
    let y = top + 6;
    if (W > 640) {
      const review = $('review');
      const p = this.panelMode ? this.panel.getBoundingClientRect() : null;
      const box = !p && d && !(review && !review.hidden) ? this.cardSpot(d) : null;
      if (p) x = p.left < W / 2 ? p.right + 14 : p.left - 14 - w;
      else if (box) {
        x = box.r + 14 + w < W - 10 ? box.r + 14 : box.l - 14 - w;
        y = (box.t + box.b) / 2 - h / 2;
      } else y = (H - h) / 2;
    }
    el.style.left = `${Math.round(clamp(x, 10, Math.max(10, W - w - 10)))}px`;
    el.style.top = `${Math.round(clamp(y, top, Math.max(top, H - h - 86)))}px`;
    el.style.bottom = 'auto';
    el.style.setProperty('--from', '6px');
  }

  // ------------------------------------------------------------------ the open book's cards
  /** The book's panel gets a tab for its cards, last before “All books”. (ui-book.js: openBook, before the tabs are bound.)
   *  What the panel's own markup already has of it is left alone. */
  cardsTab(body) {
    const all = body.querySelector('#f-rest > .seg [data-act="all"]');
    if (!all) return;
    if (!body.querySelector('[data-tab="cards"]')) all.insertAdjacentHTML('beforebegin', `<button type="button" role="tab" data-tab="cards" aria-label="Cards" title="Cards">${ICON.cards}</button>`);
    if (!body.querySelector('[data-pane="cards"]')) body.querySelector('#f-rest').insertAdjacentHTML('beforeend', '<div data-pane="cards" hidden></div>');
  }

  /** The cards of the open book, in the order of its pages. */
  fillCards(el) {
    const { reader: r, study } = this.app;
    if (!el || !r.isOpen) return;
    this.cardsDark();
    if (this.cardsSeen) this.cardsSeen.disconnect();
    this.cardsSeen = null;
    if (!study || !study.loaded) {
      el.innerHTML = ''; // (filled when the cards have been read: onCards)
      return;
    }
    const day = study.today();
    const cards = [...study.cardsOf(r.meta.id)].sort((a, b) => (a.page || 0) - (b.page || 0) || a.made - b.made);
    if (!cards.length) {
      el.innerHTML = `<div class="none" role="img" aria-label="No cards yet">${ICON.cards}${ICON.snip}</div><p class="quiet cd-hint">Pick up some words and make a card of them, or snip a part of the page</p>`;
      return;
    }
    const n = countsOf(cards, day);
    const when = (c) => {
      const at = dueOf(c, day);
      return at.kind === 'aside' ? 'put aside' : at.kind === 'unfinished' ? 'not finished' : at.kind === 'new' ? (at.days > 0 ? 'new, from tomorrow' : 'new') : dueWords(at.days);
    };
    const row = (c) => {
      const line = lineOf(c);
      const side = c.front.pic ? 'f' : !line && c.back.pic ? 'b' : ''; // (the question's picture; with no words at all, the answer's)
      const page = c.page ? r.pageName(c.page) : ''; // (a card can be without a page: one that came from elsewhere)
      const due = when(c);
      const name = ` aria-label="${esc(`${line || 'Picture'}, ${page ? `page ${page}, ` : ''}${due}`)}"`; // (read out, a page's bare number would be taken for a count)
      return `<li><button type="button" data-card="${esc(c.id)}"${c.off ? ' class="off"' : ''}${name}>${side ? `<img class="cd-thumb" data-pic="${side}" alt="">` : ''}<span class="w">${esc(line)}</span><span class="n">${esc(page)}<small>${esc(due)}</small></span></button></li>`;
    };
    el.innerHTML = `<div class="line"><span class="quiet">${n.all === 1 ? '1 card' : `${n.all} cards`} · ${n.due ? `${n.due} due` : 'none due'}</span><button type="button" class="btn" data-act="drill"${n.all - n.aside - n.unfinished ? '' : ' disabled'}>Drill these</button></div>
      <ul class="rows cd-list">${cards.map(row).join('')}</ul>`;
    el.addEventListener('click', (this.cardsClick ??= (e) => {
      const b = e.target.closest('button');
      if (!b || this.panelMode !== 'book') return;
      if (b.dataset.act === 'drill') {
        const book = this.app.reader.meta.id;
        this.closePanel();
        if (this.openReview) this.openReview({ kind: 'cards', book, drill: true });
        return;
      }
      const card = b.dataset.card && this.app.study.card(b.dataset.card);
      if (card) this.openCard(card);
    }));
    // small pictures, only of the rows in view
    const show = (img) =>
      study
        .pic(img.closest('[data-card]').dataset.card, img.dataset.pic)
        .then(async (p) => {
          if (!p || !img.isConnected) return;
          // (drawn at the size it is shown: a snip as it is takes some 5 MB once it is unpacked, and there may be hundreds)
          const whole = await createImageBitmap(p.blob);
          // (if another tab shows by now it has no size: then what a small picture takes, css/cards.css)
          const k = Math.min(1, 2 * Math.max((img.offsetWidth || 64) / whole.width, (img.offsetHeight || 48) / whole.height));
          const c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(whole.width * k));
          c.height = Math.max(1, Math.round(whole.height * k));
          const x = c.getContext('2d');
          x.imageSmoothingQuality = 'high';
          x.drawImage(whole, 0, 0, c.width, c.height);
          whole.close();
          img.src = c.toDataURL();
        })
        .catch(() => {});
    const imgs = [...el.querySelectorAll('img[data-pic]')];
    if (!imgs.length) return;
    if (!('IntersectionObserver' in window)) return imgs.forEach(show);
    const seen = new IntersectionObserver(
      (list) => {
        for (const it of list) {
          if (!it.isIntersecting) continue;
          seen.unobserve(it.target);
          show(it.target);
        }
      },
      { root: this.panelBody, rootMargin: '240px 0px' },
    );
    this.cardsSeen = seen;
    imgs.forEach((img) => seen.observe(img));
  }

  /** Cards were made, changed, rated or read from the database (study.js, by way of ui-study.js: onStudy): the list is
   *  written again, if it has been written. */
  onCards(kind, id) {
    this.cardsDark();
    if (kind !== 'cards' && kind !== 'load') return;
    const r = this.app.reader;
    const box = this.panelMode === 'book' && this.panelBody.querySelector('[data-pane="cards"]');
    if (box && r.isOpen && (!id || id === r.meta.id) && (kind === 'load' || box.firstElementChild)) this.fillCards(box);
  }
}
