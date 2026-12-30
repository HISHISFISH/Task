// Сезон: гравці, тренування, жетони, вилазки, ходи, рахунок.
// Уся зміна стану йде через act(). Вдалі дії потрапляють у state.actions,
// тож сезон можна відтворити з початку й розібрати пізніше (див. fullActions і replay).

import { RULES, GROUPS, TOKENS, EVENTS, PULLUP_STAGES } from './rules.js';
import {
  makeRng, makeLayout, makeBoard, resolve, orderProblem, orderCost, pay,
  touches, countHexes, landPoints, MIDDLE,
} from './board.js';

const emptyStock = () => ({ march: 0, attack: 0, defence: 0, reserve: 0, wild: 0 });

function shuffle(list, rng) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function createSeason({ id, seed, mode = 'real', players, rules = {}, at = null }) {
  const r = { ...RULES, ...rules };
  const rng = makeRng(seed);
  const layout = makeLayout(rng);
  const deck = [];
  while (deck.length < r.turns) deck.push(...shuffle(Object.keys(EVENTS), rng));
  const gold = Array.from({ length: r.turns }, () => MIDDLE[Math.floor(rng() * MIDDLE.length)]);
  return {
    v: 1,
    id, seed, mode, rules: r, startedAt: at, endedAt: null,
    setup: { id, seed, mode, rules: { ...rules }, at, players: structuredClone(players) },
    layout, deck, gold,
    board: makeBoard(),
    turn: 1,
    event: null,
    players: players.map((p) => ({
      name: p.name,
      best: { pushups: p.best?.pushups || 0, plank: p.best?.plank || 0 },
      norm: Math.max(1, Math.round((p.best?.pushups || 0) * r.normShare)),
      stage: p.stage || 0,
      records: structuredClone(p.records || {}),
      carry: emptyStock(),
      bonus: [],
      sparks: 0,
      sparkDays: [],
      pushups: {},
      ready: false,
      orders: [],
      stageTurn: 0,
    })),
    sets: [],
    pushups: [],
    raided: [],
    duelTurn: 0,
    score: [0, 0],
    turns: [],
    actions: [],
    feedback: [],
    over: false,
    winner: null,
  };
}

// Правила поточного ходу з урахуванням події.
export const turnRules = (s) => (s.event ? { ...s.rules, ...EVENTS[s.event].rules } : s.rules);
export const goldHex = (s) => (s.event === 'gold' ? s.gold[s.turn - 1] : null);

// Жетони, зароблені підходами цього ходу, і підходи понад ліміт.
export function earned(s, p) {
  const byGroup = { legs: 0, push: 0, pull: 0, core: 0 };
  const counted = [];
  let total = 0, over = 0, record = false;
  for (const x of s.sets) {
    if (x.p !== p || x.turn !== s.turn) continue;
    if (x.record) record = true;
    if (!x.skip && total < s.rules.turnCap && byGroup[x.group] < s.rules.groupCap) {
      byGroup[x.group]++;
      total++;
      counted.push(x.id);
    } else over++;
  }
  return { byGroup, total, over, record, counted };
}

// Усе, що гравець може витратити зараз.
export function stockOf(s, p) {
  const st = { ...s.players[p].carry };
  const e = earned(s, p);
  for (const g in GROUPS) st[GROUPS[g].token] += e.byGroup[g];
  if (e.record) st.wild += s.rules.recordWild;
  st.wild += s.rules.handicap[p];
  for (const b of s.players[p].bonus) st[b.token] += b.n;
  return st;
}

// Рекорд: побити власний результат з минулих тренувань. Та сама чи більша вага,
// та сама чи більша кількість, і хоча б щось одне більше.
// now — підходи цього ж ходу: повторити щойно встановлений рекорд ще не рекорд.
export function isRecord(records, x, now = []) {
  const past = records[x.ex];
  if (!past || !past.length) return false;
  if (now.some((o) => o.ex === x.ex && o.kg >= x.kg && o.n >= x.n)) return false;
  if (x.kg > 0 && x.n < 5) return false;   // не заохочуємо максимуми на кілька повторень
  let better = false;
  for (const o of past) {
    if (o.kg >= x.kg && o.n >= x.n) return false;
    if (x.kg >= o.kg && x.n >= o.n) better = true;
  }
  return better;
}

// Позначка рекорду залежить від попередніх підходів ходу, тож після видалення рахуємо їх наново.
function markRecords(s, p) {
  const before = [];
  for (const x of s.sets) {
    if (x.p !== p || x.turn !== s.turn) continue;
    x.record = isRecord(s.players[p].records, x, before);
    before.push(x);
  }
}

function mergeRecords(records, sets) {
  for (const x of sets) {
    const past = records[x.ex] || (records[x.ex] = []);
    if (past.some((o) => o.kg >= x.kg && o.n >= x.n)) continue;
    records[x.ex] = past.filter((o) => !(x.kg >= o.kg && x.n >= o.n)).concat({ kg: x.kg, n: x.n });
  }
}

const fail = (error) => ({ ok: false, error });
const num = (x) => Number.isFinite(x) && x >= 0;

const handlers = {
  // Один робочий підхід.
  set(s, a) {
    const pl = s.players[a.p];
    if (!GROUPS[a.group] || !a.ex) return fail('Оберіть вправу');
    const kg = a.kg || 0;
    if (!num(kg) || !num(a.n) || a.n < 1) return fail('Вкажіть кількість');
    const x = {
      id: a.id, p: a.p, turn: s.turn, day: a.day, at: a.at,
      ex: a.ex, name: a.name || a.ex, group: a.group, unit: a.unit || 'reps', kg, n: a.n,
    };
    if (a.pair) x.pair = true;               // дві гантелі або кожна рука окремо: тоннаж подвійний
    if (a.skip) x.skip = true;
    s.sets.push(x);
    markRecords(s, a.p);
    if (pl.ready) pl.ready = false;
    return { ok: true, set: x };
  },

  unset(s, a) {
    const i = s.sets.findIndex((x) => x.id === a.id && x.p === a.p && x.turn === s.turn);
    if (i < 0) return fail('Підхід не знайдено');
    s.sets.splice(i, 1);
    markRecords(s, a.p);
    s.players[a.p].ready = false;
    return { ok: true };
  },

  // Не зараховувати підхід, щоб звільнити місце в ліміті іншому. У прогрес він іде однаково.
  skip(s, a) {
    const x = s.sets.find((o) => o.id === a.id && o.p === a.p && o.turn === s.turn);
    if (!x) return fail('Підхід не знайдено');
    x.skip = Boolean(a.on);
    s.players[a.p].ready = false;
    return { ok: true };
  },

  // Щоденні віджимання. Виконана норма дає вилазку, не більше однієї на день.
  pushups(s, a) {
    const pl = s.players[a.p];
    if (!num(a.n) || a.n < 1) return fail('Вкажіть кількість');
    pl.pushups[a.day] = (pl.pushups[a.day] || 0) + a.n;
    s.pushups.push({ p: a.p, turn: s.turn, day: a.day, at: a.at, n: a.n });
    let spark = false, full = false;
    if (pl.pushups[a.day] >= pl.norm && !pl.sparkDays.includes(a.day)) {
      pl.sparkDays.push(a.day);
      if (pl.sparks < s.rules.sparkMax) { pl.sparks++; spark = true; } else full = true;
    }
    return { ok: true, spark, full, total: pl.pushups[a.day] };
  },

  // Виправлення помилки: нова сума віджимань за день.
  pushfix(s, a) {
    const pl = s.players[a.p];
    if (!num(a.n)) return fail('Вкажіть кількість');
    const lost = a.n < pl.norm && pl.sparkDays.includes(a.day);
    if (lost && pl.sparks < 1) return fail('Вилазку за цей день уже використано');
    const before = pl.pushups[a.day] || 0;
    pl.pushups[a.day] = 0;
    s.pushups.push({ p: a.p, turn: s.turn, day: a.day, at: a.at, n: -before });
    if (lost) {
      pl.sparks--;
      pl.sparkDays = pl.sparkDays.filter((d) => d !== a.day);
    }
    return a.n ? handlers.pushups(s, a) : { ok: true, total: 0 };
  },

  // Вилазка: миттєва відкрита дія.
  sortie(s, a) {
    const pl = s.players[a.p];
    const r = turnRules(s);
    if (pl.sparks < 1) return fail('Немає вилазок');
    if (a.kind === 'scout') {
      if (r.fog) return fail('У тумані розвідка не працює');
      pl.sparks--;
      return { ok: true, seen: stockOf(s, 1 - a.p) };
    }
    const owner = s.board.owner[a.h];
    if (s.layout.kind[a.h] === 'base') return fail('Бази вилазки не чіпають');
    if (a.kind === 'raid') {
      if (owner !== 1 - a.p || !touches(s.board, a.h, a.p)) return fail('Потрібен гекс суперника на вашому кордоні');
      if (s.raided.includes(a.h)) return fail('Цей гекс уже пошкоджено цього ходу');
      if (s.board.fort[a.h] < 1) {
        if (!r.fog) return fail('Там немає укріплень');
        // У тумані відмова видала б таємницю, тож вилазка просто йде намарно.
        pl.sparks--;
        s.raided.push(a.h);
        return { ok: true, empty: true };
      }
      s.board.fort[a.h]--;
      s.raided.push(a.h);
    } else if (a.kind === 'repair') {
      if (owner !== a.p) return fail('Ремонтувати можна лише свій гекс');
      if (s.board.fort[a.h] >= s.rules.fortMax) return fail('Гекс уже укріплений до максимуму');
      s.board.fort[a.h]++;
    } else return fail('Невідома вилазка');
    pl.sparks--;
    return { ok: true };
  },

  // Дуель: відсоток від власного рекорду, тож різниця в силі не заважає.
  duel(s, a) {
    if (s.duelTurn === s.turn) return fail('Дуель цього ходу вже була');
    const best = s.players.map((pl) => pl.best[a.kind]);
    if (!best[0] || !best[1]) return fail('Спершу вкажіть рекорди обох');
    if (!num(a.n[0]) || !num(a.n[1])) return fail('Вкажіть результати обох');
    const share = [a.n[0] / best[0], a.n[1] / best[1]];
    const winner = share[0] === share[1] ? null : share[0] > share[1] ? 0 : 1;
    if (winner !== null) s.players[winner].bonus.push({ why: 'duel', token: 'wild', n: s.rules.duelWild });
    s.players.forEach((pl, p) => { pl.best[a.kind] = Math.max(pl.best[a.kind], a.n[p]); });
    s.duelTurn = s.turn;
    return { ok: true, winner, share };
  },

  // Етап на шляху до першого підтягування.
  stage(s, a) {
    const pl = s.players[a.p];
    const st = PULLUP_STAGES[pl.stage];
    if (!st) return fail('Усі етапи пройдено');
    if (pl.stageTurn === s.turn) return fail('Один етап за хід');
    if (st.give) for (const token in st.give) pl.bonus.push({ why: 'stage', token, n: st.give[token] });
    if (st.pick) {
      const owner = s.board.owner[a.h];
      if (owner === undefined || s.layout.kind[a.h] === 'base') return fail('Оберіть гекс');
      if (st.pick === 'fortify') {
        if (owner !== a.p) return fail('Оберіть свій гекс');
        s.board.fort[a.h] = s.rules.fortMax;
      } else if (owner === -1) {
        s.board.owner[a.h] = a.p;
        if (s.layout.kind[a.h] === 'ruins' && !s.board.looted[a.h]) {
          s.board.looted[a.h] = true;
          pl.bonus.push({ why: 'ruins', token: 'wild', n: s.rules.ruinsWild });
        }
      } else if (owner === 1 - a.p) {
        s.board.fort[a.h] = 0;
      } else return fail('Оберіть нейтральний або ворожий гекс');
    }
    pl.stage++;
    pl.stageTurn = s.turn;
    return { ok: true, stage: st.id };
  },

  // Таємні накази. Гравець готовий, але може передумати до розкриття.
  orders(s, a) {
    const r = turnRules(s);
    const seen = new Set();
    for (const o of a.list) {
      if (seen.has(o.h)) return fail('На гекс можна віддати лише один наказ');
      seen.add(o.h);
      const why = orderProblem(s.board, s.layout, a.p, o, r);
      if (why) return fail(why);
    }
    if (!pay(stockOf(s, a.p), orderCost(a.list, r), r)) return fail('Не вистачає жетонів');
    s.players[a.p].orders = a.list.map((o) => ({ t: o.t, h: o.h, n: o.n }));
    s.players[a.p].ready = true;
    return { ok: true };
  },

  unlock(s, a) {
    s.players[a.p].ready = false;
    return { ok: true };
  },

  reveal(s, a) {
    if (!s.players[0].ready || !s.players[1].ready) return fail('Обидва гравці мають віддати накази');
    return { ok: true, turn: revealTurn(s, a.at) };
  },
};

function revealTurn(s, at) {
  const r = turnRules(s);
  const events = [];
  const stocks = [stockOf(s, 0), stockOf(s, 1)];
  const gained = [earned(s, 0), earned(s, 1)];
  const spent = [], rest = [], bonus = s.players.map((pl) => pl.bonus);
  const orders = s.players.map((pl, p) => {
    // Вилазки могли змінити мапу після наказу: зайве повертаємо гравцеві.
    const valid = [];
    for (const o of pl.orders) {
      if (orderProblem(s.board, s.layout, p, o, r)) { events.push({ t: 'void', p, h: o.h }); continue; }
      if (o.t === 'fort') {
        const need = Math.ceil((r.fortMax - s.board.fort[o.h]) / r.fortPer);
        valid.push({ ...o, n: Math.min(o.n, need) });
      } else valid.push(o);
    }
    return valid;
  });

  s.players.forEach((pl, p) => {
    const cost = orderCost(orders[p], r);
    const left = pay(stocks[p], cost, r) || emptyStock();
    spent.push(cost);
    rest.push(left);
    pl.carry = emptyStock();
    for (const t of TOKENS) pl.carry[t] = Math.min(s.rules.saveCap, left[t]);
  });

  const out = resolve(s.board, s.layout, orders, r, events);
  s.board = out.board;

  const points = [0, 0];
  const gold = goldHex(s);
  if (gold !== null && s.board.owner[gold] !== -1) {
    points[s.board.owner[gold]] += r.goldPoints;
    events.push({ t: 'gold', p: s.board.owner[gold], h: gold, points: r.goldPoints });
  }
  const land = [landPoints(s.board, s.layout, 0, r), landPoints(s.board, s.layout, 1, r)];
  const k = s.rules.scoreAfter.indexOf(s.turn);
  if (k >= 0) {
    const mult = s.rules.scoreMult[k];
    points[0] += land[0] * mult;
    points[1] += land[1] * mult;
    events.push({ t: 'score', mult, land: land.slice() });
  }
  s.score = [s.score[0] + points[0], s.score[1] + points[1]];

  const entry = {
    turn: s.turn, event: s.event, gold, at,
    stock: stocks, sets: gained.map(({ counted, ...e }) => e), bonus, spent, left: rest, orders, events, land, points,
    hexes: [countHexes(s.board, 0), countHexes(s.board, 1)],
    score: s.score.slice(),
    owner: s.board.owner.slice(), fort: s.board.fort.slice(),
  };
  s.turns.push(entry);

  s.players.forEach((pl, p) => {
    mergeRecords(pl.records, s.sets.filter((x) => x.p === p && x.turn === s.turn));
    pl.bonus = out.loot[p] ? [{ why: 'ruins', token: 'wild', n: out.loot[p] }] : [];
    pl.orders = [];
    pl.ready = false;
  });
  s.raided = [];

  if (s.turn >= s.rules.turns) {
    s.over = true;
    s.endedAt = at;
    const diff = s.score[0] - s.score[1] || entry.hexes[0] - entry.hexes[1];
    s.winner = diff > 0 ? 0 : diff < 0 ? 1 : -1;
    return entry;
  }

  s.turn++;
  s.event = s.turn >= s.rules.eventsFrom ? s.deck[s.turn - s.rules.eventsFrom] : null;
  if (s.event === 'rain') s.board.fort = s.board.fort.map((f) => Math.max(0, f - 1));
  const gap = entry.hexes[0] - entry.hexes[1];
  if (gap) {
    const n = Math.min(s.rules.underdogMax, Math.ceil(Math.abs(gap) / s.rules.underdogStep));
    s.players[gap < 0 ? 0 : 1].bonus.push({ why: 'underdog', token: 'wild', n });
  }
  return entry;
}

// Журнал тримаємо коротким: без видалених підходів і скасованих наказів, а сам підхід
// лишаємо тільки в s.sets. Інакше довгий сезон не влазив би в один запис бази.
function note(s, a) {
  const log = s.actions;
  const forget = (same) => {
    for (let i = log.length - 1; i >= 0 && log[i].t !== 'reveal'; i--) if (same(log[i])) log.splice(i, 1);
  };
  if (['set', 'unset', 'skip', 'orders', 'unlock'].includes(a.t)) forget((x) => x.t === 'orders' && x.p === a.p);
  if (a.t === 'unset') forget((x) => x.t === 'set' && x.id === a.id);
  if (a.t === 'feedback') forget((x) => x.t === 'feedback' && x.p === a.p);
  if (a.t === 'set') log.push({ t: 'set', p: a.p, id: a.id });
  else if (!['unset', 'skip', 'unlock'].includes(a.t)) log.push(a);
}

export function act(s, a) {
  if (s.over && a.t !== 'feedback') return fail('Сезон завершено');
  const h = handlers[a.t];
  if (!h) return fail('Невідома дія');
  const res = h(s, a);
  if (res.ok) note(s, a);
  return res;
}

// Дії з повними даними підходів, придатні для replay().
export function fullActions(s) {
  const sets = new Map(s.sets.map((x) => [x.id, x]));
  return s.actions.map((a) => {
    if (a.t !== 'set') return a;
    const { turn, record, ...x } = sets.get(a.id);
    return { t: 'set', ...x };
  });
}

handlers.feedback = (s, a) => {
  s.feedback = s.feedback.filter((f) => f.p !== a.p).concat({ p: a.p, fun: a.fun, note: a.note || '' });
  return { ok: true };
};

// Повторює сезон із журналу дій. Потрібно для тестів і розбору.
export function replay(setup, actions) {
  const s = createSeason(setup);
  for (const a of actions) {
    const res = act(s, a);
    if (!res.ok) throw new Error(`Дія ${a.t} не відтворилась: ${res.error}`);
  }
  return s;
}
