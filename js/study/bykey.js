// (study) What a tap, a hold and a drag do on the open book, with the keyboard alone. W picks a word up, the arrows go on to
// the next word or line, with Shift they draw it out, and Return goes to what can be done with it (highlight, note, card).
// While a note or a snip waits for its place, Return gives it the page that lies open (Shift: the other one of two).
// Mixed into Reader (reader.js), like words.js, whose `picked` it uses.
import { boxes, wordAt } from '../text.js';
import { NOTE_SIZE } from '../notes.js';

const lists = new WeakMap(); // a page's words → where each begins and ends

/** The words of a page, in the order they are read: [[from, to), …]. */
export function wordsOf(t) {
  let out = lists.get(t);
  if (out) return out;
  out = [];
  for (let i = 0; i < t.str.length; ) {
    const w = wordAt(t, i);
    if (!w || w[1] <= i) {
      i++;
      continue;
    }
    if (boxes(t, w[0], w[1]).length) out.push(w);
    i = w[1];
  }
  lists.set(t, out);
  return out;
}

/** From word k, the word in the next line (by 1) or the one before (-1) that stands nearest under or over it; k itself, if there is none. */
export function wordBelow(t, list, k, by) {
  const lineOf = (w) => t.lines.findIndex((l) => w[0] >= l.a && w[0] < l.b);
  const mid = ([a, b]) => (t.lines[lineOf([a, b])].down ? t.ys[a] + t.ye[Math.max(a, b - 1)] : t.xs[a] + t.xe[Math.max(a, b - 1)]) / 2;
  const at = lineOf(list[k]);
  if (at < 0) return k;
  for (let l = at + by; l >= 0 && l < t.lines.length; l += by) {
    let best = -1;
    list.forEach((w, i) => {
      if (lineOf(w) === l && (best < 0 || Math.abs(mid(w) - mid(list[k])) < Math.abs(mid(list[best]) - mid(list[k])))) best = i;
    });
    if (best >= 0) return best;
  }
  return k;
}

export class ByKey {
  /** The pages that lie open, in the order they are read. */
  openPages() {
    if (this.solo) return [this.pageHere()];
    const { left, right } = this.spreadPages();
    return (this.meta.rtl ? [right, left] : [left, right]).filter(Boolean);
  }

  /** W: a word is picked up: the find you are at, else the one you had last, else the page's first. Again: the other page's first. */
  pickByKey() {
    if (this.phase !== 'reading' || !this.text || !this.ink || this.held || this.flights.length) return;
    if (!this.text.doc) return void this.app.ui.toast('The words are still being read', 1800);
    if (this.tool) this.setTool(this.tool);
    this.startNote(false);
    this.startSnip(false);
    const pages = this.openPages();
    const had = this.picked && this.picked.byKey ? this.picked.page : 0;
    const f = this.search;
    const hit = !had && f && f.at >= 0 && pages.includes(f.hits[f.at].n) ? f.hits[f.at] : null;
    const last = !had && !hit && this.lastWord && pages.includes(this.lastWord.page) ? this.lastWord : null;
    const from = had ? pages.indexOf(had) + 1 : hit ? pages.indexOf(hit.n) : last ? pages.indexOf(last.page) : 0;
    const order = [...pages.slice(from), ...pages.slice(0, from)];
    const { visit, s } = this;
    const go = () => {
      if (this.visit !== visit || this.s !== s || this.phase !== 'reading') return;
      for (const n of order) {
        const t = this.text.words(n, go);
        if (!t) return; // (it comes back here once they are there)
        const list = wordsOf(t);
        if (!list.length) continue;
        let k = 0;
        let to = null;
        if (hit && hit.n === n) {
          k = Math.max(0, list.findIndex((w) => w[1] > hit.a));
          to = Math.max(k, list.findLastIndex((w) => w[0] < hit.b));
        } else if (last && last.page === n) k = Math.min(last.k, list.length - 1);
        return this.wordsByKey(n, t, k, to ?? k);
      }
      this.app.ui.toast('There are no words to pick up here', 1800);
    };
    go();
  }

  /** Words `from` to `to` (either way round) of a page are picked up. */
  wordsByKey(page, t, from, to) {
    const list = wordsOf(t);
    this.pick(page, t, list[Math.min(from, to)][0], list[Math.max(from, to)][1]);
    if (!this.picked) return;
    this.picked.byKey = { from, to };
    this.lastWord = { page, k: to };
    if (this.zoomed) {
      const b = boxes(t, ...list[to])[0];
      if (b) this.lookAt(page, (b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2);
    }
    this.offerPicked();
    this.app.ui.voiceSay(this.pickedText());
  }

  /** A key while words picked up by key are in hand. True: it was theirs. */
  pickKey(k, e) {
    const P = this.picked;
    if (!P || !P.byKey) return false;
    if (k === 'Enter') {
      if (!e.repeat) this.app.ui.toPicked();
      return true;
    }
    if (k === ' ' || k === 'PageUp' || k === 'PageDown' || k === 'Home' || k === 'End') {
      this.dropPicked(); // (the page is turned: they stay behind)
      return false;
    }
    if (!k.startsWith('Arrow')) return false;
    const down = !!(P.t.lines[0] && P.t.lines[0].down);
    const [on, back, below, above] = down ? ['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'] : ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'];
    const list = wordsOf(P.t);
    const { from, to } = P.byKey;
    let next = to;
    if (k === on) next = to + 1;
    else if (k === back) next = to - 1;
    else if (k === below) next = wordBelow(P.t, list, to, 1);
    else if (k === above) next = wordBelow(P.t, list, to, -1);
    if (next >= 0 && next < list.length) {
      this.wordsByKey(P.page, P.t, e.shiftKey ? from : next, next);
      return true;
    }
    // past the page's last word (or before its first): on to the other page that lies open
    const pages = this.openPages();
    const n = pages[pages.indexOf(P.page) + (next < 0 ? -1 : 1)];
    const t = n && !e.shiftKey && this.text.words(n);
    if (t && wordsOf(t).length) {
      const k0 = next < 0 ? wordsOf(t).length - 1 : 0;
      this.wordsByKey(n, t, k0, k0);
    }
    return true;
  }

  /** Return while a note or a snip waits for its place. */
  placeByKey(e) {
    if (e.repeat || this.phase !== 'reading' || this.flights.length) return;
    const here = this.pageHere();
    const page = (e.shiftKey && this.openPages().find((n) => n !== here)) || here;
    if (this.snipping) {
      const then = this.snipThen;
      this.snipThen = null; // (it is told below, not by the mode's end)
      this.startSnip(false);
      (then || ((got) => this.app.ui.cardFromSnip(got)))({ page, box: [0, 0, 1, 1] });
      return;
    }
    this.startNote(false);
    // in the outer margin, under the notes that are there already
    const u = 0.94;
    const high = NOTE_SIZE * this.ink.aspect;
    const others = (this.meta.notes || []).filter((n) => n.page === page && Math.abs(n.u - u) < NOTE_SIZE);
    let v = 0.08;
    while (v < 0.95 && others.some((n) => Math.abs(n.v - v) < high)) v += high * 1.1;
    this.app.ui.openNote(this.addNote(page, u, v < 0.95 ? v : 0.08));
  }
}
