'use strict';
/* global ada */
const $ = (id) => document.getElementById(id);
const steps = [...document.querySelectorAll('section')];
let at = 0;
let live = false;       // the key works

const say = (id, text, kind = '') => { $(id).textContent = text; $(id).className = `msg ${kind}`; };
function go(n) {
  at = Math.max(0, Math.min(steps.length - 1, n));
  steps.forEach((s, i) => { s.hidden = i !== at; });
  document.querySelectorAll('.dots li').forEach((d, i) => d.classList.toggle('on', i <= at));
  const h = steps[at].querySelector('h1');
  h.tabIndex = -1;
  h.focus({ preventScroll: true });
  if (at === 1) openMic(); else closeMic();
  if (at === 2) status();
  if (at === 3) listen();
}
document.querySelectorAll('[data-next]').forEach((b) => b.addEventListener('click', () => go(at + 1)));
document.querySelectorAll('[data-back]').forEach((b) => b.addEventListener('click', () => go(at - 1)));

// ---- microphone: only its level is looked at, nothing is kept
let mic = null;
async function openMic() {
  closeMic();
  const me = mic = { on: true };
  try {
    const list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput');
    const want = $('mic').value;
    const d = want && list.find((x) => x.label === want);
    me.stream = await navigator.mediaDevices.getUserMedia({ audio: { autoGainControl: true, noiseSuppression: false, ...(d ? { deviceId: { exact: d.deviceId } } : {}) } });
    if (!me.on) { me.stream.getTracks().forEach((t) => t.stop()); return; }
    fill();
    me.ctx = new AudioContext();
    const an = me.ctx.createAnalyser();
    an.fftSize = 1024;
    me.ctx.createMediaStreamSource(me.stream).connect(an);
    const buf = new Float32Array(an.fftSize);
    const from = Date.now();
    let peak = 0;
    say('mic-msg', 'Bir şeyler söyle…');
    while (me.on) {
      await new Promise((r) => setTimeout(r, 50));
      an.getFloatTimeDomainData(buf);
      const rms = Math.sqrt(buf.reduce((a, v) => a + v * v, 0) / buf.length);
      peak = Math.max(peak, rms);
      $('bar').style.transform = `scaleX(${Math.max(0, Math.min(1, (20 * Math.log10(rms + 1e-7) + 58) / 40)).toFixed(2)})`;
      if (peak > 0.012) say('mic-msg', 'Seni duyuyorum.', 'ok');
      else if (Date.now() - from > 6000) say('mic-msg', peak < 0.0012 ? 'Bu mikrofondan ses gelmiyor. Başka birini seç ya da sessizde olup olmadığına bak.' : 'Sesin çok kısık geliyor. Biraz yaklaş ya da Windows\'ta mikrofon seviyesini yükselt.', 'err');
    }
  } catch (e) { if (me.on) say('mic-msg', e.name === 'NotFoundError' ? 'Mikrofon bulunamadı.' : 'Mikrofona erişilemedi. Windows Ayarlar, Gizlilik ve güvenlik, Mikrofon bölümünde masaüstü uygulamalarına izin ver.', 'err'); }
}
function closeMic() {
  const m = mic;
  mic = null;
  if (!m) return;
  m.on = false;
  if (m.stream) m.stream.getTracks().forEach((t) => t.stop());
  if (m.ctx) m.ctx.close().catch(() => {});
}
let filled = false;
async function fill() {
  if (filled) return;
  filled = true;
  const s = await ada.settings();
  const names = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput' && d.label && !['default', 'communications'].includes(d.deviceId)).map((d) => d.label);
  for (const n of new Set(names)) $('mic').append(new Option(n, n));
  const c = (s && s.config) || {};
  if (names.includes(c.voiceMic)) $('mic').value = c.voiceMic;
}
$('mic').addEventListener('change', async () => { await ada.setSettings({ voiceMic: $('mic').value }); openMic(); });

// ---- key
async function status() {
  const r = await ada.call('voice', 'status');
  if (!r.ok) return;
  live = r.result.live;
  const any = live || r.result.key;
  if (any && !$('key-msg').textContent) say('key-msg', live ? 'Deepgram zaten bağlı, devam edebilirsin.' : 'Groq bağlı. Deepgram eklersen daha hızlı olur.', 'ok');
  $('to-try').disabled = !any;
  $('claude').textContent = r.result.claude ? 'Claude Code bilgisayarında bulundu.' : 'Claude Code bulunamadı. Hazır komutlar yine çalışır; gerisi için Claude Code kurup giriş yapman gerekir.';
}
$('dg').addEventListener('click', () => ada.open('https://console.deepgram.com/'));
$('key-save').addEventListener('click', async () => {
  const k = $('key').value.trim();
  if (!k) { say('key-msg', 'Önce anahtarı yapıştır.', 'err'); return; }
  $('key-save').disabled = true;
  say('key-msg', 'Deneniyor…');
  const r = await ada.call('voice', 'tryLiveKey', k);
  $('key-save').disabled = false;
  if (r.ok) { $('key').value = ''; say('key-msg', 'Bağlandı.', 'ok'); status(); } else say('key-msg', r.error, 'err');
});
$('key').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('key-save').click(); });

// ---- the first command
let from = 0;
async function listen() {
  from = Date.now();
  const s = await ada.settings();
  $('screen').checked = !!(s && s.config && s.config.voiceScreen);
  await ada.call('voice', 'listen', true);
}
setInterval(async () => {
  if (at !== 3) return;
  const r = await ada.call('voice', 'heard');
  const h = r.ok && r.result[0];
  if (!h || h.at < from) return;
  const b = document.createElement('b');
  b.textContent = `“${h.text}”`;
  const s = document.createElement('span');
  s.textContent = h.what;
  $('heard').replaceChildren(b, s);
  $('heard').classList.add('ok');
}, 400);
$('screen').addEventListener('change', () => ada.setSettings({ voiceScreen: $('screen').checked }));
$('done').addEventListener('click', async () => { await ada.call('voice', 'tourDone'); window.close(); });
window.addEventListener('beforeunload', closeMic);
go(0);
