// Мапа й бій. Чисті функції без сховища та інтерфейсу:
// їх однаково використовують гра, симуляція та розбір журналів.

export const RADIUS = 2;

// 19 гексів. Гравець 0 починає знизу, гравець 1 зверху.
export const HEXES = [];
for (let q = -RADIUS; q <= RADIUS; q++) {
  for (let r = -RADIUS; r <= RADIUS; r++) {
    if (Math.abs(q + r) <= RADIUS) HEXES.push({ q, r });
  }
}

const key = (q, r) => q + ',' + r;
const indexOf = new Map(HEXES.map((h, i) => [key(h.q, h.r), i]));
export const hexAt = (q, r) => indexOf.get(key(q, r));

const DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
export const NEIGHBOURS = HEXES.map(({ q, r }) =>
  DIRS.map(([dq, dr]) => hexAt(q + dq, r + dr)).filter((i) => i !== undefined));

export const BASES = [hexAt(0, 2), hexAt(0, -2)];
export const CENTRE = hexAt(0, 0);
export const FLANKS = [hexAt(-2, 1), hexAt(2, -1)];
export const MIDDLE = [FLANKS[0], CENTRE, FLANKS[1]];

// Дзеркало відносно лінії фронту: так обидва мають однакову мапу.
export const mirror = (i) => hexAt(HEXES[i].q, -HEXES[i].q - HEXES[i].r);

// Випадкові числа з зерном: той самий сезон завжди відтворюється однаково.
export function makeRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Розкладка: Кузня і Вежа на флангах, симетрична пара Руїн.
export function makeLayout(rng) {
  const kind = HEXES.map(() => 'plain');
  const value = HEXES.map(() => 1);
  for (const b of BASES) kind[b] = 'base';
  for (const m of MIDDLE) value[m] = 2;
  kind[CENTRE] = 'heart';
  const swap = rng() < 0.5;
  kind[FLANKS[swap ? 1 : 0]] = 'forge';
  kind[FLANKS[swap ? 0 : 1]] = 'tower';
  const spots = [hexAt(2, 0), hexAt(1, 0), hexAt(-1, 1), hexAt(-2, 2)];
  const spot = spots[Math.floor(rng() * spots.length)];
  kind[spot] = 'ruins';
  kind[mirror(spot)] = 'ruins';
  return { kind, value };
}

export function makeBoard() {
  const owner = HEXES.map(() => -1);
  BASES.forEach((b, p) => { owner[b] = p; });
  return { owner, fort: HEXES.map(() => 0), looted: HEXES.map(() => false) };
}

export const cloneBoard = (b) => ({
  owner: b.owner.slice(), fort: b.fort.slice(), looted: b.looted.slice(),
});

export const touches = (board, h, p) => {
  const ns = NEIGHBOURS[h];
  for (let i = 0; i < ns.length; i++) if (board.owner[ns[i]] === p) return true;
  return false;
};

export function countHexes(board, p) {
  let n = 0;
  for (const o of board.owner) if (o === p) n++;
  return n;
}

export function landValue(board, layout, p) {
  let n = 0;
  for (let i = 0; i < board.owner.length; i++) if (board.owner[i] === p) n += layout.value[i];
  return n;
}

// Фортеця: повністю укріплений гекс на кордоні з суперником.
export const isFortress = (board, h, r) =>
  board.owner[h] !== -1 && board.fort[h] >= r.fortMax && touches(board, h, 1 - board.owner[h]);

// Очки за територію: вартість гексів плюс фортеці.
export function landPoints(board, layout, p, r) {
  let n = landValue(board, layout, p);
  for (let h = 0; h < board.owner.length; h++) {
    if (board.owner[h] === p && isFortress(board, h, r)) n += r.fortressPoints;
  }
  return n;
}

const holdsNear = (board, layout, h, p, kind) => {
  const ns = NEIGHBOURS[h];
  for (let i = 0; i < ns.length; i++) {
    if (layout.kind[ns[i]] === kind && board.owner[ns[i]] === p) return true;
  }
  return false;
};

// Захист гекса без урахування ще не розкритих наказів.
export const defenceOf = (board, layout, h, r) =>
  r.baseDefence + board.fort[h]
  + (holdsNear(board, layout, h, board.owner[h], 'tower') ? r.towerBonus : 0);

// Додаток до атаки гравця p на гекс h.
export const attackExtra = (board, layout, h, p, r) =>
  r.attackBonus + (holdsNear(board, layout, h, p, 'forge') ? r.forgeBonus : 0);

// Чи можна взагалі віддати такий наказ. Повертає текст причини або null.
export function orderProblem(board, layout, p, o, r) {
  const owner = board.owner[o.h];
  if (owner === undefined || !Number.isInteger(o.n) || o.n < 1) return 'Некоректний наказ';
  if (o.t === 'fort') {
    if (owner !== p) return 'Укріплювати можна лише свої гекси';
    if (layout.kind[o.h] === 'base') return 'Базу захопити неможливо, укріплення їй не потрібне';
    if (board.fort[o.h] >= r.fortMax) return 'Гекс уже укріплений до максимуму';
    return null;
  }
  if (!touches(board, o.h, p)) return 'Гекс не межує з вашою територією';
  if (o.t === 'take') {
    if (owner !== -1) return 'Гекс уже зайнятий';
    if (o.n < r.captureCost) return `Потрібно щонайменше ${r.captureCost} марш`;
    return null;
  }
  if (o.t === 'hit') {
    if (owner !== 1 - p) return 'Атакувати можна лише гекси суперника';
    if (layout.kind[o.h] === 'base') return 'Базу захопити неможливо';
    return null;
  }
  return 'Некоректний наказ';
}

export function orderCost(orders, r) {
  const c = { march: 0, attack: 0, defence: 0 };
  for (const o of orders) {
    if (o.t === 'fort') c.defence += o.n;
    else if (o.t === 'take') c.march += o.n;
    else { c.attack += o.n; c.march += r.attackMarch; }
  }
  return c;
}

// Списує вартість із запасу. Нестачу покривають резерв, потім джокери.
// Повертає новий запас або null, якщо жетонів не вистачає.
export function pay(stock, cost, r) {
  const left = { ...stock };
  let short = 0;
  for (const t of ['march', 'attack', 'defence']) {
    left[t] -= cost[t];
    if (left[t] < 0) { short -= left[t]; left[t] = 0; }
  }
  const fromReserve = Math.min(short, Math.floor(left.reserve / r.reserveRate));
  left.reserve -= fromReserve * r.reserveRate;
  left.wild -= short - fromReserve;
  return left.wild < 0 ? null : left;
}

// Розкриття ходу. orders = [накази гравця 0, накази гравця 1].
// Порядок: укріплення, потім атаки, потім захоплення нейтральних.
// Усі межі беруться з мапи на початок ходу, тож хто «перший», не важливо.
// events (якщо передано) отримує опис усього, що сталося.
export function resolve(board, layout, orders, r, events) {
  const start = board;
  const next = cloneBoard(board);
  const loot = [0, 0];

  for (let p = 0; p < 2; p++) {
    for (const o of orders[p]) {
      if (o.t !== 'fort') continue;
      const before = next.fort[o.h];
      next.fort[o.h] = Math.min(r.fortMax, before + o.n * r.fortPer);
      if (events) events.push({ t: 'fort', p, h: o.h, from: before, to: next.fort[o.h] });
    }
  }

  const walls = next.fort.slice();
  for (let p = 0; p < 2; p++) {
    for (const o of orders[p]) {
      if (o.t !== 'hit') continue;
      const power = o.n + attackExtra(start, layout, o.h, p, r);
      const defence = r.baseDefence + walls[o.h]
        + (holdsNear(start, layout, o.h, 1 - p, 'tower') ? r.towerBonus : 0);
      const won = power > defence;
      if (won) {
        next.owner[o.h] = p;
        next.fort[o.h] = 0;
      } else {
        next.fort[o.h] = Math.max(0, walls[o.h] - 1);
      }
      if (events) events.push({ t: 'hit', p, h: o.h, n: o.n, power, defence, won });
    }
  }

  const claims = new Map();
  for (let p = 0; p < 2; p++) {
    for (const o of orders[p]) {
      if (o.t !== 'take') continue;
      if (!claims.has(o.h)) claims.set(o.h, [0, 0]);
      claims.get(o.h)[p] = o.n;
    }
  }
  for (const [h, n] of claims) {
    if (n[0] === n[1]) {
      if (events) events.push({ t: 'clash', h, n: n[0] });
      continue;
    }
    const p = n[0] > n[1] ? 0 : 1;
    next.owner[h] = p;
    next.fort[h] = 0;
    if (events) events.push({ t: 'take', p, h, n: n[p], against: n[1 - p] });
  }

  for (let h = 0; h < next.owner.length; h++) {
    if (layout.kind[h] === 'ruins' && !next.looted[h] && next.owner[h] !== -1) {
      next.looted[h] = true;
      loot[next.owner[h]] += r.ruinsWild;
      if (events) events.push({ t: 'loot', p: next.owner[h], h, wild: r.ruinsWild });
    }
  }

  return { board: next, loot };
}
