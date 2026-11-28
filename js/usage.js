// Per-browser counters: monthly usage of paid APIs, and lifetime play statistics.
const USAGE_KEY = "plotted.usage";
const STATS_KEY = "plotted.stats";

const read = (key) => {
  try { return JSON.parse(localStorage.getItem(key)) || {}; } catch { return {}; }
};
const write = (key, value) => localStorage.setItem(key, JSON.stringify(value));

// Local calendar month. Google bills by Pacific-time month, so counts may differ by a few hours at month end.
const thisMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

export const nextMonthStart = () => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth() + 1, 1);
};

export const usage = {
  used(id) {
    const u = read(USAGE_KEY)[id];
    return u && u.month === thisMonth() ? u.count : 0;
  },
  cap(id, fallback) {
    return read(USAGE_KEY)[id]?.cap ?? fallback;
  },
  add(id) {
    const all = read(USAGE_KEY), u = all[id] || {}, month = thisMonth();
    all[id] = { ...u, month, count: (u.month === month ? u.count : 0) + 1 };
    write(USAGE_KEY, all);
  },
  setCap(id, cap) {
    const all = read(USAGE_KEY);
    all[id] = { month: thisMonth(), count: 0, ...all[id], cap };
    write(USAGE_KEY, all);
  },
};

const EMPTY_STATS = { games: 0, plates: 0, guessed: 0, points: 0, km: 0, bullseyes: 0, bySource: {} };

export const stats = {
  get() {
    const saved = read(STATS_KEY);
    // Games were counted under an older key before these statistics existed.
    const legacyGames = Number(localStorage.getItem("plotted.games") || 0);
    return { ...EMPTY_STATS, games: legacyGames, ...saved, bySource: { ...saved.bySource } };
  },
  recordGame() {
    const s = this.get();
    s.games++;
    write(STATS_KEY, s);
  },
  recordPlate(sourceId, points, km) {
    const s = this.get();
    s.plates++;
    s.points += points;
    if (km != null) { s.guessed++; s.km += km; }
    if (points >= 4990) s.bullseyes++;
    const b = s.bySource[sourceId] || { plates: 0, points: 0 };
    s.bySource[sourceId] = { plates: b.plates + 1, points: b.points + points };
    write(STATS_KEY, s);
  },
};
