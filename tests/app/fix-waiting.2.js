// … the card is there.
await h.waitFor(() => app.study.loaded, 5000, 'the records');
const was = JSON.parse(localStorage.getItem('test.waiting') || 'null');
same('it was typed in time', was && was.front, 'Typed while it waits');
same('the card is kept', [...app.study.cards.values()].map((c) => c.front.t), ['Typed while it waits']);
