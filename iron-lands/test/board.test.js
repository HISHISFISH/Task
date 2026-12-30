import test from 'node:test';
import assert from 'node:assert/strict';
import { RULES, EVENTS } from '../src/rules.js';
import {
  HEXES, NEIGHBOURS, BASES, CENTRE, FLANKS, MIDDLE, hexAt, mirror, makeRng, makeLayout, makeBoard,
  resolve, orderProblem, orderCost, pay, defenceOf, attackExtra, isFortress, landPoints, touches,
} from '../src/board.js';

const layout = makeLayout(makeRng(1));
const plain = { kind: HEXES.map((_, i) => (BASES.includes(i) ? 'base' : 'plain')), value: HEXES.map(() => 1) };
const own = (pairs) => { const b = makeBoard(); for (const [h, p, f = 0] of pairs) { b.owner[h] = p; b.fort[h] = f; } return b; };

test('мапа має 19 гексів і взаємних сусідів', () => {
  assert.equal(HEXES.length, 19);
  NEIGHBOURS.forEach((ns, i) => ns.forEach((n) => assert.ok(NEIGHBOURS[n].includes(i))));
  assert.equal(NEIGHBOURS[CENTRE].length, 6);
});

test('мапа однакова для обох гравців за будь-якого зерна', () => {
  assert.equal(mirror(BASES[0]), BASES[1]);
  for (const m of MIDDLE) assert.equal(mirror(m), m);
  for (let seed = 0; seed < 200; seed++) {
    const l = makeLayout(makeRng(seed));
    HEXES.forEach((_, i) => {
      assert.equal(l.value[i], l.value[mirror(i)]);
      assert.equal(l.kind[i], l.kind[mirror(i)]);
    });
    const count = (k) => l.kind.filter((x) => x === k).length;
    assert.deepEqual([count('base'), count('ruins'), count('forge'), count('tower'), count('heart')], [2, 2, 1, 1, 1]);
  }
});

test('атака перемагає, лише коли вона більша за захист', () => {
  const target = CENTRE, from = hexAt(0, 1);
  const b = own([[from, 0], [target, 1, 2]]);
  const equal = resolve(b, plain, [[{ t: 'hit', h: target, n: 3 }], []], RULES);
  assert.equal(equal.board.owner[target], 1);
  assert.equal(equal.board.fort[target], 1, 'невдала атака знімає 1 укріплення');
  const more = resolve(b, plain, [[{ t: 'hit', h: target, n: 4 }], []], RULES);
  assert.equal(more.board.owner[target], 0);
  assert.equal(more.board.fort[target], 0);
  assert.equal(b.owner[target], 1, 'початкова мапа не змінюється');
});

test('укріплення цього ж ходу спрацьовує до атаки', () => {
  const b = own([[hexAt(0, 1), 0], [CENTRE, 1]]);
  const out = resolve(b, plain, [[{ t: 'hit', h: CENTRE, n: 2 }], [{ t: 'fort', h: CENTRE, n: 1 }]], RULES);
  assert.equal(out.board.owner[CENTRE], 1);
});

test('зустрічні атаки міняють гекси місцями', () => {
  const x = hexAt(0, 1);
  const b = own([[x, 0], [CENTRE, 1]]);
  const out = resolve(b, plain, [[{ t: 'hit', h: CENTRE, n: 2 }], [{ t: 'hit', h: x, n: 2 }]], RULES);
  assert.equal(out.board.owner[CENTRE], 0);
  assert.equal(out.board.owner[x], 1);
});

test('за нейтральний гекс перемагає більший марш, нічия нікому', () => {
  const b = own([[hexAt(0, 1), 0], [hexAt(0, -1), 1]]);
  const go = (n0, n1) => resolve(b, plain, [[{ t: 'take', h: CENTRE, n: n0 }], [{ t: 'take', h: CENTRE, n: n1 }]], RULES).board.owner[CENTRE];
  assert.equal(go(3, 2), 0);
  assert.equal(go(2, 3), 1);
  assert.equal(go(2, 2), -1);
});

test('Кузня додає до атаки, Вежа до захисту', () => {
  const l = structuredClone(plain);
  l.kind[FLANKS[0]] = 'forge';
  l.kind[FLANKS[1]] = 'tower';
  const nearForge = NEIGHBOURS[FLANKS[0]].find((h) => h !== CENTRE && !BASES.includes(h));
  const b = own([[FLANKS[0], 0], [nearForge, 1]]);
  assert.equal(attackExtra(b, l, nearForge, 0, RULES), 1);
  assert.equal(attackExtra(b, l, nearForge, 1, RULES), 0);
  const nearTower = NEIGHBOURS[FLANKS[1]].find((h) => h !== CENTRE);
  const c = own([[FLANKS[1], 1], [nearTower, 1, 1]]);
  assert.equal(defenceOf(c, l, nearTower, RULES), 3);
  c.owner[FLANKS[1]] = 0;
  assert.equal(defenceOf(c, l, nearTower, RULES), 2, 'чужа вежа не допомагає');
});

test('Руїни дають скарб лише раз', () => {
  const l = structuredClone(plain);
  const h = hexAt(0, 1);
  l.kind[h] = 'ruins';
  const first = resolve(makeBoard(), l, [[{ t: 'take', h, n: 2 }], []], RULES);
  assert.deepEqual(first.loot, [RULES.ruinsWild, 0]);
  const again = resolve(first.board, l, [[], []], RULES);
  assert.deepEqual(again.loot, [0, 0]);
});

test('фортеця рахується лише на кордоні з суперником', () => {
  const b = own([[hexAt(0, 1), 0, 3], [CENTRE, 0, 3]]);
  assert.equal(isFortress(b, CENTRE, RULES), false);
  b.owner[hexAt(0, -1)] = 1;
  assert.equal(isFortress(b, CENTRE, RULES), true);
  assert.equal(isFortress(b, hexAt(0, 1), RULES), false);
  assert.equal(landPoints(b, plain, 0, RULES), 4);
});

test('оплата: спершу свій тип, потім резерв, потім джокери', () => {
  const cost = { march: 1, attack: 4, defence: 0 };
  const st = { march: 1, attack: 1, defence: 2, reserve: 3, wild: 2 };
  assert.deepEqual(pay(st, cost, RULES), { march: 0, attack: 0, defence: 2, reserve: 1, wild: 0 });
  assert.equal(pay({ ...st, wild: 1 }, cost, RULES), null);
  assert.deepEqual(pay({ ...st, wild: 0 }, cost, { ...RULES, ...EVENTS.fair.rules }), { march: 0, attack: 0, defence: 2, reserve: 0, wild: 0 });
});

test('вартість наказів враховує марш на атаку', () => {
  const list = [{ t: 'hit', h: 1, n: 3 }, { t: 'take', h: 2, n: 2 }, { t: 'fort', h: 3, n: 2 }];
  assert.deepEqual(orderCost(list, RULES), { march: 3, attack: 3, defence: 2 });
  assert.deepEqual(orderCost(list, { ...RULES, ...EVENTS.march.rules }), { march: 2, attack: 3, defence: 2 });
});

test('неможливі накази відхиляються з поясненням', () => {
  const b = own([[hexAt(0, 1), 0], [CENTRE, 1]]);
  const why = (p, o) => orderProblem(b, plain, p, o, RULES);
  assert.equal(why(0, { t: 'hit', h: CENTRE, n: 1 }), null);
  assert.match(why(0, { t: 'take', h: hexAt(2, -2), n: 2 }), /межує/);
  assert.match(why(0, { t: 'take', h: hexAt(1, 0), n: 1 }), /щонайменше/);
  assert.match(why(0, { t: 'fort', h: CENTRE, n: 1 }), /свої/);
  assert.match(why(0, { t: 'fort', h: BASES[0], n: 1 }), /Базу/);
  assert.ok(touches(b, CENTRE, 0));
  assert.equal(layout.kind.length, 19);
});
