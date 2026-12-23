'use strict';
// Main-process side of the light round the screen and Ada's own pointer (drawn by aura/aura.html).
// One see-through window per screen; clicks and the focus go straight through it. It exists only while
// the assistant is on and is shown only while there is something to see.
const path = require('path');
const { BrowserWindow, screen } = require('electron');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

class Aura {
  /** home(): the display Ada is on; opts(): { edge, cursor, still }; onShow(): the island goes back on top */
  constructor({ home, opts, onShow }) {
    Object.assign(this, { home, opts, onShow: onShow || (() => {}) });
    this.wins = new Map();     // display id -> { w, ready, queue, mode, cur, timer }
    this.mode = 'off';
    this.edgeOn = 0;           // display with the light
    this.curOn = 0;            // display with the pointer
    this.pos = null;           // where the pointer is, DIP
    const reset = () => this.close();
    screen.on('display-metrics-changed', reset);
    screen.on('display-removed', reset);
  }

  get(d) {
    const had = this.wins.get(d.id);
    if (had && !had.w.isDestroyed()) return had;
    // a pixel short of the full screen, so Windows doesn't take it for a full-screen program
    const b = { ...d.bounds, height: d.bounds.height - 1 };
    const w = new BrowserWindow({
      ...b, frame: false, transparent: true, resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
      skipTaskbar: true, hasShadow: false, focusable: false, show: false, enableLargerThanScreen: true, backgroundColor: '#00000000',
      webPreferences: { preload: path.join(__dirname, 'aura', 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false },
    });
    w.setAlwaysOnTop(true, 'screen-saver');
    w.setIgnoreMouseEvents(true);
    w.setBounds(b);
    const o = { w, ready: false, queue: [], mode: 'off', cur: false, timer: null };
    this.wins.set(d.id, o);
    w.webContents.once('did-finish-load', () => { o.ready = true; for (const m of o.queue.splice(0)) this.post(o, m); });
    w.webContents.on('will-navigate', (e) => e.preventDefault());
    w.loadFile(path.join(__dirname, 'aura', 'aura.html'));
    w.on('closed', () => { if (this.wins.get(d.id) === o) this.wins.delete(d.id); clearTimeout(o.timer); });
    return o;
  }

  post(o, m) {
    if (o.w.isDestroyed()) return;
    if (!o.ready) { if (m.level === undefined || m.mode !== undefined) o.queue.push(m); return; }
    o.w.webContents.send('aura', m);
  }

  // shown while it has something to show, hidden once that has faded
  settle(o) {
    clearTimeout(o.timer);
    if (o.w.isDestroyed()) return;
    if (o.mode !== 'off' || o.cur) {
      if (!o.w.isVisible()) { o.w.showInactive(); this.onShow(); }
      return;
    }
    o.timer = setTimeout(() => { if (!o.w.isDestroyed()) o.w.hide(); }, 700);
  }

  /** gets ready ahead of the first word */
  warm() { const c = this.opts(); if (c.edge || c.cursor) this.get(this.home()); }

  light(mode, level) {
    const c = this.opts();
    if (!c.edge) mode = 'off';
    if (mode === this.mode) {
      const o = this.wins.get(this.edgeOn);
      if (o && mode === 'speech' && level !== undefined) this.post(o, { level });
      return;
    }
    const flash = mode === 'done' || mode === 'error';
    if (mode === 'off' && !this.wins.size) { this.mode = 'off'; return; }
    const d = this.home();
    const was = this.wins.get(this.edgeOn);
    if (was && this.edgeOn !== d.id) { was.mode = 'off'; this.post(was, { mode: 'off' }); this.settle(was); }
    this.edgeOn = d.id;
    this.mode = flash ? 'off' : mode;
    const o = this.get(d);
    o.mode = mode;
    this.post(o, { mode, still: c.still, home: c.home, ...(level !== undefined ? { level } : {}) });
    this.settle(o);
    if (flash) setTimeout(() => { if (o.mode === mode) { o.mode = 'off'; this.settle(o); } }, 1200);
  }

  // physical pixels -> { d: display, x, y: inside its window }
  place(x, y) {
    const p = process.platform === 'win32' ? screen.screenToDipPoint({ x: Math.round(x), y: Math.round(y) }) : { x, y };
    const d = screen.getDisplayNearestPoint(p);
    return { d, dip: p, x: p.x - d.bounds.x, y: p.y - d.bounds.y };
  }

  on(d) {
    const was = this.wins.get(this.curOn);
    if (was && this.curOn !== d.id && was.cur) { was.cur = false; this.post(was, { cur: 'off' }); this.settle(was); }
    this.curOn = d.id;
    const o = this.get(d);
    o.cur = true;
    this.settle(o);
    return o;
  }

  label(text) { this.text = String(text || '').slice(0, 60); const o = this.wins.get(this.curOn); if (o && o.cur) this.post(o, { label: this.text }); }

  /** Glides there and resolves when it has arrived. */
  async move(x, y) {
    const t = this.place(x, y);
    const mouse = this.pos || screen.getCursorScreenPoint();
    const o = this.on(t.d);
    const ms = Math.round(Math.min(300, 130 + Math.hypot(t.dip.x - mouse.x, t.dip.y - mouse.y) * 0.16));
    this.post(o, { cur: 'move', x: t.x, y: t.y, ms, label: this.text || '', still: this.opts().still, from: { x: mouse.x - t.d.bounds.x, y: mouse.y - t.d.bounds.y } });
    this.pos = t.dip;
    await wait(this.opts().still ? 30 : ms);
  }

  press(count) { const o = this.wins.get(this.curOn); if (o) this.post(o, { cur: 'press', count }); }
  scroll(up) { const o = this.wins.get(this.curOn); if (o) this.post(o, { cur: 'scroll', up }); }
  type() {
    const p = this.pos || screen.getCursorScreenPoint();
    const d = screen.getDisplayNearestPoint(p);
    this.pos = p;
    this.post(this.on(d), { cur: 'type', x: p.x - d.bounds.x, y: p.y - d.bounds.y, label: this.text || '' });
  }

  rest() {
    this.pos = null;
    this.text = '';
    for (const o of this.wins.values()) if (o.cur) { o.cur = false; this.post(o, { cur: 'off' }); this.settle(o); }
  }

  /** Left out of the picture Claude gets, but not of the phone's live picture. */
  async shielded(f) {
    const list = [...this.wins.values()].filter((o) => !o.w.isDestroyed() && o.w.isVisible());
    if (!list.length) return f();
    const set = (on) => { for (const o of list) if (!o.w.isDestroyed()) try { o.w.setContentProtection(on); } catch { /* not on this OS */ } };
    set(true);
    await wait(50);
    try { return await f(); } finally { set(false); }
  }

  close() {
    this.mode = 'off';
    this.pos = null;
    for (const o of [...this.wins.values()]) if (!o.w.isDestroyed()) o.w.destroy();
    this.wins.clear();
  }
}

module.exports = { Aura };
