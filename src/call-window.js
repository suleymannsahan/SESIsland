'use strict';
// The window for calls and what happens around one: the sound goes back and forth between the window and
// src/call.js, the report is kept (only on this computer) and told to the owner.
const path = require('path');
const { randomUUID } = require('crypto');
const { BrowserWindow, ipcMain, shell, clipboard } = require('electron');
const { Call, reportText, isEcho, VOICES } = require('./call');
const { duringCall, briefOf, briefWord } = require('./call-words');

const KEEP = 60;

class CallWindow {
  /** d: { store, config, liveKey(), ownerName(), tell(title, body), changed(on), diag() } */
  constructor(d) {
    this.d = d;
    this.win = null;
    this.call = null;
    this.fill = null;
    this.heardThem = '';       // their last words: a command that comes from the loudspeaker is not the owner's
    ipcMain.handle('call:do', async (e, { fn, arg }) => {
      if (!this.win || e.sender !== this.win.webContents) return { ok: false, error: 'olmaz' };
      const f = this.can[fn];
      if (!f) return { ok: false, error: 'bilinmeyen çağrı' };
      try { return { ok: true, result: (await f(arg)) ?? null }; } catch (x) { return { ok: false, error: x.message }; }
    });
    ipcMain.on('call:pcm', (e, buf) => { if (this.call && this.win && e.sender === this.win.webContents && buf && buf.byteLength < 65536) this.call.hear(Buffer.from(buf)); });
    this.can = {
      info: () => ({ voices: VOICES, calls: this.list(), mic: d.config.get().voiceMic || '', last: { ...(d.store.get().last || {}), owner: (d.store.get().last || {}).owner || d.ownerName() } }),
      waiting: () => { const f = this.fill; this.fill = null; this.ready = true; return f; },
      start: (o) => this.start(o),
      played: () => { if (this.call) this.call.played(); },
      tell: (t) => { if (this.call) this.call.whisper(String(t)); },
      mine: (on) => { if (this.call) this.call.takeOver(!!on); },
      end: () => { if (this.call) this.call.goodbye(); },
      finish: () => { if (this.call) this.call.finish('gone'); },
      drop: (id) => { d.store.set({ calls: id === 'all' ? [] : this.list().filter((c) => c.id !== id) }); d.store.saveNow(); return this.list(); },
      copy: (t) => clipboard.writeText(String(t).slice(0, 50000)),
      cable: () => shell.openExternal('https://vb-audio.com/Cable/'),
    };
  }

  list() { return d2(this.d.store.get().calls); }
  get on() { return !!this.call; }
  get isOpen() { return !!this.win && !this.win.isDestroyed(); }
  send(m) { if (this.isOpen) this.win.webContents.send('call:event', m); }

  // ---- the task told by voice: Ada asks for what is missing, then waits for "başla"
  async plan({ who, goal }, said) {
    if (this.call) throw new Error('Bir görüşme zaten sürüyor');
    if (!this.d.liveKey()) throw new Error('Önce Ayarlar, Sesli asistan bölümünden Deepgram anahtarını ekle');
    this.open(null, true);
    this.brief = { who, goal, language: /ingilizce/i.test(String(said || '')) ? 'en' : 'tr', owner: (this.d.store.get().last || {}).owner || this.d.ownerName() };
    this.brief.cable = await this.run('cable()').catch(() => false);
    return this.next();
  }
  run(js) { return this.win.webContents.executeJavaScript(js, true); }
  next() {
    const b = this.brief;
    b.until = Date.now() + 3 * 60 * 1000;
    const asks = (step, say) => { b.step = step; return { say, card: true, speak: 'always' }; };
    if (!b.goal) return asks('goal', b.who ? `${b.who} ile ne konuşayım?` : 'Kiminle, ne konuşayım?');
    if (!b.owner) return asks('owner', 'Kimin adına konuştuğumu söyleyeyim? Adını söyle.');
    const what = `${b.who ? `${b.who} ile konuşacağım. ` : ''}Konu: ${b.goal.replace(/[.!?]*$/, '.')}`;
    if (!b.cable) return asks('go', `${what} Bilgisayarda sanal mikrofon yok, o yüzden prova yapabiliriz: karşıdaki sen ol. “Başla” de.`);
    return asks('go', `${what} Görüşmeye bağlanınca “başla” de.`);
  }
  /** an answer to one of those questions, or null */
  async answer(said, soon) {
    const b = this.brief;
    if (!b || this.call) return null;
    if (Date.now() > b.until) { this.brief = null; return null; }
    const w = briefWord(said);
    if (w === 'no') { this.brief = null; if (this.isOpen) this.win.close(); return { say: 'Vazgeçtim' }; }
    if (b.step !== 'go') {
      if (soon) return { wait: true };           // a task may have pauses in it
      const t = String(said).replace(/^\s*ada\b[\s,.:!]*/iu, '').trim();
      if (t.length < 2) return null;
      if (b.step === 'owner') b.owner = t.replace(/^(?:benim )?(?:adım|ismim)\s+/iu, '').replace(/[.!?]+$/, '').slice(0, 60);
      else { const x = briefOf(t); b.who = b.who || x.who; b.goal = x.goal || t; }
      return this.next();
    }
    const more = /^(?:ada[\s,]+)?(?:(?:şunu|bunu) da (?:ekle|sor|söyle)|ayrıca|bir de)[\s,:.]+(.{3,})$/iu.exec(String(said).trim());
    if (more) { if (soon) return { wait: true }; b.goal = `${b.goal.replace(/[.!?]*$/, '.')} Ayrıca: ${more[1]}`; return this.next(); }
    if (!w) return null;
    this.brief = null;
    const practice = w === 'practice' || !b.cable;
    if (!this.isOpen) this.open(null, true);
    this.run(`byVoice(${JSON.stringify({ who: b.who, goal: b.goal, owner: b.owner, language: b.language, practice })})`)
      .then((bad) => { if (bad) this.d.tell('Görüşme başlayamadı', bad, true); }, (e) => this.d.diag('görüşme', e.message));
    return { say: practice ? 'Prova başlıyor' : 'Başlıyorum' };
  }

  open(fill, quietly) {
    if (this.isOpen) {
      if (this.win.isMinimized()) this.win.restore();
      if (quietly) this.win.showInactive(); else { this.win.show(); this.win.focus(); }
      if (fill && !this.call) { if (this.ready) this.send({ fill }); else this.fill = fill; }
      return;
    }
    this.fill = fill || null;
    this.ready = false;
    const w = new BrowserWindow({
      width: 640, height: 800, minWidth: 420, minHeight: 520, title: 'Ada · Benim yerime konuş', backgroundColor: '#0d1520', autoHideMenuBar: true, fullscreenable: false, show: !quietly,
      webPreferences: { preload: path.join(__dirname, 'call', 'preload.js'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' },
    });
    this.win = w;
    w.setMenu(null);
    if (quietly) w.once('ready-to-show', () => w.showInactive());
    w.loadFile(path.join(__dirname, 'call', 'call.html'));
    w.webContents.on('will-navigate', (e) => e.preventDefault());
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    // closing the window during a call ends the call; the report still comes
    w.on('closed', () => { if (this.win === w) this.win = null; if (this.call) this.call.finish('closed'); });
  }

  async start(o) {
    if (this.call) throw new Error('Bir görüşme zaten sürüyor');
    const key = this.d.liveKey();
    if (!key) throw new Error('Önce Ayarlar, Sesli asistan bölümünden Deepgram anahtarını ekle');
    const s = (x, n) => String(x || '').replace(/\s+/g, ' ').trim().slice(0, n);
    const language = o.language === 'en' ? 'en' : 'tr';
    const v = VOICES[language].some(([id]) => id === o.voice) ? o.voice : VOICES[language][0][0];
    const c = new Call({ key, voice: v, language, who: s(o.who, 120), goal: s(o.goal, 2000), facts: s(o.facts, 3000), owner: s(o.owner, 60), practice: !!o.practice });
    this.d.store.set({ last: { owner: s(o.owner, 60), voice: v, language, out: s(o.out, 200) } });
    this.call = c;
    this.heardThem = '';
    c.on('audio', (d) => this.send({ audio: d }));
    c.on('flushed', () => this.send({ flushed: true }));
    c.on('hush', () => this.send({ hush: true }));
    c.on('state', (state) => this.send({ state }));
    c.on('part', (t) => { this.heardThem = t; this.send({ part: t }); });
    c.on('line', (line) => { if (line.from === 'them') this.heardThem = line.text; this.send({ line }); });
    c.on('trouble', (t) => { this.d.diag('görüşme', t); this.send({ trouble: t }); });
    c.on('ask', (q) => { this.send({ ask: q }); this.d.tell('Ada görüşmede sana soruyor', q, true); });
    c.on('end', (r) => {
      if (this.call === c) this.call = null;
      const entry = { id: randomUUID(), at: Date.now() - r.ms, ms: r.ms, who: c.o.who, practice: c.o.practice, why: r.why, report: r.report, lines: r.lines.map(({ from, text }) => ({ from, text })) };
      this.d.store.set({ calls: [entry, ...this.list()].slice(0, KEEP) });
      this.d.store.saveNow();
      this.d.changed(null);
      this.send({ end: entry });
      this.d.tell(entry.who ? `${entry.who} ile görüşme bitti` : 'Görüşme bitti', reportText(r.report));
    });
    try { await c.start(); } catch (e) { this.call = null; c.over = true; c.removeAllListeners(); clearTimeout(c.cap); c.stt.stop(); c.speaker.stop(); c.claude.stop(); throw e; }
    this.d.changed(c.o.who || 'Görüşme');
  }

  /** a sentence said to Ada while the window is open -> an answer for the island, or null when it isn't about the call */
  word(said) {
    const w = this.isOpen || this.call ? duringCall(said) : null;
    if (!w) return null;
    if (w.do === 'start') {
      if (this.call || !this.isOpen) return null;
      // started like a click, so that Windows' sound may be taken
      this.win.webContents.executeJavaScript('begin(false)', true).catch(() => {});
      return { say: 'Görüşmeyi başlatıyorum' };
    }
    if (!this.call) return null;
    if (isEcho(said, this.heardThem)) return { ignored: true };
    if (w.do === 'end') { this.call.goodbye(); return { say: 'Vedalaşıp bitiriyorum' }; }
    if (w.do === 'mine') { if (this.call.o.practice) return { say: 'Bu bir prova, zaten sen konuşuyorsun' }; this.call.takeOver(true); return { say: 'Söz sende, ben not alıyorum' }; }
    if (w.do === 'yours') { this.call.takeOver(false); return { say: 'Kaldığı yerden devam ediyorum' }; }
    this.call.whisper(w.text);
    return { say: 'Söylüyorum' };
  }

  stop() { if (this.call) { const c = this.call; this.call = null; c.over = true; c.removeAllListeners(); c.stt.stop(); c.speaker.stop(); c.claude.stop(); } }
}
const d2 = (l) => (Array.isArray(l) ? l : []);

module.exports = { CallWindow };
