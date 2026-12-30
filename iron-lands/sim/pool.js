// Розкладає партії на всі ядра процесора.

import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';

if (!isMainThread && workerData === 'iron-lands-sim') {
  const { playSeason } = await import('./play.js');
  parentPort.on('message', ({ id, job }) => {
    const out = { wins: 0, draws: 0, n: 0, runs: [] };
    for (let i = 0; i < job.n; i++) {
      // Сторони міняються через партію, щоб початкове місце не впливало.
      const flip = i % 2 === 1;
      const seed = job.seed + i;
      const d = playSeason({
        seed, rules: job.rules, duel: job.duel,
        a: flip ? job.b : job.a, b: flip ? job.a : job.b,
      });
      out.n++;
      if (d.winner === -1) out.draws++;
      else if ((d.winner === 0) !== flip) out.wins++;
      if (job.keep) out.runs.push(d);
    }
    parentPort.postMessage({ id, out });
  });
}

export function makePool(size = availableParallelism()) {
  const file = fileURLToPath(import.meta.url);
  const idle = [], queue = [], waiting = new Map();
  let next = 0;
  const pump = () => {
    while (idle.length && queue.length) {
      const { id, job } = queue.shift();
      idle.pop().postMessage({ id, job });
    }
  };
  const workers = Array.from({ length: size }, () => {
    const w = new Worker(file, { workerData: 'iron-lands-sim' });
    w.on('message', ({ id, out }) => { waiting.get(id)(out); waiting.delete(id); idle.push(w); pump(); });
    w.on('error', (e) => { console.error(e); process.exit(1); });
    idle.push(w);
    return w;
  });
  const send = (job) => new Promise((done) => { const id = next++; waiting.set(id, done); queue.push({ id, job }); pump(); });
  return {
    // Матч: частка перемог A (нічия = половина) та похибка.
    async match({ a = {}, b = {}, n = 400, rules = {}, seed = 1, keep = false, duel = 0.3 }) {
      const parts = Math.min(size * 2, Math.ceil(n / 20));
      const each = Math.ceil(n / parts / 2) * 2;
      const res = await Promise.all(Array.from({ length: parts }, (_, i) =>
        send({ a, b, n: each, rules, seed: seed + i * 100003, keep, duel })));
      const sum = { wins: 0, draws: 0, n: 0, runs: [] };
      for (const x of res) { sum.wins += x.wins; sum.draws += x.draws; sum.n += x.n; if (keep) sum.runs.push(...x.runs); }
      sum.share = (sum.wins + sum.draws / 2) / sum.n;
      sum.error = 1.96 * Math.sqrt(Math.max(1e-9, sum.share * (1 - sum.share)) / sum.n);
      return sum;
    },
    close: () => Promise.all(workers.map((w) => w.terminate())),
  };
}
