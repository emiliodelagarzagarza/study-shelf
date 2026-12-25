// Folio — app bootstrap: renderer, scene, lights, camera framing, input routing, library state.

import * as THREE from 'three';
import { Shelf, SHELF_Z } from './shelf.js';
import { Reader } from './reader.js';
import { Lighting } from './lighting.js';
import { Palette, WALLS } from './palette.js';
import { Stage } from './stage.js';
import { LampShow } from './lampshow.js';
import { Titles } from './titles.js';
import { edgesPicture } from './bookmats.js';
import { loadBindings, setDefaultBinding } from './binding.js';
import { restyleBookMaterials } from './book3d.js';
import { UI } from './ui.js';
import { esc, keyOf, overTop } from './ui-common.js';
import { Loupe } from './loupe.js';
import * as store from './store.js';
import { makeBackup, openBackup, restoreBackup } from './backup.js';
import { importFiles, exportAnnotated, folderShelves, filesFromDrop } from './library.js';
import { fromFor, fromOf, relay } from './leaves.js';
import { openPdf, renderPageToCanvas, samplePages, TONE_V } from './pdfdoc.js';
import { COVER_V, coverCut, judgeCover } from './cover.js';
import { GROUPS, ORDERS, layout as arrangeLayout, sortBooks, loadShelves, saveShelves, reconcileShelves, newShelfId, seedManualOrder, orderBetween } from './arrange.js';
import { chooseLook, hexToRgb, luminance } from './textures.js';
import { PaperMaps } from './papermaps.js';
import { behind, resetBook } from './textbook.js';
import { fromType, reliefOf, resolvePaper, loadLibraryPaper, saveLibraryPaper, loadLivingWear, saveLivingWear, loadStrongThrough, saveStrongThrough } from './paper.js';
import { clamp, lerp } from './anim.js';
import { lost } from './idb.js'; // study
import { tablet } from './gestures.js'; // study: a tablet's pen
import * as prefs from './prefs.js'; // study
import { Study } from './study/study.js'; // study: what is read, for how long, and the cards (js/study)

const DEG = Math.PI / 180;
const FOV = 18;

/** Two colours the same but for rounding? */
const near = (a, b) => hexToRgb(a).every((v, i) => Math.abs(v - hexToRgb(b)[i]) <= 8);

function pref(key, fallback) {
  return prefs.get('folio.' + key) ?? fallback;
}
function setPref(key, value) {
  prefs.set('folio.' + key, value);
}

/**
 * A font face that failed to load (a hiccup while the offline cache was filling, say) stays failed for the
 * whole visit, and the browser quietly draws with Georgia or the system mono instead. Load any such face again
 * from its own @font-face rule before the first spine or title is drawn.
 */
async function retryFailedFonts() {
  const failed = [...document.fonts].filter((f) => f.status === 'error');
  if (!failed.length) return;
  const rules = [];
  for (const sheet of document.styleSheets) {
    let list;
    try {
      list = sheet.cssRules;
    } catch {
      continue;
    }
    for (const r of list) if (r.type === CSSRule.FONT_FACE_RULE) rules.push(r);
  }
  const norm = (v) => String(v || '').replace(/['"]/g, '').trim().toLowerCase();
  const jobs = [];
  for (const f of failed) {
    for (const r of rules) {
      const st = r.style;
      if (norm(st.getPropertyValue('font-family')) !== norm(f.family)) continue;
      if (norm(st.getPropertyValue('font-weight') || '400') !== norm(f.weight)) continue;
      if (norm(st.getPropertyValue('font-style') || 'normal') !== norm(f.style)) continue;
      const m = /url\((['"]?)(.*?)\1\)/.exec(st.getPropertyValue('src'));
      if (!m) continue;
      const url = new URL(m[2], r.parentStyleSheet.href || location.href).href;
      const range = st.getPropertyValue('unicode-range');
      const face = new FontFace(f.family, `url(${url})`, { weight: f.weight, style: f.style, ...(range ? { unicodeRange: range } : {}) });
      document.fonts.add(face);
      jobs.push(face.load().catch(() => {}));
    }
  }
  await Promise.all(jobs);
}

// with these you read on, or look closer: they don't call the bars over the text
const READING_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' ', 'PageUp', 'PageDown', 'w', '+', '=', '-', '0', 'Control', 'Shift', 'Alt', 'AltGraph', 'Meta', 'CapsLock']);
const TOLD = 'folio.told'; // study

class App {
  constructor() {
    this.canvas = document.getElementById('stage');
    this.isTouch = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 1;
    this.penSeen = false;
    this.metas = [];
    this.sort = ORDERS.some((o) => o.key === pref('sort', 'added')) ? pref('sort', 'added') : 'added';
    this.group = GROUPS.some((g) => g.key === pref('group', 'none')) ? pref('group', 'none') : 'none';
    this.reverse = pref('reverse', '0') === '1';
    this.plank = pref('plank', 'none');
    this.shelves = loadShelves();
    this.marks = new Map();
    this.libraryPaper = loadLibraryPaper(); // the paper of every book that hasn't one of its own
    this.livingWear = loadLivingWear(); // books wear as you read them (an option in Settings)
    this.strongThrough = loadStrongThrough(); // the other side's print shows more than it would (another)
    this.handledCache = new WeakMap();
    this.theme = WALLS.some((w) => w.key === pref('theme', 'light')) ? pref('theme', 'light') : 'light';
    this.dirty = 3;
    this.movedAt = 0; // when anything last moved, and the timer to the next frame while nothing does (frame)
    this.nap = 0;
    this.lastT = performance.now() / 1000;
    this.pending = null;
    this.clock = 0; // app time in seconds (scaled), drives every animation
    this.timeScale = 1; // debugging: < 1 for slow motion
    this.tapMs = 450; // longest press that still counts as a tap
  }

  async init() {
    // canvas text needs the faces loaded before any spine / cover is drawn
    await Promise.all([
      document.fonts.load('400 40px "Folio Serif"'),
      document.fonts.load('italic 400 40px "Folio Serif"'),
      document.fonts.load('400 40px "Folio Caps"'),
      document.fonts.load('400 40px "Folio Display"'),
      document.fonts.load('italic 400 40px "Folio Display"'),
    ]).catch(() => {});
    await retryFailedFonts();

    this.initRenderer();
    this.initScene();
    this.ui = new UI(this);
    this.shelf = new Shelf(this);
    this.reader = new Reader(this);
    this.study = new Study(this); // study: made here, started at the end of init
    store.onUnsaved((ok) => this.unsaved(ok)); // study
    this.lighting = new Lighting(this);
    this.magnifier = new Loupe();
    this.shelf.onSelect = (e) => this.onSelect(e);
    this.setTheme(null, true);
    this.ui.setSortLabel(this.arrangeLabel());
    this.shelf.onRowChange = (row) => this.onRowChange(row);
    this.shelf.setPlank(this.plank, this.theme === 'dark');
    this.resize();
    this.bindInput();
    await this.openLibrary(); // study
    await this.loadLibrary();
    this.lighting.restore(); // the room light left on last time
    this.ui.syncLight(this.lighting);
    store.persist();
    requestAnimationFrame((t) => this.frame(t));
    this.sayTold(); // study
    this.study.init().catch((e) => console.warn('study', e)); // study: after the first frame is asked for, so that it cannot keep the app from starting
    setTimeout(() => this.reader.warm(), 1500); // the open book's parts and shaders, before the first one opens
  }

  /** (study) The library is opened for the first time. On a full disk it cannot be: that is said, where the books would stand, and
   *  tried again until there is room. Then the page is loaded anew: the settings and the shelves could not be read either, and
   *  would be written over. (`waits`: why, for the Mac app, which asks what became of a page that does not come up.) */
  async openLibrary() {
    for (;;) {
      try {
        await store.reach();
        if (!this.waits) return;
        location.reload();
        await new Promise(() => {});
      } catch (err) {
        const why = String((err && err.message) || err);
        if (this.waits !== why) console.warn('the library cannot be opened', err);
        this.waits = why;
        this.ui.shutOut(why);
        await new Promise((go) => setTimeout(go, 3000));
      }
    }
  }

  // ================================================================= renderer & scene
  initRenderer() {
    const r = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.setClearColor(0x000000, 0);
    r.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer = r;
    this.maxAniso = Math.min(8, r.capabilities.getMaxAnisotropy());
    this.canvas.addEventListener('webglcontextlost', (e) => e.preventDefault()); // (it comes back)
    this.canvas.addEventListener('webglcontextrestored', () => this.repaint());
  }

  /**
   * The system took the graphics chip away for a while, as an iPad may from an app in the background. What is still in
   * memory three.js sends again by itself; this draws again what was only kept on the chip.
   */
  repaint() {
    loadBindings(this.renderer, () => this.invalidate());
    this.shared.paper.restore();
    this.lighting.beams.restore();
    this.stage.stale = true;
    this.reader.repaint();
    this.invalidate();
  }

  initScene() {
    const scene = new THREE.Scene();
    this.scene = scene;
    this.camera = new THREE.PerspectiveCamera(FOV, 1, 1, 1200);
    this.cameraBase = new THREE.Vector3(0, 0, 54);

    this.palette = new Palette();
    this.stage = new Stage(this); // what the books stand on
    scene.add(this.stage.mesh);
    this.lamps = new LampShow(this); // the candle and the lamps
    scene.add(this.lamps.group);
    this.titles = new Titles(this); // the titles, in a row behind the books
    scene.add(this.titles.group);

    // shared textures / materials
    const redraw = () => this.invalidate();
    // (a paper's picture loads when a book opens, or once you rest on a book on the shelf: onSelect)
    const paper = new PaperMaps(this.renderer, { aniso: this.maxAniso, changed: redraw, relief: reliefOf });
    loadBindings(this.renderer, redraw); // cloth and leather
    this.shared = { paper, edges: edgesPicture(this.maxAniso, redraw) };
  }

  get width() {
    return this.w || window.innerWidth;
  }
  get height() {
    return this.h || window.innerHeight;
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.w = w;
    this.h = h;
    this.overTop = overTop();
    this.lightRate = 30; // how often a second moving light is drawn; frame() lowers it where the device can't keep up
    this.strain = 0;
    const ratio = Math.min(window.devicePixelRatio || 1, 2); // (another screen, or the browser's own zoom, changes it)
    if (this.renderer.getPixelRatio() !== ratio) this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // framing: books ≈ 64 % of the height, but always show a few volumes either side
    const tanH = Math.tan((FOV * DEG) / 2);
    const bookH = 24.3 * 0.8;
    const aspect = w / h;
    const free = h - this.overTop; // (study: the Mac app's title bar lies over the page; the shelf stands in what is left)
    const dH = (bookH * h) / (0.64 * free * 2 * tanH);
    const minW = aspect < 0.8 ? 27 : 34;
    const dW = minW / (2 * tanH * aspect);
    const dist = Math.max(dH, dW);
    const centerPx = this.overTop + free * 0.515;
    const yOff = ((centerPx - h / 2) / h) * 2 * tanH * dist;
    this.cameraBase.set(0, yOff, SHELF_Z + dist);
    this.camera.position.copy(this.cameraBase);
    this.camera.updateProjectionMatrix();
    if (this.stage) this.stage.stale = true;
    this.magnifier && this.magnifier.setSize(w, h, this.renderer.getPixelRatio(), this.renderer.capabilities.maxTextureSize);
    this.titles.layout();
    if (this.reader) this.reader.resize();
    if (this.ui) this.ui.placePop();
    this.invalidate();
  }

  worldPerPx(z) {
    const dist = this.cameraBase.z - z;
    return (2 * Math.tan((FOV * DEG) / 2) * dist) / this.height;
  }

  invalidate() {
    this.dirty = Math.max(this.dirty, 2);
    this.wake();
  }

  // ================================================================= library
  /** (study) Something was changed in these books: save them. If that cannot be done now the change stands all the same: it is
   *  said, and tried again (store.js). */
  keep(...books) {
    return (books.length === 1 ? store.putBook(books[0]) : store.putBooks(books)).catch((err) => {
      console.warn('not saved yet', err);
      this.unsaved(false, true);
    });
  }

  /** (study) Something could not be saved, or all of it is by now. `yours`: it was a change you made, and it is said each time; of
   *  what goes on by itself, your place say, once in a while. words: what is said, if it is not that Folio keeps trying. */
  unsaved(ok = false, yours = false, words = '') {
    if (ok) {
      if (store.waiting() || !this.study.safe) return;
      prefs.again();
      return void this.ui.toast('Everything is saved now', 3000);
    }
    const now = performance.now();
    if (!yours && now < (this.unsavedT || 0)) return;
    this.unsavedT = now + 30000;
    this.ui.toast(words || `What you do here cannot be saved right now. ${store.NOT_YET}`, 8000);
  }

  /** study: these records of the books, but a book that lies open stays the record it is, or what is written in it from here
   *  on would be lost with the old one. */
  withOpen(metas) {
    const open = this.reader.isOpen ? this.reader.meta : null;
    return open ? metas.map((m) => (m.id === open.id ? open : m)) : metas;
  }

  /** The books there are. (study: each stays the record it has been since the app began. Read anew it was another one: what was
   *  changed in the details that stood open, and noted in the book after that, was in a record the list did not have, and
   *  the next save from the list, a shelf renamed, wrote over it) */
  async listed() {
    const all = await store.listBooks();
    const had = new Map(this.metas.map((m) => [m.id, m]));
    return this.withOpen(all.map((m) => had.get(m.id) || m));
  }

  async loadLibrary(selectId, { animate = false } = {}) {
    this.metas = await this.listed();
    // books from before one type system for every spine were given a random style (serif, mono or sans): they
    // take the house style once; a style picked later in Details stays
    const retype = this.metas.filter((m) => m.look && (m.look.type || 0) < 2);
    for (const m of retype) {
      m.look = { ...m.look, spineStyle: 'serif', type: 2 };
      // and the foils that stood apart from the rest (coral, mint) become gold
      if (['#e58a6a', '#9fd0c0'].includes(m.look.accent)) m.look.accent = '#d9ab5f';
    }
    if (retype.length) store.putBooks(retype).catch((e) => console.warn('retype', e));
    this.marks = await store.countMarks().catch(() => new Map());
    const laid = [];
    for (const m of this.metas) if (await this.lay(m)) laid.push(m);
    if (laid.length) store.putBooks(laid).catch((e) => console.warn('lay', e));
    this.metas = this.withOpen(this.metas); // study: (one may have been opened meanwhile)
    if (reconcileShelves(this.shelves, this.metas)) saveShelves(this.shelves);
    if (!selectId) {
      const recent = [...this.metas].sort((a, b) => (b.openedAt || 0) - (a.openedAt || 0))[0];
      selectId = recent ? recent.id : null;
    }
    // (study: a book that was asked for and is still on its way to the front stays the one that comes: else it would not open)
    const to = this.headed();
    const asked = to && this.pending && this.pending.id === to.id && !('page' in this.pending) && this.metas.some((m) => m.id === to.id);
    this.arrange(asked ? to.id : selectId, { animate });
    this.ui.setCount(this.metas.length);
    this.invalidate();
    if (this.study) this.study.libraryChanged(); // study: books came or went
    this.backfillPaperTone();
  }

  /**
   * A cover printed on the outside is not a page inside as well (leaves.js): when that has changed for a book, or more is
   * known about it, its pages are laid on the leaves anew. Whether anything changed (then it wants saving).
   */
  async lay(meta) {
    let kept = false;
    const r = this.reader;
    const open = r.isOpen && r.meta.id === meta.id;
    if (meta.cut == null && fromFor(meta) > 1) {
      // (you wrote on page 1: it stays inside too)
      const marks = open ? r.ink.marks : await store.getMarks(meta.id).catch(() => new Map());
      if ((marks.get(1) || []).length) {
        meta.cut = 1;
        kept = true;
      }
    }
    const to = fromFor(meta);
    if (to === fromOf(meta) || (open && r.phase !== 'reading')) return kept; // (one just being opened: once it is shut)
    relay(meta, to);
    if (open) r.relaid(to);
    else this.shelf.relaid(meta);
    return true;
  }

  /**
   * The colour of a book's pages (a scan's yellowed leaves), for its page block on the shelf: measured in the background
   * after it was added, one book at a time, never while one is being read (its own pages come first) and not the very
   * large files (they get it when opened).
   */
  async backfillPaperTone() {
    if (this.toneBusy) return;
    this.toneBusy = true;
    const tried = (this.toneTried = this.toneTried || new Set());
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      for (;;) {
        await wait(1200);
        while (this.reader.active) await wait(2500);
        // (page 1 is outside: is it a cover, and what comes behind it?)
        const unsure = (x) => x.look && x.look.coverMode === 'image' && x.pages > 1 && (x.cut == null || x.coverV !== COVER_V);
        // (the books you are reading first)
        const m = this.metas
          .filter((x) => (!x.pageTone || x.inner == null || unsure(x)) && !tried.has(x.id))
          .sort((a, b) => (b.openedAt || 0) - (a.openedAt || 0))[0];
        if (!m) break;
        tried.add(m.id);
        const blob = await store.getFile(m.id).catch(() => null);
        if (!blob) continue;
        if (blob.size > 150e6) {
          if (unsure(m) && m.pageTone) await this.judge(m, null).catch((err) => console.warn('cover', m.title, err));
          continue;
        }
        let doc = null;
        try {
          doc = await openPdf(await blob.arrayBuffer());
          if (unsure(m)) await this.judge(m, doc);
          if (m.pageTone && m.inner != null) continue;
          const { tone, inner } = await samplePages(doc, fromOf(m));
          // the library may have been reloaded meanwhile: write to the book as it is now
          const cur = this.metas.find((x) => x.id === m.id);
          if (!cur) continue;
          cur.inner ??= inner;
          const toned = !tone || cur.pageTone;
          if (!toned) {
            cur.pageTone = tone;
            cur.toneV = TONE_V;
          }
          await store.putBook(cur);
          const e = this.shelf.all.get(cur.id);
          if (e) e.meta.inner = cur.inner;
          if (toned) continue;
          if (e) {
            e.meta.pageTone = tone;
            if (e !== this.shelf.hiddenEntry) this.shelf.syncPaper(e);
          }
          this.invalidate();
        } catch (err) {
          console.warn('paper tone', m.title, err);
        } finally {
          if (doc) doc.destroy();
        }
      }
    } finally {
      this.toneBusy = false;
    }
  }

  /**
   * Page 1 is on the outside of this book: is that right (cover.js)? If it only got there by its colour, as it did before
   * COVER_V 2, it comes back inside and the book gets a cloth like any other; what you chose yourself stays. A page of print
   * is inside either way. `doc` is null for a very large file: its cover's picture and its paper's colour have to do.
   */
  async judge(meta, doc) {
    let canvas;
    if (doc) {
      const { width, height } = (await doc.getPage(1)).getViewport({ scale: 1 });
      canvas = await renderPageToCanvas(doc, 1, 1024, Math.round((1024 * height) / width));
    } else {
      const pic = await createImageBitmap(await store.getCover(meta.id));
      canvas = document.createElement('canvas');
      canvas.width = pic.width;
      canvas.height = pic.height;
      canvas.getContext('2d').drawImage(pic, 0, 0);
      pic.close();
    }
    const v = await judgeCover(canvas, doc, meta.pageTone);
    canvas.width = canvas.height = 1;
    const cut = v.text ? 1 : meta.cut ?? (doc ? await coverCut(doc) : undefined);
    const cur = this.metas.find((x) => x.id === meta.id); // (the library may have been reloaded meanwhile)
    const r = this.reader;
    if (!cur || !cur.look || cur.look.coverMode !== 'image') return;
    if (r.isOpen && r.meta.id === cur.id) {
      this.toneTried.delete(cur.id); // (its pages stay where they are while you read: again when it is shut)
      return;
    }
    const wrong = cur.coverV !== COVER_V && v.filled && !v.designed;
    if (cur.cut !== 1) cur.cut = cut;
    cur.coverV = COVER_V;
    if (wrong) {
      const was = chooseLook(cur.id, cur.title, { ...v, designed: true });
      const { cloth, ink, accent, coverMode } = chooseLook(cur.id, cur.title, v);
      // (a cloth of your own choice stays)
      this.setLook(cur, near(cur.look.cloth, was.cloth) ? { cloth, ink, accent, coverMode } : { coverMode });
    } else {
      await this.lay(cur);
      await store.putBook(cur);
    }
  }

  // ---------------------------------------------------------------- flags
  /**
   * A tap on a flag. The first only raises it and shows where it leads, so a stray tap never takes you away;
   * tapping it again (or its label) goes there, keeping your place to go back to.
   */
  flagTap(hit, where) {
    const pk = this.peek;
    if (pk && pk.where === where && pk.flag.key === hit.flag.key && pk.entry === hit.entry) {
      this.goToFlag();
      return;
    }
    this.clearPeek();
    this.peek = { ...hit, where };
    if (where === 'shelf') this.shelf.liftFlag(hit.entry, hit.flag.key);
    this.ui.showFlagTip(hit.flag, () => this.goToFlag());
    clearTimeout(this.peekT);
    this.peekT = setTimeout(() => this.clearPeek(), this.peekMs || 6000);
    this.invalidate();
  }

  clearPeek() {
    const pk = this.peek;
    if (!pk) return;
    this.peek = null;
    clearTimeout(this.peekT);
    if (pk.where === 'shelf') this.shelf.liftFlag(pk.entry, null);
    this.ui.hideFlagTip();
    this.invalidate();
  }

  goToFlag() {
    const pk = this.peek;
    if (!pk) return;
    this.clearPeek();
    if (pk.where === 'reader') this.reader.jumpTo(pk.flag.spread);
    else if (!this.reader.isOpen) {
      this.ui.closePanel();
      this.reader.open(pk.entry, { at: pk.flag.page });
    }
  }

  /** Keep a raised flag's label beside it (or drop the flag when it has gone from view). */
  placePeek() {
    const pk = this.peek;
    if (!pk) return;
    let box = null;
    if (pk.where === 'reader') box = this.reader.isOpen ? this.reader.flagBox(pk.flag.key) : null;
    else if (!this.reader.isOpen) {
      const it = this.shelf.flagBoxes(pk.entry).find((x) => x.flag.key === pk.flag.key);
      box = it ? it.box : null;
    }
    if (!box) this.clearPeek();
    else this.ui.placeFlagTip(box);
  }

  /** Stand the books on the shelf as the current grouping and order say. */
  arrange(selectId = null, { animate = false } = {}) {
    const L = arrangeLayout(this.metas, { group: this.group, order: this.sort, reverse: this.reverse, shelves: this.shelves, marks: this.marks });
    this.shelf.setLayout(L, selectId, { animate });
    this.titles.set(this.shelf.entries.map((e) => e.meta));
    this.ui.setSortLabel(this.arrangeLabel());
  }

  arrangeLabel() {
    const g = GROUPS.find((x) => x.key === this.group) || GROUPS[0];
    const o = ORDERS.find((x) => x.key === this.sort) || ORDERS[0];
    return `${g.title} · ${o.short}${this.reverse ? ' ↓' : ''}`;
  }

  /** Change how the books stand: { group, order, reverse, plank }. The books glide to their new places. */
  async setArrangement(patch) {
    if (patch.plank) {
      this.plank = patch.plank;
      setPref('plank', this.plank);
      this.shelf.setPlank(this.plank, this.theme === 'dark');
    }
    if (patch.group) {
      this.group = patch.group;
      setPref('group', this.group);
    }
    if (patch.order) {
      if (patch.order === 'manual' && this.sort !== 'manual' && !this.metas.some((m) => m.order != null)) {
        // "My order" starts from the order the shelf shows now
        this.keep(...seedManualOrder(sortBooks(this.metas, this.sort, this.reverse, this.marks)));
      }
      this.sort = patch.order;
      setPref('sort', this.sort);
    }
    if (patch.reverse != null) {
      this.reverse = !!patch.reverse;
      setPref('reverse', this.reverse ? '1' : '0');
    }
    this.ui.setSortLabel(this.arrangeLabel());
    if (patch.group || patch.order || patch.reverse != null) {
      if (this.reader.isOpen) {
        this.libraryDirty = true;
        return;
      }
      if (patch.order === 'marked') this.marks = await store.countMarks().catch(() => this.marks);
      const cur = this.headed();
      this.arrange(cur && cur.id, { animate: true });
    }
    this.invalidate();
  }

  // ---------------------------------------------------------------- paper
  /** A book's paper, ready for the renderer: its own, or the library's (paper.js). */
  paperFor(meta) {
    return resolvePaper(meta.paper || (meta.text && meta.text.sheet) || this.libraryPaper, {
      scanTone: meta.pageTone || null,
      lived: this.livingWear ? this.livedWear(meta) : 0,
      type: fromType(meta),
      strong: this.strongThrough,
    });
  }

  /**
   * Give a book its own paper (settings, see paper.fullSettings), or back to the library's (null). `final`:
   * the change is done (a slider let go): save it and stand the shelf again (a new weight is a new thickness).
   * While the slider moves, an open book shows it at once.
   */
  setBookPaper(meta, settings, { final = true } = {}) {
    if (settings) meta.paper = { ...settings };
    else delete meta.paper;
    if (this.reader.isOpen && this.reader.meta === meta) this.reader.applyPaper(!final);
    if (!final) return;
    this.keep(meta);
    this.repaper();
  }

  /** The library's paper (every book without its own). */
  setLibraryPaper(settings, { final = true } = {}) {
    this.libraryPaper = { ...settings };
    if (this.reader.isOpen && !this.reader.meta.paper) this.reader.applyPaper(!final);
    if (!final) return;
    saveLibraryPaper(this.libraryPaper);
    this.repaper();
  }

  setLivingWear(on) {
    this.livingWear = !!on;
    saveLivingWear(this.livingWear);
    if (this.reader.isOpen) this.reader.applyPaper();
    this.repaper();
  }

  setStrongThrough(on) {
    this.strongThrough = !!on;
    saveStrongThrough(this.strongThrough);
    if (this.reader.isOpen) this.reader.applyPaper();
    this.invalidate();
  }

  /**
   * A book made from a text is set in another way (textbook.js); lying open, it stays open at your place. step(0 … 1).
   */
  resetText(id, choice, step = null) {
    const go = async () => {
      this.setting = id; // (study: see mendText in reader.js)
      try {
        return await this.resetNow(id, choice, step);
      } finally {
        this.setting = null;
      }
    };
    const run = (this.resetting || Promise.resolve()).then(go, go); // (one after another)
    this.resetting = run;
    return run;
  }

  /**
   * study: an older Folio could leave the file of a text behind its record, and what is marked in it belongs to the pages the
   * record tells of. Opened, it is set right (reader.js: mendText); and here, before its pages are handed on unopened.
   */
  async setRight(meta) {
    if (!meta.text) return;
    await (this.resetting || Promise.resolve()).catch(() => {}); // (while it is being set the two differ too)
    if (await behind(meta).catch(() => false)) await this.resetText(meta.id, meta.text.choice || {}).catch((err) => console.warn('a text cannot be set as its record says', err));
  }

  async resetNow(id, choice, step) {
    const r = this.reader;
    const find = () => this.metas.find((m) => m.id === id);
    const mine = () => r.isOpen && r.meta.id === id;
    const still = async () => {
      while (r.isOpen && r.phase !== 'reading') await new Promise((ok) => setTimeout(ok, 120));
    };
    let held = false;
    await still();
    try {
      await resetBook(find(), choice, {
        step,
        moved: (meta, follow) => this.study.bookReset(meta, follow), // study: its cards and your own parts go along with their words
        ready: async () => {
          await still(); // (study: setting it took a while, and it may be on its way to the table by now)
          if (mine()) {
            held = true;
            this.ui.closeCard(); // study: a card being written is kept now, and goes along with its words like the others
            r.hold();
            await this.ui.keeping; // (study: … once its picture is drawn. It never rejects)
            return { meta: r.meta, marks: r.ink.marks };
          }
          return { meta: find(), marks: null };
        },
      });
    } catch (err) {
      if (find()) throw err; // (study: else it was removed meanwhile, and there is nothing to say)
    } finally {
      if (held) await r.reopen();
    }
    if (held) return;
    const late = mine(); // (study: opened while it was being written, and lies there with the pages it had before)
    await still();
    if (late && mine()) {
      const { spread } = r.meta;
      r.hold();
      r.meta.spread = spread; // (its place in the new pages: `hold` counted in the old ones)
      return r.reopen();
    }
    if (r.isOpen) this.libraryDirty = true;
    else {
      const cur = this.headed();
      this.arrange(cur && cur.id);
      this.titles.set(this.shelf.entries.map((e) => e.meta));
      this.invalidate();
    }
  }

  /** Papers changed: page blocks recoloured, and books whose paper got thicker or thinner rebuilt. */
  repaper() {
    if (this.reader.isOpen) {
      // the open book keeps its shape until it is closed
      this.libraryDirty = true;
      for (const e of this.shelf.all.values()) if (e !== this.shelf.hiddenEntry) this.shelf.syncPaper(e);
      return;
    }
    const cur = this.headed();
    this.arrange(cur && cur.id);
    this.invalidate();
  }

  /** Wear from reading (0…1): grows with the pages turned by hand, ≈ 0.15 after reading a 600-page book once. */
  livedWear(meta) {
    return 1 - Math.exp(-(meta.turns || 0) / 1800);
  }

  /** Whether leaf k of a book has been turned by hand (books wear as you read them). */
  handled(meta, k) {
    const bits = this.handledBits(meta);
    return k >= 0 && (bits[k >> 3] & (1 << (k & 7))) !== 0;
  }

  handledBits(meta) {
    let c = this.handledCache.get(meta);
    if (!c || c.src !== meta.handled) {
      const n = Math.ceil(Math.ceil((meta.pages || 1) / 2) / 8);
      const bits = new Uint8Array(n);
      try {
        if (meta.handled) {
          const raw = atob(meta.handled);
          for (let i = 0; i < Math.min(n, raw.length); i++) bits[i] = raw.charCodeAt(i);
        }
      } catch {
        /* start afresh */
      }
      c = { src: meta.handled, bits };
      this.handledCache.set(meta, c);
    }
    return c.bits;
  }

  /** A leaf turned by hand: remember it and count the turn (saved a moment later). */
  noteTurn(meta, k) {
    const bits = this.handledBits(meta);
    if (k >> 3 < bits.length) bits[k >> 3] |= 1 << (k & 7);
    meta.handled = btoa(String.fromCharCode(...bits));
    this.handledCache.get(meta).src = meta.handled;
    meta.turns = (meta.turns || 0) + 1;
    clearTimeout(this.turnSaveT);
    this.turnSave = () => {
      this.turnSave = null;
      store.putBook(meta).catch(() => {});
    };
    this.turnSaveT = setTimeout(() => this.turnSave && this.turnSave(), 2000);
  }

  /** The app is being put away or closed: whatever was still waiting to be saved is saved at once. */
  saveNow() {
    clearTimeout(this.turnSaveT);
    if (this.turnSave) this.turnSave();
    if (this.reader) this.reader.saveNow(); // (study: asked for before it is there, by an app that is closed as it starts)
    if (this.study) this.study.saveNow(); // study: the reading time still running, and every record that waits
    store.again(); // study: … and what could not be written until now
  }

  // ---------------------------------------------------------------- your shelves
  createShelf(name) {
    const s = { id: newShelfId(), name: (name || '').trim().slice(0, 40) || 'New shelf' };
    this.shelves.push(s);
    saveShelves(this.shelves);
    this.relayout(null, true);
    return s;
  }

  renameShelf(id, name) {
    const s = this.shelves.find((x) => x.id === id);
    const n = (name || '').trim().slice(0, 40);
    if (!s || !n) return;
    s.name = n;
    saveShelves(this.shelves);
    const books = this.metas.filter((m) => m.shelf === id);
    for (const m of books) m.shelfName = n;
    this.keep(...books);
    this.relayout();
  }

  moveShelf(id, dir) {
    const i = this.shelves.findIndex((x) => x.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= this.shelves.length) return;
    [this.shelves[i], this.shelves[j]] = [this.shelves[j], this.shelves[i]];
    saveShelves(this.shelves);
    this.relayout();
  }

  async deleteShelf(id) {
    const changed = this.metas.filter((m) => m.shelf === id);
    for (const m of changed) {
      m.shelf = null;
      m.shelfName = null;
      m.section = null;
    }
    await this.keep(...changed);
    this.shelves = this.shelves.filter((x) => x.id !== id);
    saveShelves(this.shelves);
    this.relayout();
  }

  /** Put a book on one of your shelves (null: on none). One shelf per book. */
  async setBookShelf(meta, shelfId, section = null) {
    const s = this.shelves.find((x) => x.id === shelfId);
    // sections belong to a shelf: a book changing shelves leaves its section behind
    if ((meta.shelf || null) !== (s ? s.id : null) || section != null) meta.section = s && section ? section : null;
    meta.shelf = s ? s.id : null;
    meta.shelfName = s ? s.name : null;
    await this.keep(meta);
    this.relayout(meta.id);
  }

  /** A book's section on its shelf ('' or null: none). */
  async setBookSection(meta, name) {
    const v = (name || '').trim().slice(0, 60) || null;
    if ((meta.section || null) === v) return;
    meta.section = meta.shelf ? v : null;
    await this.keep(meta);
    this.relayout(meta.id);
  }

  /** Rename a section of a shelf (every book in it); an empty name dissolves it. */
  async renameSection(shelfId, from, to) {
    const v = (to || '').trim().slice(0, 60) || null;
    const books = this.metas.filter((m) => m.shelf === shelfId && m.section === from);
    if (!books.length || v === from) return;
    for (const m of books) m.section = v;
    await this.keep(...books);
    this.relayout();
  }

  /** Re-stand the books after a change, keeping the face-out book (or `selectId`). */
  relayout(selectId = null, toNewShelf = false) {
    if (this.reader.isOpen) {
      this.libraryDirty = true;
      return;
    }
    const cur = this.headed();
    this.arrange(selectId || (cur && cur.id), { animate: true });
    if (toNewShelf && this.group === 'shelves') this.shelf.goToRow(this.shelves.length - 1);
    this.invalidate();
  }

  onRowChange(row) {
    this.titles.set(row.entries.map((e) => e.meta));
    this.ui.setShelfName && this.ui.setShelfName(this.shelf.mode === 'case' ? row.label : null);
  }

  sortedMetas() {
    return sortBooks(this.metas, this.sort, this.reverse, this.marks);
  }

  /** study: the book the shelf is on its way to, or stands at. (currentMeta: on the way, the one that is just passing) */
  headed() {
    const e = this.shelf.entries[Math.round(this.shelf.pTarget)];
    return e ? e.meta : this.currentMeta();
  }

  currentMeta() {
    if (this.reader.isOpen) return this.reader.meta;
    const e = this.shelf.entries[this.shelf.selected];
    return e ? e.meta : null;
  }

  onSelect(entry) {
    if (this.peek && this.peek.where === 'shelf' && this.peek.entry !== entry) this.clearPeek();
    // its paper's maps, ready by the time it opens: once you've rested on it a moment (not for every book scrolled
    // past, nor at launch)
    clearTimeout(this.paperPrepT);
    this.ui.voiceBook(entry.meta); // study
    const type = this.paperFor(entry.meta).type;
    this.paperPrepT = setTimeout(() => this.shared.paper.prepare(type), 2500);
    if (this.theme === 'color') this.setTheme(entry.look);
  }

  /** The theme's colours, or a book's ('color'). */
  setTheme(look, now = false) {
    this.ui.setTheme(this.theme);
    this.palette.set(this.theme, look, now);
    this.invalidate();
  }

  /** The wall: plaster ('light'), black ('dark'), or the colour of the book you are at ('color'). */
  setWall(theme) {
    this.theme = theme;
    setPref('theme', theme);
    const e = this.shelf.entries[this.shelf.selected];
    this.setTheme(this.reader.isOpen ? this.reader.entry.look : e && e.look);
    this.shelf.setPlank(this.plank, this.theme === 'dark');
  }

  selectBook(id) {
    if (this.reader.isOpen) return;
    this.shelf.selectById(id);
  }

  openSelected(clicked = false) {
    if (this.reader.isOpen || !this.shelf.entries.length) return;
    // (study: a key means the book the shelf is on its way to, not the one that is just passing. A click means what it hit)
    const to = this.shelf.entries[Math.round(this.shelf.pTarget)];
    const e = (!clicked && to) || this.shelf.entries[this.shelf.selected];
    if (!e) return;
    this.ui.closePanel();
    // (… and one that was asked for, and is still on its way here, opens when it comes, at its part)
    if (this.pending && this.pending.id && to && to.meta.id === this.pending.id && (!clicked || e === to)) return;
    const i = this.shelf.entries.indexOf(e);
    if (Math.abs(this.shelf.p - i) > 0.02 || Math.abs(e.yaw) > 0.05) {
      // let the book finish turning face-out first
      this.pending = { id: e.meta.id };
      this.shelf.select(i);
      return;
    }
    this.reader.open(e);
  }

  openBookById(id, page) {
    const meta = this.metas.find((m) => m.id === id);
    if (!meta) return;
    if (this.reader.isOpen) {
      if (this.reader.meta.id === id) {
        if (page) this.reader.goToPage(page);
        return;
      }
      this.pending = { id, page };
      this.reader.close();
      return;
    }
    // opened at a page: where you were reading is kept to go back to
    this.pending = { id, at: page || null };
    this.selectBook(id);
  }

  /**
   * A file opened with Folio from outside (in the Mac app, from the Finder: macos/Resources/shim.js) is shown: what stands in
   * front of the books goes, and what was being written there is kept. (study)
   */
  showBook(id) {
    const { reader, ui } = this;
    if (ui.reviewing) ui.closeReview();
    ui.closePopovers();
    ui.closePanel();
    if (reader.isOpen && reader.meta.id === id && reader.phase === 'closing') this.pending = { id, page: null }; // (just being shut: opened again after)
    else this.openBookById(id);
  }

  async onReaderClosed(entry) {
    if (this.magnifier.enabled) this.toggleMagnifier();
    if (this.theme === 'color') this.setTheme(this.shelf.entries[this.shelf.selected]?.look);
    if (await this.lay(entry.meta)) await store.putBook(entry.meta).catch(() => {});
    const anew = () => this.anew && !this.importing && (this.startAnew(), true); // study
    if (this.pending && this.pending.remove) {
      const meta = this.pending.remove;
      this.pending = null;
      this.removeBook(meta).then(anew);
      return;
    }
    if (this.pending && this.pending.removeMany) {
      const metas = this.pending.removeMany;
      this.pending = null;
      this.removeBooks(metas).then(anew);
      return;
    }
    if (anew()) return;
    if (this.libraryDirty) {
      // books were added or the order changed while reading
      this.libraryDirty = false;
      await this.loadLibrary(entry && entry.meta.id);
    }
    if (this.pending && this.pending.id) {
      const { id, page } = this.pending;
      this.pending = null;
      this.openBookById(id, page);
    }
  }

  async updateMeta(meta, { retexture = false } = {}) {
    await this.keep(meta);
    if (retexture) {
      this.shelf.refreshEntry(meta);
      this.titles.set(this.shelf.entries.map((e) => e.meta));
    }
    this.invalidate();
  }

  setLook(meta, patch) {
    const look = { ...meta.look, ...patch };
    if (patch.cloth) {
      const dark = luminance(look.cloth) < 0.3;
      look.ink = dark ? '#efebe2' : '#1f1d1a';
      if (dark && luminance(look.accent) < 0.3) look.accent = '#d9ab5f';
      if (!dark && luminance(look.accent) > 0.4) look.accent = '#1d1b19';
    }
    meta.look = look;
    const e = this.shelf.all.get(meta.id);
    if (e) e.look = look;
    if (patch.coverMode) {
      if (meta.coverV !== COVER_V && meta.cut !== 1) delete meta.cut; // (a page of print, perhaps: to be looked at)
      meta.coverV = COVER_V;
      this.recover(meta);
    }
    this.updateMeta(meta, { retexture: true });
    if (this.theme === 'color') this.setTheme(look);
  }

  /** Its cover went outside or came back in. */
  async recover(meta) {
    if (await this.lay(meta)) await store.putBook(meta).catch(() => {});
    if (this.toneTried) this.toneTried.delete(meta.id);
    this.backfillPaperTone(); // (what isn't known about it yet)
  }

  /** Bind every book in cloth or leather, and new books too. */
  async setMaterialAll(kind) {
    setDefaultBinding(kind);
    for (const meta of this.metas) {
      if ((meta.look.material || 'cloth') === kind) continue;
      meta.look = { ...meta.look, material: kind };
      const e = this.shelf.entries.find((x) => x.meta.id === meta.id);
      if (e) {
        e.meta = meta;
        e.look = meta.look;
        if (e.mats) restyleBookMaterials(e.mats, meta.look);
      }
      await this.keep(meta);
    }
    this.invalidate();
  }

  /** study: these books are taken out of the library, and what cannot be is said. → those that are gone */
  async deleted(metas) {
    const gone = [];
    for (const m of metas) await store.deleteBook(m.id).then(() => gone.push(m), (err) => console.warn('remove', err));
    const left = metas.length - gone.length;
    if (left) this.ui.toast(`${metas.length === 1 ? 'The book' : `${left} of ${metas.length} books`} could not be removed. Is the disk full?`, 8000);
    return gone;
  }

  async removeBook(meta) {
    if (this.reader.isOpen && this.reader.meta.id === meta.id) {
      this.pending = { remove: meta };
      this.reader.close();
      return;
    }
    if (!(await this.deleted([meta])).length) return this.loadLibrary(meta.id); // (others may have come in while it lay open)
    await this.study.bookGone(meta.id); // study: its record and its cards go with it
    const row = this.shelf.entries;
    const idx = this.shelf.selected;
    const next = row[idx + 1] || row[idx - 1];
    await this.loadLibrary(next && next.meta.id !== meta.id ? next.meta.id : null);
  }

  /** Delete several books at once (the index's select mode): the open one closes first; the library reloads once. */
  async removeBooks(metas) {
    if (!metas.length) return;
    const ids = new Set(metas.map((m) => m.id));
    if (this.reader.isOpen && ids.has(this.reader.meta.id)) {
      this.pending = { removeMany: metas };
      this.reader.close();
      return;
    }
    const gone = await this.deleted(metas);
    for (const m of gone) await this.study.bookGone(m.id); // study: their records and cards go with them
    const cur = this.currentMeta();
    await this.loadLibrary(cur && !ids.has(cur.id) ? cur.id : null);
  }

  async exportBook(meta) {
    try {
      this.ui.toast('Exporting…', 6000);
      this.saveNow(); // (the last stroke is saved a moment after it is drawn, and the export reads what is saved)
      await this.setRight(meta); // study
      const { blob, name, count } = await exportAnnotated(meta);
      if (await this.giveFile(new File([blob], name, { type: 'application/pdf' }), meta.title)) this.ui.toast(count ? `Exported with ${count} mark${count === 1 ? '' : 's'}` : 'Exported');
      else this.ui.hideToast();
    } catch (err) {
      console.error(err);
      this.ui.toast('Export failed: ' + (err.message || err));
    }
  }

  /** Hand a file over: in the Mac app through its save panel, on a tablet to its share sheet, else as a download. False: it was turned down. */
  async giveFile(file, title, tapped = false) {
    // in the Mac app: its save panel, and the answer is what came of it
    if (window.folioNative) {
      const res = await window.folioNative.saveFile(file, file.name);
      if (res.error) throw Object.assign(new Error(res.error), { name: res.name || 'Error' });
      return res.saved;
    }
    if (navigator.canShare && this.isTouch && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title });
        return true;
      } catch (err) {
        if (err.name === 'AbortError') return false;
        // (it took longer to make than a tap counts for: one more)
        if (err.name === 'NotAllowedError' && !tapped) return (await this.ui.offer(file.name)) ? this.giveFile(file, title, true) : false;
      }
    }
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 120000);
    return true;
  }

  /** Everything in one file (backup.js). */
  async backUp() {
    if (this.backing) return;
    if (!this.metas.length) return this.ui.toast('There are no books to back up yet'); // (study: the menu of the Mac app has it always)
    this.backing = true;
    try {
      this.saveNow();
      for (const m of [...this.metas]) await this.setRight(m); // study
      const make = (last) => makeBackup(this.metas, (i, n, title) => this.ui.toast(title || 'Backup', 60000, (i + 0.5) / n), this.study.loaded ? this.study : null, last);
      let file = null;
      let given = null;
      // (study: a file can be taken from under it, until all of it is handed over: a card's picture changes, a book goes, or
      // the browser's process that holds them ends (idb.js). Then once more; and what cannot be read the third time either
      // is left out, and named)
      for (let go = 1; given === null; go++)
        try {
          file = await make(go > 2);
          this.ui.hideToast();
          given = await this.giveFile(file, 'Study Shelf');
        } catch (err) {
          if (go > 2 || !lost(err)) throw err;
        }
      if (given) this.ui.toast(`${file.books} ${file.books === 1 ? 'book' : 'books'} saved${file.short ? `, but ${file.short} could not be read` : ''}`, file.short ? 9000 : 3000);
    } catch (err) {
      console.error('backup', err);
      this.ui.toast('The backup failed: ' + (err.message || err), 7000);
    } finally {
      this.backing = false;
    }
  }

  /** (study) What there was to say when the page was loaded anew (bringBack), said now. */
  sayTold() {
    try {
      const said = JSON.parse(sessionStorage.getItem(TOLD) || 'null');
      sessionStorage.removeItem(TOLD);
      if (said) this.ui.toast(...said);
    } catch {}
  }

  /** … and brought back: what is missing here is added, nothing is taken away. */
  bringBack(file) {
    return this.queueImport(1, async () => {
      const back = await openBackup(file);
      if (!back) return this.ui.toast('That is not a backup from Study Shelf or Folio', 5000);
      this.saveNow();
      const same = new Map(); // study: what of the backup is here now, also should it break off
      const res = await restoreBackup(back, this.metas, (i, n, title) => this.ui.toast(title, 60000, (i + 0.5) / n), same).catch(async (err) => {
        await this.study.takeBack(back.parts, same);
        if (this.reader.isOpen) this.libraryDirty = true; // (what had come in is to stand on the shelf)
        else await this.loadLibrary().catch(() => {});
        throw err;
      });
      const study = await this.study.takeBack(back.parts, res.same); // study: what the backup holds of it, before the page may be loaded anew
      const parts = [`${res.added.length} added`];
      if (res.joined) parts.push(`${res.joined} already here`);
      if (res.lost.length) parts.push(`missing: ${res.lost.slice(0, 2).join(', ')}${res.lost.length > 2 ? ` and ${res.lost.length - 2} more` : ''}`);
      if (study === 'unread') parts.push('but its cards and study records could not be read. Choose it once more');
      else if (!this.study.safe) parts.push('your cards and study records are not saved yet'); // study
      const said = [parts.join(', '), res.lost.length || study === 'unread' || !this.study.safe ? 9000 : 3000];
      if (res.settings && this.study.safe) {
        // (the settings came along: they count from the start. study: once all that waits behind it has come in, which was
        // lost before)
        this.anew = said;
        if (this.importing < 2) return;
      }
      this.shelves = loadShelves();
      this.ui.toast(...said);
      if (this.reader.isOpen) {
        this.metas = await this.listed();
        this.libraryDirty = true;
        if (res.marked.includes(this.reader.meta.id)) await this.reader.reloadMarks();
        this.reader.syncFlags();
        this.study.libraryChanged(); // study: (this way round the library is not read through loadLibrary)
      } else await this.loadLibrary(res.added.length ? res.added[res.added.length - 1].id : null);
    });
  }

  pickFiles() {
    // (study: asked for twice in a moment, the browser drops the first choice, whose window is the one that comes up)
    if (performance.now() - (this.askedForFiles ?? -1e4) < 500) return;
    this.askedForFiles = performance.now();
    const input = document.getElementById('file-input');
    input.value = '';
    input.click();
  }

  pickFolder() {
    const input = document.getElementById('folder-input');
    input.value = '';
    input.click();
  }

  /**
   * Add a whole folder as one of your shelves; its subfolders become sections on it. Several folders (dropped
   * together) give several shelves. A shelf of the same name gets the new books; books already in the library
   * that stand on no shelf join it. The bookcase shows the shelf while it fills.
   */
  addFolder(files, pathOf) {
    return this.queueImport(files.length, () => this.takeFolder(files, pathOf));
  }

  async takeFolder(files, pathOf) {
    let groups = folderShelves(files, pathOf);
    if (!groups.length) {
      this.ui.toast('No books in that folder', 2600);
      return;
    }
    // without folder paths (an older iPad) the files still make one new shelf; loose files dropped beside
    // folders are added the ordinary way
    const loose = groups.find((g) => !g.name);
    if (loose && groups.length === 1) loose.name = 'New shelf';
    else if (loose) groups = groups.filter((g) => g !== loose);
    const total = groups.reduce((n, g) => n + g.files.length, 0);
    const reading = this.reader.isOpen;
    let done = 0;
    let lastId = null;
    const report = { added: 0, moved: 0, skipped: 0, failed: [], shelves: [] };
    try {
      if (this.group !== 'shelves') {
        this.group = 'shelves';
        setPref('group', this.group);
        this.ui.setSortLabel(this.arrangeLabel());
      }
      for (const g of groups) {
        const name = g.name.trim().slice(0, 40) || 'New shelf';
        let s = this.shelves.find((x) => x.name.toLowerCase() === name.toLowerCase());
        if (!s) {
          s = { id: newShelfId(), name };
          this.shelves.push(s);
          saveShelves(this.shelves);
        }
        report.shelves.push(s);
        // show the shelf straight away, and let it fill
        if (!reading) {
          this.arrange(null, { animate: true });
          const ri = this.shelf.rows.findIndex((r) => r.shelfId === s.id);
          if (ri >= 0) this.shelf.goToRow(ri);
        }
        const order = this.sort === 'manual' ? Math.max(0, ...this.metas.map((m) => m.order || 0)) + 1024 : null;
        const res = await importFiles(
          g.files,
          this.metas,
          (i, n, fname) => this.ui.toast(fname, 60000, (done + i + 0.5) / total),
          {
            shelf: s.id,
            shelfName: s.name,
            order,
            sectionFor: (f) => g.sectionOf.get(f),
            onAdded: (m) => {
              this.metas.push(m);
              lastId = m.id;
              this.importTick(m.id);
            },
          },
        );
        done += g.files.length;
        const moved = [];
        for (const { meta, file } of res.known) {
          if (meta.shelf) continue;
          meta.shelf = s.id;
          meta.shelfName = s.name;
          meta.section = g.sectionOf.get(file) || null;
          moved.push(meta);
        }
        if (moved.length) await this.keep(...moved);
        report.added += res.added.length;
        report.moved += moved.length;
        report.skipped += res.skipped.length - moved.length;
        report.failed.push(...res.failed);
      }
      // the summary
      const said = [];
      const shelfNames = report.shelves.map((x) => `“${x.name}”`).join(', ');
      if (report.added || report.moved) {
        const n = report.added + report.moved;
        const secs = new Set(this.metas.filter((m) => report.shelves.some((x) => x.id === m.shelf) && m.section).map((m) => m.shelf + '|' + m.section)).size;
        said.push(`${n} added to ${shelfNames}${secs ? ` in ${secs} section${secs === 1 ? '' : 's'}` : ''}`);
      } else said.push(`Nothing new for ${shelfNames}`);
      this.importDone({ skipped: report.skipped, failed: report.failed, said }, 4200);
      clearTimeout(this.importT);
      this.importT = 0;
      if (reading) this.libraryDirty = true;
      else {
        await this.loadLibrary(lastId || (this.currentMeta() && this.currentMeta().id));
        const last = report.shelves[report.shelves.length - 1];
        const ri = this.shelf.rows.findIndex((r) => r.shelfId === last.id);
        if (ri >= 0 && ri !== this.shelf.r) this.shelf.goToRow(ri);
      }
    } finally {
      clearTimeout(this.importT);
      this.importT = 0;
    }
    if (loose && loose.name === '') this.addFiles(loose.files); // (next in the queue)
  }

  /** While a folder comes in: stand the new books on the shelf every couple of seconds. */
  importTick(id) {
    if (this.reader.isOpen || this.importT) return;
    this.importT = setTimeout(() => {
      this.importT = 0;
      if (this.reader.isOpen || this.shelf.lift) return;
      const cur = this.headed();
      const r = this.shelf.r;
      this.arrange(this.shelf.entries.length ? cur && cur.id : id, { animate: true });
      if (this.shelf.r !== r && r < this.shelf.rows.length) this.shelf.goToRow(r);
      this.ui.setCount(this.metas.length);
    }, 1800);
  }

  /** What a finished import has to say; while more waits, it is kept for the end. `said`: about a folder's shelves. */
  importDone({ added = 0, skipped = 0, failed = [], said = [] }, ms) {
    const t = (this.imported ||= { added: 0, skipped: 0, failed: [], said: [] });
    t.added += added;
    t.skipped += skipped;
    t.failed.push(...failed);
    t.said.push(...said);
    if (this.importing > 1) return;
    this.imported = null;
    const parts = t.said;
    if (t.added) parts.push(`${t.added} added`);
    if (t.skipped) parts.push(`${t.skipped} already here`);
    const n = t.failed.length;
    if (n) parts.push(`can’t read ${t.failed.slice(0, 2).join(', ')}${n > 2 ? ` and ${n - 2} more` : ''}`);
    const msg = parts.join(', ') || 'Nothing new';
    this.ui.toast(msg[0].toUpperCase() + msg.slice(1), n ? 9000 : ms);
    if (this.anew) this.anew = [`${this.anew[0]}. And then: ${msg}`, 9000]; // study: (the page is loaded anew at once)
  }

  /**
   * One lot of books comes in at a time. What is chosen meanwhile waits its turn, and says so. `importing`: how many lots
   * are still to be done.
   */
  queueImport(count, job) {
    if (this.importing) this.ui.toast(`${count} more to come`, 1600);
    this.importing = (this.importing || 0) + 1;
    this.imports = (this.imports || Promise.resolve()).then(job).catch((err) => {
      console.error('import', err);
      this.ui.toast('Import failed: ' + (lost(err) ? 'the file can no longer be read. Choose it once more' : err.message || err), 6000);
    }).finally(() => {
      this.importing--;
      if (this.anew && !this.importing && !this.reader.isOpen) this.startAnew(); // (else once the book is shut)
    });
    return this.imports;
  }

  /** (study) The page is loaded anew, and says what there was to say of the backup once it is there again (sayTold). */
  startAnew() {
    try {
      sessionStorage.setItem(TOLD, JSON.stringify(this.anew));
    } catch {}
    this.anew = null;
    this.saveNow();
    location.reload();
  }

  addFiles(files) {
    const back = files.filter((f) => /\.zip$/i.test(f.name));
    for (const f of back) this.bringBack(f);
    files = files.filter((f) => !back.includes(f));
    if (!files.length) return this.imports;
    // in the bookcase, new books go onto the shelf you are looking at (now, not when their turn comes)
    const shelfId = this.shelf.mode === 'case' ? this.shelf.row.shelfId : null;
    return this.queueImport(files.length, () => this.takeFiles(files, shelfId));
  }

  async takeFiles(files, shelfId) {
    const s = this.shelves.find((x) => x.id === shelfId);
    const res = await importFiles(
      files,
      this.metas,
      (i, n, name) => this.ui.toast(name, 60000, (i + 0.5) / n),
      { shelf: s ? s.id : null, shelfName: s ? s.name : null, order: this.sort === 'manual' ? Math.max(0, ...this.metas.map((m) => m.order || 0)) + 1024 : null },
    );
    this.importDone({ added: res.added.length, skipped: res.skipped.length, failed: res.failed }, 2200);
    if (res.added.length && !this.reader.isOpen) await this.loadLibrary(res.added[res.added.length - 1].id);
    else if (res.added.length) {
      this.metas = await this.listed();
      this.libraryDirty = true;
    }
  }

  toggleMagnifier() {
    this.magnifier.enabled = !this.magnifier.enabled;
    if (this.magnifier.enabled) this.magnifier.point(this.width / 2, this.height / 2, true);
    this.ui.setMagnifier(this.magnifier.enabled);
    this.reader.onZoomSettled(); // (finer pages for it to look at)
    this.invalidate();
  }

  // ================================================================= input
  bindInput() {
    const c = this.canvas;
    window.addEventListener('resize', () => this.resize());
    // moved to another screen: the same size, but other pixels
    const watch = () =>
      matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`).addEventListener('change', () => (this.resize(), watch()), { once: true });
    watch();
    document.addEventListener('gesturestart', (e) => e.preventDefault());
    document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    const input = document.getElementById('file-input');
    input.addEventListener('change', () => {
      const files = [...(input.files || [])];
      input.value = ''; // (so that the same file can be chosen again)
      if (files.length) this.addFiles(files);
    });
    const back = document.getElementById('backup-input');
    back.addEventListener('change', () => {
      const [file] = back.files || [];
      back.value = '';
      if (file) this.bringBack(file);
    });
    const folder = document.getElementById('folder-input');
    folder.addEventListener('change', () => {
      const files = [...(folder.files || [])];
      folder.value = '';
      if (files.length) this.addFolder(files);
    });

    this.oneButton();
    c.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    window.addEventListener('pointermove', (e) => this.onPointerMove(e));
    window.addEventListener('pointerup', (e) => this.onPointerUp(e));
    window.addEventListener('pointercancel', (e) => this.onPointerUp(e));
    c.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    // (study: two fingers pushing in a list: should that go from under them, what glides on is no leaf of the book)
    window.addEventListener('wheel', (e) => e.target !== c && (this.wheelOff = true), { capture: true, passive: true });
    window.addEventListener('keydown', (e) => this.onKey(e));
    // is Ctrl (⌘) really held? a pinch on a touchpad only says so (see wheelZoom)
    for (const type of ['keydown', 'keyup']) window.addEventListener(type, (e) => (this.ctrlDown = e.ctrlKey || e.metaKey), true);
    window.addEventListener('blur', () => (this.ctrlDown = false));
    for (const type of ['pointermove', 'pointerdown', 'pointerup', 'wheel', 'keydown', 'focus']) window.addEventListener(type, () => this.wake(), { capture: true, passive: true });
    window.addEventListener('pagehide', () => {
      this.ui.typedOut(); // (a title half typed is kept like everything else)
      this.saveNow();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.saveNow();
      else {
        this.lastT = performance.now() / 1000;
        this.invalidate();
      }
    });

    // drag & drop
    let dragDepth = 0;
    const drop = document.getElementById('drop');
    window.addEventListener('dragenter', (e) => {
      if (![...(e.dataTransfer?.types || [])].includes('Files')) return;
      dragDepth++;
      drop.hidden = false;
    });
    window.addEventListener('dragleave', () => {
      dragDepth = Math.max(0, dragDepth - 1);
      if (!dragDepth) drop.hidden = true;
    });
    window.addEventListener('dragover', (e) => e.preventDefault());
    window.addEventListener('drop', (e) => {
      e.preventDefault();
      dragDepth = 0;
      drop.hidden = true;
      const files = [...(e.dataTransfer?.files || [])];
      const items = e.dataTransfer?.items;
      // a dropped folder becomes a shelf (the entries must be taken while the event lasts)
      const walk = items && items.length && items[0].webkitGetAsEntry ? filesFromDrop(items) : null;
      if (walk)
        walk
          .then(({ pairs, hasFolder }) => {
            if (!hasFolder) return files.length && this.addFiles(files);
            const paths = new Map(pairs);
            return this.addFolder(
              pairs.map((p) => p[0]),
              (f) => paths.get(f),
            );
          })
          .catch(() => files.length && this.addFiles(files));
      else if (files.length) this.addFiles(files);
    });
  }

  ndc(x, y) {
    return new THREE.Vector2((x / this.width) * 2 - 1, -(y / this.height) * 2 + 1);
  }

  /**
   * A double click on a button is for that button. Where it has gone after the first of the two (a popover that shut, a
   * question that gave way to its answers, a list that moved up), the second is for nothing that lies there now: it
   * turns no page, gives no grade and ticks no next one. (study)
   */
  oneButton() {
    const of = (el) => (el instanceof Element ? el.closest('button, label, input, textarea, select, summary, a[href]') : null);
    // (written anew after a click, a button is another element, and still the same button)
    const name = (el) => {
      const own = (el.tagName === 'LABEL' && el.control) || el;
      const said = JSON.stringify(own.dataset);
      return `${own.tagName} ${own.id} ${said === '{}' && !own.id ? own.textContent : said}`;
    };
    let first = null; // the button pressed last: { name, t, x, y }
    // (a tap that snipped the whole page counts as one: study/snip.js, dropSnip)
    this.onePress = (e) => (first = { name: 'snip', t: e.timeStamp, x: e.clientX, y: e.clientY });
    let stray = false; // the press going on is such a second one
    const stop = (e) => {
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener(
      'pointerdown',
      (e) => {
        const el = of(e.target);
        const now = el && name(el);
        stray = !!first && e.timeStamp - first.t < 450 && Math.hypot(e.clientX - first.x, e.clientY - first.y) < 8 && now !== first.name;
        if (stray) stop(e);
        else first = el && { name: now, t: e.timeStamp, x: e.clientX, y: e.clientY };
      },
      true,
    );
    // (the cursor stays where the first click has put it; a click without a press is the keyboard's)
    window.addEventListener('mousedown', (e) => stray && stop(e), true);
    window.addEventListener('click', (e) => stray && e.detail && stop(e), true);
  }

  onPointerDown(e) {
    // a mouse's other buttons (and on a Mac a click with Control held, which is the right one) would turn the page
    if (e.pointerType === 'mouse' && (e.button > 0 || e.buttons > 1 || (e.ctrlKey && navigator.platform.startsWith('Mac')))) {
      this.ui.closePopovers(); // (beside one that is open, any button closes it)
      return;
    }
    if (this.reader.isOpen && this.ui.chromeHidden && (e.clientY < this.overTop + 70 || e.clientY > this.height - 90) && !this.reader.hitBook(e.clientX, e.clientY)) {
      this.ui.pokeChrome(); // a touch at the top or bottom edge brings the bars back (but a page's corner is there to be taken hold of)
      return;
    }
    try {
      this.canvas.setPointerCapture?.(e.pointerId);
    } catch {
      /* a pointer the browser no longer tracks: carry on without capture */
    }
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
    const beside = this.ui.panelMode && e.pointerType !== 'mouse'; // (a tap beside a panel closes it, and turns nothing)
    if (beside) this.ui.closePanel();
    // a touch beside a popover closes it, and does nothing else (but a pen that comes down writes at once)
    if (this.ui.closePopovers() && !(this.reader.isOpen && this.reader.tool)) return;
    if (this.lens) {
      // two fingers move and zoom the page, glass or not
      const l = this.lens;
      this.lens = null;
      this.reader.pointerDown({ pointerId: l.id, pointerType: 'touch', clientX: l.x, clientY: l.y, timeStamp: e.timeStamp });
    } else if (this.magnifier.enabled && this.reader.isOpen && e.pointerType === 'touch' && !this.reader.tool && !this.reader.pointers.size) {
      // take hold of it where the finger is; anywhere else, it comes to the finger
      const m = this.magnifier;
      const on = m.holds(e.clientX, e.clientY);
      this.lens = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: on ? m.target.x - e.clientX : 0, dy: on ? m.target.y - e.clientY : -70 };
      m.point(e.clientX + this.lens.dx, e.clientY + this.lens.dy);
      this.invalidate();
      return;
    }
    if (this.reader.isOpen) {
      this.reader.pointerDown(e);
      if (beside && this.reader.gesture) this.reader.gesture.quiet = true;
      return;
    }
    const sp = { id: e.pointerId, x0: e.clientX, y0: e.clientY, t0: performance.now(), moved: false, lx: e.clientX, ly: e.clientY, lt: performance.now(), vx: 0, vy: 0, type: e.pointerType, axis: null, lift: false };
    this.shelfPointer = sp;
    // press and hold a book to lift it and carry it to a new place
    clearTimeout(this.liftTimer);
    this.liftTimer = setTimeout(() => {
      if (this.shelfPointer !== sp || sp.moved || this.reader.isOpen) return;
      const hit = this.shelf.pick(this.ndc(sp.x0, sp.y0));
      if (!hit || !hit.entry || hit.entry.row !== this.shelf.r) return;
      if (this.shelf.liftStart(hit.entry, sp.x0)) {
        sp.lift = true;
        navigator.vibrate && navigator.vibrate(8);
      }
    }, this.liftMs || 430);
  }

  onPointerMove(e) {
    // (study: not with a tool in hand and the page brought near. Writing near the window's foot, the tray came up under the pen)
    if (this.reader.isOpen && e.pointerType === 'mouse' && !e.buttons && !(this.reader.tool && this.reader.zoomed)) {
      // the mouse near the top or the bottom brings the bars; while you're close to the text, only right at the edge, and if it stays
      const near = this.reader.zoomed;
      clearTimeout(this.edgeT);
      if (e.clientY < this.overTop + (near ? 60 : 80) || e.clientY > this.height - (near ? 60 : 110)) {
        if (near && this.ui.chromeHidden) this.edgeT = setTimeout(() => this.reader.isOpen && this.ui.pokeChrome(), 200);
        else this.ui.pokeChrome();
      }
    }
    if (this.magnifier.enabled && this.reader.isOpen) {
      if (this.lens && this.lens.id === e.pointerId) {
        this.magnifier.point(e.clientX + this.lens.dx, e.clientY + this.lens.dy);
        this.lens.x = e.clientX;
        this.lens.y = e.clientY;
        this.invalidate();
        return;
      }
      if (e.pointerType === 'mouse') {
        this.magnifier.point(e.clientX, e.clientY);
        this.invalidate();
      }
    }
    if (this.reader.isOpen) {
      this.reader.pointerMove(e);
      return;
    }
    const sp = this.shelfPointer;
    if (sp && sp.id === e.pointerId) {
      const dx = e.clientX - sp.x0;
      const dy = e.clientY - sp.y0;
      const now = performance.now();
      const dt = Math.max(1, now - sp.lt);
      sp.vx = sp.vx * 0.5 + (((e.clientX - sp.lx) / dt) * 1000) * 0.5;
      sp.vy = sp.vy * 0.5 + (((e.clientY - sp.ly) / dt) * 1000) * 0.5;
      sp.lx = e.clientX;
      sp.ly = e.clientY;
      sp.lt = now;
      if (sp.lift) {
        this.shelf.liftMove(e.clientX);
        return;
      }
      if (!sp.moved && Math.hypot(dx, dy) > 6) {
        sp.moved = true;
        clearTimeout(this.liftTimer);
        this.clearPeek();
        // up and down moves between the bookcase's shelves; sideways browses
        sp.axis = this.shelf.mode === 'case' && Math.abs(dy) > Math.abs(dx) * 1.2 ? 'y' : 'x';
        if (sp.axis === 'y') this.shelf.rowDragStart();
        else this.shelf.dragStart();
      }
      if (sp.moved) {
        if (sp.axis === 'y') this.shelf.rowDragMove(dy);
        else this.shelf.dragMove(dx);
      }
      return;
    }
    if (e.pointerType === 'mouse' && !e.buttons) this.shelfHover(e.clientX, e.clientY);
  }

  onPointerUp(e) {
    if (this.lens && this.lens.id === e.pointerId) {
      this.lens = null;
      return;
    }
    if (this.reader.isOpen) {
      this.reader.pointerUp(e);
      return;
    }
    const sp = this.shelfPointer;
    if (!sp || sp.id !== e.pointerId) return;
    this.shelfPointer = null;
    clearTimeout(this.liftTimer);
    if (sp.lift) {
      this.placeLifted(this.shelf.liftEnd());
      return;
    }
    if (sp.moved) {
      const still = performance.now() - sp.lt > 80;
      if (sp.axis === 'y') this.shelf.rowDragEnd(still ? 0 : sp.vy);
      else this.shelf.dragEnd(still ? 0 : sp.vx);
      return;
    }
    if (e.type === 'pointercancel') return;
    // tap / click on the shelf: the face-out book opens; a spine is brought forward first; a section's label
    // brings that section; a shelf's name plate opens the shelf's settings
    // a flag on the face-out book: the first tap raises it, a second opens the book there
    const fh = this.shelf.pickFlag(e.clientX, e.clientY);
    if (fh) return void this.flagTap(fh, 'shelf');
    this.clearPeek();
    const hit = this.shelf.pick(this.ndc(e.clientX, e.clientY));
    if (!hit) return;
    if (hit.tab) return void this.shelf.select(hit.tab.section.from);
    if (hit.plate) return void this.ui.openShelfPanel(hit.plate.row);
    if (hit.entry.row !== this.shelf.r) {
      // a book on another shelf of the bookcase: go there
      this.shelf.selectById(hit.entry.meta.id);
      return;
    }
    const i = this.shelf.entryIndex(hit.entry);
    if (i === this.shelf.selected && Math.abs(hit.entry.yaw) < 0.3) this.openSelected(true);
    else this.shelf.select(i);
  }

  /** A carried book was put down: give it its place in your own order. */
  placeLifted(res) {
    if (!res) return Promise.resolve();
    let changed;
    // on your own shelves a book can be carried into another section
    const meta = res.entry.meta;
    const newSection = res.section !== undefined && (meta.section || '') !== res.section;
    if (newSection) meta.section = res.section || null;
    if (this.sort !== 'manual') {
      // from now on the shelf keeps the order you make; start from what it shows (with the move)
      const shown = [];
      for (const r of this.shelf.rows) for (const e of r.entries) shown.push(e.meta);
      const rest = this.metas.filter((m) => !shown.includes(m));
      changed = seedManualOrder([...shown, ...rest]);
      this.sort = 'manual';
      this.reverse = false;
      setPref('sort', this.sort);
      setPref('reverse', '0');
      this.ui.setSortLabel(this.arrangeLabel());
    } else {
      res.entry.meta.order = orderBetween(res.prev && res.prev.meta, res.next && res.next.meta);
      changed = [res.entry.meta];
    }
    if (newSection && !changed.includes(meta)) changed.push(meta);
    this.titles.set(this.shelf.entries.map((x) => x.meta));
    if (newSection) {
      // a section may have emptied: stand the shelf again from the books
      this.arrange(meta.id, { animate: true });
    }
    this.invalidate();
    return this.keep(...changed);
  }

  shelfHover(x, y) {
    const hit = this.shelf.pickFlag(x, y) || this.shelf.pick(this.ndc(x, y));
    this.canvas.style.cursor = hit ? 'pointer' : 'default';
  }

  /**
   * What moves the wheel, which an event in the page does not say and the Mac app tells: 'fingers' (two of them set on the
   * trackpad anew), 'glide' (they have let go, and it only runs on), 'notch' (a mouse's wheel), '' (something else).
   */
  wheelBy(what) {
    this.wheelIs = what;
    if (what !== 'fingers') return;
    this.wheelOff = false; // (they are over the book, as far as is known)
    this.rowWheelT = 0;
    this.reader.wheelAnew();
  }

  /**
   * (study) A tablet's pen, which WebKit gives the page as a mouse: the Mac app tells how hard it presses (0 to 1), how high it
   * stands (radians, null: not known) and whether it is turned round to its eraser, before each event of its. null: the mouse again.
   */
  penBy(pressure, height = null, eraser = false) {
    tablet.now = pressure == null ? null : { pressure, height, eraser };
  }

  onWheel(e) {
    e.preventDefault();
    if (this.reader.isOpen) {
      if (this.reader.phase !== 'reading') this.wheelOff = true; // (what glides on from the shelf turns no leaf)
      this.reader.wheel(e);
      return;
    }
    // in the bookcase, a vertical wheel moves between shelves (one shelf per gesture; a notch is a shelf, however slowly it comes)
    if (this.shelf.mode === 'case' && Math.abs(e.deltaY) > Math.abs(e.deltaX) * 1.5) {
      const now = performance.now();
      if (Math.abs(e.deltaY) <= (this.wheelIs === 'notch' ? 0 : 4)) return;
      if (this.wheelIs === 'glide' && (this.rowWheelT || this.wheelOff)) return;
      if (now - (this.rowWheelT || 0) > 380) this.shelf.stepRow(e.deltaY > 0 ? 1 : -1);
      this.rowWheelT = now;
      return;
    }
    const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    // (a notch is a book, however slowly the wheel is turned: the least one comes as 4 px on a Mac)
    this.shelf.wheel(this.wheelIs === 'notch' ? Math.sign(d) * Math.max(Math.abs(d), 240) : e.deltaMode === 1 ? d * 30 : d);
  }

  onKey(e) {
    const tag = (e.target && e.target.tagName) || '';
    // (study: Esc says nothing to a slider or a tick the Tab key went to, and shuts what they are in like anywhere)
    if (e.key === 'Escape' && tag === 'INPUT' && /^(range|checkbox)$/.test(e.target.type)) e.target.blur();
    else if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (this.ui.reviewing) return this.ui.reviewKey(e); // study: while the review layer is up every key is its own
    // a button the Tab key went to is pressed by Space and Enter, as anywhere (not one that was only clicked)
    if ((e.key === ' ' || e.key === 'Enter') && e.target instanceof Element && e.target.matches(':is(button, summary, select, a[href]):focus-visible')) return;
    const key = keyOf(e);
    // (study: a letter held down is one press. A bookmark, a tool or the glass would go in and out all the while)
    if (e.repeat && /^[a-z]$/.test(key) && !e.metaKey && !e.ctrlKey) return e.preventDefault();
    if (this.reader.isOpen && !READING_KEYS.has(key)) this.ui.pokeChrome();
    if (e.key === 'Escape') {
      // (what Esc has done here is said to be done: else the Mac app's window would leave full screen by it as well)
      if (e.repeat) return e.preventDefault(); // (held down, it must not leave the composer and then the book)
      if (this.ui.escape()) return e.preventDefault();
      if (this.peek) {
        e.preventDefault();
        return this.clearPeek();
      }
    }
    if (e.key === '/' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f')) {
      if (this.metas.length) this.ui.openSearch();
      e.preventDefault();
      return;
    }
    const plain = !e.ctrlKey && !e.metaKey;
    if (plain && (key === 'l' || (key === 'c' && this.reader.isOpen))) {
      this.ui.toggleLightPop();
      e.preventDefault();
      return;
    }
    if (this.reader.isOpen) {
      if (key === 'm') {
        this.toggleMagnifier();
        e.preventDefault();
        return;
      }
      if (this.reader.key(e)) e.preventDefault();
      return;
    }
    switch (key) {
      case 'ArrowRight':
        this.shelf.step(1);
        e.preventDefault();
        break;
      case 'ArrowLeft':
        this.shelf.step(-1);
        e.preventDefault();
        break;
      case 'ArrowDown':
      case 'ArrowUp':
        if (this.shelf.mode === 'case') {
          this.shelf.stepRow(e.key === 'ArrowDown' ? 1 : -1);
          e.preventDefault();
        }
        break;
      case 'Enter':
      case ' ':
        this.openSelected();
        e.preventDefault();
        break;
      case 'd':
        this.ui.openDetails(this.currentMeta());
        break;
      case 'i':
        this.ui.openIndex();
        break;
      case 's': // (study) the Study panel
        if (plain && !e.repeat && this.ui.studyToggle()) e.preventDefault();
        break;
      case 'o':
        if (e.metaKey || e.ctrlKey) {
          e.preventDefault();
          this.pickFiles();
        }
        break;
    }
  }

  /** The candle (kept for scripts and old tests). */
  get candle() {
    return this.lighting.candle;
  }
  lightCandle(minutes) {
    this.lighting.lightCandle(minutes);
    this.ui.syncLight(this.lighting);
  }

  /** Debug/testing: step the simulation by `sec` seconds without waiting for frames. */
  advance(sec, step = 1 / 60) {
    const n = Math.max(1, Math.round(sec / step));
    this.stepping = true; // (work that is spread over frames is done at once)
    for (let i = 0; i < n; i++) {
      const dt = sec / n;
      this.clock += dt;
      this.shelf.update(dt);
      this.reader.update(dt, this.clock);
      this.lighting.update(dt);
      this.palette.update(dt, this.lighting.evening);
    }
    this.stepping = false;
    this.invalidate();
  }

  // ================================================================= loop
  /** Something happened: frames follow one another again, from the very next one on. */
  wake() {
    this.movedAt = performance.now();
    if (!this.nap) return;
    clearTimeout(this.nap);
    this.nap = 0;
    requestAnimationFrame((t) => this.frame(t));
  }

  frame(tms) {
    // the next one: right after this while anything moves or is lit; once all has been still for a second, only a few times
    // a second. (A page being read needs no more, and over a long sitting the battery does.) Whatever happens wakes it.
    if (tms - this.movedAt < 1000) requestAnimationFrame((t) => this.frame(t));
    else
      this.nap = setTimeout(() => {
        this.nap = 0;
        requestAnimationFrame((t) => this.frame(t));
      }, 120);
    if (document.hidden) return;
    const t = tms / 1000;
    const gap = t - this.lastT;
    const dt = Math.min(0.05, Math.max(0, gap)) * this.timeScale;
    this.lastT = t;
    if (this.lightOnly && gap < 1) this.strain += ((gap > 0.025 ? 1 : 0) - this.strain) * 0.08;
    this.lightOnly = false;
    if (this.strain > 0.5) this.lightRate = 15; // (this device can't draw them faster without working hard all the time)
    this.clock += dt;

    let busy = false;
    if (this.shelf.update(dt)) busy = true;
    if (this.reader.update(dt, this.clock)) busy = true;
    if (this.magnifier.enabled && this.magnifier.update(dt)) busy = true;
    const lightFps = this.lighting.update(dt);
    if (this.palette.update(dt, this.lighting.evening)) busy = true;
    if (this.lighting.candleLit && t - (this.lightUiT || 0) > 0.5) {
      this.lightUiT = t;
      this.ui.syncLight(this.lighting);
    }

    // pending open once the shelf has settled
    // (study: one asked for while another lay open, { id, page }, waits for that to be put away: onReaderClosed)
    if (this.pending && this.pending.id && !('page' in this.pending) && !this.reader.isOpen) {
      const e = this.shelf.entries[this.shelf.selected];
      const to = this.shelf.entries[Math.round(this.shelf.pTarget)];
      // (study: another book was picked meanwhile. This one is not wanted any more, and must not open whenever it comes to the front)
      if (to && to.meta.id !== this.pending.id) this.pending = null;
      else if (e && e.meta.id === this.pending.id && Math.abs(this.shelf.p - this.shelf.selected) < 0.02 && Math.abs(e.yaw) < 0.04) {
        const at = this.pending.at ?? null;
        this.pending = null;
        this.reader.open(e, { at });
      }
    }

    if (this.titles.update(dt, this.shelf.p)) busy = true;
    if (this.peek) this.placePeek();

    // camera: zoom/pan while reading
    const cam = this.camera;
    const z = this.reader.isOpen ? this.reader.zoom : 1;
    const px = this.reader.isOpen ? this.reader.pan.x : 0;
    const py = this.reader.isOpen ? this.reader.pan.y : 0;
    if (cam.zoom !== z || cam.position.x !== this.cameraBase.x + px || cam.position.y !== this.cameraBase.y + py) {
      cam.zoom = z;
      cam.position.set(this.cameraBase.x + px, this.cameraBase.y + py, this.cameraBase.z);
      cam.updateProjectionMatrix();
      this.stage.stale = true;
      busy = true;
    }
    if (busy) this.dirty = Math.max(this.dirty, 2);
    // study: nothing is drawn behind the review layer (ui-review.js sets and clears this); all that is above has run.
    // The loop rests meanwhile, and a frame counts for a twentieth of a second at the most: the candle gets the rest.
    if (this.paused) {
      const { candle } = this.lighting.sources;
      if (candle && candle.isBurning) candle.elapsed += Math.min(1, Math.max(0, gap - dt)) * this.timeScale;
      return;
    }
    if (busy || lightFps || this.dirty > 0) this.movedAt = tms;
    // a light alone needs only the frames it asks for (flames, leaves and rain 30 a second, or 15 where that is
    // hard work, a lamp none): kinder to the battery during a long sitting
    if (lightFps && !busy && this.dirty === 0 && t - (this.lastRenderT || 0) >= 1 / (lightFps + 1)) {
      this.dirty = 1;
      this.lightOnly = true;
    }
    if (this.dirty > 0) {
      this.lastRenderT = t;
      this.dirty--;
      this.draw();
    }
  }

  /** What there is to see, onto the canvas. */
  draw() {
    const cam = this.camera;
    this.lighting.beforeRender(this.renderer);
    this.lamps.update();
    this.reader.beforeRender(this.renderer, cam);
    this.stage.render(this.renderer, cam);
    // The page's background is drawn here too, so that every pixel leaves this canvas finished. (A clear canvas over the
    // page would have to ask the browser to add light to it, and not every browser does: some cut it off.)
    this.renderer.setClearColor(this.palette.bg, 1);
    this.renderer.render(this.scene, cam);
    this.renderer.setClearColor(0x000000, 0);
    if (this.magnifier.enabled && this.reader.isOpen) this.magnifier.render(this.renderer, this.scene, cam, this.stage.uniforms.under.value, this.reader.model.group.position.z);
  }
}

const app = new App();
window.folio = app;
app.init().catch((err) => {
  console.error(err);
  document.body.insertAdjacentHTML('beforeend', `<p style="position:fixed;left:16px;bottom:60px;font:12px monospace">Could not start: ${esc(err.message || err)}</p>`);
});

// Offline support. Service workers need a secure context (https:// or localhost); add ?dev to the URL
// while editing the app so a cached copy never shadows your changes.
if ('serviceWorker' in navigator && window.isSecureContext) {
  if (!new URLSearchParams(location.search).has('dev')) navigator.serviceWorker.register('sw.js').catch(() => {});
  else
    // ?dev: let go of a worker registered on an earlier visit, so its cache can't serve old files
    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => regs.forEach((r) => r.unregister()))
      .catch(() => {});
}
