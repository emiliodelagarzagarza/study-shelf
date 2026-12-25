// timeout 60
// Quitting in the middle of things loses nothing: a card being written, reading time still running.
const m = await read('fixture-outline.pdf', 12);
await h.key('ArrowRight');
await still();
later(0, 2 / 60);
await pickUp(14, 'variance settles').catch(async () => pickUp(15, 'the'));
await press('#picked [data-act="card"]');
await h.sleep(300);
await h.type('Half a question');
h.check('the composer is open', shown('#card-pop'));
// (and here the app is quit)
