'use strict';
(() => {
  const $ = (id) => document.getElementById(id);
  const mk = (tag, text, cls) => { const e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e; };
  const RATE = 16000;

  // ------------------------------------------------------------ pairing
  async function pair(code) {
    $('pair-msg').textContent = '';
    let ok = false;
    try { ok = (await fetch('/pair', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) })).ok; } catch { /* offline */ }
    if (ok) open(); else { $('pair').hidden = false; $('pair-msg').textContent = 'Kod yanlış ya da süresi dolmuş. Bilgisayarda yeni kod al.'; }
  }
  $('pair-go').onclick = () => pair($('code').value);
  $('code').onkeydown = (e) => { if (e.key === 'Enter') pair($('code').value); };
  // the QR code carries the pairing code after '#', which never leaves the phone by itself
  const fromQr = /^#([A-Z0-9]{8})$/.exec(location.hash);
  if (fromQr) history.replaceState(null, '', '/');
  fetch('/me').then((r) => r.json()).then((r) => { if (r.paired) open(); else if (fromQr) pair(fromQr[1]); else $('pair').hidden = false; }).catch(() => { $('pair').hidden = false; });

  // ------------------------------------------------------------ connection
  let ws = null;
  let wait = 500;
  const send = (m) => { if (ws && ws.readyState === 1) { ws.send(m instanceof ArrayBuffer ? m : JSON.stringify(m)); return true; } return false; };
  function open() {
    $('pair').hidden = true;
    $('app').hidden = false;
    connect();
  }
  function connect() {
    if (ws && ws.readyState < 2) return;
    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    ws.onopen = () => { wait = 500; front(); watch(); if (ctl) send({ t: 'touching', on: true }); state('Bağlı'); $('mic').disabled = false; };
    ws.onclose = async () => {
      $('mic').disabled = true;
      micOff();
      cover('Bağlantı koptu');
      state('Bağlantı koptu, deniyorum…');
      const me = await fetch('/me').then((r) => r.json()).catch(() => null);
      if (me && !me.paired) { $('app').hidden = true; $('pair').hidden = false; return; }
      setTimeout(connect, wait);
      wait = Math.min(8000, wait * 2);
    };
    ws.onmessage = (e) => { if (e.data instanceof Blob) picture(e.data); else onMessage(JSON.parse(e.data)); };
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) micOff(); else if (!$('app').hidden) connect(); front(); watch(); });
  const front = () => send({ t: 'front', on: !document.hidden });
  const state = (t) => { $('state').textContent = t; };

  // ------------------------------------------------------------ the live screen, always on top
  let paused = false;
  let locked = false;
  let shown = '';
  let size = [0, 0];                // of the picture; the element forgets it while the next one loads
  const cover = (t) => { $('cover').textContent = t; $('cover').hidden = !t; };
  // pictures come only while the page is in front and not paused
  function watch() {
    send({ t: 'watch', on: !paused && !document.hidden });
    if (paused) cover('Duraklatıldı'); else if (!shown) cover('Ekran geliyor…');
  }
  function picture(b) {
    if (paused) return;
    const u = URL.createObjectURL(b.type ? b : new Blob([b], { type: 'image/jpeg' }));
    const old = shown;
    shown = u;
    $('frame').onload = () => { size = [$('frame').naturalWidth, $('frame').naturalHeight]; if (old) URL.revokeObjectURL(old); };
    $('frame').src = u;
    $('frame').hidden = false;
    cover(locked ? 'Bilgisayar kilitli. Dosya işleri çalışır, tıklama ve yazma çalışmaz.' : '');
  }
  $('pause').onclick = (e) => {
    e.stopPropagation();
    paused = !paused;
    $('pause').textContent = paused ? 'Devam et' : 'Duraklat';
    $('pause').setAttribute('aria-pressed', String(paused));
    watch();
  };
  function big() {
    const on = $('view').classList.toggle('full');
    $('big').textContent = on ? 'Küçült' : 'Büyüt';
    $('big').setAttribute('aria-pressed', String(on));
    Z = { k: 1, x: 0, y: 0 };
    drawZoom();
  }
  $('big').onclick = (e) => { e.stopPropagation(); big(); };
  $('view').onclick = () => { if (!ctl) big(); };

  // ------------------------------------------------------------ the finger as the mouse
  // tap: click · two quick taps: double click · press and let go: right click · press, then move: drag
  // one finger moving: scroll · two fingers: zoom and move the picture
  let ctl = false;
  let at = 0;                       // the monitor in the picture
  let Z = { k: 1, x: 0, y: 0 };
  const drawZoom = () => { $('zoom').style.transform = Z.k > 1 ? `translate(${Z.x}px, ${Z.y}px) scale(${Z.k})` : ''; };
  const turned = () => $('view').classList.contains('full') && window.innerHeight > window.innerWidth;
  const spot = (x, y) => AdaTouch.spot($('frame').getBoundingClientRect(), turned(), size[0], size[1], x, y);
  const touch = (k, p, more) => send({ t: 'touch', k, at, x: p.u, y: p.v, ...more });
  function dot(x, y, right) {
    const v = $('view').getBoundingClientRect();
    const d = $('dot');
    d.style.left = `${x - v.left}px`;
    d.style.top = `${y - v.top}px`;
    d.classList.toggle('right', !!right);
    d.hidden = false;
    clearTimeout(dot.t);
    dot.t = setTimeout(() => { d.hidden = true; }, 350);
  }
  $('ctl').onclick = (e) => {
    e.stopPropagation();
    ctl = !ctl;
    $('ctl').setAttribute('aria-pressed', String(ctl));
    $('view').classList.toggle('ctl', ctl);
    $('keys').hidden = !ctl;
    $('text').placeholder = ctl ? 'Bilgisayara yazılacak metin…' : 'Ya da yaz…';
    if (ctl && paused) $('pause').click();
    Z = { k: 1, x: 0, y: 0 };
    drawZoom();
    send({ t: 'touching', on: ctl });
    state(ctl ? 'Dokun: tıkla · basılı tut: sağ tık' : 'Bağlı');
  };
  $('keys').onclick = (e) => { const k = e.target.dataset && e.target.dataset.k; if (k) send({ t: 'touch', k: 'key', keys: k }); };

  const fingers = new Map();
  let G = null;                     // the gesture going on
  let lastTap = null;
  const two = () => { const [a, b] = [...fingers.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
  $('view').addEventListener('pointerdown', (e) => {
    if (!ctl || !shown) return;
    e.preventDefault();
    try { $('view').setPointerCapture(e.pointerId); } catch { /* already gone */ }
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size === 2) { if (G) clearTimeout(G.t); G = { kind: 'pinch', was: two() }; return; }
    if (fingers.size > 2) return;
    const p = spot(e.clientX, e.clientY);
    G = p ? { kind: 'press', p, x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, sum: 0 } : { kind: 'none' };
    const mine = G;
    if (p) G.t = setTimeout(() => { if (G === mine && G.kind === 'press') { G.kind = 'held'; dot(G.x, G.y, true); } }, 450);
  });
  $('view').addEventListener('pointermove', (e) => {
    if (!fingers.has(e.pointerId) || !G) return;
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (G.kind === 'pinch' && fingers.size >= 2) {
      const n = two();
      const v = $('view').getBoundingClientRect();
      const moved = { k: Z.k, x: Z.x + n.x - G.was.x, y: Z.y + n.y - G.was.y };
      Z = AdaTouch.zoom(moved, n.d / G.was.d, n.x - v.left, n.y - v.top, v.width, v.height);
      G.was = n;
      drawZoom();
      return;
    }
    const far = Math.hypot(e.clientX - G.x, e.clientY - G.y) > 10;
    if (G.kind === 'press' && far) { clearTimeout(G.t); G.kind = 'scroll'; }
    if (G.kind === 'held' && far) G.kind = 'drag';
    if (G.kind === 'drag') dot(e.clientX, e.clientY);
    if (G.kind === 'scroll') {
      // along the picture's own height; the page follows the finger
      G.sum += turned() ? G.lx - e.clientX : e.clientY - G.ly;
      G.lx = e.clientX;
      G.ly = e.clientY;
      const n = Math.trunc(G.sum / 26);
      if (n) { G.sum -= n * 26; touch('scroll', G.p, { n }); }
    }
  });
  function lift(e) {
    if (!fingers.delete(e.pointerId) || !G) return;
    const g = G;
    if (g.kind === 'pinch') { if (!fingers.size) G = null; return; }
    G = null;
    clearTimeout(g.t);
    if (e.type === 'pointercancel') return;
    if (g.kind === 'held') { touch('click', g.p, { button: 'right' }); return; }
    if (g.kind === 'drag') { const q = spot(e.clientX, e.clientY); if (q) touch('drag', g.p, { x2: q.u, y2: q.v }); return; }
    if (g.kind !== 'press') return;
    // the second quick tap lands exactly on the first, so Windows takes the two for a double click
    const again = lastTap && Date.now() - lastTap.t < 320 && Math.hypot(lastTap.x - g.x, lastTap.y - g.y) < 28;
    const p = again ? lastTap.p : g.p;
    lastTap = again ? null : { p, x: g.x, y: g.y, t: Date.now() };
    dot(g.x, g.y);
    touch('click', p);
  }
  $('view').addEventListener('pointerup', lift);
  $('view').addEventListener('pointercancel', lift);
  $('view').addEventListener('contextmenu', (e) => { if (ctl) e.preventDefault(); });

  $('monitor').onclick = () => { send({ t: 'monitor' }); cover('Ekran değişiyor…'); };

  // ------------------------------------------------------------ what comes back
  let job = null;
  const jobs = {};                  // by the number Ada gave them
  function newJob(title, n) {
    const h = $('log').querySelector('.hint');
    if (h) h.remove();
    const el = mk('article', '', 'job');
    el.append(mk('h2', title));
    const ul = mk('ul');
    el.append(ul);
    $('log').append(el);
    while ($('log').children.length > 30) $('log').firstChild.remove();
    job = { el, ul, p: null, steps: {} };
    if (n) jobs[n] = job;
    bottom();
    return job;
  }
  const bottom = () => { $('log').scrollTop = $('log').scrollHeight; };
  function say(text, bad, n) {
    const j = jobs[n] || job || newJob('Ada', n);
    if (n) j.said = true;
    if (!j.p) { j.p = mk('p'); j.el.append(j.p); }
    j.p.textContent = text;
    j.p.className = bad ? 'bad' : '';
    bottom();
  }
  function ask(j, yes, no) {
    const d = mk('div', '', 'ask');
    const y = mk('button', 'Evet', 'main');
    const n = mk('button', 'Hayır');
    y.onclick = () => { d.remove(); yes(); };
    n.onclick = () => { d.remove(); no(); };
    d.append(y, n);
    j.el.append(d);
    bottom();
  }
  const perms = {};
  function onMessage(m) {
    if (m.t === 'hearing') { live(m.text); return; }
    if (m.t === 'heard') { live(''); newJob(m.text, m.n); state('Çalışıyor…'); return; }
    if (m.t === 'nothing') { live(''); state(m.text || 'Bağlı'); return; }
    if (m.t === 'live') {
      if (!job) newJob('Bilgisayarda');
      if (m.step) { const li = mk('li', m.step); job.steps[m.id] = li; job.ul.append(li); }
      if (m.done && job.steps[m.done]) job.steps[m.done].className = m.ok ? 'ok' : 'no';
      if (m.write && !/^\W*Y?O?K?\W*$/.test(m.write)) say(m.write);
      bottom();
      return;
    }
    if (m.t === 'say') { say(m.say, m.ok === false, m.n); state('Bağlı'); return; }
    if (m.t === 'confirm') { const j = job || newJob('Ada'); say(m.question); ask(j, () => send({ t: 'confirm', yes: true }), () => send({ t: 'confirm', yes: false })); return; }
    if (m.t === 'perms') {
      for (const id of Object.keys(perms)) if (!m.list.some((p) => p.id === id)) { perms[id].remove(); delete perms[id]; }
      for (const p of m.list) {
        if (perms[p.id]) continue;
        const j = { el: mk('article', '', 'job') };
        j.el.append(mk('h2', p.risk ? p.title : `İzin istiyor: ${p.title}`));
        if (p.detail) j.el.append(mk('pre', p.detail));
        $('log').append(j.el);
        perms[p.id] = j.el;
        ask(j, () => send({ t: 'decide', id: p.id, ok: true }), () => send({ t: 'decide', id: p.id, ok: false }));
      }
      return;
    }
    if (m.t === 'screens') { $('monitor').hidden = m.n < 2; $('monitor').textContent = `Ekran ${m.at + 1}/${m.n}`; locked = m.locked; at = m.at; }
    // what was asked while the phone was asleep: only what this page has not shown yet
    if (m.t === 'recent') {
      for (const j of m.list) {
        if (!jobs[j.n]) newJob(j.text, j.n);
        if (j.say && !jobs[j.n].said) say(j.say, !j.ok, j.n);
      }
      job = jobs[m.list[m.list.length - 1].n];
      if (m.busy) state('Çalışıyor…');
      return;
    }
    if (m.t === 'macros') {
      $('macros').hidden = !m.list.length;
      $('macros').replaceChildren(...m.list.map((name) => { const b = mk('button', name); b.onclick = () => send({ t: 'text', text: name }); return b; }));
      return;
    }
    if (m.t === 'fresh') { $('fresh').hidden = false; return; }
    if (m.t === 'oops') { state(m.text); return; }
    if (m.t === 'push') { bellOn = m.on; bell(); return; }
    if (m.t === 'push-key') { subscribe(m.key); return; }
    if (m.t === 'code') { homeHelp(m.code); return; }
    if (m.t === 'locked') { locked = m.locked; cover(locked ? 'Bilgisayar kilitli. Dosya işleri çalışır, tıklama ve yazma çalışmaz.' : ''); }
  }
  $('restart').onclick = () => { $('fresh').hidden = true; send({ t: 'restart' }); };

  // ------------------------------------------------------------ notifications
  // iPhone allows them only for a page that was added to the home screen
  let bellOn = false;
  const canPush = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const apple = /iPhone|iPad/.test(navigator.userAgent);
  const bell = () => {
    $('bell').hidden = !canPush && !apple;
    $('bell').setAttribute('aria-pressed', String(bellOn && canPush && Notification.permission === 'granted'));
  };
  $('bell').onclick = async () => {
    if (!canPush) { send({ t: 'code' }); return; }
    if (bellOn && Notification.permission === 'granted') { send({ t: 'push-off' }); state('Bildirimler kapandı'); return; }
    // asked right in the tap, as phones want it
    const p = await Notification.requestPermission();
    if (p === 'granted') send({ t: 'push-key' }); else state('Bildirim izni verilmedi · Ayarlar → Bildirimler → Ada');
  };
  async function subscribe(key) {
    try {
      const reg = await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;
      const raw = Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
      const old = await reg.pushManager.getSubscription();
      if (old) await old.unsubscribe();
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: raw });
      send({ t: 'push-on', sub: sub.toJSON() });
      state('Bildirimler açılıyor…');
    } catch (e) { state('Bildirim açılamadı'); console.warn(e.message); }
  }
  function homeHelp(code) {
    const j = newJob('Bildirim için Ada\'yı ana ekrana ekle');
    const ol = mk('ol', '', 'steps');
    const last = mk('li', 'Orada kod isterse: ');
    last.append(mk('b', code), ' (5 dakika geçerli)');
    ol.append(mk('li', 'Safari\'de Paylaş düğmesine dokun, “Ana Ekrana Ekle”yi seç.'), mk('li', 'Ada\'yı ana ekrandaki simgesinden aç.'), last, mk('li', 'Yukarıdaki “Bildirim” düğmesine dokun.'));
    j.el.append(ol);
    bottom();
  }

  function live(t) { $('live').textContent = t; $('live').hidden = !t; }

  // ------------------------------------------------------------ microphone
  let mic = null;
  let always = false;
  let lock = null;
  async function micOn() {
    // iOS wants the audio context made right in the tap
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    ctx.resume();
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); } catch {
      ctx.close();
      state('Mikrofona izin ver: Safari → sayfa ayarları → Mikrofon');
      return;
    }
    const node = ctx.createScriptProcessor(2048, 1, 1);
    const M = { ctx, stream, node, pre: [], talking: false, voiced: 0, quiet: 0, run: 0, floor: 0, since: Date.now(), at: 0 };
    mic = M;
    node.onaudioprocess = (e) => chunk(M, e.inputBuffer.getChannelData(0));
    ctx.createMediaStreamSource(stream).connect(node);
    node.connect(ctx.destination);
    $('mic').classList.add('on');
    $('mic').setAttribute('aria-label', 'Dinlemeyi bitir');
    state('Dinliyorum…');
    try { lock = await navigator.wakeLock.request('screen'); } catch { /* not offered */ }
  }
  function micOff() {
    const M = mic;
    mic = null;
    if (lock) { lock.release().catch(() => {}); lock = null; }
    if (!M) return;
    if (M.talking) send({ t: 'end', open: always });
    M.node.onaudioprocess = null;
    M.stream.getTracks().forEach((t) => t.stop());
    M.ctx.close();
    $('mic').classList.remove('on');
    $('mic').setAttribute('aria-label', 'Konuş');
    $('mic').style.setProperty('--lv', 0);
  }
  // the phone records at 44.1 or 48 kHz: average down to 16 kHz, 16-bit
  function down(M, d) {
    const k = M.ctx.sampleRate / RATE;
    const out = [];
    for (; M.at < d.length; M.at += k) {
      const a = Math.floor(M.at);
      const b = Math.min(d.length, Math.max(a + 1, Math.floor(M.at + k)));
      let s = 0;
      for (let i = a; i < b; i++) s += d[i];
      out.push(Math.max(-1, Math.min(1, s / (b - a))) * 32767);
    }
    M.at -= d.length;
    return Int16Array.from(out).buffer;
  }
  function chunk(M, d) {
    if (mic !== M) return;
    let sum = 0;
    for (const v of d) sum += v * v;
    const rms = Math.sqrt(sum / d.length);
    const ms = (d.length / M.ctx.sampleRate) * 1000;
    if (!M.floor && rms) M.floor = Math.min(rms, 0.006);
    M.floor = rms < M.floor ? M.floor * 0.8 + rms * 0.2 : M.floor * 1.004;
    const loud = rms > Math.min(0.03, Math.max(0.004, M.floor * 3));
    M.run = loud ? M.run + 1 : 0;
    $('mic').style.setProperty('--lv', Math.max(0, Math.min(1, (20 * Math.log10(rms + 1e-7) + 55) / 40)).toFixed(2));
    const pcm = down(M, d);
    if (!M.talking) {
      M.pre.push(pcm);
      if (M.pre.length * ms > 700) M.pre.shift();
      if (M.run * ms > 90) {
        M.talking = true;
        M.quiet = 0;
        send({ t: 'start' });
        for (const p of M.pre) send(p);
        M.pre = [];
      } else if (!always && Date.now() - M.since > 8000) { micOff(); state('Bir şey duymadım'); }
      return;
    }
    send(pcm);
    M.quiet = loud ? 0 : M.quiet + ms;
    if (M.quiet > 850) {
      if (always) { M.talking = false; send({ t: 'end', open: true }); } else { micOff(); state('Anlıyorum…'); }
    }
  }
  $('mic').onclick = () => { if (mic) { micOff(); state(always ? 'Bağlı' : 'Anlıyorum…'); } else micOn(); };
  $('cont').onclick = () => { always = !always; $('cont').setAttribute('aria-pressed', String(always)); if (always && !mic) micOn(); else if (!always) micOff(); };
  $('stop').onclick = () => { send({ t: 'stop' }); };
  $('write').onsubmit = (e) => { e.preventDefault(); const t = $('text').value.trim(); if (t && send(ctl ? { t: 'touch', k: 'type', text: t } : { t: 'text', text: t })) $('text').value = ''; };
})();
