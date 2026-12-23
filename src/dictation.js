'use strict';
// Dictation: what is said is written where the cursor is, until "dikteyi bitir". Everything here is plain
// text work (what to write, what was a spoken instruction), so it can be tested without a window.
const { fold, useDraft } = require('./voice-intents');

const flat = (s) => fold(s).replace(/[^a-z0-9\s]+/g, ' ').replace(/\s+/g, ' ').trim();
const isOff = (s) => /^(?:ada )?(?:dikteyi (?:bitir|kapat|durdur|birak)|dikte (?:bitti|bitsin|kapat)|yazmayi (?:bitir|birak|durdur|kes)|dinlemeyi birak)$/.test(flat(s));

// said alone, these are done instead of written
const SPOKEN = [
  [/^(?:yeni satir|alt satir|alt satira gec|satir basi)$/, { keys: 'shift+enter', fresh: true }],
  [/^(?:yeni paragraf|paragraf basi)$/, { keys: 'shift+enter', times: 2, fresh: true }],
  [/^(?:(?:son|bu) cumleyi sil|(?:bunu|onu|son yazdigini) sil|geri al)$/, { erase: true }],
  [/^enter a bas$/, { keys: 'enter', fresh: true }],
  [/^nokta$/, { glue: '.' }], [/^virgul$/, { glue: ',' }], [/^soru isareti$/, { glue: '?' }], [/^unlem(?: isareti)?$/, { glue: '!' }], [/^iki nokta(?: ust uste)?$/, { glue: ':' }],
];

const bare = (w) => flat(w);
/** "perşembe günü, pardon cuma günü beşte" -> "cuma günü beşte" */
function selfCorrect(text) {
  // "yok" and "hayır" are ordinary words too: only after a comma or a stop, and followed by the right one
  const m = /^(.*?\S)(?:[,.;…]\s*(?:yok yok|yok|hayır|yo)|[,.;…]?\s+(?:pardon|düzeltiyorum|daha doğrusu|yanlış oldu))[,.]?\s+(.+)$/isu.exec(text);
  if (!m) return text;
  const before = m[1].split(/\s+/);
  const after = m[2].split(/\s+/);
  let n = 1;
  // the word that is said again shows how far back the correction goes
  for (let i = 2; i <= 4 && i <= before.length && i <= after.length; i++) if (bare(after[i - 1]) === bare(before[before.length - 1])) { n = i; break; }
  const kept = before.slice(0, -n);
  const first = !kept.length ? after[0][0].toLocaleUpperCase('tr') + after[0].slice(1) : after[0];
  return selfCorrect([...kept, first, ...after.slice(1)].join(' '));
}
function clean(text) {
  let t = String(text || '').replace(/\s+/g, ' ').trim();
  t = t.replace(/(^|[\s,.])(?:e{2,}|ı{2,}|ii{2,}|a{3,}|h?m{2,}|ı+h+|e+h+|hım+)(?=$|[\s,.…])[,.…]*/giu, '$1').replace(/(^|[,.]\s*)şey,\s*/giu, '$1');
  t = selfCorrect(t.replace(/\s+([,.;:!?])/g, '$1').replace(/^[,.\s]+/, '').replace(/([,.])\1+/g, '$1').replace(/\s+/g, ' ').trim());
  return t && t[0].toLocaleUpperCase('tr') !== t[0] && /^[^a-zçğıöşü]/.test(String(text).trim()) ? t[0].toLocaleUpperCase('tr') + t.slice(1) : t;
}

class Dictation {
  constructor() { this.last = []; this.fresh = true; this.n = 0; }
  /** one spoken piece -> { off } | { keys, times } | { type } (backspaces included) | null */
  take(said) {
    if (isOff(said)) return { off: true };
    // the words that started it, heard a second time
    if (/^(?:ada )?dikteyi? (?:baslat|ac)$/.test(flat(said))) return null;
    const cmd = SPOKEN.find(([re]) => re.test(flat(said)));
    if (cmd) {
      const c = cmd[1];
      if (c.erase) { const w = this.last.pop(); if (!w) return null; this.fresh = w.fresh; return { type: '\b'.repeat([...w.text].length) }; }
      if (c.glue) {
        const w = this.last[this.last.length - 1];
        if (!w) return null;
        // the speech service may have closed the sentence itself already
        const had = /[.,?!:]$/.test(w.text);
        w.text = (had ? w.text.slice(0, -1) : w.text) + c.glue;
        return { type: (had ? '\b' : '') + c.glue };
      }
      this.last = [];
      this.fresh = true;
      return { keys: c.keys, times: c.times || 1 };
    }
    const t = clean(said);
    if (!t) return null;
    const text = (this.fresh ? '' : ' ') + t;
    this.last = [...this.last, { text, fresh: this.fresh }].slice(-20);
    this.fresh = false;
    this.n += t.split(' ').length;
    return { type: text };
  }
}

// ---- a first draft: "buraya hocaya gecikeceğimi anlatan kısa bir mail yaz"
const THING = 'mail|e-?posta|mesaj|dilekçe|paragraf|metin|yazı|cevap|yanıt|açıklama|gönderi|davet(?:iye)?|teşekkür(?: mesajı)?|başlık|tanıtım|özgeçmiş|ön yazı|duyuru|liste|şiir|hikaye|yorum';
/** -> { ask, here } : here = the user said where ("buraya", "taslak"), so it is surely a draft */
function draft(raw) {
  let m = /^(?:bana\s+)?taslak\s+(?:yaz|hazırla)[:,]?\s+(.{6,})$/iu.exec(raw) || /^(.{6,}?)\s+(?:için\s+)?(?:bir\s+)?taslak\s+(?:yaz|hazırla|çıkar)$/iu.exec(raw);
  if (m) return { ask: m[1], here: true };
  m = new RegExp(`^(buraya\\s+|şuraya\\s+)?(.*?(?:^|\\s)(?:${THING})(?:sı|si|su|sü|ı|i|u|ü)?)\\s+yaz(?:ar mısın|sana)?$`, 'iu').exec(raw);
  return m && m[2].split(/\s+/).length >= 3 ? { ask: m[2], here: !!m[1] } : null;
}
const draftPrompt = (ask, name) => `İş: Şu isteğe göre göndermeye hazır, doğal bir metin yaz: “${ask}”. İstek hangi dildeyse ya da hangi dili istiyorsa o dilde yaz. Bilmediğin bir bilgiyi uydurma, yerine köşeli parantez içinde ne yazılacağını koy.${name ? ` Yazan kişinin adı ${name}; imza gerekiyorsa kullan.` : ''}\n<metin>\n</metin>`;

useDraft(draft);

module.exports = { Dictation, clean, selfCorrect, isOff, draft, draftPrompt };
