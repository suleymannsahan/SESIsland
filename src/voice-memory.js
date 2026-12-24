'use strict';
// What the assistant remembers for the user:
//  - Shortcuts: one phrase that runs several commands ("ders modu" -> open Chrome, open Spotify…).
//  - Learned: how Claude did a request before. The next time it gets those steps as a hint; when it did
//    them the same way twice, Ada repeats them by itself, without asking Claude.
// Both live in files in Ada's own folder and can be seen and removed in Settings.
const { fold, plan, forMe, isStop, isOff, yesNo, sentence } = require('./voice-intents');
const { wordRisk } = require('./voice-risk');

const MAX_STEPS = 12;
const key = (s) => fold(sentence(s)).replace(/[^a-z0-9%\s]+/g, ' ').replace(/\s+/g, ' ').trim();

class Shortcuts {
  constructor(store) { this.store = store; }
  list() { return this.store.get().list || []; }

  save(name, steps) {
    const n = String(name || '').replace(/["“”<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
    const list = (Array.isArray(steps) ? steps : String(steps || '').split('\n')).map((s) => String(s).trim().slice(0, 300)).filter(Boolean).slice(0, MAX_STEPS);
    if (key(n).length < 3) throw new Error('Kısayola en az üç harfli bir ad ver');
    if (isStop(n) || isOff(n) || yesNo(n) !== null) throw new Error('Bu söz zaten kullanılıyor, başka bir ad seç');
    if (!list.length) throw new Error('En az bir komut yaz');
    const item = { name: n, steps: list };
    const others = this.list().filter((x) => key(x.name) !== key(n));
    if (others.length >= 40) throw new Error('En fazla 40 kısayol olur');
    this.store.set({ list: [...others, item] });
    this.store.saveNow();
    return item;
  }

  remove(name) {
    const was = this.list();
    const rest = was.filter((x) => key(x.name) !== key(name));
    this.store.set({ list: rest });
    this.store.saveNow();
    return rest.length < was.length;
  }

  /** "ders modu", "ders modunu aç", "ders moduna geç" -> the shortcut, or null */
  match(text) {
    const t = key(text);
    if (!t) return null;
    return this.list().find((x) => {
      const n = key(x.name);
      if (t === n) return true;
      if (!t.startsWith(n)) return false;
      return /^(?: ?[a-z]{1,3})? (?:ac|baslat|calistir|yap|uygula|gec|kur)$/.test(t.slice(n.length));
    }) || null;
  }

  /** "ders modu deyince Chrome'u aç, Spotify'ı aç ve sesi 30 yap" -> { name, steps } or null.
   *  loose: said on purpose, so commands that are not understood here are kept for Claude */
  static teach(text, ctx, loose) {
    const m = /^(?:bundan sonra\s+|artık\s+|bundan böyle\s+)?(?:ben\s+)?["“]?(.{2,40}?)["”]?\s+(?:deyince|dediğimde|dersem|dediğim zaman)[,:]?\s+(.{3,})$/iu.exec(sentence(text));
    if (!m) return null;
    const known = (s) => !!plan(s, ctx) || forMe(s) === 'yes';
    const parts = m[2].split(/\s*,\s*(?:ve\s+|sonra\s+)?|\s+(?:ve(?:\s+sonra)?|ardından|sonra)\s+/iu).map((s) => s.trim()).filter(Boolean);
    // "Chrome'u, Spotify'ı ve notları aç": the verb at the end belongs to all of them
    for (let i = parts.length - 2; i >= 0; i--) {
      const verb = parts[i + 1].split(/\s+/).pop();
      if (!known(parts[i]) && plan(`${parts[i]} ${verb}`, ctx)) parts[i] = `${parts[i]} ${verb}`;
    }
    if (parts.length <= MAX_STEPS && parts.every(known)) return { name: m[1], steps: parts };
    return loose ? { name: m[1], steps: [m[2]] } : null;
  }

  /** "ders modu kısayolunu sil" -> the name, or '' */
  static forget(text) {
    const m = /^["“]?(.{2,40}?)["”]?\s+(?:kısayolunu|kısa yolunu)\s+(?:sil|unut|kaldır)$/iu.exec(sentence(text));
    return m ? m[1] : '';
  }
}

// Sentences that ask to do something, not to tell something: only these are repeated without Claude.
const DOING = /\b(?:ac|kapat|baslat|gec|cal|tikla|bas|gir|git|goster|kaydet|yenile|degistir|ayarla|durdur|getir|calistir|yap|al)$/;
const FAILED = /yapamad|acamad|bulamad|olmadi|basaramad|ulasamad|gerekiyor|gerekli|giris yap|izin ver|engellen|misin|mi$|\?$/;
const EASY = ['launch', 'url', 'press', 'keys'];

class Learned {
  constructor(store) { this.store = store; this.last = null; }
  list() { return this.store.get().list || []; }
  save(list) { this.store.set({ list }); }
  find(text) { const k = key(text); return this.list().find((x) => x.key === k) || null; }
  /** the same wish in other words, done before */
  near(text) { const s = require('./voice-grow').sig(text); return s ? this.list().filter((x) => require('./voice-grow').sig(x.text) === s).sort((a, b) => b.times - a.times)[0] || null : null; }

  /** steps: what ScreenMcp noted; clean: nothing but Ada's own screen tools was used */
  learn(text, steps, { say = '', clean = true } = {}) {
    const k = key(text);
    if (!k || !clean || !steps.length || steps.length > MAX_STEPS || FAILED.test(fold(say).trim())) return null;
    // steps that can't be taken back are thought through again every time
    if (steps.some((s) => s.do === 'other' || wordRisk(s.name || '') || wordRisk(s.what || ''))) return null;
    const neat = steps.map(({ do: d, name, url, keys, button, count }) => JSON.parse(JSON.stringify({ do: d, name, url, keys, button, count })));
    const old = this.find(text) || this.near(text);
    const same = !!old && JSON.stringify(old.steps) === JSON.stringify(neat);
    const item = { key: k, text: String(sentence(text)).slice(0, 200), steps: neat, times: same ? old.times + 1 : 1, at: Date.now() };
    this.save([item, ...this.list().filter((x) => x.key !== k)].slice(0, 60));
    this.last = { key: k, at: Date.now() };
    return item;
  }

  /** Steps to repeat without Claude, or null. */
  ready(text) {
    const x = [this.find(text), this.near(text)].find((y) => y && y.times >= 2);
    if (!x || x.times < 2 || !DOING.test(x.key) || !x.steps.every((s) => EASY.includes(s.do))) return null;
    this.last = { key: x.key, at: Date.now() };
    return x.steps;
  }

  /** The steps as a sentence for Claude. What was typed is never kept, only that something was. */
  hint(text) {
    const x = this.find(text) || this.near(text);
    if (!x) return '';
    const say = (s) => ({ launch: `open_app ${s.name}`, url: `open_url ${s.url}`, press: `click "${s.name}"`, keys: `press_keys ${s.keys}`, type: 'type_text (metin bu cümleden)' })[s.do];
    return `[ipucu: bu isteği daha önce şu adımlarla yaptın: ${x.steps.map(say).join(' → ')}. Ekran uygunsa aynı yolu kullan.] `;
  }

  drop(k) { this.save(this.list().filter((x) => x.key !== k)); }
  /** "öyle değil": forgets what was learned or repeated just now. */
  undo() {
    const l = this.last;
    this.last = null;
    if (!l || Date.now() - l.at > 2 * 60000 || !this.list().some((x) => x.key === l.key)) return false;
    this.drop(l.key);
    return true;
  }
}
const isWrong = (text) => /^(?:oyle degil|yanlis(?: yaptin| oldu| bu)?|bunu unut|boyle yapma)$/.test(key(text));

module.exports = { FAILED, Shortcuts, Learned, isWrong, key };
