await h.waitFor(() => app.study.loaded, 5000, 'the records');
const m = await book('fixture-outline.pdf');
same('the card that was being written is there', [...app.study.cards.values()].map((c) => c.front.t), ['Half a question']);
h.check('so are the two minutes read', app.study.bookSecs(m.id) >= 115, app.study.bookSecs(m.id));
// a card changed in a review, and the app quit before Done
const id = [...app.study.cards.keys()][0];
if (!id) await app.study.addCard({ book: m.id, page: 3, box: null, front: { t: 'Q' }, back: { t: 'A' }, pics: {} });
ui.openReview({ kind: 'cards', drill: true });
await h.sleep(400);
await press('[data-act="rv-edit"]');
await h.sleep(300);
await h.type(' and the rest');
h.check('it is being edited', !!$('#rv-front') && $('#rv-front').value.includes('and the rest'), $('#rv-front') && $('#rv-front').value);
