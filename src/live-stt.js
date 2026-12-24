'use strict';
// Speech to text while it is being spoken (Deepgram, with the user's own key). One connection stays
// open while the assistant is on; sound goes through it only while somebody is speaking.
//   'text' (all of the current sentence so far)   'state' ({ open, error })
const { EventEmitter } = require('events');
const WebSocket = require('ws');

// Deepgram's servers in Europe answer sooner from here; the global ones step in when they can't be reached
const URLS = ['wss://api.eu.deepgram.com/v1/listen', 'wss://api.deepgram.com/v1/listen'];
const TERMS = ['Ada', 'Chrome', 'Spotify', 'YouTube', 'WhatsApp', 'Discord', 'VS Code', 'Claude', 'Arduino', 'ESP32'];

class LiveStt extends EventEmitter {
  constructor(key, { url, terms = TERMS, language = 'tr', turns = false } = {}) {
    super();
    this.key = key;
    this.urls = url ? [url] : URLS;
    this.query = `?${new URLSearchParams([['model', 'nova-3'], ['language', language], ['encoding', 'linear16'], ['sample_rate', '16000'], ['channels', '1'],
      ['interim_results', 'true'], ['endpointing', turns ? '400' : 'false'], ...(turns ? [['utterance_end_ms', '1000'], ['vad_events', 'true']] : []), ['smart_format', 'true'], ['punctuate', 'true'], ['mip_opt_out', 'true'], ...terms.map((t) => ['keyterm', t])])}`;
    this.turns = turns;       // 'turn' events: somebody has finished speaking
    this.ws = null;
    this.stopped = false;
    this.done = '';           // finished pieces of the sentence
    this.part = '';           // the piece still changing
    this.waits = [];          // finalize() calls waiting for their answer
    this.fails = 0;
    this.fatal = '';
  }

  get open() { return !!this.ws && this.ws.readyState === WebSocket.OPEN; }
  get text() { return `${this.done} ${this.part}`.replace(/\s+/g, ' ').trim(); }

  start() {
    if (this.stopped || this.ws || this.fatal) return;
    const ws = new WebSocket(this.urls[0] + this.query, { headers: { Authorization: `Token ${this.key}` }, handshakeTimeout: 8000 });
    this.ws = ws;
    let opened = false;
    ws.on('open', () => { opened = true; this.fails = 0; this.emit('state', { open: true }); });
    ws.on('message', (d) => { let m; try { m = JSON.parse(String(d)); } catch { return; } if (this.ws === ws) this.message(m); });
    ws.on('unexpected-response', (_q, r) => {
      if (r.statusCode === 401 || r.statusCode === 403) this.fatal = 'Deepgram anahtarı geçersiz · Ayarlar → Sesli asistan';
      if (r.statusCode === 402) this.fatal = 'Deepgram kredisi bitmiş';
      ws.terminate();
    });
    ws.on('error', () => {});
    ws.on('close', () => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (!opened) this.urls = [...this.urls.slice(1), this.urls[0]];
      clearInterval(this.beat);
      for (const w of this.waits.splice(0)) w();
      if (this.stopped) return;
      this.emit('state', { open: false, error: this.fatal });
      if (!this.fatal) setTimeout(() => this.start(), Math.min(15000, 500 * 2 ** this.fails++));
    });
    // silence is not sent, so say "still here" now and then
    clearInterval(this.beat);
    this.beat = setInterval(() => this.say({ type: 'KeepAlive' }), 4000);
  }

  say(m) { if (this.open) this.ws.send(JSON.stringify(m)); }
  push(pcm) { if (this.open) this.ws.send(pcm); }

  message(m) {
    if (this.turns && m.type === 'UtteranceEnd') { this.turn(); return; }
    if (m.type !== 'Results') return;
    const t = String((m.channel && m.channel.alternatives && m.channel.alternatives[0] && m.channel.alternatives[0].transcript) || '').trim();
    if (m.is_final) { if (t) this.done = `${this.done} ${t}`.trim(); this.part = ''; } else this.part = t;
    if (t) this.emit('text', this.text);
    if (this.turns && m.speech_final) this.turn();
    if (m.from_finalize) { const w = this.waits.shift(); if (w) w(); }
  }

  turn() { const t = this.text; this.clear(); if (t) this.emit('turn', t); }

  /** Everything said so far, for sure. */
  finalize(ms = 900) {
    if (!this.open) return Promise.resolve(this.text);
    return new Promise((resolve) => {
      let over = false;
      const end = () => { if (over) return; over = true; clearTimeout(t); const i = this.waits.indexOf(end); if (i >= 0) this.waits.splice(i, 1); resolve(this.text); };
      const t = setTimeout(end, ms);
      this.waits.push(end);
      this.say({ type: 'Finalize' });
    });
  }

  /** These words have been dealt with; what was said after them stays. */
  consume(text) {
    if (this.done.startsWith(text)) { this.done = this.done.slice(text.length).trim(); return; }
    if (this.text === text) this.clear();
  }

  /** Forget everything heard so far. */
  clear() { this.done = ''; this.part = ''; }

  stop() {
    this.stopped = true;
    clearInterval(this.beat);
    if (this.open) { this.say({ type: 'CloseStream' }); this.ws.close(); } else if (this.ws) this.ws.terminate();
  }
}

module.exports = { LiveStt };
