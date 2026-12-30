// Боти для симуляції: як тренуються і як ходять.

import { PULLUP_STAGES } from './rules.js';
import {
  HEXES, touches, defenceOf, attackExtra, orderCost, pay, resolve, landPoints,
} from './board.js';
import { act, turnRules, stockOf, goldHex } from './season.js';

// Розподіл тренувань: частки ноги / груди / спина / прес.
export const SPLITS = {
  рівний: [4, 4, 4, 3],
  'більше ніг': [5, 3, 3, 4],
  'більше грудей': [4, 5, 2, 4],
  'більше спини': [4, 2, 5, 4],
  'без ніг': [0, 5, 5, 5],
  'без грудей': [5, 0, 5, 5],
  'без спини': [5, 5, 0, 5],
  'без преса': [5, 5, 5, 0],
  // Різні групи на різних тренуваннях.
  'спліт по днях': [[1, 6, 6, 1], [6, 0, 2, 6], [2, 6, 6, 0]],
};

export const GROUP_ORDER = ['legs', 'push', 'pull', 'core'];

// Перетворює частки на цілу кількість підходів, не більше ліміту на групу.
export function splitSets(split, volume, cap, rng) {
  const sum = split.reduce((a, b) => a + b, 0) || 1;
  const raw = split.map((x) => (x / sum) * volume);
  const n = raw.map((x) => Math.min(cap, Math.floor(x)));
  let left = volume - n.reduce((a, b) => a + b, 0);
  const order = raw.map((x, i) => [x - Math.floor(x) + rng() * 0.3, i]).sort((a, b) => b[0] - a[0]);
  let guard = 0;
  while (left > 0 && guard++ < 40) {
    for (const [, i] of order) {
      if (left > 0 && n[i] < cap && split[i] > 0) { n[i]++; left--; }
    }
    if (split.every((_, i) => n[i] >= cap || split[i] === 0)) break;
  }
  return n;
}

// Цінність позиції для гравця p наприкінці ходу turn.
function evaluate(board, layout, p, s, w) {
  const diff = landPoints(board, layout, p, s.rules) - landPoints(board, layout, 1 - p, s.rules);
  let v = 0;
  const { scoreAfter, scoreMult, turns } = s.rules;
  for (let i = 0; i < scoreAfter.length; i++) {
    const wait = scoreAfter[i] - s.turn;
    if (wait >= 0) v += diff * scoreMult[i] * w.hold ** wait;
  }
  const gold = goldHex(s);
  if (gold !== null && board.owner[gold] !== -1) {
    v += board.owner[gold] === p ? s.rules.goldPoints : -s.rules.goldPoints;
  }
  if (s.turn < turns) {
    for (let h = 0; h < HEXES.length; h++) {
      const o = board.owner[h];
      if (o === -1 || !board.fort[h]) continue;
      if (touches(board, h, 1 - o)) v += (o === p ? 1 : -1) * board.fort[h] * w.wall * layout.value[h];
    }
  }
  return v;
}

const pick = (list, rng) => list[Math.floor(rng() * list.length)];

// Один випадковий, але осмислений набір наказів.
export function draftOrders(board, layout, p, stock, r, w, rng) {
  const items = [];
  const jitter = () => 0.35 + rng() * 1.3;
  const wTake = w.take * jitter(), wHit = w.hit * jitter(), wFort = w.fort * jitter();
  for (let h = 0; h < HEXES.length; h++) {
    const o = board.owner[h];
    if (layout.kind[h] === 'base') continue;
    if (o === p) {
      const edge = touches(board, h, 1 - p);
      if (board.fort[h] < r.fortMax && (edge || w.inner)) {
        const room = Math.ceil((r.fortMax - board.fort[h]) / r.fortPer);
        const n = rng() < 0.5 ? room : 1 + Math.floor(rng() * room);
        // Гекс у тилу варто зміцнити наперед: за хід він може стати кордоном.
        const v = (edge ? layout.value[h] * Math.sqrt(n * r.fortPer) : w.inner * n) + (n === room ? r.fortressPoints : 0);
        items.push({ o: { t: 'fort', h, n }, cost: n, v: wFort * v * jitter() });
      }
      continue;
    }
    if (!touches(board, h, p)) continue;
    if (o === -1) {
      const rival = touches(board, h, 1 - p);
      const extra = rival && rng() < 0.4 ? 1 : 0;
      const loot = layout.kind[h] === 'ruins' && !board.looted[h] ? 1 : 0;
      items.push({ o: { t: 'take', h, n: r.captureCost + extra }, cost: r.captureCost + extra, v: wTake * (layout.value[h] + loot + (rival ? 0.4 : 0)) * jitter() });
    } else {
      const guess = rng() < 0.5 ? 0 : rng() < 0.6 ? 1 : 2;
      const n = Math.max(1, defenceOf(board, layout, h, r) + guess + 1 - attackExtra(board, layout, h, p, r));
      items.push({ o: { t: 'hit', h, n }, cost: n + r.attackMarch, v: wHit * 2 * layout.value[h] * (0.6 + 0.2 * guess) * jitter() });
    }
  }
  items.sort((a, b) => b.v / b.cost - a.v / a.cost);
  const orders = [];
  for (const it of items) {
    orders.push(it.o);
    if (!pay(stock, orderCost(orders, r), r)) orders.pop();
  }
  return orders;
}

export const DEFAULT_MIND = { take: 1, hit: 1, fort: 0.8, hold: 0.7, wall: 0.25, save: 0.4, inner: 0.1, drafts: 24, guesses: 10 };

// Вибір наказів: багато чернеток проти багатьох здогадок про суперника.
export function planOrders(s, p, mind, rng) {
  const r = turnRules(s);
  const stock = stockOf(s, p);
  const last = s.turn === s.rules.turns;
  // Запас суперника невідомий: припускаємо звичайне тренування і частину збереженого.
  const rivalStock = () => ({
    march: 3 + Math.floor(rng() * 3), attack: 3 + Math.floor(rng() * 3),
    defence: 3 + Math.floor(rng() * 3), reserve: 2 + Math.floor(rng() * 3), wild: rng() < 0.5 ? 1 : 0,
  });
  const rivals = [];
  for (let i = 0; i < mind.guesses; i++) {
    rivals.push(draftOrders(s.board, s.layout, 1 - p, rivalStock(), r, DEFAULT_MIND, rng));
  }
  let best = [], bestV = -Infinity;
  for (let k = 0; k < mind.drafts; k++) {
    const mine = draftOrders(s.board, s.layout, p, stock, r, mind, rng);
    const left = pay(stock, orderCost(mine, r), r);
    let v = 0;
    for (const theirs of rivals) {
      const pair = p === 0 ? [mine, theirs] : [theirs, mine];
      const out = resolve(s.board, s.layout, pair, r);
      v += evaluate(out.board, s.layout, p, s, mind);
      if (!last) v += (out.loot[p] - out.loot[1 - p]) * mind.save;
    }
    v /= rivals.length;
    if (!last) {
      const cap = s.rules.saveCap;
      v += mind.save * (Math.min(cap, left.march) + Math.min(cap, left.attack) + Math.min(cap, left.defence)
        + Math.min(cap, left.reserve) / s.rules.reserveRate + Math.min(cap, left.wild));
    }
    if (v > bestV) { bestV = v; best = mine; }
  }
  return best;
}

// Слабкий гравець: перша-ліпша чернетка без обдумування.
export function sloppyOrders(s, p, rng) {
  return draftOrders(s.board, s.layout, p, stockOf(s, p), turnRules(s), DEFAULT_MIND, rng);
}

const frontier = (s, p) => HEXES.map((_, h) => h)
  .filter((h) => s.board.owner[h] === p && s.layout.kind[h] !== 'base' && touches(s.board, h, 1 - p));

export function useSparks(s, p, rng) {
  while (s.players[p].sparks > 0) {
    const raids = frontier(s, 1 - p).filter((h) => s.board.fort[h] > 0 && !s.raided.includes(h));
    const repairs = frontier(s, p).filter((h) => s.board.fort[h] < s.rules.fortMax);
    const kind = raids.length && (rng() < 0.6 || !repairs.length) ? 'raid' : repairs.length ? 'repair' : null;
    if (!kind) return;
    const list = kind === 'raid' ? raids : repairs;
    const top = Math.max(...list.map((h) => s.layout.value[h]));
    const h = pick(list.filter((x) => s.layout.value[x] === top || rng() < 0.3), rng) ?? list[0];
    act(s, { t: 'sortie', p, kind, h });
  }
}

export function doStage(s, p, rng, odds) {
  const pl = s.players[p];
  const st = PULLUP_STAGES[pl.stage];
  if (!st || rng() > odds[pl.stage]) return;
  let h;
  if (st.pick === 'fortify') h = pick(frontier(s, p), rng);
  if (st.pick === 'strike') {
    const walls = frontier(s, 1 - p).filter((x) => s.board.fort[x] > 1);
    const empty = HEXES.map((_, i) => i).filter((i) => s.board.owner[i] === -1);
    h = pick(empty.length ? empty : walls, rng);
  }
  if (st.pick && h === undefined) return;
  act(s, { t: 'stage', p, h });
}
