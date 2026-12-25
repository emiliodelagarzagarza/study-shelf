// What is kept by name (js/prefs.js): a browser never says that it could not write it, so it is written once more later.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

/** A localStorage as WebKit's: it writes only what is another value than before, and on a full disk nothing gets there. */
class Fake {
  constructor(saved = {}) {
    Object.defineProperty(this, 'disk', { value: { ...saved }, writable: true });
    Object.defineProperty(this, 'full', { value: false, writable: true });
    Object.defineProperty(this, 'sent', { value: [], writable: true });
    Object.assign(this, saved);
  }
  getItem(k) {
    return Object.hasOwn(this, k) ? this[k] : null;
  }
  setItem(k, v) {
    if (this.getItem(k) === String(v)) return;
    this[k] = String(v);
    this.sent.push(k);
    if (!this.full) this.disk[k] = String(v);
  }
  removeItem(k) {
    if (!Object.hasOwn(this, k)) return;
    delete this[k];
    this.sent.push(k);
    if (!this.full) delete this.disk[k];
  }
}
let heard;
let prefs;
let n = 0;
const fresh = async (saved) => {
  globalThis.localStorage = new Fake(saved);
  heard = null;
  globalThis.addEventListener = (type, fn) => type === 'storage' && (heard = fn);
  prefs = await import(`../../js/prefs.js?${++n}`);
};
beforeEach(() => fresh({ 'folio.theme': 'dark', 'folio.old': 'x', other: 'not ours' }));

test('read, set, taken out', () => {
  assert.equal(prefs.get('folio.theme'), 'dark');
  assert.equal(prefs.get('folio.none'), null);
  prefs.set('folio.theme', 'light');
  prefs.set('folio.minutes', 25);
  prefs.set('folio.old', null);
  assert.deepEqual([prefs.get('folio.theme'), prefs.get('folio.minutes'), prefs.get('folio.old')], ['light', '25', null]);
  assert.deepEqual(localStorage.disk, { 'folio.theme': 'light', 'folio.minutes': '25', other: 'not ours' });
  assert.deepEqual(prefs.all('folio.'), { 'folio.theme': 'light', 'folio.minutes': '25' });
});

test('set on a full disk: written once there is room, also what was taken out', () => {
  localStorage.full = true;
  prefs.set('folio.theme', 'light');
  prefs.set('folio.shelves', '[1]');
  prefs.set('folio.old', null);
  assert.deepEqual(localStorage.disk, { 'folio.theme': 'dark', 'folio.old': 'x', other: 'not ours' });
  localStorage.full = false;
  prefs.set('folio.theme', 'light'); // (the same again: the browser does not write it)
  assert.equal(localStorage.disk['folio.theme'], 'dark');
  prefs.again();
  assert.deepEqual(localStorage.disk, { 'folio.theme': 'light', 'folio.shelves': '[1]', other: 'not ours' });
  assert.deepEqual(prefs.all('folio.'), { 'folio.theme': 'light', 'folio.shelves': '[1]' });
});

test('the browser threw away what it could not write: it is known here all the same', () => {
  localStorage.full = true;
  prefs.set('folio.shelves', '[1]');
  delete localStorage['folio.shelves'];
  assert.equal(prefs.get('folio.shelves'), '[1]');
  assert.deepEqual(prefs.all('folio.'), { 'folio.theme': 'dark', 'folio.old': 'x', 'folio.shelves': '[1]' });
  if (heard) heard({ key: 'folio.shelves', newValue: null });
  localStorage.full = false;
  prefs.again();
  assert.equal(localStorage.disk['folio.shelves'], '[1]');
});

test('what was only read is left alone', () => {
  prefs.get('folio.theme');
  localStorage.sent.length = 0;
  prefs.again();
  assert.deepEqual(localStorage.sent, []);
});

test('changed in another tab: that counts', () => {
  prefs.set('folio.theme', 'light');
  localStorage.setItem('folio.theme', 'oak');
  heard({ key: 'folio.theme', newValue: 'oak' });
  assert.equal(prefs.get('folio.theme'), 'oak');
  prefs.again();
  assert.equal(prefs.get('folio.theme'), 'oak');
});

test('no storage at all: what was set holds until the app is quit', async () => {
  globalThis.localStorage = { getItem() { throw new Error('no'); }, setItem() { throw new Error('no'); }, removeItem() { throw new Error('no'); } };
  assert.equal(prefs.get('folio.theme'), null);
  prefs.set('folio.theme', 'light');
  assert.equal(prefs.get('folio.theme'), 'light');
  prefs.again();
  assert.equal(prefs.get('folio.theme'), 'light');
});
