// Один сезон між двома ботами та його показники.

import { makeRng } from '../src/board.js';
import { createSeason, act } from '../src/season.js';
import {
  SPLITS, DEFAULT_MIND, splitSets, planOrders, sloppyOrders, useSparks, doStage, GROUP_ORDER,
} from '../src/bots.js';

export const DEFAULT_PLAYER = {
  split: 'рівний',      // або масив часток
  volume: [12, 15],     // робочих підходів за хід
  miss: 0.05,           // шанс пропустити тренування
  spark: 0.75,          // шанс виконати денну норму віджимань
  record: 0.6,          // шанс рекорду за хід, починаючи з другого
  stages: [0.8, 0.6, 0.4, 0.06],
  extra: null,          // {тип: n}: додаткові жетони щоходу, щоб виміряти їхню ціну
  sloppy: false,
  mind: {},
};

const DAYS = [2, 2, 3];   // Пн–Вт, Ср–Чт, Пт–Нд

export function playSeason({ seed, a = {}, b = {}, rules = {}, duel = 0.3, keep = false }) {
  const rng = makeRng(seed ^ 0x5bd1e995);
  const cfg = [{ ...DEFAULT_PLAYER, ...a }, { ...DEFAULT_PLAYER, ...b }];
  const minds = cfg.map((c) => ({ ...DEFAULT_MIND, ...c.mind }));
  const s = createSeason({
    id: 'sim' + seed, seed, rules, mode: 'sim',
    players: [{ name: 'A', best: { pushups: 20, plank: 60 } }, { name: 'B', best: { pushups: 20, plank: 60 } }],
  });
  let id = 0, day = 0;
  while (!s.over) {
    const days = DAYS[(s.turn - 1) % 3];
    for (let p = 0; p < 2; p++) {
      const c = cfg[p];
      if (rng() >= c.miss) {
        const [lo, hi] = c.volume;
        const volume = lo + Math.floor(rng() * (hi - lo + 1));
        // Спліт може чергуватися: масив із кількох часток на різні ходи.
        const plan = Array.isArray(c.split) ? c.split : SPLITS[c.split];
        const split = Array.isArray(plan[0]) ? plan[(s.turn - 1) % plan.length] : plan;
        const n = splitSets(split, volume, s.rules.groupCap, rng);
        GROUP_ORDER.forEach((group, g) => {
          for (let i = 0; i < n[g]; i++) {
            act(s, { t: 'set', p, id: 's' + id++, ex: group, group, kg: 0, n: 10, day: 'd' + day });
          }
        });
        if (s.turn > 1 && rng() < c.record) s.players[p].bonus.push({ why: 'record', token: 'wild', n: s.rules.recordWild });
        doStage(s, p, rng, c.stages);
      }
      for (const token in c.extra || {}) s.players[p].bonus.push({ why: 'extra', token, n: c.extra[token] });
    }
    if (rng() < duel) act(s, { t: 'duel', kind: 'plank', n: [50 + rng() * 10, 50 + rng() * 10] });
    for (let d = 0; d < days; d++, day++) {
      const first = rng() < 0.5 ? 0 : 1;
      for (const p of [first, 1 - first]) {
        if (rng() < cfg[p].spark) act(s, { t: 'pushups', p, n: 12, day: 'd' + day });
        useSparks(s, p, rng);
      }
    }
    for (let p = 0; p < 2; p++) {
      const list = cfg[p].sloppy ? sloppyOrders(s, p, rng) : planOrders(s, p, minds[p], rng);
      const res = act(s, { t: 'orders', p, list });
      if (!res.ok) throw new Error('Бот віддав неможливий наказ: ' + res.error);
    }
    const res = act(s, { t: 'reveal' });
    if (!res.ok) throw new Error(res.error);
  }
  return keep ? s : digest(s);
}

export function digest(s) {
  const lead = s.turns.map((t) => Math.sign(t.score[0] - t.score[1]));
  const land = s.turns.map((t) => t.land[0] - t.land[1]);
  let prev = null;
  const d = {
    winner: s.winner, margin: Math.abs(s.score[0] - s.score[1]), total: s.score[0] + s.score[1],
    lead, land, changes: [], taken: [], hits: 0, hitsWon: 0, forts: 0, clashes: 0, spent: [0, 0], wasted: 0, neutral: [],
  };
  for (const t of s.turns) {
    d.changes.push(prev ? t.owner.filter((o, i) => o !== prev[i]).length : t.hexes[0] + t.hexes[1] - 2);
    d.taken.push(t.events.filter((e) => e.t === 'hit' && e.won).length);
    d.neutral.push(t.owner.filter((o) => o === -1).length);
    for (const e of t.events) {
      if (e.t === 'hit') { d.hits++; if (e.won) d.hitsWon++; }
      if (e.t === 'fort') d.forts += e.to - e.from;
      if (e.t === 'clash') d.clashes++;
    }
    prev = t.owner;
  }
  // Чи міг відсталий теоретично перемогти в останньому ході.
  const before = s.turns[s.turns.length - 2];
  const last = s.turns[s.turns.length - 1];
  const gap = before.score[0] - before.score[1];
  d.openFinale = Math.sign(gap) !== Math.sign(s.score[0] - s.score[1])
    || Math.abs(gap) < Math.abs(last.points[0] - last.points[1]);
  return d;
}
