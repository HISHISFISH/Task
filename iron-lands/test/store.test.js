import test from 'node:test';
import assert from 'node:assert/strict';
import { blankSave, mergeSaves, mergeArchive, makeStore } from '../src/ui/store.js';

const game = (id, rev, savedAt, more = {}) => ({ ...blankSave(), rev, savedAt, state: { id }, ...more });
const log = (id, startedAt, more = {}) => ({ season: { id, startedAt }, ...more });

test('порожній телефон бере гру з бази', () => {
  const m = mergeSaves(blankSave(), { ...game('a', 9, 100), known: ['old'] });
  assert.equal(m.save.state.id, 'a');
  assert.equal(m.save.known, undefined);
  assert.deepEqual([m.pulled, m.behind, m.loser], [true, false, null]);
});

test('той самий сезон: перемагає більший номер зміни', () => {
  assert.equal(mergeSaves(game('a', 5, 1), game('a', 9, 2)).pulled, true);
  const ahead = mergeSaves(game('a', 9, 2), game('a', 5, 1));
  assert.deepEqual([ahead.pulled, ahead.behind, ahead.loser], [false, true, null]);
  assert.equal(mergeSaves(game('a', 9, 2), game('a', 9, 2)).behind, false, 'однакове не переписуємо');
});

test('різні сезони: лишається останній, інший іде в копію', () => {
  const newer = mergeSaves(game('mine', 3, 50), game('theirs', 90, 40));
  assert.equal(newer.save.state.id, 'mine');
  assert.equal(newer.loser.state.id, 'theirs');
  const older = mergeSaves(game('mine', 90, 40), game('theirs', 3, 50));
  assert.equal(older.save.state.id, 'theirs');
  assert.equal(older.loser.state.id, 'mine');
});

test('свої вправи, рекорди й архів не губляться при поєднанні', () => {
  const mine = game('a', 1, 1, { custom: [{ id: 'x' }], people: { Оля: { stage: 1 }, Ян: { stage: 0 } }, archive: [log('s1', '2027')], pending: ['s1'] });
  const m = mergeSaves(mine, game('a', 2, 2, { custom: [{ id: 'y' }], people: { Ян: { stage: 2 } } }));
  assert.deepEqual(m.save.custom.map((x) => x.id).sort(), ['x', 'y']);
  assert.deepEqual(m.save.people, { Оля: { stage: 1 }, Ян: { stage: 2 } });
  assert.deepEqual([m.save.archive.length, m.save.pending], [1, ['s1']]);
  assert.deepEqual(mergeArchive([log('b', '2'), log('a', '1')], [log('b', '2', { v: 2 }), null]).map((l) => [l.season.id, l.v]), [['a', undefined], ['b', 2]]);
});

// ---- сховище проти вигаданої бази ----

function fakeDb(docs = {}) {
  const db = {
    docs, writes: [], fail: null, cached: false, listeners: [],
    doc: (path) => ({
      async set(data) {
        if (db.fail) throw db.fail;
        db.docs[path] = data;
        db.writes.push(path);
      },
      get: async () => db.snap(path),
      onSnapshot(next, error) {
        db.listeners.push({ path, next, error });
        queueMicrotask(() => next(db.snap(path)));
        return () => {};
      },
    }),
    snap: (path) => ({ exists: path in db.docs, data: () => Object.freeze(db.docs[path]), metadata: { fromCache: db.cached } }),
    // Мережа повернулась: слухачі отримують справжню відповідь.
    answer() { db.cached = false; for (const l of db.listeners) l.next(db.snap(l.path)); },
  };
  return db;
}

function setup(t, db, handlers = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  globalThis.claude = { use: async (name) => (name === 'db' ? db : null) };
  globalThis.localStorage = { setItem() {}, getItem: () => null };
  t.after(() => { delete globalThis.claude; delete globalThis.localStorage; });
  const seen = { status: [], saved: [], seasons: [], remote: undefined };
  const store = makeStore({
    onStatus: (s) => seen.status.push(s),
    onRemote: (r) => { seen.remote = r; return handlers.onRemote?.(r) || { push: null, missing: [] }; },
    onSeasons: (l) => seen.seasons.push(...l),
    onSaved: (id) => seen.saved.push(id),
  });
  return { store, seen };
}
// Прокручуємо час і даємо проміням виконатись.
const pass = async (t, ms) => { t.mock.timers.tick(ms); for (let i = 0; i < 20; i++) await null; };

test('доки база не відповіла, нічого не пишемо', async (t) => {
  const db = fakeDb({ 'game/current': game('cloud', 40, 100) });
  db.cached = true;
  const { store, seen } = setup(t, db);
  store.connect();
  await pass(t, 0);
  store.put(game('fresh', 1, 200));
  await pass(t, 5000);
  assert.deepEqual(db.writes, []);
  await pass(t, 6000);
  assert.deepEqual(seen.status, ['late']);
  db.answer();
  await pass(t, 0);
  assert.equal(seen.remote.state.id, 'cloud');
  assert.equal(seen.status.at(-1), 'ok');
});

test('відкладений запис не затирає новішу гру з бази', async (t) => {
  const db = fakeDb({ 'game/current': game('a', 60, 300) });
  db.cached = true;
  const { store } = setup(t, db);          // onRemote каже: писати нічого
  store.connect();
  await pass(t, 0);
  store.put(game('a', 41, 200));
  db.answer();
  await pass(t, 5000);
  assert.equal(db.docs['game/current'].rev, 60);
  store.put(game('a', 61, 400));
  await pass(t, 700);
  assert.equal(db.docs['game/current'].rev, 61);
});

test('збій мережі: запис повторюється, журнал сезону доходить', async (t) => {
  const db = fakeDb();
  const { store, seen } = setup(t, db);
  await store.connect();
  assert.equal(seen.status.at(-1), 'new');
  db.fail = { code: 'unavailable' };
  store.putSeason(log('s1', '2027'));
  store.put(game('a', 1, 1, { archive: [log('s1', '2027')] }));
  await pass(t, 700);
  assert.equal(seen.status.at(-1), 'late');
  assert.deepEqual(seen.saved, []);
  db.fail = null;
  await pass(t, 8000);
  await pass(t, 300);
  assert.deepEqual(seen.saved, ['s1']);
  assert.equal(seen.status.at(-1), 'ok');
  assert.deepEqual(db.docs['game/current'].known, ['s1']);
  assert.equal(db.docs['game/current'].archive, undefined, 'архів лежить окремо');
});

test('глядач без права запису грає лише в телефоні', async (t) => {
  const db = fakeDb();
  db.fail = { code: 'invalid_argument' };
  const { store, seen } = setup(t, db);
  await store.connect();
  store.put(game('a', 1, 1));
  await pass(t, 700);
  assert.equal(seen.status.at(-1), 'none');
  db.fail = null;
  store.put(game('a', 2, 2));
  await pass(t, 60000);
  assert.deepEqual(db.writes, []);
});

test('новий телефон дотягує минулі сезони за переліком', async (t) => {
  const db = fakeDb({ 'game/current': { ...game('a', 5, 5), known: ['s1', 's2', 'gone'] }, 'seasons/s1': log('s1', '1'), 'seasons/s2': log('s2', '2') });
  const { store, seen } = setup(t, db, { onRemote: (r) => ({ push: null, missing: r.known.filter((id) => id !== 's2') }) });
  await store.connect();
  assert.deepEqual(seen.seasons.map((l) => l.season.id), ['s1']);
});

test('без Claude сховище мовчить і працює локально', async (t) => {
  const { store, seen } = setup(t, null);
  delete globalThis.claude;
  await store.connect();
  assert.equal(store.put(game('a', 1, 1)), true);
  assert.deepEqual(seen.status, ['none']);
});
