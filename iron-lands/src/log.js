// Журнал сезону для розбору та підрахунок прогресу навантажень.

import { GROUPS } from './rules.js';
import { fullActions } from './season.js';

// Одне число, щоб порівнювати підходи однієї вправи між собою.
// З вагою: розрахунковий максимум за формулою Еплі; без ваги: повторення чи секунди.
export const strength = (x) => (x.kg > 0 ? x.kg * (1 + x.n / 30) : x.n);

// Скільки кілограмів піднято за підхід. Для гантелей вага записана за одну.
export const lifted = (x) => (x.unit === 'secs' ? 0 : x.kg * x.n * (x.pair ? 2 : 1));

// Прогрес гравця за вправами: найкращий підхід кожного тренування від першого до останнього.
export function progressOf(sets, p) {
  const by = new Map();
  for (const x of sets) {
    if (x.p !== p) continue;
    const key = x.ex + (x.kg > 0 ? '' : '|0');      // з вагою і без ваги рахуємо окремо
    if (!by.has(key)) by.set(key, { ex: x.ex, name: x.name, group: x.group, unit: x.unit, sets: 0, days: new Map() });
    const e = by.get(key);
    e.sets++;
    const when = x.season ? `${x.season}:${x.turn}` : String(x.turn);
    const d = e.days.get(when);
    if (!d) e.days.set(when, { turn: x.turn, day: x.day, kg: x.kg, n: x.n, power: strength(x), volume: lifted(x) || x.n });
    else {
      d.volume += lifted(x) || x.n;
      if (strength(x) > d.power) Object.assign(d, { kg: x.kg, n: x.n, power: strength(x) });
    }
  }
  return [...by.values()].map(({ days, ...e }) => {
    const raw = [...days.values()];
    const change = raw.length > 1 ? +(raw[raw.length - 1].power / raw[0].power - 1).toFixed(4) : null;
    return { ...e, line: raw.map((d) => ({ ...d, power: +d.power.toFixed(2) })), change };
  }).sort((a, b) => (b.change ?? -9) - (a.change ?? -9) || b.sets - a.sets);
}

// Навантаження по ходах: тоннаж, повторення без ваги, підходи за групами, щоденні віджимання.
export function loadByTurn(s, p) {
  const upto = Math.max(s.turns.length, ...s.sets.map((x) => x.turn), 0);
  const out = Array.from({ length: upto }, (_, i) => ({
    turn: i + 1, sets: 0, kg: 0, reps: 0, secs: 0, pushups: 0,
    groups: Object.fromEntries(Object.keys(GROUPS).map((g) => [g, 0])),
  }));
  for (const x of s.sets) {
    if (x.p !== p) continue;
    const t = out[x.turn - 1];
    t.sets++;
    t.groups[x.group]++;
    if (x.unit === 'secs') t.secs += x.n;
    else if (x.kg > 0) t.kg += lifted(x);
    else t.reps += x.n;
  }
  for (const x of s.pushups) if (x.p === p && out[x.turn - 1]) out[x.turn - 1].pushups += x.n;
  for (const t of out) t.kg = Math.round(t.kg);
  return out;
}

// Підходи з готового журналу. Хід рахуємо за розкриттями, без самого рушія,
// щоб старі журнали читалися й після зміни правил.
export function setsOf(log) {
  let turn = 1;
  const out = [];
  for (const a of log.actions) {
    if (a.t === 'reveal') turn++;
    if (a.t === 'set') out.push({ ...a, turn });
  }
  return out;
}

// Повний журнал. setup + actions дозволяють відтворити сезон до останнього наказу,
// решта вже порахована, щоб журнал можна було читати й без коду.
export function seasonLog(s, bot = false) {
  return {
    format: 'iron-lands-log',
    v: 1,
    season: {
      id: s.id, mode: s.mode, bot, startedAt: s.startedAt, endedAt: s.endedAt,
      turnsPlayed: s.turns.length, turnsTotal: s.rules.turns, over: s.over, winner: s.winner, score: s.score.slice(),
    },
    players: s.players.map((pl) => ({ name: pl.name, best: { ...pl.best }, norm: pl.norm, stage: pl.stage })),
    rules: s.rules,
    turns: s.turns,
    load: [loadByTurn(s, 0), loadByTurn(s, 1)],
    progress: [progressOf(s.sets, 0), progressOf(s.sets, 1)],
    feedback: s.feedback,
    setup: s.setup,
    actions: fullActions(s),
  };
}
