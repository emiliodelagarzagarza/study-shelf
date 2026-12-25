// timeout 60
// … and a backup on its way to a slow disk.
await h.waitFor(() => app.study.loaded, 5000, 'the records');
const c = [...app.study.cards.values()];
same('the card is there, with what was typed', c.map((x) => x.front.t), ['Typed, and then Command-Q twice']);
const pic = c.length ? await app.study.pic(c[0].id, c[0].front.pic ? 'f' : 'b') : null;
h.check('and with its picture', !!pic && pic.bytes.byteLength > 500, pic && pic.w);
await h.native('saveOptions', { forceCopy: true, pieceSize: 20000, pieceDelay: 0.25, quit: 'wait' });
app.backUp();
const on = await h.waitFor(async () => {
  const s = await h.native('saveOptions', {});
  return s.inFlight.length ? s.inFlight : null;
}, 15000, 'the backup to be on its way to its disk');
h.log('on its way:', JSON.stringify(on));
localStorage.setItem('test.twice', JSON.stringify({ dir: h.env.saved }));
await h.sleep(300);
await h.quit({ checks: h.checks }, 'terminate', { again: 400 });
