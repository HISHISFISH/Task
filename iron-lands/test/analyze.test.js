import test from 'node:test';
import assert from 'node:assert/strict';
import { playSeason } from '../sim/play.js';
import { seasonLog } from '../src/log.js';
import { economy, sorties, report, readLogs } from '../tools/analyze-log.js';
import { TOKENS } from '../src/rules.js';

const season = (seed, more = {}) => JSON.parse(JSON.stringify(seasonLog(playSeason({ seed, keep: true, ...more }))));

test('жоден жетон не береться нізвідки й не зникає', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const log = season(seed, { rules: { handicap: [seed % 3, 0] } });
    for (const p of [0, 1]) {
      const e = economy(log, p);
      const got = TOKENS.reduce((a, k) => a + e.byToken[k].got, 0);
      assert.equal(got, e.spent + e.burnt + e.unused, `сезон ${seed}, гравець ${p}`);
      assert.equal(got, e.sets + Object.values(e.bonus).reduce((a, b) => a + b, 0));
    }
  }
});

test('вилазки й дні з нормою рахуються з дій', () => {
  const log = season(5);
  const all = [0, 1].map((p) => sorties(log, p));
  const count = (t) => log.actions.filter((a) => a.t === t).length;
  assert.equal(all[0].raid + all[1].raid + all[0].repair + all[1].repair + all[0].scout + all[1].scout, count('sortie'));
  assert.equal(all[0].days + all[1].days, count('pushups'));
  assert.equal(all[0].duels, count('duel'));
});

test('звіт друкується для повного, незавершеного й порожнього сезону', () => {
  const log = season(9);
  assert.match(report(log, [playSeason({ seed: 1 }), playSeason({ seed: 2 })]), /Переможець[\s\S]*Порівняння з 2 сезонами/);
  const part = { ...log, turns: log.turns.slice(0, 2), season: { ...log.season, over: false, turnsPlayed: 2 } };
  assert.match(report(part), /Сезон не завершено/);
  assert.match(report({ ...log, turns: [] }), /Жодного ходу/);
});

test('журнал читається і з гри, і з вивантаження бази', () => {
  const [a, b] = [season(1), season(2)];
  a.season.startedAt = '2027-01-20'; b.season.startedAt = '2027-01-04';
  const row = (l) => JSON.stringify({ id: l.season.id, version: 1, data: l });
  assert.deepEqual(readLogs(JSON.stringify(a, null, 2)), [a]);
  assert.deepEqual(readLogs(row(a)), [a]);
  assert.deepEqual(readLogs(`${row(a)}\n${row(b)}\n`), [b, a]);
  assert.deepEqual(readLogs('{"game":1}'), []);
});
