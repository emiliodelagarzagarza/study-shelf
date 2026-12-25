// timeout 90
// What is written in a field stays in it, and a key that is held down counts once: a title that is being typed while the
// book's contents arrive, a search emptied with Esc, a button clicked in the middle of a recall, B, P and Esc held down.
const other = await book('fixture-plain.pdf');
const m = await read('fixture-outline.pdf', 6);

// ---------------------------------------------------------------- held down
await h.key('b', { held: 9 });
await h.sleep(300);
same('B held down puts one bookmark in, and it stays', m.bookmarks, [reader.s]);
await h.key('p', { held: 8 });
await h.sleep(300);
same('P held down takes the pen up, and it stays up', reader.tool, 'pen');
await h.key('Escape');
await h.sleep(300);
ui.pokeChrome(60000);
await h.sleep(300);
await press('#now-btn');
await h.sleep(500);
const panel = ui.panelMode;
await h.key('Escape', { held: 14 });
await h.sleep(700);
same('Esc held down shuts the panel, and the book stays open', [panel, ui.panelMode, reader.isOpen, reader.phase], ['book', null, true, 'reading']);

// ---------------------------------------------------------------- a title, and the contents arrive meanwhile
const was = m.title;
ui.pokeChrome(60000);
await h.sleep(300);
await press('#details-btn');
await h.sleep(600);
await press('#f-title');
$('#f-title').setSelectionRange(999, 999);
const field = $('#f-title');
await h.type(' of cha');
ui.onOutline(reader.outline); // (as the reader calls it, once it has read them)
await h.sleep(120);
await h.type('nce');
same('the title goes on being typed', [document.activeElement === field, field.value], [true, `${was} of chance`]);
await h.key('Enter');
await h.waitFor(() => $('#f-title') && $('#f-title') !== field, 3000, 'the details to be drawn anew');
same('the field left, the title is kept, and the details are drawn anew', [m.title, $('#f-title').value], [`${was} of chance`, `${was} of chance`]);
ui.closePanel();
await h.sleep(300);

// ---------------------------------------------------------------- a search emptied with Esc
await h.key('f', { meta: true });
await h.sleep(500);
await h.type('variance');
await h.waitFor(() => reader.search && reader.search.hits.length, 8000, 'the finds');
await h.key('Escape');
await h.sleep(500);
same('in a book Esc empties the field, and the finds are gone', [$('#f-q').value, !!(reader.search && reader.search.hits.length)], ['', false]);
ui.closePanel();
await shut();
await h.key('f', { meta: true });
await h.sleep(500);
const listed = () => $$('#panel .rows.books [data-id]').filter(shown).map((b) => b.dataset.id);
const all = listed().length;
await h.type('chance');
await h.sleep(200);
const some = listed();
await h.key('Escape');
await h.sleep(200);
same('on the shelf Esc empties it, and all books are listed again', [all, some, $('#f-books').value, listed().length], [2, [m.id], '', 2]);
h.check('the panel is still there', ui.panelMode === 'index' && !!other);
ui.closePanel();

// ---------------------------------------------------------------- a recall, and a button clicked in the middle of it
await read('fixture-outline.pdf', 6);
ui.openBook('plan');
await h.waitFor(() => $$('.pl-row').length, 4000, 'the list');
await press($$('.pl-row').find((li) => li.querySelector('b').textContent.startsWith('1. ')).querySelector('.pl-tick'));
await h.sleep(500);
ui.closePanel();
await shut();
later(2);
window.dispatchEvent(new Event('focus'));
await h.sleep(500);
await h.key('s');
await h.sleep(600);
await press('#sy-today [data-act="recall"]');
await h.waitFor(() => document.activeElement === $('#rv-told'), 4000, 'the cursor in the recall');
await h.type('Order counts');
for (const act of ['rv-copy', 'rv-pdf']) {
  await press(`[data-act="${act}"]`);
  await h.sleep(400);
  await h.type(' 1 more');
}
same('what is typed after the click goes on in the recall, and nothing is shown or answered', [document.activeElement === $('#rv-told'), $('#rv-told').value, ui.review.shown, ui.reviewing], [true, 'Order counts 1 more 1 more', false, true]);
const copied = clip();
h.check('and the button did its work', shown('#toast') || !!(await copied), await copied);
await press('[data-act="rv-close"]');
