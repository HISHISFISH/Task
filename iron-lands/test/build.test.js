import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildPage } from '../tools/build.js';

test('dist/index.html зібрано з поточного коду', () => {
  const ready = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
  assert.ok(ready === buildPage(), 'виконайте npm run build');
});

test('сторінка самодостатня: нічого не тягне з інтернету', () => {
  const page = buildPage();
  assert.doesNotMatch(page, /(src|href)="https?:/);
  assert.doesNotMatch(page, /url\(https?:/);
  assert.doesNotMatch(page, /^\s*import\s/m);
});

test('дії кнопок мають різні назви', () => {
  // Однакова назва в об'єкті DO мовчки перекрила б попередню дію.
  const code = readFileSync(new URL('../src/ui/app.js', import.meta.url), 'utf8');
  const from = code.indexOf('const DO = {');
  const names = [...code.slice(from, code.indexOf('\n};', from)).matchAll(/^  (?:async )?(\w+)(?=[(:])/gm)].map((m) => m[1]);
  assert.ok(names.length > 30);
  assert.deepEqual(names.filter((x, i) => names.indexOf(x) !== i), []);
});
