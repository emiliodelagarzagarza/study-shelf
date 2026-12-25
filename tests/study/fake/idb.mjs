// A stand-in for IndexedDB, just enough of it to run js/study/db.js in node: databases with stores and indexes,
// transactions that run one after the other in the order they were made and keep all or nothing, requests answered
// later, values copied as the real thing copies them (structuredClone). Written for these tests only; it is not an engine.
// failWrites: true, or a function that is given the store's name.
export function install(global = globalThis) {
  const dbs = new Map(); // name → { version, stores: Map(name → { keyPath, rows: Map, indexes: Map(name → keyPath) }), queue: [] , busy }
  const fake = { failOpen: false, failWrites: false, opens: 0, closes: 0, txs: [], dbs };
  const later = (fn) => setImmediate(fn);

  class Req {
    constructor() {
      this.result = undefined;
      this.error = null;
      this.onsuccess = this.onerror = null;
    }
  }

  function pump(d) {
    if (d.busy) return;
    const t = d.queue[0];
    if (!t) return;
    d.busy = true;
    t.active = true;
    // (all or nothing: it works on copies taken when its turn comes, put in place when it is through)
    t.work = new Map(t.names.map((n) => [n, new Map(d.stores.get(n).rows)]));
    t.step();
  }

  class Tx {
    constructor(d, names, mode) {
      this.d = d;
      this.names = names;
      this.mode = mode;
      this.todo = [];
      this.over = false;
      this.committed = false;
      this.active = false;
      this.error = null;
      this.oncomplete = this.onerror = this.onabort = null;
      this.work = null;
      this.said = { names, mode, file: false };
      fake.txs.push(this.said);
    }

    objectStore(name) {
      if (!this.names.includes(name)) throw Object.assign(new Error(`no store ${name} in this transaction`), { name: 'NotFoundError' });
      const meta = this.d.stores.get(name);
      const rows = () => this.work.get(name);
      const ask = (fn, writes = false) => {
        if (this.over || this.committed) throw Object.assign(new Error('the transaction is over'), { name: 'TransactionInactiveError' });
        if (writes && this.mode !== 'readwrite') throw Object.assign(new Error('read only'), { name: 'ReadOnlyError' });
        const req = new Req();
        this.todo.push({ req, fn, writes, name });
        return req;
      };
      return {
        put: (value) => {
          const copy = structuredClone(value); // (throws for what cannot be kept, as the real one does)
          if (copy.blob instanceof Blob) this.said.file = true;
          const key = copy[meta.keyPath];
          if (typeof key !== 'string' && typeof key !== 'number') throw Object.assign(new Error('no key'), { name: 'DataError' });
          return ask(() => void rows().set(key, copy), true);
        },
        delete: (key) => ask(() => void rows().delete(key), true),
        get: (key) => ask(() => (rows().has(key) ? structuredClone(rows().get(key)) : undefined)),
        getAll: () => ask(() => [...rows().keys()].sort().map((k) => structuredClone(rows().get(k)))),
        index: (iname) => {
          const path = meta.indexes.get(iname);
          if (!path) throw Object.assign(new Error(`no index ${iname}`), { name: 'NotFoundError' });
          const of = (range) => [...rows().entries()].filter(([, v]) => v[path] === range.only).sort(([a], [b]) => (a < b ? -1 : 1));
          return { getAllKeys: (range) => ask(() => of(range).map(([k]) => k)), getAll: (range) => ask(() => of(range).map(([, v]) => structuredClone(v))) };
        },
      };
    }

    commit() {
      this.committed = true;
    }

    abort() {
      if (this.over) return;
      this.todo = [];
      this.end(Object.assign(new Error('aborted'), { name: 'AbortError' }));
    }

    step() {
      later(() => {
        if (this.over) return;
        const next = this.todo.shift();
        if (!next) return this.end(null);
        const { req, fn, writes, name } = next;
        if (writes && (typeof fake.failWrites === 'function' ? fake.failWrites(name) : fake.failWrites)) {
          req.error = Object.assign(new Error('no room'), { name: 'QuotaExceededError' });
          if (req.onerror) req.onerror({ target: req });
          return this.end(req.error);
        }
        req.result = fn();
        try {
          if (req.onsuccess) req.onsuccess({ target: req });
        } catch (err) {
          return this.end(err);
        }
        this.step();
      });
    }

    end(err) {
      this.over = true;
      this.error = err;
      if (!err) for (const [n, rows] of this.work) this.d.stores.get(n).rows = rows;
      this.d.queue.shift();
      this.d.busy = false;
      later(() => {
        if (err) this.onabort && this.onabort({ target: this });
        else this.oncomplete && this.oncomplete({ target: this });
        pump(this.d);
      });
    }
  }

  class DB {
    constructor(d) {
      this.d = d;
      this.objectStoreNames = { contains: (n) => d.stores.has(n) };
    }
    createObjectStore(name, { keyPath }) {
      const s = { keyPath, rows: new Map(), indexes: new Map() };
      this.d.stores.set(name, s);
      return { createIndex: (iname, path) => void s.indexes.set(iname, path) };
    }
    transaction(names, mode = 'readonly') {
      for (const n of names) if (!this.d.stores.has(n)) throw Object.assign(new Error(`no store ${n}`), { name: 'NotFoundError' });
      const t = new Tx(this.d, names, mode);
      this.d.queue.push(t);
      later(() => pump(this.d));
      return t;
    }
    close() {
      fake.closes++;
    }
  }

  global.IDBKeyRange = { only: (v) => ({ only: v }) };
  global.indexedDB = {
    open(name, version) {
      fake.opens++;
      const req = new Req();
      req.onupgradeneeded = req.onblocked = null;
      later(() => {
        if (fake.failOpen) {
          req.error = Object.assign(new Error('The operation is insecure'), { name: 'SecurityError' });
          return req.onerror && req.onerror({ target: req });
        }
        let d = dbs.get(name);
        if (d && version && version < d.version) {
          // (a database made by something newer: asked for at an older version, it does not open)
          req.error = Object.assign(new Error('The requested version is less than the existing version'), { name: 'VersionError' });
          return req.onerror && req.onerror({ target: req });
        }
        const fresh = !d;
        if (!d) dbs.set(name, (d = { version: 0, stores: new Map(), queue: [], busy: false }));
        req.result = new DB(d);
        if (version && version > d.version) {
          d.version = version;
          req.onupgradeneeded && req.onupgradeneeded({ target: req });
        } else if (fresh) d.version = 1;
        req.onsuccess && req.onsuccess({ target: req });
      });
      return req;
    },
  };
  return fake;
}
