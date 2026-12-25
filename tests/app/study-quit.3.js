await h.waitFor(() => app.study.loaded, 5000, 'the records');
h.check('what was changed in the review is kept', [...app.study.cards.values()].some((c) => c.front.t.includes('and the rest')), [...app.study.cards.values()].map((c) => c.front.t));
