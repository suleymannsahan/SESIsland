'use strict';
// Turns a spoken Turkish sentence into actions Ada can run by itself, at once and offline:
//   "sesi 30 yap" · "Chrome'u aç" · "sonraki şarkı" · "15 dakika sayaç kur" · "pencereyi küçült"
// plan(text, { apps }) returns a list of actions, or null when Claude should handle the sentence.
// It is strict on purpose: a sentence that is only half understood goes to Claude, never to a guess.
const AdaTime = require('./renderer/timeparse');

const fold = (s) => String(s || '').toLocaleLowerCase('tr').replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g')
  .replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c').normalize('NFD').replace(/[\u0300-\u036f]/g, '');

// "açar mısın", "açabilir misin", "açsana", "açın" -> "aç" (on folded text)
const VERBS = { ac: 'acar', kapat: 'kapatir', kis: 'kisar', artir: 'artirir', azalt: 'azaltir', yukselt: 'yukseltir', dusur: 'dusurur', durdur: 'durdurur', duraklat: 'duraklatir', cal: 'calar', gec: 'gecer', baslat: 'baslatir', kur: 'kurar', yap: 'yapar', ara: 'arar', kucult: 'kucultur', buyut: 'buyutur', kilitle: 'kilitler', bitir: 'bitirir', goster: 'gosterir' };
function plainVerbs(t) {
  for (const [v, aorist] of Object.entries(VERBS)) {
    t = t.replace(new RegExp(`\\b(?:${aorist}|${v}(?:y?[ae]bilir)) m[iu]s[iu]n(?:[iu]z)?\\b`, 'g'), v)
      .replace(new RegExp(`\\b${v}(?:sana|sene|iver|uver|(?:y?[iu]n)(?:[iu]z)?)\\b`, 'g'), v);
  }
  return t.replace(/\barttir\b/g, 'artir').replace(/ (?:bakalim|bakayim|hemen|hadi|artik)$/, '');
}

const NUM = { sifir: 0, bir: 1, iki: 2, uc: 3, dort: 4, bes: 5, alti: 6, yedi: 7, sekiz: 8, dokuz: 9, on: 10, yirmi: 20, otuz: 30, kirk: 40, elli: 50, altmis: 60, yetmis: 70, seksen: 80, doksan: 90, yuz: 100 };
// "yirmi beş" -> "25" (whole words only; "bir" alone stays a word unless a unit follows)
function digits(t) {
  return t.replace(/\b(on|yirmi|otuz|kirk|elli|altmis|yetmis|seksen|doksan)(?: (bir|iki|uc|dort|bes|alti|yedi|sekiz|dokuz))?\b/g, (_, a, b) => String(NUM[a] + (b ? NUM[b] : 0)))
    .replace(/\b(iki|uc|dort|bes|alti|yedi|sekiz|dokuz)\b/g, (w) => String(NUM[w]))
    .replace(/\bbir (?=(saniye|dakika|dk|saat)\b)/g, '1 ');
}

const clean = (s) => String(s || '').replace(/[\s.!?…,;:]+$/g, '').replace(/^[\s"“'.,-]+/, '').replace(/\s+/g, ' ').trim();
// words around the command that carry no meaning
const stripPolite = (s) => {
  let t = clean(s).replace(/^(?:(?:hey|selam|merhaba|tamam)[,\s]+)?ada[,!.\s]+/iu, '');
  for (let i = 0; i < 3; i++) t = t.replace(/^(?:lütfen|hadi|şimdi|hemen|tamam|peki|ya|bana|benim için|bir zahmet)[,\s]+/iu, '').replace(/[,\s]+(?:lütfen|tamam mı|olur mu|ya|bakalım|bakayım|hemen|artık)$/iu, '');
  return clean(t);
};

const SITES = {
  youtube: 'https://www.youtube.com/', gmail: 'https://mail.google.com/', google: 'https://www.google.com/', github: 'https://github.com/',
  'google drive': 'https://drive.google.com/', drive: 'https://drive.google.com/', classroom: 'https://classroom.google.com/', 'google classroom': 'https://classroom.google.com/',
  claude: 'https://claude.ai/', instagram: 'https://www.instagram.com/', twitter: 'https://x.com/', linkedin: 'https://www.linkedin.com/',
  chatgpt: 'https://chatgpt.com/', gemini: 'https://gemini.google.com/', reddit: 'https://www.reddit.com/', twitch: 'https://www.twitch.tv/', trendyol: 'https://www.trendyol.com/',
  hepsiburada: 'https://www.hepsiburada.com/', sahibinden: 'https://www.sahibinden.com/', amazon: 'https://www.amazon.com.tr/', vikipedi: 'https://tr.wikipedia.org/', 'eksi sozluk': 'https://eksisozluk.com/',
  haritalar: 'https://www.google.com/maps', 'google haritalar': 'https://www.google.com/maps', 'google maps': 'https://www.google.com/maps',
  netflix: 'https://www.netflix.com/', whatsapp: 'https://web.whatsapp.com/', 'google takvim': 'https://calendar.google.com/',
};
const ALIASES = {
  'vs code': ['visual studio code'], vscode: ['visual studio code'], 'hesap makinesi': ['hesap makinesi', 'calculator'],
  'not defteri': ['not defteri', 'notepad'], 'dosya gezgini': ['dosya gezgini', 'file explorer'], terminal: ['terminal', 'windows terminal'],
  'gorev yoneticisi': ['gorev yoneticisi', 'task manager'], ayarlar: ['ayarlar', 'settings'], paint: ['paint'], chrome: ['google chrome'], edge: ['microsoft edge'],
  word: ['word', 'microsoft word'], excel: ['excel', 'microsoft excel'], powerpoint: ['powerpoint', 'microsoft powerpoint'],
};

// The name in "Chrome'u", "hesap makinesini", "Spotify": forms to look up, best first.
function nameForms(raw) {
  const f = fold(raw).replace(/\b(?:uygulamasi(?:ni)?|programi(?:ni)?|sitesi(?:ni)?)$/, '').trim();
  const out = [f.replace(/['’][a-z]+$/, '')];
  if (!/['’]/.test(f)) {
    if (/n[iu]$/.test(f)) out.push(f.slice(0, -2));
    if (/y[iu]$/.test(f)) out.push(f.slice(0, -2));
    if (/[iu]$/.test(f)) out.push(f.slice(0, -1));
  }
  return [...new Set(out.map((x) => x.trim()).filter((x) => x.length >= 2))];
}
function findApp(raw, apps) {
  const list = (apps || []).map((name) => ({ name, f: fold(name) }));
  for (const form of nameForms(raw)) {
    for (const want of (Object.hasOwn(ALIASES, form) ? ALIASES[form] : [form])) {
      const hit = list.find((a) => a.f === want)
        || (want.length >= 3 && list.filter((a) => a.f.startsWith(want + ' ')).sort((a, b) => a.f.length - b.f.length)[0])
        || (want.length >= 3 && list.filter((a) => (` ${a.f} `).includes(` ${want} `)).sort((a, b) => a.f.length - b.f.length)[0]);
      if (hit) return { do: 'launch', name: hit.name };
    }
  }
  for (const form of nameForms(raw)) if (Object.hasOwn(SITES, form)) return { do: 'url', url: SITES[form], name: form };
  // "trendyol.com'u", "trendyol nokta com"
  const host = fold(raw).replace(/\s+nokta\s+/g, '.').replace(/['’][a-z]+$/, '').replace(/ (?:sitesi(?:ni)?|adresi(?:ni)?)$/, '');
  if (/^(?:[a-z0-9-]+\.)+(?:com|net|org|edu|gov|tr|io|dev|app|ai|co|me|tv)$/.test(host)) return { do: 'url', url: `https://${host}/`, name: host };
  return null;
}

// "Kaydet'e", "gönder düğmesine", "Yeni proje yazısına" -> the names to look for on the screen, best first
const PART = /\s+(?:düğme|buton|tuş|yazı|kutu|kutucuğ|link|bağlantı|sekme|simge|ikon|seçeneğ|menü|resim)[\p{L}]*$/iu;
function targetForms(raw) {
  const base = clean(raw).replace(PART, '').replace(/^(?:şu|bu|oradaki|ekrandaki)\s+/iu, '');
  const out = [base.replace(/['’]\p{L}+$/u, '')];
  if (!/['’]\p{L}+$/u.test(base)) {
    if (/n?[ıiuü]?n[ae]$/iu.test(base)) out.push(base.replace(/n[ae]$/iu, ''), base.replace(/[ıiuü]n[ae]$/iu, ''), base.replace(/s[ıiuü]n[ae]$/iu, ''));
    if (/y[aeıiuü]$/iu.test(base)) out.push(base.slice(0, -2));
    if (/[aeıiuü]$/iu.test(base)) out.push(base.slice(0, -1));
  }
  return [...new Set(out.map((x) => x.trim()).filter((x) => x.length >= 2))];
}
const KEYNAMES = { enter: 'enter', entir: 'enter', escape: 'esc', eskeyp: 'esc', esc: 'esc', tab: 'tab', bosluk: 'space', space: 'space', delete: 'delete', sil: 'delete', backspace: 'backspace' };
const keys = (k, say) => () => ({ do: 'keys', keys: k, say });

function timerFrom(t) {
  // folded, digits done: "15 dakika sayac kur", "10 dakika sonra haber ver", "yarim saat zamanlayici"
  let s = t.replace(/\byarim saat(?:lik)?\b/g, '30 dakika').replace(/\b(\d+) bucuk saat(?:lik)?\b/g, '$1 saat 30 dakika').replace(/\bbir bucuk saat(?:lik)?\b/g, '1 saat 30 dakika')
    .replace(/\b(saniye|dakika|saat|dk|sn)(?:lik|luk|lig|ya|ye|a|e)(?:ina|ine)?\b/g, '$1');
  const wants = /\b(sayac|zamanlayici|alarm|kronometre kur|haber ver|uyar|hatirlat)/.test(s);
  if (!wants) return null;
  let m = /^(?:(?:bana|sayac|zamanlayici|alarm)\s+)*((?:\d+\s*(?:saniye|sn|dakika|dk|saat)\s*)+)(?:sonra(?:ya|sina)?\s+)?(?:icin\s+)?(?:bir\s+)?(?:sayac|zamanlayici|alarm|haber ver|uyar|hatirlat)?(?:\s+(?:kur|baslat|koy))?$/.exec(s);
  if (m) {
    const r = AdaTime.parse(m[1].trim());
    return r && r.kind === 'timer' ? { do: 'timer', timer: { kind: 'timer', ms: r.ms, label: '' } } : null;
  }
  s = s.replace(/['’](?:[a-z]+)/g, '');
  m = /^(?:alarm(?: kur)?\s+)?(sabah|aksam|gece|ogleden sonra|yarin sabah|yarin)?\s*(?:saat\s+)?(\d{1,2})(?:[:. ](\d{2}))?(\s+bucu(?:k|ga))?(?:\s?(?:ye|ya|e|a))?(?:\s+(?:icin\s+)?(?:bir\s+)?alarm)?(?:\s+(?:kur|koy))?$/.exec(s);
  if (!m || !/\balarm\b/.test(s)) return null;
  let h = Number(m[2]);
  if (/aksam|ogleden/.test(m[1] || '') && h < 12) h += 12;
  if (h === 24) h = 0;
  const r = AdaTime.parse(`alarm ${h}:${m[4] ? '30' : m[3] || '00'}`);
  if (!r) return null;
  if (/yarin/.test(m[1] || '')) { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(h, m[4] ? 30 : Number(m[3] || 0), 0, 0); r.at = d.getTime(); }
  return { do: 'timer', timer: { kind: 'alarm', at: r.at, label: '' } };
}

// "10 dakika sonra çayı hatırlat", "akşam 6'da annemi aramayı hatırlat": the time and what it is about
const HOURS = 'on bir|on iki|bir|iki|uc|dort|bes|alti|yedi|sekiz|dokuz|on';
function reminderFrom(raw) {
  const label = (s) => clean(s).slice(0, 60);
  let m = /^(.+?)\s+sonra(?:ya)?\s+(?:bana\s+)?(.+?)\s+hatırlat\p{L}*(?:\s+m[ıi]s[ıi]n)?$/iu.exec(raw);
  if (m) { const r = timerFrom(`${digits(fold(m[1]))} sonra hatirlat`); if (r && r.timer.kind === 'timer') return { do: 'timer', timer: { ...r.timer, label: label(m[2]) } }; }
  m = /^((?:yarın\s+)?(?:sabah\s+|akşam\s+|gece\s+)?(?:saat\s+)?(?:\d{1,2}(?:[:.]\d{2})?|\p{L}+(?:\s+iki|\s+bir)?)(?:\s+buçuk)?['’]?(?:da|de|ta|te))\s+(?:bana\s+)?(.+?)\s+hatırlat\p{L}*(?:\s+m[ıi]s[ıi]n)?$/iu.exec(raw);
  if (!m) return null;
  let t = fold(m[1]).replace(/['’]?(?:da|de|ta|te)$/, '');
  t = t.replace(new RegExp(`\\b(${HOURS})(?= bucuk$|$)`), (w) => String(w.split(' ').reduce((n, x) => n + NUM[x], 0)));
  const r = timerFrom(`${t} alarm`);
  return r && r.timer.kind === 'alarm' ? { do: 'timer', timer: { ...r.timer, label: label(m[2]) } } : null;
}

const FOLDERS = { indirilenler: 'downloads', indirilen: 'downloads', 'indirilenler klasoru': 'downloads', indirmeler: 'downloads', belgeler: 'documents', belgelerim: 'documents', resimler: 'pictures', resimlerim: 'pictures', videolar: 'videos', videolarim: 'videos' };
const FOLDER_SAY = { downloads: 'İndirilenler', documents: 'Belgeler', pictures: 'Resimler', videos: 'Videolar' };
const PAGES = [
  [/^(?:wi ?-?fi|kablosuz|internet|ag)$/, 'network-wifi', 'Wi-Fi ayarları'], [/^bluetooth$/, 'bluetooth', 'Bluetooth ayarları'], [/^(?:ekran|goruntu)$/, 'display', 'Ekran ayarları'],
  [/^ses$/, 'sound', 'Ses ayarları'], [/^(?:guncelleme|windows update)$/, 'windowsupdate', 'Güncelleme ayarları'], [/^(?:pil|guc|batarya)$/, 'powersleep', 'Güç ayarları'],
  [/^bildirim$/, 'notifications', 'Bildirim ayarları'], [/^uygulama$/, 'appsfeatures', 'Uygulama ayarları'], [/^mikrofon$/, 'privacy-microphone', 'Mikrofon ayarları'], [/^depolama$/, 'storagesense', 'Depolama ayarları'],
];

const RULES = [
  // ---- brightness
  [/^(?:ekran(?:in)? )?parlakli(?:k|gi|gini) (?:yuzde |% ?)?(\d{1,3})(?:['’]?(?:e|a|ye|ya|i|u|yi))? (?:yap|ayarla|getir|cikar|cek|dusur|indir|al|kis|yukselt|olsun)$/, (m) => (Number(m[1]) <= 100 ? { do: 'bright', to: Number(m[1]) } : null)],
  [/^(?:ekran(?:in)? )?parlakli(?:k|gi|gini) (?:biraz |biraz daha |daha |cok )?(?:kis|azalt|dusur|indir)$|^ekrani (?:biraz )?(?:karart|kis)$/, (m, t) => ({ do: 'bright', by: /biraz/.test(t) ? -10 : -20 })],
  [/^(?:ekran(?:in)? )?parlakli(?:k|gi|gini) (?:biraz |biraz daha |daha |cok )?(?:ac|artir|yukselt)$/, (m, t) => ({ do: 'bright', by: /biraz/.test(t) ? 10 : 20 })],
  [/^(?:ekran(?:in)? )?parlakli(?:gi|gini) (?:sonuna kadar|en yuksege|fulle) ?(?:ac|cikar|getir|yap)?$/, () => ({ do: 'bright', to: 100 })],
  // ---- places on the computer
  [/^(.+?)(?:in|i|yi|ni)?(?: klasoru(?:nu)?)? ac$/, (m) => { const f = m[1].replace(/(?:in|i|yi|ni)?(?: klasoru(?:nu)?)?$/, ''); const k = [m[1], f].find((x) => Object.hasOwn(FOLDERS, x)); return k ? { do: 'folder', which: FOLDERS[k], say: `${FOLDER_SAY[FOLDERS[k]]} açılıyor` } : null; }],
  [/^(.+?) ayar(?:lari(?:ni)?|i|ini)(?: sayfasini)? ac$/, (m) => { const p = PAGES.find(([re]) => re.test(m[1])); return p ? { do: 'page', page: p[1], say: p[2] } : null; }],
  [/^masaustunu ac$/, () => ({ do: 'window', cmd: 'desktop' })],
  [/^(?:biraz |biraz daha |daha )asagi$/, keys('pagedown', 'Aşağı')],
  [/^(?:biraz |biraz daha |daha )yukari$/, keys('pageup', 'Yukarı')],
  // ---- sound
  [/^(?:bilgisayarin )?sesi? ?(?:ni|i)? ?(?:yuzde |% ?)?(\d{1,3})(?:['’]?(?:e|a|ye|ya|i|u|yi))?(?: (?:yap|ayarla|getir|cikar|cek|dusur|indir|al|kis|yukselt|ac|olsun))?$/, (m) => (Number(m[1]) <= 100 ? { do: 'volume', to: Number(m[1]) } : null)],
  [/^(?:sesi?(?:ni)? (?:sonuna kadar|en yuksege|tamamen) (?:ac|cikar|getir|yukselt)|sesi? fulle)$/, () => ({ do: 'volume', to: 100 })],
  [/^sesi?(?:ni)? (?:yariya|yarisina|ortaya) (?:indir|getir|dusur|al|cek)$/, () => ({ do: 'volume', to: 50 })],
  [/^(?:muzigin |sarkinin |bilgisayarin |biraz )?sesi?(?:ni)? (?:biraz |azicik |biraz daha |daha |cok )?(?:kis|azalt|dusur|indir)$/, (m, t) => ({ do: 'volume', by: /biraz|azicik/.test(t) ? -6 : -12 })],
  [/^(?:muzigin |sarkinin |bilgisayarin |biraz )?sesi?(?:ni)? (?:biraz |azicik |biraz daha |daha |cok )?(?:ac|artir|yukselt)$/, (m, t) => ({ do: 'volume', by: /biraz|azicik/.test(t) ? 6 : 12 })],
  [/^(?:sesi? (?:tamamen )?kapat|sessize al|sesi? sustur|sessiz)$/, () => ({ do: 'mute', on: true })],
  [/^(?:sessizden cikar|sesi? geri ac|sesi? geri getir)$/, () => ({ do: 'mute', on: false })],
  // ---- media
  [/^(?:(?:muzik|muzigi|sarkiyi?|videoyu?|spotify['’]?i?) )?(?:durdur|duraklat)$|^(?:muzigi|sarkiyi|muzik) kapat$/, () => ({ do: 'media', cmd: 'pause' })],
  [/^(?:(?:muzigi?|sarkiyi?|videoyu?) )?(?:devam et|devam ettir|surdur|oynat)$/, () => ({ do: 'media', cmd: 'play' })],
  [/^(?:muzik|muzigi|sarki|bir sarki|bir muzik) (?:cal|ac|baslat)$/, () => ({ do: 'media', cmd: 'play' })],
  [/^(?:bir )?(?:sonraki|siradaki|diger|baska) (?:sarki|parca|sarkiya gec|parcaya gec|sarkiyi ac|sarkiyi cal|sarki ac|sarki cal)$|^(?:bu )?(?:sarkiyi?|parcayi?|muzigi) (?:gec|degistir|atla)$/, () => ({ do: 'media', cmd: 'next' })],
  [/^(?:bir )?onceki (?:sarki|sarkiya don|sarkiya gec|parca|sarkiyi ac|sarkiyi cal)$/, () => ({ do: 'media', cmd: 'prev' })],
  // ---- windows
  [/^(?:bu )?pencereyi (?:kucult|asagi al|simge durumuna kucult)$/, () => ({ do: 'window', cmd: 'minimize' })],
  [/^(?:bunu|sunu) kapat$/, () => ({ do: 'window', cmd: 'close' })],
  [/^(?:bunu|sunu) (?:kucult|asagi al)$/, () => ({ do: 'window', cmd: 'minimize' })],
  [/^(?:bunu|sunu) (?:buyut|tam ekran yap)$/, () => ({ do: 'window', cmd: 'maximize' })],
  [/^(?:bunu|sunu) (sag|sol)a (?:al|yasla|koy)$/, (m) => ({ do: 'window', cmd: m[1] === 'sag' ? 'right' : 'left' })],
  [/^(?:onu|az once actigini|son actigini) (kapat|one getir|geri ac)$/, (m) => ({ do: 'that', cmd: m[1] === 'kapat' ? 'quit' : 'open' })],
  [/^(?:aynisini (?:yap|tekrarla)|ayni seyi yap|(?:bir daha|tekrar|yeniden) yap|bir daha|tekrarla)$/, () => ({ do: 'again' })],
  [/^(?:tum|butun) pencereleri (?:kucult|asagi al)$/, () => ({ do: 'window', cmd: 'desktop' })],
  [/^(?:karanlik|koyu|gece) mod(?:u|una)? (?:ac|gec|yap)$/, () => ({ do: 'theme', dark: true })],
  [/^(?:acik|aydinlik|gunduz) mod(?:u|una)? (?:ac|gec|yap)$|^(?:karanlik|koyu|gece) modu(?:nu)? kapat$/, () => ({ do: 'theme', dark: false })],
  [/^(?:cop kutusunu|geri donusum kutusunu) ac$/, () => ({ do: 'folder', which: 'trash', say: 'Geri Dönüşüm Kutusu açılıyor' })],
  [/^yeni pencere(?: ac)?$/, keys('ctrl+n', 'Yeni pencere')],
  [/^(?:adres cubuguna (?:git|gec)|adres cubugu)$/, keys('ctrl+l', 'Adres çubuğu')],
  [/^(birinci|ikinci|ucuncu|dorduncu|besinci|altinci|yedinci|sekizinci|son) sekme(?:ye (?:gec|git)|yi ac)?$/, (m) => { const i = ['birinci', 'ikinci', 'ucuncu', 'dorduncu', 'besinci', 'altinci', 'yedinci', 'sekizinci', 'son'].indexOf(m[1]) + 1; return { do: 'keys', keys: `ctrl+${i}`, say: `${m[1] === 'son' ? 'Son' : `${i}.`} sekme` }; }],
  // ---- the day, studying, the board
  [/^(?:ne (?:diyebilirim|soyleyebilirim)|neler (?:yapabilirsin|yapabiliyorsun|diyebilirim)|komutlar(?:i goster)?|yardim)$/, () => ({ do: 'help' })],
  [/^(?:gunumu (?:ozetle|anlat)|gunum nasil(?: gecicek| gecer)?|bugun (?:ne var|neler var|ne yapacagim|planim ne)|bugunku (?:planim|programim)(?: ne)?)$/, () => ({ do: 'day' })],
  [/^(?:derse basliyorum|ders calismaya basliyorum|calismaya basliyorum|ders mod(?:u|una|unu)(?: ac| gec| baslat)?)$/, () => ({ do: 'study', on: true })],
  [/^(?:ders(?:im)? bitti|dersi bitir|ders calismam bitti|calismam bitti|ders modunu (?:kapat|bitir)|ders modundan cik)$/, () => ({ do: 'study', on: false })],
  [/^(?:(?:kodu|programi|projeyi) )?(?:esp32['’]?(?:ye|e|a)?|esp['’]?(?:ye|e)?|arduino['’]?(?:ya|a)?|karta) (?:kodu |programi )?(?:yukle|at|gonder)$/, () => ({ do: 'board', cmd: 'upload' })],
  [/^(?:kodu|projeyi|programi) (?:derle|kontrol et)$/, () => ({ do: 'board', cmd: 'build' })],
  [/^(?:karttaki|seri porttaki|esp32['’]?deki) hatayi (?:acikla|anlat|incele)$/, () => ({ do: 'board', cmd: 'explain' })],
  [/^(?:projeyi|kodlamayi|projedeki isi) (?:durdur|iptal et)$/, () => ({ do: 'project', stop: true })],
  [/^(?:bu )?pencereyi (?:buyut|tam ekran yap)$/, () => ({ do: 'window', cmd: 'maximize' })],
  [/^(?:bu )?pencereyi (sag|sol)a (?:al|yasla|koy|gonder)$/, (m) => ({ do: 'window', cmd: m[1] === 'sag' ? 'right' : 'left' })],
  [/^(?:bu |acik )?pencereyi kapat$/, () => ({ do: 'window', cmd: 'close' })],
  [/^(?:masaustunu goster|masaustune don|masaustu)$/, () => ({ do: 'window', cmd: 'desktop' })],
  [/^ekran goruntusu (?:al|cek)$/, () => ({ do: 'window', cmd: 'screenshot' })],
  [/^(?:diger|onceki) pencere(?:ye gec|yi ac)?$/, keys('alt+tab', 'Diğer pencere')],
  // ---- the program in front: moving around and editing, straight from the keyboard
  [/^(?:biraz )?(?:asagi|asagiya) (?:in|kay|kaydir|git|kaydirsana)$|^sayfayi asagi (?:kaydir|indir)$/, keys('pagedown', 'Aşağı')],
  [/^(?:biraz )?(?:yukari|yukariya) (?:cik|kay|kaydir|git)$|^sayfayi yukari kaydir$/, keys('pageup', 'Yukarı')],
  [/^(?:en asagi|en alta|sayfanin sonuna|sona) (?:in|git|kaydir)$/, keys('ctrl+end', 'En alt')],
  [/^(?:en yukari|en uste|sayfanin basina|basa) (?:cik|git|don|kaydir)$/, keys('ctrl+home', 'En üst')],
  [/^(?:geri (?:don|git|gel)|onceki sayfa(?:ya don)?)$/, keys('alt+left', 'Geri')],
  [/^(?:ileri (?:git|al)|sonraki sayfa(?:ya gec)?)$/, keys('alt+right', 'İleri')],
  [/^(?:sayfayi )?yenile$/, keys('f5', 'Yenilendi')],
  [/^yeni sekme(?: ac)?$/, keys('ctrl+t', 'Yeni sekme')],
  [/^(?:bu )?sekmeyi kapat$/, keys('ctrl+w', 'Sekme kapandı')],
  [/^(?:kapattigim|kapanan|kapatilan|son) sekmeyi (?:geri )?ac$/, keys('ctrl+shift+t', 'Sekme geri açıldı')],
  [/^(?:sonraki|diger) sekme(?:ye gec)?$/, keys('ctrl+tab', 'Sonraki sekme')],
  [/^onceki sekme(?:ye gec| ye don|ye don)?$/, keys('ctrl+shift+tab', 'Önceki sekme')],
  [/^(?:bunu |secileni )?kopyala$/, keys('ctrl+c', 'Kopyalandı')],
  [/^(?:buraya |bunu )?yapistir$/, keys('ctrl+v', 'Yapıştırıldı')],
  [/^(?:bunu |secileni )?kes$/, keys('ctrl+x', 'Kesildi')],
  [/^(?:geri al|bunu geri al|yaptigini geri al)$/, () => ({ do: 'undo' })],
  [/^yinele$/, keys('ctrl+y', 'Yinelendi')],
  [/^(?:hepsini|tumunu|her seyi) sec$/, keys('ctrl+a', 'Hepsi seçildi')],
  [/^(?:dosyayi |bunu )?kaydet$/, keys('ctrl+s', 'Kaydedildi')],
  [/^(?:tam ekran(?: yap)?|tam ekrandan cik)$/, keys('f11', 'Tam ekran')],
  [/^(?:yakinlastir|sayfayi buyut)$/, keys('ctrl+plus', 'Yakınlaştı')],
  [/^(?:uzaklastir|sayfayi kucult)$/, keys('ctrl+minus', 'Uzaklaştı')],
  [/^(enter|entir|escape|eskeyp|esc|tab|bosluk|space|delete|backspace)(?:['’]?(?:e|a|ye|ya|i|u|yi)|[ae]|u[gk]a| tusuna)? bas$/, (m) => ({ do: 'keys', keys: KEYNAMES[m[1]], say: m[1] })],
  // ---- computer
  [/^(?:bilgisayari|ekrani) kilitle$/, () => ({ do: 'power', cmd: 'lock' })],
  [/^bilgisayari (?:uyut|uyku moduna al)$/, () => ({ do: 'power', cmd: 'sleep' })],
  [/^bilgisayari kapat$/, () => ({ do: 'power', cmd: 'shutdown' })],
  [/^bilgisayari yeniden baslat$/, () => ({ do: 'power', cmd: 'restart' })],
  // ---- pomodoro, stopwatch
  [/^(?:pomodoro(?:yu)?|odak(?: modunu)?) ?(?:baslat|ac)$/, () => ({ do: 'pomodoro', cmd: 'start' })],
  [/^(?:pomodoro(?:yu)?|odak(?: modunu)?) ?(?:bitir|kapat|iptal et)$/, () => ({ do: 'pomodoro', cmd: 'stop' })],
  [/^(?:pomodoro(?:yu)?) ?(?:durdur|duraklat)$/, () => ({ do: 'pomodoro', cmd: 'pause' })],
  // ---- quick questions
  [/^(?:su an |simdi )?saat(?:in)? kac(?: oldu)?(?: soyle)?$/, () => ({ do: 'ask', what: 'time' })],
  [/^(?:bugun (?:gunlerden ne|ayin kaci|tarih ne)|tarih ne)$/, () => ({ do: 'ask', what: 'date' })],
  [/^(?:bugun |disarida )?hava(?:lar)? (?:bugun )?(?:nasil|durumu|kac derece|durumu nasil|soguk mu|sicak mi)$/, () => ({ do: 'ask', what: 'weather' })],
  [/^(?:bugun (?:hangi )?ders(?:ler)?im?(?: ne)? ?(?:var mi|var|neler)|bugunku ders(?:ler)?im?(?: neler| ne)?)$/, () => ({ do: 'ask', what: 'classes' })],
];

const plainKapat = (s) => s.replace(/\s+(?:kapatır mısın|kapatabilir misin|kapatsana|kapatın)$/iu, ' kapat');

function one(input, ctx = {}) {
  const raw = stripPolite(input).replace(/^(?:ve|sonra|ondan sonra|daha sonra)\s+/iu, '');
  if (!raw) return null;
  const t = digits(plainVerbs(fold(raw)));

  // "projede giriş hatasını düzelt", "Ada projesinde testleri çalıştır": Claude Code in that folder
  let pm = /^(?:(?:projede|kodda|projemde)|(.{2,30}?)\s+(?:projesinde|projemde))[,:]?\s+(.{4,})$/iu.exec(raw)
    || /^()projesinde\s+(.{4,})$/iu.exec(raw);   // "Ada projesinde": the name was taken for the assistant's
  if (pm && pm[1] === '') pm[1] = 'Ada';
  if (pm) return { do: 'project', name: clean(pm[1] || ''), text: clean(pm[2]) };
  if (/^(?:dikteyi? (?:baslat|ac|et|yap)|dikte|dikte moduna? gec|(?:soylediklerimi|dediklerimi) yaz|yazmaya basla)$/.test(t)) return { do: 'dictate' };
  const cl = require('./call-words').callOf(raw);
  if (cl) return { do: 'call', ...cl };
  const df = draftOf(raw);
  if (df) return { do: 'draft', ...df };
  const tj = textJob(raw);
  if (tj) return { do: 'text', job: tj };
  pm = /^(?:sayfada|burada|bu sayfada)\s+(.{2,60}?)\s+(?:ara|bul)$/iu.exec(raw);
  if (pm) return { do: 'inpage', q: clean(pm[1]) };

  // text that must be kept as spoken: notes, searches, songs
  let m = /^(?:şunu |bunu )?not (?:al|et|ekle|yaz)[:,]?\s+(.+)$/iu.exec(raw) || /^(?:notlara|nota) ekle[:,]?\s+(.+)$/iu.exec(raw);
  if (m) return { do: 'note', text: clean(m[1]) };
  m = /^youtube['’]?(?:da|de|dan|den)\s+(.+?)\s+(?:ara|aç|bul)$/iu.exec(raw);
  if (m) return { do: 'url', url: `https://www.youtube.com/results?search_query=${encodeURIComponent(m[1])}`, name: `YouTube: ${m[1]}` };
  m = /^(?:google['’]?(?:da|de)|internette|web['’]?de)\s+(.+?)\s+ara(?:t|r mısın)?$/iu.exec(raw);
  if (m) return { do: 'web', q: m[1] };

  for (const [re, make] of RULES) {
    const hit = re.exec(t);
    if (hit) { const a = make(hit, t); if (a) return a; }
  }
  const rem = reminderFrom(raw);
  if (rem) return rem;
  // a file by its name: Explorer's own search
  m = /^(.{2,60}?)\s+(?:adlı\s+|isimli\s+)?(?:dosyasını|dosyalarını|klasörünü)\s+(?:bul|ara)$/iu.exec(raw) || /^(?:bilgisayarda|bilgisayarımda|dosyalarda|dosyalarımda)\s+(.{2,60}?)\s+(?:bul|ara)$/iu.exec(raw);
  if (m) return { do: 'find', q: clean(m[1]) };
  const tm = timerFrom(t);
  if (tm) return tm;

  m = /^(?:(?:spotify|youtube music|yt music|youtube müzik)['’]?(?:da|dan|te|ten|ta|tan|de|den)?\s+)?(.+?)\s+(?:şarkısını\s+)?(?:çal|çalar mısın|çalsana)$/iu.exec(raw);
  if (m && !/\b(alarm|zil)/i.test(m[1])) return { do: 'song', q: clean(m[1]) };

  // typing: only when it is said as such ("bir mail yaz" is work for Claude)
  m = /^(?:(?:şunu|bunu)\s+yaz|yaz|(?:şuraya|buraya)\s+(?:şunu\s+)?yaz)\s*[:,]\s*(.+)$/iu.exec(raw) || /^(?:şunu|buraya|şuraya)\s+yaz\s+(.+)$/iu.exec(raw) || /^(?:buraya|şuraya)\s+(.+?)\s+yaz$/iu.exec(raw);
  if (m) return { do: 'type', text: m[1].trim() };
  // pressing something on the screen
  m = /^(.+?)\s+(?:(çift|iki kere|sağ)\s+)?(?:tıkla|bas|dokun|tıklar mısın|basar mısın|tıklasana|bassana)$/iu.exec(raw);
  if (m && m[1].split(/\s+/).length <= 6) return { do: 'press', names: targetForms(m[1]), name: clean(m[1]).replace(PART, '').replace(/['’]\p{L}+$/u, ''), button: /sağ/iu.test(m[2] || '') ? 'right' : 'left', count: /çift|iki/iu.test(m[2] || '') ? 2 : 1 };
  m = /^(.+?)\s+(?:uygulamasına\s+|penceresine\s+)?geç$/iu.exec(raw);
  if (m && m[1].split(/\s+/).length <= 4) {
    const names = targetForms(m[1]);
    const a = findApp(m[1], ctx.apps) || names.map((n) => findApp(n, ctx.apps)).find(Boolean);
    return { do: 'switch', names: [...(a && a.do === 'launch' ? [a.name] : []), ...names], app: a && a.do === 'launch' ? a.name : '' };
  }

  // "Chrome'u kapat": only an app on this computer, and only its window is asked to close
  m = /^(.+?)\s+(?:uygulamasını\s+|programını\s+)?kapat$/iu.exec(plainKapat(raw));
  if (m && m[1].split(/\s+/).length <= 4) {
    const a = findApp(m[1], ctx.apps);
    if (a && a.do === 'launch') return { do: 'quit', name: a.name, names: nameForms(m[1]) };
  }

  // "X'i aç": only when X is an app on this computer or a known site
  if (/ (?:ac|baslat|calistir)$/.test(t)) {
    m = /^(.+?)\s+(?:aç|açar mısın|açabilir misin|açsana|açın|başlat|başlatır mısın|çalıştır|çalıştırır mısın)$/iu.exec(raw);
    if (m) return findApp(m[1], ctx.apps);
  }
  return null;
}

/** One sentence, or several joined with "ve" / "sonra" when every part is understood. */
function plan(text, ctx) {
  const whole = one(text, ctx);
  // a note, search or song may contain "ve" itself
  if (whole && !(['song', 'press', 'switch'].includes(whole.do) && /\s(?:ve|sonra)\s/i.test(text))) return [whole];
  const parts = stripPolite(text).split(/\s*,?\s+(?:ve(?:\s+sonra)?|(?:ondan |daha )?sonra)\s+|\s*,\s*/iu).filter(Boolean);
  if (parts.length > 1 && parts.length <= 4) {
    const list = parts.map((p) => one(p, ctx));
    if (list.every(Boolean)) return list;
  }
  return whole ? [whole] : null;
}

// Actions that may start in the first short pause, before the sentence is surely over: their words are
// complete by themselves and doing them early hurts nobody.
const EARLY = new Set(['volume', 'mute', 'media', 'launch', 'pomodoro', 'ask', 'switch', 'bright', 'folder', 'page', 'url', 'timer', 'quit', 'theme', 'day', 'study', 'text', 'again', 'that', 'undo', 'help', 'dictate']);
// a button that sends, deletes or pays is not pressed before the sentence is surely over
const HEAVY = /\b(?:sil|gonder|yolla|paylas|yayinla|ode|satin|siparis|onayla|kaldir|bosalt|teslim|cikis|kapat|delete|send|remove|post|publish|submit|pay|buy|order|sign out|log out)/;
const early = (plan) => !!plan && plan.every((a) => EARLY.has(a.do) || (a.do === 'press' && a.button === 'left' && !HEAVY.test(fold(a.name))) || (a.do === 'window' && a.cmd !== 'close') || (a.do === 'keys' && !['ctrl+w', 'delete', 'enter', 'ctrl+x', 'ctrl+v'].includes(a.keys)));

// Even earlier: while the words are still arriving. Only when they already end in the verb, so "sesi 3…"
// (30), "saat kaç…" (kaçta) or "sonraki şarkı…" (şarkıyı beğen) never start too soon.
const VERB_END = /\b(?:ac|kapat|kis|artir|azalt|yukselt|dusur|indir|durdur|duraklat|baslat|gec|kucult|buyut|kaydir|yenile|yap|calistir|oynat|cevir|kisalt|duzelt|ozetle|tikla|bas)$/;
const instant = (text, ctx) => {
  const t = plainVerbs(fold(clean(text)));
  return VERB_END.test(t) && early(plan(text, ctx));
};

// Is a sentence that no quick command matches meant for the assistant at all? 'yes' | 'no' | 'maybe'.
// Turkish puts the verb last, and orders look different from telling a story.
const ORDER = 'ac|kapat|yaz|gonder|yolla|bul|ara|arastir|sil|kaydet|olustur|yap|hazirla|duzelt|duzenle|cevir|ozetle|oku|goster|baslat|indir|yukle|tasi|kopyala|ekle|cikar|degistir|kur|ayarla|hatirlat|soyle|anlat|acikla|et|derle|calistir|incele|listele|karsilastir|hesapla|sec|tikla|bas|gec|don|kaldir|temizle|sirala|birlestir|bol|paylas|yanitla|cevapla|bak|ver|getir|koy|al|dene|tekrarla|planla|guncelle|tamamla|klasorle|ayir|topla|cek|coz|say|iptal et|durdur|devam et|git|gir|cik|tara|yedekle|adlandir|doldur|imzala|ciz|tasarla|gelistir|uret|yazdir';
const ORDER_END = new RegExp(`(?:^|\\s)(?:${ORDER})(?:sana|sene|iver|uver|y?[iu]n(?:[iu]z)?)?$`);
const ASK_END = /(?:[aeiou]r|[iu]r|[ae]bilir|t[iu]r|z) m[iu]s[iu]n(?:[iu]z)?$|(?:istiyorum|lazim|gerekiyor|gerek|olsun|yapalim|acalim|bakalim|edelim|yazalim)$/;
const TELL_END = /(?:[dt][iu](?:m|n|k|ler|lar|niz|nuz)?|m[iu]s(?:t[iu]|[iu]m|s[iu]n|ler|lar)?|yor(?:um|sun|uz|lar|du|dum|mus)?|[ae]ca(?:k|g[iu]m|gim|ksin|klar)|[ae]ce(?:k|gim|ksin|kler)|[iu]r[iu]m|[ae]r[iu]m|yok|var|degil|iste|falan|yani|abi|kanka|hocam|canim|askim|guzel|iyi|tamam|evet|hayir|aynen)$/;
function forMe(text) {
  const t = fold(clean(text)).replace(/[^a-z0-9%'\s]/g, ' ').replace(/\s+/g, ' ').trim().replace(/ (?:lutfen|tamam mi|olur mu|hemen|simdi|bana|artik|bakalim|hadi)$/, '');
  const words = t.split(' ').filter(Boolean);
  if (words.length < 2) return 'no';
  if (ORDER_END.test(t) || ASK_END.test(t)) return 'yes';
  if (/\b(?:ne|nasil|neden|nicin|niye|kac|kim|nerede|nerde|hangi|nedir|kimdir|m[iu])\b/.test(t)) return 'maybe';
  if (TELL_END.test(t)) return 'no';
  // an order with something after it: "şu dosyayı aç masaüstündekini"
  return words.slice(0, -1).some((w) => new RegExp(`^(?:${ORDER})$`).test(w) && !['et', 'al', 'bak', 'ver', 'say', 'bas', 'ara', 'yaz', 'cik'].includes(w)) ? 'maybe' : 'no';
}

// Work that needs what the user connected to Claude Code (mail, calendar, their own tools): then Claude
// starts with all of it instead of the light set.
const needsAll = (text) => /\b(?:gmail|outlook|e-?posta|mail(?:i|e|im|imi|ler|leri|lerimi|lerime|ime)?|takvim|calendar|google drive|drive['’]?(?:da|dan|a)|slack|notion|canva|figma|zapier|vercel|linear|jira|asana|mcp|eklenti|beceri|skill)\w*/.test(fold(text));

// Can the small, quick model do it? Short orders with nothing to think about.
const HARD = /\b(?:duzelt|ozetle|arastir|analiz|kod|proje|karsilastir|hazirla|neden|niye|nasil|mail|e-?posta|rapor|sunum|odev|makale|cevir|hata|derle|coz|incele|acikla|tasarla|gelistir|yaniti?|cevap|sil)\w*/;
const simple = (text) => { const t = fold(text); return t.split(/\s+/).length <= 14 && !HARD.test(t); };

// A whole order for Claude: Turkish puts the verb last, so there is nothing to wait for after it.
const complete = (text) => { const t = fold(clean(text)).replace(/[^a-z0-9%'\s]/g, ' ').replace(/\s+/g, ' ').trim(); return t.split(' ').length >= 3 && ORDER_END.test(t) && forMe(text) === 'yes'; };

// "Ada, …" / "… Ada": is the sentence meant for the assistant? rest = the sentence without the name.
const NAME = /^(?:(?:hey|hay|selam|merhaba|tamam|peki|ya)[,!.\s]+)?(?:h?ada+|eda)(?:['’]?c[ıi][ğg][ıi]m)?(?:[,!.?\s]+|$)/iu;
function addressed(text) {
  const t = clean(text);
  if (NAME.test(t)) return { named: true, rest: clean(t.replace(NAME, '')) };
  const end = /^(.+?),\s*ada$/iu.exec(t);
  return end ? { named: true, rest: clean(end[1]) } : { named: false, rest: t };
}
// words that only make sense while something is going on
const isStop = (text) => /^(?:dur|durdur|dursana|bir dur|iptal(?: et)?|vazgec(?:tim)?|yeter|birak|bosver)$/.test(plainVerbs(fold(addressed(text).rest)));
const isOff = (text) => /^(?:(?:artik |beni )?dinlemeyi (?:birak|kes|durdur|kapat)|(?:sesli )?asistani? kapat|kendini kapat|(?:artik )?beni dinleme)$/.test(plainVerbs(fold(addressed(text).rest)));
const yesNo = (text) => { const f = fold(addressed(text).rest); return /^(?:evet|olur|tamam|onayla|onayliyorum|kapat|yap)$/.test(f) ? true : /^(?:hayir|olmaz|yok|vazgec|vazgectim|iptal|iptal et|dur)$/.test(f) ? false : null; };

// What Whisper tends to "hear" in silence or noise.
const GHOST = /^(?:altyazi(?: m\.?k\.?)?|izlediginiz icin tesekkur(?:ler| ederim| ederiz)|abone ol(?:mayi unutmayin)?|tesekkurler izlediginiz icin|\W*)$/;
const isGhost = (text) => GHOST.test(fold(clean(text)));

// "kendini yeniden başlat", "Ada'yı yeniden başlat": Ada itself, not the computer
const isRestart = (text) => /^(?:ada['’]?yi|(?:sen )?kendini|asistani) yeniden baslat$/.test(plainVerbs(fold(addressed(text).rest)));
// the user wants to hear on the phone that it is finished
const wantsWord = (text) => /\b(?:bit[a-z]*|tamamla[a-z]*|hazir ol[a-z]*|ol(?:unca|dugunda)|in(?:ince|diginde))\b.*\b(?:haber ver|bildir|bildirim|uyar|mesaj at)|\btelefonu?ma (?:bildir|haber)/.test(fold(text));

// at the end: voice-plus.js uses fold() from here
let textJob = () => null;
let draftOf = () => null;
module.exports = { useDraft: (f) => { draftOf = f; }, useTextJob: (f) => { textJob = f; }, sentence: stripPolite, isRestart, wantsWord, needsAll, instant, complete, plan, fold, isGhost, findApp, addressed, isStop, isOff, yesNo, early, forMe, simple, targetForms };
