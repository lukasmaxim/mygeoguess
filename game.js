(() => {
  "use strict";

  const ROUNDS = 5;
  const MAX_POINTS = 5000;
  const API = "https://commons.wikimedia.org/w/api.php?";
  // Score decays by e every N km; smaller regions punish misses harder.
  const DECAY_KM = { world: 1500, europe: 550, americas: 1100, asia: 1000, africa: 900, oceania: 750 };
  const VIEWS = {
    world: [[20, 10], 1], europe: [[52, 14], 3], americas: [[12, -80], 2],
    asia: [[30, 95], 2], africa: [[3, 20], 2], oceania: [[-22, 155], 3],
  };
  const TILES = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
  const TILE_ATTR = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

  // Commons titles and categories: reject indoor, close-up and non-place shots; require an outdoor-place hint.
  const BAD = /\b(maps?|karte|carte|plan|logo|flag|coat of arms|wappen|diagram|chart|interiors?|inside|indoors?|museums?|exhibits?|exhibitions?|collections?|paintings?|portraits?|drawings?|sketch|engraving|postcards?|documents?|scan|inscriptions?|plaques?|graves?|tombs?|details?|close-?up|macro|insects?|birds?|flowers?|statues?|sculptures?|altar|organ|stained|ceiling|fresco|icons?|food|dishes|people|animals|speaking|speech|conferences?|rally|concerts?|players?|females?|males?|men|women|writers|politicians|actors|musicians|athletes|species|genus|plants?|fungi|events?|vehicles|trains?|locomotives?|aircraft|ships?|awards?|ceremony|ISS\d+|view of earth|astronaut)\b/i;
  const OUTDOOR = /\b(streets?|roads?|avenues?|highways?|lanes?|views?|landscapes?|villages?|towns?|cit(y|ies)scapes?|skylines?|rivers?|lakes?|beach(es)?|coast(s|lines?)?|mountains?|hills?|valleys?|bridges?|squares?|parks?|buildings|houses|exteriors?|neighbou?rhoods?|districts?|countryside|panoramas?|panoramio|aerial|mapillary|geograph|fields?|forests?|harbou?rs?|ports?)\b/i;
  const STREET_LEVEL = /\b(mapillary|geograph|panoramio|streets?|roads?|avenues?|lanes?)\b/i;

  const $ = (id) => document.getElementById(id);
  const el = {
    screens: document.querySelectorAll(".screen"),
    setup: $("setup"), best: $("best-score"), fieldNo: $("field-no"),
    viewer: $("viewer"), photo: $("photo"), loading: $("loading"), loadingText: $("loading-text"),
    roundNum: $("round-num"), total: $("total-score"), timerCell: $("timer-cell"), timer: $("timer"),
    credit: $("credit"), card: $("guess-card"), pinBtn: $("pin-map"), guessBtn: $("guess-btn"),
    rKicker: $("result-kicker"), rDist: $("result-distance"), rUnit: $("result-unit"), rSub: $("result-sub"),
    rMeter: $("meter-fill"), rPoints: $("result-points"), rThumb: $("result-thumb"),
    rTitle: $("result-title"), rLink: $("result-link"), nextBtn: $("next-btn"),
    fScore: $("final-score"), fRank: $("final-rank"), fList: $("final-list"),
  };

  const state = {
    region: "world", timeLimit: 0, round: 0, rounds: [], used: new Set(),
    current: null, next: null, guess: null, busy: false, screen: "menu",
    deadline: 0, timerId: 0, view: { s: 1, x: 0, y: 0 },
  };

  // ---------- Helpers ----------
  const fmt = (n) => Math.round(n).toLocaleString("en-US").replace(/,/g, " ");
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const stripHtml = (html) => new DOMParser().parseFromString(html || "", "text/html").body.textContent.trim();

  function haversineKm(a, b) {
    const R = 6371.0088, rad = Math.PI / 180;
    const dLat = (b.lat - a.lat) * rad, dLon = (b.lng - a.lng) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }

  function scoreFor(km) {
    if (km < 0.05) return MAX_POINTS;
    return Math.round(MAX_POINTS * Math.exp(-km / DECAY_KM[state.region]));
  }

  function distanceParts(km) {
    if (km < 1) return [fmt(km * 1000), "m"];
    if (km < 10) return [km.toFixed(1), "km"];
    return [fmt(km), "km"];
  }

  function show(name) {
    state.screen = name;
    el.screens.forEach((s) => s.classList.toggle("active", s.id === `screen-${name}`));
    document.body.classList.toggle("playing", name === "game");
  }

  function pinIcon(cls, html = "") {
    const size = cls === "pin-true" ? 26 : cls === "pin-num" ? 22 : 18;
    const anchor = cls === "pin-true" ? [13, 32] : [size / 2, size / 2];
    return L.divIcon({ className: "pin", html: `<div class="${cls}">${html}</div>`, iconSize: [size, size], iconAnchor: anchor });
  }

  function makeMap(id, interactive = true) {
    const map = L.map(id, {
      worldCopyJump: true, minZoom: 1, zoomSnap: 0.5, attributionControl: true,
      zoomControl: interactive, maxBoundsViscosity: 1, maxBounds: [[-90, -540], [90, 540]],
    });
    L.tileLayer(TILES, { attribution: TILE_ATTR, maxZoom: 19 }).addTo(map);
    return map;
  }

  // Shift a longitude so the drawn line takes the short way across the antimeridian.
  function nearLng(lng, ref) {
    while (lng - ref > 180) lng -= 360;
    while (ref - lng > 180) lng += 360;
    return lng;
  }

  // ---------- Photos ----------
  function acceptable(p) {
    const ii = p.imageinfo && p.imageinfo[0];
    const c = p.coordinates && p.coordinates[0];
    if (!ii || !c || ii.mime !== "image/jpeg" || ii.width < 1200) return false;
    const ratio = ii.width / ii.height;
    if (ratio < 1.25 || ratio > 2.4) return false;
    const text = `${p.title} | ${(ii.extmetadata?.Categories?.value || "").replace(/_/g, " ")}`;
    return !BAD.test(text) && OUTDOOR.test(text) && !state.used.has(p.pageid);
  }

  function weightedPick(list) {
    const weights = list.map((p) => (STREET_LEVEL.test(p.title) ? 4 : 1));
    let r = Math.random() * weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < list.length; i++) if ((r -= weights[i]) <= 0) return list[i];
    return list[list.length - 1];
  }

  function toPhoto(p) {
    const ii = p.imageinfo[0], meta = ii.extmetadata || {}, c = p.coordinates[0];
    const fallbackTitle = p.title.replace(/^File:/, "").replace(/\.[a-z]+$/i, "");
    return {
      id: p.pageid, lat: c.lat, lng: c.lon,
      src: ii.thumburl || ii.url,
      title: stripHtml(meta.ObjectName?.value) || fallbackTitle,
      artist: stripHtml(meta.Artist?.value) || "Unknown",
      license: stripHtml(meta.LicenseShortName?.value) || "",
      page: ii.descriptionurl,
    };
  }

  function preload(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve();
      img.onerror = reject;
      img.src = src;
    });
  }

  async function fetchPhoto() {
    const pool = state.region === "world" ? SEEDS : SEEDS.filter((s) => s[2] === state.region);
    for (let attempt = 0; attempt < 14; attempt++) {
      const [lat0, lon0] = pool[Math.floor(Math.random() * pool.length)];
      const lat = clamp(lat0 + (Math.random() - 0.5) * 0.4, -85, 85);
      const lon = lon0 + (Math.random() - 0.5) * 0.4;
      const params = new URLSearchParams({
        action: "query", format: "json", origin: "*",
        generator: "geosearch", ggscoord: `${lat.toFixed(4)}|${lon.toFixed(4)}`,
        ggsradius: "10000", ggslimit: "100", ggsnamespace: "6",
        prop: "imageinfo|coordinates", iiprop: "url|size|mime|extmetadata", iiurlwidth: "1600",
        iiextmetadatafilter: "Artist|LicenseShortName|ObjectName|Categories",
      });
      let pages;
      try {
        const res = await fetch(API + params);
        pages = Object.values((await res.json()).query?.pages || {});
      } catch {
        continue;
      }
      const good = pages.filter(acceptable);
      if (!good.length) continue;
      const photo = toPhoto(weightedPick(good));
      try { await preload(photo.src); } catch { continue; }
      state.used.add(photo.id);
      return photo;
    }
    throw new Error("no photo");
  }

  function prefetch() {
    state.next = fetchPhoto().catch(() => null);
  }

  // ---------- Viewer pan / zoom ----------
  function applyView() {
    const { s, x, y } = state.view;
    el.photo.style.transform = `translate(${x}px, ${y}px) scale(${s})`;
  }

  function clampView() {
    const v = state.view, w = el.viewer.clientWidth, h = el.viewer.clientHeight;
    v.s = clamp(v.s, 1, 8);
    const mx = ((v.s - 1) * w) / 2, my = ((v.s - 1) * h) / 2;
    v.x = clamp(v.x, -mx, mx);
    v.y = clamp(v.y, -my, my);
  }

  function zoomAt(factor, cx, cy) {
    const v = state.view, r = el.viewer.getBoundingClientRect();
    const px = (cx ?? r.left + r.width / 2) - (r.left + r.width / 2);
    const py = (cy ?? r.top + r.height / 2) - (r.top + r.height / 2);
    const s2 = clamp(v.s * factor, 1, 8), k = s2 / v.s;
    v.x = px - (px - v.x) * k;
    v.y = py - (py - v.y) * k;
    v.s = s2;
    clampView();
    applyView();
  }

  function resetView() {
    state.view = { s: 1, x: 0, y: 0 };
    applyView();
  }

  el.viewer.addEventListener("wheel", (e) => {
    e.preventDefault();
    zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY);
  }, { passive: false });

  let drag = null;
  el.viewer.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    drag = { x: e.clientX, y: e.clientY, vx: state.view.x, vy: state.view.y };
    el.viewer.setPointerCapture(e.pointerId);
    el.viewer.classList.add("dragging");
  });
  el.viewer.addEventListener("pointermove", (e) => {
    if (!drag) return;
    state.view.x = drag.vx + e.clientX - drag.x;
    state.view.y = drag.vy + e.clientY - drag.y;
    clampView();
    applyView();
  });
  const endDrag = () => { drag = null; el.viewer.classList.remove("dragging"); };
  el.viewer.addEventListener("pointerup", endDrag);
  el.viewer.addEventListener("pointercancel", endDrag);
  el.viewer.addEventListener("dblclick", (e) => zoomAt(2, e.clientX, e.clientY));

  $("zoom-in").addEventListener("click", () => zoomAt(1.5));
  $("zoom-out").addEventListener("click", () => zoomAt(1 / 1.5));
  $("zoom-reset").addEventListener("click", resetView);

  // ---------- Maps ----------
  const guessMap = makeMap("guess-map");
  let guessMarker = null;
  guessMap.on("click", (e) => {
    if (state.busy || state.screen !== "game") return;
    const ll = e.latlng.wrap();
    state.guess = ll;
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

  function drawPair(layer, r, numbered) {
    const truth = L.latLng(r.photo.lat, r.photo.lng);
    const pts = [truth];
    const icon = numbered ? pinIcon("pin-num", String(numbered)) : pinIcon("pin-true");
    L.marker(truth, { icon, zIndexOffset: 100 }).addTo(layer);
    if (r.guess) {
      const g = L.latLng(r.guess.lat, nearLng(r.guess.lng, truth.lng));
      L.marker(g, { icon: pinIcon("pin-guess") }).addTo(layer);
      L.polyline([g, truth], { color: "#1b2624", weight: 3, className: "result-line" }).addTo(layer);
      pts.push(g);
    }
    return pts;
  }

  function fit(map, pts) {
    if (pts.length === 1) map.setView(pts[0], 6, { animate: false });
    else map.fitBounds(L.latLngBounds(pts), { padding: [70, 70], maxZoom: 14, animate: false });
  }

  // ---------- Timer ----------
  function startTimer() {
    stopTimer();
    el.timerCell.hidden = !state.timeLimit;
    el.timerCell.classList.remove("urgent");
    if (!state.timeLimit) return;
    state.deadline = performance.now() + state.timeLimit * 1000;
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
    const data = new FormData(el.setup);
    state.region = data.get("region");
    state.timeLimit = Number(data.get("time"));
    state.round = 0;
    state.rounds = [];
    state.used.clear();
    state.next = null;
    const games = Number(localStorage.getItem("plotted.games") || 0) + 1;
    localStorage.setItem("plotted.games", games);
    el.total.textContent = "0";
    show("game");
    guessMap.invalidateSize();
    startRound();
  }

  async function loadPhoto() {
    state.busy = true;
    stopTimer();
    el.photo.classList.remove("shown");
    el.loading.classList.remove("hidden", "error");
    el.loadingText.textContent = state.round === 1 ? "Scouting a location…" : "Travelling…";
    let photo = state.next ? await state.next : null;
    state.next = null;
    try {
      if (!photo) photo = await fetchPhoto();
    } catch {
      el.loading.classList.add("error");
      el.loadingText.textContent = "Could not reach Wikimedia Commons. Click to retry.";
      return;
    }
    state.current = photo;
    el.photo.src = photo.src;
    el.credit.textContent = `Photo: ${photo.artist}${photo.license ? " · " + photo.license : ""} · Wikimedia Commons`;
    resetView();
    el.photo.classList.add("shown");
    el.loading.classList.add("hidden");
    state.busy = false;
    startTimer();
    if (state.round < ROUNDS) prefetch();
  }

  function startRound() {
    state.round++;
    state.guess = null;
    el.roundNum.textContent = state.round;
    el.guessBtn.disabled = true;
    el.guessBtn.textContent = "Place a pin on the map";
    el.card.classList.remove("has-pin");
    if (guessMarker) { guessMarker.remove(); guessMarker = null; }
    const [center, zoom] = VIEWS[state.region];
    guessMap.setView(center, zoom);
    show("game");
    guessMap.invalidateSize();
    loadPhoto();
  }

  el.loading.addEventListener("click", () => {
    if (el.loading.classList.contains("error")) loadPhoto();
  });

  function skipPhoto() {
    if (state.busy || state.screen !== "game") return;
    loadPhoto();
  }
  $("skip").addEventListener("click", skipPhoto);

  function submitGuess() {
    if (state.busy || state.screen !== "game" || !state.current) return;
    stopTimer();
    const photo = state.current;
    const truth = L.latLng(photo.lat, photo.lng);
    const km = state.guess ? haversineKm(state.guess, truth) : null;
    const points = km == null ? 0 : scoreFor(km);
    const r = { photo, guess: state.guess, km, points };
    state.rounds.push(r);
    state.current = null;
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
      const p = Math.min(1, (t - t0) / ms), e = 1 - (1 - p) ** 3;
      node.textContent = decimals ? (to * e).toFixed(decimals) : fmt(to * e);
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function showResult(r) {
    show("result");
    el.rKicker.textContent = `Plate ${state.round} of ${ROUNDS}`;
    if (r.km == null) {
      el.rDist.textContent = "—";
      el.rUnit.textContent = "";
    } else {
      const [, unit] = distanceParts(r.km);
      el.rUnit.textContent = unit;
      const value = unit === "m" ? r.km * 1000 : r.km;
      countUp(el.rDist, value, unit === "km" && r.km < 10 ? 1 : 0);
    }
    el.rSub.textContent = verdict(r.points, r.km);
    countUp(el.rPoints, r.points);
    el.rMeter.style.width = "0";
    requestAnimationFrame(() => requestAnimationFrame(() => { el.rMeter.style.width = `${(r.points / MAX_POINTS) * 100}%`; }));
    el.rThumb.src = r.photo.src;
    el.rTitle.textContent = r.photo.title;
    el.rLink.href = r.photo.page;
    el.nextBtn.textContent = state.round >= ROUNDS ? "See the full survey →" : "Next plate →";

    resultLayer.clearLayers();
    resultMap.invalidateSize();
    fit(resultMap, drawPair(resultLayer, r));
  }

  function nextStep() {
    if (state.screen !== "result") return;
    if (state.round >= ROUNDS) showFinal();
    else startRound();
  }
  el.nextBtn.addEventListener("click", nextStep);

  function rank(total) {
    if (total >= 24000) return "Cartographer emeritus.";
    if (total >= 20000) return "Seasoned surveyor.";
    if (total >= 14000) return "Reliable field hand.";
    if (total >= 8000) return "Promising apprentice.";
    return "Every expert started lost.";
  }

  function showFinal() {
    show("final");
    const total = state.rounds.reduce((a, b) => a + b.points, 0);
    const best = Number(localStorage.getItem("plotted.best") || 0);
    const isBest = total > best;
    if (isBest) localStorage.setItem("plotted.best", total);
    countUp(el.fScore, total, 0, 1300);
    el.fRank.textContent = rank(total) + (isBest && best ? " New personal best." : "");
    el.fList.replaceChildren(...state.rounds.map((r) => {
      const li = document.createElement("li");
      const title = document.createElement("span");
      title.className = "fl-title";
      title.textContent = r.photo.title;
      const pts = document.createElement("span");
      pts.className = "fl-pts";
      pts.textContent = fmt(r.points);
      const dist = document.createElement("span");
      dist.className = "fl-dist";
      dist.textContent = r.km == null ? "no guess" : distanceParts(r.km).join(" ") + " off";
      li.append(title, pts, dist);
      return li;
    }));

    finalLayer.clearLayers();
    finalMap.invalidateSize();
    const pts = state.rounds.flatMap((r, i) => drawPair(finalLayer, r, i + 1));
    fit(finalMap, pts);
    renderMenuStats();
  }

  function renderMenuStats() {
    const best = Number(localStorage.getItem("plotted.best") || 0);
    el.best.textContent = best ? fmt(best) : "—";
    el.fieldNo.textContent = String(Number(localStorage.getItem("plotted.games") || 0) + 1).padStart(3, "0");
  }

  el.setup.addEventListener("submit", (e) => { e.preventDefault(); startGame(); });
  $("again-btn").addEventListener("click", startGame);
  $("menu-btn").addEventListener("click", () => { renderMenuStats(); show("menu"); });

  // ---------- Keyboard ----------
  document.addEventListener("keydown", (e) => {
    if (e.target.closest && e.target.closest("input, textarea")) return;
    const k = e.key;
    if (state.screen === "game") {
      if ((k === " " || k === "Enter") && state.guess) { e.preventDefault(); submitGuess(); }
      else if (k === "+" || k === "=") zoomAt(1.5);
      else if (k === "-" || k === "_") zoomAt(1 / 1.5);
      else if (k === "0") resetView();
      else if (k === "s" || k === "S") skipPhoto();
      else if (k === "m" || k === "M") el.pinBtn.click();
    } else if (state.screen === "result" && (k === " " || k === "Enter")) {
      e.preventDefault();
      nextStep();
    }
  });

  window.addEventListener("resize", () => { clampView(); applyView(); });
  renderMenuStats();
})();
