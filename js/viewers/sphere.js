import { clamp, loadCss, loadScript } from "../util.js";

const BASE = "https://cdn.jsdelivr.net/npm/pannellum@2.5.6/build/pannellum";

export async function loadSphere() {
  loadCss(`${BASE}.css`);
  await loadScript(`${BASE}.js`);
}

// 360° equirectangular panorama (Pannellum). locked = NMPZ: one fixed view.
export function mountSphere(host, src, { locked }) {
  const yaw = Math.random() * 360 - 180;
  const viewer = window.pannellum.viewer(host, {
    type: "equirectangular", panorama: src, autoLoad: true, crossOrigin: "anonymous",
    yaw, pitch: 0, hfov: 105, minHfov: 30, maxHfov: 120,
    showControls: false, compass: false,
    draggable: !locked, mouseZoom: !locked, keyboardZoom: !locked, disableKeyboardCtrl: locked,
  });
  return {
    zoom: locked ? null : (f) => viewer.setHfov(clamp(viewer.getHfov() / f, 30, 120), false),
    reset: locked ? null : () => viewer.lookAt(0, yaw, 105, false),
    destroy: () => viewer.destroy(),
  };
}
