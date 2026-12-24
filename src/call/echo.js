'use strict';
// Ada's voice also goes to the owner's loudspeaker, and what the loudspeaker plays is what Ada listens to.
// This takes her own voice out of it again. The sound is a digital copy (same clock, no room), so a short
// adaptive filter is enough once the delay is known. No Web Audio in here: it is tested on its own.
(() => {
  const TAPS = 384;
  const PRE = 64;               // the delay found is a little too long on purpose: room before it
  const LAGS = 8000;            // half a second at 16 kHz
  const HIST = 32768;
  const STEP = 4;               // the delay is searched on every fourth sample

  class Echo {
    constructor() {
      this.ref = new Float32Array(HIST);      // what we played, newest at the end
      this.cap = new Float32Array(HIST);      // what came back
      this.w = new Float32Array(TAPS);
      this.s = new Float32Array(TAPS);
      this.delay = -1;
      this.good = 0;            // chunks in a row in which the filter took the voice out
      this.ok = false;          // it can be trusted
      this.played = 0;          // samples with our voice so far
      this.tail = 0;            // our voice may still be coming back
      this.stuck = 0;
    }

    /** cap, ref: the same moment, same length -> what the others said */
    run(cap, ref) {
      const n = cap.length;
      this.ref.copyWithin(0, n); this.ref.set(ref, HIST - n);
      this.cap.copyWithin(0, n); this.cap.set(cap, HIST - n);
      let er = 0;
      for (let i = 0; i < n; i++) er += ref[i] * ref[i];
      if (er / n > 1e-7) { this.played += n; this.tail = LAGS; } else this.tail -= n;
      if (this.tail <= 0) return cap;          // we are silent: nothing to take out
      if (this.delay < 0) this.find(this.cap);
      // until the delay is known our own voice can't be told from theirs: keep quiet, but not for long
      if (this.delay < 0) return this.played < 48000 ? new Float32Array(n) : cap;

      // Two filters: `w` is trusted and makes the sound; `s` keeps learning, and takes over when it does
      // better on sound it has not learned from yet. So somebody speaking over us can't spoil what is known.
      const { w, s, ref: x } = this;
      const base = HIST - n - this.delay + PRE;
      const out = new Float32Array(n);
      let ey = 0; let ew = 0; let es = 0; let ec = 0;
      for (let i = 0; i < n; i++) {
        const at = base + i;
        let y = 0; let z = 0;
        for (let k = 0; k < TAPS; k++) { const v = x[at - k]; y += w[k] * v; z += s[k] * v; }
        out[i] = cap[i] - y;
        ey += y * y; ew += out[i] * out[i]; es += (cap[i] - z) * (cap[i] - z); ec += cap[i] * cap[i];
      }
      const loud = ec / n > 1e-7;
      if (loud && es < ec * 0.1 && es < ew * 0.7) w.set(s);
      let p = 1e-4;
      for (let k = 0; k < TAPS; k++) { const v = x[base - 1 - k]; p += v * v; }
      for (let i = 0; i < n; i++) {
        const at = base + i;
        p += x[at] * x[at] - x[at - TAPS] * x[at - TAPS];
        if (p < 1e-3) continue;
        let z = 0;
        for (let k = 0; k < TAPS; k++) z += s[k] * x[at - k];
        const g = 0.4 * (cap[i] - z) / p;
        for (let k = 0; k < TAPS; k++) s[k] += g * x[at - k];
      }
      if (loud && ew < ec * 0.1) { this.stuck = 0; if (++this.good > 5) this.ok = true; } else if (loud && er / n > 1e-7) {
        // for a long time nothing fits although our voice is clearly in there: the delay has changed
        if (++this.stuck > 40) { this.stuck = 0; if (this.like(out) > 0.5) { this.ok = false; this.good = 0; this.delay = -1; w.fill(0); s.fill(0); this.played = 24000; } }
      }
      if (!this.ok) return this.played < 48000 ? new Float32Array(n) : cap;
      // what is left of our own voice is far below it
      return ew < Math.max(ey * 0.03, n * 2e-7) ? new Float32Array(n) : out;
    }

    /** how much of our voice is in this piece, 0..1 */
    like(piece) {
      const n = piece.length; const base = HIST - n - this.delay;
      let best = 0;
      for (let d = -PRE; d < PRE; d++) {
        let xy = 0; let xx = 0; let yy = 0;
        for (let i = 0; i < n; i += 2) { const a = this.ref[base + i + d]; const b = piece[i]; xy += a * b; xx += a * a; yy += b * b; }
        best = Math.max(best, Math.abs(xy) / Math.sqrt(xx * yy + 1e-12));
      }
      return best;
    }

    find(cap) {
      // the last second of what came back, against what we played up to half a second before it
      const N = 16000;
      let yy = 0;
      for (let i = HIST - N; i < HIST; i += STEP) yy += cap[i] * cap[i];
      if (yy < 1e-3) return;
      let best = 0; let at = -1;
      for (let d = 0; d < LAGS; d += 2) {
        let xy = 0; let xx = 0;
        for (let i = HIST - N; i < HIST; i += STEP * 2) { const a = this.ref[i - d]; xy += a * cap[i]; xx += a * a; }
        const c = Math.abs(xy) / Math.sqrt(xx * yy / 2 + 1e-9);
        if (c > best) { best = c; at = d; }
      }
      if (best > 0.45) { this.delay = Math.max(0, at) ; this.w.fill(0); this.s.fill(0); }
    }
  }
  if (typeof module !== 'undefined') module.exports = { Echo }; else window.Echo = Echo;
})();
