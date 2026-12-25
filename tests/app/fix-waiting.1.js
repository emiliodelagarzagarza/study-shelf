// The app was told to quit while a file is on its way to a slow disk, and waits for that. What is typed meanwhile is kept.
await read('fixture-outline.pdf', 12);
await h.native('saveOptions', { forceCopy: true, pieceSize: 8000, pieceDelay: 0.25, quit: 'wait' });
app.backUp();
await h.waitFor(async () => (await h.native('saveOptions', {})).inFlight.length, 15000, 'the backup to be on its way');
h.check('the backup is on its way', true);
h.quit({ checks: h.checks }, 'terminate'); // (it does not come back)
await h.sleep(700);
const phrase = (await textOf(12)).split(' ').slice(12, 16).join(' ');
await pickUp(12, phrase);
await press('#picked [data-act="card"]');
await h.waitFor(() => document.activeElement && document.activeElement.id === 'cd-front', 3000, 'the cursor in the card');
await h.key('a', { meta: true });
await h.type('Typed while it waits');
localStorage.setItem('test.waiting', JSON.stringify({ typed: Date.now(), front: ui.cardOpen.f.t }));
await new Promise((ok) => (window.__held = ok));
