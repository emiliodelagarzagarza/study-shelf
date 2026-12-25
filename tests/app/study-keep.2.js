await h.waitFor(() => app.study.loaded, 5000, 'the records');
const was = JSON.parse(localStorage.getItem('zz.test.was') || 'null');
same('after a restart it is still there', [app.metas.length, app.study.cards.size, app.study.rec(app.metas.find((x) => x.fileName === 'fixture-outline.pdf').id).own.length], [2, 2, 1]);
h.log('settings after', app.study.set, 'was', was && was.done);
