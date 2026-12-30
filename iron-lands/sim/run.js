// Перевірка балансу: npm run sim
// Проганяє тисячі сезонів між ботами й друкує таблиці. Півтори хвилини на 4 ядрах.

import { makePool } from './pool.js';
import { SPLITS } from '../src/bots.js';
import { makeRng } from '../src/board.js';
import { LONG_SEASON } from '../src/rules.js';

// Правила, з яких починали: без фортець, 15 підходів за хід, завжди 1 джокер відсталому.
const FIRST_DRAFT = { turnCap: 15, fortressPoints: 0, underdogStep: 100 };
const TOKENS = ['march', 'attack', 'defence', 'reserve', 'wild'];

const pool = makePool();
const pc = (x) => (x * 100).toFixed(0) + '%';
const err = (n) => (98 / Math.sqrt(n)).toFixed(1);
const table = (title, head, rows) => {
  console.log(`\n${title}\n`);
  console.log(`| ${head.join(' | ')} |\n|${head.map(() => '---').join('|')}|`);
  for (const r of rows) console.log(`| ${r.join(' | ')} |`);
};

async function overview(rules) {
  const { runs, draws, n } = await pool.match({ n: 2000, rules, keep: true, seed: 31 });
  const mean = (f) => runs.reduce((a, d) => a + f(d), 0) / runs.length;
  const turns = runs[0].lead.length;
  const leader = (turn) => {
    const list = runs.filter((d) => d.lead[turn - 1] !== 0);
    return list.filter((d) => d.lead[turn - 1] === (d.winner === 0 ? 1 : -1)).length / list.length;
  };
  return {
    draws: draws / n, first: leader(turns / 3), second: leader((turns / 3) * 2),
    bottom: runs.filter((d) => d.winner === 0).length / n,
    margin: mean((d) => d.margin), total: mean((d) => d.total),
    changes: runs[0].changes.map((_, i) => mean((d) => d.changes[i]).toFixed(1)),
    hits: mean((d) => d.hits), won: mean((d) => d.hitsWon) / mean((d) => d.hits),
  };
}

const share = async (a, b, n, rules, seed = 8800) => (await pool.match({ a, b, n, rules, seed })).share;
const values = (rules, n) => Promise.all([
  ...TOKENS.map((t) => share({ extra: { [t]: 1 } }, {}, n, rules)),
  share({ spark: 1 }, { spark: 0.55 }, n, rules),   // приблизно одна вилазка різниці за хід
]);

// Частка перемог A за першої версії правил і за нинішньої.
const compare = async (title, a, b) =>
  [title, ...(await Promise.all([FIRST_DRAFT, {}].map((rules) => share(a, b, 600, rules)))).map(pc)];

async function exploit() {
  const rng = makeRng(2026);
  const rnd = (lo, hi) => +(lo + rng() * (hi - lo)).toFixed(2);
  const list = [];
  while (list.length < 70) {
    const split = Array.from({ length: 4 }, () => Math.floor(rng() * 6));
    if (split.reduce((a, b) => a + b, 0) < 6) continue;
    const mind = rng() < 0.4 ? {} : { take: rnd(0.5, 2.5), hit: rnd(0.4, 2.5), fort: rnd(0.2, 2.5), hold: rnd(0.4, 1), wall: rnd(0.05, 0.8), save: rnd(0.1, 1) };
    list.push({ split, mind });
  }
  const first = await Promise.all(list.map(async (c) => ({ c, s: await share(c, {}, 100, {}, 77) })));
  first.sort((x, y) => y.s - x.s);
  // Друга вибірка з іншими зернами, інакше переможцем виглядав би просто щасливчик.
  const best = await Promise.all(first.slice(0, 6).map(async ({ c }) => ({ c, s: await share(c, {}, 600, {}, 550001) })));
  return { tried: list.length, best: best.sort((x, y) => y.s - x.s) };
}

const [now, long, before, after, splits, habits, broken] = await Promise.all([
  overview({}), overview(LONG_SEASON),
  values(FIRST_DRAFT, 800), values({}, 1000),
  Promise.all(Object.keys(SPLITS).slice(1).map((k) => compare(k, { split: k }, {}))),
  Promise.all([
    ['9–12 підходів за хід проти 12–15', { volume: [9, 12] }, {}],
    ['8–9 підходів проти 12–15', { volume: [8, 9] }, {}],
    ['8–9 підходів і фора 2 джокери', { volume: [8, 9], extra: { wild: 2 } }, {}],
    ['пропуск кожного 6-го тренування', { miss: 1 / 6 }, { miss: 0 }],
    ['норма віджимань щодня проти 30% днів', { spark: 1 }, { spark: 0.3 }],
    ['рекорд щоходу проти жодного', { record: 1 }, { record: 0 }],
    ['ходи навмання проти обдуманих', { sloppy: true }, {}],
  ].map(([k, a, b]) => compare(k, a, b))),
  exploit(),
]);

table('Сезон загалом', ['Показник', '6 ходів', '12 ходів'], [
  ['Нічиї', pc(now.draws), pc(long.draws)],
  ['Перемоги гравця знизу мапи', pc(now.bottom), pc(long.bottom)],
  ['Лідер після 1-го підрахунку виграє', pc(now.first), pc(long.first)],
  ['Лідер після 2-го підрахунку виграє', pc(now.second), pc(long.second)],
  ['Середній рахунок на двох', now.total.toFixed(0), long.total.toFixed(0)],
  ['Середній розрив', now.margin.toFixed(0), long.margin.toFixed(0)],
  ['Атак за сезон, з них вдалих', `${now.hits.toFixed(0)}, ${pc(now.won)}`, `${long.hits.toFixed(0)}, ${pc(long.won)}`],
  ['Гекси, що змінили власника, по ходах', now.changes.join(' '), long.changes.join(' ')],
]);
table(`Ціна одного зайвого жетона щоходу: частка перемог (похибка ±${err(800)})`,
  ['Правила', 'ноги', 'груди', 'спина', 'прес', 'джокер', 'вилазка'],
  [['перша версія', ...before.map(pc)], ['після правок', ...after.map(pc)]]);
table(`Розподіл тренувань проти рівного (похибка ±${err(600)})`, ['Розподіл', 'Перша версія', 'Після правок'], splits);
table(`Звички (похибка ±${err(600)})`, ['Хто проти кого', 'Перша версія', 'Після правок'], habits);
table(`Пошук зламаної стратегії: ${broken.tried} випадкових, найкращі проти рівного тренування`,
  ['Ноги/груди/спина/прес', 'Перемоги'], broken.best.map(({ c, s }) => [c.split.join('/'), pc(s)]));

await pool.close();
