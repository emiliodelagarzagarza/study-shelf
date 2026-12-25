// timeout 100
// Files that are read from the database and written there again (WebKit loses those: js/store.js, copyOf). First they are made.
const m = await read('fixture-outline.pdf', 12);
const pic = await reader.snipPicture(12, [0.1, 0.1, 0.6, 0.3]);
const pic2 = await reader.snipPicture(12, [0.1, 0.4, 0.6, 0.6]);
await app.study.addCard({ book: m.id, page: 12, front: { t: 'moved' }, back: { t: 'x' }, pics: { f: pic } });
await app.study.addCard({ book: m.id, page: 12, front: { t: 'both' }, back: { t: 'y' }, pics: { f: pic, b: pic2 } });
await shut();
await book('fixture-book.txt');
// a page of a scan, kept as a picture two days ago
const store = await import('/js/pagestore.js');
const c = document.createElement('canvas');
c.width = 300;
c.height = 400;
c.getContext('2d').fillRect(20, 20, 200, 300);
const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
const real = Date.now;
Date.now = () => real() - 2 * 864e5;
h.check('a page is kept', await store.put('scan', 7, 400, blob, null));
Date.now = real;
await h.sleep(500);
same('two cards with their pictures', (await stored('folio-study', 'pics')).length, 3);
