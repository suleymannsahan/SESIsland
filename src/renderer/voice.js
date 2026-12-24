'use strict';
/* global Ada, ada */
// Voice assistant. Ctrl+Alt+S turns it on; it then stays on and listens until it is turned off
// (the shortcut again, or "dinlemeyi bırak"). Only pieces that contain speech leave this file: the
// microphone's sound is kept for under a second so the first word is never cut, then dropped.
// While Claude is working the same shortcut stops the work and listening goes on.
(() => {
  const { S, esc, I } = Ada;
  const MIC = '<svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/></svg>';
  const RATE = 16000;
  const CHUNK = 1024;               // 64 ms
  const PRE = 12;                   // chunks kept from before the speech (~0.75 s)
  const SOON = 5;                   // the first short pause (~0.32 s): clear commands start here
  const SILENCE = 12;               // quiet chunks that end a sentence (~0.77 s)
  const MAX = Math.round(30000 / 64);
  const FAINT = 0.0012;             // below this the microphone gives practically nothing
  // loudness as the ear hears it: -58 dB … -18 dB -> 0 … 1
  Ada.micLevel = (rms) => Math.max(0, Math.min(1, (20 * Math.log10(rms + 1e-7) + 58) / 40));

  const V = { on: false, opening: false, speech: false, hearing: 0, work: '', steps: [], write: '', now: '', queue: [], live: '', hidden: false, res: null, gen: 0, job: 0, last: 0, level: 0, hints: 0 };
  let A = null;                     // the open microphone
  // no listening at all: Ada is in a call for the user, or the user is in one himself
  const shut = () => !!V.call || (V.away && !V.anyway);
  // music is playing: nothing is shown or lit until somebody says "Ada"
  const forAda = () => !V.music || !!V.res || /(?:^|[\s,.!?])ada(?=[\s,.!?]|$)/iu.test(V.live);
  let lastErr = '';
  let lastErrAt = 0;
  Ada.voiceOn = () => V.on;
  Ada.voiceMicHtml = () => `<span class="vmic von" title="Sesli asistan dinliyor · kapatmak için Ctrl+Alt+S">${MIC}</span>`;
  // the light round the screen: with your voice, while Claude thinks, while it works
  let lit = 'off';
  function light(level) {
    const talking = V.speech && !!A && (A.voiced >= 5 || !!V.live) && forAda();
    const m = talking ? 'speech' : V.work && !V.hidden ? (V.steps.length ? 'work' : 'think') : V.hearing && V.live ? 'think' : 'off';
    if (m === lit && !(m === 'speech' && level !== undefined)) return;
    lit = m;
    ada.voiceLight(m, level);
  }
  const blink = (ok) => { lit = 'off'; ada.voiceLight(ok ? 'done' : 'error'); };
  const draw = () => { light(); Ada.render(); };

  // ------------------------------------------------------------ views
  const bars = '<span class="vbars" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>';
  const btn = (act, label) => `<button class="ic xs vstop" data-act="voice:${act}" title="${label}" aria-label="${label}">${I.x}</button>`;
  const pill = (key, status, html) => ({ mode: 'pill', key: 'voice:' + key, status, html: `<div class="pill voice-pill">${html}</div>` });

  Ada.voiceView = () => {
    const r = V.res;
    if (r && r.confirm) {
      return {
        mode: 'card', key: 'voice:confirm', status: 'waiting',
        html: `<div class="card"><div class="card-head"><span class="vmic">${MIC}</span><span class="proj">Emin misin?</span></div>
          <h2>${esc(r.confirm)}</h2>
          <div class="actions"><button class="btn-allow" data-act="voice:yes">Evet <kbd>Ctrl+Alt+Y</kbd></button><button class="btn-deny" data-act="voice:no">Vazgeç</button></div></div>`,
      };
    }
    if (V.opening) return pill('open', 'idle', `<span class="vmic off">${MIC}</span><span class="act">Mikrofon açılıyor…</span>${btn('off', 'Vazgeç')}`);
    if (V.work && !V.hidden) {
      const mark = { run: '<i class="spin" aria-hidden="true"></i>', ok: '✓', no: '!' };
      const rows = V.steps.slice(-5).map((s, i, all) => `<li data-s="${s.state}"><b>${mark[s.state]}</b><span>${esc(s.state === 'run' && i === all.length - 1 && V.now ? V.now : s.text)}</span></li>`).join('');
      return {
        mode: 'card', key: 'voice:work', status: 'working',
        html: `<div class="card voice-work"><div class="card-head">${Ada.lighthouse('working')}<span class="proj vtext" data-region="vtitle">${esc(V.work)}</span><span class="queue" data-region="vlisten">${V.speech ? `<span class="vhear">Dinliyorum ${bars}</span>` : V.hearing ? 'Anlıyorum…' : ''}</span>${btn('stop', 'Durdur')}</div>
          <ul class="vsteps" data-region="vsteps">${rows || (V.write ? '' : '<li data-s="run"><b><i class="spin"></i></b><span>Düşünüyor…</span></li>')}</ul>
          <div data-region="vlive">${V.live ? `<p class="vlive">“${esc(V.live)}”</p>` : ''}</div>
          <div data-region="vwrite">${V.write ? `<p class="msg vsay">${esc(V.write)}</p>` : ''}${V.queue.length ? `<p class="fine vq">Sırada: ${V.queue.filter((q) => !q.maybe).map((q) => `“${esc(q.text)}”`).join(', ')}</p>` : ''}</div></div>`,
      };
    }
    if (V.call && !r) return pill('call', 'working', `<span class="vmic off">${MIC}</span><span class="proj">${V.call.wait ? 'Aramayı bekliyor' : 'Ada görüşüyor'}</span><span class="act">${esc(V.call.who)}</span>${btn('callend', V.call.wait ? 'Vazgeç' : 'Görüşmeyi bitir')}`);
    if ((V.speech || (V.live && V.hearing)) && forAda()) return pill('speech', 'working', `<span class="vmic">${MIC}</span><span class="proj vsaid" data-region="vsaid">${V.live ? `<bdi>${esc(V.live)}</bdi>` : 'Dinliyorum'}</span>${bars}`);
    if (r && r.card) {
      return {
        mode: 'card', key: 'voice:card' + r.id, status: r.ok ? 'done' : 'error',
        html: `<div class="card"><div class="card-head"><span class="vmic">${MIC}</span><span class="proj vtext">${esc(r.text || 'Sesli asistan')}</span><span class="queue"></span>${btn('close', 'Kapat')}</div>
          <p class="msg vsay">${esc(r.say)}</p>${r.list ? `<ul class="vhelp">${r.list.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>` : ''}</div>`,
      };
    }
    if (r) return pill('ok' + r.id, r.ok ? 'done' : 'error', `<span class="vmic">${MIC}</span><span class="proj vtext">${esc(r.say)}</span>${r.text ? `<span class="act vtext">“${esc(r.text)}”</span>` : ''}`);
    if (V.hearing && forAda()) return pill('hear', 'working', `<span class="vmic">${MIC}</span><span class="proj">Anlıyorum…</span>`);
    if (V.dict) return pill('dict', 'working', `<span class="vmic">${MIC}</span><span class="proj">Yazıyorum</span><span class="act">bitince “dikteyi bitir” de</span>`);
    return null; // standing by: the island is free for everything else, with a small microphone on it
  };

  // ------------------------------------------------------------ speaking (Windows' own Turkish voice)
  const synth = window.speechSynthesis;
  const CABLE = /cable output|vb-audio|voicemeeter/i;
  const trVoice = () => (synth ? synth.getVoices().find((v) => /^tr\b/i.test(v.lang)) : null) || null;
  if (synth) synth.getVoices(); // the list loads in the background
  let speaking = false;
  let deafUntil = 0;                // don't listen to our own voice
  function hush() { speaking = false; if (synth) synth.cancel(); }
  function speak(text, r, always) {
    const voice = trVoice();
    if (!voice || !(S.config.voiceTalk || always) || !text || V.call) return;
    hush();
    const u = new SpeechSynthesisUtterance(text.slice(0, 1200));
    u.voice = voice;
    u.lang = voice.lang;
    u.rate = 1.1;
    speaking = true;
    r.until = Date.now() + 90000;   // the card stays as long as it is being read
    u.onend = u.onerror = () => { speaking = false; deafUntil = Date.now() + 350; r.until = Math.min(r.until, Date.now() + 2500); };
    synth.speak(u);
    // some voices never report the end
    setTimeout(() => { if (speaking && V.res === r) { speaking = synth.speaking; } }, 3000 + text.length * 120);
  }

  // ------------------------------------------------------------ results
  let ids = 0;
  function show(x) {
    const say = x.say || '';
    if (!say && !x.confirm) return;
    // Claude is at work: small results join its list instead of covering it
    if (V.work && !x.confirm) { V.steps.push({ text: say, state: x.ok === false ? 'no' : 'ok' }); draw(); return; }
    const card = !!x.card || say.length > 60;
    const r = { id: ++ids, say, list: Array.isArray(x.list) ? x.list : null, ok: x.ok !== false, card, confirm: x.confirm || null, text: x.text || '', until: x.confirm ? Date.now() + 20000 : Date.now() + (card ? Math.min(20000, (x.list ? 9000 : 5000) + say.length * 45) : 3000) };
    V.res = r;
    if (!r.confirm && !V.speech) blink(r.ok);
    if (r.confirm || !r.ok) Ada.chime('ask');
    if (x.speak) speak(say, r, x.speak === 'always');
    draw();
  }
  function fail(e, text) {
    const say = String(e || 'Bir sorun oldu');
    if (say === lastErr && Date.now() - lastErrAt < 20000) return; // the same trouble again and again
    lastErr = say;
    lastErrAt = Date.now();
    show({ ok: false, say, card: true, text });
  }

  async function work(text, maybe) {
    const job = ++V.job;
    Object.assign(V, { work: text, steps: [], write: '', now: '', res: null, hidden: !!maybe });
    draw();
    const c = await ada.call('voice', 'claude', { text, maybe: !!maybe });
    if (job !== V.job) return;
    V.work = '';
    const next = V.queue.shift();
    if (!c.ok) { V.queue = []; fail(c.error, text); draw(); return; }
    if (!c.result.cancelled) { Ada.chime('done'); if (!next) show({ say: c.result.say, text, card: true, speak: true }); }
    if (next) work(next.text, next.maybe); else draw();
  }
  // work that was asked for from the phone shows here too, and holds the queue the same way
  function remote(m) {
    if (m.remote) { V.job++; Object.assign(V, { work: m.remote, steps: [], write: '', now: '', res: null, hidden: false, far: true }); draw(); return; }
    if (!V.far) return;
    V.far = false;
    const text = V.work;
    V.work = '';
    const next = V.queue.shift();
    const x = m.remoteEnd;
    if (x.say && !next) show({ say: x.say, ok: x.ok, text, card: true });
    if (next) work(next.text, next.maybe); else draw();
  }
  function stopWork(say) {
    V.far = false;
    V.job++;
    V.work = '';
    V.queue = [];
    hush();
    ada.call('voice', 'cancel');
    if (say) show({ say }); else draw();
  }

  // sentences are handled one after the other, listening goes on meanwhile
  let chain = Promise.resolve();
  function heard(wav, a, u) {
    const gen = V.gen;
    const tail = !!(a && a.tail);   // what was left after a command that already ran
    V.hearing++;
    draw();
    chain = chain.then(async () => {
      const r = gen === V.gen && !(a && a.taken === u) ? await ada.call('voice', 'hear', { audio: wav, mime: 'audio/wav', busy: !!V.work, tail, quiet: SILENCE * 64 }) : null;
      V.hearing = Math.max(0, V.hearing - 1);
      if (!V.speech) V.live = '';
      if (!r || gen !== V.gen) { draw(); return; }
      if (!r.ok) { fail(r.error); return; }
      const x = r.result || {};
      if (x.off) { turnOff(); show({ say: 'Dinlemeyi bıraktım' }); return; }
      if (x.stop) { stopWork(x.say || 'Durdurdum'); return; }
      if (x.unnamed) { if (V.hints++ < 3) show({ say: 'Bana diyorsan “Ada” diye başla', text: x.text }); draw(); return; }
      if (x.claude) { if (V.work) { V.queue = [...V.queue, { text: x.text, maybe: x.maybe }].slice(0, 5); draw(); } else work(x.text, x.maybe); return; }
      if (x.ignored || x.typed) { draw(); return; }
      if (x.empty) { draw(); return; }
      show(x);
    }).catch((e) => { fail(e.message); });
  }

  // The first short pause: if what was said so far is a complete, harmless command, do it now.
  function soon(a) {
    const u = a.utter;
    const sound = wav(a.buf);
    const gen = V.gen;
    a.asking = true;
    chain = chain.then(async () => {
      if (gen !== V.gen || a.utter !== u) return;
      const r = await ada.call('voice', 'hear', { audio: sound, mime: 'audio/wav', busy: !!V.work, soon: true, quiet: a.quiet * 64 });
      if (gen !== V.gen || !r.ok) { if (r && !r.ok && gen === V.gen) { a.taken = u; if (a.utter === u) endUtter(a); fail(r.error); } return; }
      const x = r.result || {};
      if (x.wait || x.cancelled) return;
      // done: these words are dealt with; keep listening for what comes after them
      a.taken = u;
      if (a.utter === u && a.buf) { const rest = a.quiet < 3 ? a.buf.slice(-(3 + PRE)) : null; endUtter(a); if (rest) begin(a, rest, true); }
      if (x.stop) stopWork(x.say || 'Durdurdum');
      else if (x.claude) { if (V.work) { V.queue = [...V.queue, { text: x.text, maybe: x.maybe }].slice(0, 5); draw(); } else work(x.text, x.maybe); }
      else if (x.ignored || x.unnamed) draw(); else show(x);
    }).catch((e) => { fail(e.message); }).finally(() => { a.asking = false; });
  }
  function begin(a, chunks, sent) {
    a.buf = chunks;
    a.utter = ++utters;
    a.voiced = 3;
    a.quiet = 0;
    a.asked = 0;
    a.tail = !!sent;
    V.live = '';
    V.speech = true;
    if (!sent) for (const c of chunks) stream(c);
  }
  function endUtter(a) { a.buf = null; a.asked = 0; V.speech = false; V.live = ''; draw(); }
  let utters = 0;
  // sound for the live connection: 16-bit, only while somebody speaks
  function stream(c) {
    const o = new Int16Array(c.length);
    for (let i = 0; i < c.length; i++) o[i] = Math.max(-1, Math.min(1, c[i])) * 32767;
    ada.voicePcm(o.buffer);
  }

  // ------------------------------------------------------------ microphone
  function wav(chunks) {
    const n = chunks.length * CHUNK;
    const b = new ArrayBuffer(44 + n * 2);
    const d = new DataView(b);
    const str = (o, s) => { for (let i = 0; i < s.length; i++) d.setUint8(o + i, s.charCodeAt(i)); };
    str(0, 'RIFF'); d.setUint32(4, 36 + n * 2, true); str(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true);
    d.setUint32(24, RATE, true); d.setUint32(28, RATE * 2, true); d.setUint16(32, 2, true); d.setUint16(34, 16, true); str(36, 'data'); d.setUint32(40, n * 2, true);
    let o = 44;
    for (const c of chunks) for (let i = 0; i < CHUNK; i++, o += 2) d.setInt16(o, Math.max(-1, Math.min(1, c[i])) * 32767, true);
    return b;
  }

  function closeMic() {
    const a = A;
    A = null;
    V.speech = false;
    if (!a) return;
    a.node.onaudioprocess = null;
    a.stream.getTracks().forEach((t) => { t.onended = null; t.stop(); });
    a.ctx.close().catch(() => {});
  }

  /** stop listening for now, without turning the assistant off */
  function deafen() { const had = A && A.buf; closeMic(); V.live = ''; V.hearing = 0; V.gen++; if (had) ada.call('voice', 'drop'); }

  async function openMic() {
    const gen = V.gen;
    const want = S.config.voiceMic || '';
    const audio = { channelCount: 1, echoCancellation: true, noiseSuppression: false, autoGainControl: true };
    // the microphone chosen in Settings (by name); if it is unplugged, Windows' default one
    if (want) {
      const d = (await navigator.mediaDevices.enumerateDevices()).find((x) => x.kind === 'audioinput' && x.label === want);
      if (d) audio.deviceId = { exact: d.deviceId };
    }
    // a virtual cable makes itself Windows' default microphone when it is installed: nobody speaks into that
    if (!audio.deviceId) {
      const all = (await navigator.mediaDevices.enumerateDevices()).filter((x) => x.kind === 'audioinput');
      const real = all.filter((x) => !CABLE.test(x.label) && !['default', 'communications'].includes(x.deviceId));
      const first = all.find((x) => x.deviceId === 'default');
      if (first && CABLE.test(first.label) && real.length) audio.deviceId = { exact: real[0].deviceId };
    }
    const stream = await navigator.mediaDevices.getUserMedia({ audio });
    if (gen !== V.gen || A) { stream.getTracks().forEach((t) => t.stop()); return; }
    const track = stream.getAudioTracks()[0];
    const ctx = new AudioContext({ sampleRate: RATE });
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const node = ctx.createScriptProcessor(CHUNK, 1, 1);
    const a = { stream, ctx, node, want, mic: track.label || 'mikrofon', at: Date.now(), first: 0, peak: 0, floor: 0, pre: [], buf: null, voiced: 0, quiet: 0, run: 0, told: false };
    node.onaudioprocess = (e) => onChunk(a, e.inputBuffer.getChannelData(0));
    track.onended = () => { if (A === a) closeMic(); }; // unplugged: the watcher below opens it again
    ctx.createMediaStreamSource(stream).connect(node);
    node.connect(ctx.destination); // needed to run; it plays silence
    A = a;
  }

  function onChunk(a, data) {
    const now = Date.now();
    a.at = now;
    let sum = 0;
    for (const v of data) sum += v * v;
    const rms = Math.sqrt(sum / data.length);
    if (!a.first) { a.first = now; V.opening = false; draw(); }
    a.peak = Math.max(a.peak, rms);
    if (!a.told && a.peak < FAINT && now - a.first > 8000) {
      a.told = true;
      fail(`“${a.mic}” mikrofonundan ses gelmiyor. Windows'ta kapalı (sessizde) olabilir; Ayarlar, Sesli asistan bölümünden de deneyebilirsin.`);
    }
    if (speaking || now < deafUntil) { a.pre = []; a.run = 0; if (a.buf) { endUtter(a); ada.call('voice', 'drop'); } return; }
    // the room's own noise: follows quiet moments quickly and rises slowly
    if (!a.floor && rms) a.floor = Math.min(rms, 0.005);
    a.floor = rms < a.floor ? a.floor * 0.8 + rms * 0.2 : a.floor * (a.buf ? 1.002 : 1.01);
    const loud = rms > Math.min(0.03, Math.max(0.003, a.floor * 3));
    a.run = loud ? a.run + 1 : 0;
    const copy = new Float32Array(data);
    if (!a.buf) {
      a.pre.push(copy);
      if (a.pre.length > PRE) a.pre.shift();
      if (a.run < 3) return;
      begin(a, a.pre);
      a.pre = [];
      if (V.res && !V.res.confirm) V.res = null;
      draw();
      return;
    }
    a.buf.push(copy);
    stream(copy);
    if (loud) { a.voiced++; a.quiet = 0; } else a.quiet++;
    // ask once per pause, and only when something new was said since the last time
    if (a.quiet === SOON && a.voiced >= 5 && a.voiced > a.asked + 2 && !a.asking) { a.asked = a.voiced; soon(a); }
    V.level = V.level * 0.5 + Ada.micLevel(rms) * 0.5;
    light(Math.round(V.level * 100) / 100);
    Ada.inner.querySelectorAll('.vbars i').forEach((el, i) => { el.style.height = `${18 + 82 * Math.min(1, V.level * [0.6, 0.85, 1.1, 0.85, 0.6][i])}%`; });
    if (a.quiet < SILENCE && a.buf.length < MAX) return;
    const chunks = a.buf.slice(0, a.buf.length - Math.max(0, a.quiet - 5));
    const real = a.voiced >= 5;     // a click or a cough is not a sentence
    const keep = V.live;
    const u = a.utter;
    endUtter(a);
    if (real) { V.live = keep; heard(wav(chunks), a, u); } else ada.call('voice', 'drop');
  }

  // ------------------------------------------------------------ on / off
  async function turnOn() {
    const gen = ++V.gen;
    V.on = true;
    V.opening = true;
    V.hints = 0;
    V.res = null;
    lastErr = '';
    draw();
    const st = await ada.call('voice', 'ready', true);
    if (gen !== V.gen) return;
    if (!st.ok || !st.result) { turnOff(); ada.call('voice', 'tour'); return; }
    await tryMic();
    if (V.on && A) Ada.chime('hello');
    ada.call('voice', 'around');
  }
  let trying = false;
  async function tryMic() {
    if (trying || A || !V.on || shut()) { if (shut()) V.opening = false; return; }
    trying = true;
    try { await openMic(); } catch (e) {
      V.opening = false;
      fail(e.name === 'NotFoundError' ? 'Mikrofon bulunamadı, takılınca dinlemeye devam edeceğim' : 'Mikrofona erişilemedi. Windows Ayarlar, Gizlilik, Mikrofon bölümünde masaüstü uygulamalarına izin ver.');
    }
    trying = false;
  }
  function turnOff() {
    if (V.res && V.res.confirm) ada.call('voice', 'confirm', false);
    if (V.work) stopWork();
    V.gen++;
    V.dict = false;
    V.on = false;
    V.opening = false;
    V.res = null;
    hush();
    closeMic();
    ada.call('voice', 'ready', false);
    draw();
  }
  // keeps listening alive: unplugged microphone, sleep, another microphone chosen in Settings
  setInterval(() => {
    if (V.res && Date.now() > V.res.until && !(V.res.card && Ada.ui.pointer)) {
      if (V.res.confirm) confirm(false); else { V.res = null; draw(); }
    }
    if (!V.on || trying) return;
    if (shut()) { if (A) deafen(); return; }
    if (A && (Date.now() - A.at > 6000 || A.want !== (S.config.voiceMic || ''))) closeMic();
    if (!A && Date.now() - V.last > 1500) { V.last = Date.now(); tryMic(); }
  }, 300);

  async function confirm(yes) {
    V.res = null;
    draw();
    const r = await ada.call('voice', 'confirm', yes);
    if (!yes) return;
    if (r.ok) show(r.result || {}); else fail(r.error);
  }

  let pressedAt = 0;
  ada.on('island:voice', (cmd) => {
    if (cmd && typeof cmd === 'object') {
      const l = cmd.live;
      if (cmd.remote || cmd.remoteEnd) { remote(cmd); return; }
      // something finished by itself (an upload, a project), or Ada has a suggestion
      if (cmd.call !== undefined) { V.call = cmd.call; if (shut()) deafen(); draw(); return; }
      if (cmd.around) {
        const was = V.away;
        Object.assign(V, cmd.around);
        if (!V.away) V.anyway = false;
        if (shut()) deafen();
        if (V.on && !V.call && !V.anyway && was !== undefined && !!was !== !!V.away) show({ say: V.away ? 'Görüşmedesin, bitene kadar dinlemiyorum' : 'Yine dinliyorum' });
        draw();
        return;
      }
      if (cmd.dict !== undefined) { V.dict = cmd.dict; draw(); return; }
      if (cmd.note) { if (V.res && V.res.confirm) return; show(cmd.note); return; }
      if (cmd.hearing !== undefined) { if (A && (A.buf || V.hearing)) { V.live = cmd.hearing; draw(); } if (cmd.now && A && A.buf && !A.asking && A.now !== `${A.utter}${cmd.hearing}`) { A.now = `${A.utter}${cmd.hearing}`; soon(A); } return; }
      if (!V.work || !l) return;
      // a sentence that may not have been for us shows up once Claude takes it on
      if (l.step || (l.write && !/^\W*Y?O?K?\W*$/.test(l.write))) V.hidden = false;
      if (l.step) { V.steps.push({ id: l.id, text: l.step, state: 'run' }); V.now = ''; V.write = ''; }
      if (l.done) { const s = V.steps.find((x) => x.id === l.done); if (s) s.state = l.ok ? 'ok' : 'no'; V.now = ''; }
      if (l.now) V.now = l.now;
      if (l.write) V.write = l.write;
      draw();
      return;
    }
    if (cmd === 'yes' || cmd === 'no') { if (V.res && V.res.confirm) confirm(cmd === 'yes'); return; }
    // a held-down shortcut repeats
    const now = Date.now();
    const held = now - pressedAt < 350;
    pressedAt = now;
    if (held) return;
    if (V.call) { ada.call('voice', V.call.wait ? 'callEnd' : 'calls'); return; }
    if (!V.on) turnOn();
    else if (V.away && !V.anyway) { V.anyway = true; show({ say: 'Dinliyorum' }); }
    else if (V.work) stopWork('Durdurdum, dinlemeye devam ediyorum');
    else if (speaking) { hush(); deafUntil = now + 300; V.res = null; draw(); }
    else { turnOff(); show({ say: 'Dinlemeyi bıraktım' }); }
  });
  Ada.onAct((act) => {
    if (act === 'voice:callend') { ada.call('voice', 'callEnd'); return true; }
    if (act === 'voice:off') { turnOff(); return true; }
    if (act === 'voice:stop') { stopWork('Durdurdum'); return true; }
    if (act === 'voice:close') { hush(); V.res = null; draw(); return true; }
    if (act === 'voice:yes') { confirm(true); return true; }
    if (act === 'voice:no') { confirm(false); return true; }
    return false;
  });
})();
