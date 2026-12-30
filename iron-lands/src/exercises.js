// Вправи для дому: гантелі, штанга, лавка, турнік, власна вага.
// unit 'secs' означає вправу на час, kg — вправу з вагою, pair — вагу пишемо за одну гантель,
// а працюють дві (або кожна рука по черзі).

const list = (group, items) => items.map(([id, name, o = {}]) => ({
  id, name, group, unit: o.secs ? 'secs' : 'reps', kg: !o.free && !o.secs, ...(o.pair ? { pair: true } : {}),
}));

export const EXERCISES = [
  ...list('legs', [
    ['squat-bar', 'Присідання зі штангою'],
    ['squat-db', 'Присідання з гантеллю'],
    ['lunge', 'Випади з гантелями', { pair: true }],
    ['split-squat', 'Болгарські випади', { pair: true }],
    ['rdl', 'Румунська тяга'],
    ['deadlift', 'Станова тяга'],
    ['calf', 'Підйоми на носки'],
    ['bridge', 'Сідничний міст'],
  ]),
  ...list('push', [
    ['bench-bar', 'Жим штанги лежачи'],
    ['bench-db', 'Жим гантелей лежачи', { pair: true }],
    ['fly', 'Розведення гантелей лежачи', { pair: true }],
    ['press-bar', 'Жим штанги стоячи'],
    ['press-db', 'Жим гантелей сидячи', { pair: true }],
    ['lateral', 'Махи гантелями в сторони', { pair: true }],
    ['triceps', 'Французький жим'],
    ['dips', 'Віджимання від лавки', { free: true }],
    ['pushup', 'Віджимання на тренуванні', { free: true }],
  ]),
  ...list('pull', [
    ['row-bar', 'Тяга штанги в нахилі'],
    ['row-db', 'Тяга гантелі однією рукою', { pair: true }],
    ['rear-delt', 'Махи гантелями в нахилі', { pair: true }],
    ['shrug', 'Шраги'],
    ['curl-bar', 'Підйом штанги на біцепс'],
    ['curl-db', 'Підйом гантелей на біцепс', { pair: true }],
    ['hammer', 'Молотки з гантелями', { pair: true }],
    ['hang', 'Вис на турніку', { secs: true }],
    ['scap', 'Підтягування лопаток', { free: true }],
    ['pull-neg', 'Негативні підтягування', { free: true }],
    ['pullup', 'Підтягування', { free: true }],
  ]),
  ...list('core', [
    ['plank', 'Планка', { secs: true }],
    ['side-plank', 'Бічна планка', { secs: true }],
    ['crunch', 'Скручування', { free: true }],
    ['leg-raise', 'Підйоми ніг лежачи', { free: true }],
    ['hang-raise', 'Підйоми ніг у висі', { free: true }],
    ['twist', 'Повороти корпуса сидячи'],
    ['dead-bug', 'Мертвий жук', { free: true }],
  ]),
];
