// provokes import
// A PDF whose maker only limited what may be done with it is read like any other. One that asks for a password is not taken,
// and it is said why.
const from = (name) => h.native('openFiles', { paths: [h.fixturePath(name)] });
await from('locked.pdf');
await h.waitFor(() => reader.isOpen && reader.phase === 'reading', 20000, 'the limited one to lie open').catch(() => {});
h.check('one that only limits copying opens', reader.isOpen && reader.meta.fileName === 'locked.pdf', [reader.isOpen, words('#toast')]);
await shut();
const said = [];
const eye = new MutationObserver(() => said.push(words('#toast')));
eye.observe($('#toast'), { childList: true, subtree: true, characterData: true, attributes: true });
await from('sealed.pdf');
await h.waitFor(() => said.some((s) => /read/.test(s)), 10000, 'the word about the other').catch(() => {});
eye.disconnect();
h.check('one that asks for a password: it is said why it is not taken', said.some((s) => /read sealed\.pdf \(it asks for a password\)/.test(s)), said);
same('and it is not in the library', app.metas.map((m) => m.fileName), ['locked.pdf']);
h.check('nothing is opened', !reader.isOpen);
