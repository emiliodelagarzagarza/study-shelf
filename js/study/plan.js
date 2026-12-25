// What there is to read in a book, part by part. A book's parts are the entries of its outline that lead to a page, and
// the parts its reader has marked off by hand. This file makes the list of them and says which pages each one has, which
// are read, by when each is to be read and how far along the whole is. Plain functions over plain JSON: nothing here
// touches the page or the disk, and nothing that is handed in is changed. Where a function takes a record and the rows,
// the record comes first.
//
// A row    { i, k, title, depth, from, to, end, own, up, kids, at }
//   i          its place in the list
//   k          its key: what its tick, its date and its time are kept under (see keys)
//   depth      0 a chapter … 3; a part added by hand is always 0
//   from, to   its own pages as the PDF counts them, from ≤ to: what it is counted by
//   end        the last page to take along when its pages are handed on. Below a chapter that is the page the next part
//              begins on, since sections share pages. (Where the PDF's pages run backwards, in a book read from right to
//              left, that page is a lower one and end ≤ from: handPages() gives both ends in the PDF's order.)
//   own        added by hand
//   up, kids   the row it is under (-1: none), and the rows directly under it
//   at         the page it begins on, to go there
//   typed      (a part added by hand, before it was known what is printed on the pages) its pages are not known for sure yet
//
// A record (study.js: Rec) is read here for  own  deep  done  due  per  dwell,  and may be missing altogether.

// ------------------------------------------------------------------ what counts as what
export const SEEN = 20; // seconds a page must have lain open to count as seen
export const AUTO_MOST = 160; // rows the list shows of itself: chapters with their sections, if that is no more than this
const ENTRIES = 5000; // of an outline no more is looked at (pdfdoc.js, readOutline, hands over 2000 at the most; a text has as many as it has headings)

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const pagesOf = (meta) => (meta && Number.isInteger(meta.pages) && meta.pages > 0 ? meta.pages : 0);

// ------------------------------------------------------------------ keys
// An outline has no ids, and where a book is set anew from its text the whole outline is replaced: other pages, other
// places in the list. What stays is the wording. So an entry is known by a hash of its title, and by how many entries
// before it in the outline have the same one ("Exercises" in every chapter).

/** Eight hex digits for a title (FNV-1a over its letters, whatever their case, form and spacing). */
export function hash(text) {
  const s = String(text == null ? '' : text).normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** The key of the entry with this title that has `nth` entries of the same title before it. */
export const keyOf = (title, nth = 0) => `o:${hash(title)}.${nth}`;

/** The keys of all entries of an outline, in its order. Entries without a page count too: a key must not change because
 *  another entry's page could not be found. */
export function keysOf(outline) {
  const met = new Map();
  return (Array.isArray(outline) ? outline : []).map((o) => {
    const h = hash(o && o.title);
    const n = met.get(h) || 0;
    met.set(h, n + 1);
    return `o:${h}.${n}`;
  });
}

// ------------------------------------------------------------------ rows
/**
 * The list of a book's parts: its outline, and among it the parts added by hand, each where its first page puts it.
 * meta: { pages, outline: [{ title, page, depth }], rtl }; rec: { own: [{ k, title, from, to }] } or nothing.
 */
export function rowsOf(meta, rec) {
  const P = pagesOf(meta);
  if (!P) return [];
  const rtl = !!meta.rtl;
  // Read from right to left, the PDF's last page is the first to be read. Everything below is worked out by the place
  // a page has in reading (1 … P), and turned back into the PDF's pages at the end.
  const Q = (page) => (rtl ? P + 1 - page : page);
  const outline = Array.isArray(meta.outline) ? meta.outline.slice(0, ENTRIES) : [];
  const keys = keysOf(outline);

  // 1. The entries that lead to a page, each under the nearest entry above it that does so too. One without a page
  // still stands in the list as it is walked through, so that what follows it is not taken for a child of its elder.
  const kept = [];
  const open = []; // the entries the one in hand lies under: { d: depth in the outline, n: place in kept, or -1 }
  outline.forEach((o, j) => {
    const d = clamp(o && Number.isFinite(o.depth) ? Math.trunc(o.depth) : 0, 0, 3);
    while (open.length && open[open.length - 1].d >= d) open.pop();
    let up = -1;
    for (let s = open.length - 1; s >= 0 && up < 0; s--) up = open[s].n;
    let n = -1;
    if (o && Number.isInteger(o.page) && o.page >= 1 && o.page <= P) {
      n = kept.length;
      kept.push({ k: keys[j], title: String(o.title == null ? '' : o.title), at: o.page, q: Q(o.page), up, kids: [], depth: up < 0 ? 0 : kept[up].depth + 1 });
      if (up >= 0) kept[up].kids.push(n);
    }
    open.push({ d, n });
  });

  // 2. One entry with all the others under it is the book itself, not a level of it.
  let tops = kept.map((r, n) => n).filter((n) => kept[n].up < 0);
  let lift = 0;
  while (tops.length === 1 && kept[tops[0]].kids.length) {
    tops = kept[tops[0]].kids;
    lift++;
  }
  for (const n of tops) kept[n].up = -1;
  if (lift) for (const r of kept) r.depth -= lift;

  // 3. Where each one ends. Not where the next entry of the list begins: outlines are not always in the order of their
  // pages, and one stray entry would leave its neighbour with a single page. A part ends before the next page on which
  // one of its level begins, within the part it is under; and where several begin on one page, the last of them goes
  // on from there and the others have that page alone.
  // (Where something under a part begins on the page the next part begins on, the two share it: that page is in both.)
  const shares = (n, q) => kept[n].kids.some((k) => kept[k].q === q || shares(k, q));
  // (Do the chapters begin anywhere on a page, as in notes? Two of them on one page, or one on a page where something of
  // another begins, tell. Then a chapter's end may stand on the next one's first page, and is handed on with it.)
  const runIn = tops.some((n) => tops.some((m) => m !== n && (kept[m].q === kept[n].q || shares(m, kept[n].q))));
  const lay = (group, a, b, endB) => {
    for (const n of group) kept[n].s = clamp(kept[n].q, a, b);
    const starts = [...new Set(group.map((n) => kept[n].s))].sort((x, y) => x - y);
    const next = new Map(starts.map((s, i) => [s, starts[i + 1]]));
    const last = new Map(group.map((n) => [kept[n].s, n]));
    for (const n of group) {
      const r = kept[n];
      const then = next.get(r.s);
      if (last.get(r.s) !== n) r.e = r.end = r.s;
      else if (then !== undefined) {
        r.e = shares(n, then) ? then : then - 1;
        r.end = r.depth > 0 || runIn ? then : r.e;
      } else {
        r.e = b;
        r.end = r.depth > 0 ? endB : b;
      }
      lay(r.kids, r.s, r.e, r.end);
    }
  };
  lay(tops, 1, P, P);

  // 4. The parts added by hand: whole, as they were given, at the level of the chapters.
  const mine = [];
  (rec && Array.isArray(rec.own) ? rec.own : []).forEach((o, j) => {
    if (!o || typeof o.k !== 'string' || !Number.isFinite(o.from) || !Number.isFinite(o.to)) return;
    const from = clamp(Math.round(Math.min(o.from, o.to)), 1, P);
    const to = clamp(Math.round(Math.max(o.from, o.to)), 1, P);
    mine.push({ k: o.k, title: String(o.title == null ? '' : o.title), from, to, q: Math.min(Q(from), Q(to)), j, typed: !!o.typed });
  });
  mine.sort((x, y) => x.q - y.q || x.j - y.j);

  // 5. The list: every chapter with all that is under it, and before it the hand-made parts that begin earlier.
  const rows = [];
  const put = (row) => {
    row.i = rows.length;
    rows.push(row);
    return row.i;
  };
  const putOutline = (n, up) => {
    const r = kept[n];
    const [from, to] = rtl ? [P + 1 - r.e, P + 1 - r.s] : [r.s, r.e];
    const i = put({ i: 0, k: r.k, title: r.title, depth: r.depth, from, to, end: Q(r.end), own: false, up, kids: [], at: r.at });
    for (const kid of r.kids) rows[i].kids.push(putOutline(kid, i));
    return i;
  };
  const putOwn = (o) => put({ i: 0, k: o.k, title: o.title, depth: 0, from: o.from, to: o.to, end: rtl ? o.from : o.to, own: true, up: -1, kids: [], at: rtl ? o.to : o.from, ...(o.typed && { typed: true }) });
  let m = 0;
  for (const n of tops) {
    while (m < mine.length && mine[m].q < kept[n].s) putOwn(mine[m++]);
    putOutline(n, -1);
  }
  while (m < mine.length) putOwn(mine[m++]);
  return rows;
}

/** Where the row with this key is in the list (-1: nowhere). */
export const find = (rows, k) => rows.findIndex((r) => r.k === k);

/** All that is under a row, in the list's order. */
export function under(rows, i) {
  const out = [];
  for (let j = i + 1; j < rows.length && rows[j].depth > rows[i].depth; j++) out.push(j);
  return out;
}

/** The rows a row is under, the nearest first. */
export function above(rows, i) {
  const out = [];
  for (let j = rows[i].up; j >= 0; j = rows[j].up) out.push(j);
  return out;
}

/** The pages to hand on for a row, in the PDF's order: { from, to }. */
export const handPages = (row) => ({ from: Math.min(row.from, row.end), to: Math.max(row.to, row.end) });

// ------------------------------------------------------------------ how deep the list goes
/** The deepest level there is. */
export const depthOf = (rows) => rows.reduce((d, r) => Math.max(d, r.depth), 0);

/** How deep the list goes of itself: chapters and their sections, unless that makes a list nobody runs an eye over.
 *  (Sixteen chapters of seven or eight sections each still show their sections; a handbook of forty does not.) */
export function autoDeep(rows) {
  let n = 0;
  let sections = false;
  for (const r of rows) {
    if (r.depth <= 1) n++;
    if (r.depth === 1) sections = true;
  }
  return sections && n <= AUTO_MOST ? 1 : 0;
}

/** A depth as it is kept (0 … 3; 2 and 3 both say "everything"), held to the levels there are. */
const held = (rows, deep) => clamp(deep >= 2 ? 3 : deep, 0, depthOf(rows));

/** How deep the list goes for this record: as was chosen, else of itself; never deeper than there are levels. */
export const deepOf = (rec, rows) => held(rows, rec && Number.isInteger(rec.deep) ? rec.deep : autoDeep(rows));

/** What there is to choose from: chapters only (0), with their sections (1), everything (3); fewer where the outline
 *  has fewer levels. */
export function levels(rows) {
  const d = depthOf(rows);
  return d === 0 ? [0] : d === 1 ? [0, 1] : [0, 1, 3];
}

/** Which of those is in force. */
export function levelOf(rec, rows) {
  const d = deepOf(rec, rows);
  return d >= 2 ? 3 : d;
}

/** The rows that are shown at that depth. */
export const shown = (rows, deep) => rows.filter((r) => r.depth <= deep).map((r) => r.i);

/** Of those, the ones with nothing shown under them: what is counted, and what is given dates. */
export const leavesAt = (rows, deep) => rows.filter((r) => r.depth <= deep && (r.depth === deep || !r.kids.length)).map((r) => r.i);

// ------------------------------------------------------------------ ticks
/** For every row, whether it is read: ticked itself, or under a ticked row, or with all that is under it read. */
export function doneAll(rec, rows) {
  const done = (rec && rec.done) || {};
  const out = rows.map((r) => done[r.k] != null);
  for (const r of rows) if (r.up >= 0 && out[r.up]) out[r.i] = true; // (a row always comes after the one it is under)
  for (let i = rows.length - 1; i >= 0; i--) if (!out[i] && rows[i].kids.length) out[i] = rows[i].kids.every((k) => out[k]);
  return out;
}

/** Is row i read? */
export const isDone = (rec, rows, i) => !!doneAll(rec, rows)[i];

/** Tick row i, and with it all that is under it. → the ticks as they are then ({ [k]: day }); the record is left as
 *  it is. A row that is not there, or a day that is none, ticks nothing. */
export function tick(rec, rows, i, day) {
  const done = { ...((rec && rec.done) || {}) };
  if (!rows[i] || !Number.isFinite(day)) return done;
  for (const j of [i, ...under(rows, i)]) if (done[rows[j].k] == null) done[rows[j].k] = day; // (ticked before: it keeps its day)
  return done;
}

/** Take the tick off row i, off all that is under it and off the rows it is under. → the ticks as they are then. */
export function untick(rec, rows, i) {
  const done = { ...((rec && rec.done) || {}) };
  if (!rows[i]) return done;
  const ups = above(rows, i);
  const off = new Set([i, ...ups, ...under(rows, i)]);
  // What else lies under a ticked row above stays read: it gets that row's tick for itself first. (Only a row that
  // came into the outline after the tick was made has none already.)
  for (const a of ups) {
    const day = done[rows[a].k];
    if (day == null) continue;
    for (const j of under(rows, a)) if (!off.has(j) && done[rows[j].k] == null) done[rows[j].k] = day;
  }
  for (const j of off) delete done[rows[j].k];
  return done;
}

// ------------------------------------------------------------------ pages
const holds = (r, page) => r.from <= page && page <= r.to;
const seen = (dwell, page) => (dwell && dwell[page - 1] >= SEEN) || false;

/** The rows the time on a page goes to: the deepest entry of the outline that has the page, and every part added by
 *  hand that has it. (A hand-made part lies across the outline, so it shares no time with the rows around it.) */
export function rowsAt(rows, page) {
  const out = [];
  let deepest = -1;
  for (const r of rows) {
    if (!holds(r, page)) continue;
    if (r.own) out.push(r.i);
    else deepest = r.i; // (the last in the list that has it: under the last of its level, the furthest down)
  }
  if (deepest >= 0) out.push(deepest);
  return out.sort((a, b) => a - b);
}

/** The deepest row that has a page: of the outline if one has it, else the smallest hand-made part (-1: none has it). */
export function rowAt(rows, page) {
  let deepest = -1;
  let small = -1;
  for (const r of rows) {
    if (!holds(r, page)) continue;
    if (!r.own) deepest = r.i;
    else if (small < 0 || r.to - r.from < rows[small].to - rows[small].from) small = r.i;
  }
  return deepest >= 0 ? deepest : small;
}

/** The rows to mark as "you are here" in a list that goes `deep`: those of rowsAt, or the shown row each is under. */
export function hereAt(rows, deep, page) {
  const out = new Set();
  for (let i of rowsAt(rows, page)) {
    while (rows[i].depth > deep) i = rows[i].up;
    out.add(i);
  }
  return [...out].sort((a, b) => a - b);
}

/** How many of the pages from … to have lain open long enough to count as seen. */
export function seenIn(rec, from, to) {
  const dwell = rec && rec.dwell;
  let n = 0;
  for (let p = Math.max(1, from); p <= to; p++) if (seen(dwell, p)) n++;
  return n;
}

/** For every page that a row of `list` has: 1 where a part that is not read has it, 2 where only read ones have it;
 *  0 for the pages of no row. A page belongs to the last row in the list that has it: to a section rather than to
 *  its chapter, and to the later of two that share it. A hand-made part lies across those: what it has is still to be
 *  read as long as it is not ticked, whatever the outline says, and read once it is only where nothing else has it. */
function paint(rows, list, done) {
  const state = new Uint8Array(rows.reduce((t, r) => Math.max(t, r.to), 0) + 2);
  for (const i of list) if (!rows[i].own) state.fill(done[i] ? 2 : 1, rows[i].from, rows[i].to + 1);
  for (const i of list) {
    const r = rows[i];
    if (!r.own) continue;
    for (let p = r.from; p <= r.to; p++) {
      if (!done[i]) state[p] = 1;
      else if (!state[p]) state[p] = 2;
    }
  }
  return state;
}

const leftOf = (rec, rows, done, i) => {
  if (done[i]) return 0;
  const state = paint(rows, [i, ...under(rows, i)], done);
  let n = 0;
  for (let p = rows[i].from; p <= rows[i].to; p++) if (state[p] === 1 && !seen(rec && rec.dwell, p)) n++;
  return n;
};

/** The pages of a row that are still to be read: not seen, and in no part of it that is ticked. */
export const leftIn = (rec, rows, i) => leftOf(rec, rows, doneAll(rec, rows), i);

// ------------------------------------------------------------------ sums
/**
 * The line over the list. → { read, of, left, pages }: of the rows that are counted at this depth (leavesAt) so many are
 * read; so many pages are still to be read; so many pages the list has in all. The pages do not go by the depth: a
 * part that was ticked at a depth the list no longer shows is read all the same.
 */
export function sums(rec, rows, deep) {
  const done = doneAll(rec, rows);
  const leaves = leavesAt(rows, deep);
  const state = paint(rows, rows.map((r) => r.i), done);
  let pages = 0;
  let left = 0;
  for (let p = 1; p < state.length; p++) {
    if (!state[p]) continue;
    pages++;
    if (state[p] === 1 && !seen(rec && rec.dwell, p)) left++;
  }
  return { read: leaves.filter((i) => done[i]).length, of: leaves.length, left, pages };
}

/** For every row, the seconds read in it and in all that is under it. */
export function secsAll(rec, rows) {
  const per = (rec && rec.per) || {};
  const out = rows.map((r) => per[r.k] || 0);
  for (let i = rows.length - 1; i >= 0; i--) if (rows[i].up >= 0) out[rows[i].up] += out[i];
  return out;
}

export const secsIn = (rec, rows, i) => secsAll(rec, rows)[i];

/**
 * All a list shows of each row, for the rows shown at this depth:
 * [{ i, row, done, due (a day or null), secs, pages, seen (of those pages), left (of them still to read) }].
 */
export function lines(rec, rows, deep) {
  const done = doneAll(rec, rows);
  const secs = secsAll(rec, rows);
  const due = (rec && rec.due) || {};
  return shown(rows, deep).map((i) => {
    const row = rows[i];
    const day = due[row.k];
    return { i, row, done: done[i], due: Number.isFinite(day) ? day : null, secs: secs[i], pages: row.to - row.from + 1, seen: seenIn(rec, row.from, row.to), left: leftOf(rec, rows, done, i) };
  });
}

/**
 * The list as it stands on the page, in one go (study.js: planOf). The rows shown at the record's depth and, beside
 * them (the same places in each): is the row read, the seconds read in it and under it, the share of its pages that
 * were seen (0 … 1). Then the numbers of the line over the list, how deep the list goes and how deep it could go.
 * pace: the seconds a page takes (study.js: pace). A row keeps its i, its place among all rows, which is not its place
 * here.
 */
export function listOf(rec, rows, pace = 0) {
  const deep = deepOf(rec, rows);
  const all = lines(rec, rows, deep);
  const sum = sums(rec, rows, deep);
  return {
    rows: all.map((l) => l.row),
    done: all.map((l) => l.done),
    secs: all.map((l) => l.secs),
    seen: all.map((l) => l.seen / l.pages),
    parts: sum.of,
    read: sum.read,
    pagesLeft: sum.left,
    secsLeft: sum.left * (pace > 0 ? pace : 0),
    deep,
    deepMax: depthOf(rows),
  };
}

/** Where in that list the reader is at a page: the place, among the rows shown, of the row rowAt gives or of the shown
 *  row it is under (-1: no row has the page). */
export function placeOf(rec, rows, page) {
  const deep = deepOf(rec, rows);
  let i = rowAt(rows, page);
  while (i >= 0 && rows[i].depth > deep) i = rows[i].up;
  return i < 0 ? -1 : shown(rows, deep).indexOf(i);
}

// ------------------------------------------------------------------ pages, as they are printed
/** Is it known what the pages of a book are called? Its PDF says it, or you did, or the numbers printed on them have been
 *  read, which is done when it is first opened (words.js: readNumbers). */
export const namesKnown = (meta) => !!meta.nums || !!(meta.own && meta.own.length);

/** nums: text.js, Numbers. The page a typed name means: the one that is printed so, nearest to `near`. `onward` (the end of a range): the first
 *  such page from `near` on, the way the book is read, before any other. (12) is the PDF's own twelfth page, whatever
 *  is printed on it. null: no page is called that. */
export function pageTyped(nums, text, near, onward = false, rtl = false) {
  const s = String(text).trim().toLowerCase();
  if (!s) return null;
  const own = /^\((\d+)\)$/.exec(s);
  if (own) return +own[1] >= 1 && +own[1] <= nums.N ? +own[1] : null;
  if (onward) for (let n = near; n >= 1 && n <= nums.N; n += rtl ? -1 : 1) if (nums.name(n).toLowerCase() === s) return n;
  const n = nums.page(s, near);
  // (Numbers.page finds the nearest page for any number, 9999 too: here only a page that is called so will do)
  return n != null && nums.name(n).toLowerCase() === s ? n : null;
}

/** The pages of a part that was typed as [first, last] (no last one: one page) before the names were known, now that they
 *  are. A number that is printed nowhere: the nearest that is. near: where the part stood until now. → { from, to } */
export function typedRange(nums, [first, last], near, rtl = false) {
  const a = pageTyped(nums, first, near) ?? nums.page(first, near) ?? near;
  const b = last.trim() ? pageTyped(nums, last, a, true, rtl) ?? nums.page(last, a) ?? a : a;
  return { from: Math.min(a, b), to: Math.max(a, b) };
}

// ------------------------------------------------------------------ dates
/**
 * "Read by" dates for all that is not read yet, from fromDay to toDay: the rows counted at this depth that are not
 * ticked, each given the day by which, at an even number of pages a day and today among the days, its last page is
 * reached. deep: a depth as the record keeps it, or none for the depth the list goes to (deepOf).
 * → { [k]: day }, the dates as they are then (none for any other row).
 */
export function spreadDates(rec, rows, deep, fromDay, toDay, rtl = false) {
  const due = {};
  if (!Number.isFinite(fromDay) || !Number.isFinite(toDay)) return due;
  const done = doneAll(rec, rows);
  const open = leavesAt(rows, Number.isInteger(deep) ? held(rows, deep) : deepOf(rec, rows)).filter((i) => !done[i]);
  if (!open.length) return due;
  const days = Math.max(fromDay, toDay) - fromDay + 1;
  // the pages to be read, each counted once however many rows have it, in the order in which they are read: a row has
  // the day on which its last page is reached
  const most = rows.reduce((t, r) => Math.max(t, r.to), 0);
  const nth = new Int32Array(most + 1);
  for (const i of open) nth.fill(1, rows[i].from, rows[i].to + 1);
  let all = 0;
  for (let n = 1; n <= most; n++) {
    const p = rtl ? most + 1 - n : n;
    if (nth[p]) nth[p] = ++all;
  }
  for (const i of open) {
    // the day on which page `sum` of `all` is reached: ⌈sum · days / all⌉, in whole numbers
    const sum = nth[rtl ? rows[i].from : rows[i].to];
    due[rows[i].k] = fromDay + clamp(Math.floor((sum * days + all - 1) / all), 1, days) - 1;
  }
  return due;
}
