import { clamp } from "../util.js";

// Flat photo with optional wheel/drag/double-click zoom. Returns the common view handle.
export function mountPhoto(host, src, { zoomable }) {
  const img = new Image();
  img.className = "photo";
  img.alt = "A photograph from somewhere on Earth";
  img.draggable = false;
  img.src = src;
  host.classList.add("photo-host");
  host.append(img);

  const v = { s: 1, x: 0, y: 0 };
  const apply = () => { img.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.s})`; };
  const clampView = () => {
    v.s = clamp(v.s, 1, 8);
    const mx = ((v.s - 1) * host.clientWidth) / 2, my = ((v.s - 1) * host.clientHeight) / 2;
    v.x = clamp(v.x, -mx, mx);
    v.y = clamp(v.y, -my, my);
  };
  const zoomAt = (factor, cx, cy) => {
    const r = host.getBoundingClientRect();
    const px = (cx ?? r.left + r.width / 2) - (r.left + r.width / 2);
    const py = (cy ?? r.top + r.height / 2) - (r.top + r.height / 2);
    const s2 = clamp(v.s * factor, 1, 8), k = s2 / v.s;
    v.x = px - (px - v.x) * k;
    v.y = py - (py - v.y) * k;
    v.s = s2;
    clampView();
    apply();
  };
  const onResize = () => { clampView(); apply(); };
  window.addEventListener("resize", onResize);

  if (zoomable) {
    host.classList.add("zoomable");
    host.addEventListener("wheel", (e) => {
      e.preventDefault();
      zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY);
    }, { passive: false });
    let drag = null;
    host.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      drag = { x: e.clientX, y: e.clientY, vx: v.x, vy: v.y };
      host.setPointerCapture(e.pointerId);
      host.classList.add("dragging");
    });
    host.addEventListener("pointermove", (e) => {
      if (!drag) return;
      v.x = drag.vx + e.clientX - drag.x;
      v.y = drag.vy + e.clientY - drag.y;
      clampView();
      apply();
    });
    const end = () => { drag = null; host.classList.remove("dragging"); };
    host.addEventListener("pointerup", end);
    host.addEventListener("pointercancel", end);
    host.addEventListener("dblclick", (e) => zoomAt(2, e.clientX, e.clientY));
  }

  return {
    zoom: zoomable ? (f) => zoomAt(f) : null,
    reset: zoomable ? () => { Object.assign(v, { s: 1, x: 0, y: 0 }); apply(); } : null,
    destroy: () => window.removeEventListener("resize", onResize),
  };
}
