import test from 'node:test';
import assert from 'node:assert/strict';
import { progressOf, loadByTurn, seasonLog, setsOf, strength } from '../src/log.js';
import { createSeason, act, replay } from '../src/season.js';
import { playSeason } from '../sim/play.js';
import { EXERCISES } from '../src/exercises.js';
import { GROUPS, LONG_SEASON } from '../src/rules.js';

const x = (turn, kg, n, over = {}) => ({ p: 0, turn, day: 'd' + turn, ex: 'bench', name: 'Жим', group: 'push', unit: 'reps', kg, n, ...over });

test('прогрес бере найкращий підхід кожного тренування', () => {
  const [e] = progressOf([x(1, 20, 8), x(1, 20, 10), x(3, 22, 10), x(3, 22, 7), x(1, 50, 5, { p: 1 })], 0);
  assert.equal(e.sets, 4);
  assert.equal(e.line.length, 2);
  assert.deepEqual([e.line[0].kg, e.line[0].n, e.line[1].kg, e.line[1].n], [20, 10, 22, 10]);
  assert.equal(e.change, 0.1);
  assert.equal(e.line[0].volume, 360);
});

test('одне тренування ще не прогрес', () => {
  assert.equal(progressOf([x(1, 20, 8)], 0)[0].change, null);
});

test('підходи з вагою і без ваги не змішуються', () => {
  const list = progressOf([x(1, 0, 15), x(2, 10, 12)], 0);
  assert.equal(list.length, 2);
});

test('сила: Еплі для ваги, кількість без ваги', () => {
  assert.equal(strength({ kg: 30, n: 10 }), 40);
  assert.equal(strength({ kg: 0, n: 17 }), 17);
});

test('навантаження по ходах розділяє кілограми, повторення, секунди', () => {
  const s = {
    turns: [{}, {}], pushups: [{ p: 0, turn: 2, n: 25 }],
    sets: [x(1, 20, 10), x(1, 0, 12), x(2, 0, 45, { unit: 'secs', group: 'core' })],
  };
  const [a, b] = loadByTurn(s, 0);
  assert.deepEqual([a.kg, a.reps, a.sets, a.groups.push], [200, 12, 2, 2]);
  assert.deepEqual([b.secs, b.pushups, b.groups.core], [45, 25, 1]);
});

test('журнал сезону переживає JSON і відтворює гру', () => {
  const s = playSeason({ seed: 9, keep: true, a: { record: 0 }, b: { record: 0 } });
  const log = JSON.parse(JSON.stringify(seasonLog(s)));
  assert.equal(log.format, 'iron-lands-log');
  assert.equal(log.turns.length, 6);
  assert.deepEqual(replay(log.setup, log.actions).score, log.season.score);
  assert.deepEqual(setsOf(log).map((x) => [x.id, x.turn]), s.sets.map((x) => [x.id, x.turn]));
});

test('тоннаж рахує обидві гантелі, а сила порівнюється за однією', () => {
  const set = (turn, kg, pair) => ({ p: 0, turn, ex: 'curl', name: 'Біцепс', group: 'pull', unit: 'reps', kg, n: 10, ...(pair ? { pair } : {}) });
  const s = { turns: [{}, {}], pushups: [], sets: [set(1, 8, true), set(2, 10, true), { ...set(2, 40), ex: 'row' }] };
  assert.deepEqual(loadByTurn(s, 0).map((t) => t.kg), [160, 600]);
  const curl = progressOf(s.sets, 0).find((e) => e.ex === 'curl');
  assert.equal(curl.change, 0.25);
  assert.deepEqual(curl.line.map((d) => d.volume), [160, 200]);
});

test('найдовший сезон влазить у запис бази на 256 КБ', () => {
  const s = createSeason({ id: 'long', seed: 3, rules: LONG_SEASON, at: new Date().toISOString(), players: [{ name: 'Максиміліан Перший', best: { pushups: 30, plank: 60 } }, { name: 'Костянтин Другий', best: { pushups: 30, plank: 60 } }] });
  let id = 0;
  while (!s.over) {
    for (const p of [0, 1]) {
      for (let i = 0; i < 20; i++) {
        const e = EXERCISES[(i * 3 + s.turn) % EXERCISES.length];
        act(s, { t: 'set', p, id: 'abcdefgh' + id++, ex: e.id, name: 'Своя вправа з дуже довгою назвою', group: e.group, unit: 'reps', kg: 22.5, n: 12, day: '2027-01-01', at: new Date().toISOString() });
      }
      for (let d = 0; d < 3; d++) act(s, { t: 'pushups', p, n: 25, day: `2027-01-${s.turn}-${d}`, at: new Date().toISOString() });
      act(s, { t: 'orders', p, list: [], at: new Date().toISOString() });
    }
    act(s, { t: 'reveal', at: new Date().toISOString() });
  }
  const size = (o) => Buffer.byteLength(JSON.stringify(o)) / 1024;
  assert.ok(size(s) < 230, `стан ${size(s).toFixed(0)} КБ`);
  assert.ok(size(seasonLog(s)) < 230, `журнал ${size(seasonLog(s)).toFixed(0)} КБ`);
});

test('вправи мають унікальні id і відомі групи', () => {
  assert.equal(new Set(EXERCISES.map((e) => e.id)).size, EXERCISES.length);
  for (const e of EXERCISES) assert.ok(GROUPS[e.group]);
  for (const g in GROUPS) assert.ok(EXERCISES.filter((e) => e.group === g).length >= 5);
});
