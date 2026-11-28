import { SEEDS } from "./seeds.js";
import { clamp, fmt, pick } from "./util.js";

export const MAX_POINTS = 5000;

// decayKm: score falls by a factor of e every decayKm, so smaller regions punish misses harder.
export const REGIONS = {
  world: { label: "World", decayKm: 1500, view: [[20, 10], 1] },
  europe: { label: "Europe", decayKm: 550, view: [[52, 14], 3] },
  americas: { label: "Americas", decayKm: 1100, view: [[12, -80], 2] },
  asia: { label: "Asia", decayKm: 1000, view: [[30, 95], 2] },
  africa: { label: "Africa", decayKm: 900, view: [[3, 20], 2] },
  oceania: { label: "Oceania", decayKm: 750, view: [[-22, 155], 3] },
};

export function randomPoint(region, jitterDeg = 0.4) {
  const pool = region === "world" ? SEEDS : SEEDS.filter((s) => s[2] === region);
  const [lat, lng] = pick(pool);
  return {
    lat: clamp(lat + (Math.random() - 0.5) * jitterDeg, -85, 85),
    lng: lng + (Math.random() - 0.5) * jitterDeg,
  };
}

export function haversineKm(a, b) {
  const R = 6371.0088, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function scoreFor(km, region) {
  if (km < 0.05) return MAX_POINTS;
  return Math.round(MAX_POINTS * Math.exp(-km / REGIONS[region].decayKm));
}

export function distanceParts(km) {
  if (km < 1) return [fmt(km * 1000), "m"];
  if (km < 10) return [km.toFixed(1), "km"];
  return [fmt(km), "km"];
}

// Shift a longitude so a line to ref takes the short way across the antimeridian.
export function nearLng(lng, ref) {
  while (lng - ref > 180) lng -= 360;
  while (ref - lng > 180) lng += 360;
  return lng;
}
