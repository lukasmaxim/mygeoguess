import { SourceError, loadScript } from "../util.js";

let loadedKey = null;
let authFailed = false;
let onAuthFail = null;
let service = null;
// One panorama object for the whole session: Google bills Dynamic Street View per
// StreetViewPanorama instantiation, and setPano() on an existing one is not a new load.
let panoEl = null;
let pano = null;

export default {
  id: "google",
  name: "Google Street View",
  blurb: "Google's 360° street imagery. Best coverage. Needs a Maps JavaScript API key with billing (5 000 free loads/month).",
  linkLabel: "Open in Google Maps",
  // Google Cloud offers no per-month cap for Dynamic Street View, so the app enforces one.
  metered: { unit: "Street View loads", defaultCap: 4500, freeTier: 5000 },
  key: {
    label: "Maps JavaScript API key",
    help: "https://developers.google.com/maps/documentation/javascript/get-api-key",
  },

  async prepare({ key }) {
    if (loadedKey && loadedKey !== key) throw new SourceError("Reload the page to use the new Google key.");
    if (authFailed) throw new SourceError("Google rejected the API key.");
    if (!loadedKey) {
      // Google validates the key lazily: metadata lookups succeed, then the panorama fails to draw.
      window.gm_authFailure = () => {
        authFailed = true;
        onAuthFail?.("Google rejected the API key.");
      };
      const ready = new Promise((resolve) => { window.__plottedGoogleReady = resolve; });
      await loadScript(`https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&v=weekly&loading=async&callback=__plottedGoogleReady`);
      await ready;
      loadedKey = key;
    }
    await google.maps.importLibrary("streetView");
    service ||= new google.maps.StreetViewService();
  },

  async find({ lat, lng, used }) {
    if (authFailed) throw new SourceError("Google rejected the API key.");
    const { StreetViewSource, StreetViewPreference } = google.maps;
    const request = { location: { lat, lng }, radius: 20000, preference: StreetViewPreference.NEAREST };
    // Official Google imagery only; user-uploaded photospheres are often indoors or mislocated.
    if (StreetViewSource.GOOGLE) request.sources = [StreetViewSource.GOOGLE];
    else request.source = StreetViewSource.OUTDOOR;
    let data;
    try {
      ({ data } = await service.getPanorama(request));
    } catch (e) {
      if (/REQUEST_DENIED/.test(e?.code || e?.message)) throw new SourceError("Google rejected the API key.");
      return null;
    }
    const where = data.location;
    if (!where?.pano || used(where.pano)) return null;
    const p = where.latLng;
    return {
      id: where.pano, lat: p.lat(), lng: p.lng(), pano: where.pano,
      title: where.description || "Google Street View",
      credit: data.copyright || "© Google",
      link: `https://www.google.com/maps/@?api=1&map_action=pano&pano=${encodeURIComponent(where.pano)}`,
      thumb: null,
    };
  },

  render(host, loc, { movement, fail }) {
    if (authFailed) throw new SourceError("Google rejected the API key.");
    onAuthFail = fail;
    const move = movement === "move";
    const pov = { heading: Math.random() * 360, pitch: 0 };
    const options = {
      pano: loc.pano, pov, zoom: 0, visible: true,
      addressControl: false, showRoadLabels: false, fullscreenControl: false, enableCloseButton: false,
      motionTracking: false, motionTrackingControl: false, panControl: false, zoomControl: false,
      linksControl: move, clickToGo: move, keyboardShortcuts: move, disableDoubleClickZoom: !move,
      scrollwheel: movement !== "nmpz",
    };
    if (!pano) {
      panoEl = document.createElement("div");
      panoEl.className = "fill";
      host.append(panoEl);
      pano = new google.maps.StreetViewPanorama(panoEl, options);
    } else {
      host.append(panoEl);
      pano.setOptions(options);
    }
    const locked = movement === "nmpz";
    return {
      zoom: locked ? null : (f) => pano.setZoom(Math.max(0, pano.getZoom() + (f > 1 ? 0.6 : -0.6))),
      reset: locked ? null : () => { pano.setPano(loc.pano); pano.setPov(pov); pano.setZoom(0); },
      destroy: () => panoEl.remove(),
    };
  },
};
