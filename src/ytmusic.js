'use strict';
// YouTube Music for Ada. Google offers no way to control YouTube Music, so this talks to the open source
// "YouTube Music Desktop App" (ytmdesktop.app) on the same computer: the user is signed in there, and
// allows Ada once with a code. Everything stays on 127.0.0.1. Searching is not part of that app's
// interface; it uses YouTube's own Data API with the user's own free key.
// Looks like Spotify (spotify.js) from the outside, so the island treats both the same way.
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const WebSocket = require('ws');

const HOST = '127.0.0.1:9863';           // not "localhost": the app doesn't listen on IPv6
const NS = '/api/v1/realtime';
const APP = { appId: 'adasesisland', appName: 'Ada', appVersion: '1.0.0' };
const GOOGLE = 'https://www.googleapis.com/youtube/v3';
const REPEAT = ['off', 'context', 'track'];     // the app: 0 none, 1 all, 2 one
const LIKED = 'LM';                       // the list of liked songs

const SAY = {
  AUTHORIZATION_DISABLED: 'YouTube Music uygulamasında “Enable companion authorization” kapalı. Ayarlar, Integrations bölümünden aç ve yeniden dene.',
  AUTHORIZATION_DENIED: 'YouTube Music uygulamasında izin verilmedi. Çıkan pencerede “Allow”a bas (30 saniyen var).',
  AUTHORIZATION_TIME_OUT: 'Kod alınamadı, yeniden dene.',
  AUTHORIZATION_INVALID: 'Kodun süresi doldu, yeniden dene.',
  AUTHORIZATION_TOO_MANY: 'YouTube Music uygulamasında açık izin pencereleri var. Onları kapatıp yeniden dene.',
  YOUTUBE_MUSIC_TIME_OUT: 'YouTube Music cevap vermedi, biraz sonra yeniden dene.',
};
class YtError extends Error { constructor(message, code, status) { super(message); this.code = code || ''; this.status = status || 0; } }

const plainText = (s) => String(s || '').replace(/&#(\d+);/g, (_m, n) => String.fromCodePoint(Number(n))).replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim();
const artist = (s) => plainText(s).replace(/\s*-\s*Topic$/i, '').replace(/\s*VEVO$/, '');
const isoMs = (s) => { const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(s || ''); return m ? ((Number(m[1] || 0) * 60 + Number(m[2] || 0)) * 60 + Number(m[3] || 0)) * 1000 : 0; };
const idOf = (uri, kind) => { const m = new RegExp(`^yt:${kind}:([\\w-]{2,80})$`).exec(String(uri || '')); return m ? m[1] : ''; };

class YtMusic extends EventEmitter {
  /** vault as in spotify.js; opts for tests: { host, google, fetch } */
  constructor(dir, vault, opts = {}) {
    super();
    this.file = path.join(dir, 'ytmusic.json');
    this.vault = vault;
    this.host = opts.host || HOST;
    this.google = opts.google || GOOGLE;
    this.fetch = opts.fetch || globalThis.fetch;
    this.token = '';
    this.key = '';                 // YouTube Data API key
    this.state = null;
    this.online = false;
    this.ws = null;
    this.timer = null;
    this.stopped = true;
    this.lists = null;             // { at, items }
    this.found = new Map();        // searches of this session: only 100 a day are free
    this.load();
  }

  // ------------------------------------------------------------ storage
  load() {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      const open = (s) => { if (!s) return ''; const b = Buffer.from(s, 'base64'); return (raw.enc && this.vault ? this.vault.decrypt(b) : b.toString('utf8')) || ''; };
      this.token = open(raw.token);
      this.key = open(raw.key);
    } catch { /* never connected */ }
  }
  save() {
    let enc = !!this.vault;
    const shut = (s) => { if (!s) return ''; const e = this.vault && this.vault.encrypt(s); if (!e) enc = false; return (e || Buffer.from(s)).toString('base64'); };
    const token = shut(this.token); const key = shut(this.key);
    try { fs.writeFileSync(this.file, JSON.stringify({ token, key, enc }, null, 2), { mode: 0o600 }); } catch { /* best effort */ }
  }

  status() { return { app: 'ytmusic', appName: 'YouTube Music', configured: true, connected: !!this.token, online: this.online, canSearch: !!this.key, needsReauth: false }; }
  publicState() { return { ...this.status(), player: this.state }; }
  changed() { this.emit('status', this.status()); this.emit('state', this.publicState()); }

  // ------------------------------------------------------------ the app's own interface
  async call(method, p, body, ms = 8000) {
    const c = new AbortController();
    const t = setTimeout(() => c.abort(), ms);
    let r;
    try {
      r = await this.fetch(`http://${this.host}/api/v1${p}`, { method, signal: c.signal, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(this.token ? { Authorization: this.token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    } catch (e) {
      throw new YtError(e.name === 'AbortError' ? 'YouTube Music cevap vermedi' : 'YouTube Music uygulamasına ulaşamadım. Uygulama açık mı, “Companion server” açık mı?', 'offline');
    } finally { clearTimeout(t); }
    if (r.status === 204) return null;
    const j = await r.json().catch(() => null);
    if (r.ok) return j;
    const code = (j && (j.code || j.error)) || '';
    if (r.status === 401 && this.token && !p.startsWith('/auth')) { this.forget(); throw new YtError('YouTube Music bağlantısı geçersiz oldu, Ayarlar, Müzik bölümünden yeniden bağla', 'UNAUTHENTICATED', 401); }
    if (r.status === 429) throw new YtError('Çok hızlı oldu, birkaç saniye sonra yeniden dene', 'rate', 429);
    throw new YtError(SAY[code] || (j && j.message) || `YouTube Music hatası (${r.status})`, code, r.status);
  }

  /** onCode(code): shown to the user, who compares it with the one in the app's window */
  async connect(onCode = () => {}) {
    const was = this.token;
    this.token = '';
    try {
      const { code } = await this.call('POST', '/auth/requestcode', APP);
      onCode(String(code));
      const r = await this.call('POST', '/auth/request', { appId: APP.appId, code: String(code) }, 35000);
      if (!r || !r.token) throw new YtError('YouTube Music izin vermedi');
      this.token = r.token;
    } catch (e) { this.token = was; throw e; }
    this.save();
    this.lists = null;
    this.start();
    this.changed();
  }
  forget() { this.token = ''; this.stop(); this.state = null; this.lists = null; this.save(); this.changed(); }
  disconnect() { this.forget(); }

  /** the key is tried before it is kept; '' removes it */
  async setKey(key) {
    const k = String(key || '').trim();
    if (k) {
      if (!/^[\w-]{20,100}$/.test(k)) throw new YtError('Bu bir API anahtarına benzemiyor');
      await this.data('videos', { part: 'id', id: 'dQw4w9WgXcQ' }, k);
    }
    this.key = k;
    this.save();
    this.changed();
  }

  // ------------------------------------------------------------ live state (Socket.IO, spoken by hand)
  start() {
    this.stopped = false;
    clearTimeout(this.timer);
    if (!this.token || this.ws) return;
    const ws = new WebSocket(`ws://${this.host}/socket.io/?EIO=4&transport=websocket`, { handshakeTimeout: 5000 });
    this.ws = ws;
    ws.on('message', (d) => {
      if (this.ws !== ws) return;
      const m = String(d);
      if (m[0] === '0') ws.send(`40${NS},${JSON.stringify({ token: this.token })}`);
      else if (m === '2') ws.send('3');
      else if (m.startsWith(`40${NS}`)) { this.online = true; this.changed(); this.call('GET', '/state').then((s) => this.take(s), () => {}); }
      else if (m.startsWith(`44${NS}`)) { if (/not provided or invalid|unauth/i.test(m)) this.forget(); else ws.close(); }
      else if (m.startsWith(`42${NS},`)) {
        let e;
        try { e = JSON.parse(m.slice(3 + NS.length)); } catch { return; }
        if (e[0] === 'state-update') this.take(e[1]);
        if (/^playlist-/.test(e[0])) this.lists = null;
      }
    });
    ws.on('error', () => {});
    ws.on('close', () => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.online) { this.online = false; this.state = null; this.changed(); }
      if (!this.stopped) this.timer = setTimeout(() => this.start(), 5000);     // the app isn't open: look again
    });
  }
  stop() { this.stopped = true; clearTimeout(this.timer); const w = this.ws; this.ws = null; this.online = false; if (w) { try { w.terminate(); } catch { /* gone */ } } }

  /** the app's state -> the shape the island knows */
  take(s) {
    if (!s || !s.player) return;
    const { player: p, video: v } = s;
    const imgs = ((v && v.thumbnails) || []).filter((x) => x && /^https:/.test(x.url || '')).sort((a, b) => a.width - b.width);
    const track = v && v.id ? {
      id: `yt:${v.id}`, uri: `yt:video:${v.id}`, name: plainText(v.title), artists: artist(v.author), firstArtist: artist(v.author).split(/,|&| ve /)[0].trim(), album: plainText(v.album || ''),
      cover: (imgs.find((x) => x.width >= 200) || imgs[imgs.length - 1] || {}).url || '', coverSmall: (imgs[0] || {}).url || '',
      duration: Math.round((v.durationSeconds || 0) * 1000), episode: v.videoType === 3,
    } : null;
    const q = p.queue || {};
    const now = {
      isPlaying: p.trackState === 1 || p.trackState === 2, progress: Math.round((p.videoProgress || 0) * 1000), at: Date.now(),
      shuffle: !!q.shuffleEnabled, repeat: REPEAT[q.repeatMode] || 'off', volume: Number.isFinite(p.volume) ? p.volume : null,
      device: { id: 'pc', name: 'YouTube Music', type: 'Computer', canVolume: true }, context: s.playlistId ? `yt:list:${s.playlistId}` : '', track, liked: !!v && v.likeStatus === 2,
    };
    const was = this.state;
    // the app reports every second of a song; only what changes the picture goes on
    const same = was && was.track && track && was.track.id === track.id && ['isPlaying', 'shuffle', 'repeat', 'volume', 'liked', 'context'].every((k) => was[k] === now[k]) && was.track.name === track.name && was.track.artists === track.artists && was.track.duration === track.duration && was.track.cover === track.cover && Math.abs(this.livePosition() - now.progress) < 1800;
    if (same || (was && !was.track && !track && was.isPlaying === now.isPlaying)) return;
    this.state = now;
    if (track && (!was || !was.track || was.track.id !== track.id || was.track.name !== track.name)) this.emit('track', track);
    this.emit('state', this.publicState());
  }
  livePosition() { const s = this.state; if (!s) return 0; return s.isPlaying ? s.progress + (Date.now() - s.at) : s.progress; }
  patch(fn) { if (!this.state) return; fn(this.state); this.emit('state', this.publicState()); }

  // ------------------------------------------------------------ controls
  send(command, data) { return this.call('POST', '/command', data === undefined ? { command } : { command, data }); }
  async action(name, arg) {
    if (!this.token) throw new YtError('YouTube Music bağlı değil', 'not_connected');
    const s = this.state;
    switch (name) {
      case 'toggle': this.patch((x) => { x.progress = this.livePosition(); x.at = Date.now(); x.isPlaying = !x.isPlaying; }); return this.send('playPause');
      case 'next': return this.send('next');
      case 'prev': return this.send('previous');
      case 'seek': { const ms = Math.max(0, Math.round(arg)); this.patch((x) => { x.progress = ms; x.at = Date.now(); }); return this.send('seekTo', Math.floor(ms / 1000)); }
      case 'shuffle': return this.send('shuffle');
      case 'repeat': { const v = (REPEAT.indexOf((s && s.repeat) || 'off') + 1) % 3; this.patch((x) => { x.repeat = REPEAT[v]; }); return this.send('repeatMode', v); }
      case 'volume': return this.send('setVolume', Math.max(0, Math.min(100, Math.round(arg))));
      case 'like': this.patch((x) => { x.liked = !x.liked; }); return this.send('toggleLike');
      case 'playTrack': {
        const id = idOf(arg.uri, 'video');
        if (!id) throw new YtError('Bu şarkı YouTube Music\'te çalınamıyor');
        // with its radio, so something similar follows
        return this.send('changeVideo', { videoId: id, playlistId: `RDAMVM${id}` });
      }
      case 'playContext': {
        const id = idOf(arg.uri, 'list');
        if (!id) throw new YtError('Bu liste YouTube Music\'e ait değil');
        return this.send('changeVideo', { playlistId: id });
      }
      case 'playLiked': return this.send('changeVideo', { playlistId: LIKED });
      default: throw new YtError('YouTube Music\'te bu yapılamıyor');
    }
  }

  async playlists() {
    if (!this.lists || Date.now() - this.lists.at > 10 * 60 * 1000) {
      const r = await this.call('GET', '/playlists', undefined, 32000);
      this.lists = { at: Date.now(), items: (Array.isArray(r) ? r : []).filter((p) => p && p.id).map((p) => { const id = String(p.id).replace(/^VL/, ''); return { id, uri: `yt:list:${id}`, name: plainText(p.title), owner: '', cover: '', count: null, editable: false }; }).filter((p) => p.id !== LIKED) };
    }
    return this.lists.items;
  }
  async devices() { return []; }
  async addToPlaylist() { throw new YtError('YouTube Music uygulaması dışarıdan listeye eklemeye izin vermiyor'); }

  // ------------------------------------------------------------ search (YouTube Data API)
  async data(what, params, key = this.key) {
    let r;
    try { r = await this.fetch(`${this.google}/${what}?${new URLSearchParams({ ...params, key })}`); } catch { throw new YtError('YouTube aramasına ulaşılamadı'); }
    const j = await r.json().catch(() => null);
    if (r.ok) return j;
    const why = (j && j.error && ((j.error.errors && j.error.errors[0] && j.error.errors[0].reason) || j.error.status)) || '';
    if (/quota|rateLimit|RESOURCE_EXHAUSTED/i.test(why) || r.status === 429) throw new YtError('YouTube\'un günlük ücretsiz arama hakkı bitti, yarın yenilenir', 'quota', r.status);
    if (/accessNotConfigured|SERVICE_DISABLED/i.test(why)) throw new YtError('Bu anahtarın projesinde “YouTube Data API v3” açılmamış. 2. adıma bak.', 'disabled', r.status);
    throw new YtError(/keyInvalid|badRequest|INVALID_ARGUMENT/i.test(why) ? 'YouTube bu anahtarı kabul etmedi. Tamamını kopyaladığına bak.' : `YouTube araması olmadı (${r.status})`, why, r.status);
  }
  async search(q) {
    q = String(q || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!q) return { tracks: [], albums: [], playlists: [] };
    if (!this.key) throw new YtError('Şarkı aramak için Ayarlar, Müzik bölümünden arama anahtarını ekle', 'no_key');
    const k = q.toLocaleLowerCase('tr');
    if (this.found.has(k)) return this.found.get(k);
    const r = await this.data('search', { part: 'snippet', type: 'video', videoCategoryId: '10', maxResults: '10', q });
    const list = ((r && r.items) || []).filter((x) => x && x.id && x.id.videoId && x.snippet);
    const times = new Map();
    if (list.length) { const d = await this.data('videos', { part: 'contentDetails', id: list.map((x) => x.id.videoId).join(',') }).catch(() => null); for (const x of (d && d.items) || []) times.set(x.id, isoMs(x.contentDetails && x.contentDetails.duration)); }
    const out = {
      tracks: list.map(({ id, snippet: s }) => ({ uri: `yt:video:${id.videoId}`, name: plainText(s.title), artists: artist(s.channelTitle), albumUri: '', cover: ((s.thumbnails && (s.thumbnails.default || s.thumbnails.medium)) || {}).url || '', duration: times.get(id.videoId) || 0 })),
      albums: [], playlists: [],
    };
    this.found.set(k, out);
    if (this.found.size > 50) this.found.delete(this.found.keys().next().value);
    return out;
  }
}

module.exports = { YtMusic, YtError };
