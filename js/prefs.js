// What is kept by name: the settings, and the names and the order of your shelves. (study)
//
// A browser writes these (localStorage) a moment later, and never says that it could not. On a full disk a value is there until
// the app is quit and gone at the next start, or it is gone at once. So what was set since the app began is known here as
// well, and is written once more when saving works again (main.js: unsaved).

const mine = new Map(); // a name → what it was last set to here (null: taken out)

/** What is kept under this name, or null. */
export function get(key) {
  if (mine.has(key)) return mine.get(key);
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Keep this under this name. (null: nothing any more) */
export function set(key, value) {
  value = value == null ? null : String(value);
  mine.set(key, value);
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* not remembered */
  }
}

/** All that begins with `start`: { name: what is kept under it }. */
export function all(start) {
  const out = {};
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(start)) out[key] = localStorage.getItem(key);
  } catch {}
  for (const [key, value] of mine) {
    if (!key.startsWith(start)) continue;
    if (value === null) delete out[key];
    else out[key] = value;
  }
  return out;
}

/** What was set here, written once more. (What is there already is not written again: so it is taken out first.) */
export function again() {
  for (const [key, value] of mine)
    try {
      localStorage.removeItem(key);
      localStorage.setItem(key, value ?? '');
      if (value === null) localStorage.removeItem(key);
    } catch {}
}

// (in a browser it may be changed in another tab as well: then that counts)
if (globalThis.addEventListener)
  addEventListener('storage', (e) => {
    if (e.key === null) mine.clear();
    else if (e.newValue !== null) mine.delete(e.key);
  });
