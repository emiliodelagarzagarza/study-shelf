// The connection to a database (js/idb.js): it may be lost under what is being done, and that is done once more then.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { database } from '../../js/idb.js';

let opens;
let next; // what the coming openings give: a connection, or an error
const connection = (over = {}) => ({
  onclose: null,
  closed: false,
  close() {
    this.closed = true;
  },
  transaction: () => 'a transaction',
  ...over,
});
const named = (name) => connection({ transaction: () => name });
globalThis.indexedDB = {
  open(name, version) {
    opens.push(version === undefined ? name : `${name} ${version}`);
    const req = {};
    const got = next.length ? next.shift() : connection();
    queueMicrotask(() => {
      if (got instanceof Error) {
        req.error = got;
        req.onerror();
      } else {
        req.result = got;
        if (got.fresh) req.onupgradeneeded();
        req.onsuccess();
      }
    });
    return req;
  },
};
const err = (name, message = '') => Object.assign(new Error(message), { name });
beforeEach(() => {
  opens = [];
  next = [];
});

test('one connection for everything, and the stores of a new database', async () => {
  const made = [];
  next = [connection({ fresh: true })];
  const over = database('a', 1, (db) => made.push(db));
  assert.deepEqual(await Promise.all([over(async (db) => db.transaction()), over(async () => 2)]), ['a transaction', 2]);
  assert.equal(await over(async () => 3), 3);
  assert.deepEqual(opens, ['a 1']);
  assert.equal(made.length, 1);
});

test('the connection was lost meanwhile: whoever asks next gets a new one', async () => {
  const first = named('of the first');
  next = [first];
  const over = database('a', 1, () => {});
  assert.equal(await over(async (db) => db.transaction()), 'of the first');
  first.onclose();
  assert.equal(await over(async (db) => db.transaction()), 'a transaction');
  assert.equal(opens.length, 2);
});

test('it is dead, and that has not been told yet: done once more over a new one', async () => {
  const dead = connection({
    transaction() {
      throw err('InvalidStateError', 'The database connection is closing.');
    },
  });
  next = [dead];
  const over = database('a', 1, () => {});
  assert.equal(await over(async (db) => db.transaction()), 'a transaction');
  assert.equal(opens.length, 2);
  dead.onclose(); // (told at last: the new one is not given up for it)
  await over(async () => 1);
  assert.equal(opens.length, 2);
});

test('it is lost while something is under way: that is done once more', async () => {
  const over = database('a', 1, () => {});
  let n = 0;
  const work = async () => {
    if (++n === 1) throw err('UnknownError', 'Connection to Indexed Database server lost. Refresh the page to try again');
    return 'kept';
  };
  assert.equal(await over(work), 'kept');
  assert.deepEqual([n, opens.length], [2, 2]);
  // … or it only says that it was given up, and that the connection has gone
  const first = connection();
  next = [first];
  const other = database('b', 1, () => {});
  n = 0;
  assert.equal(
    await other(async () => {
      if (++n > 1) return 'kept';
      first.onclose();
      throw err('AbortError');
    }),
    'kept',
  );
});

test('what fails for another reason is not tried again', async () => {
  const over = database('a', 1, () => {});
  let n = 0;
  await assert.rejects(over(async () => { n++; throw err('QuotaExceededError', 'full'); }), { name: 'QuotaExceededError' });
  assert.deepEqual([n, opens.length], [1, 1]);
  await assert.rejects(over(async () => { throw null; }), (e) => e === null); // (a transaction may give no reason)
  assert.equal(n, 1);
});

test('what puts a file in and failed is called off, and its connection closed: else WebKit lets nobody in after a file that cannot be read', async () => {
  const calls = [];
  const first = connection({
    transaction: (...a) => (calls.push(['begin', ...a]), { abort: () => calls.push(['abort']) }),
    close: () => calls.push(['close']),
  });
  next = [first];
  const over = database('a', 1, () => {});
  const failing = async (db) => {
    db.transaction(['files'], 'readwrite');
    throw err('QuotaExceededError', 'full');
  };
  await assert.rejects(over(failing, true), /full/);
  await new Promise((go) => setTimeout(go));
  assert.deepEqual(calls, [['begin', ['files'], 'readwrite'], ['abort'], ['close']]);
  assert.equal(opens.length, 1);
  assert.equal(await over(async (db) => db.transaction()), 'a transaction'); // the next one has a new connection
  assert.equal(opens.length, 2);
  // a transaction that is over cannot be called off: that is no matter
  next = [connection({ transaction: () => ({ abort() { throw err('InvalidStateError'); } }) })];
  const other = database('b', 1, () => {});
  await assert.rejects(other(async (db) => { db.transaction(); throw err('QuotaExceededError', 'full'); }), { name: 'QuotaExceededError' });
});

test('a full disk: what failed is called off, but the connection stays, for no other could be opened', async () => {
  const calls = [];
  let full = false;
  const first = connection({
    transaction(names, mode) {
      calls.push(mode);
      if (full && mode === 'readwrite') throw null; // (WebKit gives no reason)
      return { abort: () => calls.push('abort') };
    },
  });
  next = [first];
  const over = database('a', 1, () => {});
  const ask = (mode) => over(async (db) => db.transaction(['books'], mode) && 'done');
  assert.equal(await ask('readwrite'), 'done');
  full = true;
  next = [err('UnknownError', 'Unable to open database file on disk')]; // (what a new one would meet)
  await assert.rejects(ask('readwrite'), (e) => e === null);
  await assert.rejects(over(async (db) => { db.transaction(['books'], 'readonly'); throw err('UnknownError', 'no room'); }), /no room/);
  assert.equal(await ask('readonly'), 'done');
  full = false;
  assert.equal(await ask('readwrite'), 'done');
  await new Promise((go) => setTimeout(go));
  assert.deepEqual([first.closed, opens.length], [false, 1]);
  assert.deepEqual(calls, ['readwrite', 'readwrite', 'readonly', 'abort', 'readonly', 'readwrite']);
  // it goes all the same: the next one has a new one, as ever
  first.onclose();
  next = [connection()];
  assert.equal(await over(async (db) => db.transaction()), 'a transaction');
  assert.equal(opens.length, 2);
});

test('a file was lost while it was written: once more, for it is made anew each time', async () => {
  const lostFile = () => err('UnknownError', 'Error preparing Blob/File data to be stored in object store');
  const all = [connection(), connection(), connection()];
  next = [...all];
  const over = database('a', 1, () => {});
  let n = 0;
  const work = async () => {
    if (++n === 1) throw lostFile();
    return `file ${n}`;
  };
  assert.equal(await over(work, true), 'file 2');
  await new Promise((go) => setTimeout(go));
  assert.deepEqual(all.map((c) => c.closed), [true, true, false]);
  // one that is not made anew is lost every time: said after the third
  n = 0;
  await assert.rejects(over(async () => { n++; throw lostFile(); }, true), /preparing Blob/);
  assert.equal(n, 3);
});

test('what puts a file in has a connection of its own, and gives it back', async () => {
  const [shared, mine, bad] = [named('shared'), named('mine'), named('bad')];
  next = [shared, mine, bad];
  const over = database('a', 1, () => {});
  let go;
  const long = over((db) => new Promise((ok) => (go = () => ok(db.transaction())))); // (under way on the shared one all the time)
  assert.equal(await over(async (db) => db.transaction(), true), 'mine');
  await new Promise((ok) => setTimeout(ok));
  assert.deepEqual([shared.closed, mine.closed], [false, true]);
  // it fails: only its own is closed, and nobody else is sent away
  await assert.rejects(over(async () => { throw err('QuotaExceededError', 'full'); }, true), /full/);
  await new Promise((ok) => setTimeout(ok));
  assert.deepEqual([shared.closed, bad.closed], [false, true]);
  assert.equal(await over(async (db) => db.transaction()), 'shared');
  go();
  assert.equal(await long, 'shared');
  assert.equal(opens.length, 3);
});

test('the server says that it had an error of its own, in the moment it goes: done once more', async () => {
  next = [err('UnknownError', 'An internal error was encountered in the Indexed Database server')];
  const over = database('a', 1, () => {});
  assert.equal(await over(async () => 'kept'), 'kept');
  assert.equal(opens.length, 2);
});

test('three times, and no more', async () => {
  const over = database('a', 1, () => {});
  let n = 0;
  await assert.rejects(over(async () => { n++; throw err('InvalidStateError'); }), { name: 'InvalidStateError' });
  assert.equal(n, 3);
});

test('it cannot be opened: said to whoever asked, and tried again by the next', async () => {
  next = [err('UnknownError', 'no such luck')];
  const over = database('a', 1, () => {});
  await assert.rejects(over(async () => 1), /no such luck/);
  assert.equal(opens.length, 1);
  assert.equal(await over(async () => 2), 2);
  assert.equal(opens.length, 2);
});

test('a database made by a newer Folio opens at its own version', async () => {
  const newer = named('of the newer');
  next = [err('VersionError'), newer];
  const over = database('a', 1, () => {});
  assert.equal(await over(async (db) => db.transaction()), 'of the newer');
  assert.deepEqual(opens, ['a 1', 'a']);
  newer.onclose(); // (and is missed when it goes, like any other)
  next = [err('VersionError'), connection()];
  assert.equal(await over(async (db) => db.transaction()), 'a transaction');
});
