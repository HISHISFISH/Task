// Збирає гру в один файл dist/index.html, який працює без інтернету.
// Код не стискається: модулі просто йдуть один за одним без import та export.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (f) => readFileSync(root + f, 'utf8');

const MODULES = [
  'src/rules.js', 'src/board.js', 'src/season.js', 'src/exercises.js', 'src/log.js', 'src/bots.js',
  'src/ui/art.js', 'src/ui/map.js', 'src/ui/store.js', 'src/ui/app.js',
];
const FONTS = [
  ['Dela Gothic One', '400', 'dela-gothic-one'],
  ['Rubik', '400 700', 'rubik'],
];
const RANGES = {
  cyrillic: 'U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116',
  latin: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD',
};

const bundle = () => MODULES.map((f) => {
  const code = read(f)
    .replace(/^import\s[\s\S]*?from\s+'[^']+';\n/gm, '')
    .replace(/^export\s+\{[^}]*\};\n/gm, '')
    .replace(/^export\s+/gm, '');
  if (/^\s*(import|export)\s/m.test(code)) throw new Error('Не вдалося прибрати import/export у ' + f);
  return `// ---- ${f} ----\n${code}`;
}).join('\n');

const fonts = () => FONTS.flatMap(([family, weight, file]) => Object.entries(RANGES).map(([sub, range]) => {
  const data = readFileSync(`${root}src/fonts/${file}-${sub}.woff2`).toString('base64');
  return `@font-face{font-family:'${family}';font-weight:${weight};font-display:swap;src:url(data:font/woff2;base64,${data}) format('woff2');unicode-range:${range}}`;
})).join('\n');

export function buildPage() {
  const script = bundle();
  // Однакові імена в різних модулях зіткнулися б в одному файлі: перевіряємо одразу.
  new vm.Script(`(async () => {${script}\n})`, { filename: 'bundle.js' });
  return read('src/index.html')
    .replace('/*FONTS*/', fonts)
    .replace('/*STYLE*/', () => read('src/ui/style.css'))
    .replace('/*SCRIPT*/', () => script.replaceAll('</script', '<\\/script'));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const page = buildPage();
  mkdirSync(root + 'dist', { recursive: true });
  writeFileSync(root + 'dist/index.html', page);
  console.log(`dist/index.html, ${(Buffer.byteLength(page) / 1024).toFixed(0)} КБ`);
}
