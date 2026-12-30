// Мапа: острів із 19 місцин.

import { HEXES, BASES, isFortress } from '../board.js';
import { SPRITES } from './art.js';

const EDGE = 50;                                   // сторона гекса
const TALL = EDGE * Math.sqrt(3);
export const spot = (h) => ({ x: 1.5 * EDGE * HEXES[h].q, y: TALL * (HEXES[h].r + HEXES[h].q / 2) });

const corners = (k) => [0, 1, 2, 3, 4, 5].map((i) => {
  const a = (Math.PI / 3) * i;
  return `${(EDGE * k * Math.cos(a)).toFixed(1)},${(EDGE * k * Math.sin(a)).toFixed(1)}`;
}).join(' ');
const TOP = corners(0.965), COAST = corners(1.2), SAND = corners(1.09), RING = corners(0.86);
const SIDE = `-48.200,0 -24.100,41.800 24.100,41.800 48.200,0 48.200,9 24.100,51 -24.100,51 -48.200,9`;

const ORDER = HEXES.map((_, i) => i).sort((a, b) => spot(a).y - spot(b).y);

// Назви місцин за номером гекса; споруди мають власні.
const PLACES = [
  'Планковий берег', 'Залізна коса', 'Присідний лиман',
  'Турнікова гора', 'Скакалковий гай', 'Млинцеве поле', 'Гантельний яр',
  'Верхня база', 'Випадна долина', 'Залізна гора', 'Грифовий ліс', 'Нижня база',
  'Відмовна круча', 'Розминковий луг', 'Станова балка', 'Магнезійне поле',
  'Бурпійські болота', 'Мозольна коса', 'Жимова затока',
];
const KIND_NAMES = { heart: 'Залізна гора', forge: 'Кузня', tower: 'Вежа' };
export const placeName = (layout, h) => KIND_NAMES[layout.kind[h]] || PLACES[h];
// Знахідний відмінок: «атакує Залізну гору», але «атакує Гантельний яр».
export const placeTarget = (layout, h) => {
  const words = placeName(layout, h).split(' ');
  return /[ая]$/.test(words[0]) ? words.map((w) => w.replace(/а$/, 'у').replace(/я$/, 'ю')).join(' ') : words.join(' ');
};

const LAND = ['s-forest', 's-hills', 's-field', 's-rocks', 's-lake'];
const TERRAIN = [0, 0, 4, 1, 0, 2, 3, 0, 1, 0, 0, 0, 3, 2, 1, 2, 4, 0, 4];
const spriteOf = (kind, h) => ({ base: 's-castle', heart: 's-heart', forge: 's-forge', tower: 's-tower', ruins: 's-ruins' }[kind] || LAND[TERRAIN[h]]);

const ORDER_ICON = { take: 'march', hit: 'attack', fort: 'wall' };

// opts: rules, me (чиї це очі), gold, orders {h: {t,n}}, can (Set), sel, flash, hide(h) чи ховати укріплення, act (дія для натискання)
export function mapSvg(layout, board, opts = {}) {
  const { rules, me = null, gold = null, orders = {}, can = null, sel = null, flash = null, hide = () => false, act = '' } = opts;
  const at = (h) => { const p = spot(h); return `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`; };
  const under = (pts, cls) => ORDER.map((h) => `<polygon class="${cls}" points="${pts}" transform="${at(h)}"/>`).join('');
  const tiles = ORDER.map((h) => {
    const o = board.owner[h], kind = layout.kind[h], f = board.fort[h];
    const side = o === -1 ? 'n' : o;
    const strong = rules && isFortress(board, h, rules) && !hide(h);
    const ord = orders[h];
    const live = act && (!can || can.has(h));
    let g = `<polygon class="side s${side}" points="${SIDE}"/><polygon class="top t${side}" points="${TOP}"/>`;
    g += `<use href="#${spriteOf(kind, h)}" y="${kind === 'plain' ? 0 : -3}"/>`;
    if (kind === 'ruins' && !board.looted[h]) g += '<use href="#s-loot" x="25" y="-21"/>';
    if (o !== -1 && kind !== 'base') {
      if (hide(h)) g += '<g transform="translate(0 30)"><rect x="-12" y="-11" width="24" height="20" rx="5" class="fogtag"/><text y="5">?</text></g>';
      else for (let i = 0; i < f; i++) g += `<use href="#s-wall" x="${(i - (f - 1) / 2) * 15}" y="30"/>`;
    }
    if (live && can) g += `<polygon class="can${o !== -1 && o === me ? ' mine' : ''}" points="${RING}"/>`;
    if (sel === h) g += `<polygon class="sel" points="${RING}"/>`;
    if (flash === h) g += `<polygon class="flash" points="${TOP}"/>`;
    // Монетка: скільки очок гекс дає зараз. Одиницю не пишемо, фортеця робить монетку золотою.
    const worth = layout.value[h] + (strong ? rules.fortressPoints : 0);
    if (worth > 1) g += `<g transform="translate(-26 -23)"><circle r="12" class="coin${strong ? ' strong' : ''}"/><text y="5.500">${worth}</text></g>`;
    if (gold === h) g += `<g transform="translate(26 -23)"><circle r="14" class="gold"/><text y="5.500">+${rules?.goldPoints ?? 3}</text></g>`;
    if (ord) g += `<g><rect x="-26" y="-15" width="52" height="30" rx="15" class="order"/><use href="#i-${ORDER_ICON[ord.t]}" x="-21" y="-10" width="20" height="20" class="order-i"/><text x="11" y="6.500" class="order-n">${ord.t === 'fort' ? '+' : ''}${ord.n}</text></g>`;
    const who = o === -1 ? 'нейтральний' : `гравець ${o + 1}`;
    const label = `${placeName(layout, h)}, ${who}${o === -1 || hide(h) ? '' : `, укріплення ${f}`}`;
    return `<g class="hex${live ? ' live' : ''}" transform="${at(h)}"${live ? ` data-do="${act}" data-h="${h}" tabindex="0" role="button"` : ' role="img"'} aria-label="${label}">${g}</g>`;
  }).join('');
  return `<svg class="map" viewBox="-212 -232 424 472" role="group" aria-label="Мапа острова">${SPRITES}
<g class="waves"><path d="M-200-190q8-7 16 0t16 0M150-205q8-7 16 0t16 0M-205 175q8-7 16 0t16 0M160 190q8-7 16 0t16 0M-120-222q8-7 16 0t16 0M95 222q8-7 16 0t16 0"/></g>
${under(COAST, 'foam')}${under(SAND, 'sand')}${tiles}</svg>`;
}

export { BASES };
