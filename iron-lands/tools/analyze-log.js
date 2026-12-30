// Розбір журналу сезону: node tools/analyze-log.js журнал.json [--bots 400]
// Приймає журнал, скопійований із гри, або вивантаження колекції seasons зі сторінки Claude.
// Читає лише сам журнал, тож працює і зі старими сезонами після зміни правил.
// Наприкінці порівнює сезон із типовими сезонами ботів за тими самими правилами.

import { readFileSync } from 'node:fs';
import { TOKENS, TOKEN_NAMES, EVENTS, GROUPS } from '../src/rules.js';
import { digest } from '../sim/play.js';
import { makePool } from '../sim/pool.js';

const WHY = { underdog: 'відставання', ruins: 'руїни', duel: 'дуель', stage: 'турнік', record: 'рекорд', handicap: 'фора' };
const SORTIES = { raid: 'диверсії', repair: 'ремонти', scout: 'розвідки' };

const sum = (list) => list.reduce((a, b) => a + b, 0);
const signed = (x) => (x > 0 ? '+' : '') + x;
const pct = (x) => signed(Math.round(x * 100)) + '%';
const table = (head, rows) => [head, head.map(() => '---'), ...rows].map((r) => `| ${r.join(' | ')} |`).join('\n');

// Вивантаження з бази має по запису на рядок, а сам журнал лежить у полі data.
export function readLogs(text) {
  const parse = (x) => { const o = JSON.parse(x); return o.data || o; };
  let list;
  try { list = [parse(text)]; } catch { list = text.trim().split('\n').map(parse); }
  return list.filter((l) => l.format === 'iron-lands-log')
    .sort((a, b) => String(a.season.startedAt).localeCompare(String(b.season.startedAt)));
}

// Звідки взялися жетони, на що пішли і скільки згоріло понад запас.
export function economy(log, p) {
  const { rules, turns } = log;
  const last = turns.length - 1;
  const out = { sets: 0, over: 0, bonus: {}, spent: 0, burnt: 0, unused: 0, swapped: 0, byToken: {} };
  for (const t of TOKENS) out.byToken[t] = { got: 0, spent: 0 };
  const gain = (why, token, n) => {
    if (!n) return;
    out.bonus[why] = (out.bonus[why] || 0) + n;
    out.byToken[token].got += n;
  };
  turns.forEach((t, i) => {
    const e = t.sets[p];
    out.sets += e.total;
    out.over += e.over;
    for (const g in GROUPS) out.byToken[GROUPS[g].token].got += e.byGroup[g];
    for (const b of t.bonus[p]) gain(b.why, b.token, b.n);
    if (e.record) gain('record', 'wild', rules.recordWild);
    gain('handicap', 'wild', rules.handicap[p]);
    for (const k of TOKENS) {
      const used = t.stock[p][k] - t.left[p][k];
      out.byToken[k].spent += used;
      out.spent += used;
      if (i === last) out.unused += t.left[p][k];
      else out.burnt += Math.max(0, t.left[p][k] - rules.saveCap);
      // Скільки наказів довелося оплатити резервом і джокерами.
      if (t.spent[p][k]) out.swapped += Math.max(0, t.spent[p][k] - t.stock[p][k]);
    }
  });
  return out;
}

export function sorties(log, p) {
  const out = { raid: 0, repair: 0, scout: 0, days: 0, duels: 0, stages: 0 };
  const days = {};
  for (const a of log.actions) {
    if (a.t === 'duel') out.duels++;
    if (a.p !== p) continue;
    if (a.t === 'sortie') out[a.kind]++;
    if (a.t === 'stage') out.stages++;
    if (a.t === 'pushups') days[a.day] = (days[a.day] || 0) + a.n;
    if (a.t === 'pushfix') days[a.day] = a.n;
  }
  out.days = Object.values(days).filter((n) => n >= log.players[p].norm).length;
  return out;
}

export function report(log, typical = null) {
  const { season, players, rules, turns } = log;
  const names = players.map((p) => p.name);
  const out = [];
  const say = (...x) => out.push(...x);
  const both = (f) => [0, 1].map(f);

  say(`# ${names.join(' проти ')}, ${String(season.startedAt || '').slice(0, 10)}`, '');
  const how = season.bot ? 'проти бота' : season.mode === 'real' ? 'справжні тренування' : 'умовні тренування';
  say(`${how}; ходів ${season.turnsPlayed} з ${season.turnsTotal}; правила v${rules.version}; фора ${rules.handicap.join(' : ')}`);
  say(season.over ? `Переможець: ${season.winner < 0 ? 'нічия' : names[season.winner]}, ${season.score.join(' : ')}` : `Сезон не завершено, рахунок ${season.score.join(' : ')}`);
  if (!turns.length) return out.concat('', 'Жодного ходу ще не розкрито.').join('\n');

  let prev = null;
  say('', '## Ходи', '', table(['Хід', 'Подія', 'Підходи', 'Витрачено жетонів', 'Атаки вдалі/усі', 'Змінили власника', 'Гекси', 'Очки', 'Рахунок'], turns.map((t) => {
    const hits = t.events.filter((e) => e.t === 'hit');
    const moved = prev ? t.owner.filter((o, i) => o !== prev[i]).length : sum(t.hexes) - 2;
    prev = t.owner;
    return [t.turn, t.event ? EVENTS[t.event]?.name || t.event : '–', both((p) => t.sets[p].total).join(' : '),
      both((p) => sum(TOKENS.map((k) => t.stock[p][k] - t.left[p][k]))).join(' : '),
      `${hits.filter((e) => e.won).length}/${hits.length}`, moved, t.hexes.join(' : '), t.points.join(' : '), t.score.join(' : ')];
  })));

  const eco = both((p) => economy(log, p)), act = both((p) => sorties(log, p));
  const row = (title, f) => [title, ...both((p) => f(eco[p], act[p]))];
  const reasons = [...new Set(eco.flatMap((e) => Object.keys(e.bonus)))];
  say('', '## Жетони', '', table(['', ...names], [
    row('За підходи', (e) => e.sets),
    ...reasons.map((w) => row(`Бонус: ${WHY[w] || w}`, (e) => e.bonus[w] || 0)),
    row('Витрачено', (e) => e.spent),
    row('Оплачено резервом чи джокером', (e) => e.swapped),
    row('Згоріло понад запас', (e) => e.burnt),
    row('Лишилось наприкінці', (e) => e.unused),
    row('Підходи понад ліміт', (e) => e.over),
    ...TOKENS.map((k) => row(`${TOKEN_NAMES[k]}: отримано → витрачено`, (e) => `${e.byToken[k].got} → ${e.byToken[k].spent}`)),
  ]));
  say('', '## Вилазки, дуелі, турнік', '', table(['', ...names], [
    row('Днів із нормою віджимань', (e, a) => a.days),
    ...Object.keys(SORTIES).map((k) => row(SORTIES[k][0].toUpperCase() + SORTIES[k].slice(1), (e, a) => a[k])),
    row('Етапів турніка', (e, a) => a.stages),
    row('Дуелей за сезон', (e, a) => a.duels),
  ]));

  if (season.mode === 'real') {
    say('', '## Навантаження по ходах');
    for (const p of [0, 1]) {
      say('', `### ${names[p]}`, '', table(['Хід', 'Підходи', 'Кілограми', 'Повторення без ваги', 'Секунди', 'Віджимання'],
        log.load[p].map((t) => [t.turn, t.sets, t.kg, t.reps, t.secs, t.pushups])));
      const items = log.progress[p].filter((e) => e.change !== null);
      const show = (d, unit) => (unit === 'secs' ? `${d.n} с` : d.kg > 0 ? `${d.kg} кг × ${d.n}` : `${d.n} раз`);
      if (items.length) {
        const mean = sum(items.map((e) => e.change)) / items.length;
        say('', `Прогрес за ${items.length} вправами, у середньому ${pct(mean)}:`, '', table(['Вправа', 'Перше', 'Останнє', 'Зміна', 'Підходів'],
          items.map((e) => [e.name, show(e.line[0], e.unit), show(e.line.at(-1), e.unit), pct(e.change), e.sets])));
      }
    }
  }

  if (typical) {
    const mine = digest({ turns, winner: season.winner, score: season.score });
    const rows = [
      ['Розрив у рахунку', (d) => d.margin],
      ['Сума очок на двох', (d) => d.total],
      ['Атак за сезон', (d) => d.hits],
      ['Частка вдалих атак, %', (d) => (d.hits ? Math.round((d.hitsWon / d.hits) * 100) : 0)],
      ['Гексів змінили власника за хід', (d) => +(sum(d.changes) / d.changes.length).toFixed(1)],
      ['Змін лідера', (d) => d.lead.filter((x, i) => i && x && d.lead.slice(0, i).findLast((y) => y) === -x).length],
    ].map(([title, f]) => {
      const all = typical.map(f).sort((a, b) => a - b);
      const at = (q) => all[Math.floor(q * (all.length - 1))];
      const v = f(mine);
      return [title, v, `${at(0.1)}…${at(0.9)}`, v < at(0.1) ? 'менше, ніж зазвичай' : v > at(0.9) ? 'більше, ніж зазвичай' : 'у межах'];
    });
    say('', `## Порівняння з ${typical.length} сезонами ботів`, '', table(['Показник', 'Цей сезон', '80% сезонів ботів', ''], rows));
  }

  const notes = log.feedback.filter((f) => f.fun || f.note);
  if (notes.length) say('', '## Відгуки', '', ...notes.map((f) => `- ${names[f.p]}: ${f.fun ? `${f.fun} з 5` : 'без оцінки'}${f.note ? `, «${f.note}»` : ''}`));
  return out.join('\n');
}

if (process.argv[1]?.endsWith('analyze-log.js')) {
  const file = process.argv[2];
  if (!file) { console.error('Вкажіть файл: npm run analyze -- журнал.json'); process.exit(1); }
  const logs = readLogs(readFileSync(file, 'utf8'));
  if (!logs.length) { console.error('Тут немає журналу «Залізних земель»'); process.exit(1); }
  const i = process.argv.indexOf('--bots');
  const n = i < 0 ? 400 : +process.argv[i + 1];
  const pool = n ? makePool() : null;
  for (const log of logs) {
    const typical = pool && log.season.over ? (await pool.match({ n, rules: log.rules, keep: true, seed: 4242 })).runs : null;
    console.log(report(log, typical) + '\n');
  }
  await pool?.close();
}
