'use strict';
// Where on the computer's screen is the finger? Shared by the phone page and the tests.
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(); else root.AdaTouch = make(); })(this, () => {
  // r: the picture's box on the phone (as drawn, after zooming and turning); turned: drawn 90° clockwise;
  // nw, nh: the picture's own size. -> { u, v } from 0 to 1, or null beside the picture.
  function spot(r, turned, nw, nh, cx, cy) {
    if (!(nw > 0 && nh > 0 && r.width > 0 && r.height > 0)) return null;
    const bw = turned ? r.height : r.width;
    const bh = turned ? r.width : r.height;
    const px = turned ? cy - r.top : cx - r.left;
    const py = turned ? r.left + r.width - cx : cy - r.top;
    // the picture keeps its shape inside the box (object-fit: contain)
    const s = Math.min(bw / nw, bh / nh);
    const u = (px - (bw - nw * s) / 2) / (nw * s);
    const v = (py - (bh - nh * s) / 2) / (nh * s);
    return u >= 0 && v >= 0 && u <= 1 && v <= 1 ? { u, v } : null;
  }
  // zoom by f around a point, kept so that the picture never leaves its frame (w × h)
  function zoom(z, f, x, y, w, h) {
    const k = Math.max(1, Math.min(5, z.k * f));
    const g = k / z.k;
    return keep({ k, x: x - (x - z.x) * g, y: y - (y - z.y) * g }, w, h);
  }
  const keep = (z, w, h) => ({ k: z.k, x: Math.min(0, Math.max(w * (1 - z.k), z.x)), y: Math.min(0, Math.max(h * (1 - z.k), z.y)) });
  return { spot, zoom, keep };
});
