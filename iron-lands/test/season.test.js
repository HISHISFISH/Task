import test from 'node:test';
import assert from 'node:assert/strict';
import { RULES, EVENTS, LONG_SEASON } from '../src/rules.js';
import { BASES, CENTRE, NEIGHBOURS, hexAt } from '../src/board.js';
import { createSeason, act, stockOf, earned, isRecord, replay, fullActions, turnRules } from '../src/season.js';
import { playSeason } from '../sim/play.js';

const make = (over = {}) => createSeason({
  id: 't', seed: 4, players: [{ name: 'А', best: { pushups: 20, plank: 60 } }, { name: 'Б', best: { pushups: 40, plank: 120 } }], ...over,
});
let n = 0;
const sets = (s, p, group, count, extra = {}) => {
  for (let i = 0; i < count; i++) assert.ok(act(s, { t: 'set', p, id: 'x' + n++, ex: group, group, kg: 0, n: 10, day: 'd1', ...extra }).ok);
};
const pass = (s) => { act(s, { t: 'orders', p: 0, list: [] }); act(s, { t: 'orders', p: 1, list: [] }); return act(s, { t: 'reveal' }); };

test('підхід дає жетон своєї групи', () => {
  const s = make();
  sets(s, 0, 'legs', 2); sets(s, 0, 'push', 1); sets(s, 0, 'pull', 3); sets(s, 0, 'core', 1);
  assert.deepEqual(stockOf(s, 0), { march: 2, attack: 1, defence: 3, reserve: 1, wild: 0 });
  assert.deepEqual(stockOf(s, 1), { march: 0, attack: 0, defence: 0, reserve: 0, wild: 0 });
});

test('ліміти на групу і на хід', () => {
  const s = make();
  sets(s, 0, 'legs', 8);
  assert.equal(stockOf(s, 0).march, RULES.groupCap);
  sets(s, 0, 'push', 5); sets(s, 0, 'pull', 5);
  const e = earned(s, 0);
  assert.equal(e.total, RULES.turnCap);
  assert.equal(e.over, 18 - RULES.turnCap);
});

test('понад ліміт можна вибрати, які підходи зараховувати', () => {
  const s = make();
  sets(s, 0, 'legs', 5); sets(s, 0, 'push', 5); sets(s, 0, 'pull', 2); sets(s, 0, 'core', 3);
  assert.equal(stockOf(s, 0).reserve, 0);
  const [a, b] = s.sets.filter((x) => x.group === 'legs');
  act(s, { t: 'skip', p: 0, id: a.id, on: true });
  act(s, { t: 'skip', p: 0, id: b.id, on: true });
  assert.deepEqual(stockOf(s, 0), { march: 3, attack: 5, defence: 2, reserve: 2, wild: 0 });
  assert.equal(earned(s, 0).total, RULES.turnCap);
  act(s, { t: 'skip', p: 0, id: a.id, on: false });
  assert.equal(stockOf(s, 0).march, 4);
});

test('журнал не зберігає скасованого і все одно відтворюється', () => {
  const s = make();
  sets(s, 0, 'legs', 4);
  const h = hexAt(0, 1), other = hexAt(1, 1);
  act(s, { t: 'orders', p: 0, list: [{ t: 'take', h, n: 2 }, { t: 'take', h: other, n: 2 }] });
  act(s, { t: 'unset', p: 0, id: s.sets[0].id });
  act(s, { t: 'skip', p: 0, id: s.sets[0].id, on: true });
  assert.ok(act(s, { t: 'orders', p: 0, list: [{ t: 'take', h, n: 2 }] }).ok);
  act(s, { t: 'orders', p: 1, list: [] });
  act(s, { t: 'reveal' });
  assert.deepEqual(s.actions.map((a) => a.t), ['set', 'set', 'set', 'orders', 'orders', 'reveal']);
  const again = replay(s.setup, JSON.parse(JSON.stringify(fullActions(s))));
  assert.deepEqual(again.board, s.board);
  assert.deepEqual(again.players[0].carry, s.players[0].carry);
});

test('рекорд переходить до такого самого підходу, якщо перший видалили', () => {
  const s = make({ players: [{ name: 'А', best: { pushups: 20, plank: 60 }, records: { bench: [{ kg: 40, n: 8 }] } }, { name: 'Б', best: { pushups: 30, plank: 60 } }] });
  const put = (id) => act(s, { t: 'set', p: 0, id, ex: 'bench', name: 'Жим', group: 'push', kg: 42.5, n: 8, day: 'd' }).set.record;
  assert.equal(put('a'), true);
  assert.equal(put('b'), false, 'повтор не рекорд');
  assert.equal(stockOf(s, 0).wild, 1);
  act(s, { t: 'unset', p: 0, id: 'a' });
  assert.equal(s.sets[0].record, true);
  assert.equal(stockOf(s, 0).wild, 1);
});

test('видалений підхід забирає жетон і скасовує готовність', () => {
  const s = make();
  sets(s, 0, 'legs', 2);
  act(s, { t: 'orders', p: 0, list: [] });
  assert.ok(act(s, { t: 'unset', p: 0, id: s.sets[0].id }).ok);
  assert.equal(stockOf(s, 0).march, 1);
  assert.equal(s.players[0].ready, false);
});

test('рекорд рахується лише проти минулих ходів', () => {
  const past = { bench: [{ kg: 40, n: 10 }] };
  const x = (kg, k) => isRecord(past, { ex: 'bench', kg, n: k });
  assert.equal(x(40, 11), true);
  assert.equal(x(42.5, 10), true);
  assert.equal(x(40, 10), false);
  assert.equal(x(20, 30), false, 'легша вага не рекорд');
  assert.equal(x(60, 3), false, 'максимум на кілька повторень не рекорд');
  assert.equal(isRecord({}, { ex: 'bench', kg: 40, n: 10 }), false, 'перший раз не рекорд');
  assert.equal(isRecord(past, { ex: 'bench', kg: 42.5, n: 10 }, [{ ex: 'bench', kg: 42.5, n: 10 }]), false, 'повтор щойно встановленого');
  assert.equal(isRecord({ pull: [{ kg: 0, n: 1 }] }, { ex: 'pull', kg: 0, n: 2 }), true);

  const s = make();
  sets(s, 0, 'push', 1, { ex: 'bench', kg: 40 });
  sets(s, 0, 'push', 1, { ex: 'bench', kg: 45 });
  assert.equal(stockOf(s, 0).wild, 0, 'у межах одного ходу рекордів немає');
  pass(s);
  const before = stockOf(s, 0).wild;
  sets(s, 0, 'push', 2, { ex: 'bench', kg: 47.5 });
  assert.equal(stockOf(s, 0).wild - before, RULES.recordWild, 'лише один джокер за хід');
});

test('денна норма дає одну вилазку на день', () => {
  const s = make();
  assert.equal(s.players[0].norm, 12);
  assert.equal(s.players[1].norm, 24);
  const push = (day, k) => act(s, { t: 'pushups', p: 0, n: k, day });
  assert.equal(push('d1', 8).spark, false);
  assert.equal(push('d1', 4).spark, true, 'норму можна набрати частинами');
  assert.equal(push('d1', 30).spark, false);
  push('d2', 12);
  const third = push('d3', 12);
  assert.equal(third.spark, false);
  assert.equal(third.full, true);
  assert.equal(s.players[0].sparks, RULES.sparkMax);
  assert.equal(stockOf(s, 0).attack, 0, 'щоденні віджимання не дають атаки');
});

test('помилкову кількість віджимань можна виправити', () => {
  const s = make();
  act(s, { t: 'pushups', p: 0, n: 100, day: 'd1' });
  assert.equal(s.players[0].sparks, 1);
  assert.ok(act(s, { t: 'pushfix', p: 0, n: 10, day: 'd1' }).ok);
  assert.equal(s.players[0].sparks, 0, 'норми немає, тож вилазка зникає');
  assert.equal(s.players[0].pushups.d1, 10);
  assert.equal(act(s, { t: 'pushups', p: 0, n: 2, day: 'd1' }).spark, true, 'її можна заробити знову');
  assert.equal(s.pushups.reduce((sum, x) => sum + x.n, 0), 12, 'сума в журналі правильна');
  s.players[0].sparks = 0;
  assert.equal(act(s, { t: 'pushfix', p: 0, n: 1, day: 'd1' }).ok, false, 'витрачену вилазку не забрати');
});

test('вилазки: диверсія, ремонт, розвідка', () => {
  const s = make();
  s.board.owner[hexAt(0, 1)] = 0;
  s.board.owner[CENTRE] = 1; s.board.fort[CENTRE] = 2;
  s.players[0].sparks = 2;
  assert.ok(act(s, { t: 'sortie', p: 0, kind: 'raid', h: CENTRE }).ok);
  assert.equal(s.board.fort[CENTRE], 1);
  assert.equal(act(s, { t: 'sortie', p: 0, kind: 'raid', h: CENTRE }).ok, false, 'раз за хід на гекс');
  assert.equal(act(s, { t: 'sortie', p: 0, kind: 'repair', h: CENTRE }).ok, false);
  sets(s, 1, 'legs', 3);
  assert.equal(act(s, { t: 'sortie', p: 0, kind: 'scout' }).seen.march, 3);
  assert.equal(s.players[0].sparks, 0);
  assert.equal(act(s, { t: 'sortie', p: 0, kind: 'scout' }).ok, false);
});

test('у тумані диверсія на порожній гекс витрачається, а розвідки немає', () => {
  const s = make();
  s.board.owner[hexAt(0, 1)] = 0;
  s.board.owner[CENTRE] = 1;
  s.players[0].sparks = 2;
  assert.equal(act(s, { t: 'sortie', p: 0, kind: 'raid', h: CENTRE }).ok, false);
  s.event = 'fog';
  assert.equal(act(s, { t: 'sortie', p: 0, kind: 'scout' }).ok, false);
  assert.equal(act(s, { t: 'sortie', p: 0, kind: 'raid', h: CENTRE }).empty, true);
  assert.equal(s.players[0].sparks, 1);
});

test('дуель порівнює відсоток від власного рекорду', () => {
  const s = make();
  const res = act(s, { t: 'duel', kind: 'pushups', n: [18, 32] });
  assert.equal(res.winner, 0, '90% проти 80%');
  assert.equal(stockOf(s, 0).wild, RULES.duelWild);
  assert.equal(act(s, { t: 'duel', kind: 'plank', n: [60, 60] }).ok, false, 'раз за хід');
  pass(s);
  act(s, { t: 'duel', kind: 'plank', n: [90, 120] });
  assert.equal(s.players[0].best.plank, 90, 'рекорд оновлюється');
});

test('етапи турніка йдуть по черзі, один за хід', () => {
  const s = make();
  assert.ok(act(s, { t: 'stage', p: 0 }).ok);
  assert.equal(stockOf(s, 0).defence, 2);
  assert.equal(act(s, { t: 'stage', p: 0 }).ok, false);
  pass(s);
  act(s, { t: 'stage', p: 0 });
  assert.equal(stockOf(s, 0).wild, 2);
  pass(s);
  s.board.owner[hexAt(0, 1)] = 0;
  assert.equal(act(s, { t: 'stage', p: 0, h: BASES[0] }).ok, false);
  assert.ok(act(s, { t: 'stage', p: 0, h: hexAt(0, 1) }).ok);
  assert.equal(s.board.fort[hexAt(0, 1)], RULES.fortMax);
  pass(s);
  assert.ok(act(s, { t: 'stage', p: 0, h: hexAt(2, -1) }).ok);
  assert.equal(s.board.owner[hexAt(2, -1)], 0);
  assert.equal(act(s, { t: 'stage', p: 0, h: CENTRE }).ok, false);
});

test('накази без жетонів не проходять, зайве зберігається до ліміту', () => {
  const s = make();
  const h = NEIGHBOURS[BASES[0]][0];
  assert.equal(act(s, { t: 'orders', p: 0, list: [{ t: 'take', h, n: 2 }] }).ok, false);
  sets(s, 0, 'legs', 5); sets(s, 0, 'push', 5);
  assert.ok(act(s, { t: 'orders', p: 0, list: [{ t: 'take', h, n: 2 }] }).ok);
  assert.equal(act(s, { t: 'reveal' }).ok, false, 'суперник ще не готовий');
  act(s, { t: 'orders', p: 1, list: [] });
  assert.ok(act(s, { t: 'reveal' }).ok);
  assert.equal(s.board.owner[h], 0);
  assert.equal(s.players[0].carry.march, 3);
  assert.equal(s.players[0].carry.attack, RULES.saveCap);
  assert.equal(s.turn, 2);
  assert.deepEqual(s.players[1].bonus, [{ why: 'underdog', token: 'wild', n: 1 }]);
});

test('наказ, що став неможливим, повертає жетони', () => {
  const s = make();
  const h = hexAt(0, 1);
  sets(s, 0, 'legs', 2);
  act(s, { t: 'orders', p: 0, list: [{ t: 'take', h, n: 2 }] });
  s.players[1].stage = 3;
  assert.ok(act(s, { t: 'stage', p: 1, h }).ok, 'суперник зайняв гекс етапом турніка');
  act(s, { t: 'orders', p: 1, list: [] });
  act(s, { t: 'reveal' });
  assert.equal(s.board.owner[h], 1);
  assert.equal(s.players[0].carry.march, 2);
});

test('подія «Злива» знімає укріплення на початку ходу', () => {
  const s = make();
  s.deck[0] = 'rain';
  const h = hexAt(0, 1);
  s.board.owner[h] = 0; s.board.fort[h] = 2;
  pass(s);
  assert.equal(s.event, 'rain');
  assert.equal(s.board.fort[h], 1);
});

test('фора щоходу додає джокери', () => {
  const s = make({ rules: { handicap: [0, 2] } });
  assert.equal(stockOf(s, 0).wild, 0);
  assert.equal(stockOf(s, 1).wild, 2);
});

test('подвійний марш здешевлює захоплення й атаку', () => {
  const s = make();
  s.event = 'march';
  const r = turnRules(s);
  assert.equal(r.captureCost, 1);
  assert.equal(r.attackMarch, 0);
  assert.equal(s.rules.captureCost, 2, 'базові правила не змінюються');
});

test('сезон з ботами завжди доходить до кінця і точно відтворюється з журналу', () => {
  for (let seed = 1; seed <= 25; seed++) {
    const s = playSeason({ seed, keep: true, a: { record: 0 }, b: { record: 0 }, rules: seed % 5 ? {} : LONG_SEASON });
    assert.equal(s.over, true);
    assert.equal(s.turns.length, s.rules.turns);
    const again = replay(s.setup, JSON.parse(JSON.stringify(fullActions(s))));
    assert.deepEqual(again.score, s.score);
    assert.deepEqual(again.board, s.board);
    for (const t of s.turns) {
      for (let h = 0; h < 19; h++) {
        assert.ok(t.fort[h] >= 0 && t.fort[h] <= RULES.fortMax);
        if (t.owner[h] === -1) assert.equal(t.fort[h], 0, 'нейтральні гекси без укріплень');
      }
      assert.deepEqual([t.owner[BASES[0]], t.owner[BASES[1]]], [0, 1]);
    }
    for (const pl of s.players) for (const t in pl.carry) assert.ok(pl.carry[t] >= 0 && pl.carry[t] <= RULES.saveCap);
  }
});

test('кожна подія має назву, пояснення і відомі правила', () => {
  for (const e of Object.values(EVENTS)) {
    assert.ok(e.name && e.text);
    for (const k in e.rules) assert.ok(k in RULES || k === 'fog' || k === 'gold');
  }
});
