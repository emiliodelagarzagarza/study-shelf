// Folio for macOS: the test helper `h` a driver script gets (Folio --run-js file.js --out dir; see macos/README.md).
// Only there in test modes. Its native half is macos/Sources/TestDriver.swift.
(() => {
  'use strict';
  if (window.__folioTestHelper) return;
  const port = window.webkit.messageHandlers.folioTest;
  const call = (op, args) => port.postMessage({ op, args: args || {} });
  const internal = () => window.__folioNativeInternal;

  const show = (v) => {
    if (typeof v === 'string') return v;
    if (v instanceof Error) return `${v.name}: ${v.message}`;
    try {
      const s = JSON.stringify(v);
      return s === undefined ? String(v) : s;
    } catch (_) {
      return String(v);
    }
  };
  const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
  const mods = (o) => ({ meta: !!(o && o.meta), ctrl: !!(o && o.ctrl), shift: !!(o && o.shift), alt: !!(o && o.alt) });

  const h = {
    /** --arg key=value on the command line. */
    args: {},
    /** Where things are: out, saved, fixtures, webRoot, profile, dataDirectory, version, build, … */
    env: {},
    /** What h.check has noted. */
    checks: [],

    async __init() {
      h.env = await call('env');
      h.args = h.env.args || {};
      await internal().up;
    },

    // ---------------------------------------------------------------- the basics
    /** A line on stdout: "[test] …". */
    log(...args) {
      call('log', { text: args.map(show).join(' ') }).catch(() => {});
    },

    sleep(ms) {
      return new Promise((r) => setTimeout(r, ms));
    },

    /** Wait n animation frames (the page draws on these). */
    async frames(n = 1) {
      for (let i = 0; i < n; i++) await frame();
    },

    /** Until fn() gives something truthy (it may be async), which is returned. Throws after timeoutMs, naming `label`. */
    async waitFor(fn, timeoutMs = 10000, label = '') {
      const t0 = performance.now();
      let last;
      for (;;) {
        try {
          const v = await fn();
          if (v) return v;
          last = undefined;
        } catch (err) {
          last = err;
        }
        if (performance.now() - t0 > timeoutMs) {
          throw new Error(`timed out after ${timeoutMs} ms waiting for ${label || String(fn).slice(0, 120)}${last ? ` (last error: ${last.message || last})` : ''}`);
        }
        await h.sleep(25);
      }
    },

    /** Note a check: h.check('name', passed, detail). Returns passed. */
    check(name, pass, detail) {
      const entry = { check: String(name), pass: !!pass, detail: detail === undefined ? '' : typeof detail === 'string' ? detail : show(detail) };
      h.checks.push(entry);
      h.log(`${entry.pass ? 'PASS' : 'FAIL'}  ${entry.check}${entry.detail ? ':  ' + entry.detail : ''}`);
      return entry.pass;
    },

    assert(cond, message) {
      if (!cond) throw new Error(message || 'assertion failed');
    },

    // ---------------------------------------------------------------- pictures
    /** A PNG of the page as WebKit paints it, WebGL canvas included → <out>/<name>.png; returns the path.
     *  opts: { scale: 1 } one picture pixel for each CSS pixel (default: as the screen has it, 2 on a Retina display);
     *        { rect: { x, y, width, height } } only that part (CSS pixels). */
    async snap(name, opts) {
      return (await h.look(name, opts)).path;
    },

    /** The same picture, and what a check can know of it without eyes: { path, width, height, colors, brightness,
     *  darkest, lightest }. colors: how many different colours a coarse grid of it has (a blank sheet has 1);
     *  the other three: how light it is on average and at its ends, 0 … 255. */
    async look(name, opts) {
      await h.frames(2);
      return call('snap', Object.assign({ name: String(name) }, opts || {}));
    },

    /** The whole window: the page, which runs on behind the title bar, and over it the three buttons of the
     *  title bar as AppKit draws them → <out>/<name>.png. */
    async windowShot(name) {
      await h.frames(2);
      return (await call('windowShot', { name: String(name) })).path;
    },

    // ---------------------------------------------------------------- books
    /** A file from macos/tests/fixtures/ (or --fixtures DIR), added through the page's own import (folio.addFiles).
     *  Resolves when the book is in the library, with its entry there (folio.metas). */
    async importFixture(fileName) {
      const app = await internal().up;
      const item = await call('fixture', { name: String(fileName) });
      const file = await internal().fileFromItem(item);
      const before = new Set(app.metas.map((m) => m.id));
      await app.addFiles([file]);
      const meta = await h.waitFor(() => app.metas.find((m) => !before.has(m.id) && m.fileName === file.name) || app.metas.find((m) => m.fileName === file.name), 60000, `${fileName} in the library`);
      await h.waitFor(() => !app.importing, 60000, 'the import to finish');
      return JSON.parse(JSON.stringify(meta));
    },

    /** Absolute path of a fixture. */
    fixturePath(fileName) {
      return `${h.env.fixtures}/${fileName}`;
    },

    /** Open a book the way the page does (folio.openBookById) and wait until it lies open and at rest.
     *  book: its entry in folio.metas, its id, or its file name. Without `page` it opens where it was left; with a
     *  page it opens there as "a look elsewhere": the page then keeps the old place as the one to come back to.
     *  → the book's entry (the live one in folio.metas). */
    async openBook(book, page) {
      const app = await internal().up;
      const meta = typeof book === 'string' ? app.metas.find((m) => m.id === book || m.fileName === book) : book;
      if (!meta) throw new Error(`no such book in the library: ${book}`);
      // (a book that is on its way back to the shelf is let arrive first: until then the page opens no other)
      await h.waitFor(() => !app.reader.isOpen || app.reader.phase === 'reading', 15000, 'the book that is closing to be back on the shelf');
      app.openBookById(meta.id, page);
      await h.waitFor(() => app.reader.isOpen && app.reader.phase === 'reading' && app.reader.meta && app.reader.meta.id === meta.id, 30000, `${meta.fileName || meta.id} to be open`);
      await h.atRest();
      return meta;
    },

    /** Wait until no leaf of the open book is in the air. A book opens with its last three leaves still flying in
     *  (0.8 s): until they are down, reader.spreadPages() is short of where the book is going (reader.sTarget). */
    async atRest(timeoutMs = 15000) {
      const r = (await internal().up).reader;
      await h.waitFor(() => !r.isOpen || (r.phase === 'reading' && !(r.flights && r.flights.length) && !r.fan), timeoutMs, 'the open book to come to rest');
      await h.frames(2);
    },

    /** Put the open book back on the shelf, and wait until it is there. */
    async closeBook() {
      const app = await internal().up;
      if (!app.reader.isOpen) return;
      app.reader.close();
      await h.waitFor(() => !app.reader.isOpen, 15000, 'the book to be back on the shelf');
    },

    // ---------------------------------------------------------------- real input
    /** A real key press (NSEvent keyDown and keyUp, through the web view, and the menu bar for Command keys).
     *  key: one character ('a', '/', '+') or ArrowLeft ArrowRight ArrowUp ArrowDown Escape Enter Tab Space Backspace
     *  Delete Home End PageUp PageDown F1…F12.  mods: { meta, ctrl, shift, alt, caps: Caps Lock is on, held: how often
     *  the key comes again while it is held down }. */
    key(key, m) {
      return call('key', Object.assign({ key: String(key), caps: !!(m && m.caps), held: (m && m.held) || 0 }, mods(m)));
    },

    /** Type text, key by key. */
    async type(text) {
      for (const ch of String(text)) await h.key(ch === '\n' ? 'Enter' : ch);
    },

    /** A real mouse event at a point of the page (CSS pixels from its top left): 'down' 'up' 'move' 'drag' 'click'.
     *  opts: { button: 0 left | 2 right, clickCount: 1, meta, ctrl, shift, alt };
     *  pen: 0 to 1: it comes from a tablet's pen that presses so hard, tilt: -1 to 1 (js/main.js, penBy). */
    mouse(type, x, y, opts) {
      const o = opts || {};
      return call('mouse', Object.assign({ type: String(type), x: Number(x), y: Number(y), button: o.button || 0, clickCount: o.clickCount || 1 }, o.pen === undefined ? {} : { pen: o.pen, tilt: o.tilt || 0 }, mods(o)));
    },

    async click(x, y, opts) {
      await h.mouse('move', x, y, opts);
      await h.mouse('down', x, y, opts);
      await h.mouse('up', x, y, opts);
    },

    /** Press at (x1, y1), move to (x2, y2) in `steps` moves, let go. */
    async drag(x1, y1, x2, y2, opts) {
      const o = opts || {};
      const steps = Math.max(1, o.steps || 12);
      await h.mouse('move', x1, y1, o);
      await h.mouse('down', x1, y1, o);
      for (let i = 1; i <= steps; i++) {
        await h.mouse('drag', x1 + ((x2 - x1) * i) / steps, y1 + ((y2 - y1) * i) / steps, o);
        if (o.pause) await h.sleep(o.pause);
      }
      await h.mouse('up', x2, y2, o);
    },

    /** The middle of an element (a selector or the element), for clicking it. */
    center(what) {
      const el = typeof what === 'string' ? document.querySelector(what) : what;
      if (!el) throw new Error(`no element ${what}`);
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, width: r.width, height: r.height };
    },

    /** A real click in the middle of an element. */
    async clickOn(what, opts) {
      const c = h.center(what);
      await h.click(c.x, c.y, opts);
    },

    /** Two fingers pinching on the trackpad at (x, y) until things are `scale` times as large (real magnify events). */
    pinch(x, y, scale, steps = 8) {
      return call('pinch', { x, y, scale, steps });
    },

    /** The scroll wheel, or two fingers on the trackpad, over (x, y): a real scroll event. dx, dy as the page reads
     *  them (deltaX, deltaY: positive is down and to the right), in points.
     *  opts: { lines: true } notches of a mouse wheel instead of points;
     *        { phase: 'began' | 'changed' | 'ended' } two fingers on the trackpad (none: a mouse wheel);
     *        { momentum: 'began' | 'changed' | 'ended' } the gliding on after the fingers have lifted;
     *        { meta, ctrl, shift, alt }. */
    wheel(x, y, dx, dy, opts) {
      const o = opts || {};
      return call('wheel', Object.assign({ x: Number(x), y: Number(y), dx: Number(dx) || 0, dy: Number(dy) || 0, lines: !!o.lines, phase: o.phase || '', momentum: o.momentum || '' }, mods(o)));
    },

    /** Two fingers swiping over (x, y) by (dx, dy) in all, as a trackpad sends it: began, `steps` moves, ended. */
    async swipe(x, y, dx, dy, steps = 6) {
      await h.wheel(x, y, 0, 0, { phase: 'began' });
      for (let i = 0; i < steps; i++) await h.wheel(x, y, dx / steps, dy / steps, { phase: 'changed' });
      await h.wheel(x, y, 0, 0, { phase: 'ended' });
    },

    /** Files or folders dragged in from the Finder and let go over (x, y): absolute paths. */
    drop(paths, x, y) {
      return call('drop', { paths: [].concat(paths), x: x === undefined ? innerWidth / 2 : x, y: y === undefined ? innerHeight / 2 : y });
    },

    // ---------------------------------------------------------------- the app's side
    /** Test-only operations of the app (TestDriver.swift): see the README for the list. */
    native(op, args) {
      return call(String(op), args);
    },

    /** What the page has written to its console since the app started: [{ level, text, t }], level one of log
     *  info warn error debug uncaught unhandledrejection. */
    console() {
      return call('console');
    },

    /** The run ends here and the app leaves as it does for a person: by 'close' (its window is closed, as with the
     *  red button or Command-W), 'terminate' (Quit) or 'signal' (told to stop from outside: kill). The page is asked
     *  to save and waited for, three seconds at most; then files still being saved are waited for.
     *  `value` becomes the run's result (with .quit = { by, savedInMilliseconds, flushed, … }); { ok: false } in it
     *  fails the run. more: { busy: ms }: the page is kept busy that long first; { again: ms }: it is asked for once
     *  more that long after the first time. Never returns. */
    async quit(value, by = 'close', more) {
      await call('quit', Object.assign({ by, value: value === undefined ? null : JSON.parse(JSON.stringify(value)) }, more || {}));
      // (held on to, so that the wait is not taken for one that nothing can end)
      await new Promise((resolve) => (h.__leaving = resolve));
    },

    /** Wait for a file "saved" in this run (a download or folioNative.saveFile) whose name matches; → its path. */
    async savedFile(match, timeoutMs = 30000) {
      const ok = (p) => {
        const name = p.slice(p.lastIndexOf('/') + 1);
        return match instanceof RegExp ? match.test(name) : name === match || name.endsWith(String(match));
      };
      return h.waitFor(async () => (await call('savedFiles')).filter(ok).pop(), timeoutMs, `a saved file matching ${match}`);
    },
  };

  Object.defineProperty(window, '__folioTestHelper', { value: h });
})();
