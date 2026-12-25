// … and after another restart the schedules are as they were; the backup holds the cards and gives them back.
await h.waitFor(() => app.study.loaded, 5000, 'the records');
const cards = [...app.study.cards.values()];
h.check('the schedules came back', cards.length === 3 && cards.every((c) => c.sched.reps >= 1), cards.map((c) => c.sched.reps));
h.log('counts', app.study.counts());
