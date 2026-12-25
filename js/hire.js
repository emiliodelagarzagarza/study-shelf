// Workers, and what they need of the app's own files. (study)
//
// When the process ends in which WebKit keeps the databases (idb.js), it also calls off every file of the app that is just on
// its way to the page, and tells nobody: neither the page, which goes on waiting for it, nor whoever asks for the same file
// afterwards, who is made to wait for that first load as well. The typesetter and pdf.js are fetched whenever they are needed.
// Caught by this, no text (or no PDF) could be opened any more until the app was started again.
//
// So a worker says a word as soon as it is there. One that does not is let go and another one taken, from another address:
// in the app folio://app/again-1/… are the same files (macos/Sources/SchemeHandler.swift). A browser needs no such thing.

const APP = 'folio://app/';
let turn = 0; // (how many addresses have been given up)
const addressNow = (url) => (turn ? String(url).replace(APP, `${APP}again-${turn}/`) : url);

/** Three seconds the first time, then six, and so on: on a busy computer it may only be slow. */
const patience = (n) => 1500 * 2 ** n;

/** What it comes to; null if that takes longer. */
const within = (what, ms) => {
  let late;
  const limit = new Promise((done) => {
    late = setTimeout(done, ms, null);
  });
  return Promise.race([what, limit]).finally(() => clearTimeout(late));
};

/** A worker that is there. (Of its own accord it has to say something once it is.) */
export async function hire(url, tries = 4) {
  for (let n = 1; ; n++) {
    const mine = turn;
    const worker = new Worker(addressNow(url), { type: 'module' });
    const word = new Promise((done) => {
      worker.addEventListener('message', () => done({}), { once: true });
      worker.addEventListener('error', (e) => done({ err: new Error(e.message || 'the worker could not start') }), { once: true });
    });
    const said = await within(word, patience(n));
    if (said && !said.err) return worker;
    worker.terminate();
    if (turn === mine) turn++;
    if (n >= tries) throw (said && said.err) || new Error('the worker does not start');
    await new Promise((go) => setTimeout(go, 100 * n));
  }
}

/** One of the app's files, its bytes: asked for again when it does not come. (fetch does not join another's load.) */
export async function bring(url, tries = 4) {
  for (let n = 1; ; n++) {
    const file = fetch(url).then((r) => {
      if (!r.ok) throw new Error(`${url} is missing`);
      return r.arrayBuffer();
    });
    const got = await within(file, patience(n));
    if (got) return got;
    file.catch(() => {});
    if (n >= tries) throw new Error(`${url} does not come`);
  }
}
