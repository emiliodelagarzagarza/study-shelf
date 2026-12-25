// Flash cards, as far as they can be told about without a screen or a disk: what a card holds, the sentence a word is
// blanked out of, the order in which cards are asked, and where a box of a page falls in the picture that is made of it
// (study/snip.js). Plain functions over plain JSON: nothing that is handed in is changed.
//
// A card   { id, book, page, made (ms), day (the day it was made, schedule.js: dayOf), front: { t, pic }, back: { t, pic },
//            box: [u0, v0, u1, v1] | null, sched (schedule.js: newSched), log: [[day, grade], …], off }
//   t        the words of a side; pic: the side has a picture (kept apart, in the store 'pics')
//   off      put aside: it is asked no more until it is taken back
import { isDue } from './schedule.js';

// ------------------------------------------------------------------ what a card holds
/** Nothing on this side: no words, no picture. */
export const sideEmpty = (side) => !side || (!String(side.t || '').trim() && !side.pic);
/** Nothing on either side: such a card is not kept. */
export const cardEmpty = (card) => sideEmpty(card.front) && sideEmpty(card.back);
/** Something on both sides: only such a card is asked. */
export const cardWhole = (card) => !sideEmpty(card.front) && !sideEmpty(card.back);
/** Never rated. */
export const isNew = (card) => !card.sched || card.sched.last == null;
/** In the daily review on `day`: due, or new and made before that day. */
export const dueNow = (card, day) => !card.off && cardWhole(card) && (isNew(card) ? card.day < day : isDue(card.sched, day));

/** Where a card stands on `day`, for a list: { kind, days }.
 *  'aside': put aside. 'unfinished': a side is empty. 'new': never rated; days until it joins the daily review (0 or
 *  less: it has). 'due': days is 0 or less, how long it has been waiting. 'later': days until it is due. */
export function dueOf(card, day) {
  if (card.off) return { kind: 'aside', days: 0 };
  if (!cardWhole(card)) return { kind: 'unfinished', days: 0 };
  if (isNew(card)) return { kind: 'new', days: card.day + 1 - day };
  const days = card.sched.due - day;
  return { kind: days > 0 ? 'later' : 'due', days };
}

/** How a set of cards stands on `day`: { all, due (in the daily review now), aside, unfinished }. */
export function countsOf(cards, day) {
  const n = { all: cards.length, due: 0, aside: 0, unfinished: 0 };
  for (const c of cards) {
    if (c.off) n.aside++;
    else if (!cardWhole(c)) n.unfinished++;
    else if (dueNow(c, day)) n.due++;
  }
  return n;
}

/** One line for a list: what the question says; where the question is only a picture, what the answer says; '' where
 *  there are no words at all. Cut after `most` letters. */
export function lineOf(card, most = 80) {
  const one = (side) => String((side && side.t) || '').replace(/\s+/g, ' ').trim();
  const letters = [...(one(card.front) || one(card.back))];
  return letters.length > most ? `${letters.slice(0, most - 1).join('').trimEnd()}…` : letters.join('');
}

// ------------------------------------------------------------------ the order they are asked in
/** A number from a string, the same every time (FNV-1a, then the last step of MurmurHash3 so that one changed letter
 *  changes all of it). */
function mix(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/**
 * The cards of a sitting on `day`, in the order they are asked. Left out: cards put aside, and cards with an empty side.
 * `book`: only this book's; else `shelfBooks` (ids): only those books'; else all.
 * The daily review: what is due, the longest overdue first, then by the day it was made; then the new cards made before
 * today, the oldest first. A drill: every card, whatever its date: the due ones as before, then the new ones (today's
 * too), then the rest, the soonest due first.
 * Cards that are alike in all that stand in an order of the day: by a number made from the day and the card's id, so the
 * same all day long (a sitting left and taken up again goes on as it was) and another one tomorrow.
 */
export function queueOf(cards, day, { book = null, shelfBooks = null, drill = false } = {}) {
  const among = !book && shelfBooks ? new Set(shelfBooks) : null;
  const mine = cards.filter((c) => !c.off && cardWhole(c) && (book ? c.book === book : among ? among.has(c.book) : true));
  const lot = new Map(mine.map((c) => [c, mix(`${day}:${c.id}`)]));
  const tie = (a, b) => lot.get(a) - lot.get(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const byDue = (a, b) => a.sched.due - b.sched.due || a.day - b.day || tie(a, b);
  const due = mine.filter((c) => !isNew(c) && isDue(c.sched, day)).sort(byDue);
  const fresh = mine.filter((c) => isNew(c) && (drill || c.day < day)).sort((a, b) => a.day - b.day || tie(a, b));
  if (!drill) return [...due, ...fresh];
  return [...due, ...fresh, ...mine.filter((c) => !isNew(c) && !isDue(c.sched, day)).sort(byDue)];
}

/** A card answered “Again” comes back in the same sitting. `rest`: the cards still to come (without it) → the same with it
 *  among them: `gap` cards on, or last where fewer are left. Any other answer: the card is not put back. */
export function requeue(rest, card, gap = 3) {
  const others = rest.filter((c) => c.id !== card.id);
  const at = Math.min(Math.max(0, gap), others.length);
  return [...others.slice(0, at), card, ...others.slice(at)];
}

// ------------------------------------------------------------------ a word blanked out of its sentence
/** What stands where the words were. */
export const GAP = '[…]';
const ROOM = 220; // letters of the sentence kept before the gap, and as many after it
// (these three as text.js has them: a line's end parts no words in Chinese or Japanese)
const WIDE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Bopomofo}\u3000-\u303f\u30fb\u30fc\uff00-\uffef]/u;
const AFTER_WIDE = new RegExp(`(${WIDE.source})\\s*\\n\\s*`, 'gu');
const BEFORE_WIDE = new RegExp(`\\s*\\n\\s*(?=${WIDE.source})`, 'gu');
/** A piece of a page's text as it is copied (text.js: plain, step for step): radicals as the letters they stand for, a
 *  word broken at a line's end whole again, the lines run on. */
const flat = (s) =>
  s
    .replace(/[\u2e9f\u2ef3\u2f00-\u2fd5]/g, (c) => c.normalize('NFKC'))
    .replace(/(\p{L})[-\u2010\u00ad¬]\n(?=\p{Ll})/gu, '$1')
    .replace(/\u00ad\n/g, '')
    .replace(/[\u00ad\u2060]/g, '')
    .replace(AFTER_WIDE, '$1')
    .replace(BEFORE_WIDE, '')
    .replace(/\s*\n\s*/g, ' ')
    .replace(/ {2,}/g, ' ')
    .trim();

// after these a full stop ends no sentence
const SHORT = new Set(['cf', 'vs', 'viz', 'fig', 'figs', 'eq', 'eqs', 'sec', 'ch', 'no', 'vol', 'pp', 'p', 'al', 'dr', 'mr', 'mrs', 'ms', 'prof', 'st', 'approx', 'resp', 'ed', 'eds']);
const OPENS = /^["'“‘(\[]?[\p{Lu}\p{N}]/u; // how a sentence begins
const ITEM = /^(?:[•◦▪■□●○‣⁃∙·*]\s|\d{1,3}[.)]\s|[a-zA-Z]\)\s|\([0-9a-zA-Z]{1,3}\)\s)/; // … and an entry of a list

/** Where sentences begin in a page's text (its lines end in '\n', in the order the PDF draws them): a sorted list of places. */
function begins(s) {
  const at = new Set([0]);
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if ('。！？'.includes(c)) {
      let j = i + 1;
      while (j < s.length && '。！？」』”’'.includes(s[j])) j++;
      while (j < s.length && /\s/.test(s[j])) j++;
      at.add(j);
      i = j - 1;
      continue;
    }
    if (!'.!?…'.includes(c)) continue;
    let j = i + 1;
    while (j < s.length && '.!?…'.includes(s[j])) j++;
    while (j < s.length && '"\'”’)]'.includes(s[j])) j++;
    if (j < s.length && !/\s/.test(s[j])) continue; // (3.14, e.g., a web address)
    let k = j;
    while (k < s.length && /\s/.test(s[k])) k++;
    if (k < s.length && !OPENS.test(s.slice(k, k + 2))) continue;
    if (c === '.' && j === i + 1) {
      const word = (s.slice(Math.max(0, i - 12), i).match(/[\p{L}.]+$/u) || [''])[0];
      // an initial (J. Smith), letters with stops between them (e.g., i.e.), a short form (Fig. 3)
      if ((word.length === 1 && /\p{Lu}/u.test(word)) || word.includes('.') || SHORT.has(word.toLowerCase())) continue;
    }
    at.add(k);
    i = j - 1;
  }
  // a line much shorter than the page's lines ends a paragraph or is a heading; an entry of a list begins a line
  const lines = [];
  for (let i = 0; i <= s.length; ) {
    let j = s.indexOf('\n', i);
    if (j < 0) j = s.length;
    lines.push([i, j]);
    i = j + 1;
  }
  const full = lines.map(([x, y]) => y - x).filter((n) => n >= 20).sort((p, q) => p - q);
  const usual = full.length >= 3 ? full[full.length >> 1] : 0;
  for (let n = 1; n < lines.length; n++) {
    const [x, y] = lines[n];
    const [px, py] = lines[n - 1];
    const head = s.slice(x, y).trimStart();
    const before = s.slice(px, py).trimEnd();
    const short = usual > 0 && before.length < 0.6 * usual && !/[-\u2010\u00ad¬,;:]$/.test(before) && (OPENS.test(head.slice(0, 2)) || /^[\u2013\u2014-]\s/.test(head));
    if (head && (short || ITEM.test(head))) at.add(y - head.length);
  }
  return [...at].sort((p, q) => p - q);
}

/**
 * A card with a gap, of words picked up on a page. pageText: the page's text as text.js reads it (its lines end in
 * '\n'); a, b: the letters picked up, from a up to b. → { front, back }: the sentence they stand in with GAP in their
 * place, and the words themselves. Of a long sentence, ROOM letters either side of the gap are kept, cut between words,
 * with … where it was cut. Where the words are all there is of their sentence, front is GAP alone.
 */
export function clozeOf(pageText, a, b) {
  const s = String(pageText || '');
  a = Math.max(0, Math.min(s.length, a | 0));
  b = Math.max(a, Math.min(s.length, b | 0));
  const back = flat(s.slice(a, b));
  if (!back) return { front: GAP, back };
  const at = begins(s);
  let from = 0;
  let to = s.length;
  for (const p of at) if (p <= a) from = p;
  for (let i = at.length - 1; i >= 0; i--) if (at[i] >= b) to = at[i];
  const rawL = s.slice(from, a);
  const rawR = s.slice(b, to);
  let left = [...flat(rawL)];
  let right = [...flat(rawR)];
  if (left.length > ROOM) {
    left = left.slice(left.length - ROOM);
    const sp = left.indexOf(' ');
    if (sp >= 0 && sp < 40) left = left.slice(sp + 1);
    left = ['…', ' ', ...left];
  }
  if (right.length > ROOM) {
    right = right.slice(0, ROOM);
    const sp = right.lastIndexOf(' ');
    if (sp > ROOM - 40) right = right.slice(0, sp);
    right = [...right, ' ', '…'];
  }
  left = left.join('');
  right = right.join('');
  if (((left + right).match(/[\p{L}\p{N}]/gu) || []).length < 3) return { front: GAP, back };
  // a space beside the gap where the page has one; none where only a line ends beside a Chinese or Japanese letter
  const gapL = rawL.match(/\s*$/)[0];
  const gapR = rawR.match(/^\s*/)[0];
  const wide = (c) => !!c && WIDE.test(c);
  const spL = gapL && !(gapL.includes('\n') && (wide([...rawL.trimEnd()].pop()) || wide([...back][0])));
  const spR = gapR && !(gapR.includes('\n') && (wide([...back].pop()) || wide([...rawR.trimStart()][0])));
  return { front: `${left}${left && spL ? ' ' : ''}${GAP}${right && spR ? ' ' : ''}${right}`, back };
}

// ------------------------------------------------------------------ the picture of a snip: where the box falls
/**
 * A PDF page is drawn into the book's page box, in the middle of it, as large as fits (pdfdoc.js: renderPageToCanvas);
 * marks, words and a snip's box are all kept in that box (u across from its left edge, v down from its head, 0 … 1).
 * This says where a box falls in such a picture of the whole page, were it made H px high, and how large to make it so
 * that the longer side of the part comes to `side` px.
 *   pw, ph   the PDF page's own width and height at scale 1 (pdf.js: getViewport({ scale: 1 }), turned as it is shown)
 *   aspect   the book's page box, width / height
 *   box      [u0, v0, u1, v1]
 *   most     the longer side the whole page box may have at most, px
 * → { W, H (the whole page box, px), scale (of the PDF page), ox, oy (where the PDF page begins in the box),
 *     x, y, w, h (the part: the box, as much of it as lies on the PDF page) }; null where none of it does.
 */
export function snipFrame(pw, ph, aspect, box, side = 1600, most = 4096) {
  if (!(pw > 0 && ph > 0 && aspect > 0)) return null;
  const [u0, v0, u1, v1] = [Math.min(box[0], box[2]), Math.min(box[1], box[3]), Math.max(box[0], box[2]), Math.max(box[1], box[3])].map((n) => Math.min(1, Math.max(0, n)));
  // first with the page box 1 high: how much of the box lies on the page itself
  const s1 = Math.min(aspect / pw, 1 / ph);
  const px0 = (aspect - pw * s1) / 2;
  const py0 = (1 - ph * s1) / 2;
  const cw = Math.min(u1 * aspect, px0 + pw * s1) - Math.max(u0 * aspect, px0);
  const chh = Math.min(v1, py0 + ph * s1) - Math.max(v0, py0);
  if (!(cw > 0 && chh > 0)) return null;
  const want = Math.min(Math.max(64, side), 4096) / Math.max(cw, chh);
  const H = Math.max(1, Math.round(Math.min(want, most / Math.max(1, aspect))));
  const W = Math.max(1, Math.round(H * aspect));
  // from here on as renderPageToCanvas does it, number for number
  const scale = Math.min(W / pw, H / ph);
  const vw = pw * scale;
  const vh = ph * scale;
  const ox = Math.max(0, Math.round((W - vw) / 2)); // (max: never the −0 a hair's breadth below nothing rounds to)
  const oy = Math.max(0, Math.round((H - vh) / 2));
  const x = Math.max(Math.round(u0 * W), ox);
  const y = Math.max(Math.round(v0 * H), oy);
  const x1 = Math.min(Math.round(u1 * W), ox + Math.round(vw));
  const y1 = Math.min(Math.round(v1 * H), oy + Math.round(vh));
  if (x1 - x < 1 || y1 - y < 1) return null;
  return { W, H, scale, ox, oy, x, y, w: x1 - x, h: y1 - y };
}
