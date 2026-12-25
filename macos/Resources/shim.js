// Folio for macOS: the page's side of the app. WebKit runs this in the page before any of the page's own scripts
// (a WKUserScript: document start, main frame, the page's world), on every load.
//
// It gives the page  window.folioNative  (see macos/README.md), and makes the web app at home in a window of its
// own: the page runs on behind the title bar and keeps its own bar clear of it, a pinch on the trackpad zooms, the
// keys of the menu bar and of the system go where they belong, and files opened from the Finder go through the page's
// own import and are shown.
(() => {
  'use strict';
  if (window.folioNative) return;
  const cfg = window.__folioNativeConfig || {};
  try {
    delete window.__folioNativeConfig;
  } catch (_) {}
  const port = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.folio;
  if (!port) return;

  /** Ask the app; the answer comes as a promise. */
  const ask = (op, body) => port.postMessage(Object.assign({ op }, body));
  /** Tell the app; no answer is waited for. */
  const tell = (op, body) => {
    try {
      ask(op, body).catch(() => {});
    } catch (_) {}
  };

  // ------------------------------------------------------------------ under the title bar
  // The page fills the whole window, the title bar's strip included: the wall and its light run on behind the
  // three buttons. The page already knows how to keep its own bar clear of something at the top of the screen (a
  // tablet's status bar: css/app.css, --t, from env(safe-area-inset-top)); here that inset is the title bar's
  // height, which the app says (none in full screen).
  let topInset = null;
  const setTopInset = (px, again) => {
    const v = Math.max(0, Number(px) || 0);
    if (v === topInset) return;
    topInset = v;
    document.documentElement.style.setProperty('--t', `${v}px`);
    // (what the page measured with the old inset is measured again)
    if (again) window.dispatchEvent(new Event('resize'));
  };
  setTopInset(cfg.topInset, false);

  // ------------------------------------------------------------------ what a page in an app does not need
  // Ways onto the network that are not loads of an address, so that the app's rule against those does not cover
  // them. The app has switched them off in WebKit where WebKit lets it (WebHost.swift: unwantedFeatures); this is
  // for where it does not. (The app does the same in every frame.)
  for (const name of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'RTCDataChannel', 'WebTransport']) {
    try {
      delete window[name];
    } catch (_) {}
  }
  // requestIdleCallback: WebKit has none. Code that calls it would stop with an error; here it gets its turn after
  // the current one, with up to 50 ms it may say it has left. (The page's workers have none either way.)
  if (typeof window.requestIdleCallback !== 'function') {
    const waiting = new Map();
    let last = 0;
    window.requestIdleCallback = (fn, options) => {
      const id = ++last;
      const asked = performance.now();
      const limit = options && Number(options.timeout) > 0 ? Number(options.timeout) : 0;
      waiting.set(
        id,
        setTimeout(() => {
          waiting.delete(id);
          const began = performance.now();
          fn({ didTimeout: limit > 0 && began - asked >= limit, timeRemaining: () => Math.max(0, 50 - (performance.now() - began)) });
        }, 1),
      );
      return id;
    };
    window.cancelIdleCallback = (id) => {
      clearTimeout(waiting.get(id));
      waiting.delete(id);
    };
  }

  // ------------------------------------------------------------------ words for the log
  const show = (v) => {
    try {
      if (typeof v === 'string') return v;
      if (v instanceof Error) return `${v.name}: ${v.message}${v.stack ? '\n' + String(v.stack).split('\n').slice(0, 12).map((l) => '    at ' + l).join('\n') : ''}`;
      if (v === undefined) return 'undefined';
      if (typeof v === 'function') return `[function ${v.name || 'anonymous'}]`;
      if (typeof v === 'symbol' || typeof v === 'bigint') return String(v);
      if (v instanceof Element) return `<${v.tagName.toLowerCase()}${v.id ? '#' + v.id : ''}>`;
      if (v && typeof v === 'object') {
        if (ArrayBuffer.isView(v) || v instanceof ArrayBuffer) return `[${v.constructor.name} ${v.byteLength} bytes]`;
        if (v instanceof Blob) return `[${v.constructor.name} ${v.size} bytes${v.name ? ' ' + v.name : ''}]`;
        const seen = new Set();
        const s = JSON.stringify(v, (k, x) => {
          if (x && typeof x === 'object') {
            if (seen.has(x)) return '[…]';
            seen.add(x);
            if (ArrayBuffer.isView(x)) return `[${x.constructor.name} ${x.byteLength} bytes]`;
          }
          if (typeof x === 'bigint') return String(x);
          return x;
        });
        return s === undefined ? String(v) : s.length > 4000 ? s.slice(0, 4000) + '…' : s;
      }
      return String(v);
    } catch (_) {
      return Object.prototype.toString.call(v);
    }
  };
  const line = (args) => {
    const s = args.map(show).join(' ');
    return s.length > 12000 ? s.slice(0, 12000) + '…' : s;
  };

  // ------------------------------------------------------------------ the console, to the app's stdout
  // (--verbose, and every test: "[js] error: …")
  if (cfg.forwardConsole) {
    for (const level of ['log', 'info', 'warn', 'error', 'debug']) {
      const original = console[level];
      console[level] = function (...args) {
        tell('console', { level, text: line(args) });
        return original.apply(this, args);
      };
    }
    window.addEventListener(
      'error',
      (e) => {
        if (e instanceof ErrorEvent) {
          const at = e.filename ? ` (${String(e.filename).replace('folio://app/', '')}:${e.lineno}:${e.colno})` : '';
          const stack = e.error && e.error.stack ? '\n' + String(e.error.stack).split('\n').slice(0, 12).map((l) => '    at ' + l).join('\n') : '';
          tell('console', { level: 'uncaught', text: `${e.message}${at}${stack}` });
        } else if (e.target && e.target !== window) {
          const t = e.target;
          tell('console', { level: 'error', text: `could not load <${String(t.tagName || '?').toLowerCase()}> ${t.src || t.href || ''}` });
        }
      },
      true,
    );
    window.addEventListener('unhandledrejection', (e) => tell('console', { level: 'unhandledrejection', text: show(e.reason) }));
  }

  // ------------------------------------------------------------------ files, from the page to the app
  // A Blob goes over in pieces, each the body of a POST to folio://app/__native/upload/<id>; the app writes them to
  // one file and is then told by a message what to do with it. Nothing is turned into text on the way, and no
  // more than one piece is in flight at a time, so a file of several hundred megabytes passes as it is.
  //   'buffer'  each piece is posted as an ArrayBuffer
  //   'blob'    … as a Blob (a slice: no bytes copied in the page). WebKit does not hand a Blob's bytes to an app
  //             today (macOS 26: the request arrives with no body), so this is only tried should the first fail
  //   'base64'  … as text in a message, should no body arrive at all
  // The first upload finds out which one works here (the app answers with how many bytes arrived).
  const PIECE = 8 << 20;
  let mode = 'buffer';
  const newId = () => (crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join(''));
  const base64 = (blob) =>
    new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result).slice(String(r.result).indexOf(',') + 1));
      r.onerror = () => reject(r.error || new Error('could not read the file'));
      r.readAsDataURL(blob);
    });

  /** One piece → how many bytes the app has of the file now; null: this way does not work here. */
  const sendPiece = async (id, piece, how) => {
    if (how === 'base64') {
      const total = await ask('uploadChunk', { upload: id, data: await base64(piece) });
      return typeof total === 'number' ? total : null;
    }
    const body = how === 'blob' ? piece : await piece.arrayBuffer(); // (should it not be readable, that is no fault of this way of sending it)
    let answer;
    try {
      const r = await fetch(`folio://app/__native/upload/${id}`, { method: 'POST', body });
      if (!r.ok) return null;
      answer = await r.json();
    } catch (_) {
      return null;
    }
    return answer && answer.ok && answer.received === piece.size ? answer.total : null;
  };

  /** A piece is with the app in a few thousandths of a second. Should the answer never come (WebKit's networking process,
   *  which the pieces go through, has ended just then), that is said after a while, and not waited for for ever: a backup
   *  is made anew then (js/main.js, backUp). */
  const inTime = (piece) => {
    let late;
    const limit = new Promise((_, no) => {
      late = setTimeout(() => no(new DOMException('the file did not reach the app', 'NotReadableError')), 15000);
    });
    return Promise.race([piece, limit]).finally(() => clearTimeout(late));
  };
  /** → the id under which the app holds the file. */
  const upload = async (blob) => {
    const ways = ['buffer', 'blob', 'base64'];
    for (let w = ways.indexOf(mode); w < ways.length; w++) {
      const how = ways[w];
      const id = newId();
      const step = how === 'base64' ? 3 << 20 : PIECE;
      const { size } = blob;
      let total = 0;
      let at = 0;
      let ok = true;
      try {
        do {
          const want = Math.min(step, size - at);
          const piece = blob.slice(at, at + want);
          // (WebKit keeps the files a page holds in its networking process. Should that have ended they are lost:
          // they still say how large they are, and there is nothing in them)
          if (piece.size !== want) throw new DOMException('the file can no longer be read', 'NotReadableError');
          total = await inTime(sendPiece(id, piece, how));
          if (total === null) ok = false;
          else at += want;
        } while (ok && at < size);
      } catch (err) {
        tell('discardUpload', { upload: id });
        throw err;
      }
      if (ok && total === size) {
        mode = how;
        return id;
      }
      tell('discardUpload', { upload: id });
    }
    throw new Error('the file could not be handed to the app');
  };

  const asBlob = (x) => (x instanceof Blob ? x : new Blob([x]));
  const withFile = async (op, data, more) => {
    const blob = asBlob(data);
    const id = await upload(blob);
    return ask(op, Object.assign({ upload: id, size: blob.size }, more));
  };
  const why = (err) => String((err && err.message) || err);

  // ------------------------------------------------------------------ window.folioNative
  const native = {
    isApp: true,
    platform: 'mac',
    version: String(cfg.version || ''),
    build: String(cfg.build || ''),

    /** A save panel, then the file written where it says. → { saved: true, path } | { saved: false } (cancelled) |
     *  { saved: false, error, name } (name: of the kind of error; 'NotReadableError': the file itself could not be read). */
    async saveFile(blob, suggestedName) {
      try {
        const r = await withFile('saveFile', blob, { name: String(suggestedName || (blob && blob.name) || 'Untitled') });
        return r && r.saved ? { saved: true, path: r.path } : { saved: false };
      } catch (err) {
        console.warn('folioNative.saveFile:', why(err));
        return { saved: false, error: why(err), name: (err && err.name) || 'Error' };
      }
    },

    /** The file itself onto the clipboard (paste it into Mail, Messages, the Finder, a chat). → true | false. */
    async copyFile(blob, name) {
      try {
        return (await withFile('copyFile', blob, { name: String(name || (blob && blob.name) || 'File') })) === true;
      } catch (err) {
        console.warn('folioNative.copyFile:', why(err));
        return false;
      }
    },

    /** A picture onto the clipboard, as PNG and TIFF. → true | false. */
    async copyImage(blob) {
      try {
        return (await withFile('copyImage', blob)) === true;
      } catch (err) {
        console.warn('folioNative.copyImage:', why(err));
        return false;
      }
    },

    /** Text onto the clipboard; needs no click or key press to be allowed. → true | false. */
    async copyText(text) {
      try {
        return (await ask('copyText', { text: String(text) })) === true;
      } catch (err) {
        console.warn('folioNative.copyText:', why(err));
        return false;
      }
    },

    /** The little red label on the Dock icon ("3"); null or '' takes it away. → true. */
    async setBadge(text) {
      try {
        return (await ask('setBadge', { text: text === null || text === undefined ? null : String(text) })) === true;
      } catch (_) {
        return false;
      }
    },

    /** A line on the app's stdout ("[page] …"). */
    log(...args) {
      tell('log', { text: line(args) });
    },
  };
  Object.defineProperty(window, 'folioNative', { value: Object.freeze(native), enumerable: true });

  // navigator.clipboard.writeText and .write (the page's "Copy") go the same way: they then need no fresh click
  // either. .write takes this way for a picture (image/png) or plain text; anything else is left to WebKit.
  try {
    const refuse = (what) => {
      throw new DOMException(`The ${what} could not be copied`, 'NotAllowedError');
    };
    const writeText = (text) => ask('copyText', { text: String(text) }).then((ok) => ok === true || refuse('text'));
    if (window.Clipboard && Clipboard.prototype.writeText) {
      Clipboard.prototype.writeText = (text) => writeText(text).then(() => undefined);
      const write = Clipboard.prototype.write;
      Clipboard.prototype.write = async function (items) {
        const item = items && items[0];
        const types = item && item.types ? [...item.types] : [];
        if (types.includes('image/png')) return (await native.copyImage(await item.getType('image/png'))) ? undefined : refuse('picture');
        if (types.includes('text/plain')) return void (await writeText(await (await item.getType('text/plain')).text()));
        if (cfg.test) return refuse('thing'); // (a test stays off the real clipboard)
        return write.call(this, items);
      };
      if (cfg.test) {
        Clipboard.prototype.readText = () => ask('testPasteboardText');
        Clipboard.prototype.read = () => Promise.reject(new DOMException('A test does not read the clipboard', 'NotAllowedError'));
      }
    } else if (!navigator.clipboard) {
      Object.defineProperty(Navigator.prototype, 'clipboard', { get: () => ({ writeText: (text) => writeText(text).then(() => undefined) }), configurable: true });
    }
  } catch (_) {}

  // A test never touches the real clipboard, which is the person's at the computer. What goes through the lines
  // above lands on a pasteboard of the test's own; WebKit's own Copy, Cut and Paste (Command-C, -X, -V on a
  // selection, document.execCommand) know only the real one, so in a test they do nothing. The page's own key
  // handlers still see the keys.
  if (cfg.test) {
    window.addEventListener(
      'keydown',
      (e) => {
        if (!e.metaKey || e.ctrlKey || e.altKey) return;
        const k = String(e.key || '').toLowerCase();
        if (k === 'c' || k === 'x' || k === 'v') e.preventDefault();
      },
      true,
    );
    try {
      const exec = Document.prototype.execCommand;
      Document.prototype.execCommand = function (name, ...rest) {
        return /^(copy|cut|paste)$/i.test(String(name)) ? false : exec.call(this, name, ...rest);
      };
    } catch (_) {}
  }

  // No service worker here: the files are in the app, and WebKit gives a page with an address of its own none.
  try {
    if ('serviceWorker' in Navigator.prototype) delete Navigator.prototype.serviceWorker;
  } catch (_) {}

  // ------------------------------------------------------------------ the app in the page, once it is up
  const isUp = () => {
    const f = window.folio;
    return !!(f && f.shelf && f.reader && f.lastRenderT > 0);
  };
  /** The page's app (js/main.js: window.folio), once the library is loaded and the first frame is drawn. */
  const up = new Promise((resolve) => {
    const look = () => {
      if (!isUp()) return;
      clearInterval(timer);
      resolve(window.folio);
    };
    const timer = setInterval(look, 30);
  });
  up.then(() => tell('ready'));
  // The library is to be kept for good. What threatens one in a web view is WebKit's tracking prevention, and the
  // app has switched that off (Paths.swift: keepForGood); with it off WebKit answers "no" here, which changes
  // nothing. Where it cannot be switched off, the app's mark on this page makes the answer "yes", from the first
  // time it is asked once something is stored: now, the library's database being open (Paths.swift: persist).
  up.then(() => {
    try {
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    } catch (_) {}
  });

  // ------------------------------------------------------------------ the window takes the page's colour
  // The page keeps <meta name="theme-color"> at its background's colour (js/palette.js) and its theme in
  // body[data-theme]. The app paints the window, and with it the title bar, the same.
  const hex = (css) => {
    const s = String(css || '').trim();
    if (/^#[0-9a-f]{6}$/i.test(s)) return s.toLowerCase();
    try {
      const c = document.createElement('canvas').getContext('2d');
      c.fillStyle = '#000';
      c.fillStyle = s;
      return /^#[0-9a-f]{6}$/i.test(c.fillStyle) ? c.fillStyle : '';
    } catch (_) {
      return '';
    }
  };
  // Until the page has drawn, it shows the colour it had last time rather than the one in its style sheet.
  if (cfg.lastColor) document.documentElement.style.setProperty('--bg', cfg.lastColor);
  let told = '';
  const colour = () => {
    const meta = document.querySelector('meta[name="theme-color"]');
    const body = document.body;
    const color = hex(meta && meta.content);
    if (!color || !body) return;
    const theme = body.dataset.theme || null;
    const night = 'night' in body.dataset;
    const now = `${color}|${theme}|${night}`;
    if (now === told) return;
    told = now;
    document.documentElement.style.setProperty('--bg', color); // (what shows behind the page when the window is pulled larger)
    tell('theme', { color, theme, night });
  };
  const watching = new Set();
  const watch = () => {
    const meta = document.querySelector('meta[name="theme-color"]');
    for (const [node, names] of [
      [meta, ['content']],
      [document.body, ['data-theme', 'data-night']],
    ]) {
      if (!node || watching.has(node)) continue;
      watching.add(node);
      new MutationObserver(colour).observe(node, { attributes: true, attributeFilter: names });
    }
    return !!(meta && document.body);
  };
  if (!watch()) {
    const whole = new MutationObserver(() => watch() && whole.disconnect());
    whole.observe(document.documentElement, { childList: true, subtree: true });
    document.addEventListener('DOMContentLoaded', () => {
      watch();
      whole.disconnect();
    });
  }
  up.then(colour); // (… and from the first frame on: only then is the colour the page's own)

  // ------------------------------------------------------------------ keys that are not the page's
  // WebKit shows the page every key first and gives the menu bar and the system only what the page leaves. The
  // page takes single letters, the arrows, Space and Return for its own shortcuts without looking which modifier
  // keys are held (m: the magnifier, r, h, …), and Control with a letter where a Mac has Command. So the page is
  // not shown:
  //   the keys of the app's menu bar that it has no use for (Command-Q, W, H, M, R, comma; Option-Command-H);
  //     Command-O, F, Z, Y, G and C stay the page's;
  //   anything with Control and Command (Enter Full Screen, the system's Emoji & Symbols, Look Up);
  //   anything with Control alone outside a text field: on a Mac those are the system's (with the Globe key,
  //     Control-F fills the screen with the window and Control-arrows tile it; Control-arrows move between
  //     desktops). The Control key itself is shown: with the wheel it zooms, and the page keeps track of it.
  // A key not shown is not used up: WebKit passes it on to the menu bar and the system.
  const MODIFIER_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta', 'CapsLock', 'Fn', 'FnLock', 'Hyper', 'Super']);
  const inTextField = (t) => t instanceof Element && !!t.closest('input, textarea, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]');
  const notThePages = (e) => {
    const k = String(e.key || '').toLowerCase();
    if (e.metaKey) {
      if (e.ctrlKey) return !MODIFIER_KEYS.has(e.key);
      if (e.altKey) return !e.shiftKey && e.code === 'KeyH'; // Hide Others
      if (e.shiftKey) return false;
      return k === 'q' || k === 'w' || k === 'h' || k === 'm' || k === 'r' || k === ','; // Quit, Close, Hide, Minimize, Reload, Settings
    }
    if (e.ctrlKey) return !MODIFIER_KEYS.has(e.key) && !inTextField(e.target);
    return false;
  };
  window.addEventListener(
    'keydown',
    (e) => {
      if (notThePages(e)) e.stopImmediatePropagation();
    },
    true,
  );

  // (Tab goes to every button here: the app sets that; in a browser on a Mac it stops only at text fields. That Space
  // and Return then press the button that has the focus is the page's own doing: js/main.js, onKey.)

  // ------------------------------------------------------------------ links out into the world
  // A link to a web or mail address goes to the browser or the mail program, if a person clicked it. The click is
  // taken here, before WebKit begins a navigation (which the app would refuse, but not before WebKit had already
  // connected to the link's host), and the app is asked to hand the address on. A click made by script
  // (a.click()) goes nowhere.
  const leavesTheApp = (e) => {
    const t = e.target;
    const a = t instanceof Element ? t.closest('a[href], area[href]') : null;
    if (!a || typeof a.href !== 'string') return null;
    return /^(https?|mailto):/i.test(a.href) ? a.href : null;
  };
  for (const kind of ['click', 'auxclick']) {
    window.addEventListener(
      kind,
      (e) => {
        const url = leavesTheApp(e);
        if (!url) return;
        e.preventDefault();
        if (e.isTrusted && (kind === 'click' || e.button === 1)) tell('openExternal', { url });
      },
      true,
    );
  }

  // ------------------------------------------------------------------ a pinch on the trackpad
  // The page zooms on "wheel with Ctrl", which is how Chrome and Firefox report a pinch (js/gestures.js: wheel,
  // wheelZoom). WebKit reports it as gesturestart / gesturechange / gestureend with the scale so far, and on the
  // macOS this was written on (26), also sends the wheel event with Ctrl itself after every change, so the page
  // zooms with nothing done here. Where a WebKit does not, each change is passed on as the wheel events Chrome
  // would have sent: deltaY = −100 · ln(scale now / scale before), in steps small enough that the page's zoom
  // follows the fingers (it flattens larger ones). To find out which WebKit this is without ever zooming twice,
  // a change is only passed on when the next one comes and WebKit has sent no wheel event of its own in between.
  let pinch = null;
  let webkitDoesIt = false;
  const passOn = (p) => {
    const d = p.owed;
    p.owed = 0;
    if (!d || webkitDoesIt) return;
    const target = document.elementFromPoint(p.x, p.y) || document.body;
    const steps = Math.min(40, Math.ceil(Math.abs(d)));
    for (let i = 0; i < steps; i++) {
      target.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, composed: true, view: window, clientX: p.x, clientY: p.y, deltaX: 0, deltaY: d / steps, deltaMode: 0, ctrlKey: true }));
    }
  };
  window.addEventListener(
    'gesturestart',
    (e) => {
      pinch = { scale: 1, owed: 0, x: e.clientX, y: e.clientY };
    },
    true,
  );
  window.addEventListener(
    'gesturechange',
    (e) => {
      const scale = Number(e.scale);
      if (!pinch || !(scale > 0)) return;
      passOn(pinch); // (the change before this one, which WebKit has had its chance to report)
      const d = -100 * Math.log(scale / pinch.scale);
      pinch.scale = scale;
      pinch.x = e.clientX;
      pinch.y = e.clientY;
      if (Number.isFinite(d)) pinch.owed = d;
    },
    true,
  );
  window.addEventListener(
    'gestureend',
    () => {
      const p = pinch;
      pinch = null;
      if (p) setTimeout(() => passOn(p), 0);
    },
    true,
  );
  window.addEventListener(
    'wheel',
    (e) => {
      if (!pinch || !e.isTrusted || !e.ctrlKey) return;
      webkitDoesIt = true;
      pinch.owed = 0;
    },
    true,
  );

  // ------------------------------------------------------------------ leaving
  /** Wait until what the page has just written is in its databases (IndexedDB): a write that is asked for after
   *  all the others, on every store, is done only when they are. → whether every database answered. */
  const settled = async () => {
    if (!window.indexedDB || !indexedDB.databases) return true;
    let list = [];
    try {
      list = await indexedDB.databases();
    } catch (_) {
      return false;
    }
    const all = await Promise.all(
      list.map(
        ({ name }) =>
          new Promise((resolve) => {
            let req;
            try {
              req = indexedDB.open(name);
            } catch (_) {
              return resolve(false);
            }
            req.onerror = req.onblocked = () => resolve(false);
            req.onupgradeneeded = () => {
              try {
                req.transaction.abort(); // (it was not there after all: nothing is made)
              } catch (_) {}
            };
            req.onsuccess = () => {
              const db = req.result;
              const done = (well) => {
                db.close();
                resolve(well);
              };
              const stores = [...db.objectStoreNames];
              if (!stores.length) return done(true);
              try {
                const tx = db.transaction(stores, 'readwrite');
                tx.oncomplete = () => done(true);
                tx.onabort = tx.onerror = () => done(false);
                tx.objectStore(stores[0]).count();
              } catch (_) {
                done(false);
              }
            };
          }),
      ),
    );
    return all.every(Boolean);
  };
  /** A turn of the event loop. Not a timer: once its window is closed a page counts as hidden, and WebKit may hold
   *  a hidden page's timers back by up to a second, which is all the app gives a quitting page. (A test's window
   *  never counts as hidden, so this was not measured there: with timers the wait took 27 to 36 ms in tests,
   *  without them 3 to 6 ms.) */
  const turn = () =>
    new Promise((resolve) => {
      const channel = new MessageChannel();
      channel.port1.onmessage = () => {
        channel.port1.close();
        resolve();
      };
      channel.port2.postMessage(0);
    });

  // ------------------------------------------------------------------ files opened with Folio
  const sha1 = async (file) => [...new Uint8Array(await crypto.subtle.digest('SHA-1', await file.arrayBuffer()))].map((b) => b.toString(16).padStart(2, '0')).join('');
  /** The book a file became (or already was) in the library: by what is in it for a text or an EPUB (the page's
   *  own mark, js/textbook.js: printOf), by size and name for a PDF. */
  const bookOf = async (app, file) => {
    let print = null;
    if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') {
      try {
        print = `t${await sha1(file)}:${file.size}`;
      } catch (_) {}
    }
    for (let i = 0; i < 60; i++) {
      const metas = app.metas || [];
      const sized = metas.filter((m) => typeof m.fingerprint === 'string' && !m.fingerprint.startsWith('t') && m.fingerprint.endsWith(`:${file.size}`));
      const hit = (print && metas.find((m) => m.fingerprint === print)) || sized.find((m) => m.fileName === file.name) || (sized.length === 1 ? sized[0] : null);
      if (hit) return hit;
      await new Promise((r) => setTimeout(r, 50)); // (the library's list is a moment behind the import)
    }
    return null;
  };
  /** A file opened with Folio is shown, as a Mac app shows a document it is asked to open: one file lies open
   *  afterwards, whether it was new or in the library already, and whatever lay open before goes back to the
   *  shelf. Of several the last is where the shelf stands; a book that lies open stays open. */
  const showOpened = async (app, files) => {
    const books = files.filter((f) => !/\.zip$/i.test(f.name));
    if (!books.length) return;
    const meta = await bookOf(app, books[books.length - 1]);
    if (!meta) return;
    if (books.length === 1) app.showBook(meta.id);
    else if (!(app.reader && app.reader.isOpen)) app.selectBook(meta.id);
  };

  const internal = {
    up,
    upload,
    settled,
    setTopInset: (px) => setTopInset(px, true),
    get uploadMode() {
      return mode;
    },
    /** A file the app holds out under a one-time address → a File as the page's import wants it. */
    async fileFromItem(item) {
      const r = await fetch(`folio://app/__native/open/${item.token}`);
      if (!r.ok) throw new Error(`could not read ${item.name}`);
      const blob = await r.blob();
      return new File([blob], item.name, { type: item.type || blob.type || '', lastModified: item.lastModified || Date.now() });
    },

    /** Files opened with Folio (Finder, Dock icon, command line): through the page's own import, as if dropped
     *  on it: a folder becomes a shelf (js/main.js: addFiles, addFolder). Then what was opened is shown. */
    async openFiles(items) {
      const app = await up;
      const loose = [];
      const inFolders = [];
      const paths = new Map();
      for (const item of items) {
        let file;
        try {
          file = await internal.fileFromItem(item);
        } catch (err) {
          console.warn(why(err));
          continue;
        }
        if (item.path) {
          paths.set(file, item.path);
          inFolders.push(file);
        } else loose.push(file);
      }
      if (inFolders.length) await app.addFolder(inFolders, (f) => paths.get(f));
      if (loose.length) {
        await app.addFiles(loose);
        try {
          await showOpened(app, loose);
        } catch (err) {
          console.warn(why(err));
        }
      }
      return loose.length + inFolders.length;
    },

    /** Edit > Undo and Redo, chosen with the mouse: the page's own, as by key (js/main.js: onKey). → whether it took it. */
    takeBack(again) {
      const at = document.activeElement || document.body;
      if (at.matches('input, textarea, select, [contenteditable]')) return false;
      return !at.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', metaKey: true, shiftKey: again, bubbles: true, cancelable: true, composed: true, view: window }));
    },

    /** Before the app quits: the page's own save (js/main.js: saveNow, which it also does on "pagehide"), then
     *  wait for the database to have it. The app gives this three seconds at most.
     *  The database is asked three times over: a save that first has to read (and one that reads twice) has only
     *  begun its write when the reading is done, which the wait before it has seen.
     *  → whether the databases had answered in the end. */
    async flush(leaving) {
      const app = window.folio;
      try {
        if (app && typeof app.saveNow === 'function') app.saveNow();
      } catch (err) {
        console.warn('saveNow:', why(err));
      }
      if (leaving) {
        try {
          window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false }));
        } catch (_) {}
        // (a card just made, whose picture is still being drawn: js/ui-cards.js, cardShut. It never rejects)
        if (app && app.ui && app.ui.keeping) await app.ui.keeping;
        // (a text being set in another size: its cards and parts follow once it is written. js/main.js: resetText)
        if (app && app.resetting) {
          await app.resetting.catch(() => {});
          app.saveNow();
        }
      }
      let answered = true;
      for (let i = 0; i < 3; i++) {
        await turn();
        answered = await settled();
      }
      return answered;
    },
  };
  Object.defineProperty(window, '__folioNativeInternal', { value: internal });

  // A file chooser the page opens (its "Add books", "Add a folder", "Bring back a backup"): say which kinds it
  // wants, so that the open panel can dim the others.
  document.addEventListener(
    'click',
    (e) => {
      const t = e.target;
      if (t instanceof HTMLInputElement && t.type === 'file') tell('openPanelHint', { accept: t.accept || '', multiple: !!t.multiple, directory: !!t.webkitdirectory });
    },
    true,
  );
})();
