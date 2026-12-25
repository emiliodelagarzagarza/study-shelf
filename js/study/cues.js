// What a part of a book held, for telling it back: the headings that stand under it in the book's contents, the words
// the reader highlighted in its pages, and the sticky notes stuck there. All of it is read from what is stored, so the
// book need not be open. Only a highlight drawn along the lines carries its words (a stroke's t: words.js alongLine);
// one drawn freehand has none, and the PDF is not opened for it here.

import * as store from '../store.js';

/** How much is shown at most: so many headings, highlights and notes, and so many letters of each. */
export const CAPS = { heads: 60, marks: 40, notes: 20, text: 320, quote: 160 };

// (the highlighter's first colour, for strokes saved without one: ink.js MARKER_COLORS[0])
const YELLOW = [255, 240, 130];
// Chinese and Japanese are set without spaces (text.js:14), and lines run on as text.js plain() runs them on (:70-76).
// The rules are written out again here because text.js brings pdf.js with it, and this file is to load anywhere.
const WIDE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Bopomofo}\u3000-\u303f\u30fb\u30fc\uff00-\uffef]/u;
const AFTER_WIDE = new RegExp(`(${WIDE.source})\\s*\\n\\s*`, 'gu');
const BEFORE_WIDE = new RegExp(`\\s*\\n\\s*(?=${WIDE.source})`, 'gu');

const tidy = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

/** The lines of one highlight as running text: a word broken at a line's end whole again, a space between lines, none beside Chinese or Japanese. */
export const joinLines = (lines) =>
  lines
    .join('\n')
    .replace(/(\p{L})[-\u2010\u00ad¬]\n(?=\p{Ll})/gu, '$1')
    .replace(/\u00ad\n/g, '')
    .replace(/[\u00ad\u2060]/g, '')
    .replace(AFTER_WIDE, '$1')
    .replace(BEFORE_WIDE, '')
    .replace(/\s*\n\s*/g, ' ')
    .replace(/ {2,}/g, ' ')
    .trim();

/** A text cut to `max` letters, at a space where one is near, with … for what is left out. */
export function clip(s, max = CAPS.text) {
  const t = String(s ?? '').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const sp = cut.lastIndexOf(' ');
  return `${(sp > max * 0.6 ? cut.slice(0, sp) : cut).trimEnd()}…`;
}

/** The first and last page a part's cues are taken from: its own pages, and the page its end is shared with (Row.end). */
export function pagesOf(row) {
  const all = [row.from, row.to, row.end].filter((n) => Number.isFinite(n));
  return all.length ? [Math.min(...all), Math.max(...all)] : [1, 0];
}

/**
 * Which entry of the outline a row was made from: the one of its title that begins nearest the row's first page
 * (titles such as "Exercises" come many times in one book). -1: none, or a part the reader added by hand.
 */
export function entryOf(outline, row) {
  if (!Array.isArray(outline) || !row || row.own) return -1;
  const title = tidy(row.title);
  let best = -1;
  let far = Infinity;
  outline.forEach((o, i) => {
    if (!o || tidy(o.title) !== title) return;
    const d = Number.isFinite(o.page) && Number.isFinite(row.from) ? Math.abs(o.page - row.from) : 1e9;
    if (d < far) {
      far = d;
      best = i;
    }
  });
  return best;
}

/**
 * The headings under a part, at every depth: the entries that follow its own in the outline until one of its rank or
 * above. For a part with no entry of its own (added by hand, or no longer found): the entries that begin in its own
 * pages (not on the page its end shares with the next part: that heading is the next part's).
 * depth counts from 0 at the first level under the part. → { heads: [{ title, depth }], cut: how many were left out }
 */
export function headsUnder(outline, row, cap = CAPS.heads) {
  const all = [];
  if (Array.isArray(outline) && row) {
    const at = entryOf(outline, row);
    if (at >= 0) {
      const base = outline[at].depth || 0;
      for (let j = at + 1; j < outline.length && (outline[j].depth || 0) > base; j++) all.push({ title: tidy(outline[j].title), depth: (outline[j].depth || 0) - base - 1 });
    } else {
      const from = Math.min(row.from, row.to);
      const to = Math.max(row.from, row.to);
      const inside = outline.filter((o) => o && Number.isFinite(o.page) && o.page >= from && o.page <= to);
      const base = Math.min(...inside.map((o) => o.depth || 0));
      for (const o of inside) all.push({ title: tidy(o.title), depth: (o.depth || 0) - base });
    }
  }
  const heads = all.filter((h) => h.title).map((h) => ({ title: h.title, depth: Math.max(0, Math.min(3, h.depth)) }));
  return { heads: heads.slice(0, cap), cut: Math.max(0, heads.length - cap) };
}

/**
 * One page's highlights that carry their words, each as the reader made it: the strokes of one colour that follow line
 * after line are one highlight (the rule of textmarks.js notesOn, :264-304, for strokes along the lines and down the
 * columns). aspect: the page's width / height. → [{ y, text }] from the top of the page down.
 */
export function litGroups(strokes, aspect = 0.7) {
  const all = (strokes || [])
    .filter((s) => s && s.t != null && tidy(s.t) && s.tool !== 'pen' && s.tool !== 'pencil' && s.pts && s.pts.length > 1)
    .map((s) => {
      const b = { s, x0: 1, x1: 0, y0: 1, y1: 0 };
      for (let i = 0; i < s.pts.length; i += 2) {
        b.x0 = Math.min(b.x0, s.pts[i]);
        b.x1 = Math.max(b.x1, s.pts[i]);
        b.y0 = Math.min(b.y0, s.pts[i + 1]);
        b.y1 = Math.max(b.y1, s.pts[i + 1]);
      }
      const r = ((s.w || 0) / 2) * aspect;
      b.y0 -= r;
      b.y1 += r;
      return b;
    })
    .sort((a, b) => (a.s.tip === 'across' && b.s.tip === 'across' ? b.x0 - a.x0 || a.y0 - b.y0 : a.y0 - b.y0 || a.x0 - b.x0));
  const out = [];
  for (const b of all) {
    const color = (b.s.c || YELLOW).join();
    const near = out.find((g) =>
      g.color !== color
        ? false
        : b.s.tip === 'across' // (down a column of Chinese, and on in the next one)
        ? g.last.s.tip === 'across' && b.x1 < g.last.x1 && g.last.x0 - b.x1 < 0.06 && b.y0 < g.last.y0 + 0.02 && g.last.y1 > b.y1
        : b.y0 - g.y1 < 0.45 * (b.y1 - b.y0) && !(b.x0 > 0.45 && g.last.x1 < 0.6),
    );
    if (!near) {
      out.push({ color, lines: [b.s.t], y: b.y0, y1: b.y1, last: b });
      continue;
    }
    near.lines.push(b.s.t);
    near.last = b;
    near.y1 = Math.max(near.y1, b.y1);
  }
  return out.map((g) => ({ y: g.y, text: joinLines(g.lines.map(String)) })).filter((g) => g.text);
}

/**
 * The highlighted words in pages from … to, in reading order. marks: Map(page → strokes), as store.getMarks gives it.
 * → { marks: [{ page, text }], cut }
 */
export function marksIn(marks, from, to, { aspect = 0.7, rtl = false, cap = CAPS.marks, text = CAPS.text } = {}) {
  const pages = [...(marks ? marks.keys() : [])].filter((p) => p >= from && p <= to).sort((a, b) => (rtl ? b - a : a - b));
  const all = [];
  for (const page of pages) for (const g of litGroups(marks.get(page), aspect)) all.push({ page, text: clip(g.text, text) });
  return { marks: all.slice(0, cap), cut: Math.max(0, all.length - cap) };
}

/** The sticky notes (meta.notes: notes.js:6-7) in pages from … to that have words, in reading order. → { notes: [{ page, text, quote }], cut } */
export function notesIn(notes, from, to, { rtl = false, cap = CAPS.notes, text = CAPS.text, quote = CAPS.quote } = {}) {
  const all = (notes || [])
    .filter((n) => n && n.t && String(n.t).trim() && n.page >= from && n.page <= to)
    .sort((a, b) => (rtl ? b.page - a.page : a.page - b.page) || (a.v || 0) - (b.v || 0) || (a.at || 0) - (b.at || 0))
    .map((n) => ({ page: n.page, text: clip(n.t, text), quote: n.q ? clip(tidy(n.q), quote) : '' }));
  return { notes: all.slice(0, cap), cut: Math.max(0, all.length - cap) };
}

/**
 * What the part `row` of the book `meta` held. The book may be shut: the outline and the notes are on its record, the
 * highlights are read from the store. cut says how many of each were left out for length.
 * → Promise<{ heads: [{ title, depth }], marks: [{ page, text }], notes: [{ page, text, quote }], cut: { heads, marks, notes } }>
 */
export async function recallCues(meta, row) {
  const [from, to] = pagesOf(row);
  const rtl = !!meta.rtl;
  const h = headsUnder(meta.outline, row);
  let marks = null;
  try {
    marks = await store.getMarks(meta.id);
  } catch {
    marks = null; // (the store cannot be read: the headings and the notes are shown all the same)
  }
  const m = marksIn(marks, from, to, { aspect: meta.aspect || 0.7, rtl });
  const n = notesIn(meta.notes, from, to, { rtl });
  return { heads: h.heads, marks: m.marks, notes: n.notes, cut: { heads: h.cut, marks: m.cut, notes: n.cut } };
}
