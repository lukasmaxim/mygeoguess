import { REGIONS } from "./geo.js";

export const MOVEMENT = {
  move: { label: "Moving", hint: "Walk along roads where the source allows it; pan and zoom everywhere." },
  nomove: { label: "No move", hint: "Look around and zoom, but stay where you were dropped." },
  nmpz: { label: "NMPZ", hint: "No moving, panning or zooming. One frozen view." },
};
export const ROUND_OPTIONS = [3, 5, 10];
export const TIME_OPTIONS = [[0, "Unhurried"], [180, "3 min"], [60, "1 min"], [20, "20 s"]];

export const DEFAULTS = { sources: ["wikimedia"], region: "world", rounds: 5, timeLimit: 0, movement: "move" };

const CONFIG_KEY = "plotted.config";
const KEYS_KEY = "plotted.keys";

export function sanitize(raw, sourceIds) {
  const int = (v, lo, hi, d) => (Number.isInteger(+v) && +v >= lo && +v <= hi ? +v : d);
  const sources = [...new Set(raw.sources || [])].filter((s) => sourceIds.includes(s));
  return {
    sources: sources.length ? sources : [...DEFAULTS.sources],
    region: raw.region in REGIONS ? raw.region : DEFAULTS.region,
    rounds: int(raw.rounds, 1, 50, DEFAULTS.rounds),
    timeLimit: int(raw.timeLimit, 0, 3600, DEFAULTS.timeLimit),
    movement: raw.movement in MOVEMENT ? raw.movement : DEFAULTS.movement,
  };
}

// Precedence: defaults < last saved setup < URL query (?sources=a,b&region=&rounds=&time=&move=).
export function loadConfig(sourceIds) {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(CONFIG_KEY)) || {}; } catch { /* corrupt storage: ignore */ }
  const q = new URLSearchParams(location.search);
  const fromUrl = {};
  if (q.has("sources")) fromUrl.sources = q.get("sources").split(",");
  if (q.has("region")) fromUrl.region = q.get("region");
  if (q.has("rounds")) fromUrl.rounds = q.get("rounds");
  if (q.has("time")) fromUrl.timeLimit = q.get("time");
  if (q.has("move")) fromUrl.movement = q.get("move");
  return sanitize({ ...DEFAULTS, ...saved, ...fromUrl }, sourceIds);
}

export function saveConfig(config) {
  localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
}

export function configToQuery(c) {
  return new URLSearchParams({
    sources: c.sources.join(","), region: c.region, rounds: c.rounds, time: c.timeLimit, move: c.movement,
  }).toString();
}

export function configKey(c) {
  return [[...c.sources].sort().join("+"), c.region, c.rounds, c.timeLimit, c.movement].join("|");
}

let fileKeys = {};
// Optional, git-ignored config.local.js: export default { keys: { google: "…", mapillary: "…" } }
export async function loadLocalConfig() {
  try {
    fileKeys = (await import("../config.local.js")).default?.keys || {};
  } catch {
    // The file is optional.
  }
}

export const keys = {
  all() {
    try { return JSON.parse(localStorage.getItem(KEYS_KEY)) || {}; } catch { return {}; }
  },
  get(id) {
    return this.all()[id] || fileKeys[id] || "";
  },
  set(id, value) {
    const all = this.all();
    if (value) all[id] = value;
    else delete all[id];
    localStorage.setItem(KEYS_KEY, JSON.stringify(all));
  },
};

export const best = {
  get(c) {
    return Number(JSON.parse(localStorage.getItem("plotted.bests") || "{}")[configKey(c)] || 0);
  },
  set(c, score) {
    const all = JSON.parse(localStorage.getItem("plotted.bests") || "{}");
    all[configKey(c)] = score;
    localStorage.setItem("plotted.bests", JSON.stringify(all));
  },
};
