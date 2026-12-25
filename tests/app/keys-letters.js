// The letters that do something in a book and on the shelf, with Caps Lock on (they come as capitals then, without Shift).
const caps = (key) => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: key.toUpperCase(), code: `Key${key.toUpperCase()}`, bubbles: true, cancelable: true }));
const m = await read('fixture-outline.pdf', 6);
const tools = [];
for (const k of ['p', 'h', 'e']) {
  caps(k);
  await h.sleep(250);
  tools.push(reader.tool || null);
  caps(k);
  await h.sleep(250);
  tools.push(reader.tool || null);
}
h.check('P, H and E take a tool up and put it down', tools[0] && tools[2] && tools[4] && new Set(tools).size === 4 && [1, 3, 5].every((i) => tools[i] === null), JSON.stringify(tools));

// ---------------------------------------------------------------- a bookmark taken out and put in again
const s = reader.s;
reader.setBookmark(s, { name: 'Before the exam', color: 'blue' });
await h.sleep(300);
const was = [m.bookmarks, m.flagNames, m.flagColors];
caps('b');
await h.sleep(300);
same('B takes the bookmark out', [m.bookmarks.includes(s), m.flagNames, m.flagColors], [false, undefined, undefined]);
caps('b');
await h.sleep(300);
same('B again puts it back as it was, name and colour', [m.bookmarks, m.flagNames, m.flagColors], was);
reader.goToPage(12);
await still();
await h.key('b');
await h.sleep(300);
same('on another page it is a new one', [m.bookmarks.length, (m.flagNames || {})[reader.s]], [2, undefined]);
await h.sleep(600);
const kept = (await stored('folio-library', 'books')).find((x) => x.id === m.id);
same('and all of it is stored', [kept.bookmarks, kept.flagNames, kept.flagColors], [m.bookmarks, m.flagNames, m.flagColors]);
await shut();
caps('s');
await h.sleep(500);
same('on the shelf S shows the Study panel', ui.panelMode, 'study');
await h.key('Escape');
