import { fetchJson, pick, preloadImage } from "../util.js";
import { mountPhoto } from "../viewers/photo.js";
import { loadSphere, mountSphere } from "../viewers/sphere.js";

const API = "https://api.panoramax.xyz/api/search";
const is360 = (f) => f.properties?.["pers:interior_orientation"]?.field_of_view === 360;

export default {
  id: "panoramax",
  name: "Panoramax",
  blurb: "Open-source street-level imagery (CC-BY-SA), many 360° panoramas. Free, no key. Densest in France and Europe.",
  linkLabel: "Open full image",

  prepare: loadSphere,

  async find({ lat, lng, used }) {
    const q = new URLSearchParams({ place_position: `${lng},${lat}`, place_distance: "0-15000", limit: "100" });
    const { features = [] } = await fetchJson(`${API}?${q}`);
    // One picture per sequence: neighbouring frames of a sequence are near-duplicates.
    const ok = features.filter((f) => f.geometry && f.assets?.sd && !used(f.collection));
    if (!ok.length) return null;
    const panos = ok.filter(is360);
    const f = pick(panos.length && Math.random() < 0.8 ? panos : ok);
    const sphere = is360(f);
    const src = sphere ? (f.assets.hd || f.assets.sd).href : f.assets.sd.href;
    await preloadImage(src, true);
    const [plng, plat] = f.geometry.coordinates;
    const producer = f.providers?.find((p) => p.roles?.includes("producer"))?.name || f.properties["geovisio:producer"] || "Unknown";
    const license = f.links?.find((l) => l.rel === "license")?.title?.match(/\(([^)]+)\)/)?.[1] || "CC-BY-SA-4.0";
    const date = (f.properties.datetime || "").slice(0, 10);
    return {
      id: f.collection, lat: plat, lng: plng, src, sphere,
      title: `${sphere ? "360° panorama" : "Street photo"} by ${producer}${date ? `, ${date}` : ""}`,
      credit: `${producer} · ${license}`,
      link: f.assets.hd?.href || src, thumb: f.assets.thumb?.href || null,
    };
  },

  render(host, loc, { movement }) {
    if (loc.sphere) return mountSphere(host, loc.src, { locked: movement === "nmpz" });
    return mountPhoto(host, loc.src, { zoomable: movement !== "nmpz" });
  },
};
