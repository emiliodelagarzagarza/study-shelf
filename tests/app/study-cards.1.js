// timeout 80
// Cards: one from picked words, one from a snipped picture; both are kept with where they came from.
const m = await read('fixture-outline.pdf', 12);
const dark = async (blob) => {
  const img = await createImageBitmap(blob);
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  const g = c.getContext('2d'); g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height).data;
  let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 110) n++;
  return { w: c.width, h: c.height, ink: +(n / (d.length / 4)).toFixed(4) };
};
// from words
same('the words are picked up', await pickUp(13, 'the average over many runs'), 'the average over many runs');
await h.snap('picked', { scale: 0.7 });
await press('#picked [data-act="card"]');
await h.sleep(400);
h.check('the composer is open', shown('#card-pop'));
same('the words are the answer, the question is empty', [$('#cd-back').value, $('#cd-front').value], ['the average over many runs', '']);
h.check('the cursor stands in the question', document.activeElement === $('#cd-front'), document.activeElement.id);
await h.type('What does previous state say nothing about?');
await h.sleep(200);
await h.snap('composer', { scale: 1 });
await press('#card-pop [data-act="done"]');
await h.waitFor(() => app.study.cards.size === 1, 4000, 'the card to be kept');
const first = [...app.study.cards.values()][0];
same('kept with its page', [first.book === m.id, first.page, first.front.t], [true, 13, 'What does previous state say nothing about?']);
// blanked out of its sentence
await pickUp(13, 'many runs');
await press('#picked [data-act="card"]');
await h.sleep(300);
await press('#card-pop [data-act="blank"]');
await h.sleep(200);
h.log('blanked:', JSON.stringify($('#cd-front').value), JSON.stringify($('#cd-back').value));
h.check('blanked out, the question is the sentence with a gap', $('#cd-front').value.includes('[…]'), $('#cd-front').value);
await h.key('Escape');
await h.waitFor(() => app.study.cards.size === 2, 4000, 'the second card');
// from a picture: the key x, then a box
await h.sleep(300);
await h.key('x');
await h.sleep(250);
h.check('x begins a snip', reader.snipping === true);
const a = onPage(12, 0.1, 0.1);
const b = onPage(12, 0.92, 0.36);
await h.mouse('move', a.x, a.y);
await h.mouse('down', a.x, a.y);
for (let i = 1; i <= 8; i++) await h.mouse('drag', a.x + ((b.x - a.x) * i) / 8, a.y + ((b.y - a.y) * i) / 8);
await h.sleep(120);
await h.snap('box', { scale: 0.7 });
await h.mouse('up', b.x, b.y);
await h.waitFor(() => shown('#card-pop') && $('#card-pop img') && $('#card-pop img').naturalWidth, 8000, 'the picture in the composer');
await h.sleep(300);
await h.snap('snipped', { scale: 1 });
h.check('the book has not been turned by it', reader.pageHere() === 12, reader.pageHere());
await h.type('What does this passage claim?');
await h.key('Enter', { meta: true });
await h.waitFor(() => app.study.cards.size === 3, 4000, 'the third card');
await h.sleep(500);
const pics = await stored('folio-study', 'pics');
same('one picture is kept', pics.length, 1);
const ink = await dark(pics[0].blob || pics[0]);
h.check('and it is not blank', ink.ink > 0.01 && ink.w > 600, ink);
// the list of the book's cards
ui.openBook('cards');
await h.sleep(700);
await h.snap('list', { scale: 1 });
h.log('list:', words('[data-pane="cards"]'));
same('nothing is due on the day they are made', app.study.counts().cards, 0);
const [r1] = await stored('folio-study', 'cards');
h.log('on disk', JSON.stringify(r1));
