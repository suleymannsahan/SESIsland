'use strict';
// Commands from the phone. Ada serves one small page on 127.0.0.1 only; Tailscale (a private network
// between the user's own devices) brings it to the phone over https. Nothing listens on the home
// network or the internet. A phone gets in only after pairing with a code shown on this computer.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { execFile, spawn } = require('child_process');
const { randomBytes, createHash, timingSafeEqual } = require('crypto');
const { EventEmitter } = require('events');
const { WebSocketServer } = require('ws');

const DIR = path.join(__dirname, 'phone');
const FILES = { '/': ['index.html', 'text/html; charset=utf-8'], '/phone.js': ['phone.js', 'text/javascript; charset=utf-8'], '/touch.js': ['touch.js', 'text/javascript; charset=utf-8'], '/sw.js': ['sw.js', 'text/javascript; charset=utf-8'], '/phone.css': ['phone.css', 'text/css; charset=utf-8'], '/manifest.json': ['manifest.json', 'application/manifest+json'], '/icon.png': ['../../assets/icon.png', 'image/png'] };
const CODE_MS = 5 * 60 * 1000;
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const sha = (s) => createHash('sha256').update(String(s)).digest('hex');
const same = (a, b) => { const x = Buffer.from(a); const y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

class PhoneServer extends EventEmitter {
  /** store: { devices: [{ id, hash, name, at }] }. Emits 'open' (client), 'paired', 'devices'. */
  constructor(store) {
    super();
    this.store = store;
    this.host = '';        // the only name the page answers to, e.g. "rtx.tail1234.ts.net:8443"
    this.scheme = 'https';
    this.code = null;      // { value, until, tries }
    this.clients = new Set();
    this.http = null;
    this.port = 0;
  }

  get devices() { return this.store.get().devices || []; }

  start(port) {
    if (this.http) return Promise.resolve(this.port);
    return new Promise((resolve, reject) => {
      const h = http.createServer((q, s) => this.handle(q, s));
      const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });
      h.on('upgrade', (q, sock, head) => {
        const d = this.known(q);
        if (!d || !this.fromPage(q) || q.url !== '/ws') { sock.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n'); return; }
        wss.handleUpgrade(q, sock, head, (ws) => {
          ws.device = d.id;
          ws.on('error', () => {});
          ws.on('close', () => this.clients.delete(ws));
          this.clients.add(ws);
          this.emit('open', ws);
        });
      });
      h.once('error', reject);
      h.listen(port, '127.0.0.1', () => { this.http = h; this.port = h.address().port; resolve(this.port); });
    });
  }

  stop() {
    for (const c of this.clients) c.terminate();
    if (this.http) this.http.close();
    this.http = null;
    this.code = null;
  }

  send(ws, m) { if (ws.readyState === 1) ws.send(JSON.stringify(m)); }
  broadcast(m) { for (const c of this.clients) this.send(c, m); }

  // ------------------------------------------------------------ who may come in
  fromPage(q) { return !!this.host && q.headers.host === this.host && q.headers.origin === `${this.scheme}://${this.host}`; }

  known(q) {
    const m = /(?:^|;\s*)__Host-ada=([a-f0-9]{64})(?:;|$)/.exec(q.headers.cookie || '');
    if (!m) return null;
    const h = sha(m[1]);
    return this.devices.find((d) => same(d.hash, h)) || null;
  }

  /** A new one-time code, good for five minutes and five tries. */
  newCode() {
    let v = '';
    while (v.length < 8) { const b = randomBytes(1)[0]; if (b < 248) v += ALPHABET[b % 31]; }
    this.code = { value: v, until: Date.now() + CODE_MS, tries: 0 };
    return v;
  }

  tryCode(given) {
    const c = this.code;
    if (!c || Date.now() > c.until) { this.code = null; return false; }
    if (++c.tries > 5) { this.code = null; return false; }
    if (!same(sha(String(given || '').toUpperCase().replace(/[^A-Z0-9]/g, '')), sha(c.value))) return false;
    this.code = null;
    return true;
  }

  remove(id) {
    this.store.set({ devices: this.devices.filter((d) => d.id !== id) });
    this.store.saveNow();
    for (const c of this.clients) if (c.device === id) c.terminate();
    this.emit('devices');
  }

  handle(q, s) {
    const head = {
      'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY',
      'Content-Security-Policy': `default-src 'none'; script-src 'self'; worker-src 'self'; style-src 'self'; img-src 'self' blob:; manifest-src 'self'; connect-src 'self' ${this.scheme === 'https' ? 'wss' : 'ws'}://${this.host}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
      'Permissions-Policy': 'microphone=(self), camera=(), geolocation=()',
    };
    const end = (code, body, type = 'application/json', more = {}) => { s.writeHead(code, { ...head, 'Content-Type': type, ...more }); s.end(body); };
    if (!this.host || q.headers.host !== this.host) return end(403);
    if (q.method === 'GET' && Object.hasOwn(FILES, q.url)) {
      const [f, type] = FILES[q.url];
      return fs.readFile(path.join(DIR, f), (e, b) => (e ? end(404) : end(200, b, type)));
    }
    if (q.method === 'GET' && q.url === '/me') return end(200, JSON.stringify({ paired: !!this.known(q) }));
    if (q.method === 'POST' && q.url === '/pair' && this.fromPage(q)) {
      let b = '';
      q.setEncoding('utf8').on('data', (d) => { b += d; if (b.length > 500) q.destroy(); });
      q.on('end', () => {
        let j = {};
        try { j = JSON.parse(b); } catch { /* wrong code then */ }
        if (!this.tryCode(j.code)) return end(403, '{"ok":false}');
        const token = randomBytes(32).toString('hex');
        const name = /iPhone/.test(q.headers['user-agent']) ? 'iPhone' : /iPad/.test(q.headers['user-agent']) ? 'iPad' : /Android/.test(q.headers['user-agent']) ? 'Android' : 'Cihaz';
        this.store.set({ devices: [...this.devices, { id: randomBytes(6).toString('hex'), hash: sha(token), name, at: Date.now() }].slice(-5) });
        this.store.saveNow();
        this.emit('devices');
        end(200, '{"ok":true}', 'application/json', { 'Set-Cookie': `__Host-ada=${token}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=15552000` });
      });
      return undefined;
    }
    return end(404);
  }
}

// ---------------------------------------------------------------- Tailscale
const tsExe = () => [path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Tailscale', 'tailscale.exe')].find((f) => fs.existsSync(f)) || '';
const TS_PORT = 8443;

function tsStatus(exe) {
  return new Promise((resolve) => {
    execFile(exe, ['status', '--json'], { windowsHide: true, timeout: 10000, maxBuffer: 8e6 }, (_e, out) => {
      try { const j = JSON.parse(out); resolve({ state: j.BackendState, name: String((j.Self && j.Self.DNSName) || '').replace(/\.$/, '') }); } catch { resolve({ state: '', name: '' }); }
    });
  });
}

/** Lets the user's own devices reach the page. -> { host } | { error } | { visit } (a step on Tailscale's site) */
async function tsServe(port, exe = tsExe()) {
  if (!exe) return { error: 'Önce bu bilgisayara Tailscale\'i kur ve giriş yap', missing: true };
  const st = await tsStatus(exe);
  if (st.state !== 'Running' || !st.name) return { error: 'Tailscale kurulu ama bağlı değil · açıp giriş yap' };
  return new Promise((resolve) => {
    const p = spawn(exe, ['serve', '--bg', `--https=${TS_PORT}`, `http://127.0.0.1:${port}`], { windowsHide: true });
    let out = '';
    let over = false;
    const end = (r) => { if (over) return; over = true; clearTimeout(t); p.kill(); resolve(r); };
    const look = (d) => { out += d; const m = /https:\/\/login\.tailscale\.com\/\S+/.exec(out); if (m) end({ visit: m[0] }); };
    p.stdout.on('data', look);
    p.stderr.on('data', look);
    p.on('error', (e) => end({ error: e.message }));
    p.on('close', (code) => end(code === 0 ? { host: `${st.name}:${TS_PORT}` } : { error: `Tailscale: ${out.trim().split('\n').pop().slice(0, 200) || 'olmadı'}` }));
    const t = setTimeout(() => end({ error: 'Tailscale yanıt vermedi' }), 20000);
  });
}
function tsOff(exe = tsExe()) {
  if (exe) execFile(exe, ['serve', `--https=${TS_PORT}`, 'off'], { windowsHide: true, timeout: 10000 }, () => {});
}

/** 16 kHz mono 16-bit pieces -> a WAV file */
function wavOf(pieces) {
  const data = Buffer.concat(pieces);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(16000, 24); h.writeUInt32LE(32000, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

module.exports = { PhoneServer, tsServe, tsOff, wavOf };
