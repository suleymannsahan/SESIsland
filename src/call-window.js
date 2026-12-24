'use strict';
// The window for calls and what happens around one: the sound goes back and forth between the window and
// src/call.js, the report is kept (only on this computer) and told to the owner.
const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const { BrowserWindow, ipcMain, shell, clipboard } = require('electron');
const { Call, reportText, isEcho, VOICES } = require('./call');
const { duringCall, briefOf, briefWord, CHAT } = require('./call-words');

const KEEP = 60;

const two = (n) => String(n).padStart(2, '0');
const clock = (ms) => `${two(Math.floor(ms / 60000))}:${two(Math.floor(ms / 1000) % 60)}`;
/** one call as a text file anybody can open -> { name, text } */
function callFile(c) {
  const d = new Date(c.at);
  const who = c.who || (c.practice ? 'Prova' : 'Görüşme');
  const name = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}.${two(d.getMinutes())}.${two(d.getSeconds())} ${who.replace(/[^\p{L}\p{N} _-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 50) || 'Görüşme'}.txt`;
  const r = c.report;
  const part = (h, l) => (l.length ? ['', h, ...l.map((x) => `- ${x}`)] : []);
  const by = { them: c.practice ? 'Sen (prova)' : who, ada: 'Ada', owner: "Senden Ada'ya" };
  const text = [
    `${who} · ${d.toLocaleString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', weekday: 'long', hour: '2-digit', minute: '2-digit' })}`,
    `Süre: ${clock(c.ms)}`, ...(c.goal ? [`Konu: ${c.goal}`] : []),
    '', 'ÖZET', r.ozet, ...part('SENDEN BEKLENEN', r.beklenenler), ...part('ÖĞRENİLENLER', r.ogrenilenler), ...part('AÇIK KALAN', r.acik),
    '', 'KONUŞMA', ...c.lines.map((l) => `${l.t === undefined ? '' : `[${clock(Math.max(0, l.t))}] `}${by[l.from]}: ${l.text}`), '',
  ].join('\r\n');
  return { name, text };
}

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
      end: () => this.end(),
      finish: () => { if (this.call) this.call.finish('gone'); },
      now: () => { if (this.call) return this.call.hello(); return null; },
      drop: (id) => { for (const c of this.list()) if ((id === 'all' || c.id === id) && c.file) shell.trashItem(path.join(d.folder, c.file)).catch(() => {}); d.store.set({ calls: id === 'all' ? [] : this.list().filter((c) => c.id !== id) }); d.store.saveNow(); return this.list(); },
      copy: (t) => clipboard.writeText(String(t).slice(0, 50000)),
      echo: () => { if (this.call) { this.call.echo = true; d.diag('görüşme', 'kendi sesi süzülemedi, sözlerden ayıklanıyor'); } },
      folder: () => this.openFolder(),
      file: async (id) => { const c = this.list().find((x) => x.id === id); if (!c) throw new Error('Kayıt bulunamadı'); const f = path.join(d.folder, c.file || ''); if (!c.file || !fs.existsSync(f)) this.keep(c); const e = await shell.openPath(path.join(d.folder, c.file)); if (e) throw new Error(e); },
      cable: () => shell.openExternal('https://vb-audio.com/Cable/'),
    };
  }

  /** by hand: while it rings simply give up, later say goodbye first */
  end() { const c = this.call; if (!c) return; if (!c.met) c.finish('cancel'); else c.goodbye(); }

  // The programs that hold the microphone now. When the one with the call lets go, the call is over.
  callers(names) {
    clearTimeout(this.gone);
    if (!this.call || this.call.o.practice) return;
    if (names.length) { this.seen = true; return; }
    if (this.seen) this.gone = setTimeout(() => { if (this.call) this.call.finish(this.call.met ? 'hangup' : 'nobody'); }, 2500);
  }

  // Windows' default microphone becomes the cable for the length of the call, so nothing has to be chosen in the call program
  async lend() {
    const r = await this.d.mic(['cable']).catch(() => null);
    if (r && r.was && r.was.length && !r.was.includes(r.cable)) { this.d.store.set({ mics: r.was }); this.d.store.saveNow(); }
    if (!r || !r.ok) { this.d.diag('görüşme', `mikrofon değişmedi: ${(r && r.error) || ''}`); return false; }
    return true;
  }
  /** also at the next start, if Ada was closed in the middle of a call */
  async giveBack() {
    const was = this.d.store.get().mics;
    if (!was) return;
    await this.d.mic(['back', ...was]).catch(() => null);
    this.d.store.set({ mics: null });
    this.d.store.saveNow();
  }

  /** the whole talk as a file in Belgeler, so it can be read without Ada */
  keep(c) {
    try {
      const f = callFile(c);
      fs.mkdirSync(this.d.folder, { recursive: true });
      fs.writeFileSync(path.join(this.d.folder, f.name), `\ufeff${f.text}`);
      c.file = f.name;
    } catch (e) { this.d.diag('görüşme', `dosyaya yazılamadı: ${e.message}`); }
  }
  /** the calls from before there were files */
  keepOld() { const old = this.list().filter((c) => !c.file && c.report); if (!old.length) return; old.forEach((c) => this.keep(c)); this.d.store.set({ calls: this.list() }); this.d.store.saveNow(); }
  async openFolder() { fs.mkdirSync(this.d.folder, { recursive: true }); const e = await shell.openPath(this.d.folder); if (e) throw new Error(e); }

  list() { return d2(this.d.store.get().calls); }
  get on() { return !!this.call; }
  get isOpen() { return !!this.win && !this.win.isDestroyed(); }
  send(m) { if (this.isOpen) this.win.webContents.send('call:event', m); }

  // ---- the task told by voice. Only what is really missing is asked, then Ada gets going by itself.
  async plan({ who, goal, practice }, said) {
    if (this.call) throw new Error('Bir görüşme zaten sürüyor');
    if (!this.d.liveKey()) throw new Error('Önce Ayarlar, Sesli asistan bölümünden Deepgram anahtarını ekle');
    this.d.quiet(true);            // a song would answer the questions
    this.open(null, true);
    const name = (this.d.store.get().last || {}).owner || this.d.ownerName();
    this.brief = { who, goal: goal || (who ? CHAT : ''), practice, language: /ingilizce/i.test(String(said || '')) ? 'en' : 'tr', owner: name };
    return this.next();
  }
  run(js) { return this.win.webContents.executeJavaScript(js, true); }
  async next() {
    const b = this.brief;
    b.until = Date.now() + 60 * 1000;
    clearTimeout(this.forget);
    this.forget = setTimeout(() => { if (this.brief === b) { this.brief = null; if (!this.call) this.d.quiet(false); } }, 61000);
    const asks = (step, say) => { b.step = step; return { say, card: true, speak: 'always' }; };
    if (!b.goal) return asks('goal', 'Kiminle, ne konuşayım?');
    if (!b.owner) return asks('owner', 'Karşı tarafa kimin adına konuştuğumu söyleyeyim? Adını söyle.');
    this.brief = null;
    const cable = await this.run('cable()').catch((e) => { this.d.diag('görüşme', `ses aygıtları: ${e.message}`); return false; });
    const practice = !!b.practice || !cable;
    this.going = this.run(`byVoice(${JSON.stringify({ who: b.who, goal: b.goal, owner: b.owner, language: b.language, practice })})`)
      .then((bad) => { if (bad) { this.d.quiet(false); this.d.tell('Görüşme başlayamadı', bad, true); } }, (e) => this.d.diag('görüşme', e.message));
    if (practice) return { started: true, say: b.practice ? 'Prova başlıyor, karşıdaki sensin' : 'Bilgisayarda sanal mikrofon yok, seninle prova yapıyorum', card: true };
    return { started: true, say: `${b.who ? `${b.who} ile` : 'Karşı tarafla'} ben konuşacağım. Aramayı başlat, karşıdaki konuşunca başlarım. Bitene kadar seni dinlemiyorum.`, card: true };
  }
  /** an answer to one of those questions, or null */
  async answer(said, soon) {
    const b = this.brief;
    if (!b || this.call) return null;
    if (Date.now() > b.until) { this.brief = null; return null; }
    if (briefWord(said) === 'no') { this.brief = null; this.d.quiet(false); if (this.isOpen) this.win.close(); return { say: 'Vazgeçtim' }; }
    if (soon) return { wait: true };           // a task may have pauses in it
    const t = String(said).replace(/^\s*ada\b[\s,.:!]*/iu, '').trim();
    if (t.length < 2) return null;
    if (b.step === 'owner') b.owner = t.replace(/^(?:benim )?(?:adım|ismim)\s+/iu, '').replace(/[.!?]+$/, '').slice(0, 60);
    else { const x = briefOf(t); b.who = b.who || x.who; b.goal = x.goal || (x.who ? CHAT : t); }
    return this.next();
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
    this.seen = false;
    const key = this.d.liveKey();
    if (!key) throw new Error('Önce Ayarlar, Sesli asistan bölümünden Deepgram anahtarını ekle');
    const s = (x, n) => String(x || '').replace(/\s+/g, ' ').trim().slice(0, n);
    const language = o.language === 'en' ? 'en' : 'tr';
    const v = VOICES[language].some(([id]) => id === o.voice) ? o.voice : VOICES[language][0][0];
    const c = new Call({ key, voice: v, language, who: s(o.who, 120), goal: s(o.goal, 2000), facts: s(o.facts, 3000), owner: s(o.owner, 60), practice: !!o.practice, style: this.d.style ? this.d.style(s(o.who, 120)) : [] });
    this.d.store.set({ last: { owner: s(o.owner, 60), voice: v, language, out: s(o.out, 200), hear: o.hear !== false } });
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
      clearTimeout(this.gone);
      this.giveBack();
      this.d.quiet(false);
      if (!r.report) {
        this.d.changed(null);
        this.send({ end: null });
        this.d.tell('Görüşme olmadı', r.why === 'cancel' || r.why === 'closed' ? 'Vazgeçtim, seni yine dinliyorum.' : 'Kimse cevap vermedi.', false, true);
        return;
      }
      const entry = { id: randomUUID(), at: Date.now() - r.ms, ms: r.ms, who: c.o.who, goal: c.o.goal, practice: c.o.practice, why: r.why, report: r.report, lines: r.lines.map(({ from, text, at }) => ({ from, text, t: at - c.at })) };
      this.keep(entry);
      this.d.store.set({ calls: [entry, ...this.list()].slice(0, KEEP) });
      this.d.store.saveNow();
      this.d.changed(null);
      this.send({ end: entry });
      this.d.tell(entry.who ? `${entry.who} ile görüşme bitti` : 'Görüşme bitti', reportText(r.report));
    });
    this.d.quiet(true);
    this.d.changed({ who: c.o.who || 'Görüşme', wait: !c.o.practice });
    c.on('state', (s) => { if (s !== 'wait' && !c.told) { c.told = true; this.d.changed({ who: c.o.who || 'Görüşme', wait: false }); } });
    try { if (!c.o.practice) await this.lend(); await c.start(); } catch (e) { this.call = null; this.giveBack(); this.d.quiet(false); this.d.changed(null); c.over = true; c.removeAllListeners(); clearTimeout(c.cap); c.stt.stop(); c.speaker.stop(); c.claude.stop(); throw e; }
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

  stop() { clearTimeout(this.gone); this.giveBack(); if (this.call) { const c = this.call; this.call = null; c.over = true; c.removeAllListeners(); c.stt.stop(); c.speaker.stop(); c.claude.stop(); } }
}
const d2 = (l) => (Array.isArray(l) ? l : []);

module.exports = { CallWindow, callFile };
