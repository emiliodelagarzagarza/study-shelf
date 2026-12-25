// A database of the same name with a higher version: opened at its own version (the VersionError way round). With the
// three stores in it everything works; without them (scenario M of the specification) nothing can be read, and the app
// goes on in memory.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { world, makeApp } from './fake/world.mjs';

const { fake } = world();
const warned = [];
console.warn = (...a) => void warned.push(String(a[0]));
const db = await import('../../js/study/db.js');
const { Study } = await import('../../js/study/study.js');
const studies = [];
after(() => studies.forEach((s) => clearTimeout(s.turnT)));

test('version 99 and no stores: nothing can be read, nothing is thrown', async () => {
  fake.dbs.set('folio-study', { version: 99, stores: new Map(), queue: [], busy: false });
  const { app, told } = makeApp();
  const study = new Study(app);
  studies.push(study);
  await study.init();
  assert.equal(fake.opens, 2); // (at version 1, then at its own)
  assert.equal(study.loaded, true);
  assert.equal(study.kept, false);
  assert.deepEqual(warned, ['study: the records cannot be read', 'study: the cards cannot be read']);
  assert.deepEqual(told, [['load', null]]);
  assert.equal(study.tick(app.metas[0], study.rows(app.metas[0])[0].k, true), true);
  study.saveNow();
  assert.equal(await db.allRecs(), null);
});
