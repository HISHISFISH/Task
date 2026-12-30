// Екрани гри. Один телефон на двох: спільна мапа та особиста сторінка кожного.

import { RULES, LONG_SEASON, GROUPS, TOKENS, TOKEN_NAMES, EVENTS, PULLUP_STAGES } from '../rules.js';
import {
  HEXES, touches, defenceOf, attackExtra, orderProblem, orderCost, pay, landValue, landPoints, cloneBoard, isFortress,
} from '../board.js';
import { createSeason, act, stockOf, earned, turnRules, goldHex } from '../season.js';
import { EXERCISES } from '../exercises.js';
import { seasonLog, setsOf, progressOf, loadByTurn, strength } from '../log.js';
import { splitSets, planOrders, useSparks, DEFAULT_MIND, GROUP_ORDER } from '../bots.js';
import { ICONS, ico } from './art.js';
import { mapSvg, placeName, placeTarget } from './map.js';
import { blankSave, readLocal, mergeSaves, mergeArchive, makeStore } from './store.js';

const app = document.getElementById('app');
const toastBox = document.getElementById('toast');

let save = readLocal() || blankSave();
let ui = { view: 'home' };
let cloud = 'wait';
let revealTimer = 0;
let phoneKeeps = true, warned = false;   // чи дозволяє браузер зберігати гру в телефоні

const S = () => save.state;
const isBot = (p) => save.bot && p === 1;

// ---- дрібні помічники ----

const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const plural = (n, one, few, many) => {
  const a = Math.abs(n) % 100, b = a % 10;
  return a > 10 && a < 20 ? many : b === 1 ? one : b >= 2 && b <= 4 ? few : many;
};
const count = (n, one, few, many) => `${n} ${plural(n, one, few, many)}`;
const dec = (x) => String(+(+x).toFixed(2)).replace('.', ',');
const toNum = (x) => { const n = parseFloat(String(x ?? '').replace(',', '.')); return Number.isFinite(n) ? n : NaN; };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const amount = (x) => (x.unit === 'secs' ? `${x.n} с` : x.kg > 0 ? `${dec(x.kg)} кг × ${x.n}` : count(x.n, 'раз', 'рази', 'разів'));
const nameOf = (p) => esc(S().players[p].name);
const place = (h) => placeName(S().layout, h);
const target = (h) => placeTarget(S().layout, h);
const btn = (text, act, data = {}, cls = '', off = false) =>
  `<button type="button" class="${cls}" data-do="${act}"${Object.entries(data).map(([k, v]) => ` data-${k}="${esc(v)}"`).join('')}${off ? ' disabled' : ''}>${text}</button>`;
// Кнопка лише зі значком: назву чують ті, хто користується озвученням екрана.
const iconBtn = (icon, label, act, data = {}) => btn(`${ico(icon)}<span class="sr">${label}</span>`, act, data, 'quiet icon');

let toastTimer = 0;
function say(text) {
  toastBox.textContent = text;
  // На особистій сторінці показуємо під жетонами, щоб було видно, як вони змінюються.
  const bar = app.querySelector('.stick')?.getBoundingClientRect();
  toastBox.style.top = `${bar ? Math.max(0, bar.bottom) + 8 : 8}px`;
  toastBox.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastBox.classList.remove('on'), 2600);
}

function commit() {
  save.rev++;
  save.savedAt = Date.now();
  phoneKeeps = store.put(save);
  if (!phoneKeeps && cloud === 'none' && !warned) { warned = true; say('Цей браузер не дозволяє зберігати гру'); }
}

// Виконує дію гри: повідомляє про відмову, зберігає і перемальовує.
function play(a, then) {
  const res = act(S(), { at: new Date().toISOString(), ...a });
  if (!res.ok) { say(res.error); return null; }
  commit();
  then?.(res);
  render();
  return res;
}

function go(view, extra = {}) {
  clearTimeout(revealTimer);
  ui = { ...ui, view, sure: null, ...extra };
  render();
  scrollTo(0, 0);
}

// ---- спільні частини ----

const top = (title, { back = '', cls = '', menu = false } = {}) => `<header class="top ${cls}">
${back ? btn(ico('back') + `<span>${back.text}</span>`, back.act || 'home', back.data || {}, 'quiet') : ''}
<h1>${title}</h1>${menu ? iconBtn('menu', 'Меню', 'go', { view: 'menu' }) : ''}</header>`;
const toMap = { text: 'Мапа' };

const TOKEN_FORMS = {
  march: ['марш', 'марші', 'маршів'], attack: ['атака', 'атаки', 'атак'], defence: ['захист', 'захисти', 'захистів'],
  reserve: ['резерв', 'резерви', 'резервів'], wild: ['джокер', 'джокери', 'джокерів'],
};
const tokens = (n, t) => count(n, ...TOKEN_FORMS[t]);
const token = (t, n, cls = '') => `<span class="tok ${cls}">${ico(t)}<b>${n}</b><small>${TOKEN_NAMES[t]}</small></span>`;
// was: попередні числа, щоб підсвітити жетон, якого щойно побільшало.
const purse = (stock, was = stock) => `<div class="purse">${TOKENS.map((t) => token(t, stock[t], stock[t] > was[t] ? 'up' : stock[t] ? '' : 'none')).join('')}</div>`;

// Туман ховає укріплення суперника; на спільній мапі ховаємо всі.
const hider = (s, p = null) => (h) => s.event === 'fog' && s.board.owner[h] !== -1 && s.board.owner[h] !== p;

function eventCard(s) {
  if (!s.event) return `<div class="event calm"><b>Спокійний хід</b><span>Події починаються з ходу ${s.rules.eventsFrom}.</span></div>`;
  const e = EVENTS[s.event];
  const where = s.event === 'gold' ? ` Цього разу це ${place(goldHex(s))}.` : '';
  return `<div class="event"><b>${e.name}</b><span>${e.text}${where}</span></div>`;
}

function scoreBoard(s) {
  const k = s.rules.scoreAfter.findIndex((t) => t >= s.turn);
  const land = [0, 1].map((p) => (s.event === 'fog' ? landValue(s.board, s.layout, p) : landPoints(s.board, s.layout, p, s.rules)));
  const side = (p) => `<div class="side p${p}"><span>${nameOf(p)}</span><b>${s.score[p]}</b><small>земля зараз: ${land[p]}</small></div>`;
  const next = k < 0 ? '' : `<p>${s.rules.scoreAfter[k] === s.turn ? 'Очки за землю рахуємо наприкінці цього ходу' : `Очки за землю рахуємо після ходу ${s.rules.scoreAfter[k]}`}, множник ×${s.rules.scoreMult[k]}</p>`;
  return `<div class="score">${side(0)}${side(1)}${next}</div>`;
}

// ---- початок ----

function viewPoster() {
  const layout = createSeason({ id: 'p', seed: 11, players: [{ name: '' }, { name: '' }] }).layout;
  const board = {
    owner: [-1, 1, -1, 1, 1, -1, 0, 1, 1, 0, 0, 0, 1, 1, -1, 0, -1, -1, 0],
    fort: [0, 0, 0, 1, 0, 0, 2, 0, 3, 2, 0, 0, 1, 0, 0, 1, 0, 0, 0], looted: HEXES.map(() => false),
  };
  const wait = cloud === 'wait' && Boolean(globalThis.claude?.use);
  return `<main class="poster">
<div class="pic">${mapSvg(layout, board, { rules: RULES })}</div>
<div class="lead"><h1>Залізні землі</h1>
<p>Стратегія на двох. Марші, атаки й стіни дають лише ваші підходи.</p>
${wait ? '<p class="note">Шукаю збережену гру…</p>' : ''}
${btn('Почати сезон', 'new', { mode: 'real' }, 'go', wait)}
${btn('Спробувати проти бота', 'new', { mode: 'bot' }, 'plain', wait)}
<p class="note">У пробі тренування умовні, тож увесь сезон можна зіграти за один вечір.</p>
<div class="row">${btn('Правила', 'go', { view: 'rules' }, 'link')}${save.archive.length ? btn('Прогрес', 'go', { view: 'progress' }, 'link') : ''}</div>
</div></main>`;
}

const field = (id, label, value, hint = '', attrs = 'inputmode="numeric"') =>
  `<label for="f-${id}">${label}${hint ? `<small>${hint}</small>` : ''}<input id="f-${id}" data-in="${id}" value="${esc(value)}" autocomplete="off" ${attrs}></label>`;

function viewSetup() {
  const f = ui.setup;
  const person = (p) => `<fieldset class="p${p}"><legend>${p === 0 ? 'Червоні, знизу мапи' : 'Сині, згори мапи'}</legend>
${field(`name${p}`, 'Ім\'я', f['name' + p], '', 'maxlength="14"')}
${field(`push${p}`, 'Найбільше віджимань за підхід', f['push' + p])}
${field(`plank${p}`, 'Найдовша планка, секунд', f['plank' + p])}
<div class="pick"><span>Фора: джокерів щоходу</span>${[0, 1, 2, 3].map((n) => btn(n, 'setup', { k: 'hand' + p, v: n }, f['hand' + p] === n ? 'on' : '')).join('')}</div></fieldset>`;
  return `${top('Новий сезон', { back: { text: 'Назад' } })}<main class="page">
<p>Денна норма віджимань буде 60% від найкращого підходу. Дуелі теж рахують відсоток від власного рекорду, тож різниця в силі не заважає.</p>
<div class="two">${person(0)}${person(1)}</div>
<div class="pick"><span>Тривалість</span>${btn('2 тижні, 6 ходів', 'setup', { k: 'long', v: 0 }, f.long ? '' : 'on')}${btn('4 тижні, 12 ходів', 'setup', { k: 'long', v: 1 }, f.long ? 'on' : '')}</div>
<div class="pick"><span>Тренування</span>${btn('Справжні', 'setup', { k: 'trial', v: 0 }, f.trial ? '' : 'on')}${btn('Умовні, для проби', 'setup', { k: 'trial', v: 1 }, f.trial ? 'on' : '')}</div>
<p class="note">Фора потрібна, лише якщо хтось зазвичай робить помітно менше підходів. Для першого сезону лишіть нулі.</p>
${btn('Почати', 'start', {}, 'go')}</main>`;
}

// ---- спільна мапа ----

function publicNews(s) {
  const out = [];
  for (let i = s.actions.length - 1; i >= 0 && s.actions[i].t !== 'reveal'; i--) {
    const a = s.actions[i];
    if (a.t === 'sortie') {
      out.unshift(`<b>${nameOf(a.p)}</b>, ${a.kind === 'scout' ? 'розвідка' : a.kind === 'raid' ? `диверсія: ${place(a.h)}` : `ремонт: ${place(a.h)}`}`);
    } else if (a.t === 'stage') out.unshift(`<b>${nameOf(a.p)}</b>, етап турніка пройдено`);
    else if (a.t === 'duel') out.unshift('Дуель відбулася');
  }
  return out;
}

function viewBoard() {
  const s = S();
  const both = s.players[0].ready && s.players[1].ready;
  const seat = (p) => {
    const pl = s.players[p];
    const state = pl.ready ? `${ico('check')} накази віддано` : isBot(p) ? 'чекає на ваш хід' : 'ще без наказів';
    const inner = `<b>${nameOf(p)}</b><span>${state}</span><span class="spark">${ico('spark')} ${count(pl.sparks, 'вилазка', 'вилазки', 'вилазок')}</span>`;
    return isBot(p) ? `<div class="seat p${p}">${inner}</div>` : btn(inner, 'sit', { p }, `seat p${p}`);
  };
  const news = publicNews(s);
  const duel = save.bot ? '' : btn(s.duelTurn === s.turn ? 'Дуель цього ходу вже була' : 'Дуель, якщо тренуєтеся разом', 'go', { view: 'duel' }, 'plain', s.duelTurn === s.turn);
  return `${top(`Хід ${s.turn} <small>з ${s.rules.turns}</small>`, { menu: true })}
<main class="cols"><div>${eventCard(s)}${scoreBoard(s)}
${mapSvg(s.layout, s.board, { rules: s.rules, gold: goldHex(s), hide: hider(s) })}</div>
<div class="panel"><div class="seats">${seat(0)}${seat(1)}</div>
${btn('Розкрити хід', 'reveal', {}, 'go', !both)}
${both ? '' : `<p class="note">${save.bot ? 'Натисніть на своє ім\'я: запишіть тренування і віддайте накази.' : 'Кожен натискає на своє ім\'я, записує тренування і таємно віддає накази. Поспішати нікуди: хід чекає на обох.'}</p>`}
${duel}
${news.length ? `<h2>Що вже сталося цього ходу</h2><ul class="news">${news.map((n) => `<li>${n}</li>`).join('')}</ul>` : ''}</div></main>`;
}

function viewHand() {
  return `<main class="hand p${ui.p}"><p>Передайте телефон</p><h1>${nameOf(ui.p)}</h1>
<p>Далі буде видно жетони й накази цього гравця.</p>${btn('Це я, показати', 'enter', {}, 'go')}${btn('Назад до мапи', 'home', {}, 'link')}</main>`;
}

// ---- особиста сторінка ----

const allExercises = () => EXERCISES.concat(save.custom);
// Підходи з минулих справжніх сезонів, старі спочатку.
const oldSets = () => save.archive.filter((l) => l.season.mode === 'real' && l.season.id !== S()?.id)
  .sort((a, b) => String(a.season.startedAt).localeCompare(String(b.season.startedAt)))
  .flatMap((l) => setsOf(l).map((x) => ({ ...x, season: l.season.id })));

function lastSet(p, ex) {
  const here = S().sets.filter((x) => x.p === p && x.ex === ex);
  if (here.length) return here[here.length - 1];
  return oldSets().filter((x) => x.p === p && x.ex === ex).pop() || null;
}

function usage(p) {
  const n = {};
  for (const x of oldSets().concat(S().sets)) if (x.p === p) n[x.ex] = (n[x.ex] || 0) + 1;
  return n;
}

function meter(s, p) {
  const e = earned(s, p);
  return `<p class="meter"><b>${e.total}</b> з ${s.rules.turnCap} підходів зараховано цього ходу${e.over ? `, ще ${e.over} понад ліміт` : ''}</p>
<div class="groups">${GROUP_ORDER.map((g) => btn(`${ico(GROUPS[g].token)}<span>${GROUPS[g].name}</span><b>${e.byGroup[g]}/${s.rules.groupCap}</b>`, 'group', { g }, ui.group === g ? 'on' : '')).join('')}</div>`;
}

function setForm(p) {
  const ex = allExercises().find((x) => x.id === ui.ex);
  if (!ex) return '';
  const best = (S().players[p].records[ex.id] || []).slice().sort((a, b) => strength(b) - strength(a))[0];
  const step = (k, label, by, hint = '') => `<div class="step"><label for="f-${k}">${label}${hint ? `<small>${hint}</small>` : ''}</label>${btn('−', 'bump', { k, by: -by }, '')}<input id="f-${k}" data-in="${k}" inputmode="decimal" value="${esc(ui[k])}">${btn('+', 'bump', { k, by }, '')}</div>`;
  return `<div class="card"><h3>${esc(ex.name)}</h3>
${best ? `<p class="note">Рекорд: ${amount({ ...best, unit: ex.unit })}. Більше за нього дає джокер.</p>` : ''}
${ex.kg ? step('kg', 'Вага, кг', 1, ex.pair ? 'однієї гантелі' : 'усе разом, із грифом') : ''}${step('n', ex.unit === 'secs' ? 'Секунди' : 'Повторення', ex.unit === 'secs' ? 5 : 1)}
${btn('Записати підхід', 'log', {}, 'go')}</div>`;
}

function ownForm() {
  const f = ui.own;
  return `<div class="card"><h3>Своя вправа</h3>${field('ownName', 'Назва', f.name, '', 'maxlength="40"')}
<div class="pick"><span>Як рахуємо</span>${[['kg', 'Вага і повторення'], ['reps', 'Повторення'], ['secs', 'Секунди']].map(([k, t]) => btn(t, 'ownKind', { k }, f.kind === k ? 'on' : '')).join('')}</div>
<p class="note">Група: ${GROUPS[ui.group].name.toLowerCase()}.</p>${btn('Додати', 'ownAdd', {}, 'go')}</div>`;
}

function trackCard(s, p) {
  const pl = s.players[p];
  const rows = PULLUP_STAGES.map((st, i) => {
    const done = i < pl.stage, cur = i === pl.stage;
    let side = done ? ico('check') : '';
    if (cur) {
      if (pl.stageTurn === s.turn) side = '<small>наступного ходу</small>';
      else side = ui.sure === 'stage' ? btn('Точно', 'stage', {}, 'go small') : btn('Виконано', st.pick ? 'stagePick' : 'sure', { k: 'stage' }, 'small');
    }
    return `<li class="${done ? 'done' : cur ? 'cur' : ''}"><div><b>${st.name}</b><small>${st.reward}</small></div>${side}</li>`;
  }).join('');
  return `<h2>Шлях до першого підтягування</h2><ul class="track">${rows}</ul>`;
}

function tabTrain(s, p) {
  if (s.mode === 'trial') {
    const e = earned(s, p);
    return `<p>Проба: уявіть своє тренування і розкладіть до ${s.rules.turnCap} підходів по групах.</p>
<p class="meter"><b>${e.total}</b> з ${s.rules.turnCap} підходів</p>
${GROUP_ORDER.map((g) => `<div class="step wide"><span>${ico(GROUPS[g].token)} ${GROUPS[g].name}</span>${btn('−', 'trial', { g, by: -1 }, '', !e.byGroup[g])}<b>${e.byGroup[g]}</b>${btn('+', 'trial', { g, by: 1 }, '', e.byGroup[g] >= s.rules.groupCap || e.total >= s.rules.turnCap)}</div>`).join('')}
${btn('Розкласти порівну', 'trialEven', {}, 'plain', e.total > 0)}
<p class="note">Кожен підхід на ноги дає марш, на груди й плечі атаку, на спину захист, на прес резерв.</p>${trackCard(s, p)}`;
  }
  const used = usage(p);
  const list = allExercises().filter((x) => x.group === ui.group).sort((a, b) => (used[b.id] || 0) - (used[a.id] || 0));
  const mine = s.sets.filter((x) => x.p === p && x.turn === s.turn).reverse();
  const e = earned(s, p);
  const choose = e.over > 0;
  return `${meter(s, p)}
<div class="chips">${list.map((x) => btn(esc(x.name), 'ex', { ex: x.id }, ui.ex === x.id ? 'on' : '')).join('')}${btn('+ своя вправа', 'own', {}, ui.own ? 'on' : 'new')}</div>
${ui.own ? ownForm() : setForm(p)}
<p class="note">Пишемо лише робочі підходи, після яких у запасі лишається 1–3 повторення. Розминку не рахуємо. Підходи понад ліміт жетонів не дають, але йдуть у прогрес.</p>
${mine.length ? `<h2>Записано цього ходу</h2>${choose ? '<p class="note">Підходів більше за ліміт. Натисніть «жетон», щоб не зараховувати підхід і звільнити місце іншому.</p>' : ''}
<ul class="sets">${mine.map((x) => `<li><div><b>${esc(x.name)}</b><small>${amount(x)}${x.record ? ', рекорд!' : ''}</small></div>${choose ? btn(e.counted.includes(x.id) ? `${ico(GROUPS[x.group].token)} жетон` : 'без жетона', 'skip', { id: x.id, on: e.counted.includes(x.id) ? 1 : '' }, e.counted.includes(x.id) ? 'tag' : 'tag off') : ''}${iconBtn('close', 'Видалити підхід', 'unset', { id: x.id })}</li>`).join('')}</ul>` : ''}
${trackCard(s, p)}`;
}

const canRaid = (s, p) => HEXES.map((_, h) => h).filter((h) => s.board.owner[h] === 1 - p && s.layout.kind[h] !== 'base'
  && touches(s.board, h, p) && !s.raided.includes(h) && (s.board.fort[h] > 0 || s.event === 'fog'));
const canFix = (s, p) => HEXES.map((_, h) => h).filter((h) => s.board.owner[h] === p && s.layout.kind[h] !== 'base' && s.board.fort[h] < s.rules.fortMax);
const canStrike = (s, p) => HEXES.map((_, h) => h).filter((h) => s.board.owner[h] !== p && s.layout.kind[h] !== 'base');

function pickMap(s, p, list, text, action) {
  return `<p class="ask">${text}</p>${mapSvg(s.layout, s.board, { rules: s.rules, gold: goldHex(s), hide: hider(s, p), me: p, can: new Set(list), act: action })}
${btn('Скасувати', 'mode', { m: '' }, 'link')}`;
}

function tabSortie(s, p) {
  const pl = s.players[p];
  if (ui.mode === 'raid') return pickMap(s, p, canRaid(s, p), 'Оберіть ворожий гекс на кордоні: він втратить 1 укріплення.', 'sortieAt');
  if (ui.mode === 'repair') return pickMap(s, p, canFix(s, p), 'Оберіть свій гекс: він отримає 1 укріплення.', 'sortieAt');
  const day = today(), done = pl.pushups[day] || 0;
  const real = `<div class="card"><h3>Віджимання сьогодні</h3>
<p class="meter"><b>${done}</b> з ${pl.norm}${pl.sparkDays.includes(day) ? ', норму виконано' : ''}</p>
<div class="bar"><i style="width:${Math.min(100, (done / pl.norm) * 100)}%"></i></div>
<div class="inline">${field('push', ui.fix ? 'Правильна сума за сьогодні' : 'Скільки щойно зроблено', ui.push)}${btn(ui.fix ? 'Виправити' : 'Записати', 'push', {}, 'go')}</div>
${done ? btn(ui.fix ? 'Не виправляти' : 'Виправити помилку', 'fix', {}, 'link') : ''}
<p class="note">Норма дає 1 вилазку на день, зберегти можна ${s.rules.sparkMax}. Ці віджимання атаки не дають.</p></div>`;
  const act1 = (kind, icon, title, text, off) => btn(`${ico(icon)}<span><b>${title}</b><small>${text}</small></span>`, 'sortie', { kind }, 'choice', off || pl.sparks < 1);
  return `${s.mode === 'trial' ? '<p>У пробі кожен щоходу отримує дві вилазки.</p>' : real}
<h2>${pl.sparks ? `Можна витратити: ${count(pl.sparks, 'вилазка', 'вилазки', 'вилазок')}` : 'Вилазок поки немає'}</h2>
${act1('raid', 'raid', 'Диверсія', 'мінус 1 укріплення ворожого гекса на кордоні', !canRaid(s, p).length)}
${act1('repair', 'fix', 'Ремонт', 'плюс 1 укріплення свого гекса', !canFix(s, p).length)}
${act1('scout', 'eye', 'Розвідка', 'побачити жетони суперника', s.event === 'fog')}
${ui.seen ? `<div class="card"><h3>У суперника зараз</h3>${purse(ui.seen)}</div>` : ''}
<p class="note">Вилазки спрацьовують миттєво, і їх бачать обидва.</p>`;
}

// ---- накази ----

const draft = (p) => (save.drafts ??= [{}, {}])[p];
const draftList = (p) => Object.entries(draft(p)).map(([h, o]) => ({ t: o.t, h: +h, n: o.n }));

const orderType = (s, p, h) => (s.board.owner[h] === p ? 'fort' : s.board.owner[h] === -1 ? 'take' : 'hit');
const orderCan = (s, p) => {
  const r = turnRules(s);
  return HEXES.map((_, h) => h).filter((h) => !orderProblem(s.board, s.layout, p, { t: orderType(s, p, h), h, n: 9 }, r));
};
const remains = (s, p, list = draftList(p)) => { const r = turnRules(s); return pay(stockOf(s, p), orderCost(list, r), r); };

// Чернетка могла застаріти: мапа або жетони змінилися після вилазки чи видалення підходу.
function cleanDraft(s, p) {
  const r = turnRules(s), d = draft(p);
  for (const h in d) {
    const o = d[h];
    if (o.t !== orderType(s, p, +h) || orderProblem(s.board, s.layout, p, { ...o, h: +h }, r)) delete d[h];
    else if (o.t === 'fort') o.n = Math.min(o.n, Math.ceil((r.fortMax - s.board.fort[h]) / r.fortPer));
  }
  while (!remains(s, p) && Object.keys(d).length) delete d[Object.keys(d).pop()];
}

function orderInfo(s, p, h) {
  const r = turnRules(s), o = draft(p)[h], t = orderType(s, p, h), n = o?.n || 0;
  if (t === 'take') {
    const loot = s.layout.kind[h] === 'ruins' && !s.board.looted[h] ? ` У руїнах ${tokens(r.ruinsWild, 'wild')}.` : '';
    return (touches(s.board, h, 1 - p) ? 'Суперник теж поруч. Якщо прийдете обоє, гекс забере більший марш, а за рівного він лишиться нейтральним.' : 'Суперник сюди цього ходу не дістане.') + loot;
  }
  const def = defenceOf(s.board, s.layout, h, r);
  if (t === 'fort') {
    const f = Math.min(r.fortMax, s.board.fort[h] + n * r.fortPer);
    const after = { ...s.board, fort: s.board.fort.map((x, i) => (i === h ? f : x)) };
    return `Захист стане ${def - s.board.fort[h] + f}.` + (isFortress(after, h, r) ? ' Це фортеця: на кордоні вона дає ще 1 очко під час підрахунку.' : '');
  }
  const extra = attackExtra(s.board, s.layout, h, p, r);
  const power = `Сила ${n + extra}${extra ? ` (${n} і ще ${extra} додатково)` : ''}`;
  if (s.event === 'fog') return `${power}. Укріплень у тумані не видно: захист від ${r.baseDefence} до ${r.baseDefence + r.fortMax + r.towerBonus}.`;
  return `${power} проти захисту ${def}. ` + (n + extra > def ? 'Вистачить, якщо суперник не додасть стін цього ходу.' : 'Замало: сила має бути більшою за захист.');
}

const VERB = { take: 'Зайняти', hit: 'Атакувати', fort: 'Укріпити' };

function sheet(s, p) {
  const h = ui.sel;
  if (h == null || !orderCan(s, p).includes(h)) return '<p class="ask">Торкніться підсвіченого гекса, щоб віддати наказ.</p>';
  const t = orderType(s, p, h), n = draft(p)[h]?.n || 0;
  return `<div class="card sheet"><h3>${VERB[t]} ${target(h)}</h3>
<div class="step"><span>${ico({ take: 'march', hit: 'attack', fort: 'defence' }[t])} ${{ take: 'Марш', hit: 'Атака', fort: 'Захист' }[t]}</span>${btn('−', 'order', { by: -1 }, '', !n)}<b>${n}</b>${btn('+', 'order', { by: 1 }, '')}</div>
<p>${n ? orderInfo(s, p, h) : 'Не вистачає жетонів на цей наказ.'}</p></div>`;
}

// Що пропаде, якщо підтвердити накази просто зараз.
function burnNote(s, p) {
  const left = remains(s, p), last = s.turn === s.rules.turns;
  const lost = TOKENS.map((t) => [t, last ? left[t] : left[t] - s.rules.saveCap]).filter(([, n]) => n > 0);
  return lost.length ? `<p class="why burn">${last ? 'Останній хід. Без діла пропадуть' : `Понад запас (${s.rules.saveCap} кожного типу) пропадуть`}: ${lost.map(([t, n]) => tokens(n, t)).join(', ')}.</p>` : '';
}

function tabOrders(s, p) {
  cleanDraft(s, p);
  const list = draftList(p);
  const r = turnRules(s);
  return `${eventCard(s)}
${mapSvg(s.layout, s.board, { rules: s.rules, gold: goldHex(s), hide: hider(s, p), me: p, can: new Set(orderCan(s, p)), sel: ui.sel, orders: draft(p), act: 'hex' })}
${sheet(s, p)}
${list.length ? `<h2>Ваші накази</h2><ul class="sets">${list.map((o) => `<li><div><b>${VERB[o.t]} ${target(o.h)}</b><small>${o.t === 'take' ? `марш ${o.n}` : o.t === 'fort' ? `захист ${o.n}` : `атака ${o.n}${r.attackMarch ? `, марш ${r.attackMarch}` : ''}`}</small></div>${iconBtn('close', 'Прибрати наказ', 'drop', { h: o.h })}</li>`).join('')}</ul>` : ''}
${burnNote(s, p)}
${btn(list.length ? 'Підтвердити накази' : 'Підтвердити без наказів', 'confirm', {}, 'go')}
<p class="note">До розкриття накази можна змінити. Нестачу жетона покриває резерв (${r.reserveRate} за 1), потім джокери. Невитрачене переходить далі, до ${r.saveCap} кожного типу.</p>`;
}

function viewMe() {
  const s = S(), p = ui.p;
  if (ui.mode === 'stage') {
    const st = PULLUP_STAGES[s.players[p].stage];
    const list = st.pick === 'fortify' ? canFix(s, p) : canStrike(s, p);
    return `${top(nameOf(p), { back: { text: 'Назад', act: 'mode', data: { m: '' } }, cls: 'p' + p })}<main class="page">
${pickMap(s, p, list, list.length ? `${st.name}: оберіть гекс. Нагорода: ${st.reward}.` : 'Зараз немає підхожого гекса, поверніться сюди пізніше.', 'stageAt')}</main>`;
  }
  const tabs = [['train', 'Тренування'], ['sortie', 'Вилазки'], ['orders', 'Накази']];
  const left = remains(s, p) || stockOf(s, p);
  const was = ui.purse?.key === `${p}:${s.turn}` ? ui.purse.left : left;
  ui.purse = { key: `${p}:${s.turn}`, left };
  const why = s.players[p].bonus.concat(s.rules.handicap[p] ? [{ why: 'handicap', token: 'wild', n: s.rules.handicap[p] }] : [])
    .map((b) => `${tokens(b.n, b.token)} ${{ underdog: 'за відставання', ruins: 'з руїн', duel: 'за дуель', stage: 'за турнік', handicap: 'фори' }[b.why]}`);
  if (earned(s, p).record) why.push(`${tokens(s.rules.recordWild, 'wild')} за рекорд`);
  return `${top(nameOf(p), { back: { text: 'Сховати' }, cls: 'p' + p })}
<div class="stick">${purse(left, was)}<nav class="tabs">${tabs.map(([k, t]) => btn(t, 'tab', { k }, ui.tab === k ? 'on' : '')).join('')}</nav></div>
<main class="page">${why.length ? `<p class="why">Додатково цього ходу: ${why.join(', ')}</p>` : ''}
${{ train: tabTrain, sortie: tabSortie, orders: tabOrders }[ui.tab](s, p)}</main>`;
}

// ---- дуель ----

function viewDuel() {
  const s = S(), d = ui.duel ??= { kind: 'plank', a: '', b: '' };
  const best = s.players.map((pl) => pl.best[d.kind]);
  const n = [toNum(d.a), toNum(d.b)];
  const unit = d.kind === 'plank' ? 'с' : '';
  const share = n.map((x, p) => (best[p] && x >= 0 ? Math.round((x / best[p]) * 100) : null));
  return `${top('Дуель', { back: toMap })}<main class="page">
<p>Раз на хід. Рахуємо відсоток від власного рекорду, переможець отримує ${tokens(s.rules.duelWild, 'wild')}.</p>
<div class="pick"><span>Вправа</span>${btn('Планка', 'duelKind', { k: 'plank' }, d.kind === 'plank' ? 'on' : '')}${btn('Віджимання', 'duelKind', { k: 'pushups' }, d.kind === 'pushups' ? 'on' : '')}</div>
<div class="two">${[0, 1].map((p) => `<div class="card p${p}">${field(p ? 'duelB' : 'duelA', nameOf(p), p ? d.b : d.a, `рекорд ${best[p] || '?'} ${unit}`)}<p class="big" id="share${p}">${share[p] === null ? '–' : share[p] + '%'}</p></div>`).join('')}</div>
${btn('Записати результат', 'duel', {}, 'go')}
<p class="note">Планка й віджимання безпечні, коли сил уже немає. Штангу в дуелі не беремо.</p></main>`;
}

// ---- розкриття ходу ----

const applyStep = (b, e) => {
  if (e.t === 'fort') b.fort[e.h] = e.to;
  if (e.t === 'hit') { if (e.won) { b.owner[e.h] = e.p; b.fort[e.h] = 0; } else b.fort[e.h] = Math.max(0, b.fort[e.h] - 1); }
  if (e.t === 'take') { b.owner[e.h] = e.p; b.fort[e.h] = 0; }
  if (e.t === 'loot') b.looted[e.h] = true;
};

function stepText(e) {
  const who = e.p === undefined ? '' : `<b class="n${e.p}">${nameOf(e.p)}</b>`;
  const where = e.h === undefined ? '' : target(e.h);
  switch (e.t) {
    case 'void': return `${who}, наказ скасовано: ${place(e.h)}. Мапа змінилася раніше, жетони повернуто.`;
    case 'fort': return `${who} укріплює ${where}: ${e.from} → ${e.to}`;
    case 'hit': return `${who} атакує ${where}: ${e.power} проти ${e.defence}. ${e.won ? 'Захоплено!' : 'Атаку відбито.'}`;
    case 'clash': return `${place(e.h)}: обоє прийшли з маршем ${e.n}, гекс лишається нейтральним.`;
    case 'take': return `${who} займає ${where}${e.against ? `: марш ${e.n} проти ${e.against}` : ''}`;
    case 'loot': return `${who} знаходить у руїнах ${tokens(e.wild, 'wild')}`;
    case 'gold': return `${who} тримає золотий гекс: +${e.points} очки`;
    case 'score': return `Підрахунок ×${e.mult}. ${[0, 1].map((p) => `<b class="n${p}">${nameOf(p)}</b> +${e.land[p] * e.mult}`).join(', ')}`;
    default: return '';
  }
}

function viewReveal() {
  const s = S(), { entry, before, i } = ui.reveal;
  const done = i >= entry.events.length;
  const b = cloneBoard(before);
  for (const e of entry.events.slice(0, i)) applyStep(b, e);
  const cur = entry.events[i - 1];
  const log = entry.events.slice(0, i).map((e, k) => `<li class="${k === i - 1 && !done ? 'now' : ''}">${stepText(e)}</li>`).reverse().join('');
  const under = done && !s.over && [0, 1].find((p) => s.players[p].bonus.some((x) => x.why === 'underdog'));
  const n = under === undefined || under === false ? 0 : s.players[under].bonus.find((x) => x.why === 'underdog').n;
  const sum = !done ? '' : `<div class="score">${[0, 1].map((p) => `<div class="side p${p}"><span>${nameOf(p)}</span><b>${entry.score[p]}</b><small>за хід +${entry.points[p]}</small></div>`).join('')}</div>
${n ? `<p>${nameOf(under)} відстає за територією і отримує ${tokens(n, 'wild')} на наступний хід.</p>` : ''}
${s.over ? btn('Підсумки сезону', 'home', {}, 'go') : `<h2>Далі, хід ${s.turn}</h2>${eventCard(s)}${btn('До мапи', 'home', {}, 'go')}`}`;
  return `${top(`Розкриття, хід ${entry.turn}`)}<main class="cols"><div>
${mapSvg(s.layout, b, { rules: s.rules, gold: entry.gold, flash: done ? null : cur?.h })}</div>
<div class="panel">${sum}${done ? '' : btn('Показати все одразу', 'showAll', {}, 'plain')}
<ol class="steps" reversed>${log || (done ? '<li>Цього ходу обоє нічого не наказали.</li>' : '')}</ol></div></main>`;
}

function tickReveal() {
  clearTimeout(revealTimer);
  if (ui.view !== 'reveal' || ui.reveal.i >= ui.reveal.entry.events.length) return;
  const cur = ui.reveal.entry.events[ui.reveal.i];
  revealTimer = setTimeout(() => {
    if (ui.view !== 'reveal') return;
    ui.reveal.i++;
    render();
    tickReveal();
  }, ui.reveal.i === 0 ? 700 : cur?.t === 'hit' ? 1900 : 1200);
}

// ---- кінець сезону, прогрес, журнал ----

const changeText = (e) => (e.change === null ? '' : `${e.change >= 0 ? '+' : '−'}${Math.abs(Math.round(e.change * 100))}%`);

function progressList(items, limit = 99) {
  const list = items.filter((e) => e.change !== null).slice(0, limit);
  if (!list.length) return '<p class="note">Щоб побачити прогрес, ту саму вправу треба записати принаймні у двох різних ходах.</p>';
  return `<ul class="prog">${list.map((e) => {
    const a = e.line[0], z = e.line[e.line.length - 1], max = Math.max(...e.line.map((d) => d.power));
    return `<li><div><b>${esc(e.name)}</b><small>${amount({ ...a, unit: e.unit })} → ${amount({ ...z, unit: e.unit })}</small></div>
<div class="mini" aria-hidden="true">${e.line.slice(-12).map((d) => `<i style="height:${Math.max(8, (d.power / max) * 100)}%"></i>`).join('')}</div>
<b class="${e.change >= 0 ? 'up' : 'down'}">${changeText(e)}</b></li>`;
  }).join('')}</ul>`;
}

function loadChart(rows, key, title, show = (v) => v) {
  const max = Math.max(...rows.flat().map((t) => t[key]), 0);
  if (!max) return '';
  const group = (_, i) => {
    const v = [0, 1].map((p) => rows[p][i]?.[key] || 0), top = Math.max(...v);
    // Числа одне під одним над вищим стовпчиком: поруч вони на вузькому екрані злипалися б.
    const nums = top ? `<span style="bottom:${(top / max) * 100}%">${v.map((x, p) => `<em class="t${p}">${show(x)}</em>`).join('')}</span>` : '';
    return `<div class="cg"><div class="cb">${v.map((x, p) => `<i class="b${p}" style="height:${(x / max) * 100}%"></i>`).join('')}${nums}</div><small>${rows[0][i].turn}</small></div>`;
  };
  return `<h3>${title}</h3><div class="scroll"><div class="chart${rows[0].length > 6 ? ' long' : ''}">${rows[0].map(group).join('')}</div></div>`;
}

// Запасний шлях, якщо телефон не дав ні скопіювати, ні зберегти: текст можна виділити вручну.
const logBox = () => (ui.showLog ? `<label for="f-log">Виділіть весь текст і скопіюйте<textarea id="f-log" rows="5" readonly>${esc(logText())}</textarea></label>` : '');

function viewEnd() {
  const s = S();
  const w = s.winner;
  const f = ui.fb ??= { p: 0 };
  const rows = [loadByTurn(s, 0), loadByTurn(s, 1)];
  const real = s.mode === 'real';
  const rate = (p) => {
    const got = s.feedback.find((x) => x.p === p);
    return isBot(p) ? '' : `<div class="card p${p}"><h3>${nameOf(p)}</h3><div class="pick"><span>Наскільки було цікаво</span>${[1, 2, 3, 4, 5].map((n) => btn(n, 'rate', { p, n }, got?.fun === n ? 'on' : '')).join('')}</div>
<label for="f-note${p}">Що змінити?<textarea id="f-note${p}" data-in="note${p}" rows="3">${esc(f['note' + p] ?? got?.note ?? '')}</textarea></label>${btn('Зберегти відгук', 'note', { p }, 'plain')}</div>`;
  };
  return `${top('Сезон завершено', { menu: true })}
<main class="page end"><div class="winner ${w < 0 ? '' : 'p' + w}"><p>${w < 0 ? 'Нічия' : 'Острів тримає'}</p><h1>${w < 0 ? `${s.score[0]} : ${s.score[1]}` : nameOf(w)}</h1><p>${s.score[0]} : ${s.score[1]}, гекси ${s.turns.at(-1).hexes.join(' : ')}</p></div>
${mapSvg(s.layout, s.board, { rules: s.rules })}
<h2>Як змінювався рахунок</h2><div class="scroll"><table><thead><tr><th>Хід</th>${s.turns.map((t) => `<th>${t.turn}</th>`).join('')}</tr></thead><tbody>${[0, 1].map((p) => `<tr><th class="n${p}">${nameOf(p)}</th>${s.turns.map((t) => `<td>${t.score[p]}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
${real ? `<h2>Навантаження</h2><p class="legend">${[0, 1].map((p) => `<span><i class="b${p}"></i>${nameOf(p)}</span>`).join('')}</p>${loadChart(rows, 'kg', 'Піднято тонн по ходах', (v) => dec((v / 1000).toFixed(1)))}${loadChart(rows, 'sets', 'Підходів по ходах')}${loadChart(rows, 'pushups', 'Щоденних віджимань по ходах')}
<div class="two">${[0, 1].map((p) => `<div class="stack"><h3><b class="n${p}">${nameOf(p)}</b> прогрес у вправах</h3>${progressList(progressOf(s.sets, p), 6)}</div>`).join('')}</div>` : ''}
<h2>Що скажете про гру?</h2><div class="two">${rate(0)}${rate(1)}</div>
<h2>Журнал сезону</h2><p>${save.pending.includes(s.id) || cloud !== 'ok' ? 'Журнал лежить у телефоні. Для розбору скопіюйте його й вставте в чат із Claude.' : 'Журнал збережено на цій сторінці. Для розбору напишіть Claude: «розбери журнал сезону в Залізних землях».'}</p>
<div class="row">${btn('Скопіювати', 'copyLog', {}, 'plain')}${btn('Зберегти файл', 'saveLog', {}, 'plain')}</div>
${logBox()}
${save.bot ? btn('Почати сезон удвох', 'new', { mode: 'real' }, 'go') + btn('Ще раз проти бота', 'new', { mode: 'bot' }, 'plain') : btn('Новий сезон', 'new', { mode: s.mode }, 'go')}</main>`;
}

const allSets = () => oldSets().concat(S()?.mode === 'real' ? S().sets.map((x) => ({ ...x, season: S().id })) : []);

function viewProgress() {
  const p = ui.who || 0;
  const src = S()?.mode === 'real' ? S().players : save.archive.at(-1)?.players;
  const sets = allSets();
  if (!src || !sets.length) return `${top('Прогрес', { back: toMap })}<main class="page"><p>Тут з'явиться порівняння ваг і повторень, щойно ви запишете справжні тренування.</p></main>`;
  const items = progressOf(sets, p);
  const single = items.filter((e) => e.change === null);
  return `${top('Прогрес', { back: toMap })}<main class="page">
<div class="pick">${[0, 1].map((k) => btn(esc(src[k].name), 'who', { p: k }, p === k ? 'on' : '')).join('')}</div>
<p class="note">Порівнюємо найкращий підхід першого й останнього тренування. Для вправ із вагою відсоток враховує і вагу, і повторення.</p>
${progressList(items)}
${single.length ? `<h2>Поки один раз</h2><ul class="sets">${single.map((e) => `<li><div><b>${esc(e.name)}</b><small>${amount({ ...e.line[0], unit: e.unit })}</small></div></li>`).join('')}</ul>` : ''}</main>`;
}

function viewMenu() {
  const s = S();
  const where = !phoneKeeps ? (cloud === 'ok' ? 'Гру збережено на цій сторінці Claude.' : 'Цей браузер не дозволяє зберігати гру: не закривайте сторінку.') : { ok: 'Гру збережено в телефоні й на цій сторінці Claude.', late: 'Гру збережено в телефоні. База сторінки зараз не відповідає, спробую ще.', none: 'Гру збережено лише в цьому телефоні.', new: 'Гру збережено в телефоні.', wait: 'Перевіряю збереження…' }[cloud];
  return `${top('Меню', { back: toMap })}<main class="page menu">
${btn('Правила', 'go', { view: 'rules' }, 'plain')}
${btn('Прогрес у вправах', 'go', { view: 'progress' }, 'plain')}
${btn('Скопіювати журнал сезону', 'copyLog', {}, 'plain', !s)}
${btn('Зберегти журнал у файл', 'saveLog', {}, 'plain', !s)}
${ui.sure === 'new' ? `<div class="card"><p>Поточний сезон закінчиться достроково. Його журнал і прогрес залишаться.</p>${btn('Так, новий сезон', 'new', { mode: 'real' }, 'go')}${btn('Ні, граємо далі', 'sure', { k: '' }, 'link')}</div>` : btn('Почати новий сезон', s && !s.over ? 'sure' : 'new', s && !s.over ? { k: 'new' } : { mode: 'real' }, 'plain')}
${logBox()}
<p class="note">${where}</p><claude-share></claude-share></main>`;
}

function viewRules() {
  const r = RULES;
  const row = (icon, title, text) => `<li>${ico(icon)}<div><b>${title}</b><small>${text}</small></div></li>`;
  return `${top('Правила', { back: { text: S() ? 'Мапа' : 'Назад' } })}<main class="page rules">
<p>Мета: наприкінці сезону мати більше очок. Очки дає земля, а землю дають тренування.</p>
<h2>Підхід перетворюється на жетон</h2>
<ul>${row('march', 'Ноги: марш', `${r.captureCost} марші займають нейтральний гекс, ${r.attackMarch} марш починає атаку`)}
${row('attack', 'Груди, плечі, трицепс: атака', 'сила удару по гексу суперника')}
${row('defence', 'Спина, біцепс: захист', `1 захист дає 1 укріплення, на гексі до ${r.fortMax}`)}
${row('reserve', 'Прес, кор: резерв', `${r.reserveRate} резерви замінюють 1 будь-який жетон`)}
${row('wild', 'Джокер', 'замінює будь-який жетон; дають рекорд, дуель, руїни, відставання')}</ul>
<p>Рахуємо робочі підходи: у запасі лишається 1–3 повторення. Вага не важлива, важить зусилля. За хід зараховується до ${r.groupCap} підходів на групу й до ${r.turnCap} загалом. Невитрачене переходить далі, до ${r.saveCap} кожного типу.</p>
<h2>Хід</h2>
<p>На тиждень три ходи: понеділок–вівторок, середа–четвер, п'ятниця–неділя. Кожен тренується й таємно віддає накази. Коли готові обоє, накази спрацьовують разом: спершу укріплення, потім атаки, потім захоплення нейтральних.</p>
<h2>Бій</h2>
<p>Захист гекса дорівнює ${r.baseDefence} плюс укріплення. Атака перемагає, лише коли вона більша. Відбита атака все одно знімає 1 укріплення. Захоплений гекс лишається без стін. Бази захопити неможливо.</p>
<h2>Очки</h2>
<p>Рахуємо тричі: після 2, 4 і 6 ходу (у довгому сезоні після 4, 8 і 12) з множниками ×1, ×2, ×3. Гекс дає 1 очко, три середні по 2. Фортеця, тобто гекс із ${r.fortMax} укріпленнями на кордоні, дає ще 1. Монетка на мапі показує, скільки очок гекс дає зараз.</p>
<h2>Особливі місця</h2>
<p>Кузня: +${r.forgeBonus} до ваших атак на сусідні гекси. Вежа: +${r.towerBonus} до захисту сусідніх ваших гексів. Руїни: ${tokens(r.ruinsWild, 'wild')} першому, хто зайде.</p>
<h2>Вилазки</h2>
<p>Денна норма віджимань дає 1 вилазку. Вона спрацьовує одразу: диверсія знімає укріплення ворога на кордоні (на гекс раз за хід), ремонт додає своє, розвідка показує жетони суперника.</p>
<h2>Турнік і дуель</h2>
<p>До першого підтягування ведуть чотири етапи, кожен один раз дає бонус. Коли тренуєтеся разом, раз на хід можна влаштувати дуель: рахуємо відсоток від власного рекорду, переможець отримує ${tokens(r.duelWild, 'wild')}.</p>
<h2>Якщо відстаєте</h2>
<p>Хто має менше гексів, отримує на наступний хід джокери: ${Array.from({ length: r.underdogMax }, (_, i) => {
    const from = i * r.underdogStep + 1;
    return i === r.underdogMax - 1 ? `${i + 1} за ${from} і більше` : `${i + 1} за різницю ${from}–${from + r.underdogStep - 1}`;
  }).join(', ')}.</p>
<h2>Події</h2>
<ul class="plainlist">${Object.values(EVENTS).map((e) => `<li><b>${e.name}.</b> ${e.text}</li>`).join('')}</ul>
<h2>Безпека</h2>
<p>Жим штанги самому не робіть до відмови. Максимуми на кілька повторень рекордом не рахуються. Болить чи захворіли: хід почекає.</p></main>`;
}

// ---- перемальовування ----

const VIEWS = {
  home: () => (!S() ? viewPoster() : S().over ? viewEnd() : viewBoard()),
  setup: viewSetup, hand: viewHand, me: viewMe, duel: viewDuel, reveal: viewReveal,
  progress: viewProgress, menu: viewMenu, rules: viewRules,
};
const NEEDS_GAME = ['hand', 'me', 'duel', 'reveal'];

function render() {
  if (NEEDS_GAME.includes(ui.view) && !S()) ui.view = 'home';
  // Після перемальовування повертаємо фокус на те саме поле чи кнопку.
  const was = app.contains(document.activeElement) ? document.activeElement : null;
  const id = was?.id, key = was?.dataset?.do && JSON.stringify(was.dataset);
  app.innerHTML = ICONS + VIEWS[ui.view]();
  const same = id ? document.getElementById(id) : key && [...app.querySelectorAll('[data-do]')].find((el) => JSON.stringify(el.dataset) === key);
  same?.focus({ preventScroll: true });
}

// ---- умовні тренування та бот ----

function trialSparks(s) {
  if (s.mode !== 'trial' || s.over) return;
  for (let p = 0; p < 2; p++) for (const d of ['a', 'b']) act(s, { t: 'pushups', p, n: s.players[p].norm, day: `t${s.turn}${d}` });
}

function botTrains(s) {
  if (!save.bot || s.over) return;
  const n = splitSets([4, 4, 4, 3], s.rules.turnCap, s.rules.groupCap, Math.random);
  GROUP_ORDER.forEach((g, i) => { for (let k = 0; k < n[i]; k++) act(s, { t: 'set', p: 1, id: uid(), ex: 'trial-' + g, name: GROUPS[g].name, group: g, kg: 0, n: 10, day: 't' + s.turn }); });
  useSparks(s, 1, Math.random);
}

function botOrders(s) {
  if (save.bot && !s.players[1].ready) act(s, { t: 'orders', p: 1, list: planOrders(s, 1, DEFAULT_MIND, Math.random) });
}

// Журнал сезону в архів, рекорди людей на майбутнє. Викликаємо і в кінці, і коли сезон кидають раніше.
function archiveCurrent() {
  const s = S();
  if (!s || !(s.turns.length || (s.mode === 'real' && s.sets.length))) return;
  const log = seasonLog(s, save.bot);
  save.archive = save.archive.filter((l) => l.season.id !== s.id).concat(log);
  if (!save.pending.includes(s.id)) save.pending.push(s.id);
  store.putSeason(log);
  if (s.mode === 'real') for (const pl of s.players) save.people[pl.name] = { records: pl.records, stage: pl.stage };
}

const logText = () => JSON.stringify(seasonLog(S(), save.bot));

// ---- дії ----

const DO = {
  home: () => go('home', { sel: null, mode: null, seen: null }),
  go: ({ view }) => go(view),
  sure: ({ k }) => { ui.sure = k || null; render(); },

  new({ mode }) {
    if (mode === 'bot') return DO.start({ bot: true });
    // Рекорди підставляємо лише зі справжнього сезону: у пробі й проти бота числа вигадані.
    const real = S()?.mode === 'real' ? S().players : save.archive.filter((l) => l.season.mode === 'real').at(-1)?.players;
    const people = S() && !save.bot ? S().players : real;
    const name = (p) => people?.[p].name || '';
    const best = (p, k) => real?.find((x) => x.name === name(p))?.best[k] || '';
    go('setup', { setup: {
      name0: name(0), name1: name(1),
      push0: best(0, 'pushups'), push1: best(1, 'pushups'), plank0: best(0, 'plank'), plank1: best(1, 'plank'),
      hand0: 0, hand1: 0, long: false, trial: mode === 'trial',
    } });
  },
  setup({ k, v }) { ui.setup[k] = k.startsWith('hand') ? +v : v === '1'; render(); },
  start({ bot } = {}) {
    let players = [{ name: 'Гравець', best: { pushups: 20, plank: 60 } }, { name: 'Бот', best: { pushups: 20, plank: 60 } }];
    let rules = {}, mode = 'trial';
    if (!bot) {
      const f = ui.setup;
      mode = f.trial ? 'trial' : 'real';
      players = [0, 1].map((p) => ({
        name: f['name' + p].trim() || `Гравець ${p + 1}`,
        best: { pushups: Math.round(toNum(f['push' + p])) || 0, plank: Math.round(toNum(f['plank' + p])) || 0 },
      }));
      if (players[0].name === players[1].name) return say('Імена мають відрізнятися');
      if (mode === 'real' && players.some((x) => x.best.pushups < 1)) return say('Вкажіть найкращий підхід віджимань для обох');
      if (mode === 'trial') for (const x of players) { x.best.pushups ||= 20; x.best.plank ||= 60; }
      rules = { ...(f.long ? LONG_SEASON : {}), handicap: [f.hand0, f.hand1] };
    }
    archiveCurrent();
    // Рекорди й етапи турніка переходять зі справжніх сезонів за іменем.
    if (mode === 'real') for (const x of players) Object.assign(x, save.people[x.name]);
    save.bot = Boolean(bot);
    save.drafts = [{}, {}];
    save.state = createSeason({ id: uid(), seed: Math.floor(Math.random() * 2 ** 31), mode, players, rules, at: new Date().toISOString() });
    trialSparks(S());
    botTrains(S());
    commit();
    go('home', { fb: null, duel: null, showLog: false });
  },

  sit: ({ p }) => go(save.bot ? 'me' : 'hand', { p: +p, tab: 'train', group: ui.group || 'legs', ex: null, own: null, sel: null, mode: null, seen: null, push: '', fix: false }),
  enter: () => go('me'),
  tab({ k }) { ui.tab = k; ui.mode = null; ui.sel = null; ui.sure = null; render(); scrollTo(0, 0); },
  group({ g }) { ui.group = g; ui.ex = null; ui.own = null; render(); },
  ex({ ex }) {
    const x = allExercises().find((e) => e.id === ex), last = lastSet(ui.p, ex);
    ui.ex = ex; ui.own = null;
    ui.kg = last ? dec(last.kg) : x.kg ? '10' : '';
    ui.n = last ? String(last.n) : x.unit === 'secs' ? '30' : '10';
    render();
  },
  bump({ k, by }) {
    const v = Math.max(0, (toNum(ui[k]) || 0) + +by);
    ui[k] = dec(v);
    render();
  },
  log() {
    const x = allExercises().find((e) => e.id === ui.ex);
    const kg = x.kg ? toNum(ui.kg) : 0;
    if (!(kg >= 0) || !(toNum(ui.n) >= 1)) return say('Перевірте числа');
    play({ t: 'set', p: ui.p, id: uid(), ex: x.id, name: x.name, group: x.group, unit: x.unit, kg, ...(x.pair ? { pair: true } : {}), n: Math.round(toNum(ui.n)), day: today() },
      (res) => say(res.set.record ? 'Новий рекорд!' : 'Підхід записано'));
  },
  unset: ({ id }) => play({ t: 'unset', p: ui.p, id }),
  skip({ id, on }) {
    play({ t: 'skip', p: ui.p, id, on: Boolean(on) }, () => {
      if (!on && !earned(S(), ui.p).counted.includes(id)) say('Ліміт заповнено: спершу зніміть жетон з іншого підходу');
    });
  },
  own() { ui.own = ui.own ? null : { name: '', kind: 'kg' }; ui.ex = null; render(); },
  ownKind({ k }) { ui.own.kind = k; render(); },
  ownAdd() {
    const name = ui.own.name.trim();
    if (!name) return say('Впишіть назву вправи');
    const same = allExercises().find((x) => x.name.toLowerCase() === name.toLowerCase());
    if (same) { ui.group = same.group; return DO.ex({ ex: same.id }); }
    const x = { id: 'own-' + uid(), name, group: ui.group, unit: ui.own.kind === 'secs' ? 'secs' : 'reps', kg: ui.own.kind === 'kg' };
    save.custom.push(x);
    commit();
    DO.ex({ ex: x.id });
  },
  trial({ g, by }) {
    const s = S(), p = ui.p;
    if (+by > 0) return play({ t: 'set', p, id: uid(), ex: 'trial-' + g, name: GROUPS[g].name, group: g, kg: 0, n: 10, day: 't' + s.turn });
    const last = s.sets.filter((x) => x.p === p && x.turn === s.turn && x.group === g).pop();
    if (last) play({ t: 'unset', p, id: last.id });
  },
  trialEven() { for (const g of GROUP_ORDER) for (let i = 0; i < 3; i++) act(S(), { t: 'set', p: ui.p, id: uid(), ex: 'trial-' + g, name: GROUPS[g].name, group: g, kg: 0, n: 10, day: 't' + S().turn }); commit(); render(); },

  mode({ m }) { ui.mode = m || null; render(); },
  push() {
    const n = Math.round(toNum(ui.push));
    if (!(n >= (ui.fix ? 0 : 1))) return say('Вкажіть кількість');
    play({ t: ui.fix ? 'pushfix' : 'pushups', p: ui.p, n, day: today() }, (res) => {
      ui.push = ''; ui.fix = false;
      say(res.spark ? 'Норму виконано: є вилазка!' : res.full ? 'Норму виконано, але запас вилазок повний' : 'Записано');
    });
  },
  fix() { ui.fix = !ui.fix; render(); },
  sortie({ kind }) {
    if (kind !== 'scout') { ui.mode = kind; ui.seen = null; return render(); }
    play({ t: 'sortie', p: ui.p, kind }, (res) => { ui.seen = res.seen; });
  },
  sortieAt({ h }) {
    play({ t: 'sortie', p: ui.p, kind: ui.mode, h: +h }, (res) => {
      say(res.empty ? 'У тумані там не було стін' : ui.mode === 'raid' ? 'Диверсія вдалася: мінус 1 укріплення' : 'Відремонтовано: плюс 1 укріплення');
      ui.mode = null;
    });
  },
  stagePick() { ui.mode = 'stage'; render(); },
  stage: () => play({ t: 'stage', p: ui.p }, () => { ui.sure = null; say('Етап пройдено!'); }),
  stageAt: ({ h }) => play({ t: 'stage', p: ui.p, h: +h }, () => { ui.mode = null; say('Етап пройдено!'); }),

  hex({ h }) {
    const s = S(), p = ui.p, d = draft(p), r = turnRules(s);
    h = +h;
    ui.sel = h;
    if (!d[h]) {
      const t = orderType(s, p, h);
      const want = t === 'take' ? r.captureCost : t === 'fort' ? 1
        : Math.max(1, (s.event === 'fog' ? r.baseDefence : defenceOf(s.board, s.layout, h, r)) + 1 - attackExtra(s.board, s.layout, h, p, r));
      for (let n = want; n >= (t === 'take' ? want : 1); n--) {
        if (!remains(s, p, draftList(p).concat({ t, h, n }))) continue;
        d[h] = { t, n };
        unready(p);
        break;
      }
    }
    render();
  },
  order({ by }) {
    const s = S(), p = ui.p, d = draft(p), h = ui.sel, r = turnRules(s), t = orderType(s, p, h);
    const min = t === 'take' ? r.captureCost : 1;
    const n = d[h] ? d[h].n + +by : min;
    if (n < min) delete d[h];
    else {
      if (t === 'fort' && s.board.fort[h] + (n - 1) * r.fortPer >= r.fortMax) return say('Більше стін тут не поміститься');
      const rest = draftList(p).filter((o) => o.h !== h).concat({ t, h, n });
      if (!remains(s, p, rest)) return say('Не вистачає жетонів');
      d[h] = { t, n };
    }
    unready(p);
    render();
  },
  drop({ h }) { delete draft(ui.p)[h]; unready(ui.p); render(); },
  confirm() {
    play({ t: 'orders', p: ui.p, list: draftList(ui.p) }, () => {
      if (save.bot) { botOrders(S()); commit(); }
      ui = { ...ui, view: 'home', sel: null, seen: null };
      say(save.bot ? 'Накази віддано. Можна розкривати хід' : 'Накази сховано. Можна віддавати телефон');
      scrollTo(0, 0);
    });
  },

  reveal() {
    const s = S();
    const before = cloneBoard(s.board);
    play({ t: 'reveal' }, (res) => {
      save.drafts = [{}, {}];
      trialSparks(s);
      botTrains(s);
      if (s.over) archiveCurrent();
      commit();
      ui = { ...ui, view: 'reveal', reveal: { entry: res.turn, before, i: 0 } };
      scrollTo(0, 0);
    });
    tickReveal();
  },
  showAll() { ui.reveal.i = ui.reveal.entry.events.length; render(); },

  duelKind({ k }) { ui.duel = { kind: k, a: '', b: '' }; render(); },
  duel() {
    const d = ui.duel, n = [toNum(d.a), toNum(d.b)];
    if (!(n[0] >= 0) || !(n[1] >= 0)) return say('Вкажіть результати обох');
    play({ t: 'duel', kind: d.kind, n }, (res) => {
      ui = { ...ui, view: 'home', duel: null };
      say(res.winner === null ? 'Нічия, джокери нікому' : `Дуель виграє ${S().players[res.winner].name}: +${S().rules.duelWild} джокери`);
    });
  },

  who({ p }) { ui.who = +p; render(); },
  rate({ p, n }) { saveFeedback(+p, { fun: +n }); },
  note({ p }) { saveFeedback(+p, { note: ui.fb['note' + p] ?? '' }); say('Дякую, відгук у журналі'); },
  async copyLog() {
    try { await navigator.clipboard.writeText(logText()); say('Журнал скопійовано'); } catch { ui.showLog = true; render(); say('Копіювання заборонене. Текст журналу нижче'); }
  },
  async saveLog() {
    const ok = await store.download(`zalizni-zemli-${today()}.json`, logText());
    if (!ok) { ui.showLog = true; render(); say('Файл тут не зберегти. Текст журналу нижче'); }
  },
};

function unready(p) {
  if (S().players[p].ready) act(S(), { t: 'unlock', p });
  commit();
}

function saveFeedback(p, part) {
  const old = S().feedback.find((x) => x.p === p) || { fun: null, note: '' };
  act(S(), { t: 'feedback', p, fun: old.fun, note: old.note, ...part });
  archiveCurrent();
  commit();
  render();
}

// ---- події сторінки ----

app.addEventListener('click', (e) => {
  const el = e.target.closest('[data-do]');
  if (!el || el.disabled) return;
  const { do: name, ...data } = el.dataset;
  if (!DO[name]) throw new Error('Кнопка без дії: ' + name);
  DO[name](data);
});
app.addEventListener('keydown', (e) => {
  const el = e.target.closest?.('g[data-do]');
  if (el && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); el.dispatchEvent(new MouseEvent('click', { bubbles: true })); }
  if (e.key === 'Enter' && e.target.matches?.('input')) {
    const next = { push: 'push', kg: 'log', n: 'log', ownName: 'ownAdd' }[e.target.dataset.in];
    if (next) { e.preventDefault(); DO[next](); }
  }
});
app.addEventListener('input', (e) => {
  const k = e.target.dataset.in, v = e.target.value;
  if (!k) return;
  if (k === 'ownName') ui.own.name = v;
  else if (k === 'duelA' || k === 'duelB') {
    const p = k === 'duelA' ? 0 : 1, best = S().players[p].best[ui.duel.kind], n = toNum(v);
    ui.duel[p ? 'b' : 'a'] = v;
    document.getElementById('share' + p).textContent = best && n >= 0 ? Math.round((n / best) * 100) + '%' : '–';
  } else if (/^note\d$/.test(k)) ui.fb[k] = v;
  else if (ui.view === 'setup') ui.setup[k] = v;
  else ui[k] = v;
});

// ---- запуск ----

// Фонові події не перемальовують екран, поки людина щось вписує.
const refresh = () => { if (!/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName)) render(); };

const store = makeStore({
  onStatus(c) {
    if (c === cloud) return;
    cloud = c;
    if (['menu', 'home'].includes(ui.view)) refresh();
  },
  // Відповідає, що записати в базу (null, якщо там уже все є) і яких сезонів бракує телефону.
  onRemote(remote) {
    const had = Boolean(S());
    const m = mergeSaves(save, remote);
    save = m.save;
    if (m.loser) store.keepCopy(m.loser);
    for (const l of save.archive) if (save.pending.includes(l.season.id)) store.putSeason(l);
    store.keep(save);
    if (m.pulled) {
      if (had) say('Підтягнуто новішу версію гри');
      ui = { view: 'home' };
      render();
    }
    const have = new Set(save.archive.map((l) => l.season.id));
    return { push: m.behind ? save : null, missing: (remote?.known || []).filter((id) => !have.has(id)) };
  },
  onSeasons(logs) {
    save.archive = mergeArchive(save.archive, logs);
    store.keep(save);
    refresh();
  },
  onSaved(id) {
    save.pending = save.pending.filter((x) => x !== id);
    store.keep(save);
    if (ui.view === 'home') refresh();
  },
});

function boot(data) {
  if (data?.ui && (S() || !NEEDS_GAME.includes(data.ui.view))) ui = { ...data.ui, view: data.ui.view === 'reveal' ? 'home' : data.ui.view };
  render();
  store.connect();
}
const hot = globalThis.claude?.hot;
hot?.snapshot?.(() => ({ ui }));
if (hot?.ready) hot.ready(boot); else boot(hot?.data);
