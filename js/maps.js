import { nearLng } from "./geo.js";

const TILES = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const TILE_ATTR = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

export function makeMap(id) {
  const map = L.map(id, {
    worldCopyJump: true, minZoom: 1, zoomSnap: 0.5,
    maxBoundsViscosity: 1, maxBounds: [[-90, -540], [90, 540]],
  });
  L.tileLayer(TILES, { attribution: TILE_ATTR, maxZoom: 19 }).addTo(map);
  return map;
}

export function pinIcon(cls, html = "") {
  const size = cls === "pin-true" ? 26 : cls === "pin-num" ? 22 : 18;
  const anchor = cls === "pin-true" ? [13, 32] : [size / 2, size / 2];
  return L.divIcon({ className: "pin", html: `<div class="${cls}">${html}</div>`, iconSize: [size, size], iconAnchor: anchor });
}

// Draws the true location, the guess (if any) and a dashed line between them. Returns the points drawn.
export function drawPair(layer, round, number) {
  const truth = L.latLng(round.loc.lat, round.loc.lng);
  const icon = number ? pinIcon("pin-num", String(number)) : pinIcon("pin-true");
  L.marker(truth, { icon, zIndexOffset: 100 }).addTo(layer);
  if (!round.guess) return [truth];
  const g = L.latLng(round.guess.lat, nearLng(round.guess.lng, truth.lng));
  L.marker(g, { icon: pinIcon("pin-guess") }).addTo(layer);
  L.polyline([g, truth], { color: "#1b2624", weight: 3, className: "result-line" }).addTo(layer);
  return [truth, g];
}

export function fit(map, pts) {
  if (pts.length === 1) map.setView(pts[0], 6, { animate: false });
  else map.fitBounds(L.latLngBounds(pts), { padding: [70, 70], maxZoom: 14, animate: false });
}
