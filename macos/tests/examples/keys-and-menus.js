// Example driver script: real keys, and which of them the menu bar gets.
//
//   "macos/build.noindex/Study Shelf.app/Contents/MacOS/Folio" --profile example --run-js macos/tests/examples/keys-and-menus.js --out "$TMPDIR/folio-example"
//
// h.key sends a real key event the way AppKit delivers one: a key with Command goes to the window and the page
// first, then to the menu bar if the page left it. In a test the menu commands that would end or hide the app
// (Quit, Close Window, Hide, Minimize, Reload, Enter Full Screen) only write their name to a log:
// h.native('menuLog'). The answer of h.key says which way the key went ("route").

const app = window.folio;
const book = app.metas.find((m) => m.fileName === 'fixture-outline.pdf') || (await h.importFixture('fixture-outline.pdf'));
await h.openBook(book, 1);

// m alone is the page's (its magnifier); Command-M is Window > Minimize and must not reach the page
const magnifier = app.magnifier.enabled;
await h.key('m', { meta: true });
h.check('Command-M went to the menu bar', (await h.native('menuLog')).includes('minimize') && app.magnifier.enabled === magnifier);
await h.key('m');
h.check('m went to the page', app.magnifier.enabled === !magnifier);
await h.key('m');

// Command-F is the page's: its search field takes the keyboard, and what is typed lands there
const find = await h.key('f', { meta: true });
await h.waitFor(() => document.activeElement && document.activeElement.id === 'f-q', 5000, 'the search field');
await h.type('marker009');
await h.key('Enter');
const search = await h.waitFor(() => app.reader.search && app.reader.search.hits.length && app.reader.search, 10000, 'a find');
h.check('Command-F, typing and Return found the word', search.hits[0].n === 9, `page ${search.hits[0].n}; the key went by "${find.route}"`);
await h.key('Escape');

return { ok: h.checks.every((c) => c.pass), menu: await h.native('menuLog'), commands: (await h.native('menuItems')).map((i) => `${i.menu} > ${i.title}`), checks: h.checks };
