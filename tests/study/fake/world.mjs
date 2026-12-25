// The page, as far as js/study/study.js looks at it, and an app with a few books: for running Study in node.
import { install } from './idb.mjs';

export function world({ native = true } = {}) {
  const fake = install();
  const kept = new Map();
  globalThis.localStorage = { getItem: (k) => (kept.has(k) ? kept.get(k) : null), setItem: (k, v) => void kept.set(k, String(v)) };
  // heard.window.focus() and the like: whoever listens for it is told
  const heard = { document: {}, window: {} };
  const listen = (where) => (type, fn) => {
    const was = heard[where][type];
    heard[where][type] = (e = {}) => {
      if (was) was(e);
      fn(e);
    };
  };
  globalThis.document = {
    hidden: false,
    get visibilityState() {
      return this.hidden ? 'hidden' : 'visible';
    },
    getElementById: () => null,
    addEventListener: listen('document'),
  };
  globalThis.window = globalThis;
  globalThis.addEventListener = listen('window');
  const badges = [];
  if (native) globalThis.folioNative = { setBadge: async (text) => (badges.push(text), true) };
  else delete globalThis.folioNative;
  return { fake, kept, heard, badges };
}

export const outline = () => [
  { title: 'Preface', page: null, depth: 0 },
  { title: '1 Sets', page: 1, depth: 0 },
  { title: '1.1 Elements', page: 1, depth: 1 },
  { title: '1.2 Subsets', page: 6, depth: 1 },
  { title: '2 Maps', page: 11, depth: 0 },
  { title: '2.1 Images', page: 11, depth: 1 },
  { title: '2.2 Inverses', page: 16, depth: 1 },
];

export function makeApp() {
  const told = [];
  const app = {
    metas: [
      { id: 'b1', title: 'Algebra', pages: 20, outline: outline(), shelf: 's-1', notes: [{ id: 'n1', page: 2, t: 'Why?', ask: true }, { id: 'n2', page: 3, t: 'Done', ask: true, answered: 5 }] },
      { id: 'b2', title: 'Notes', pages: 8, outline: [], shelf: null },
    ],
    reader: { isOpen: false, meta: null },
    ui: { onStudy: (kind, id) => void told.push([kind, id]) },
  };
  return { app, told };
}

export const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
