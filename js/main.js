import { $, fmt, shuffle } from "./util.js";
import { MAX_POINTS, REGIONS, distanceParts, haversineKm, randomPoint, scoreFor } from "./geo.js";
import { MOVEMENT, ROUND_OPTIONS, TIME_OPTIONS, best, configToQuery, keys, loadConfig, loadLocalConfig, sanitize, saveConfig } from "./config.js";
import { SOURCES, SOURCE_BY_ID, SOURCE_IDS, meterCap, meterLeft, sourceReady } from "./sources/index.js";
import { nextMonthStart, stats, usage } from "./usage.js";
import { drawPair, fit, makeMap, pinIcon } from "./maps.js";

const ATTEMPTS_PER_SOURCE = 12;

await loadLocalConfig();

const el = {
  screens: document.querySelectorAll(".screen"),
  setup: $("setup"), startBtn: $("start-btn"), sourcesHint: $("sources-hint"), movementHint: $("movement-hint"),
  chips: { sources: $("chips-sources"), region: $("chips-region"), rounds: $("chips-rounds"), time: $("chips-time"), movement: $("chips-movement") },
  ledgerRounds: $("ledger-rounds"), ledgerMax: $("ledger-max"), best: $("best-score"), fieldNo: $("field-no"),
  keysDialog: $("keys-dialog"), keysForm: $("keys-form"), keysFields: $("keys-fields"),
  viewer: $("viewer"), viewHost: $("view-host"), loading: $("loading"), loadingText: $("loading-text"),
  zoomIn: $("zoom-in"), zoomOut: $("zoom-out"), zoomReset: $("zoom-reset"),
  roundNum: $("round-num"), roundTotal: $("round-total"), total: $("total-score"), timerCell: $("timer-cell"), timer: $("timer"),
  credit: $("credit"), card: $("guess-card"), pinBtn: $("pin-map"), guessBtn: $("guess-btn"),
  rKicker: $("result-kicker"), rDist: $("result-distance"), rUnit: $("result-unit"), rSub: $("result-sub"),
  rMeter: $("meter-fill"), rPoints: $("result-points"), rThumb: $("result-thumb"), rSource: $("result-source"),
  rTitle: $("result-title"), rLink: $("result-link"), nextBtn: $("next-btn"),
  fScore: $("final-score"), fRank: $("final-rank"), fList: $("final-list"),
};

const state = {
  config: loadConfig(SOURCE_IDS),
  round: 0, rounds: [], used: new Set(), failed: new Map(),
  current: null, next: null, view: null, guess: null,
  busy: false, screen: "menu", deadline: 0, timerId: 0, loadToken: 0,
};

function show(name) {
  state.screen = name;
  el.screens.forEach((s) => s.classList.toggle("active", s.id === `screen-${name}`));
  document.body.classList.toggle("playing", name === "game");
}

// ---------- Setup screen ----------
function chip(group, value, label, { type = "radio", checked = false, badge = "", title = "", locked = false } = {}) {
  const wrap = document.createElement("label");
  if (locked) wrap.classList.add("locked");
  wrap.title = title;
  const input = Object.assign(document.createElement("input"), { type, name: group, value, checked });
  const span = document.createElement("span");
  span.textContent = label;
  if (badge) {
    const b = document.createElement("small");
    b.textContent = badge;
    span.append(b);
  }
  wrap.append(input, span);
  return wrap;
}

function renderSetup() {
  const c = state.config;
  el.chips.sources.replaceChildren(...SOURCES.map((s) => {
    const ready = sourceReady(s);
    const badge = !s.key ? "free" : ready ? "key ✓" : "needs key";
    return chip("sources", s.id, s.name, { type: "checkbox", checked: ready && c.sources.includes(s.id), badge, title: s.blurb, locked: !ready });
  }));
  el.chips.region.replaceChildren(...Object.entries(REGIONS).map(([id, r]) => chip("region", id, r.label, { checked: c.region === id })));
  const roundOpts = ROUND_OPTIONS.includes(c.rounds) ? ROUND_OPTIONS : [...ROUND_OPTIONS, c.rounds].sort((a, b) => a - b);
  el.chips.rounds.replaceChildren(...roundOpts.map((n) => chip("rounds", n, String(n), { checked: c.rounds === n })));
  const timeOpts = TIME_OPTIONS.some(([t]) => t === c.timeLimit) ? TIME_OPTIONS : [...TIME_OPTIONS, [c.timeLimit, `${c.timeLimit} s`]];
  el.chips.time.replaceChildren(...timeOpts.map(([t, label]) => chip("time", t, label, { checked: c.timeLimit === t })));
  el.chips.movement.replaceChildren(...Object.entries(MOVEMENT).map(([id, m]) => chip("movement", id, m.label, { checked: c.movement === id, title: m.hint })));
  updateSetupInfo();
}

function readSetup() {
  const f = new FormData(el.setup);
  const sources = f.getAll("sources").filter((id) => sourceReady(SOURCE_BY_ID[id]));
  return { ...sanitize({ sources, region: f.get("region"), rounds: f.get("rounds"), timeLimit: f.get("time"), movement: f.get("movement") }, SOURCE_IDS), sources };
}

function updateSetupInfo() {
  const c = state.config;
  const picked = c.sources.map((id) => SOURCE_BY_ID[id]);
  el.sourcesHint.textContent = picked.length === 0
    ? "Pick at least one source."
    : picked.length === 1 ? picked[0].blurb : `Each plate comes from one of ${picked.length} sources at random.`;
  el.startBtn.disabled = picked.length === 0;
  el.movementHint.textContent = MOVEMENT[c.movement].hint;
  el.ledgerRounds.textContent = c.rounds;
  el.ledgerMax.textContent = fmt(c.rounds * MAX_POINTS);
  const b = best.get(c);
  el.best.textContent = b ? fmt(b) : "—";
  el.fieldNo.textContent = String(stats.get().games + 1).padStart(3, "0");
}

el.setup.addEventListener("change", (e) => {
  const source = e.target.name === "sources" && SOURCE_BY_ID[e.target.value];
  if (source && !sourceReady(source)) {
    e.target.checked = false;
    openKeys(source.id);
    return;
  }
  state.config = readSetup();
  if (state.config.sources.length) saveConfig(state.config);
  updateSetupInfo();
});

el.setup.addEventListener("submit", (e) => {
  e.preventDefault();
  startGame();
});

$("share-btn").addEventListener("click", async (e) => {
  const url = `${location.origin}${location.pathname}?${configToQuery(state.config)}`;
  try {
    await navigator.clipboard.writeText(url);
    e.target.textContent = "Link copied";
  } catch {
    e.target.textContent = url;
  }
  setTimeout(() => { e.target.textContent = "Copy setup link"; }, 2500);
});

// ---------- Keys dialog ----------
let pendingSource = null;

function openKeys(focusId) {
  pendingSource = focusId || null;
  el.keysFields.replaceChildren(...SOURCES.filter((s) => s.key).map((s) => {
    const row = document.createElement("label");
    row.className = "key-row";
    const name = document.createElement("span");
    name.className = "key-name";
    name.textContent = `${s.name} — ${s.key.label}`;
    const input = Object.assign(document.createElement("input"), {
      type: "password", name: s.id, value: keys.get(s.id), autocomplete: "off", spellcheck: false, placeholder: "not set",
    });
    const help = Object.assign(document.createElement("a"), { href: s.key.help, target: "_blank", rel: "noopener", textContent: "How to get one ↗" });
    const blurb = document.createElement("small");
    blurb.textContent = s.blurb;
    row.append(name, input, blurb, help);
    return row;
  }));
  el.keysDialog.showModal();
  el.keysFields.querySelector(`input[name="${focusId}"]`)?.focus();
}

$("keys-open").addEventListener("click", () => openKeys());

el.keysDialog.addEventListener("close", () => {
  if (el.keysDialog.returnValue !== "save") return;
  for (const input of el.keysFields.querySelectorAll("input")) keys.set(input.name, input.value.trim());
  const c = state.config;
  if (pendingSource && sourceReady(SOURCE_BY_ID[pendingSource]) && !c.sources.includes(pendingSource)) c.sources.push(pendingSource);
  c.sources = c.sources.filter((id) => sourceReady(SOURCE_BY_ID[id]));
  if (c.sources.length) saveConfig(c);
  renderSetup();
});

// ---------- Stats for nerds ----------
const nerdDialog = $("nerd-dialog");
const nerdBody = $("nerd-body");

function node(tag, className, text) {
  const n = document.createElement(tag);
  if (className) n.className = className;
  if (text != null) n.textContent = text;
  return n;
}

function rows(pairs) {
  const dl = node("dl", "nerd-grid");
  for (const [k, v] of pairs) dl.append(node("dt", "", k), node("dd", "", v));
  return dl;
}

function renderNerd() {
  const parts = [];
  const resets = nextMonthStart().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  for (const s of SOURCES.filter((src) => src.metered)) {
    const used = usage.used(s.id), cap = meterCap(s), left = meterLeft(s);
    parts.push(node("h3", "nerd-head", `${s.name} — ${s.metered.unit}`));
    const meter = node("div", "meter nerd-meter");
    const fill = node("div", "meter-fill");
    fill.style.width = `${Math.min(100, (used / cap) * 100)}%`;
    meter.append(fill);
    const capInput = Object.assign(document.createElement("input"), {
      type: "number", name: `cap-${s.id}`, min: 0, max: 100000, step: 1, value: cap, required: true,
    });
    const capRow = node("label", "nerd-cap", "Monthly cap ");
    capRow.append(capInput, node("small", "", `Google's free tier: ${fmt(s.metered.freeTier)}/month`));
    parts.push(
      rows([
        ["Used this month", `${fmt(used)} / ${fmt(cap)}`],
        ["Remaining", fmt(left)],
        ["Resets", resets],
        ["Key", keys.get(s.id) ? "set" : "not set"],
      ]),
      meter, capRow,
      node("p", "hint", "Counted in this browser only, one per panorama shown. Google Cloud Console → Metrics has the billed count."),
    );
  }
  const st = stats.get();
  parts.push(node("h3", "nerd-head", "Your record"));
  parts.push(rows([
    ["Expeditions", fmt(st.games)],
    ["Plates played", fmt(st.plates)],
    ["Plates guessed", fmt(st.guessed)],
    ["Avg points / plate", st.plates ? fmt(st.points / st.plates) : "—"],
    ["Avg miss", st.guessed ? distanceParts(st.km / st.guessed).join(" ") : "—"],
    ["Bullseyes (≥ 4 990)", fmt(st.bullseyes)],
  ]));
  const bySource = Object.entries(st.bySource);
  if (bySource.length) {
    parts.push(node("h3", "nerd-head", "By source"));
    parts.push(rows(bySource.map(([id, b]) => [SOURCE_BY_ID[id]?.name || id, `${fmt(b.plates)} plate${b.plates === 1 ? "" : "s"} · avg ${fmt(b.points / b.plates)}`])));
  }
  nerdBody.replaceChildren(...parts);
}

$("nerd-open").addEventListener("click", () => {
  renderNerd();
  nerdDialog.showModal();
});

nerdDialog.addEventListener("close", () => {
  if (nerdDialog.returnValue !== "save") return;
  for (const input of nerdBody.querySelectorAll("input[name^='cap-']")) {
    usage.setCap(input.name.slice(4), Math.max(0, Math.round(Number(input.value) || 0)));
  }
});

// ---------- Location lookup ----------
async function findLocation() {
  const { sources, region } = state.config;
  const candidates = shuffle(sources).filter((id) => !state.failed.has(id));
  for (const id of candidates) {
    const source = SOURCE_BY_ID[id];
    const key = keys.get(id);
    const used = (locId) => state.used.has(`${id}:${locId}`);
    if (source.metered && meterLeft(source) <= 0) {
      state.failed.set(id, capMessage(source));
      continue;
    }
    try {
      await source.prepare?.({ key });
    } catch (e) {
      state.failed.set(id, e.message);
      continue;
    }
    for (let attempt = 0; attempt < ATTEMPTS_PER_SOURCE; attempt++) {
      let loc;
      try {
        loc = await source.find({ ...randomPoint(region), used, key });
      } catch (e) {
        if (e.fatal) { state.failed.set(id, e.message); break; }
        // Commons rate-limits bursts; pause before the next attempt.
        if (e.status === 429) await new Promise((r) => setTimeout(r, 2000));
        continue;
      }
      if (loc && !used(loc.id)) {
        state.used.add(`${id}:${loc.id}`);
        return { ...loc, source: id };
      }
    }
  }
  const reasons = [...state.failed.entries()].map(([id, msg]) => `${SOURCE_BY_ID[id].name}: ${msg}`);
  throw new Error(reasons.length ? reasons.join(" · ") : "No imagery found nearby. Try another area or source.");
}

function capMessage(source) {
  return `monthly cap of ${fmt(meterCap(source))} ${source.metered.unit} reached (raise it in Stats for nerds)`;
}

function prefetch() {
  state.next = findLocation().catch(() => null);
}

// ---------- Viewer ----------
function destroyView() {
  state.view?.destroy();
  state.view = null;
  el.viewHost.replaceChildren();
}

function zoom(f) { state.view?.zoom?.(f); }
function resetView() { state.view?.reset?.(); }
el.zoomIn.addEventListener("click", () => zoom(1.5));
el.zoomOut.addEventListener("click", () => zoom(1 / 1.5));
el.zoomReset.addEventListener("click", resetView);

// ---------- Maps ----------
const guessMap = makeMap("guess-map");
let guessMarker = null;
guessMap.on("click", (e) => {
  if (state.busy || state.screen !== "game") return;
  state.guess = e.latlng.wrap();
  if (guessMarker) guessMarker.setLatLng(e.latlng);
  else guessMarker = L.marker(e.latlng, { icon: pinIcon("pin-guess") }).addTo(guessMap);
  el.guessBtn.disabled = false;
  el.guessBtn.textContent = "Guess";
  el.card.classList.add("has-pin");
});
// Leaflet needs a size refresh whenever the card animates open or closed.
el.card.addEventListener("transitionend", (e) => {
  if (e.propertyName === "height" || e.propertyName === "width") guessMap.invalidateSize();
});
el.pinBtn.addEventListener("click", () => {
  el.card.classList.toggle("pinned");
  setTimeout(() => guessMap.invalidateSize(), 320);
});

const resultMap = makeMap("result-map");
const resultLayer = L.layerGroup().addTo(resultMap);
const finalMap = makeMap("final-map");
const finalLayer = L.layerGroup().addTo(finalMap);

// ---------- Timer ----------
function startTimer() {
  stopTimer();
  const limit = state.config.timeLimit;
  el.timerCell.hidden = !limit;
  el.timerCell.classList.remove("urgent");
  if (!limit) return;
  state.deadline = performance.now() + limit * 1000;
  const tick = () => {
    const left = Math.max(0, Math.ceil((state.deadline - performance.now()) / 1000));
    el.timer.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
    el.timerCell.classList.toggle("urgent", left <= 10);
    if (left === 0) submitGuess();
  };
  tick();
  state.timerId = setInterval(tick, 250);
}

function stopTimer() {
  clearInterval(state.timerId);
  state.timerId = 0;
}

// ---------- Game flow ----------
function startGame() {
  state.config = readSetup();
  if (!state.config.sources.length) return;
  saveConfig(state.config);
  Object.assign(state, { round: 0, rounds: [], next: null });
  state.used.clear();
  state.failed.clear();
  stats.recordGame();
  el.total.textContent = "0";
  el.roundTotal.textContent = state.config.rounds;
  startRound();
}

function startRound() {
  state.round++;
  state.guess = null;
  el.roundNum.textContent = state.round;
  el.guessBtn.disabled = true;
  el.guessBtn.textContent = "Place a pin on the map";
  el.card.classList.remove("has-pin");
  if (guessMarker) { guessMarker.remove(); guessMarker = null; }
  show("game");
  const [center, z] = REGIONS[state.config.region].view;
  guessMap.invalidateSize();
  guessMap.setView(center, z, { animate: false });
  loadRound();
}

async function loadRound() {
  const token = ++state.loadToken;
  state.busy = true;
  state.current = null;
  stopTimer();
  destroyView();
  el.loading.classList.remove("hidden", "error");
  el.loadingText.textContent = state.round === 1 ? "Scouting a location…" : "Travelling…";

  let loc = state.next ? await state.next : null;
  state.next = null;
  if (loc && state.failed.has(loc.source)) loc = null;
  try {
    if (!loc) loc = await findLocation();
  } catch (e) {
    if (token !== state.loadToken) return;
    el.loading.classList.add("error");
    el.loadingText.textContent = `${e.message} — click to retry, or Esc for setup.`;
    return;
  }
  if (token !== state.loadToken) return;

  const source = SOURCE_BY_ID[loc.source];
  if (source.metered && meterLeft(source) <= 0) {
    state.failed.set(source.id, capMessage(source));
    loadRound();
    return;
  }
  const { movement } = state.config;
  const host = document.createElement("div");
  host.className = "view";
  el.viewHost.append(host);
  const fail = (message) => {
    state.failed.set(source.id, message);
    if (token === state.loadToken && state.screen === "game") loadRound();
  };
  try {
    state.view = source.render(host, loc, { movement, key: keys.get(source.id), fail });
  } catch (e) {
    state.failed.set(source.id, e.message);
    loadRound();
    return;
  }
  state.current = loc;
  el.viewer.classList.toggle("locked", movement === "nmpz");
  el.zoomIn.hidden = el.zoomOut.hidden = !state.view.zoom;
  el.zoomReset.hidden = !state.view.reset;
  if (source.metered) usage.add(source.id);
  // Credits can name places ("from Honolulu, USA"), so they wait for the result screen.
  el.credit.textContent = source.metered
    ? `${source.name} · ${fmt(meterLeft(source))} ${source.metered.unit} left this month`
    : source.name;
  el.loading.classList.add("hidden");
  state.busy = false;
  startTimer();
  if (state.round < state.config.rounds) prefetch();
}

el.loading.addEventListener("click", () => {
  if (el.loading.classList.contains("error")) {
    state.failed.clear();
    loadRound();
  }
});

function skip() {
  if (state.busy || state.screen !== "game") return;
  loadRound();
}
$("skip").addEventListener("click", skip);

function submitGuess() {
  if (state.busy || state.screen !== "game" || !state.current) return;
  stopTimer();
  const loc = state.current;
  const km = state.guess ? haversineKm(state.guess, { lat: loc.lat, lng: loc.lng }) : null;
  const r = { loc, guess: state.guess, km, points: km == null ? 0 : scoreFor(km, state.config.region) };
  state.rounds.push(r);
  stats.recordPlate(loc.source, r.points, km);
  state.current = null;
  destroyView();
  el.total.textContent = fmt(state.rounds.reduce((a, b) => a + b.points, 0));
  showResult(r);
}
el.guessBtn.addEventListener("click", submitGuess);

function verdict(points, km) {
  if (km == null) return "The clock ran out before you planted a pin.";
  if (points >= 4990) return "Bullseye. You stood where the camera stood.";
  if (points >= 4500) return "Uncanny. You could hear the traffic.";
  if (points >= 3500) return "Right neighbourhood of the world.";
  if (points >= 2000) return "Right continent, wrong postcard.";
  if (points >= 700) return "A long walk, but you'd get there.";
  return "Somewhere else entirely.";
}

function countUp(node, to, decimals = 0, ms = 900) {
  const t0 = performance.now();
  const step = (t) => {
    const p = Math.min(1, (t - t0) / ms), eased = 1 - (1 - p) ** 3;
    node.textContent = decimals ? (to * eased).toFixed(decimals) : fmt(to * eased);
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function showResult(r) {
  show("result");
  const source = SOURCE_BY_ID[r.loc.source];
  el.rKicker.textContent = `Plate ${state.round} of ${state.config.rounds}`;
  if (r.km == null) {
    el.rDist.textContent = "—";
    el.rUnit.textContent = "";
  } else {
    const unit = distanceParts(r.km)[1];
    el.rUnit.textContent = unit;
    countUp(el.rDist, unit === "m" ? r.km * 1000 : r.km, unit === "km" && r.km < 10 ? 1 : 0);
  }
  el.rSub.textContent = verdict(r.points, r.km);
  countUp(el.rPoints, r.points);
  el.rMeter.style.width = "0";
  requestAnimationFrame(() => requestAnimationFrame(() => { el.rMeter.style.width = `${(r.points / MAX_POINTS) * 100}%`; }));
  el.rThumb.hidden = !r.loc.thumb;
  if (r.loc.thumb) el.rThumb.src = r.loc.thumb;
  el.rSource.textContent = `${source.name} · ${r.loc.credit}`;
  el.rTitle.textContent = r.loc.title;
  el.rLink.href = r.loc.link;
  el.rLink.textContent = `${source.linkLabel} ↗`;
  el.nextBtn.textContent = state.round >= state.config.rounds ? "See the full survey →" : "Next plate →";

  resultLayer.clearLayers();
  resultMap.invalidateSize();
  fit(resultMap, drawPair(resultLayer, r));
}

function nextStep() {
  if (state.screen !== "result") return;
  if (state.round >= state.config.rounds) showFinal();
  else startRound();
}
el.nextBtn.addEventListener("click", nextStep);

function rank(fraction) {
  if (fraction >= 0.96) return "Cartographer emeritus.";
  if (fraction >= 0.8) return "Seasoned surveyor.";
  if (fraction >= 0.56) return "Reliable field hand.";
  if (fraction >= 0.32) return "Promising apprentice.";
  return "Every expert started lost.";
}

function showFinal() {
  show("final");
  const c = state.config;
  const total = state.rounds.reduce((a, b) => a + b.points, 0);
  const prev = best.get(c);
  if (total > prev) best.set(c, total);
  countUp(el.fScore, total, 0, 1300);
  el.fRank.textContent = rank(total / (c.rounds * MAX_POINTS)) + (total > prev && prev ? " New best for this setup." : "");
  el.fList.replaceChildren(...state.rounds.map((r) => {
    const li = document.createElement("li");
    const title = Object.assign(document.createElement("span"), { className: "fl-title", textContent: r.loc.title });
    const pts = Object.assign(document.createElement("span"), { className: "fl-pts", textContent: fmt(r.points) });
    const dist = Object.assign(document.createElement("span"), {
      className: "fl-dist",
      textContent: `${SOURCE_BY_ID[r.loc.source].name} · ${r.km == null ? "no guess" : distanceParts(r.km).join(" ") + " off"}`,
    });
    li.append(title, pts, dist);
    return li;
  }));
  finalLayer.clearLayers();
  finalMap.invalidateSize();
  fit(finalMap, state.rounds.flatMap((r, i) => drawPair(finalLayer, r, i + 1)));
}

function toSetup() {
  stopTimer();
  state.loadToken++;
  destroyView();
  renderSetup();
  show("menu");
}

$("again-btn").addEventListener("click", startGame);
$("menu-btn").addEventListener("click", toSetup);

// ---------- Keyboard ----------
document.addEventListener("keydown", (e) => {
  if (e.target.closest?.("input, textarea, dialog")) return;
  const k = e.key;
  if (state.screen === "game") {
    if ((k === " " || k === "Enter") && state.guess) { e.preventDefault(); submitGuess(); }
    else if (k === "+" || k === "=") zoom(1.5);
    else if (k === "-" || k === "_") zoom(1 / 1.5);
    else if (k === "0") resetView();
    else if (k === "s" || k === "S") skip();
    else if (k === "m" || k === "M") el.pinBtn.click();
    else if (k === "Escape" && el.loading.classList.contains("error")) toSetup();
  } else if (state.screen === "result" && (k === " " || k === "Enter")) {
    e.preventDefault();
    nextStep();
  }
});

renderSetup();
