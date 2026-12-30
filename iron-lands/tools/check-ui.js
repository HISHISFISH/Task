// Перевірка сторінки в справжньому браузері: npm run check-ui
// Потрібен Playwright із Chromium (у хмарних сесіях Claude Code він уже є).
// Сценарії йдуть паралельно: сезон на двох, збереження в базі Claude, старт після бота, розміри екранів.

import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { createSeason, act, replay } from '../src/season.js';
import { seasonLog } from '../src/log.js';
import { EXERCISES } from '../src/exercises.js';
import { LONG_SEASON } from '../src/rules.js';
import { blankSave } from '../src/ui/store.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const URL_ = new URL('../dist/index.html', import.meta.url).href;

// Вигадана база Claude: живе в іншому ключі, тож очищення телефона її не зачіпає.
function fakeClaude() {
  const read = () => JSON.parse(localStorage.getItem('fake-cloud') || '{}');
  const is = (key) => localStorage.getItem(key) === 'on';
  const snap = (path) => { const d = read(); return { exists: !is('no-access') && path in d, data: () => Object.freeze(d[path]), metadata: { fromCache: false } }; };
  const db = { doc: (path) => ({
    async set(value) {
      window.writes = (window.writes || 0) + 1;
      if (is('offline')) throw { code: 'unavailable' };
      if (is('no-access') || JSON.stringify(value).length > 250000) throw { code: 'invalid_argument' };
      localStorage.setItem('fake-cloud', JSON.stringify({ ...read(), [path]: value }));
    },
    get: async () => snap(path),
    onSnapshot(next) { const t = setInterval(() => { if (!is('offline')) { clearInterval(t); next(snap(path)); } }, 50); return () => clearInterval(t); },
  }) };
  window.claude = { use: async (name) => (name === 'db' ? db : null) };
}

const browser = await chromium.launch();

async function open({ width = 393, height = 852, theme = 'light', claude = false } = {}) {
  const phone = width < 900;
  const ctx = await browser.newContext({ viewport: { width, height }, colorScheme: theme, hasTouch: phone, isMobile: phone });
  if (claude) await ctx.addInitScript(fakeClaude);
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.goto(URL_);
  return page;
}
const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('iron-lands')));
const tab = (page, n) => page.click(`.tabs button:nth-child(${n})`);

async function orderAll(page) {
  await tab(page, 3);
  for (const h of await page.$$eval('.hex.live', (x) => x.map((e) => e.dataset.h))) await page.click(`.hex.live[data-h="${h}"]`, { force: true });
  await page.click('[data-do=confirm]');
}
async function reveal(page) {
  await page.click('[data-do=reveal]');
  await page.click('[data-do=showAll]');
  await page.click('main .go');
}
async function setup(page, names = ['Олег', '<i>Ян</i>']) {
  await page.click('text=Почати сезон');
  for (const p of [0, 1]) {
    await page.fill(`#f-name${p}`, names[p]);
    await page.fill(`#f-push${p}`, '20');
    await page.fill(`#f-plank${p}`, '60');
  }
  await page.click('[data-do=start]');
}
async function log(page, ex, n, kg) {
  await page.click(`[data-do=ex][data-ex=${ex}]`);
  if (kg) await page.fill('#f-kg', String(kg).replace('.', ','));
  await page.fill('#f-n', String(n));
  await page.click('[data-do=log]');
}

async function wholeSeason() {
  const page = await open();
  await page.clock.install({ time: new Date(2027, 0, 4, 18) });
  await setup(page);
  const plan = { legs: ['squat-bar', 'lunge'], push: ['bench-db', 'press-db'], pull: ['row-db', 'curl-db'], core: ['plank'] };
  for (let turn = 1; turn <= 6; turn++) {
    if (turn === 2) {
      await page.click('[data-do=go][data-view=duel]');
      await page.fill('#f-duelA', '55');
      await page.fill('#f-duelB', '40');
      await page.click('[data-do=duel]');
    }
    for (const p of [0, 1]) {
      await page.click(`.seat.p${p}`);
      await page.click('[data-do=enter]');
      for (const g in plan) {
        await page.click(`[data-do=group][data-g=${g}]`);
        for (const ex of plan[g]) for (let i = 0; i < 2; i++) await log(page, ex, ex === 'plank' ? 40 + turn * 5 : 8 + (turn % 2), ex === 'plank' ? 0 : 10 + turn / 2);
      }
      // Підходів більше за ліміт: міняємо, який із них дає жетон, а зайвий видаляємо.
      await page.click('.tag:not(.off)');
      await page.click('.tag.off');
      assert.equal(await page.textContent('.groups .on b'), '1/5', 'жетон перейшов на прес');
      assert.equal((await page.$$('.tag:not(.off)')).length, 12);
      if (turn === 1) await page.click('[data-do=unset]');
      const stage = await page.$('.track .cur button');
      if (stage && turn < 4) {
        await stage.click();
        const next = (await page.$('.hex.live')) || (await page.$('[data-do=stage]')) || (await page.$('[data-do=mode]'));
        await next.click();
      }
      await tab(page, 2);
      await page.fill('#f-push', '100');
      await page.press('#f-push', 'Enter');
      await page.click('[data-do=fix]');
      await page.fill('#f-push', '15');
      await page.press('#f-push', 'Enter');
      for (const kind of ['raid', 'repair']) {
        const spark = await page.$(`[data-do=sortie][data-kind=${kind}]:not([disabled])`);
        if (spark) { await spark.click(); await (await page.$('.hex.live')).click(); }
      }
      await orderAll(page);
    }
    await reveal(page);
    await page.clock.setFixedTime(new Date(2027, 0, 4 + turn * 2, 18));
  }
  await page.click('[data-do=rate][data-p="0"][data-n="4"]');
  await page.fill('#f-note0', 'Більше подій!');
  await page.click('[data-do=note][data-p="0"]');

  const [season] = (await saved(page)).archive;
  assert.equal(season.season.over, true);
  assert.deepEqual(season.feedback, [{ p: 0, fun: 4, note: 'Більше подій!' }]);
  const again = replay(season.setup, season.actions);
  assert.deepEqual(again.score, season.season.score, 'журнал відтворює той самий рахунок');
  assert.deepEqual(again.board.owner, season.turns.at(-1).owner, 'і ту саму мапу');
  assert.equal(await page.$$eval('.winner i, .legend span i i', (x) => x.length), 0, 'імена не стають розміткою');
  assert.ok((await page.$$('.prog li')).length >= 6, 'прогрес у вправах показано');

  await page.click('[data-do=new]');
  assert.equal(await page.inputValue('#f-name0'), 'Олег');
  await page.click('[data-do=start]');
  await page.click('.seat.p0');
  await page.click('[data-do=enter]');
  await page.click('[data-do=group][data-g=push]');
  await page.click('[data-do=ex][data-ex=bench-db]');
  assert.match(await page.textContent('.card .note'), /Рекорд: 13 кг/, 'рекорди переходять у новий сезон');
  assert.deepEqual(page.errors, []);
  return `сезон на двох: ${season.season.score.join(' : ')}, ${season.actions.length} дій`;
}

async function cloudSaves() {
  const page = await open({ claude: true });
  const flag = (key, on) => page.evaluate(([k, v]) => localStorage.setItem(k, v ? 'on' : 'off'), [key, on]);
  const cloud = () => page.evaluate(() => JSON.parse(localStorage.getItem('fake-cloud') || '{}'));
  const reopen = async (wipe) => {
    if (wipe) await page.evaluate(() => localStorage.removeItem('iron-lands'));
    await page.goto('about:blank');
    await page.goto(URL_);
    await page.waitForTimeout(400);
  };
  const turn = async () => {
    await page.click('button.seat.p0');
    await page.click('text=Розкласти порівну');
    await orderAll(page);
    await reveal(page);
  };
  await page.click('text=Спробувати проти бота');
  await turn();
  await page.waitForTimeout(1200);
  assert.equal((await cloud())['game/current'].state.turn, 2);
  await reopen(true);
  assert.match(await page.textContent('h1'), /Хід 2/, 'очищений телефон бере гру з бази');

  await flag('offline', true);
  for (let i = 0; i < 5; i++) await turn();
  await page.waitForTimeout(1000);
  assert.equal((await saved(page)).pending.length, 1, 'без мережі журнал чекає в телефоні');
  await reopen(false);
  assert.match(await page.textContent('h1'), /Сезон завершено/);
  await flag('offline', false);
  await page.waitForTimeout(2000);
  assert.equal((await saved(page)).pending.length, 0, 'мережа повернулась, журнал у базі');
  assert.equal(Object.keys(await cloud()).filter((k) => k.startsWith('seasons/')).length, 1);

  await reopen(true);
  assert.equal((await saved(page)).archive.length, 1, 'новий телефон дотягує минулі сезони');
  await reopen(false);
  await page.waitForTimeout(1000);
  assert.equal(await page.evaluate(() => window.writes || 0), 0, 'просте відкриття нічого не пише');

  await flag('no-access', true);
  await reopen(true);
  await page.click('text=Спробувати проти бота');
  await page.waitForTimeout(1000);
  await page.click('header .icon');
  assert.match(await page.textContent('.menu > .note'), /лише в цьому телефоні/, 'глядач без прав грає локально');
  assert.deepEqual(page.errors, []);
  return 'збереження: база, очищений телефон, без мережі, без прав';
}

// Після проби проти бота починають сезон удвох: вигадані числа бота не мають туди потрапити.
async function botThenReal() {
  const page = await open();
  await page.click('text=Спробувати проти бота');
  for (let turn = 1; turn <= 2; turn++) {
    await page.click('button.seat.p0');
    await page.click('text=Розкласти порівну');
    await tab(page, 3);
    // Накази не віддаємо, тож на другому ході запас переповниться.
    const said = await page.$$eval('.burn', (x) => x.map((e) => e.textContent.replace(/^.*?:/, '')).join(''));
    await page.click('[data-do=confirm]');
    await reveal(page);
    const { state } = await saved(page);
    const lost = Object.values(state.turns.at(-1).left[0]).reduce((a, n) => a + Math.max(0, n - state.rules.saveCap), 0);
    assert.equal((said.match(/\d+/g) || []).reduce((a, n) => a + +n, 0), lost, `хід ${turn}: попередження про втрату жетонів правдиве`);
    assert.ok(turn === 1 || lost > 0);
  }
  await page.click('header .icon');
  await page.click('text=Почати новий сезон');
  await page.click('text=Так, новий сезон');
  assert.deepEqual(await page.$$eval('fieldset input', (x) => x.map((e) => e.value)), ['', '', '', '', '', ''], 'поля нового сезону порожні');
  await page.fill('#f-name0', 'Олег');
  await page.fill('#f-name1', 'Ян');
  await page.click('[data-do=start]');
  assert.match(await page.textContent('#toast'), /віджимань для обох/);
  await page.fill('#f-push0', '40');
  await page.fill('#f-push1', '25');
  await page.click('[data-do=start]');
  const { state, archive, bot } = await saved(page);
  assert.deepEqual([state.turn, state.mode, bot, archive.length], [1, 'real', false, 1]);
  assert.deepEqual(state.players.map((x) => x.norm), [24, 15]);
  assert.deepEqual(page.errors, []);
  return 'перехід від бота до сезону удвох, попередження про втрату жетонів';
}

// Завершений довгий сезон із багатьма вправами: найтісніший випадок для підсумків і прогресу.
function finishedSave() {
  const at = new Date().toISOString();
  const s = createSeason({ id: 'done', seed: 5, rules: LONG_SEASON, at, players: ['Максиміліан Ко', 'Костянтин Дру'].map((name) => ({ name, best: { pushups: 30, plank: 60 } })) });
  let id = 0;
  while (!s.over) {
    for (const p of [0, 1]) {
      for (const e of EXERCISES.filter((_, i) => i % 3 === 0)) act(s, { t: 'set', p, id: 's' + id++, ex: e.id, name: e.name, group: e.group, unit: e.unit, kg: e.kg ? 100 + s.turn * 2.5 : 0, n: 10 + s.turn, day: 'd' + s.turn, at });
      act(s, { t: 'pushups', p, n: 100, day: 'd' + s.turn, at });
      act(s, { t: 'orders', p, list: [], at });
    }
    act(s, { t: 'reveal', at });
  }
  return { ...blankSave(), rev: 1, savedAt: 1, state: s, archive: [seasonLog(s, false)] };
}

async function sizes() {
  const done = JSON.stringify(finishedSave());
  const bad = [];
  await Promise.all([[320, 640, 'dark'], [360, 740, 'light'], [412, 915, 'dark'], [740, 360, 'light'], [1280, 800, 'dark']].map(async ([width, height, theme]) => {
    const page = await open({ width, height, theme });
    const look = async (name) => {
      const found = await page.evaluate(() => {
        const all = [...document.querySelectorAll('#app *')], box = (e) => e.getBoundingClientRect();
        const text = (e) => e.textContent.trim().slice(0, 24);
        const hit = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
        const nums = [...document.querySelectorAll('.cb em')];
        return [
          document.documentElement.scrollWidth > innerWidth && 'сторінка ширша за екран',
          ...all.filter((e) => e.matches('button') && box(e).width && (box(e).height < 43.5 || box(e).width < 43.5)).map((e) => 'мала кнопка: ' + text(e)),
          ...all.filter((e) => e.matches('button, h1, h2, h3, p, b, small, td, th') && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline' && !e.closest('.scroll')).map((e) => 'обрізано: ' + text(e)),
          ...all.filter((e) => !e.closest('svg') && [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim()) && parseFloat(getComputedStyle(e).fontSize) < 13).map((e) => 'дрібно: ' + text(e)),
          ...nums.filter((e, i) => nums.slice(i + 1).some((o) => hit(box(e), box(o)))).map((e) => 'злиплися числа: ' + text(e)),
        ].filter(Boolean);
      });
      bad.push(...found.map((x) => `${width}px ${theme}, ${name}: ${x}`));
    };
    await look('початок');
    await page.click('text=Правила');
    await look('правила');
    await page.click('header button');
    await setup(page, ['Максиміліан Ко', 'Костянтин Дру']);
    await look('мапа');
    await page.click('.seat.p0');
    await look('передача');
    await page.click('[data-do=enter]');
    await log(page, 'squat-bar', 10, 40);
    await log(page, 'squat-bar', 10, 40);
    await look('тренування');
    await page.click('[data-do=own]');
    await look('своя вправа');
    await tab(page, 2);
    await page.fill('#f-push', '30');
    await page.click('[data-do=push]');
    await look('вилазки');
    await orderAll(page);
    await page.click('.seat.p1');
    await page.click('[data-do=enter]');
    await orderAll(page);
    await page.click('[data-do=go][data-view=duel]');
    await look('дуель');
    await page.click('header button');
    await page.click('[data-do=reveal]');
    await page.click('[data-do=showAll]');
    await look('розкриття');
    await page.click('main .go');
    await page.click('header .icon');
    await look('меню');
    await page.evaluate((x) => localStorage.setItem('iron-lands', x), done);
    await page.reload();
    assert.match(await page.textContent('h1'), /Сезон завершено/);
    await look('підсумки');
    await page.click('header .icon');
    await page.click('text=Прогрес у вправах');
    await look('прогрес');
    bad.push(...page.errors);
  }));
  assert.deepEqual(bad, []);
  return 'екрани 320, 360, 412, 740 і 1280 px в обох темах';
}

const results = await Promise.allSettled([wholeSeason(), cloudSaves(), botThenReal(), sizes()]);
await browser.close();
for (const r of results) console.log(r.status === 'fulfilled' ? `ок    ${r.value}` : `ЗБІЙ  ${r.reason.message}`);
process.exitCode = results.every((r) => r.status === 'fulfilled') ? 0 : 1;
