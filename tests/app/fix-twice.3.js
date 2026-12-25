// The file is whole.
const { openBackup } = await import('/js/backup.js');
const { dir } = JSON.parse(localStorage.getItem('test.twice'));
const there = (await h.native('list', { path: dir })) || [];
h.log('there:', JSON.stringify(there).slice(0, 300));
const name = there.map((x) => x.name || x).find((x) => /\.zip$/i.test(x));
h.check('the backup is there', !!name, there);
const [item] = await h.native('fileItems', { paths: [`${dir}/${name}`] });
const back = await openBackup(await (await fetch(`folio://app/__native/open/${item.token}`)).blob()).catch((e) => String(e));
h.check('and it can be opened, book, card and all', !!back.lib && back.lib.books.length === 1 && !!back.parts.get('study.json'), back.lib ? back.lib.books.length : back);
