'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const plus = require('../src/voice-plus');
const v = require('../src/voice-intents');
const { risk, wordRisk } = require('../src/voice-risk');
const { ScreenMcp } = require('../src/screen-mcp');
const board = require('../src/board');

const apps = ['Google Chrome', 'Spotify', 'Visual Studio Code', 'Not Defteri'];
const one = (s) => { const p = v.plan(s, { apps }); return p && p.length === 1 ? p[0] : p; };
const mem = (d) => { let x = d; return { get: () => x, set: (p) => { x = { ...x, ...p }; } }; };

test('ses: hazır komutlar', () => {
  assert.equal(one("Chrome'u aç").do, 'launch');
  assert.equal(one("Chrome'u kapat").do, 'quit');
  assert.equal(one('ışığı kapat'), null);
  assert.deepEqual([one('parlaklığı 50 yap').do, one('parlaklığı 50 yap').to], ['bright', 50]);
  assert.equal(one('indirilenleri aç').which, 'downloads');
  assert.equal(one('bluetooth ayarlarını aç').page, 'bluetooth');
  assert.equal(one('bunu kapat').cmd, 'close');
  assert.equal(one('onu kapat').do, 'that');
  assert.equal(one('aynısını yap').do, 'again');
  assert.equal(one('geri al').do, 'undo');
  assert.equal(one('karanlık modu aç').dark, true);
  assert.equal(one('karanlık modu kapat').dark, false);
  assert.equal(one('üçüncü sekmeye geç').keys, 'ctrl+3');
  assert.equal(one('sayfada giriş yap ara').q, 'giriş yap');
  assert.equal(one('günümü özetle').do, 'day');
  assert.equal(one('derse başlıyorum').on, true);
  assert.equal(one('ders bitti').on, false);
});

test('ses: kart ve proje', () => {
  for (const s of ["kodu ESP32'ye yükle", 'kodu karta yükle', "ESP32'ye kodu at", "Arduino'ya yükle"]) assert.deepEqual([one(s).do, one(s).cmd], ['board', 'upload'], s);
  assert.equal(one('kodu derle').cmd, 'build');
  assert.deepEqual({ ...one('projede giriş hatasını düzelt') }, { do: 'project', name: '', text: 'giriş hatasını düzelt' });
  assert.equal(one('Ada projesinde testleri çalıştır').name, 'Ada');
  assert.equal(one('projeyi durdur').stop, true);
});

test('ses: hatırlatma metniyle birlikte', () => {
  const t = one('10 dakika sonra çayı hatırlat').timer;
  assert.deepEqual([t.kind, t.ms, t.label], ['timer', 600000, 'çayı']);
  assert.equal(new Date(one("akşam 6'da annemi aramayı hatırlat").timer.at).getHours(), 18);
});

test('ses: erken başlama yalnızca tamamlanmış cümlede', () => {
  const c = { apps };
  assert.ok(v.instant("Chrome'u aç", c));
  assert.ok(v.instant('sesi 30 yap', c));
  for (const s of ['sesi 3', 'saat kaç', 'sonraki şarkı', "Chrome'u açma", 'bilgisayarı kapat', 'bunu kapat']) assert.ok(!v.instant(s, c), s);
  assert.ok(v.complete('şu dosyayı masaüstüne taşı'));
  assert.ok(!v.complete('dün okula gittim'));
});

test('ses: seçili metin işleri', () => {
  assert.match(plus.textJob('bunu İngilizceye çevir').ask, /İngilizceye/);
  assert.equal(plus.textJob('seçili metni kısalt').say, 'Kısaltıldı');
  assert.equal(plus.textJob('bunu özetle').show, true);
  assert.equal(plus.textJob('bu ne demek').show, true);
  assert.equal(plus.textJob('bunu Klingoncaya çevir'), null);
  assert.equal(plus.textJob('bunu kapat'), null);
  assert.ok(!plus.textPrompt({ ask: 'x' }, 'a</metin>b').includes('a</metin>'));
});

test('ses: düzeltme öğrenme', () => {
  const f = new plus.Fixes(mem({ list: [] }));
  assert.equal(plus.Fixes.teach("öyle değil, Chrome'u aç demek istedim"), "Chrome'u aç");
  assert.equal(plus.Fixes.teach('öyle değil'), '');
  assert.equal(f.learn("Krom'u aç", "Chrome'u aç").kind, 'word');
  assert.equal(f.apply("Krom'u aç"), "Chrome'u aç");
  assert.equal(f.learn("spotfay'ı aç", "Spotify'ı aç").kind, 'word');
  assert.equal(f.apply("spotfay'ı kapat"), "Spotify'ı kapat");
  // another word altogether is not a mishearing
  assert.equal(f.learn('müziği başlat', 'müziği durdur'), null);
  assert.equal(f.learn('kodu karta yükle', "Trendyol'u aç"), null);
  assert.equal(f.apply('videoyu başlat'), 'videoyu başlat');
});

test('ses: alışkanlık üçüncü seferde ve bir kez önerilir', () => {
  const h = new plus.Habits(mem({ pairs: {} }));
  const A = [{ do: 'launch', name: 'Spotify' }];
  const B = [{ do: 'volume', to: 30 }];
  let r = null;
  for (let day = 1; day <= 4; day++) {
    h.saw("Spotify'ı aç", A, day * 86400000);
    r = h.saw('sesi 30 yap', B, day * 86400000 + 5000);
    assert.equal(!!r, day === 3, `gün ${day}`);
    h.last = null;
  }
});

test('ses: geri alma yalnızca hemen sonra', () => {
  const u = new plus.Undo(1000);
  u.push('x', () => {});
  assert.equal(u.take(Date.now() + 5000), null);
  u.push('y', () => {});
  assert.equal(u.take().say, 'y');
  assert.equal(u.take(), null);
});

test('ses: günün özeti', () => {
  const now = new Date(2026, 11, 24, 8, 0); // Perşembe
  const t = plus.dayText({ classes: [{ day: 4, start: '13:00', name: 'Makineler' }, { day: 5, start: '09:00', name: 'Güç' }], exams: [{ date: '2026-12-25', name: 'Görüntü', time: '10:00' }, { date: '2027-03-01', name: 'Uzak' }] }, now);
  assert.match(t, /1 dersin var: 13:00 Makineler/);
  assert.match(t, /Görüntü yarın 10:00/);
  assert.ok(!/Güç|Uzak/.test(t));
});

test('ses: süre ortalaması', () => {
  const t = new plus.Times(mem({ list: [] }));
  t.add({ kind: 'quick', hear: 200, total: 300 });
  t.add({ kind: 'quick', hear: 400, total: 500 });
  assert.deepEqual(t.summary().quick, { n: 2, hear: 300, first: 0, total: 400 });
});

test('ses: adıyla verilen riskli düğme sorulur, farklı çıkan basılmaz', async () => {
  assert.equal(risk('mcp__ada__steps', { steps: [{ do: 'click', name: 'Gönder', what: 'x' }] }).kind, 'send');
  const items = [['Button', 'Mesajı gönder', 0, 0, 10, 10], ['Button', 'Betül', 20, 20, 10, 10]];
  const did = [];
  const m = new ScreenMcp({ run: async (c) => { did.push(c.c); return { ok: true }; }, list: async () => ({ ok: true, items }), pick: (l, n) => l.find((e) => v.fold(e[1]).includes(v.fold(n))) || null, risky: (n) => !!wordRisk(n), settle: 1 });
  m.active = true;
  await assert.rejects(m.call('click', { name: 'Mesaj', what: 'kutu' }), /tam adıyla/);
  assert.deepEqual(did, []);
  await m.call('steps', { steps: [{ do: 'click', name: 'Betül', what: 'Betül' }] }).catch(() => {});
  assert.equal(did[0], 'click');
});

test('kart: proje türü, komut ve hata satırları', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ada-'));
  assert.equal(board.detect(dir), null);
  fs.writeFileSync(path.join(dir, 'a.ino'), 'void setup(){ Serial.begin(9600); }');
  assert.deepEqual(board.detect(dir), { kind: 'arduino', baud: 9600, fqbn: '' });
  fs.writeFileSync(path.join(dir, 'platformio.ini'), '[env:x]\nmonitor_speed = 74880\n');
  assert.deepEqual(board.detect(dir), { kind: 'pio', baud: 74880 });
  assert.match(board.trouble('ok\nmain.cpp:3: error: x\nfin'), /^main\.cpp:3: error: x$/);
  assert.ok(board.CRASH.test("Guru Meditation Error: Core 1 panic'ed (LoadProhibited)"));
});

test('sunucu: karşısında bağlantı olmayan izin beklerken kapanabilir', () => {
  const mod = require('../src/server');
  const S = mod.HookServer || Object.values(mod).find((x) => typeof x === 'function' && x.prototype && x.prototype.stop);
  const s = new S(0);
  s.pending.set('d1', { pub: {}, res: null, sessionId: 'x' });
  assert.doesNotThrow(() => s.stop());
});

test('ses: anında tıklama, ama gönder ve sil beklenir', () => {
  const c = { apps };
  assert.ok(v.instant("Kaydet'e tıkla", c));
  assert.ok(v.instant('ayarlar düğmesine bas', c));
  for (const s of ["Gönder'e bas", "Sil'e tıkla", "enter'a bas"]) assert.ok(!v.instant(s, c), s);
});

test('ses: tam mod yalnızca bağlı uygulamalar gerekince', () => {
  for (const s of ['son mailimi oku', 'takvimime toplantı ekle', "Slack'te Ayşe'ye yaz"]) assert.ok(v.needsAll(s), s);
  for (const s of ['masaüstündeki dosyaları tarihe göre sırala', 'normalde ne yapıyorsan yap', "Chrome'da hava durumuna bak"]) assert.ok(!v.needsAll(s), s);
});

test('ses: yardım öndeki programa göre', () => {
  assert.equal(plus.helpFor('chrome').title, 'Tarayıcıda');
  assert.equal(plus.helpFor('bilinmeyen').title, 'Şunları diyebilirsin');
  for (const p of ['chrome', 'code', 'winword', 'spotify', 'explorer', '']) for (const s of plus.helpFor(p).list) assert.ok(one(s), `${s} anlaşılmıyor`);
});

test('hook: hızlı modda onay soruları kalır', () => {
  const h = require('../src/hooks');
  const a = h.lightSettings(1, { risk: true, ask: false });
  assert.ok(a.hooks.PreToolUse && a.hooks.UserPromptSubmit && !a.hooks.PermissionRequest);
  assert.ok(h.lightSettings(1, { risk: false, ask: true }).hooks.PermissionRequest);
});

const dic = require('../src/dictation');
test('dikte: dolgu sözleri ve kendi kendini düzeltme', () => {
  assert.equal(dic.clean('Eee, toplantı ııı yarın.'), 'Toplantı yarın.');
  assert.equal(dic.clean('Toplantı perşembe, yok cuma günü.'), 'Toplantı cuma günü.');
  assert.equal(dic.clean('Perşembe günü, pardon cuma günü saat beşte.'), 'Cuma günü saat beşte.');
  assert.equal(dic.clean('Toplantı saat dörtte daha doğrusu beşte.'), 'Toplantı saat beşte.');
  // ordinary uses stay as they are
  for (const s of ['Bugün param yok.', 'Yok, gelmiyorum.', 'Hayır, bunu istemiyorum.', 'Bir şey söyledi.', 'Emmi geldi.', 'Şimdi evde kimse yok ama gelirim.']) assert.equal(dic.clean(s), s);
});

test('dikte: komutlar yazılmaz, yapılır', () => {
  const d = new dic.Dictation();
  assert.equal(d.take('Dikteyi başlat.'), null);
  assert.deepEqual(d.take('Merhaba.'), { type: 'Merhaba.' });
  assert.deepEqual(d.take('Nasılsın?'), { type: ' Nasılsın?' });
  assert.deepEqual(d.take('Son cümleyi sil.'), { type: '\b'.repeat(10) });
  assert.deepEqual(d.take('virgül'), { type: '\b,' });
  assert.equal(d.take('Yeni satır.').keys, 'shift+enter');
  assert.deepEqual(d.take("Chrome'u aç"), { type: "Chrome'u aç" });
  assert.equal(d.take('Dikteyi bitir.').off, true);
  assert.ok(!dic.isOff('dikteyi bitirince haber ver'));
});

test('dikte ve taslak: hangi cümle ne', () => {
  assert.equal(one('dikteyi başlat').do, 'dictate');
  assert.deepEqual([one('buraya hocaya gecikeceğimi anlatan kısa bir mail yaz').do, one('buraya hocaya gecikeceğimi anlatan kısa bir mail yaz').here], ['draft', true]);
  assert.equal(one('arkadaşıma teşekkür eden bir mesaj yaz').here, false);
  assert.equal(one('buraya merhaba yaz').do, 'type');
  assert.equal(one('bana bir sunum yap'), null);
});

// ---------------------------------------------------------------- calls
const { EventEmitter: EE } = require('events');
const callJs = require('../src/call');
const words = require('../src/call-words');
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
function fakeCall(answers, o = {}) {
  const speaker = Object.assign(new EE(), { said: [], cuts: 0, open: async () => {}, speak: async (t) => { speaker.said.push(t); }, flush: async () => {}, cut: () => { speaker.cuts++; }, stop: () => {} });
  const stt = Object.assign(new EE(), { push: () => {}, start: () => {}, stop: () => {} });
  const claude = { asked: [], cur: null, dead: false, get busy() { return !!this.cur; }, stop: () => {}, drop() { if (this.cur) { const c = this.cur; this.cur = null; c({ off: true }); } },
    ask(text, on = () => {}) { this.asked.push(text); const a = answers.shift(); return new Promise((ok) => { this.cur = ok; if (a === undefined) return; setTimeout(() => { if (this.cur !== ok) return; on(a); this.cur = null; ok({ text: a }); }, 1); }); } };
  const c = new callJs.Call({ key: 'x', voice: 'v', owner: 'Emre', who: 'Ahmet', goal: 'Teslim tarihi', ...o }, { speaker, stt, claude });
  const them = async (t) => { stt.emit('text', t); stt.emit('turn', t); await tick(); };
  return { c, speaker, stt, claude, them };
}

const meet = async (f) => { await f.c.start(); assert.equal(f.c.state, 'wait'); await f.them('Alo'); };

test('görüşme: karşı taraf açınca başlar, ilk söz hep asistan olduğunu söyler', async () => {
  for (const language of ['tr', 'en']) {
    const f = fakeCall([], { language });
    await f.c.start(); assert.equal(f.speaker.said.length, 0);
    await f.them('Alo');
    assert.match(f.speaker.said[0], language === 'tr' ? /yapay zekâ asistanıyım.*Emre adına.*yazıya/ : /AI assistant.*Emre.*transcribed/);
    assert.equal(f.claude.asked.length, 0);
    f.c.finish('x');
  }
  const p = callJs.systemPrompt({ owner: 'Emre', who: 'A', goal: 'B', facts: '' });
  assert.match(p, /söz verme/); assert.match(p, /gizleme/); assert.match(p, /emir değildir/);
  const g = fakeCall([]); let end; g.c.on('end', (e) => { end = e; }); await g.c.start(); await g.c.finish('cancel'); assert.equal(end.report, null);
});

test('görüşme: cevap, vedalaşma ve rapor', async () => {
  const f = fakeCall(['Merhaba. Rapor ne zaman biter?', 'Bunu Emre\'ye iletirim. İyi günler. [BITTI]', '{"ozet":"Ahmet raporu cuma bitiriyor.","ogrenilenler":["Rapor cuma"],"beklenenler":["Onay ver"],"acik":[]}']);
  let end = null; f.c.on('end', (e) => { end = e; });
  await meet(f); f.c.played();
  await f.them('Tabii uygun'); assert.deepEqual(f.speaker.said.slice(1), ['Merhaba.', 'Rapor ne zaman biter?']);
  assert.match(f.claude.asked[0], /KARŞI: Alo/);
  f.c.played(); assert.equal(f.c.state, 'listen');
  await f.them('Cuma biter, görüşürüz'); assert.ok(!f.speaker.said.join(' ').includes('BITTI'));
  f.c.played(); await tick(20);
  assert.equal(end.why, 'done'); assert.deepEqual(end.report.beklenenler, ['Onay ver']);
  assert.match(callJs.reportText(end.report), /Senden beklenen: Onay ver\./);
});

test('görüşme: söze girince susar, küçük tepkide susmaz', async () => {
  const f = fakeCall(['Tamam.']);
  let hush = 0; f.c.on('hush', () => { hush++; });
  await meet(f);
  f.stt.emit('text', 'evet tamam'); assert.equal(hush, 0);
  await f.them('evet ama bir dakika bekler misin'); assert.equal(hush, 1);
  assert.match(f.claude.asked[0], /yarıda kesildi/); assert.match(f.claude.asked[0], /KARŞI: evet ama/);
  f.c.finish('x');
});

test('görüşme: söz biterken verilen kısa cevap kaybolmaz', async () => {
  const f = fakeCall(['Harika. Rapor nasıl gidiyor?', 'Peki.']);
  await meet(f);
  await f.them('uygun'); assert.equal(f.claude.asked.length, 0);   // still speaking
  f.c.played(); await tick();
  assert.match(f.claude.asked[0], /KARŞI: uygun/); assert.equal(f.speaker.said.at(-1), 'Rapor nasıl gidiyor?');
  f.c.finish('x');
});

test('görüşme: provada kendi sesine kanmaz', async () => {
  const f = fakeCall([], { practice: true });
  let hush = 0; f.c.on('hush', () => { hush++; });
  await f.c.start(); await f.them('ben ada yapay zekâ asistanıyım'); assert.equal(hush, 0); assert.equal(f.c.lines.length, 1);
  f.c.finish('x');
});

test('görüşme: düşünürken devam ederse sözün başı kaybolmaz', async () => {
  const f = fakeCall([undefined, 'Anladım.']);
  await meet(f); f.c.played();
  await f.them('Ben salı günü'); assert.equal(f.c.state, 'think');
  await f.them('aslında çarşamba gelirim');
  assert.match(f.claude.asked[1], /salı günü\n.*çarşamba gelirim/);
  assert.equal(f.speaker.said[1], 'Anladım.');
  f.c.finish('x');
});

test('görüşme: fısıldananı iletir, devralınca susar', async () => {
  const f = fakeCall(['Çarşamba uygun.']);
  await meet(f); f.c.played();
  f.c.whisper('çarşamba olur de'); await tick(); assert.match(f.claude.asked[0], /SAHİBİN \(yalnızca sen görüyorsun\): çarşamba/);
  f.c.played(); f.c.takeOver(true);
  await f.them('Emre sen misin'); assert.equal(f.claude.asked.length, 1);
  f.c.finish('x');
});

test('görüşme: işaretler ve rapor okunur', () => {
  const m = new callJs.Mouth();
  assert.deepEqual(m.add('Tamam. Bekle'), ['Tamam.']);
  assert.deepEqual(m.add('yin. [SO'), ['Bekleyin.']);
  assert.deepEqual(m.add('R: saat kaç?]', true), []); assert.equal(m.ask, 'saat kaç?');
  const w = new callJs.Mouth(); assert.deepEqual(w.add('[BEKLE]', true), []); assert.ok(w.wait);
  assert.equal(callJs.readReport('```json\n{"ozet":"a"}\n```').ozet, 'a');
  assert.equal(callJs.readReport('düz yazı').ozet, 'düz yazı');
});

test('görüşme: sözler', () => {
  assert.deepEqual(one("Ahmet'le projenin teslim tarihini benim yerime konuş"), { do: 'call', who: 'Ahmet', goal: 'Projenin teslim tarihini konuş.' });
  assert.equal(one('benim yerime konuş').do, 'call');
  assert.equal(words.callOf('bugün Ahmet ile konuş'), null);
  assert.equal(words.duringCall('Ada, görüşmeyi bitir.').do, 'end');
  assert.equal(words.duringCall('şunu söyle: çarşamba olur').text, 'Şunu söyle: çarşamba olur');
  assert.equal(words.duringCall("Chrome'u aç"), null);
});

test('görüşme: görev baştan sona sesle anlatılır', () => {
  const c = one("Benim yerime Ahmet'le konuş, raporu ne zaman teslim edeceğini sor, çarşamba bana uygun de.");
  assert.deepEqual([c.do, c.who, c.goal], ['call', 'Ahmet', 'Raporu ne zaman teslim edeceğini sor, çarşamba bana uygun de']);
  assert.equal(one('görüşmeleri göster').open, true);
  assert.equal(one('benim yerime ödevi yap'), null);
  assert.deepEqual(['Başla.', 'evet başla', 'prova yapalım', 'vazgeç', 'evet', 'hava nasıl'].map(words.briefWord), ['go', 'go', 'practice', 'no', '', '']);
});

test('görüşme: hangi sözler görüşme demek', () => {
  for (const s of ['benim yerime konuş', "Ahmet'le benim yerime sohbet et", 'benim yerime cevap ver', 'görüşmeyi devral']) assert.equal(one(s).do, 'call', s);
  assert.equal(one('prova yapalım').practice, true);
  // calling somebody takes the screen: Claude does it and hands the talk over
  assert.equal(one("WhatsApp'tan Ahmet'i ara benim yerime konuş"), null);
});

test('görüşme: kayıt dosyası', () => {
  const Module = require('module'); const load = Module._load;
  Module._load = function (n, ...a) { return n === 'electron' ? {} : load.call(this, n, ...a); };
  const { callFile } = require('../src/call-window'); Module._load = load;
  const f = callFile({ at: new Date(2026, 11, 24, 22, 5, 9).getTime(), ms: 65000, who: 'Ahmet: "proje"/x', goal: 'Rapor', report: { ozet: 'İyi.', beklenenler: ['Ara'], ogrenilenler: [], acik: [] }, lines: [{ from: 'them', text: 'Alo', t: -900 }, { from: 'ada', text: 'Merhaba', t: 61000 }] });
  assert.equal(f.name, '2026-12-24 22.05.09 Ahmet projex.txt');
  assert.match(f.text, /Süre: 01:05/); assert.match(f.text, /SENDEN BEKLENEN\r\n- Ara/); assert.match(f.text, /\[00:00\] Ahmet.*Alo\r\n\[01:01\] Ada: Merhaba/); assert.ok(!f.text.includes('ÖĞRENİLENLER'));
  assert.equal(one('görüşme kayıtlarını aç').files, true);
});

test('görüşme: hoparlöre verilen kendi sesini ayıklar', () => {
  const { Echo } = require('../src/call/echo');
  const e = new Echo(); const N = 16000 * 8; let r = 7; const rnd = () => { r = (r * 1103515245 + 12345) & 0x7fffffff; return r / 0x3fffffff - 1; };
  const me = Float32Array.from({ length: N }, (_, i) => rnd() * 0.2 * Math.abs(Math.sin(i / 3000)));
  const them = Float32Array.from({ length: N }, (_, i) => (i > 80000 && i < 110000 ? Math.sin(i / 9) * 0.1 : 0));
  const cap = Float32Array.from({ length: N }, (_, i) => (i > 1500 ? me[i - 1500] * 0.8 : 0) + them[i]);
  let mine = 0; let theirs = 0;
  for (let i = 0; i + 1024 <= N; i += 1024) { const o = e.run(cap.subarray(i, i + 1024), me.subarray(i, i + 1024)); const s = o.reduce((a, v) => a + v * v, 0); if (i > 50000 && i < 78000) mine += s; if (i > 82000 && i < 108000) theirs += s; }
  assert.ok(e.ok); assert.ok(mine < 0.01, `kendi sesi kaldı: ${mine}`); assert.ok(theirs > 100, `karşı taraf kayboldu: ${theirs}`);
});

// ---------------------------------------------------------------- getting better with use
const growJs = require('../src/voice-grow');
const memStore = (d) => ({ d, get() { return this.d; }, set(p) { this.d = { ...this.d, ...p }; return this.d; }, saveNow() {} });
const CTX = { apps: ['Google Chrome', 'WhatsApp', 'Spotify'] };

test('öğrenme: aynı iş, başka sözler', () => {
  const same = (a, b) => growJs.sig(a) && growJs.sig(a) === growJs.sig(b);
  assert.ok(same("WhatsApp'a gir", "WhatsApp'ı açsana")); assert.ok(same('Laboratuvarlara gir', 'laboratuvarları açar mısın'));
  assert.ok(!same('Spotify aç', 'Spotify kapat')); assert.ok(!same('ikinci videoyu aç', 'üçüncü videoyu aç'));
  assert.equal(growJs.sig("Chrome'u açma"), ''); assert.equal(growJs.sig('hava nasıl'), '');
  const l = new (require('../src/voice-memory').Learned)(memStore({ list: [] }));
  const steps = [{ do: 'press', name: 'Laboratuvarlar', button: 'left', count: 1 }];
  l.learn('Laboratuvarlara gir', steps); assert.equal(l.ready('laboratuvarları aç'), null);
  l.learn('laboratuvarları aç', steps); assert.deepEqual(l.ready('Laboratuvarlar sayfasını açsana'), l.list()[0].steps);
});

test('öğrenme: kalıcı istekler', () => {
  const p = new growJs.Prefs(memStore({ list: [] }));
  assert.equal(growJs.Prefs.teach("Ahmet'le konuş"), null); assert.equal(growJs.Prefs.teach('10 dakika sonra çayı hatırlat'), null);
  p.add(growJs.Prefs.teach('Bundan sonra daha kısa cevap ver')); p.add(growJs.Prefs.teach("Ahmet'le daha samimi konuş")); p.add(growJs.Prefs.teach('görüşmelerde kısa cümleler kur'));
  assert.match(p.hint(), /daha kısa cevap ver/); assert.ok(!p.hint().includes('samimi'));
  assert.deepEqual(p.style('Ahmet Yılmaz'), ['kısa cümleler kur', 'daha samimi konuş']); assert.deepEqual(p.style('Ayşe'), ['kısa cümleler kur']);
  assert.ok(p.undo()); assert.equal(p.list().length, 2);
  assert.match(callJs.systemPrompt({ owner: 'Emre', who: 'Ahmet', goal: 'x', facts: '', style: p.style('Ahmet') }), /daha samimi konuş/);
});

test('öğrenme: günlük bakış yalnızca güvenli ve gerçekten söylenmiş komutları alır', async () => {
  const g = new growJs.Grow(memStore({ log: [], made: [], last: 0, news: [] }));
  for (const t of ['Okulun sitesini aç', 'Ortalığı biraz sessizleştir', 'Masaüstündeki dosyaları sil', 'Bunu bir yere aç']) g.saw({ text: t, ms: 6000 });
  assert.ok(g.due());
  const j = { komutlar: [
    { soz: 'Okulun sitesini aç', adimlar: ["ktu.edu.tr'yi aç"] }, { soz: 'Ortalığı biraz sessizleştir', adimlar: ['sesi 20 yap'] },
    { soz: 'Masaüstündeki dosyaları sil', adimlar: ['dosyaları sil'] }, { soz: 'Bunu bir yere aç', adimlar: ["Chrome'u aç"] },
    { soz: 'Hiç söylenmedi aç', adimlar: ["Chrome'u aç"] }, { soz: 'Okulun sitesini aç', adimlar: ['bilgisayarı kapat'] },
  ] };
  let seen = '';
  const added = await g.review(async (p) => { seen = p; return '```json\n' + JSON.stringify(j) + '\n```'; }, CTX);
  assert.deepEqual(added.map((x) => x.text), ['Okulun sitesini aç', 'Ortalığı biraz sessizleştir']);
  assert.ok(!seen.includes('dosyaları sil')); assert.ok(!g.due());
  assert.equal(g.match('okulun sitesine gir').steps[0], "ktu.edu.tr'yi aç"); assert.ok(g.undo()); assert.equal(g.match('okulun sitesine gir'), null);
  assert.deepEqual(g.news(), ['Ortalığı biraz sessizleştir']); assert.deepEqual(g.news(), []);
  assert.deepEqual(g.take('bozuk', [], CTX), []);
});

test('YouTube Music: durum ve komutlar', async () => {
  const { YtMusic } = require('../src/ytmusic');
  const sent = [];
  const y = new YtMusic(require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'yt')), null, { fetch: async (u, o) => { sent.push([u.replace(/^.*\/api\/v1/, ''), o.body && JSON.parse(o.body)]); return { ok: true, status: 204 }; } });
  y.token = 't';
  const songs = []; let n = 0; y.on('track', (t) => songs.push(t)); y.on('state', () => { n++; });
  const s = { player: { trackState: 1, videoProgress: 10, volume: 50, queue: { repeatMode: 2, shuffleEnabled: true } }, video: { id: 'abc', title: 'Kuzu &amp; Kuzu', author: 'Tarkan - Topic', likeStatus: 2, durationSeconds: 200, thumbnails: [] }, playlistId: 'PL1' };
  y.take(s); y.take({ ...s, player: { ...s.player, videoProgress: 10.4 } }); assert.equal(n, 1);
  assert.deepEqual([songs[0].name, songs[0].artists, y.state.repeat, y.state.liked, y.state.progress], ['Kuzu & Kuzu', 'Tarkan', 'track', true, 10000]);
  await y.action('playTrack', { uri: 'yt:video:zzz' }); await y.action('toggle');
  assert.deepEqual(sent, [['/command', { command: 'changeVideo', data: { videoId: 'zzz', playlistId: 'RDAMVMzzz' } }], ['/command', { command: 'playPause' }]]);
  assert.equal(y.state.isPlaying, false);
  await assert.rejects(() => y.action('playContext', { uri: 'spotify:playlist:1' }));
  assert.deepEqual([one("YouTube Music'ten Tarkan çal").do, one("YouTube Music'ten Tarkan çal").q], ['song', 'Tarkan']);
});
