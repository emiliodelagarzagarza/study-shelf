// Folio for macOS: the self-test.
//
//   Folio --profile NAME --accept-files --selftest DIR      on an empty library: everything (phase "first")
//   Folio --profile NAME --selftest DIR --arg phase=again   the next launch on the same library: is it all still there?
//   Folio --profile NAME --selftest DIR --arg phase=…       one thing each, which ends its launch or needs one of its own:
//         storage      WebKit's process that holds the library's database ends
//         crashes      the page's process ends four times in a row
//         signal       the app is told to stop from outside while the page is busy
//         rule         (with --break-offline-rule once) the rule that keeps the page off the network fails to be made
//         quit-cancel  the app quits while a file is being saved, and the person does not want to wait
//         hang         a file is being saved and the script waits to be killed; then, in the next launch:
//         swept        (--arg part=FILE --arg run=FOLDER) what the killed one left behind is gone
//         never        for a launch in which the page must not come up at all: this fails if it is ever run
//
// macos/tests/run-selftest.sh runs them all, one after the other, and deletes the libraries afterwards.
//
// This file runs inside the page, as the body of an async function, through the scripted driver; `h` is the test
// helper (macos/README.md). Every check is noted with h.check(name, passed, detail). The run fails if one of them
// does. Pictures and saved files land in DIR; DIR/result.json has every check with its detail, and the facts
// found on the way (which WebKit, how much room, how long things took).

const app = window.folio;
const internal = window.__folioNativeInternal;
const phase = h.args.phase || 'first';
const facts = { phase };
const KEEP = 'folio.test.selftest'; // (localStorage; the page's own backup leaves keys named folio.test… out)

const BOOKS = ['fixture-outline.pdf', 'fixture-plain.pdf', 'fixture-book.txt', 'fixture-note.md', 'fixture-drop.txt'];

/** One check. fn gives true/false, or [passed, detail]. A check that throws has failed, and the test goes on. */
const check = async (name, fn) => {
  try {
    const r = await fn();
    if (Array.isArray(r)) return h.check(name, !!r[0], r[1]);
    return h.check(name, !!r);
  } catch (err) {
    return h.check(name, false, 'threw: ' + ((err && err.message) || err));
  }
};
const pad3 = (n) => String(n).padStart(3, '0');
const hex = (buffer) => Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (blob) => hex(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
const meta = (fileName) => app.metas.find((m) => m.fileName === fileName);
const kb = (n) => `${Math.round(n / 1024)} KB`;
const failsToLoad = (p) => p.then(() => false, () => true);
/** Points at the top of the page that lie under the title bar (the page runs on behind it). */
const T = h.env.topInset;
/** A preference that a test writes to see that it is taken away again: named after the test's own library. */
const PLANTED = `FolioSelfTestPlanted.${h.env.profile}`;
const who = () => {
  const a = document.activeElement;
  return a && a !== document.body ? `${a.tagName.toLowerCase()}${a.id ? '#' + a.id : ''}` : 'nothing';
};
const lies = (fileName) => app.reader.isOpen && app.reader.phase === 'reading' && !!app.reader.meta && app.reader.meta.fileName === fileName;
/** Until that book lies open (true), or not within the time (false). */
const liesOpen = (fileName, ms = 20000) => h.waitFor(() => lies(fileName), ms, `${fileName} to lie open`).then(() => true, () => false);
const savedCount = async () => (await h.native('savedFiles')).length;
/** What the page's toast says, each time it changes, until .stop(): '(none)' while there is none. */
const toasts = () => {
  const el = document.getElementById('toast');
  const said = [];
  let last = null;
  const look = () => {
    const now = el && el.classList.contains('on') ? (el.firstElementChild ? el.firstElementChild.textContent : el.textContent) : '(none)';
    if (now !== last) said.push((last = now));
  };
  const timer = setInterval(look, 15);
  return {
    said,
    showing: () => (look(), last),
    stop() {
      look();
      clearInterval(timer);
      return said;
    },
  };
};
/** A megabyte that does not repeat, and its SHA-256. */
const megabyte = async () => {
  const parts = [];
  for (let i = 0; i < 16; i++) parts.push(crypto.getRandomValues(new Uint8Array(65536)));
  const blob = new Blob(parts, { type: 'application/octet-stream' });
  return { blob, sha256: await sha256(blob), size: blob.size };
};
/** A wait that nothing ends: for a script whose launch is ended from outside. (Held on to, so that it is not taken
 *  for a slip.) */
const forGood = () => new Promise((resolve) => (window.__folioSelftestHeld = resolve));

/** The open book has come to rest. */
const still = async () => {
  await h.atRest(12000).catch(() => {});
  await h.sleep(350);
};
const openBook = async (fileName, page) => {
  const m = await h.openBook(fileName, page);
  await h.sleep(350);
  return m;
};
const closeBook = async () => {
  await h.closeBook();
  await h.sleep(500);
};
/** A real key that is to turn the page: pressed, and waited for. → the spread after it. */
const turn = async (key) => {
  const before = JSON.stringify(app.reader.spreadPages());
  await h.key(key);
  await h.waitFor(() => JSON.stringify(app.reader.spreadPages()) !== before, 6000, `${key} to turn the page`);
  await still();
  return app.reader.spreadPages();
};
/** Every page's text of the open book, read. */
const bookText = async () => {
  const t = app.reader.text;
  t.hurry();
  await h.waitFor(() => t.ready, 30000, "the book's text");
  return t.pages;
};
const DELIBERATE = 'made on purpose by the self-test';
/** What the console said while a check made something fail on purpose does not count as the page's own trouble. */
const forgiven = new Set();
const mark = (c) => `${c.t}|${c.level}|${c.text}`;
const onPurpose = async (fn) => {
  const before = (await h.console()).length;
  try {
    return await fn();
  } finally {
    await h.sleep(150);
    for (const c of (await h.console()).slice(before)) forgiven.add(mark(c));
  }
};
const consoleTrouble = async () => (await h.console()).filter((c) => ['error', 'uncaught', 'unhandledrejection'].includes(c.level) && !c.text.includes(DELIBERATE) && !forgiven.has(mark(c)));
/** The mouse goes down on a point of the open page and stays there: the word under it is picked up (js/words.js). */
const holdOn = async (x, y) => {
  const r = app.reader;
  await h.mouse('move', x, y);
  await h.mouse('down', x, y);
  const got = await h.waitFor(() => r.picked, 1200, 'a word to be picked up').then(() => true, () => false);
  await h.mouse('up', x, y);
  await h.sleep(200);
  return got && !!r.picked;
};

// ====================================================================================================== first launch
const first = async () => {
  // ---------------------------------------------------------------- the app around the page
  await check('stealth: no Dock icon, never active, never the key window, all but invisible, deaf to the mouse', async () => {
    const w = await h.native('window');
    facts.window = w;
    if (!h.env.stealth) return [true, 'not applicable: run with --show'];
    return [
      w.accessory && !w.appActive && !w.key && Math.abs(w.alpha - 0.01) < 0.002 && w.ignoresMouseEvents && w.visible,
      `accessory ${w.accessory}, app active ${w.appActive}, key window ${w.key}, alpha ${w.alpha}, ignores mouse ${w.ignoresMouseEvents}, on screen ${w.visible}, level ${w.level}`,
    ];
  });

  await check('window: 1280 x 860 below a title bar that the page runs on behind; at least 900 x 600; no title; no pinch-zoom or swipe-back of its own', async () => {
    const w = facts.window || (await h.native('window'));
    const t = getComputedStyle(document.documentElement).getPropertyValue('--t').trim();
    const bar = document.getElementById('bar');
    const pushed = bar ? parseFloat(getComputedStyle(bar).paddingTop) : NaN;
    facts.topInset = T;
    return [
      T > 0 && w.titleBarHeight === T && w.fullSizeContentView === true && w.content.width === 1280 && w.content.height === 860 + T && innerWidth === 1280 && innerHeight === 860 + T &&
        w.minContentSize.width === 900 && w.minContentSize.height === 600 + T && t === `${T}px` && pushed >= T &&
        w.titlebarAppearsTransparent && w.titleHidden && !w.allowsMagnification && !w.allowsBackForwardNavigationGestures && !w.fullScreen,
      `title bar ${T} pt; the page fills the window, ${innerWidth} x ${innerHeight}, and keeps its own bar clear of the title bar (--t is ${t}, the bar begins ${pushed} px down); min ${w.minContentSize.width} x ${w.minContentSize.height}; inspectable ${w.inspectable}`,
    ];
  });
  await check('window: the strip beside the three buttons is the title bar\'s (a press there moves the window, a double click does what the Mac is set to); below it the page begins', async () => {
    const strip = await h.native('hitTest', { x: 640, y: T / 2 });
    const edge = await h.native('hitTest', { x: 640, y: T - 1 });
    const button = await h.native('hitTest', { x: 20, y: T / 2 });
    const below = await h.native('hitTest', { x: 640, y: T + 1 });
    const seen = [];
    const note = (e) => seen.push(e.type);
    for (const t of ['pointerdown', 'mousedown', 'click']) window.addEventListener(t, note, true);
    // (a press the script makes for the page is not delivered there; one handed to the window goes to the strip)
    const refused = await h.native('mouse', { type: 'down', x: 640, y: T / 2 });
    const one = await h.native('pressWindow', { x: 640, y: T / 2, clickCount: 1 });
    const two = await h.native('pressWindow', { x: 640, y: T / 2, clickCount: 2 });
    await h.sleep(150);
    for (const t of ['pointerdown', 'mousedown', 'click']) window.removeEventListener(t, note, true);
    const now = (await h.native('window')).frame;
    const was = (facts.window || {}).frame || now;
    const still = ['x', 'y', 'width', 'height'].every((k) => now[k] === was[k]);
    facts.titleStrip = { strip: strip.chain, button: button.view, below: below.view, presses: two.strip };
    return [
      strip.page === false && edge.page === false && !/WebView/.test(strip.view) && /Widget|Button/.test(button.view) && below.page === true && /FolioWebView/.test(below.view) &&
        refused.delivered === false && one.strip.join() === 'move' && two.strip.length === 2 && /^double click: /.test(two.strip[1]) && !seen.length && still,
      `in the strip AppKit finds ${strip.view} (not the page), on the red button ${button.view}, one point below the strip ${below.view}; a press in the strip: "${one.strip[0]}", a double click: "${two.strip[1]}" (in a test only noted: the window stood still: ${still}); the page saw ${seen.length} of it`,
    ];
  });

  await check('menus: the menu bar is as specified', async () => {
    const items = await h.native('menuItems');
    facts.menu = items.map((i) => `${i.menu} > ${i.title}${i.key ? ' [' + i.key + ']' : ''}`);
    const want = [
      'Study Shelf > About Study Shelf', 'Study Shelf > Settings… [cmd+,]', 'Study Shelf > Hide Study Shelf [cmd+h]', 'Study Shelf > Hide Others [alt+cmd+h]', 'Study Shelf > Show All', 'Study Shelf > Quit Study Shelf [cmd+q]',
      'File > Add Books… [cmd+o]', 'File > Back Up Library…', 'File > Show Library Snapshots in Finder', 'File > Close Window [cmd+w]',
      'Edit > Undo [cmd+z]', 'Edit > Redo [shift+cmd+z]', 'Edit > Cut [cmd+x]', 'Edit > Copy [cmd+c]', 'Edit > Paste [cmd+v]', 'Edit > Select All [cmd+a]',
      'View > Reload [cmd+r]', 'View > Enter Full Screen [ctrl+cmd+f]', 'Window > Minimize [cmd+m]', 'Window > Zoom',
    ];
    const missing = want.filter((x) => !facts.menu.includes(x));
    // (in a test nothing may bring a panel of the system onto the person's screen: the two commands macOS adds to
    // every Edit menu for that are not there)
    const panels = facts.menu.filter((x) => /Emoji|Dictation/i.test(x));
    return [!missing.length && (!h.env.stealth || !panels.length), missing.length ? 'missing: ' + missing.join('; ') : `${facts.menu.length} commands${panels.length ? '; of the system: ' + panels.join('; ') : '; none that opens a panel of the system'}`];
  });

  // ---------------------------------------------------------------- what kind of place the page runs in
  await check('env: user agent', async () => {
    facts.userAgent = navigator.userAgent;
    return [/AppleWebKit\/[\d.]+/.test(navigator.userAgent) && navigator.userAgent.includes(`Folio/${h.env.version}`), navigator.userAgent];
  });
  await check('env: folio://app is a secure context with an origin of its own', async () => {
    facts.origin = location.origin;
    return [isSecureContext === true && location.origin === 'folio://app' && location.href === 'folio://app/index.html', `isSecureContext ${isSecureContext}, origin ${location.origin}`];
  });
  await check('env: crypto.subtle', async () => {
    const got = hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('abc')));
    return [got === 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad', 'SHA-256("abc") is right'];
  });
  await check('env: IndexedDB stores and returns a Blob', async () => {
    const name = 'folio-selftest-scratch';
    const open = () =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open(name, 1);
        req.onupgradeneeded = () => req.result.createObjectStore('things');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    const done = (tx) => new Promise((resolve, reject) => ((tx.oncomplete = resolve), (tx.onerror = tx.onabort = () => reject(tx.error))));
    const bytes = crypto.getRandomValues(new Uint8Array(50000));
    let db = await open();
    let tx = db.transaction('things', 'readwrite');
    tx.objectStore('things').put({ blob: new Blob([bytes], { type: 'application/pdf' }), n: 7 }, 'one');
    await done(tx);
    db.close();
    db = await open();
    tx = db.transaction('things', 'readonly');
    const got = await new Promise((resolve, reject) => {
      const req = tx.objectStore('things').get('one');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    const same = got && got.n === 7 && got.blob instanceof Blob && (await sha256(got.blob)) === (await sha256(new Blob([bytes])));
    await new Promise((resolve) => {
      const req = indexedDB.deleteDatabase(name);
      req.onsuccess = req.onerror = req.onblocked = resolve;
    });
    const names = (await indexedDB.databases()).map((d) => d.name);
    facts.databases = names;
    return [same && !names.includes(name), `a 50 KB Blob came back the same; databases here: ${names.join(', ')}`];
  });
  await check('env: navigator.storage (persist, estimate)', async () => {
    const persist = await navigator.storage.persist();
    const persisted = await navigator.storage.persisted();
    const estimate = await navigator.storage.estimate();
    facts.storage = { persist, persisted, quota: estimate.quota, usage: estimate.usage };
    return [estimate.quota > 1e9, `persist() gave ${persist}, persisted() ${persisted}, quota ${(estimate.quota / 1e9).toFixed(1)} GB, in use ${kb(estimate.usage)}`];
  });
  await check('env: tracking prevention is off for this library (it would delete an unused library after seven days of use)', async () => [
    h.env.trackingPreventionOff === true,
    `trackingPreventionOff ${h.env.trackingPreventionOff}`,
  ]);
  await check('env: WebGL2', async () => {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return [false, 'no webgl2 context'];
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    facts.webgl = {
      version: gl.getParameter(gl.VERSION),
      renderer: info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
      vendor: info ? gl.getParameter(info.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR),
      maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE),
    };
    const lose = gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();
    return [true, `${facts.webgl.version}; ${facts.webgl.renderer}; max texture ${facts.webgl.maxTextureSize}`];
  });
  await check('env: the import map resolves a bare module name', async () => {
    const map = document.querySelector('script[type="importmap"]');
    const three = await import('three');
    facts.three = three.REVISION;
    return [!!map && typeof three.WebGLRenderer === 'function', `import('three') gave three.js r${three.REVISION}`];
  });
  await check('env: a module worker starts and imports from folio://app', async () => {
    // (the page's typesetter is one: js/type/worker.js; the text books below go through it)
    const source = "import { clamp } from 'folio://app/js/anim.js'; self.postMessage({ ok: clamp(5, 0, 1) === 1, secure: self.isSecureContext, origin: self.origin });";
    const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    const said = await new Promise((resolve) => {
      const w = new Worker(url, { type: 'module' });
      const end = (v) => {
        w.terminate();
        resolve(v);
      };
      w.onmessage = (e) => end(e.data);
      w.onerror = (e) => end({ ok: false, error: e.message || 'error' });
      setTimeout(() => end({ ok: false, error: 'no answer in 8 s' }), 8000);
    });
    URL.revokeObjectURL(url);
    return [said.ok === true, JSON.stringify(said)];
  });
  await check('env: no WebRTC, no WebTransport, no looking up of hosts a page merely mentions (ways onto the network that are not loads)', async () => {
    const names = ['RTCPeerConnection', 'webkitRTCPeerConnection', 'RTCDataChannel', 'WebTransport'];
    const there = names.filter((n) => typeof window[n] !== 'undefined');
    const features = h.env.features || {};
    const on = Object.keys(features).filter((k) => features[k] !== true);
    facts.featuresOff = features;
    return [!there.length && !on.length && Object.keys(features).length >= 2, `${names.join(', ')}: ${there.length ? 'THERE: ' + there.join(', ') : 'none there'}; switched off in WebKit: ${Object.keys(features).join(', ') || 'nothing'}${on.length ? '; STILL ON: ' + on.join(', ') : ''}`];
  });
  await check('env: requestIdleCallback is there (WebKit has none; the app supplies it)', async () => {
    const t0 = performance.now();
    const got = await new Promise((resolve) => {
      const never = requestIdleCallback(() => resolve({ cancelled: false }));
      cancelIdleCallback(never);
      requestIdleCallback((deadline) => resolve({ cancelled: true, timeRemaining: deadline.timeRemaining(), didTimeout: deadline.didTimeout }), { timeout: 500 });
      setTimeout(() => resolve(null), 3000);
    });
    return [!!got && got.cancelled === true && got.timeRemaining > 0 && got.didTimeout === false, `called after ${Math.round(performance.now() - t0)} ms with ${got ? got.timeRemaining.toFixed(0) : '?'} ms to spend; a cancelled one was not called: ${!!got && got.cancelled}`];
  });
  await check('env: prompt, confirm and alert are answered (in a test without a panel)', async () => {
    // (the page uses none of the three today: here a test gets the default text, yes, and nothing)
    const p = window.prompt('What is your name?', 'the default');
    const c = window.confirm('Really?');
    const a = window.alert('Noted.');
    return [p === 'the default' && c === true && a === undefined, `prompt gave "${p}", confirm ${c}, alert ${a}`];
  });
  // (facts, not checks: what a page in this app cannot ask for, so that new code does not lean on it)
  facts.absent = {
    elementFullscreen: !(document.fullscreenEnabled || document.webkitFullscreenEnabled) || typeof Element.prototype.requestFullscreen !== 'function',
    notification: typeof Notification === 'undefined' ? true : `there, permission "${Notification.permission}"`,
    showSaveFilePicker: typeof window.showSaveFilePicker === 'undefined',
    schedulerPostTask: !(window.scheduler && window.scheduler.postTask),
  };
  await check('env: devicePixelRatio', async () => {
    facts.devicePixelRatio = devicePixelRatio;
    facts.os = h.env.os;
    facts.build = `${h.env.version} (${h.env.build})`;
    return [devicePixelRatio >= 1, `${devicePixelRatio}; ${h.env.os}; Folio ${facts.build}`];
  });
  await check('env: no service worker', async () => [!('serviceWorker' in navigator), 'navigator.serviceWorker is absent']);
  await check('env: window.folioNative', async () => {
    const n = window.folioNative;
    const fns = ['saveFile', 'copyFile', 'copyImage', 'copyText', 'setBadge', 'log'];
    const missing = fns.filter((f) => typeof (n && n[f]) !== 'function');
    return [!!n && n.isApp === true && n.platform === 'mac' && n.version === h.env.version && !missing.length && Object.isFrozen(n), `isApp ${n && n.isApp}, platform ${n && n.platform}, version ${n && n.version}, build ${n && n.build}${missing.length ? ', missing ' + missing : ''}`];
  });

  // ---------------------------------------------------------------- the page at start
  await check('page: window.folio is up, on an empty library', async () => [!!app && !!app.shelf && !!app.reader && app.metas.length === 0 && !document.hidden && document.hasFocus(), `${app.metas.length} books, document.hidden ${document.hidden}, hasFocus ${document.hasFocus()}`]);
  await check('page: started without console errors', async () => {
    const bad = await consoleTrouble();
    return [!bad.length, bad.length ? bad.map((c) => `${c.level}: ${c.text}`).join(' | ').slice(0, 600) : `${(await h.console()).length} console lines, none an error`];
  });
  await check('page: the console is listened to (an error, an uncaught error and an unhandled rejection made on purpose are all noted)', async () => {
    const mark = `${DELIBERATE}: ${Math.random().toString(36).slice(2)}`;
    console.error(mark);
    setTimeout(() => {
      throw new Error(mark);
    }, 0);
    Promise.reject(new Error(mark));
    const mine = await h.waitFor(async () => {
      const all = (await h.console()).filter((c) => c.text.includes(mark));
      return ['error', 'uncaught', 'unhandledrejection'].every((level) => all.some((c) => c.level === level)) && all;
    }, 5000, 'the three to be noted');
    return [(await consoleTrouble()).length === 0, `noted as ${mine.map((c) => c.level).join(', ')}; they do not count as the page's own`];
  });
  await check('page: frames are drawn (the window counts as visible to WebKit)', async () => {
    let n = 0;
    const t0 = performance.now();
    while (performance.now() - t0 < 500) {
      await h.frames(1);
      n++;
    }
    facts.framesPerSecond = n * 2;
    return [n >= 15, `${n * 2} frames a second; display asleep ${h.env.displayAsleep}, screen locked ${h.env.screenLocked}, occlusion ignored ${h.env.occlusionIgnored}`];
  });
  await check('page: the empty shelf is drawn (shelf-empty.png)', async () => {
    await h.sleep(600);
    const pic = await h.look('shelf-empty');
    facts.shelfEmpty = pic;
    return [pic.colors >= 12 && pic.width === 1280 * devicePixelRatio, `${pic.width} x ${pic.height}, ${pic.colors} colours on a coarse grid, brightness ${pic.brightness}`];
  });

  // ---------------------------------------------------------------- real input
  await check('input: a real mouse reaches the page (move: no button; drag: left button; click)', async () => {
    const seen = [];
    const note = (e) => seen.push(`${e.type}@${Math.round(e.clientX)},${Math.round(e.clientY)}:b${e.buttons}:${e.isTrusted ? 't' : 'u'}`);
    const types = ['pointermove', 'pointerdown', 'pointerup', 'click'];
    for (const t of types) window.addEventListener(t, note, true);
    // (on the page's own bar, just below the title bar, where nothing happens)
    const y = T + 14;
    await h.mouse('move', 640, y);
    await h.mouse('down', 640, y);
    await h.mouse('drag', 646, y);
    await h.mouse('up', 646, y);
    await h.sleep(150);
    for (const t of types) window.removeEventListener(t, note, true);
    const has = (x) => seen.includes(x);
    return [has(`pointermove@640,${y}:b0:t`) && has(`pointerdown@640,${y}:b1:t`) && has(`pointermove@646,${y}:b1:t`) && has(`pointerup@646,${y}:b0:t`), seen.join(' ')];
  });

  // ---------------------------------------------------------------- books come in
  const expected = JSON.parse(await h.native('readText', { path: h.fixturePath('fixtures.json') }));
  await check('import: a PDF with a nested outline', async () => {
    const t0 = performance.now();
    const m = await h.importFixture('fixture-outline.pdf');
    const want = expected['fixture-outline.pdf'];
    const outline = m.outline || [];
    const same = outline.length === want.outline.length && want.outline.every((w, i) => outline[i] && outline[i].title === w.title && outline[i].page === w.page && outline[i].depth === w.depth);
    facts.outlineEntries = outline.length;
    return [m.pages === want.pages && m.title === want.title && m.author === want.author && same && outline.some((o) => o.depth === 1),
      `${m.pages} pages, "${m.title}" by ${m.author}, ${outline.length} outline entries (${outline.filter((o) => o.depth === 0).length} chapters, ${outline.filter((o) => o.depth === 1).length} sections), every title, page and depth as made; ${Math.round(performance.now() - t0)} ms`];
  });
  await check('import: a PDF without an outline, through Command-O and the file chooser (the page\'s own "Add books")', async () => {
    const log0 = (await h.native('menuLog')).length;
    const asked0 = (await h.native('choosers')).asked;
    // (in a test no panel opens: the chooser is answered with what is queued here)
    await h.native('queueOpenPanel', { paths: [h.fixturePath('fixture-plain.pdf')] });
    const key = await h.key('o', { meta: true });
    await h.waitFor(() => meta('fixture-plain.pdf'), 30000, 'fixture-plain.pdf in the library');
    await h.waitFor(() => !app.importing, 30000, 'the import to finish');
    const m = meta('fixture-plain.pdf');
    const asked = (await h.native('choosers')).asked - asked0;
    const menu = (await h.native('menuLog')).slice(log0);
    return [m.pages === 12 && (m.outline || []).length === 0 && asked === 1 && !menu.length,
      `${m.pages} pages, "${m.title}", ${(m.outline || []).length} outline entries; file choosers asked for: ${asked}; on the shelf the key is the page's own (menu commands run: ${menu.length}); the key went by "${key.route}"`];
  });
  await check('import: a plain text, set as a book by the typesetter (a module worker)', async () => {
    const t0 = performance.now();
    const m = await h.importFixture('fixture-book.txt');
    const want = expected['fixture-book.txt'];
    const chapters = (m.outline || []).map((o) => o.title);
    return [m.pages > 6 && m.title === want.title && m.author === want.author && chapters.length === 6 && want.chapters.every((c, i) => chapters[i].includes(c)),
      `${m.pages} pages, "${m.title}" by ${m.author}, chapters on pages ${(m.outline || []).map((o) => o.page).join(', ')}; ${Math.round(performance.now() - t0)} ms`];
  });
  await check('finder: a file opened with Folio goes through the page\'s own import (a one-time address), and then lies open', async () => {
    const before = app.metas.length;
    await h.native('openFiles', { paths: [h.fixturePath('fixture-note.md')] });
    const m = await h.waitFor(() => meta('fixture-note.md'), 30000, 'fixture-note.md in the library');
    await h.waitFor(() => !app.importing, 30000, 'the import to finish');
    const open = await liesOpen('fixture-note.md');
    await still();
    // … and the address works once only
    const [item] = await h.native('fileItems', { paths: [h.fixturePath('fixture-image.png')] });
    const once = await fetch(`folio://app/__native/open/${item.token}`);
    const bytes = (await once.blob()).size;
    const twice = await fetch(`folio://app/__native/open/${item.token}`);
    await closeBook();
    return [app.metas.length === before + 1 && m.pages >= 1 && open && once.status === 200 && bytes === item.size && twice.status === 404, `"${m.title}", ${m.pages} pages, lies open after the import: ${open}; the address gave ${once.status} (${bytes} bytes), then ${twice.status}`];
  });
  await check('finder: a file that is in the library already is opened, not only named; of several the last is where the shelf stands', async () => {
    const before = app.metas.length;
    app.selectBook(meta('fixture-outline.pdf').id);
    await h.sleep(600);
    await h.native('openFiles', { paths: [h.fixturePath('fixture-note.md')] });
    const known = await liesOpen('fixture-note.md');
    await still();
    await closeBook();
    await h.native('openFiles', { paths: [h.fixturePath('fixture-note.md'), h.fixturePath('fixture-book.txt')] });
    const stands = await h.waitFor(() => (app.currentMeta() || {}).fileName === 'fixture-book.txt', 15000, 'the shelf to stand at the last of them').then(() => true, () => false);
    await h.waitFor(() => !app.importing, 30000, 'the import to finish');
    await h.sleep(400);
    return [known && stands && !app.reader.isOpen && app.metas.length === before, `the known file lay open again: ${known}; two known files opened at once: the shelf stands at the last (${(app.currentMeta() || {}).fileName}), no book opened by itself: ${!app.reader.isOpen}; still ${app.metas.length} books`];
  });
  await check('drop: a file dragged in from the Finder reaches the page\'s drop handler', async () => {
    const seen = [];
    const note = (e) => seen.push(`${e.type}:${e.dataTransfer ? e.dataTransfer.files.length : '-'}`);
    for (const t of ['dragenter', 'drop']) window.addEventListener(t, note, true);
    const before = app.metas.length;
    const told = await h.drop([h.fixturePath('fixture-drop.txt')], 640, 430);
    const m = await h.waitFor(() => meta('fixture-drop.txt'), 30000, 'fixture-drop.txt in the library');
    await h.waitFor(() => !app.importing, 30000, 'the import to finish');
    for (const t of ['dragenter', 'drop']) window.removeEventListener(t, note, true);
    return [app.metas.length === before + 1 && told.performed === true && seen.includes('drop:1') && m.title === expected['fixture-drop.txt'].title, `"${m.title}", ${m.pages} pages; the page saw ${seen.join(' ')}; the web view said entered ${told.entered}, performed ${told.performed}`];
  });
  await check('import: all five are on the shelf, and nothing complained', async () => {
    const names = app.metas.map((m) => m.fileName).sort();
    const bad = await consoleTrouble();
    return [BOOKS.every((b) => names.includes(b)) && names.length === 5 && !bad.length, `${names.join(', ')}${bad.length ? '; console: ' + bad.map((c) => c.text).join(' | ').slice(0, 400) : ''}`];
  });
  await check('second copy: a second Folio started on this library with a file hands the file to this one and leaves; a test\'s second copy that is not told to is refused', async () => {
    if (!h.env.acceptsFiles) return [true, 'not applicable: start the test with --accept-files'];
    const before = app.metas.length;
    const plain = await h.native('secondFolio', { paths: [h.fixturePath('fixture-plain.pdf')], plain: true });
    await h.sleep(300);
    const untouched = !app.reader.isOpen;
    const handed = await h.native('secondFolio', { paths: [h.fixturePath('fixture-plain.pdf')] });
    const open = await liesOpen('fixture-plain.pdf');
    await still();
    await closeBook();
    facts.handOver = { plain: plain.status, handed: handed.status, milliseconds: handed.milliseconds };
    return [plain.status === 75 && untouched && handed.status === 0 && /handed 1 to process \d+/.test(handed.stdout) && open && app.metas.length === before,
      `not told to hand over: exit status ${plain.status} ("${String(plain.stderr).trim().replace(/process \d+/, 'process …')}"); told to: exit status ${handed.status} after ${handed.milliseconds} ms, "${String(handed.stdout).trim().replace(/process \d+/, 'process …')}", and the book lay open here: ${open}`];
  });
  await check('shelf: drawn with the books on it (shelf-with-books.png)', async () => {
    app.selectBook(meta('fixture-outline.pdf').id);
    await h.sleep(1800);
    const pic = await h.look('shelf-with-books');
    facts.shelfWithBooks = pic;
    return [pic.colors >= 20, `${pic.width} x ${pic.height}, ${pic.colors} colours on a coarse grid (the empty shelf had ${facts.shelfEmpty ? facts.shelfEmpty.colors : '?'}), brightness ${pic.brightness}`];
  });

  await check('wheel: the scroll wheel and two fingers on the trackpad move along the shelf, and nothing else moves (no rubber band, no going back)', async () => {
    const at = () => (app.currentMeta() || {}).fileName;
    const seen = [];
    const note = (e) => seen.push(`${Math.round(e.deltaX)},${Math.round(e.deltaY)}:${e.deltaMode}:${e.isTrusted ? 't' : 'u'}`);
    window.addEventListener('wheel', note, { capture: true, passive: true });
    let far = 0;
    let watching = true;
    const watch = () => {
      far = Math.max(far, Math.abs(scrollX), Math.abs(scrollY), Math.abs(document.documentElement.getBoundingClientRect().top), Math.abs(document.body.getBoundingClientRect().left));
      if (watching) requestAnimationFrame(watch);
    };
    watch();
    const b0 = at();
    await h.wheel(640, 500, 300, 0); // (a mouse wheel, sideways)
    await h.sleep(700);
    const b1 = at();
    await h.swipe(640, 500, -300, 0, 6); // (two fingers, back)
    await h.sleep(700);
    const b2 = at();
    const onShelf = seen.splice(0);
    // over the page's own bar, which has nothing to scroll: long swipes down and to both sides, and the gliding on after them
    const bar = h.center('#sort-btn');
    const history0 = history.length;
    const href = location.href;
    await h.swipe(bar.x, bar.y, 0, -480, 8);
    await h.wheel(bar.x, bar.y, 0, -30, { momentum: 'began' });
    for (let i = 0; i < 4; i++) await h.wheel(bar.x, bar.y, 0, -20, { momentum: 'changed' });
    await h.wheel(bar.x, bar.y, 0, 0, { momentum: 'ended' });
    await h.swipe(bar.x, bar.y, -400, 0, 8);
    await h.swipe(bar.x, bar.y, 400, 0, 8);
    await h.sleep(600);
    watching = false;
    window.removeEventListener('wheel', note, { capture: true });
    facts.wheel = { events: onShelf.slice(0, 4) };
    return [b1 !== b0 && b2 === b0 && onShelf.length >= 2 && onShelf.every((x) => x.endsWith(':t')) && far === 0 && history.length === history0 && location.href === href,
      `the shelf went from ${b0} to ${b1} and back to ${b2}; the page got real wheel events (${onShelf.slice(0, 2).join(' ')} …); swipes over the bar moved the page by ${far} px, history ${history0} → ${history.length}`];
  });

  await check('keys: Tab goes to the page\'s buttons, Shift-Tab back (not only to text fields)', async () => {
    const seen = [];
    for (const shift of [false, false, true]) {
      await h.key('Tab', { shift });
      await h.frames(2);
      seen.push(who());
    }
    // (focus is taken off again: a button that has it would take the Return key meant for the shelf)
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
    const buttons = seen.every((s) => s.startsWith('button'));
    return [buttons && seen[0] !== seen[1] && seen[2] === seen[0], `Tab: ${seen[0]}, Tab: ${seen[1]}, Shift-Tab: ${seen[2]}`];
  });
  await check('keys: Return and Space press the button that has the keyboard, and do not open the book behind it', async () => {
    app.selectBook(meta('fixture-outline.pdf').id);
    await h.sleep(500);
    document.getElementById('add-btn').focus();
    await h.key('Enter');
    await h.sleep(400);
    const menu = document.getElementById('add-menu');
    const afterReturn = { menu: !!menu && !menu.hidden, book: app.reader.isOpen };
    await h.key('Escape');
    await h.sleep(300);
    document.getElementById('settings-btn').focus();
    await h.key('Space');
    await h.waitFor(() => app.ui.panelMode === 'settings', 4000, 'Settings').catch(() => {});
    await h.sleep(300);
    const afterSpace = { panel: app.ui.panelMode, book: app.reader.isOpen };
    // in Settings: a switch and a choice of several
    const wear = document.getElementById('st-wear');
    const flips = [wear.getAttribute('aria-checked')];
    wear.focus();
    for (const key of ['Space', 'Enter']) {
      await h.key(key);
      await h.frames(3);
      flips.push(wear.getAttribute('aria-checked'));
    }
    const kinds = [...document.querySelectorAll('#st-bind [data-material]')];
    const chosen = kinds.find((k) => k.getAttribute('aria-checked') === 'true');
    const other = kinds.find((k) => k.getAttribute('aria-checked') !== 'true');
    let chose = false;
    if (chosen && other) {
      other.focus();
      await h.key('Space');
      await h.frames(3);
      chose = other.getAttribute('aria-checked') === 'true' && chosen.getAttribute('aria-checked') !== 'true';
      chosen.focus();
      await h.key('Enter');
      await h.frames(3);
      chose = chose && chosen.getAttribute('aria-checked') === 'true';
    }
    const stayed = app.ui.panelMode === 'settings' && !app.reader.isOpen;
    facts.keepHint = (() => {
      const hint = document.getElementById('st-keep');
      return hint ? { display: getComputedStyle(hint).display, hiddenByThePage: hint.hidden, text: hint.textContent } : null;
    })();
    await closePanels();
    return [afterReturn.menu && !afterReturn.book && afterSpace.panel === 'settings' && !afterSpace.book && flips[1] !== flips[0] && flips[2] === flips[0] && chose && stayed,
      `Return on the + button: its menu open ${afterReturn.menu}, a book opened ${afterReturn.book}; Space on the settings button: panel "${afterSpace.panel}"; in Settings Space and Return flipped the switch ${flips.join(' → ')}, and chose another binding and the first again: ${chose}; no book opened behind the panel: ${stayed}`];
  });
  await check('settings: the advice for a tablet\'s browser ("Add Study Shelf to the Home Screen …") is not shown in the app', async () => {
    const k = facts.keepHint;
    const persisted = await navigator.storage.persisted();
    return [!!k && k.display === 'none', k ? `the line is there ("${k.text}") and not displayed (display: ${k.display}); the page itself would hide it: ${k.hiddenByThePage}; navigator.storage.persisted() is ${persisted} here (tracking prevention, the one thing that deletes a library, is off)` : 'no such line in Settings'];
  });
  await check('menus: Study Shelf > Settings… and Command-comma open the page\'s settings', async () => {
    const log0 = (await h.native('menuLog')).length;
    const chosen = await h.native('menu', { title: 'Settings…' });
    await h.waitFor(() => app.ui.panelMode === 'settings', 4000, 'Settings').catch(() => {});
    const byMenu = app.ui.panelMode;
    await closePanels();
    const key = await h.key(',', { meta: true });
    await h.waitFor(() => app.ui.panelMode === 'settings', 4000, 'Settings').catch(() => {});
    const byKey = app.ui.panelMode;
    // (again while they are open: they stay)
    await h.key(',', { meta: true });
    await h.sleep(300);
    const stays = app.ui.panelMode;
    const menu = (await h.native('menuLog')).slice(log0);
    await closePanels();
    return [chosen.chosen === true && byMenu === 'settings' && byKey === 'settings' && stays === 'settings' && menu.join() === 'settings,settings,settings', `from the menu: "${byMenu}"; Command-comma: "${byKey}" (the key went by "${key.route}"); again: still "${stays}"; menu commands run: ${menu.join(', ')}`];
  });
  await check('keys: Control with a key is the system\'s and Control-Command with a key the menu bar\'s: the page does not act on them', async () => {
    app.selectBook(meta('fixture-outline.pdf').id);
    await h.sleep(500);
    const seen = [];
    const note = (e) => seen.push(e.key);
    window.addEventListener('keydown', note);
    const before = (app.currentMeta() || {}).fileName;
    const log0 = (await h.native('menuLog')).length;
    for (const [key, mods] of [['ArrowRight', { ctrl: true }], ['ArrowLeft', { ctrl: true }], ['f', { ctrl: true }], ['Enter', { ctrl: true }], ['Space', { ctrl: true }], ['Space', { ctrl: true, meta: true }], ['d', { ctrl: true }], ['i', { ctrl: true }]]) {
      await h.key(key, mods);
      await h.sleep(120);
    }
    await h.sleep(500);
    window.removeEventListener('keydown', note);
    const others = seen.filter((k) => !['Control', 'Meta'].includes(k));
    const menu = (await h.native('menuLog')).slice(log0);
    const state = { book: app.reader.isOpen, panel: app.ui.panelMode, focus: who(), shelf: (app.currentMeta() || {}).fileName };
    await closePanels();
    return [!others.length && seen.includes('Control') && !state.book && !state.panel && state.focus === 'nothing' && state.shelf === before && !menu.length,
      `eight such keys: the page was shown ${seen.length ? 'only ' + [...new Set(seen)].join(' and ') + ' (the modifier keys themselves)' : 'nothing'}${others.length ? ' AND ' + others.join(' ') : ''}; no book opened, no panel, no search field, the shelf stood still: ${!state.book && !state.panel && state.focus === 'nothing' && state.shelf === before}`];
  });
  await check('typing: what is typed stays as typed (no curly quotes, no long dash), and Command-Z and Shift-Command-Z undo and redo it in the field', async () => {
    const text = `"a" -- 'b' it's...`;
    await h.key('/');
    const field = await h.waitFor(() => document.activeElement && document.activeElement.tagName === 'INPUT' && document.activeElement, 5000, 'the search field to have the keyboard');
    await h.type(text);
    const typed = field.value;
    const log0 = (await h.native('menuLog')).length;
    await h.key('z', { meta: true });
    await h.sleep(250);
    const undone = field.value;
    await h.key('z', { meta: true, shift: true });
    await h.sleep(250);
    const redone = field.value;
    // (the same two chosen in the menu bar with the mouse)
    await h.native('menu', { title: 'Undo' });
    await h.sleep(250);
    const undoneByMouse = field.value;
    await h.native('menu', { title: 'Redo' });
    await h.sleep(250);
    const redoneByMouse = field.value;
    const menu = (await h.native('menuLog')).slice(log0);
    field.value = '';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    await closePanels();
    return [typed === text && undone !== text && undone.length < text.length && redone === text && undoneByMouse === undone && redoneByMouse === text && h.env.smartQuotes === false && h.env.smartDashes === false,
      `typed ${JSON.stringify(text)} into ${field.id ? '#' + field.id : 'the field'}: it holds ${JSON.stringify(typed)}; after Command-Z ${JSON.stringify(undone)}, after Shift-Command-Z ${JSON.stringify(redone)}, from the menu ${JSON.stringify(undoneByMouse)} and ${JSON.stringify(redoneByMouse)}; smart quotes ${h.env.smartQuotes}, smart dashes ${h.env.smartDashes}; menu commands of the app run: ${menu.length}`];
  });

  // ---------------------------------------------------------------- a book is read
  await check('reader: the Return key (a real one) opens the book in front', async () => {
    const m = meta('fixture-outline.pdf');
    app.selectBook(m.id);
    await h.sleep(600);
    const t0 = performance.now();
    await h.key('Enter');
    await h.waitFor(() => app.reader.isOpen && app.reader.phase === 'reading' && app.reader.meta.id === m.id, 30000, 'the book to be open');
    facts.openMilliseconds = Math.round(performance.now() - t0);
    await still();
    const s = app.reader.spreadPages();
    return [s.right === 1, `open after ${facts.openMilliseconds} ms at ${JSON.stringify(s)}`];
  });
  let pages = [];
  await check('reader: the open book shows its text (open-spread.png)', async () => {
    pages = await bookText();
    const right = await turn('ArrowRight'); // (pages 2 and 3: a spread with two pages of text)
    const words = [right.left, right.right].map((n) => String(pages[n - 1] || ''));
    const pic = await h.look('open-spread');
    facts.openSpread = pic;
    return [right.left === 2 && right.right === 3 && words[0].includes('marker002') && words[1].includes('marker003') && pic.colors >= 20,
      `pages ${right.left} and ${right.right}, whose text has marker002 and marker003 (${words[0].length} and ${words[1].length} letters); picture ${pic.width} x ${pic.height}, ${pic.colors} colours`];
  });
  await check('reader: real arrow keys turn the pages, one spread for each press', async () => {
    const a = await turn('ArrowRight');
    const b = await turn('ArrowRight');
    const c = await turn('ArrowLeft');
    return [a.left === 4 && b.left === 6 && c.left === 4 && c.right === 5, `right ${a.left}|${a.right}, right ${b.left}|${b.right}, left ${c.left}|${c.right}`];
  });
  await check('wheel: two fingers swiping sideways turn one spread, and back again', async () => {
    const s0 = app.reader.spreadPages();
    await h.swipe(640, 500, 120, 0, 6);
    await h.waitFor(() => JSON.stringify(app.reader.spreadPages()) !== JSON.stringify(s0), 6000, 'the swipe to turn the page').catch(() => {});
    await still();
    const s1 = app.reader.spreadPages();
    await h.sleep(500);
    await h.swipe(640, 500, -120, 0, 6);
    await h.waitFor(() => JSON.stringify(app.reader.spreadPages()) !== JSON.stringify(s1), 6000, 'the swipe back to turn the page').catch(() => {});
    await still();
    const s2 = app.reader.spreadPages();
    return [s1.left === s0.left + 2 && s2.left === s0.left && s2.right === s0.right, `${s0.left}|${s0.right} → ${s1.left}|${s1.right} → ${s2.left}|${s2.right}`];
  });
  await check('wheel: a hard flick turns one spread, however long it glides on; one slow notch of a mouse\'s wheel turns one back', async () => {
    const at = () => app.reader.spreadPages().left;
    const s0 = at();
    await h.wheel(640, 500, 0, 0, { phase: 'began' });
    for (const d of [20, 50, 70, 70]) await h.wheel(640, 500, d, 0, { phase: 'changed' });
    await h.wheel(640, 500, 0, 0, { phase: 'ended' });
    const t0 = performance.now();
    let glided = 0;
    for (let d = 68, first = true; d > 1 || performance.now() - t0 < 900; d = Math.max(1, d * 0.95), first = false) {
      await h.wheel(640, 500, Math.round(d), 0, { momentum: first ? 'began' : 'changed' });
      glided += Math.round(d);
    }
    const took = Math.round(performance.now() - t0);
    await h.wheel(640, 500, 0, 0, { momentum: 'ended' });
    await h.sleep(500);
    await still();
    const s1 = at();
    await h.wheel(640, 500, 0, -1, { lines: true });
    await h.sleep(500);
    await still();
    const s2 = at();
    return [s1 === s0 + 2 && s2 === s0, `${s0} → ${s1} (210 px by the fingers, then ${glided} px gliding on for ${took} ms) → ${s2}`];
  });
  await check('reader: Command-F (the page\'s), typing and Return find a word that is on one page only', async () => {
    const log0 = (await h.native('menuLog')).length;
    const r = await h.key('f', { meta: true });
    await h.waitFor(() => document.activeElement && document.activeElement.id === 'f-q', 5000, 'the search field to have the keyboard');
    await h.type('marker017');
    const typed = document.activeElement.value;
    await h.key('Enter');
    const s = await h.waitFor(() => app.reader.search && app.reader.search.hits.length && app.reader.search, 15000, 'a find');
    await h.waitFor(() => [app.reader.spreadPages().left, app.reader.spreadPages().right].includes(17), 8000, 'page 17 to be open');
    await still();
    await h.snap('search', { scale: 1 });
    const menu = (await h.native('menuLog')).slice(log0);
    return [typed === 'marker017' && s.hits.length === 1 && s.hits[0].n === 17 && !menu.length, `typed "${typed}", ${s.hits.length} find on page ${s.hits[0].n}, now at ${JSON.stringify(app.reader.spreadPages())}; the key went by "${r.route}", no menu command ran`];
  });
  await check('reader: Command-G (the page\'s "find again") goes to the next find', async () => {
    await h.key('f', { meta: true });
    const field = await h.waitFor(() => document.activeElement && document.activeElement.id === 'f-q' && document.activeElement, 5000, 'the search field');
    // (Edit > Select All works in the page's fields: what is typed next takes the old word's place)
    field.setSelectionRange(field.value.length, field.value.length);
    await h.key('a', { meta: true });
    const selected = field.selectionStart === 0 && field.selectionEnd === field.value.length && field.value.length > 0;
    await h.type('marker02');
    await h.key('Enter');
    const s = await h.waitFor(() => app.reader.search && app.reader.search.q === 'marker02' && app.reader.search.hits.length > 1 && app.reader.search, 15000, 'several finds');
    await still();
    const at0 = s.at;
    const r = await h.key('g', { meta: true });
    await h.waitFor(() => app.reader.search && app.reader.search.at !== at0, 5000, 'the next find');
    await still();
    const at1 = app.reader.search.at;
    await h.key('Escape');
    return [selected && s.hits.length === 10 && at1 === (at0 + 1) % s.hits.length, `Command-A selected the old word: ${selected}; ${s.hits.length} finds of "marker02" (pages ${s.hits.map((x) => x.n).join(' ')}), from find ${at0} to ${at1}; the key went by "${r.route}"`];
  });
  let pickAt = null;
  await check('reader: the mouse held on a word picks it up, and Command-C (the page\'s own) copies it', async () => {
    const r = app.reader;
    const log0 = (await h.native('menuLog')).length;
    const nothingAt = [];
    for (let i = 0; i < 10 && !pickAt; i++) {
      const [x, y] = [260 + (i % 4) * 45, 150 + i * 7];
      if (await holdOn(x, y)) pickAt = { x, y };
      else nothingAt.push(`${x},${y}`);
    }
    if (!pickAt) return [false, `no word was picked up at ${nothingAt.join(' ')}`];
    const word = r.pickedText();
    await h.snap('picked', { scale: 1 });
    await window.folioNative.copyText('something else');
    const key = await h.key('c', { meta: true });
    const board = await h.waitFor(async () => {
      const b = await h.native('pasteboard');
      return b.string === word && b;
    }, 4000, 'the word on the pasteboard');
    await h.sleep(150);
    const menu = (await h.native('menuLog')).slice(log0);
    return [word.length > 0 && board.isGeneral === false && !r.picked && !menu.length,
      `"${word}" under the mouse at ${pickAt.x},${pickAt.y}${nothingAt.length ? ` (no word at ${nothingAt.join(' ')})` : ''}; after Command-C the test's pasteboard has "${board.string}"; no menu command ran; the key went by "${key.route}"`];
  });
  await check('reader: Command-Z, Shift-Command-Z and Command-Y are the page\'s undo and redo (here of a highlight)', async () => {
    const r = app.reader;
    if (!pickAt || !(await holdOn(pickAt.x, pickAt.y))) return [false, 'no word could be picked up to highlight'];
    const log0 = (await h.native('menuLog')).length;
    const stacks = () => `${r.ink.undoStack.length}/${r.ink.redoStack.length}`;
    const u = r.ink.undoStack.length;
    r.markPicked('yellow'); // (what the yellow pen beside a picked word does)
    await h.sleep(250);
    const seen = [stacks()];
    await h.snap('highlight', { scale: 1 });
    const keys = [['z', { meta: true }], ['z', { meta: true, shift: true }], ['z', { meta: true }], ['y', { meta: true }], ['z', { meta: true }]];
    for (const [key, mods] of keys) {
      await h.key(key, mods);
      await h.sleep(250);
      seen.push(stacks());
    }
    const want = [`${u + 1}/0`, `${u}/1`, `${u + 1}/0`, `${u}/1`, `${u + 1}/0`, `${u}/1`];
    const menu = (await h.native('menuLog')).slice(log0);
    return [JSON.stringify(seen) === JSON.stringify(want) && !menu.length,
      `things to undo/redo after the highlight, Command-Z, Shift-Command-Z, Command-Z, Command-Y, Command-Z: ${seen.join('  ')} (each key acted once, in the page)`];
  });
  await check('menus: Edit > Undo and Redo, chosen with the mouse, take back and bring back what the page did (here a highlight)', async () => {
    const r = app.reader;
    const stacks = () => `${r.ink.undoStack.length}/${r.ink.redoStack.length}`;
    const u = r.ink.undoStack.length;
    const seen = [stacks()];
    for (const title of ['Redo', 'Undo', 'Redo', 'Undo']) {
      await h.native('menu', { title });
      await h.sleep(250);
      seen.push(stacks());
    }
    const want = [`${u}/1`, `${u + 1}/0`, `${u}/1`, `${u + 1}/0`, `${u}/1`];
    return [JSON.stringify(seen) === JSON.stringify(want), `things to undo/redo to begin with, after Redo, Undo, Redo, Undo: ${seen.join('  ')}`];
  });
  await check('keys: the menu bar\'s keys reach the menu bar and not the page; the page\'s keys stay the page\'s', async () => {
    await closePanels();
    const log0 = (await h.native('menuLog')).length;
    const before = { magnifier: app.magnifier.enabled };
    // m is the page's magnifier, Command-M the Window menu's Minimize; and so on
    await h.key('m', { meta: true });
    const afterCmdM = app.magnifier.enabled;
    await h.key('r', { meta: true });
    await h.key('h', { meta: true });
    await h.key('h', { meta: true, alt: true });
    await h.key('w', { meta: true });
    await h.key('q', { meta: true });
    await h.key('f', { meta: true, ctrl: true });
    await h.sleep(200);
    const searching = !!(document.activeElement && document.activeElement.id === 'f-q');
    const menu = (await h.native('menuLog')).slice(log0);
    // … and without Command, m is the page's
    await h.key('m');
    await h.sleep(200);
    const afterM = app.magnifier.enabled;
    await h.key('m');
    await h.sleep(200);
    const menuAfter = (await h.native('menuLog')).slice(log0);
    const want = ['minimize', 'reload', 'hide', 'hideOthers', 'close', 'quit', 'toggleFullScreen'];
    return [JSON.stringify(menu) === JSON.stringify(want) && afterCmdM === before.magnifier && !searching && afterM === !before.magnifier && app.magnifier.enabled === before.magnifier && menuAfter.length === want.length && app.reader.isOpen,
      `menu commands run: ${menu.join(', ')}; magnifier after Command-M ${afterCmdM}, after m ${afterM}; search field opened by Control-Command-F ${searching}; book still open ${app.reader.isOpen}`];
  });
  await check('keys: Command-O with a book open is File > Add Books…, and ends in one file chooser of the page', async () => {
    const log0 = (await h.native('menuLog')).length;
    const asked0 = (await h.native('choosers')).asked;
    const r = await h.key('o', { meta: true });
    await h.waitFor(async () => (await h.native('choosers')).asked > asked0, 5000, 'the file chooser');
    await h.sleep(300);
    const menu = (await h.native('menuLog')).slice(log0);
    const asked = (await h.native('choosers')).asked - asked0;
    return [menu.join() === 'addBooks' && asked === 1, `menu: ${menu.join(', ')}; file choosers asked for: ${asked}; the key went by "${r.route}"`];
  });
  await check('pinch: two fingers on the trackpad zoom the page in and out again', async () => {
    const z0 = app.reader.zoomTarget;
    await h.pinch(640, 430, 1.5, 12);
    await h.sleep(300);
    const z1 = app.reader.zoomTarget;
    await h.pinch(640, 430, 1 / 1.5, 12);
    await h.sleep(600);
    const z2 = app.reader.zoomTarget;
    facts.pinch = { z0, z1, z2 };
    // (how far exactly is the page's business, and not the same every time: WebKit makes wheel events of a pinch,
    // fewer of them on a busy Mac, and the page counts a big one for a little less than two small ones. Measured
    // for a pinch of 1.5: 1.40 to 1.49, and back to 0.97 to 1.01)
    return [Math.abs(z1 / z0 - 1.5) < 0.2 && z2 < z1 * 0.85 && Math.abs(z2 / z0 - 1) < 0.2, `zoom ${z0.toFixed(3)} → ${z1.toFixed(3)} → ${z2.toFixed(3)} for a pinch of 1.5 and back`];
  });
  await check('wheel: Control and the wheel zoom the open page in and out again', async () => {
    app.reader.home();
    await h.sleep(600);
    // From the book's resting size, whatever the pinch before this left: a zoom that crosses that size stops at
    // it first (js/reader-view.js: zoomStep), so from a little below it "in and out again" would not come back
    // to where it began.
    if (typeof app.reader.setZoom === 'function') app.reader.setZoom(1);
    await h.sleep(400);
    const z0 = app.reader.zoomTarget;
    await h.wheel(640, 430, 0, -100, { ctrl: true });
    await h.sleep(400);
    const z1 = app.reader.zoomTarget;
    await h.wheel(640, 430, 0, 100, { ctrl: true });
    await h.sleep(600);
    const z2 = app.reader.zoomTarget;
    return [z1 > z0 * 1.05 && z2 < z1 * 0.95 && Math.abs(z2 / z0 - 1) < 0.05, `zoom ${z0.toFixed(3)} → ${z1.toFixed(3)} → ${z2.toFixed(3)}`];
  });

  // ---------------------------------------------------------------- files leave
  let exported = null;
  await check('export: the page\'s own export of a book ends as a PDF where the save panel says', async () => {
    const m = meta('fixture-outline.pdf');
    const t0 = performance.now();
    app.exportBook(m);
    const path = await h.savedFile(/\.pdf$/i, 60000);
    const stat = await h.native('stat', { path });
    exported = { path, size: stat.size, ms: Math.round(performance.now() - t0) };
    return [stat.head.startsWith('%PDF-') && stat.size > 50000 && stat.size < 5000000 && path.startsWith(h.env.saved + '/'), `${path.slice(h.env.out.length + 1)}: ${kb(stat.size)}, begins "${stat.head.slice(0, 8)}", ${exported.ms} ms (the book as added: ${kb(m.size)})`];
  });
  await check('export: the page says "Exported" only once the file stands in its place; nothing when the save panel is cancelled; that it failed when it failed', async () => {
    const m = meta('fixture-outline.pdf');
    const n0 = await savedCount();
    // slowly, as onto another disk: is the page told before the file is whole?
    await h.native('saveOptions', { forceCopy: true, pieceDelay: 0.12, pieceSize: 20000 });
    let early = null;
    const t = toasts();
    const watch = setInterval(async () => {
      if (early !== null || !/^Exported/.test(t.showing())) return;
      early = 'looking';
      early = (await h.native('saveOptions', {})).inFlight.length > 0 || (await savedCount()) === n0;
    }, 15);
    await app.exportBook(m);
    await h.sleep(300);
    clearInterval(watch);
    const slow = { said: t.stop().slice(), saved: (await savedCount()) - n0 };
    await h.native('saveOptions', { forceCopy: false, pieceDelay: 0 });
    // cancelled
    await h.native('saveOptions', { answers: ['cancel'] });
    const t2 = toasts();
    await app.exportBook(m);
    await h.sleep(400);
    const cancelled = { said: t2.stop().slice(), saved: (await savedCount()) - n0 - slow.saved, showing: t2.showing() };
    // … and a save that cannot be written
    await h.native('saveOptions', { answers: ['fail'] });
    const t3 = toasts();
    await onPurpose(() => app.exportBook(m));
    await h.sleep(400);
    const failed = { said: t3.stop().slice(), saved: (await savedCount()) - n0 - slow.saved };
    app.ui.hideToast();
    return [slow.saved === 1 && slow.said.some((x) => /^Exported/.test(x)) && early === false && cancelled.saved === 0 && !cancelled.said.some((x) => /^Exported|saved/i.test(x)) && cancelled.showing === '(none)' &&
        failed.saved === 0 && failed.said.some((x) => /failed/i.test(x)) && !failed.said.some((x) => /^Exported/.test(x)),
      `written slowly: said ${JSON.stringify(slow.said)}, and "Exported" came before the file stood there: ${early}; cancelled: said ${JSON.stringify(cancelled.said)}, ${cancelled.saved} files; cannot be written: said ${JSON.stringify(failed.said.map((x) => x.slice(0, 60)))}`];
  });
  await closeBook();
  await check('backup: File > Back Up Library… runs the page\'s own backup, and its zip is saved', async () => {
    const log0 = (await h.native('menuLog')).length;
    const items = await h.native('menuItems');
    const t0 = performance.now();
    await h.native('menu', { title: 'Back Up Library…' });
    const path = await h.savedFile(/\.zip$/i, 120000);
    const stat = await h.native('stat', { path });
    const menu = (await h.native('menuLog')).slice(log0);
    const whole = app.metas.reduce((n, m) => n + (m.size || 0), 0);
    facts.backup = { size: stat.size, ms: Math.round(performance.now() - t0) };
    return [stat.headHex.startsWith('504b0304') && stat.size > whole * 0.5 && menu.join() === 'backUpLibrary' && items.some((i) => i.title === 'Back Up Library…'), `${path.slice(h.env.out.length + 1)}: ${kb(stat.size)}, begins "PK", ${facts.backup.ms} ms (the five books as added: ${kb(whole)})`];
  });

  await check('backup: when the save panel is cancelled the page does not say the books are saved', async () => {
    const n0 = await savedCount();
    await h.native('saveOptions', { answers: ['cancel'] });
    const t = toasts();
    await app.backUp();
    await h.sleep(500);
    const said = t.stop();
    return [(await savedCount()) === n0 && !said.some((x) => /saved/i.test(x)) && t.showing() === '(none)', `said ${JSON.stringify(said)}; ${(await savedCount()) - n0} files saved`];
  });
  await check('download: a plain download link of the page ends where the save panel says, and nowhere when the panel is cancelled', async () => {
    // (not how the page hands files over in the app, but what any <a download> does)
    const give = (name) => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([`hello ${name}`], { type: 'text/plain' }));
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
    };
    const n0 = await savedCount();
    await h.native('saveOptions', { answers: ['cancel'] });
    give('download-cancelled.txt');
    await h.sleep(1200);
    const afterCancel = (await savedCount()) - n0;
    give('download-saved.txt');
    const path = await h.savedFile('download-saved.txt', 8000);
    const text = await h.native('readText', { path });
    await h.sleep(300);
    const left = (await h.native('list', { path: h.env.runFolder, deep: true })).filter((p) => /\.download$/.test(p));
    return [afterCancel === 0 && text === 'hello download-saved.txt' && !left.length, `cancelled: ${afterCancel} files; saved: "${text}" in ${path.slice(h.env.out.length + 1)}; nothing left of either on the way (${left.length})`];
  });

  // ---------------------------------------------------------------- window.folioNative
  const native = window.folioNative;
  await check('bridge: saveFile', async () => {
    const text = `Saved by the self-test at ${new Date().toISOString()}\n` + 'x'.repeat(5000);
    const blob = new Blob([text], { type: 'text/plain' });
    const r = await native.saveFile(blob, 'notes: chapter 1/2.txt');
    const got = r.saved ? await h.native('sha256', { path: r.path }) : null;
    return [r.saved === true && got.size === blob.size && got.sha256 === (await sha256(blob)) && r.path.endsWith('/notes- chapter 1-2.txt') && internal.uploadMode === 'buffer', `${JSON.stringify(r).replace(h.env.out, '…')}; ${got ? got.size : 0} bytes, the same as sent; it went over as "${internal.uploadMode}" pieces, the first way tried`];
  });
  await check('bridge: saveFile says how it went: { saved: false } for a cancelled panel, { saved: false, error } for a file that cannot be written', async () => {
    await h.native('saveOptions', { answers: ['cancel', 'fail'] });
    const blob = new Blob(['x'.repeat(100)]);
    const cancelled = await native.saveFile(blob, 'not-wanted.txt');
    const failed = await onPurpose(() => native.saveFile(blob, 'cannot-be-written.txt'));
    const k = await h.native('counters');
    return [cancelled.saved === false && !('error' in cancelled) && failed.saved === false && typeof failed.error === 'string' && failed.error.length > 0 && k.uploads === 0 && !k.savesInFlight.length,
      `cancelled: ${JSON.stringify(cancelled)}; cannot be written: ${JSON.stringify(failed).slice(0, 160)}; nothing of either is left with the app (${k.uploads} files held, ${k.savesInFlight.length} on their way)`];
  });
  await check('bridge: saveFile with a name too long for a file name saves under a shortened one that keeps its ending', async () => {
    // (long in the units the file system counts: each of the bold letters at the end is two, and the place where
    // the name has to end lies in the middle of one)
    const name = 'A very long title '.repeat(8) + 'x' + '\u{1D400}'.repeat(70) + '.pdf';
    const r = await native.saveFile(new Blob(['%PDF-1.4 not really']), name);
    const got = r.saved ? r.path.slice(r.path.lastIndexOf('/') + 1) : '';
    const whole = got.isWellFormed ? got.isWellFormed() : true;
    return [r.saved === true && got.endsWith('.pdf') && got.length <= 200 && got.length >= 150 && whole && name.startsWith(got.slice(0, 100)), `asked for a name of ${name.length} UTF-16 units; saved as one of ${got.length} that ends in ".pdf" and cuts no character in half: ${whole}`];
  });
  await check('bridge: copyText (and the page\'s own navigator.clipboard.writeText)', async () => {
    const one = `copied ${Math.random()}`;
    const ok = await native.copyText(one);
    const a = await h.native('pasteboard');
    const two = `written ${Math.random()}`;
    await navigator.clipboard.writeText(two);
    const b = await h.native('pasteboard');
    return [ok === true && a.string === one && b.string === two && a.isGeneral === false, `read back from the pasteboard "${a.name}" (not the real clipboard): both the same as sent`];
  });
  await check('bridge: copyImage (PNG and TIFF on the pasteboard)', async () => {
    const file = await internal.fileFromItem(await h.native('fixture', { name: 'fixture-image.png' }));
    const ok = await native.copyImage(file);
    const p = await h.native('pasteboard');
    const samePNG = p.png && p.png.sha256 === (await sha256(file));
    // … and a picture that is not a PNG arrives as one
    const canvas = document.createElement('canvas');
    canvas.width = 40;
    canvas.height = 30;
    const c = canvas.getContext('2d');
    c.fillStyle = '#b5482f';
    c.fillRect(0, 0, 40, 30);
    const jpeg = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
    const ok2 = await native.copyImage(jpeg);
    const q = await h.native('pasteboard');
    const notOne = await native.copyImage(new Blob(['this is not a picture']));
    return [ok === true && samePNG && p.png.width === 96 && p.png.height === 64 && p.tiff && p.tiff.width === 96 && ok2 === true && q.png && q.png.width === 40 && q.png.height === 30 && q.tiff && notOne === false,
      `PNG ${p.png ? p.png.width + ' x ' + p.png.height + ', the very bytes sent' : 'missing'}, TIFF ${p.tiff ? p.tiff.width + ' x ' + p.tiff.height : 'missing'}; a JPEG came out as PNG ${q.png ? q.png.width + ' x ' + q.png.height : 'missing'}; something that is no picture gave ${notOne}`];
  });
  await check('bridge: copyFile (the file itself on the pasteboard)', async () => {
    const blob = new Blob([crypto.getRandomValues(new Uint8Array(30000))], { type: 'application/pdf' });
    const ok = await native.copyFile(blob, 'pages 12-14: figure 3/4.pdf');
    const p = await h.native('pasteboard');
    const file = p.files && p.files[0];
    const got = file ? await h.native('sha256', { path: file }) : null;
    return [ok === true && p.files.length === 1 && got.size === blob.size && got.sha256 === (await sha256(blob)) && file.endsWith('/pages 12-14- figure 3-4.pdf') && file.includes('/Library/Caches/local.folio.reader/'),
      `on the pasteboard as a file: ${file ? file.replace(/^.*\/Library\/Caches\//, '~/Library/Caches/') : 'nothing'} (${got ? got.size : 0} bytes, the same as sent)`];
  });
  await check('bridge: setBadge', async () => {
    const a = await native.setBadge('3');
    const one = await h.native('badge');
    const b = await native.setBadge(null);
    const two = await h.native('badge');
    return [a === true && b === true && one.dockTile === '3' && two.dockTile === null, `Dock label "${one.dockTile}", then ${two.dockTile}`];
  });
  await check('bridge: 64 MB go from the page to the app unchanged (SHA-256 on both sides)', async () => {
    const size = 64 * 1024 * 1024;
    const bytes = new Uint8Array(size);
    // (bytes that do not repeat, made quickly)
    let x = 0x9e3779b9;
    const words = new Uint32Array(bytes.buffer);
    for (let i = 0; i < words.length; i++) {
      x ^= x << 13;
      x ^= x >>> 17;
      x ^= x << 5;
      words[i] = x;
    }
    const blob = new Blob([bytes], { type: 'application/octet-stream' });
    const mine = hex(await crypto.subtle.digest('SHA-256', bytes));
    const t0 = performance.now();
    const r = await native.saveFile(blob, 'sixty-four-megabytes.bin');
    const ms = Math.round(performance.now() - t0);
    const theirs = r.saved ? await h.native('sha256', { path: r.path }) : null;
    facts.bigFile = { size, ms, uploadMode: internal.uploadMode, sha256: mine, path: r.path };
    return [r.saved === true && theirs.size === size && theirs.sha256 === mine, `${size} bytes in ${ms} ms, sent as "${internal.uploadMode}" pieces of 8 MB; SHA-256 ${mine.slice(0, 16)}… on both sides`];
  });
  await check('serving: a large file comes from the app whole (the 64 MB again), and requests given up midway do no harm', async () => {
    const big = facts.bigFile;
    if (!big || !big.path) return [false, 'the 64 MB file of the check before is not there'];
    // (as for a file opened from the Finder: addresses the page can fetch once each)
    const items = await h.native('fileItems', { paths: Array(13).fill(big.path) });
    const t0 = performance.now();
    const whole = await fetch(`folio://app/__native/open/${items[0].token}`);
    const length = Number(whole.headers.get('content-length'));
    const back = hex(await crypto.subtle.digest('SHA-256', await whole.arrayBuffer()));
    const ms = Math.round(performance.now() - t0);
    // a dozen more are given up: at once, after the first bytes, a moment after those
    let givenUp = 0;
    for (let i = 1; i < items.length; i++) {
      const stop = new AbortController();
      const answer = fetch(`folio://app/__native/open/${items[i].token}`, { signal: stop.signal });
      answer.catch(() => {});
      if (i % 3 !== 0) {
        const r = await answer;
        await r.body.getReader().read();
        if (i % 3 === 2) await h.sleep(20);
      }
      stop.abort();
      givenUp++;
    }
    await h.sleep(500);
    const after = await fetch('folio://app/js/main.js', { cache: 'no-store' });
    const alive = after.status === 200 && (await after.text()).length > 1000;
    return [length === big.size && back === big.sha256 && alive && givenUp === 12, `${length} bytes back in ${ms} ms with the same SHA-256; ${givenUp} more requests given up midway, after which the app still serves`];
  });

  // ---------------------------------------------------------------- the page is kept off the network, and in its place
  await check('network: http, https, ws and wss are blocked (nothing reaches a listener on this Mac)', async () => {
    const probe = await h.native('netProbe', { knock: true });
    const base = `127.0.0.1:${probe.port}`;
    const image = (url) =>
      new Promise((resolve) => {
        const i = new Image();
        i.onload = () => resolve(false);
        i.onerror = () => resolve(true);
        i.src = url;
      });
    const socket = (url) =>
      new Promise((resolve) => {
        let ws;
        try {
          ws = new WebSocket(url);
        } catch (_) {
          return resolve(true);
        }
        ws.onopen = () => resolve(false);
        ws.onerror = ws.onclose = () => resolve(true);
        setTimeout(() => resolve(true), 3000);
      });
    const inWorker = (url) =>
      new Promise((resolve) => {
        const src = `fetch(${JSON.stringify(url)}).then(() => postMessage(false), () => postMessage(true));`;
        const w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
        w.onmessage = (e) => (w.terminate(), resolve(e.data));
        w.onerror = () => (w.terminate(), resolve(true));
        setTimeout(() => resolve(true), 4000);
      });
    const blocked = {
      'fetch http': await failsToLoad(fetch(`http://${base}/a`)),
      'fetch https': await failsToLoad(fetch(`https://${base}/b`)),
      'fetch no-cors': await failsToLoad(fetch(`http://${base}/c`, { mode: 'no-cors' })),
      image: await image(`http://${base}/d.png`),
      ws: await socket(`ws://${base}/e`),
      wss: await socket(`wss://${base}/f`),
      'fetch in a worker': await inWorker(`http://${base}/g`),
      beacon: (navigator.sendBeacon(`http://${base}/h`, 'x'), true),
      'link rel=preconnect, dns-prefetch, prefetch, preload': await onPurpose(async () => {
        const made = [];
        for (const rel of ['preconnect', 'dns-prefetch', 'prefetch', 'preload']) {
          const l = document.createElement('link');
          l.rel = rel;
          l.href = `http://${base}/${rel}`;
          if (rel === 'preload') l.as = 'fetch';
          document.head.appendChild(l);
          made.push(l);
        }
        await h.sleep(600);
        for (const l of made) l.remove();
        return true;
      }),
      'an iframe': await onPurpose(async () => {
        const f = document.createElement('iframe');
        f.src = `http://${base}/frame`;
        f.style.display = 'none';
        document.body.appendChild(f);
        await h.sleep(500);
        f.remove();
        return true;
      }),
    };
    await h.sleep(500);
    const after = await h.native('netProbe');
    const open = Object.keys(blocked).filter((k) => !blocked[k]);
    return [h.env.offlineRule === true && probe.connections === 1 && after.connections === 1 && !open.length, `the listener heard the app's own knock (${probe.connections}) and then nothing (${after.connections}) from ${Object.keys(blocked).join(', ')}${open.length ? '; NOT blocked: ' + open.join(', ') : ''}`];
  });
  await check('navigation: the window stays on folio://app (location, a form, window.open), and nothing connects', async () => {
    const probe = await h.native('netProbe');
    const base = `127.0.0.1:${probe.port}`;
    const href = location.href;
    const k0 = await h.native('counters');
    // (a page may forbid itself some of this, with a content security policy of its own: "form-action 'none'".
    // Then the page stops it before the app is asked, which is as good, and is counted here)
    const stopped = [];
    const violation = (e) => stopped.push(e.effectiveDirective || e.violatedDirective || '?');
    document.addEventListener('securitypolicyviolation', violation);
    location.href = `https://${base}/href`;
    await h.sleep(400);
    location.assign(`http://${base}/assign`);
    await h.sleep(400);
    const form = document.createElement('form');
    form.action = `http://${base}/form`;
    form.method = 'post';
    document.body.appendChild(form);
    form.submit();
    form.remove();
    await h.sleep(400);
    const opened = window.open(`http://${base}/open`);
    await h.sleep(300);
    const k1 = await h.native('counters');
    const after = await h.native('netProbe');
    document.removeEventListener('securitypolicyviolation', violation);
    const refused = k1.navigationsRefused - k0.navigationsRefused;
    const byThePage = stopped.filter((d) => /form-action|navigate-to/.test(d));
    return [location.href === href && opened === null && !!window.folio && refused + byThePage.length >= 3 && after.connections === probe.connections && !k1.externalAsked.length,
      `still at ${location.href}; ${refused} navigations refused by the app${byThePage.length ? `, ${byThePage.length} stopped before that by the page's own content security policy (${byThePage.join(', ')})` : ''}; window.open gave ${opened}; the listener heard nothing new (${after.connections}); nothing was handed to the browser`];
  });
  await check('links: a link out that a person clicks is handed to the browser or the mail program; one that a script clicks goes nowhere; neither makes the page connect', async () => {
    const probe = await h.native('netProbe');
    const base = `127.0.0.1:${probe.port}`;
    const link = (address, more = {}) => {
      const a = document.createElement('a');
      a.href = address;
      a.textContent = 'a link out';
      Object.assign(a.style, { position: 'fixed', left: '300px', top: '300px', zIndex: 99999, padding: '20px', background: '#fff', color: '#00f' });
      for (const k in more) a.setAttribute(k, more[k]);
      document.body.appendChild(a);
      return a;
    };
    const asked = async () => (await h.native('counters')).externalAsked;
    const steps = {};
    const step = async (name, fn) => {
      const a0 = (await asked()).length;
      await fn();
      await h.sleep(500);
      steps[name] = (await asked()).slice(a0);
    };
    let a = link(`http://${base}/clicked`);
    await step('hover', async () => {
      await h.mouse('move', 330, 330);
      await h.sleep(300);
    });
    await step('click', () => h.clickOn(a));
    await step('script', async () => {
      a.click();
      a.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });
    await step('command', () => h.clickOn(a, { meta: true }));
    a.remove();
    a = link('mailto:someone@example.com');
    await step('mail', () => h.clickOn(a));
    a.remove();
    a = link(`http://${base}/new-window`, { target: '_blank' });
    await step('blank', () => h.clickOn(a));
    a.remove();
    a = link('javascript:void 0');
    await step('other', () => h.clickOn(a));
    a.remove();
    await h.mouse('move', 640, T + 14);
    const after = await h.native('netProbe');
    const n = (k) => steps[k].length;
    // (in a test the browser is not opened: the app notes what it would have handed over)
    return [n('hover') === 0 && n('click') === 1 && steps.click[0] === `http://${base}/clicked` && n('script') === 0 && n('command') === 1 && n('mail') === 1 && steps.mail[0] === 'mailto:someone@example.com' && n('blank') === 1 && n('other') === 0 &&
        after.connections === probe.connections && location.href === 'folio://app/index.html',
      `handed on: a click ${n('click')}, a Command-click ${n('command')}, a mail address ${n('mail')}, a link for a new window ${n('blank')}; not handed on: the mouse over it ${n('hover')}, a script's click ${n('script')}, a link that is no address ${n('other')}; the listener heard nothing new (${after.connections})`];
  });
  await check('serving: the web app\'s files come with the right type, length and no-cache; nothing else is served', async () => {
    const head = async (path) => {
      const r = await fetch('folio://app' + path, { cache: 'no-store' });
      const body = await r.arrayBuffer();
      return { status: r.status, type: r.headers.get('content-type') || '', length: Number(r.headers.get('content-length')), cache: r.headers.get('cache-control'), bytes: body.byteLength };
    };
    const font = performance.getEntriesByType('resource').map((e) => e.name).find((n) => /\.woff2$/.test(n));
    const wants = [
      ['/', 'text/html'], ['/index.html', 'text/html'], ['/index.html?again=1', 'text/html'], ['/js/main.js', 'text/javascript'], ['/js/type/worker.js', 'text/javascript'], ['/css/app.css', 'text/css'],
      ['/manifest.webmanifest', 'application/manifest+json'], ['/icons/icon-512.png', 'image/png'], ['/vendor/three/three.module.min.js', 'text/javascript'],
      ['/again-1/js/type/worker.js', 'text/javascript'], ['/again-27/vendor/three/three.module.min.js', 'text/javascript'], // (js/hire.js)
    ];
    if (font) wants.push([font.replace('folio://app', ''), 'font/woff2']);
    const wrong = [];
    for (const [path, type] of wants) {
      const r = await head(path);
      if (r.status !== 200 || !r.type.startsWith(type) || r.length !== r.bytes || r.bytes === 0 || r.cache !== 'no-cache') wrong.push(`${path} → ${JSON.stringify(r)}`);
    }
    const never = [
      '/../Info.plist', '/js/../../Info.plist', '/%2e%2e/Info.plist', '/js/%2e%2e%2f%2e%2e%2fInfo.plist', '/..%2fInfo.plist', '/js/..%5c..%5cInfo.plist', '//etc/passwd', '/etc/passwd', '/.git/config',
      '/macos/build.sh', '/macos/Resources/shim.js', '/sw.js', '/tests/', '/js', '/js/', '/js/nothing-here.js', '/__native/', '/__native/open/not-a-token', '/__native/upload/abcdef0123456789',
      '/again-1', '/again-1/', '/again-1/index.html', '/again-1/css/app.css', '/again-1/again-1/js/main.js', '/again-x/js/main.js', '/again-/js/main.js', '/again-1/sw.js', '/again-1/%2e%2e/Info.plist', '/again-1/js/%2e%2e%2f%2e%2e%2fInfo.plist', '/again-1/.git/config', '/again-1/__native/echo',
    ];
    for (const path of never) {
      const r = await fetch('folio://app' + path, { cache: 'no-store' }).then((x) => x.status, () => 'refused');
      if (r !== 404) wrong.push(`${path} → ${r}`);
    }
    const post = await fetch('folio://app/index.html', { method: 'POST', body: 'x' }).then((x) => x.status, () => 'refused');
    if (post !== 405) wrong.push(`POST /index.html → ${post}`);
    // one address, one library: the same files under another port, user or host would be another origin, with an empty library
    const k0 = await h.native('counters');
    const others = ['folio://app:99/index.html', 'folio://user@app/index.html', 'folio://other/index.html', 'folio://app.evil/index.html'];
    for (const address of others) {
      const r = await fetch(address, { cache: 'no-store' }).then((x) => x.status, () => 'refused');
      if (r === 200) wrong.push(`${address} → ${r}`);
    }
    const refused = (await h.native('counters')).requestsRefused - k0.requestsRefused;
    return [!wrong.length, wrong.length ? wrong.join(' | ').slice(0, 900) : `${wants.length} files right; ${never.length} ways out of the web app's folder all end in 404; ${others.length} addresses that are not exactly folio://app are not served (${refused} refused by the app, the rest by WebKit); the files are served from ${h.env.webRoot.replace(/^\/Users\/[^/]+/, '~')}`];
  });

  // ---------------------------------------------------------------- the window follows the page
  await check('window: the title bar takes the page\'s colour (window-dark.png, window-light.png)', async () => {
    const before = await h.native('window');
    app.setWall('dark');
    await h.waitFor(async () => (await h.native('window')).backgroundColor === '#000000', 10000, 'the window to turn black');
    await h.sleep(900);
    const dark = await h.native('window');
    await h.windowShot('window-dark');
    app.setWall('light');
    await h.waitFor(async () => (await h.native('window')).backgroundColor === before.backgroundColor, 10000, 'the window to turn light again');
    await h.sleep(900);
    const light = await h.native('window');
    await h.windowShot('window-light');
    const metaColor = document.querySelector('meta[name="theme-color"]').content;
    return [dark.backgroundColor === '#000000' && dark.appearance.includes('Dark') && light.backgroundColor === metaColor && !light.appearance.includes('Dark'),
      `wall dark: window ${dark.backgroundColor}, ${dark.appearance.replace('NSAppearanceName', '')}; wall light: window ${light.backgroundColor} (the page's theme-color is ${metaColor}), ${light.appearance.replace('NSAppearanceName', '')}`];
  });

  await check('window: the room runs on behind the title bar, lamp or no lamp: the strip shows the same wall as the page right below it, not a band of its own (window-lamp.png)', async () => {
    const stage = document.getElementById('stage') || document.querySelector('canvas');
    const box = stage ? stage.getBoundingClientRect() : { top: NaN, height: NaN };
    // (between the page's buttons on the left and on the right, where there is only wall)
    const strip = { x: 220, y: 0, width: 840, height: T };
    const below = { x: 220, y: T, width: 840, height: 20 };
    const measure = async (name) => {
      const a = await h.look(`strip-${name}`, { rect: strip, scale: 1 });
      const b = await h.look(`below-strip-${name}`, { rect: below, scale: 1 });
      return { strip: a.brightness, below: b.brightness, from: a.darkest, to: a.lightest, window: (await h.native('window')).backgroundColor };
    };
    const plain = await measure('no-lamp');
    let lit = null;
    if (app.lighting && typeof app.lighting.toggle === 'function') {
      app.lighting.toggle('desk', true);
      app.ui.syncLight(app.lighting);
      await h.sleep(3500);
      lit = await measure('lamp');
      await h.windowShot('window-lamp');
      app.lighting.toggle('desk', false);
      app.ui.syncLight(app.lighting);
      await h.sleep(2500);
    }
    facts.lamp = { plain, lit };
    const joins = (m) => Math.abs(m.strip - m.below) <= 6;
    return [box.top === 0 && box.height === innerHeight && joins(plain) && (!lit || (joins(lit) && lit.strip < plain.strip - 40)),
      `the page's picture begins at the window's top edge (${box.top}) and is ${box.height} px high; brightness of the strip and of the wall right below it: ${plain.strip} and ${plain.below} without a lamp` +
        (lit ? `, ${lit.strip} and ${lit.below} with the desk lamp lit (the window's own colour behind the page is then ${lit.window})` : '; this page has no lamps to light')];
  });

  // ---------------------------------------------------------------- where the library is, and its snapshots
  await check('data: the library is on disk where the app says', async () => {
    await internal.settled();
    const all = await h.native('list', { path: h.env.dataDirectory, deep: true });
    const db = all.filter((p) => /IndexedDB\.sqlite3$/.test(p));
    const blobs = all.filter((p) => /\.blob$/.test(p));
    facts.dataDirectory = h.env.dataDirectory;
    facts.defaultDataDirectory = h.env.defaultDataDirectory;
    facts.dataFiles = { databases: db, blobs: blobs.length };
    return [db.length >= 1 && blobs.length >= 5 && h.env.dataDirectory.endsWith('/WebsiteDataStore/' + h.env.profileIdentifier) && h.env.dataDirectory !== h.env.defaultDataDirectory,
      `${h.env.dataDirectory.replace(/^\/Users\/[^/]+/, '~')}: ${db.length} IndexedDB database (${db[0] ? db[0].replace(/[A-Za-z0-9_-]{30,}/g, '<hash>') : ''}), ${blobs.length} files of book bytes beside it`];
  });
  await check('snapshots: a clone of the library, once a day at most, the newest seven kept', async () => {
    const root = `${h.env.out}/snapshots`;
    const one = await h.native('snapshot', { root });
    const inside = one.created ? await h.native('list', { path: `${root}/${one.created}`, deep: true }) : [];
    const blob = inside.find((p) => /\.blob$/.test(p));
    const stat = blob ? await h.native('stat', { path: `${root}/${one.created}/${blob}` }) : {};
    const two = await h.native('snapshot', { root });
    const old = ['2026-01-01 0900', '2026-01-02 0900', '2026-01-03 0900', '2026-01-04 0900', '2026-01-05 0900', '2026-01-06 0900', '2026-01-07 0900', '2026-01-08 0900'];
    const three = await h.native('snapshot', { root, hoursFromNow: 19 });
    const four = await h.native('snapshot', { root, hoursFromNow: 21, seed: old });
    const readme = await h.native('readText', { path: `${root}/README.txt`, max: 400 });
    facts.snapshot = { files: one.files, bytes: one.bytes, milliseconds: one.milliseconds };
    return [!!one.created && one.files > 10 && stat.mayShareFileContent === true && !two.created && /hours old/.test(two.skipped || '') && !three.created && !!four.created && four.kept.length === 7 && four.removed.length === 3 &&
        four.kept.includes(one.created) && four.kept.includes(four.created) && !four.kept.includes('2026-01-03 0900') && readme.startsWith('Study Shelf: snapshots of your library') && !one.error && !four.error,
      `"${one.created}": ${one.files} files, ${kb(one.bytes)}, in ${one.milliseconds} ms, sharing their bytes with the library (clones): ${stat.mayShareFileContent}; again at once: ${two.skipped}; 19 hours later: ${three.skipped}; 21 hours later with eight old ones there: made "${four.created}", removed ${four.removed.length}, kept ${four.kept.length}`];
  });
  await check('snapshots: a new version makes one before it first opens the library, however young the last one is', async () => {
    const root = `${h.env.out}/snapshots-version`;
    const old = await h.native('snapshot', { root, hoursFromNow: -2 }); // (as a Folio left it that did not say which it was)
    const first = await h.native('snapshot', { root, build: 'one', hoursFromNow: -1 });
    const again = await h.native('snapshot', { root, build: 'one' });
    const next = await h.native('snapshot', { root, build: 'two' });
    const after = await h.native('snapshot', { root, build: 'two', hoursFromNow: 1 });
    return [!!old.created && !!first.created && !again.created && /hours old/.test(again.skipped || '') && !!next.created && !after.created && after.kept.length === 3 && !next.error,
      `an hour after the last one: made "${first.created}" for a build that had made none yet; the same build again: ${again.skipped}; another build: made "${next.created}"; that one again: ${after.skipped}`];
  });
  await check('snapshots: a folder dated in the future (the clock was wrong once) does not stop them, and is left alone', async () => {
    const root = `${h.env.out}/snapshots-ahead`;
    const ahead = '2099-01-01 0900';
    const first = await h.native('snapshot', { root, seed: [ahead, '2026-01-01 0900'] });
    const next = await h.native('snapshot', { root, hoursFromNow: 21 });
    const there = (await h.native('stat', { path: `${root}/${ahead}` })).exists;
    return [!!first.created && first.ahead.join() === ahead && !!next.created && next.created !== first.created && next.ahead.join() === ahead && there && !next.removed.includes(ahead) && !first.error && !next.error,
      `with "${ahead}" there a snapshot was made ("${first.created}"), and 21 hours later the next ("${next.created}"); the one from the future is named (${first.ahead.join()}) and still there: ${there}`];
  });

  // ---------------------------------------------------------------- what a test leaves behind
  await check('preferences: a test runs under the real app\'s name; what it adds to the preferences is taken out again when it ends (the next launch looks)', async () => {
    const before = (await h.native('defaults')).keys;
    const after = (await h.native('defaults', { plant: PLANTED })).keys;
    facts.preferences = { before, planted: PLANTED };
    return [!before.includes(PLANTED) && after.includes(PLANTED), `${before.length} keys there (${before.join(', ') || 'none'}); one more written now: ${PLANTED}`];
  });

  // ---------------------------------------------------------------- and it ends as it does for a person
  await check('page: no console errors in the whole run', async () => {
    const bad = await consoleTrouble();
    return [!bad.length, bad.length ? bad.map((c) => `${c.level}: ${c.text}`).join(' | ').slice(0, 900) : `${(await h.console()).length} console lines, none an error`];
  });
  // (the book lies open for the last two checks; whatever opening it saves has been saved)
  const lastBook = await openBook('fixture-outline.pdf');
  await h.sleep(2600);
  const lastFrom = app.reader.spreadPages();
  await turn('ArrowRight');
  let slow = null;
  await check('quit: a file is still on its way to another disk when the window is closed (the app is to wait for it)', async () => {
    const file = await megabyte();
    const name = 'saved-while-quitting.bin';
    // (written as onto another disk, in pieces, slowly: four seconds; asked whether to wait for it, a test says yes)
    await h.native('saveOptions', { forceCopy: true, pieceDelay: 0.25, pieceSize: 65536, quit: 'wait' });
    native.saveFile(file.blob, name);
    await h.waitFor(async () => (await h.native('saveOptions', {})).inFlight.length === 1, 5000, 'the save to be on its way');
    const dir = await h.native('list', { path: h.env.saved });
    slow = { path: `${h.env.saved}/${name}`, sha256: file.sha256, size: file.size };
    return [dir.some((n) => /^\.folio-.+\.part$/.test(n)) && !dir.includes(name), `${name} (1 MB) is being written, under another name until it is whole (${dir.filter((n) => n.startsWith('.')).join(', ')})`];
  });
  await check('quit: something is left for the page to save while the app quits', async () => {
    const m = lastBook;
    const from = lastFrom;
    // The last turn is not waited out. The page saves the place 0.6 s after a leaf has landed (js/reader.js); the
    // app will be gone long before that, so only the save it asks the page for while quitting can keep the place.
    const before = JSON.stringify(app.reader.spreadPages());
    await h.key('ArrowRight');
    await h.waitFor(() => JSON.stringify(app.reader.spreadPages()) !== before, 6000, 'the page to turn');
    const landed = performance.now();
    const here = app.reader.spreadPages();
    const waiting = !!app.reader._saveT;
    const token = `selftest-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const keep = { token, books: app.metas.map((x) => x.fileName).sort(), spread: here, storedSpread: m.spread, at: new Date().toISOString(), slow, out: h.env.out, runFolder: h.env.runFolder, planted: PLANTED };
    localStorage.setItem(KEEP, JSON.stringify(keep));
    // What is still unsaved at the moment the app asks (the page's saveNow) is noted for the next launch to read;
    // that this note itself is there then shows that localStorage written while quitting is kept too.
    const saveNow = app.saveNow;
    app.saveNow = function (...args) {
      if (!keep.asked) {
        keep.asked = { msAfterTheTurn: Math.round(performance.now() - landed), placeStillUnsaved: !!app.reader._saveT, storedSpread: m.spread };
        localStorage.setItem(KEEP, JSON.stringify(keep));
      }
      return saveNow.apply(this, args);
    };
    facts.left = keep;
    return [waiting && here.left === from.left + 4 && m.spread !== here.left / 2,
      `turned from pages ${from.left}|${from.right} to ${here.left}|${here.right} of the first book; the place on record is still spread ${m.spread}, its save waiting: ${waiting}. The window is closed now; the next launch looks for all of it.`];
  });
};

/** Whatever panel of the page is open is closed, and the keyboard is the page's again. */
async function closePanels() {
  for (let i = 0; i < 3; i++) {
    const a = document.activeElement;
    if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA')) a.blur();
    if (!app.ui.panelMode) break;
    app.ui.closePanel();
    await h.sleep(150);
  }
}

// ====================================================================================================== second launch
const again = async () => {
  let keep = null;
  await check('persistence: localStorage is still there', async () => {
    keep = JSON.parse(localStorage.getItem(KEEP) || 'null');
    return [!!keep && typeof keep.token === 'string', keep ? `written at ${keep.at}, read back now` : `${KEEP} is gone`];
  });
  await check('persistence: the books are still in the library (IndexedDB)', async () => {
    const names = app.metas.map((m) => m.fileName).sort();
    return [names.length === 5 && BOOKS.every((b) => names.includes(b)) && (!keep || JSON.stringify(keep.books) === JSON.stringify(names)), names.join(', ')];
  });
  await check('quit: what the page saved while the app was quitting is there (the place in the book)', async () => {
    const m = meta('fixture-outline.pdf');
    const stored = m.spread;
    await openBook('fixture-outline.pdf');
    const here = app.reader.spreadPages();
    const asked = (keep && keep.asked) || null;
    return [!!keep && !!asked && asked.placeStillUnsaved === true && stored === keep.spread.left / 2 && here.left === keep.spread.left && here.right === keep.spread.right,
      `the book opens at pages ${here.left}|${here.right} (left at ${keep ? keep.spread.left + '|' + keep.spread.right : '?'}); spread on record ${stored}` +
        (asked ? `, was ${asked.storedSpread} when the app asked the page to save, ${asked.msAfterTheTurn} ms after the last turn and before the page's own timer (600 ms): still unsaved then ${asked.placeStillUnsaved}; the note of this was written to localStorage during the quit and is here` : '; no note from the moment of quitting was found')];
  });
  await check('persistence: the book\'s bytes are whole (its pages still have their text, and it is drawn: again-open-spread.png)', async () => {
    const pages = await bookText();
    const all = pages.length === 40 && pages.every((t, i) => String(t || '').includes('marker' + pad3(i + 1)));
    const pic = await h.look('again-open-spread');
    return [all && pic.colors >= 20, `${pages.length} pages, each with its own word; picture ${pic.colors} colours`];
  });
  await closeBook();
  await check('persistence: a text book set by the typesetter still opens', async () => {
    await openBook('fixture-book.txt');
    const pages = await bookText();
    const text = pages.join(' ');
    await closeBook();
    return [[1, 2, 3, 4, 5, 6].every((n) => text.includes('bookmark' + pad3(n))), `${pages.length} pages, with bookmark001 … bookmark006`];
  });
  await check('snapshots: the one made at launch (--test-snapshots) holds the library as it was left', async () => {
    const s = h.env.launchSnapshot;
    if (!s) return [false, 'no snapshot was asked for at launch (run with --test-snapshots DIR)'];
    const inside = s.created ? await h.native('list', { path: `${s.root}/${s.created}`, deep: true }) : [];
    const blobs = inside.filter((p) => /\.blob$/.test(p));
    const db = inside.find((p) => /IndexedDB\.sqlite3$/.test(p));
    const stat = blobs[0] ? await h.native('stat', { path: `${s.root}/${s.created}/${blobs[0]}` }) : {};
    const readme = await h.native('stat', { path: `${s.root}/README.txt` });
    facts.launchSnapshot = s;
    return [!!s.created && !s.error && !!db && blobs.length >= 5 && stat.mayShareFileContent === true && readme.exists && s.source === h.env.dataDirectory,
      `"${s.created}" made before the page loaded: ${s.files} files, ${kb(s.bytes)}, ${s.milliseconds} ms, ${blobs.length} files of book bytes, clones: ${stat.mayShareFileContent}; README.txt there: ${readme.exists}`];
  });
  await check('quit: the file that was on its way when the window was closed is whole (the app waited for it)', async () => {
    const slow = keep && keep.slow;
    if (!slow) return [false, 'the first launch left no note of it'];
    const got = await h.native('sha256', { path: slow.path }).catch(() => null);
    const dir = await h.native('list', { path: slow.path.slice(0, slow.path.lastIndexOf('/')) });
    let how = {};
    try {
      how = JSON.parse(await h.native('readText', { path: `${keep.out}/result.json` })).result.quit || {};
    } catch (_) {}
    const waited = Array.isArray(how.waitedForSaves) && how.waitedForSaves.length === 1;
    return [!!got && got.size === slow.size && got.sha256 === slow.sha256 && !dir.some((n) => /\.part$/.test(n)) && waited && how.flushed === true && !how.savesCancelled,
      `${got ? got.size : 0} of ${slow.size} bytes, SHA-256 ${got && got.sha256 === slow.sha256 ? 'the same' : 'DIFFERENT'}; no half-written file beside it; the first launch waited ${how.waitedForSavesMilliseconds} ms for ${JSON.stringify(how.waitedForSaves)} after the page had saved (${how.flushed}, ${how.savedInMilliseconds} ms)`];
  });
  await check('preferences: what the first launch added to the app\'s preferences is gone, and its folder of files on their way too', async () => {
    const keys = (await h.native('defaults')).keys;
    const run = keep && keep.runFolder ? await h.native('stat', { path: keep.runFolder }) : null;
    return [!!keep && !!keep.planted && !keys.includes(keep.planted) && !!run && run.exists === false && h.env.runFolder !== keep.runFolder, `${keep && keep.planted} is ${keys.includes(keep && keep.planted) ? 'STILL THERE' : 'gone'} (keys now: ${keys.join(', ') || 'none'}); ${keep && keep.runFolder ? keep.runFolder.replace(/^\/Users\/[^/]+/, '~') : '?'} exists: ${run && run.exists}`];
  });
  await check('page: no console errors', async () => {
    const bad = await consoleTrouble();
    return [!bad.length, bad.length ? bad.map((c) => `${c.level}: ${c.text}`).join(' | ').slice(0, 900) : `${(await h.console()).length} console lines, none an error`];
  });
};

// ====================================================================================================== launches for one thing each
const verdict = () => {
  facts.dataDirectory = h.env.dataDirectory;
  const failed = h.checks.filter((c) => !c.pass);
  return { ok: failed.length === 0, phase, passed: h.checks.length - failed.length, failed: failed.length, checks: h.checks, facts };
};
const one = {
  /** WebKit's process that holds the library's databases ends. The page stays as it is, opens them anew and does again
   *  what failed (js/idb.js): nothing is lost, before or after. */
  async storage() {
    await h.importFixture('fixture-outline.pdf');
    await openBook('fixture-outline.pdf', 9);
    await h.sleep(1200);
    const id = app.reader.meta.id;
    const at = JSON.stringify(app.reader.spreadPages());
    // (read over a connection of the test's own, so that it is what is on the disk and not what the page remembers)
    const kept = () =>
      new Promise((resolve, reject) => {
        const q = indexedDB.open('folio-library');
        q.onerror = () => reject(q.error);
        q.onsuccess = () => {
          const get = q.result.transaction('books').objectStore('books').get(id);
          get.onsuccess = () => (q.result.close(), resolve(get.result));
          get.onerror = () => (q.result.close(), reject(get.error));
        };
      });
    await onPurpose(async () => {
      await h.native('loseStorage');
      await check('storage: the process that holds the databases ends: the page is not loaded anew and stays where it is', async () => {
        await h.sleep(1500);
        const now = JSON.stringify(app.reader.spreadPages());
        return [window.folio === app && app.reader.isOpen && now === at, `open at ${now}, before ${at}`];
      });
      await check('storage: what is done afterwards is kept, and so is what was there before', async () => {
        app.reader.toggleBookmark();
        const flag = app.reader.meta.bookmarks.slice();
        const now = await turn('ArrowRight');
        await h.sleep(1500);
        const said = await h.native('flush');
        const rec = await kept();
        return [
          said === true && !!rec && flag.length === 1 && JSON.stringify(rec.bookmarks) === JSON.stringify(flag) && rec.spread === app.reader.meta.spread && rec.title === app.reader.meta.title,
          `asked whether everything is saved, the page says ${said ? 'yes' : 'no'}; in the database: flags ${JSON.stringify(rec && rec.bookmarks)}, spread ${rec && rec.spread} (pages ${now.left || ''} ${now.right || ''})`,
        ];
      });
    });
  },

  /** The page's process ends four times in a row: after the fourth the app stops starting it and tries again later
   *  (here after four seconds, outside tests after a minute). The app makes the checks. */
  async crashes() {
    await h.importFixture('fixture-book.txt');
    await h.native('crashPage', { times: 4, retryAfter: 4 });
    await forGood();
  },

  /** kill: the app is told to stop while the page is busy for nine seconds and cannot answer. The app makes the check. */
  async signal() {
    await h.importFixture('fixture-book.txt');
    await h.quit(verdict(), 'signal', { busy: 9000 });
  },

  /** The two ways a person quits. That the app is really gone afterwards run-selftest.sh sees: one that stays is stopped, and fails. */
  async 'quit-key'() {
    await check('quit: Command-Q is asked for, through the menu bar', async () => [!!app, 'the page is up']);
    await h.quit(verdict(), 'key', { busy: 9000 });
  },
  async 'quit-dock'() {
    await check('quit: the system asks the app to quit, as the Dock does', async () => [!!app, 'the page is up']);
    await h.quit(verdict(), 'dock');
  },

  /** Started with --break-offline-rule once. */
  async rule() {
    await check('offline rule: when it cannot be made, it is made once more in a new folder, and only then is the page loaded', async () => {
      const blocked = await failsToLoad(fetch('http://127.0.0.1:9/x'));
      return [h.env.offlineRuleTries === 2 && h.env.offlineRule === true && blocked, `made at try ${h.env.offlineRuleTries}; in place ${h.env.offlineRule}; a fetch out of the app fails: ${blocked}`];
    });
  },

  /** The app quits while a file is being saved, and the person does not want to wait (a test's answer: quit). */
  async 'quit-cancel'() {
    const file = await megabyte();
    const name = 'given-up-while-quitting.bin';
    await h.native('saveOptions', { forceCopy: true, pieceDelay: 0.25, pieceSize: 65536, quit: 'quit' });
    window.folioNative.saveFile(file.blob, name);
    await h.waitFor(async () => (await h.native('saveOptions', {})).inFlight.length === 1, 5000, 'the save to be on its way');
    await check('quit: a file is on its way when the app is told to quit (the person will not wait for it)', async () => {
      const dir = await h.native('list', { path: h.env.saved });
      return [dir.some((n) => /^\.folio-.+\.part$/.test(n)) && !dir.includes(name), `being written as ${dir.join(', ')}`];
    });
    await h.quit(verdict(), 'terminate');
  },

  /** For launches in which the app must not let the page come up (run-selftest.sh: Lockdown Mode). */
  async never() {
    await check('this launch was not to bring the page up', async () => [false, 'the page came up, and its script ran']);
  },

  /** A file is being saved, and the script waits to be killed (run-selftest.sh does that, as a crash would). */
  async hang() {
    const file = await megabyte();
    await h.native('saveOptions', { forceCopy: true, pieceDelay: 0.5, pieceSize: 20000 });
    window.folioNative.saveFile(file.blob, 'never-finished.bin');
    await h.waitFor(async () => (await h.native('saveOptions', {})).inFlight.length === 1, 5000, 'the save to be on its way');
    const part = (await h.native('list', { path: h.env.saved })).find((n) => /^\.folio-.+\.part$/.test(n));
    h.log(`HANG|${h.env.runFolder}|${h.env.saved}/${part}`);
    await forGood();
  },

  /** The launch after the killed one: started with --arg part=FILE --arg run=FOLDER. */
  async swept() {
    await check('sweep: what a run that was killed left behind (its half-written file, its folder of files on their way) is removed at the next launch', async () => {
      const part = await h.native('stat', { path: h.args.part || '/nothing' });
      const run = await h.native('stat', { path: h.args.run || '/nothing' });
      return [!!h.args.part && !!h.args.run && part.exists === false && run.exists === false && h.args.run !== h.env.runFolder,
        `${(h.args.part || '?').replace(/^.*\//, '')} exists: ${part.exists}; ${(h.args.run || '?').replace(/^\/Users\/[^/]+/, '~')} exists: ${run.exists} (this launch's own is ${h.env.runFolder.replace(/^.*\//, '')})`];
    });
  },
};

// ======================================================================================================
if (phase === 'first') await first();
else if (phase === 'again') await again();
else if (one[phase]) await one[phase]();
else throw new Error(`no such phase: ${phase}`);

const result = verdict();
h.log(`${result.passed} of ${h.checks.length} checks passed${result.failed ? '; FAILED: ' + h.checks.filter((c) => !c.pass).map((c) => c.check).join(' | ') : ''}`);
// The first launch ends the way the app ends for a person: its window is closed, the page is asked to save, the app
// quits. The second launch finds out whether that worked.
if (phase === 'first') await h.quit(result, 'close');
return result;
