import { SourceError, fetchJson, loadCss, loadScript, pick } from "../util.js";

const MJS = "https://unpkg.com/mapillary-js@4.1.2/dist/mapillary";
const FIELDS = "id,computed_geometry,geometry,is_pano,thumb_1024_url,captured_at,creator,sequence";

export default {
  id: "mapillary",
  name: "Mapillary",
  blurb: "Crowd-sourced street-level imagery (CC-BY-SA) with worldwide coverage. Needs a free client token.",
  linkLabel: "View on Mapillary",
  key: {
    label: "Client token (MLY|…)",
    help: "https://www.mapillary.com/dashboard/developers",
  },

  async prepare() {
    loadCss(`${MJS}.css`);
    await loadScript(`${MJS}.js`);
  },

  async find({ lat, lng, used, key }) {
    const d = 0.03;
    const q = new URLSearchParams({
      access_token: key, fields: FIELDS, limit: "100",
      bbox: [lng - d, lat - d, lng + d, lat + d].map((v) => v.toFixed(5)).join(","),
    });
    let data;
    try {
      ({ data = [] } = await fetchJson(`https://graph.mapillary.com/images?${q}`));
    } catch (e) {
      // Graph API answers a bad token with 400 (OAuthException), not 401.
      if ([400, 401, 403].includes(e.status)) throw new SourceError("Mapillary rejected the token.");
      throw e;
    }
    // One image per sequence: neighbouring frames are near-duplicates.
    const ok = data.filter((i) => (i.computed_geometry || i.geometry) && !used(i.sequence || i.id));
    if (!ok.length) return null;
    const panos = ok.filter((i) => i.is_pano);
    const img = pick(panos.length && Math.random() < 0.7 ? panos : ok);
    const [plng, plat] = (img.computed_geometry || img.geometry).coordinates;
    const who = img.creator?.username || "Mapillary contributor";
    const date = img.captured_at ? new Date(img.captured_at).toISOString().slice(0, 10) : "";
    return {
      id: img.sequence || img.id, imageId: img.id, lat: plat, lng: plng,
      title: `${img.is_pano ? "360° panorama" : "Street photo"} by ${who}${date ? `, ${date}` : ""}`,
      credit: `${who} · CC-BY-SA`,
      link: `https://www.mapillary.com/app/?pKey=${img.id}`,
      thumb: img.thumb_1024_url || null,
    };
  },

  render(host, loc, { movement, key }) {
    const move = movement === "move";
    const viewer = new window.mapillary.Viewer({
      accessToken: key, container: host, imageId: loc.imageId,
      component: {
        cover: false, bearing: false, spatial: false, tag: false, popup: false, marker: false, slider: false,
        sequence: false, direction: move, zoom: false,
        keyboard: move ? true : { keyPlay: false, keySequenceNavigation: false, keySpatialNavigation: false },
      },
    });
    const locked = movement === "nmpz";
    return {
      zoom: locked ? null : async (f) => viewer.setZoom(Math.max(0, (await viewer.getZoom()) + (f > 1 ? 0.5 : -0.5))),
      reset: locked ? null : () => viewer.moveTo(loc.imageId).catch(() => {}),
      destroy: () => viewer.remove(),
    };
  },
};
