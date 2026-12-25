// The whole library in one file, to keep somewhere safe or take to another device: a ZIP with every PDF as it is (it can
// be opened without Folio, too), the texts and EPUBs books were made from here, and library.json with everything Folio knows about them: titles, covers, shelves, where
// you were, bookmarks, all you marked and wrote, and the settings. Bringing one back never takes anything away.
import { loadShelves, saveShelves } from './arrange.js';
import { fromOf, relay } from './leaves.js';
import { joinNotes } from './notes.js';
import { openPdf } from './pdfdoc.js';
import * as store from './store.js';
import { asSaid, carry, followed, Places, ranAhead, setAlike } from './textbook.js';
import { readable, unzip, zip } from './zip.js';
import { lost } from './idb.js'; // study
import { studyOut } from './study/db.js'; // study: what is kept about studying goes into the backup too
import * as prefs from './prefs.js'; // study

const VERSION = 1;
const NOT_KEPT = /^folio\.(hint\.|test)/;
const HALF = /\p{Cs}/gu; // half of a character that takes two (a title cut there, or a broken one): it does not survive in a file's name

/** → a File. `step(i, n, title)` as it goes. study: `last`: what cannot be read however often it is asked for is left out;
 *  without it the whole fails. The file's `books`: how many are in it; `short`: what it goes without, in words, or ''. */
export async function makeBackup(metas, step = () => {}, live = null, last = false) {
  const files = [];
  const books = [];
  const marks = {};
  const names = new Set();
  for (const m of metas) {
    const kept = await store.getMade(m.id);
    const pdf = kept && kept.blob;
    if (!pdf) continue;
    const base = [m.author, m.title].filter(Boolean).join(' - ').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 110).replace(HALF, '') || m.id;
    let name = base;
    for (let k = 2; names.has(name.toLowerCase()); k++) name = `${base} (${k})`;
    names.add(name.toLowerCase());
    const cover = await store.getCover(m.id);
    const again = (which) => () => store.getMade(m.id).then((r) => r && r[which]);
    files.push({ name: `PDFs/${name}.pdf`, blob: pdf, title: m.title, what: `“${m.title}”`, book: true, again: again('blob') });
    if (cover) files.push({ name: `covers/${m.id}.jpg`, blob: cover, title: m.title, what: `the cover of “${m.title}”`, again: () => store.getCover(m.id) });
    const book = { ...m, file: `PDFs/${name}.pdf` };
    if (kept.src) {
      // (what it was made from, and where each line of it stands: to be set again in another way)
      const ext = (kept.srcName.match(/\.\w+$/) || ['.txt'])[0].toLowerCase();
      book.made = { src: `Texts/${name}${ext}`, srcName: kept.srcName, map: `texts/${m.id}.json` };
      files.push({ name: book.made.src, blob: kept.src, title: m.title, what: `the text “${m.title}” was made from`, again: again('src') }, { name: book.made.map, blob: new Blob([writeMap(kept.map)], { type: 'application/json' }), title: m.title });
    }
    books.push(book);
    const its = await store.getMarks(m.id);
    if (its.size) marks[m.id] = [...its];
  }
  const settings = {};
  for (const [k, v] of Object.entries(prefs.all('folio.'))) if (!NOT_KEPT.test(k)) settings[k] = v;
  const made = new Date();
  const study = await studyOut(books.map((b) => b.id), live); // study: study.json, and a file for every picture on a card; null: it cannot be read
  files.push(...(study || []));
  const json = new Blob([JSON.stringify({ folio: VERSION, made: made.toISOString(), books, marks, shelves: loadShelves(), settings })], { type: 'application/json' });
  // (study: a file that can no longer be read, for good. Before, there was no backup at all then. What is said of the book,
  // where you were in it and what you wrote, is in library.json all the same)
  const short = study ? (study.short ? [study.short] : []) : ['your cards and study records'];
  let count = books.length;
  let pics = 0;
  const without = async (f, err) => {
    if (!last || !f.again || !lost(err)) return false;
    const blob = await f.again().catch(() => null);
    if (blob && (await readable(blob))) return false; // (it is there: all of it is to be read anew)
    if (f.book) count--;
    if (f.card) pics++;
    else short.push(f.what);
    return true;
  };
  const out = await zip([{ name: 'library.json', blob: json }, ...files], (i) => step(i, files.length + 1, i ? files[i - 1].title : ''), without);
  if (pics) short.push(pics === 1 ? 'a picture on a card' : `${pics} pictures on your cards`);
  const day = [made.getFullYear(), made.getMonth() + 1, made.getDate()].map((x) => String(x).padStart(2, '0')).join('-');
  return Object.assign(new File([out], `Study Shelf ${day}.zip`, { type: 'application/zip' }), { books: count, short: short.length > 3 ? `${short.slice(0, 2).join(', ')} and ${short.length - 2} more` : short.join(' and ') }); // (main.js says so)
}

/** Is this file a backup? → what is in it, or null. */
export async function openBackup(file) {
  try {
    const parts = await unzip(file);
    const json = parts.get('library.json');
    if (!json) return null;
    const lib = JSON.parse(await json.text());
    return lib && lib.folio && Array.isArray(lib.books) ? { parts, lib } : null;
  } catch (err) {
    if (lost(err)) throw err; // study: (it may well be one)
    return null;
  }
}

/**
 * Bring a backup back. Books that aren't here are added as they were. Those that are keep what they have, and get what is
 * only in the backup: marks on pages without any, bookmarks, their names, sticky notes; your place is the one you read at last. The
 * settings come along only into an empty library. `metas` are changed in place. → { added, joined, lost: titles of books
 * whose PDF is missing from the file, settings: true if they were taken over }
 */
export async function restoreBackup({ parts, lib }, metas, step = () => {}, same = new Map()) {
  const fresh = !metas.length;
  const res = { added: [], joined: 0, lost: [], settings: false, marked: [] };
  res.same = same; // study: the backup's id of a book → that book's meta here (main.js hands it to study.js: takeBack)
  const shelves = loadShelves();
  const shelfOf = new Map(); // the backup's shelf → the one here
  const shelfFor = (id, name) => {
    if (!id) return null;
    if (!shelfOf.has(id)) {
      let s = shelves.find((x) => x.id === id) || shelves.find((x) => name && x.name === name);
      if (!s) shelves.push((s = { id, name: name || 'Shelf' }));
      shelfOf.set(id, s);
    }
    return shelfOf.get(id);
  };
  if (fresh) for (const s of lib.shelves || []) if (s && s.id) shelfFor(s.id, s.name);
  const here = new Map(metas.filter((m) => m.fingerprint).map((m) => [m.fingerprint, m]));
  const ids = new Set(metas.map((m) => m.id));
  let i = 0;
  for (const { file, made, ...was } of lib.books) {
    step(i++, lib.books.length, was.title);
    const marks = new Map((lib.marks || {})[was.id] || []);
    const inside = (name) => parts.get(name) || parts.get(String(name).replace(HALF, '\ufffd')); // (a backup made before HALF was left out)
    const mine = here.get(was.fingerprint) || metas.find((m) => m.id === was.id && m.size === was.size);
    if (mine) {
      const theirs = { pdf: inside(file), map: made && parts.get(made.map), src: made && { name: made.srcName, blob: inside(made.src) } };
      if (await join(mine, was, marks, theirs)) res.marked.push(mine.id);
      res.same.set(was.id, theirs.follow ? { id: mine.id, pages: mine.pages, follow: theirs.follow } : mine); // study
      res.joined++;
      continue;
    }
    const pdf = inside(file);
    if (!pdf) {
      res.lost.push(was.title);
      continue;
    }
    const s = shelfFor(was.shelf, was.shelfName);
    const meta = { ...was, shelf: s ? s.id : null, shelfName: s ? s.name : null };
    if (ids.has(meta.id)) meta.id = `b${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    ids.add(meta.id);
    const cover = parts.get(`covers/${was.id}.jpg`);
    // (copies: slices of the chosen file would be gone with it)
    const bytes = await pdf.arrayBuffer();
    const skin = cover && (await cover.arrayBuffer());
    const kept = await madeOf(made, parts, inside);
    await store.addBook(meta, () => ({ blob: new Blob([bytes], { type: 'application/pdf' }), cover: skin && new Blob([skin], { type: 'image/jpeg' }), ...(kept && { src: new Blob([kept.src]), srcName: kept.srcName, map: kept.map }) }));
    for (const [page, strokes] of marks) await store.putMarks(meta.id, page, strokes);
    if (meta.fingerprint) here.set(meta.fingerprint, meta);
    res.added.push(meta);
    res.same.set(was.id, meta); // study
  }
  if (fresh && res.added.length) {
    for (const [k, v] of Object.entries(lib.settings || {})) if (k.startsWith('folio.') && !NOT_KEPT.test(k)) prefs.set(k, v);
    res.settings = true;
  }
  saveShelves(shelves);
  return res;
}

// Where the lines stand (textbook.js: Places) is kept in typed arrays, which JSON would write as objects without a length;
// backups made that way are read all the same.
const writeMap = (map) => JSON.stringify(map, (k, v) => (ArrayBuffer.isView(v) ? Array.from(v) : v));
function readMap(json) {
  const map = JSON.parse(json);
  const floats = (v) => Float32Array.from(Object.values(v));
  return { ...map, places: floats(map.places), lines: map.lines.map(floats) };
}

async function madeOf(made, parts, inside) {
  const src = made && inside(made.src);
  const map = made && parts.get(made.map);
  return src && map ? { src: await src.arrayBuffer(), srcName: made.srcName, map: readMap(await map.text()) } : null;
}

async function join(mine, was, marks, theirs) {
  if (mine.text && was.text && !setAlike(mine, was)) {
    // the same text, set in another way: its places and marks are where the words are here
    const own = await store.getMade(mine.id);
    if (!own || !own.map || !theirs.pdf || !theirs.map) return false;
    const doc = await openPdf(await own.blob.arrayBuffer());
    try {
      let map = readMap(await theirs.map.text());
      if (ranAhead(was, { map, blob: theirs.pdf })) {
        // (study: an older Folio left the file behind its record: it is set as that says, and goes on from there. If it cannot be,
        // its marks stay out: they would come to stand on other words)
        const set = await asSaid(was, marks, { ...theirs, blob: theirs.pdf, map }).catch((err) => console.warn('a text in the backup cannot be set as its record says', err));
        if (set) ({ map, marks } = set);
        else marks = new Map();
        if (set) theirs.pdf = set.pdf;
      }
      theirs.follow = followed(new Places(map, !!was.rtl), new Places(own.map, !!mine.rtl), was.pageW || 1, was.pageH || 1); // study: its cards and own parts go the same way
      const gone = await carry({ meta: was, marks, blob: theirs.pdf, map }, { doc, map: own.map, rtl: !!mine.rtl, pages: mine.pages });
      marks = gone.marks || new Map();
      was = { ...was, spread: gone.spread ?? mine.spread, bookmarks: gone.bookmarks, flagNames: gone.flagNames, flagColors: gone.flagColors, notes: gone.notes };
    } finally {
      doc.destroy();
    }
  } else relay(was, fromOf(mine)); // (its places counted as they are here)
  const flags = new Set([...(mine.bookmarks || []), ...(was.bookmarks || [])]);
  mine.bookmarks = [...flags].sort((a, b) => a - b);
  const names = { ...(was.flagNames || {}), ...(mine.flagNames || {}) };
  if (Object.keys(names).length) mine.flagNames = names;
  const colors = { ...(was.flagColors || {}), ...(mine.flagColors || {}) };
  if (Object.keys(colors).length) mine.flagColors = colors;
  if (was.notes && was.notes.length) mine.notes = joinNotes(mine.notes, was.notes);
  if (!mine.own && was.own) mine.own = was.own;
  if ((was.openedAt || 0) > (mine.openedAt || 0)) {
    mine.spread = was.spread;
    mine.openedAt = was.openedAt;
  }
  await store.putBook(mine);
  let added = 0;
  if (marks.size) {
    const have = await store.getMarks(mine.id);
    for (const [page, strokes] of marks)
      if (!have.has(page)) {
        await store.putMarks(mine.id, page, strokes);
        added++;
      }
  }
  return added > 0;
}
