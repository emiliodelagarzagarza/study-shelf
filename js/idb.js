// A database and the one connection to it that everything uses, opened when it is first asked for. (study)
//
// A browser keeps its databases in a process of their own. Should that process end (it is rare), the connection is dead for
// good, while a new one works at once. So whatever fails because of it is done once more over a new connection: without
// this nothing was saved any more until the app was started again, and nothing said so. Doing a thing twice does no harm,
// for all that is ever asked of these databases is to read, to put and to delete.
//
// The files (Blobs) a page holds in its hands were in that process too, and are lost with it. Should one of those be put
// into a database, WebKit says that it cannot, and never ends that transaction: everything after it would wait for ever.
// So whatever fails is called off by hand and its connection closed, which sets the database free (either alone does not).
// And a connection does not close while anything else is under way on it, and that waits for the database: so what puts a
// file in has a connection of its own (alone).
//
// The one that everything else uses is closed only when it has gone. On a full disk nothing can be written, and no database
// that is shut can be opened either (WebKit has to write for that): but over a connection that is open everything can still
// be read, and it writes again as soon as there is room.

const TRIES = 3;

/** Did this fail because the connection was gone? (It is told by what was under way, by what is asked for afterwards, by
 *  a new connection that is asked for in the same moment, and by a file that was to be written.) */
export const gone = (err) => !!err && (err.name === 'InvalidStateError' || /server lost|connection is clos|internal error|preparing blob/i.test(err.message || ''));

/** … or because a file could not be read any more? */
export const lost = (err) => !!err && (['NotFoundError', 'NotReadableError'].includes(err.name) || gone(err));

/**
 * make(db): the stores of a new one. → use(work): work(db) gives a promise, whose outcome is given back; it is asked for
 * again if the connection was lost under it. (Of the database it gets what it needs: db.transaction.) alone: over a
 * connection of its own, for work that puts files in.
 */
export function database(name, version, make) {
  let link = null; // { db (a promise), closed }

  const open = (alone) => {
    if (link && !alone) return link;
    const mine = { db: null, closed: false };
    if (!alone) link = mine;
    const forget = () => link === mine && (link = null);
    mine.db = new Promise((resolve, reject) => {
      const here = (db) => {
        db.onclose = () => {
          mine.closed = true;
          forget();
        };
        resolve(db);
      };
      const req = indexedDB.open(name, version);
      req.onupgradeneeded = () => make(req.result);
      req.onsuccess = () => here(req.result);
      req.onblocked = () => reject(new Error('blocked'));
      req.onerror = () => {
        // a newer version of the database (from a newer Folio) still opens, at its own version
        if (!req.error || req.error.name !== 'VersionError') return reject(req.error);
        const again = indexedDB.open(name);
        again.onsuccess = () => here(again.result);
        again.onerror = () => reject(again.error);
      };
    });
    mine.db.catch(forget); // (whoever asks next tries again)
    return mine;
  };

  return async (work, alone = false) => {
    for (let n = 1; ; n++) {
      const mine = open(alone);
      const begun = [];
      const shut = () => mine.db.then((db) => db.close(), () => {}); // (what is under way on it is still finished)
      try {
        const db = await mine.db;
        const transaction = (...what) => {
          const t = db.transaction(...what);
          begun.push(t);
          return t;
        };
        const got = await work({ transaction });
        if (alone) shut();
        return got;
      } catch (err) {
        for (const t of begun)
          try {
            t.abort();
          } catch {} // (it is over already)
        const over = mine.closed || gone(err);
        if (alone || over) {
          if (link === mine) link = null;
          shut();
        }
        if (n === TRIES || !over) throw err;
        if (n > 1) await new Promise((go) => setTimeout(go, 200)); // (at once the first time: the app may be closing)
      }
    }
  };
}
