'use strict';
// The call window: listens to what the computer plays, plays Ada's voice into the virtual microphone,
// and shows the talk while it happens. The thinking is done in the main process (src/call.js).
const $ = (id) => document.getElementById(id);
const show = (id) => { for (const v of ['prep', 'live', 'report']) $(v).hidden = v !== id; scrollTo(0, 0); };
const CABLE = /cable input|cable in\b|vb-audio|voicemeeter|virtual audio|sanal ses/i;
let info = { voices: {}, calls: [], last: {} };
let outs = [];
let au = null;            // sound of the running call
let open = null;          // the report on screen
let goes = false;         // a call is starting or running

async function ask(fn, arg) {
  const r = await call.do(fn, arg);
  if (!r.ok) throw new Error(r.error);
  return r.result;
}

// ------------------------------------------------------------ before the call
async function devices() {
  const was = $('out').value || info.last.out || '';
  outs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audiooutput' && d.deviceId !== 'default' && d.deviceId !== 'communications');
  // VB-CABLE has two outputs; the plain one is what "CABLE Output" hears
  const cable = outs.filter((d) => CABLE.test(d.label)).sort((a, b) => /16ch/i.test(a.label) - /16ch/i.test(b.label));
  $('out').replaceChildren(...[...cable, ...outs.filter((d) => !cable.includes(d))].map((d) => new Option(d.label, d.label)));
  if (!cable.length) $('out').prepend(new Option('Sanal mikrofon bulunamadı', ''));
  $('out').value = outs.some((d) => d.label === was) ? was : cable[0] ? cable[0].label : '';
  $('cable').hidden = !!cable.length;
  $('cable-ok').hidden = !cable.length;
}
function voices() {
  const was = $('voice').value || info.last.voice || '';
  const l = info.voices[$('language').value] || [];
  $('voice').replaceChildren(...l.map(([v, n]) => new Option(n, v)));
  if (l.some(([v]) => v === was)) $('voice').value = was;
}
function past() {
  $('past').hidden = !info.calls.length;
  $('list').replaceChildren(...info.calls.map((c) => {
    const li = document.createElement('li');
    const b = li.appendChild(document.createElement('button'));
    b.append(Object.assign(document.createElement('b'), { textContent: c.who || (c.practice ? 'Prova' : 'Görüşme') }), Object.assign(document.createElement('time'), { textContent: when(c) }), Object.assign(document.createElement('p'), { textContent: c.report.ozet }));
    b.onclick = () => report(c);
    return li;
  }));
}
const mins = (ms) => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const when = (c) => new Date(c.at).toLocaleString('tr-TR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

async function refresh() {
  info = await ask('info');
  const l = info.last;
  if (!$('owner').value) $('owner').value = l.owner || '';
  if (!goes) { $('language').value = l.language || 'tr'; $('hear').checked = l.hear !== false; }
  voices();
  past();
}
function fill(x) {
  if (!x || goes) return;
  if (x.who) $('who').value = x.who;
  if (x.goal) $('goal').value = x.goal;
  show('prep');
  (x.goal ? $('start') : x.who ? $('goal') : $('who')).focus();
}

// ------------------------------------------------------------ sound
const RATE_IN = 16000;
const RATE_OUT = 24000;
async function listenTo(practice) {
  if (practice) return navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  const s = await navigator.mediaDevices.getDisplayMedia({ video: { width: 32, height: 32, frameRate: 1 }, audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  if (!s.getAudioTracks().length) { s.getTracks().forEach((t) => t.stop()); throw new Error('Bilgisayarın sesi alınamadı'); }
  return s;
}
async function openSound({ practice, out }) {
  const a = { practice, next: 0, playing: new Set(), mine: new Set(), flushed: false, got: 0, mic: null };
  a.stream = await listenTo(practice);
  try {
    a.in = new AudioContext({ sampleRate: RATE_IN });
    // Ada's voice for the owner's ears. It comes back with the computer's sound, so the same samples go to the
    // filter next to it (second channel) and are taken out again before anything is written down.
    a.ears = a.in.createGain();
    a.ears.gain.value = practice || !$('hear').checked ? 0 : 1;
    a.ears.connect(a.in.destination);
    const both = a.in.createChannelMerger(2);
    a.ears.connect(both, 0, 1);
    a.echo = new Echo();
    a.node = a.in.createScriptProcessor(1024, 2, 1);
    a.node.onaudioprocess = (e) => {
      const d = a.echo.run(e.inputBuffer.getChannelData(0), e.inputBuffer.getChannelData(1));
      if (!a.told && !a.echo.ok && a.echo.played > 5 * RATE_IN) { a.told = true; ask('echo').catch(() => {}); }
      const o = new Int16Array(d.length);
      let sum = 0;
      for (let i = 0; i < d.length; i++) { o[i] = Math.max(-1, Math.min(1, d[i])) * 32767; sum += d[i] * d[i]; }
      call.pcm(o.buffer);
      if ($('orb').dataset.s === 'listen') $('orb').style.setProperty('--v', Math.min(1, Math.sqrt(sum / d.length) * 9).toFixed(2));
    };
    a.in.createMediaStreamSource(new MediaStream(a.stream.getAudioTracks())).connect(both, 0, 0);
    both.connect(a.node);
    a.node.connect(a.in.destination);
    a.out = new AudioContext({ sampleRate: RATE_OUT });
    if (!practice) {
      const d = outs.find((x) => x.label === out);
      if (!d) throw new Error('Seçtiğin ses çıkışı bulunamadı');
      await a.out.setSinkId(d.deviceId);
    }
    await Promise.all([a.in.resume(), a.out.resume()]);
  } catch (e) { closeSound(a); throw e; }
  a.stream.getAudioTracks()[0].onended = () => { if (au === a) ask('finish').catch(() => {}); };
  return a;
}
function closeSound(a) {
  if (!a) return;
  clearTimeout(a.wait);
  if (a.node) a.node.onaudioprocess = null;
  for (const s of [a.stream, a.mic]) if (s) s.getTracks().forEach((t) => { t.onended = null; t.stop(); });
  for (const c of [a.in, a.out]) if (c) c.close().catch(() => {});
}
function play(buf) {
  const a = au;
  if (!a || !a.out) return;
  const bytes = new Uint8Array(buf);
  const n = bytes.byteLength >> 1;
  if (!n) return;
  const v = new DataView(bytes.buffer, bytes.byteOffset, n * 2);
  const b = a.out.createBuffer(1, n, RATE_OUT);
  const d = b.getChannelData(0);
  let sum = 0;
  for (let i = 0; i < n; i++) { d[i] = v.getInt16(i * 2, true) / 32768; sum += d[i] * d[i]; }
  const s = a.out.createBufferSource();
  s.buffer = b;
  s.connect(a.out.destination);
  const at = Math.max(a.out.currentTime + 0.06, a.next);
  a.next = at + b.duration;
  a.playing.add(s);
  a.flushed = false;
  a.got = Date.now();
  s.onended = () => { a.playing.delete(s); $('orb').style.setProperty('--v', Math.min(1, Math.sqrt(sum / n) * 6).toFixed(2)); drained(a); };
  s.start(at);
  if (a.ears.gain.value) {
    const m = a.in.createBufferSource();
    m.buffer = b;
    m.connect(a.ears);
    a.heard = Math.max(a.in.currentTime + 0.06, a.heard || 0);
    m.start(a.heard);
    a.heard += b.duration;
    a.mine.add(m);
    m.onended = () => a.mine.delete(m);
  }
}
// everything was played: right away when the voice said it was all, otherwise when nothing more comes
function drained(a) {
  clearTimeout(a.wait);
  if (au !== a || a.playing.size) return;
  if (a.flushed) { a.flushed = false; ask('played').catch(() => {}); } else a.wait = setTimeout(() => { if (au === a && !a.playing.size) ask('played').catch(() => {}); }, 2500);
}
function hush() {
  if (!au) return;
  for (const s of au.playing) { s.onended = null; try { s.stop(); } catch { /* not started */ } }
  au.playing.clear();
  for (const s of au.mine) { s.onended = null; try { s.stop(); } catch { /* not started */ } }
  au.mine.clear();
  au.heard = 0;
  au.next = 0;
  au.flushed = false;
  clearTimeout(au.wait);
}
// the owner speaks himself: his microphone goes where Ada's voice went
async function mine(on) {
  const a = au;
  if (!a || a.practice) return;
  if (!on) { if (a.mic) a.mic.getTracks().forEach((t) => t.stop()); a.mic = null; return; }
  if (a.mic) return;
  const label = info.mic;
  const d = (await navigator.mediaDevices.enumerateDevices()).find((x) => x.kind === 'audioinput' && (label ? x.label === label : !/cable output|vb-audio|voicemeeter/i.test(x.label)));
  a.mic = await navigator.mediaDevices.getUserMedia({ audio: { ...(d ? { deviceId: { exact: d.deviceId } } : {}), echoCancellation: true, autoGainControl: true } });
  a.out.createMediaStreamSource(a.mic).connect(a.out.destination);
}

// ------------------------------------------------------------ the call
async function begin(practice) {
  if (goes) return '';
  $('msg').textContent = '';
  const o = { who: $('who').value.trim(), owner: $('owner').value.trim(), goal: $('goal').value.trim(), facts: $('facts').value.trim(), language: $('language').value, voice: $('voice').value, out: $('out').value, hear: $('hear').checked, practice: !!practice };
  const miss = !o.owner ? ['owner', 'Adını yaz: Ada kimin adına konuştuğunu söyleyecek.'] : !o.goal ? ['goal', 'Ada\'nın ne konuşacağını yaz.'] : !practice && !o.out ? ['out', 'Önce sanal mikrofonu kur ya da bir ses çıkışı seç. İstersen kurmadan prova yapabilirsin.'] : null;
  if (miss) { $('msg').textContent = miss[1]; $(miss[0]).focus(); return miss[1]; }
  goes = true;
  $('start').disabled = $('practice').disabled = true;
  try {
    const a = await openSound(o);
    au = a;
    $('lines').replaceChildren();
    $('asked').hidden = true;
    $('live-msg').textContent = '';
    $('live-who').textContent = o.who || (practice ? 'Prova' : 'Görüşme');
    $('mine').hidden = practice;
    $('clock').textContent = '0:00';
    state('think');
    $('live-state').textContent = 'Bağlanıyor';
    show('live');
    a.from = Date.now();
    a.clock = setInterval(() => { $('clock').textContent = mins(Date.now() - a.from); }, 1000);
    await ask('start', o);
    return '';
  } catch (e) {
    stop();
    show('prep');
    $('msg').textContent = e.name === 'NotAllowedError' ? (practice ? 'Mikrofona izin yok: Windows Ayarlar, Gizlilik, Mikrofon.' : 'Bilgisayarın sesi alınamadı.') : e.message;
    return $('msg').textContent;
  }
}
function stop() {
  goes = false;
  if (au) clearInterval(au.clock);
  closeSound(au);
  au = null;
  $('start').disabled = $('practice').disabled = false;
}
const STATES = { wait: 'Karşı tarafın açması bekleniyor. Konuşunca Ada başlar.', listen: 'Dinliyor', think: 'Düşünüyor', talk: 'Ada konuşuyor', mine: 'Sen konuşuyorsun, Ada yalnızca not alıyor', report: 'Rapor hazırlanıyor' };
function state(s) {
  $('orb').dataset.s = s;
  $('orb').style.setProperty('--v', 0);
  $('live-state').textContent = STATES[s] || '';
  $('mine').textContent = s === 'wait' ? 'Şimdi başla' : s === 'mine' ? 'Ada devam etsin' : 'Ben konuşacağım';
  $('end').textContent = s === 'wait' ? 'Vazgeç' : 'Görüşmeyi bitir';
  $('tell').hidden = s === 'wait';
  $('end').disabled = $('mine').disabled = s === 'report';
}
const BY = { ada: 'Ada', owner: 'Senden Ada\'ya' };
function bubble(box, from, text, who) {
  const p = document.createElement('p');
  p.className = from;
  p.dataset.by = BY[from] || who || 'Karşıdaki';
  p.textContent = text;
  box.append(p);
  return p;
}
function line(from, text, part) {
  const box = $('lines');
  const down = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
  const old = box.querySelector('.part');
  if (from === 'them' && old) old.remove();
  const p = bubble(box, from, text, $('who').value.trim());
  if (part) p.classList.add('part');
  if (down) box.scrollTop = box.scrollHeight;
}

// ------------------------------------------------------------ the report
function plain(c) {
  const r = c.report;
  const part = (h, l) => (l.length ? `\n${h}\n${l.map((x) => `- ${x}`).join('\n')}\n` : '');
  return `${c.who || 'Görüşme'} · ${when(c)}\n\n${r.ozet}\n${part('Öğrenilenler', r.ogrenilenler)}${part('Senden beklenen', r.beklenenler)}${part('Açık kalan', r.acik)}`;
}
function report(c) {
  open = c;
  $('rep-who').textContent = c.who || (c.practice ? 'Prova' : 'Görüşme');
  $('rep-when').textContent = `${when(c)} · ${mins(c.ms)}${c.why === 'error' ? ' · bir sorun yüzünden erken bitti' : ''}`;
  $('rep-sum').textContent = c.report.ozet;
  $('rep-parts').replaceChildren(...[['Senden beklenen', c.report.beklenenler], ['Öğrenilenler', c.report.ogrenilenler], ['Açık kalan', c.report.acik]].filter(([, l]) => l.length).flatMap(([h, l]) => {
    const ul = document.createElement('ul');
    ul.append(...l.map((x) => Object.assign(document.createElement('li'), { textContent: x })));
    return [Object.assign(document.createElement('h2'), { textContent: h }), ul];
  }));
  $('rep-lines').replaceChildren();
  for (const l of c.lines) bubble($('rep-lines'), l.from, l.text, c.who);
  $('rep-copy').textContent = 'Raporu kopyala';
  show('report');
}

call.on((m) => {
  if (m.audio) play(m.audio);
  if (m.flushed && au) { au.flushed = true; drained(au); }
  if (m.hush) hush();
  if (m.state) { state(m.state); mine(m.state === 'mine').catch(() => { $('live-msg').textContent = 'Mikrofonun açılamadı.'; }); }
  if (m.part) line('them', m.part, true);
  if (m.line) line(m.line.from, m.line.text);
  if (m.ask) { $('asked-text').textContent = m.ask; $('asked').hidden = false; $('tell-text').focus(); }
  if (m.trouble) $('live-msg').textContent = m.trouble;
  if (m.end) { stop(); report(m.end); refresh().catch(() => {}); }
  else if (m.end === null) { stop(); show('prep'); }
  if (m.fill) fill(m.fill);
});

$('start').onclick = () => begin(false);
$('practice').onclick = () => begin(true);
$('language').onchange = voices;
$('get-cable').onclick = () => ask('cable').catch(() => {});
$('end').onclick = () => ask('end').catch(() => {});
$('mine').onclick = () => ($('orb').dataset.s === 'wait' ? ask('now') : ask('mine', $('orb').dataset.s !== 'mine')).catch(() => {});
$('tell').onsubmit = (e) => { e.preventDefault(); const t = $('tell-text').value.trim(); if (!t) return; $('tell-text').value = ''; $('asked').hidden = true; ask('tell', t).catch(() => {}); };
$('clear').onclick = async () => { if ($('clear').dataset.sure) { info.calls = await ask('drop', 'all'); past(); } else { $('clear').dataset.sure = 1; $('clear').textContent = 'Emin misin? Hepsini sil'; setTimeout(() => { delete $('clear').dataset.sure; $('clear').textContent = 'Hepsini sil'; }, 4000); } };
$('rep-del').onclick = async () => { info.calls = await ask('drop', open.id); past(); show('prep'); };
$('rep-copy').onclick = async () => { await ask('copy', plain(open)); $('rep-copy').textContent = 'Kopyalandı'; };
$('rep-file').onclick = () => ask('file', open.id).catch((e) => { $('rep-when').textContent = e.message; });
$('folder').onclick = () => ask('folder').catch(() => {});
$('rep-back').onclick = () => show('prep');
navigator.mediaDevices.addEventListener('devicechange', () => { if (!goes) devices(); });
const ready = (async () => { await refresh(); await devices(); fill(await ask('waiting')); })();
// asked for by voice: the same start, without anybody touching the form. -> what went wrong, or ''
async function byVoice(o) {
  await ready;
  if (goes) return '';
  for (const k of ['who', 'goal', 'owner']) $(k).value = o[k] || '';
  $('facts').value = '';
  $('language').value = o.language;
  voices();
  return begin(o.practice);
}
// right after the window opens the list may still be empty or without names
const cable = async () => {
  await ready;
  for (let i = 0; i < 5; i++) {
    if (i) await new Promise((ok) => setTimeout(ok, 250));
    await devices();
    if (outs.some((d) => CABLE.test(d.label))) return true;
  }
  return false;
};
