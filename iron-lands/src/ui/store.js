// Збереження: одразу в пам'ять телефона, а на сторінці Claude ще й у її базу.
// База потрібна, щоб гра пережила очищення браузера, а журнали сезонів можна було розібрати.

const KEY = 'iron-lands';

// pending: журнали сезонів, які ще не потрапили в базу (наприклад, не було інтернету).
export const blankSave = () => ({ v: 1, rev: 0, savedAt: 0, state: null, bot: false, custom: [], people: {}, archive: [], pending: [] });

export function readLocal() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    return s && s.v === 1 ? { ...blankSave(), ...s } : null;
  } catch { return null; }
}

function writeLocal(save) {
  try { localStorage.setItem(KEY, JSON.stringify(save)); return true; } catch { return false; }
}

const copy = (x) => JSON.parse(JSON.stringify(x));
const seasonIds = (save) => save.archive.map((l) => l.season.id);

// Поточна гра для бази. Сезони лежать окремими документами, тут лише їхній перелік.
const current = ({ archive, pending, ...rest }) => ({ ...rest, known: seasonIds({ archive }) });

// Архів без повторів, старі сезони спочатку. Нові версії записів витісняють попередні.
export function mergeArchive(archive, logs) {
  const by = new Map(archive.concat(logs.filter((l) => l?.season)).map((l) => [l.season.id, l]));
  return [...by.values()].sort((a, b) => String(a.season.startedAt).localeCompare(String(b.season.startedAt)));
}

// Поєднує збереження телефона з тим, що лежить у базі.
// Той самий сезон: беремо новіший за номером зміни. Різні сезони: той, у який грали останнім.
// Свої вправи й рекорди збираємо з обох.
export function mergeSaves(mine, remote) {
  const nothing = { save: mine, loser: null, pulled: false, behind: Boolean(mine.state) };
  if (!remote || remote.v !== 1) return nothing;
  const same = mine.state?.id === remote.state?.id;
  const pulled = Boolean(remote.state) && (!mine.state || (same ? remote.rev > mine.rev : remote.savedAt > mine.savedAt));
  const { known, ...theirs } = remote;
  const [a, b] = pulled ? [theirs, mine] : [mine, theirs];
  const custom = [...new Map([...(b.custom || []), ...(a.custom || [])].map((x) => [x.id, x])).values()];
  return {
    save: { ...blankSave(), ...a, custom, people: { ...b.people, ...a.people }, archive: mine.archive, pending: mine.pending },
    loser: !same && b.state ? b : null,       // інший сезон лишаємо копією
    pulled,
    behind: !pulled && Boolean(mine.state) && !(same && remote.rev === mine.rev),
  };
}

// Після цих кодів повторювати немає сенсу: цей глядач не має доступу до бази.
const FINAL = ['invalid_argument', 'revoked', 'not_granted', 'capability_disabled', 'capability_removed', 'quota_exceeded'];

// Стани бази: wait (шукаємо), new (є, але ще порожня), ok, late (не відповідає), none (немає).
export function makeStore({ onStatus, onRemote, onSeasons, onSaved }) {
  let db = null, ready = false, busy = false, timer = 0, pause = 0;
  const waiting = new Map();   // шлях → функція, що дає найсвіжіші дані
  const inClaude = () => Boolean(globalThis.claude?.use);

  async function flush() {
    clearTimeout(timer);
    if (!ready || busy || !waiting.size) return;
    busy = true;
    let ok = true;
    for (const [path, data] of [...waiting]) {
      waiting.delete(path);
      try {
        await db.doc(path).set(copy(data()));
        if (path.startsWith('seasons/')) onSaved(path.slice(8));
      } catch (e) {
        ok = false;
        if (FINAL.includes(e?.code)) { ready = false; waiting.clear(); } else if (!waiting.has(path)) waiting.set(path, data);
        break;
      }
    }
    busy = false;
    pause = ok ? 0 : Math.min(60000, (pause || 4000) * 2);
    onStatus(ok ? 'ok' : ready ? 'late' : 'none');
    if (waiting.size) timer = setTimeout(flush, pause || 300);
  }

  function queue(path, data) {
    if (!inClaude()) return;
    waiting.set(path, data);
    clearTimeout(timer);
    timer = setTimeout(flush, Math.max(700, pause));
  }

  // Відповідь має прийти саме з бази, а не з кешу. Без мережі просто чекаємо.
  const first = (ref) => new Promise((done, fail) => {
    const stop = ref.onSnapshot((snap) => {
      if (snap.metadata.fromCache) return;
      done(snap);
      setTimeout(() => stop(), 0);
    }, fail);
  });

  // Телефон могли заблокувати або щойно повернулась мережа: не чекаємо таймера.
  globalThis.document?.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
  globalThis.addEventListener?.('online', () => flush());

  const store = {
    keep: writeLocal,           // лише в телефон; false, якщо він не дав зберегти
    put(save) {
      queue('game/current', () => current(save));
      return writeLocal(save);
    },
    putSeason(log) { queue('seasons/' + log.season.id, () => log); },
    keepCopy(save) { queue('backup/' + save.state.id, () => save); },

    // Підключає базу, якщо сторінка відкрита в Claude. Інакше гра працює лише в телефоні.
    // Доки база не відповіла, нічого в неї не пишемо: порожній телефон інакше затер би гру.
    async connect() {
      if (!inClaude()) return onStatus('none');
      const slow = setTimeout(() => onStatus('late'), 10000);
      try {
        db = await globalThis.claude.use('db');
        if (!db) return onStatus('none');
        const game = await first(db.doc('game/current'));
        const { push, missing } = onRemote(game.exists ? copy(game.data()) : null);
        // Дії, зроблені до відповіді, уже враховані у відповіді onRemote.
        if (push) waiting.set('game/current', () => current(push)); else waiting.delete('game/current');
        ready = true;
        onStatus(game.exists ? 'ok' : 'new');
        flush();
        const logs = await Promise.all(missing.map((id) => db.doc('seasons/' + id).get().catch(() => null)));
        if (missing.length) onSeasons(logs.filter((d) => d?.exists).map((d) => copy(d.data())));
      } catch (e) {
        if (FINAL.includes(e?.code)) return onStatus('none');
        onStatus('late');
        setTimeout(() => store.connect(), 30000);
      } finally { clearTimeout(slow); }
    },

    async download(filename, text) {
      if (inClaude()) {
        const downloads = await globalThis.claude.use('downloads').catch(() => null);
        if (!downloads) return false;
        try { await downloads.save({ filename, data: text }); return true; } catch { return false; }
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      return true;
    },
  };
  return store;
}
