'use strict';
/* global aura */
// Draws what main.js tells it: { mode, level } for the light, { cur: 'move' | 'press' | 'label' | 'type' | 'scroll' | 'off', … } for the pointer.
const $ = (id) => document.getElementById(id);
const body = document.body;
const cur = $('cursor');
const trail = $('trail');
let still = false;

// ---- light
let want = 0;
let have = 0;
let loop = 0;
let flash = 0;
function tick(t) {
  // quick up, slow down: follows the voice without flickering
  const goal = body.dataset.mode === 'speech' ? want : body.dataset.mode === 'done' || body.dataset.mode === 'error' ? 0.6 : 0.3;
  have += (goal - have) * (goal > have ? 0.45 : 0.1);
  document.documentElement.style.setProperty('--lvl', have.toFixed(3));
  loop = body.dataset.mode === 'off' || (Math.abs(goal - have) < 0.004 && body.dataset.mode !== 'speech') ? 0 : requestAnimationFrame(tick);
}
function mode(m) {
  clearTimeout(flash);
  if (body.dataset.mode === 'off' && m !== 'off' && !still) { body.classList.add('born'); clearTimeout(mode.t); mode.t = setTimeout(() => body.classList.remove('born'), 560); }
  body.dataset.mode = m;
  if (m === 'done' || m === 'error') flash = setTimeout(() => mode('off'), m === 'done' ? 650 : 1100);
  if (!loop && m !== 'off') loop = requestAnimationFrame(tick);
}

// ---- pointer
let at = null;
let run = 0;
let idle = 0;
const put = (x, y, tilt = 0) => { at = { x, y }; cur.style.transform = `translate(${x}px, ${y}px) rotate(${tilt}deg)`; };
function flip(x, y) {
  cur.classList.toggle('flipx', x > innerWidth - 360);
  cur.classList.toggle('flipy', y > innerHeight - 70);
}
function show() { cur.hidden = false; cur.getBoundingClientRect(); cur.classList.add('on'); clearTimeout(idle); }
function hide() { cur.classList.remove('on', 'typing'); clearTimeout(idle); idle = setTimeout(() => { cur.hidden = true; at = null; }, 320); }
const COLORS = ['#ffcf6b', '#ff9d5c', '#ff7a7a', '#f0528f'];
let spots = 0;
function spot(x, y) {
  const d = document.createElement('i');
  d.style.background = COLORS[spots++ % COLORS.length];
  trail.append(d);
  d.animate([{ transform: `translate(${x}px, ${y}px) scale(1)`, opacity: 0.75 }, { transform: `translate(${x}px, ${y}px) scale(.1)`, opacity: 0 }], { duration: 480, easing: 'ease-out' }).onfinish = () => d.remove();
}
function move({ x, y, ms, from }) {
  cancelAnimationFrame(run);
  cur.classList.remove('typing');
  if (!at) put(from ? from.x : x, from ? from.y : y);
  show();
  flip(x, y);
  const a = { ...at };
  const dx = x - a.x;
  const dy = y - a.y;
  const far = Math.hypot(dx, dy);
  if (far < 2 || still) { put(x, y); return; }
  // a slight curve, like a hand
  const bend = Math.min(70, far * 0.14) * (dx >= 0 ? 1 : -1);
  const mx = (a.x + x) / 2 + (dy / far) * bend;
  const my = (a.y + y) / 2 - (dx / far) * bend;
  const t0 = performance.now();
  let last = { ...a };
  const step = (now) => {
    const k = Math.min(1, (now - t0) / ms);
    const e = k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2;
    const px = (1 - e) ** 2 * a.x + 2 * (1 - e) * e * mx + e * e * x;
    const py = (1 - e) ** 2 * a.y + 2 * (1 - e) * e * my + e * e * y;
    put(px, py, Math.sin(k * Math.PI) * Math.max(-12, Math.min(12, dx / 30)));
    const gap = Math.hypot(px - last.x, py - last.y);
    if (gap > 16) {
      const n = Math.min(6, Math.floor(gap / 16));
      for (let i = 1; i <= n; i++) spot(last.x + ((px - last.x) * i) / n, last.y + ((py - last.y) * i) / n);
      last = { x: px, y: py };
    }
    if (k < 1) run = requestAnimationFrame(step); else put(x, y);
  };
  run = requestAnimationFrame(step);
}
function ring(delay = 0) {
  if (!at) return;
  const r = document.createElement('div');
  r.className = 'ring';
  r.style.left = `${at.x}px`;
  r.style.top = `${at.y}px`;
  body.append(r);
  r.animate([{ transform: 'scale(.15)', opacity: 1 }, { transform: 'scale(1)', opacity: 0 }], { duration: 520, delay, fill: 'both', easing: 'cubic-bezier(.15,.7,.3,1)' }).onfinish = () => r.remove();
}
function press(count) {
  cur.classList.add('press');
  setTimeout(() => cur.classList.remove('press'), 130);
  for (let i = 0; i < Math.max(1, Math.min(3, count || 1)); i++) ring(i * 110);
}
function wheel(up) {
  if (!at) return;
  for (let i = 0; i < 3; i++) setTimeout(() => at && spot(at.x + 4, at.y + (up ? -1 : 1) * (18 + i * 16)), i * 60);
}

window.aura.on((m) => {
  if (m.still !== undefined) { still = m.still; body.classList.toggle('still', still); }
  if (m.home !== undefined) document.documentElement.style.setProperty('--home', `${m.home}%`);
  if (m.level !== undefined) want = m.level;
  if (m.mode !== undefined) mode(m.mode);
  if (m.label !== undefined) $('what').textContent = m.label;
  if (m.cur === 'move') move(m);
  if (m.cur === 'press') press(m.count);
  if (m.cur === 'scroll') wheel(m.up);
  if (m.cur === 'type') { if (!at) put(m.x, m.y); flip(at.x, at.y); show(); cur.classList.add('typing'); }
  if (m.cur === 'off') hide();
});
