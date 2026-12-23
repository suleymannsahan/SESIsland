'use strict';
/* global ada */
// Live picture of a screen for the paired phone. Runs only while a phone is looking. Up to six
// pictures a second (twelve while the phone is used as a mouse), and none while nothing on the screen changes.
(() => {
  let on = null;      // { id, stream, timer }
  let turn = 0;

  function stop() {
    turn++;
    if (!on) return;
    clearInterval(on.timer);
    on.stream.getTracks().forEach((t) => { t.onended = null; t.stop(); });
    on = null;
  }

  async function start({ id, fps }) {
    stop();
    const mine = turn;
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: id, maxWidth: 1280, maxHeight: 1280, maxFrameRate: fps } } });
    } catch (e) { ada.diag('phone-view', e.message); return; }
    if (mine !== turn) { stream.getTracks().forEach((t) => t.stop()); return; }
    const video = document.createElement('video');
    video.muted = true;
    video.srcObject = stream;
    await video.play().catch(() => {});
    if (mine !== turn) { stream.getTracks().forEach((t) => t.stop()); return; }
    const big = document.createElement('canvas');
    const g = big.getContext('2d', { alpha: false });
    const small = document.createElement('canvas');
    small.width = 96;
    small.height = 54;
    const s = small.getContext('2d', { willReadFrequently: true });
    let last = null;
    let sent = 0;
    let busy = false;
    const timer = setInterval(() => {
      if (busy || !video.videoWidth) return;
      s.drawImage(video, 0, 0, 96, 54);
      const now = s.getImageData(0, 0, 96, 54).data;
      let diff = !last;
      if (last) for (let i = 0; i < now.length; i += 4) if (Math.abs(now[i] - last[i]) + Math.abs(now[i + 1] - last[i + 1]) + Math.abs(now[i + 2] - last[i + 2]) > 10) { diff = true; break; }
      // small changes (a letter typed) may slip through the small copy: a fresh picture every 2 s anyway
      if (!diff && Date.now() - sent < 2000) return;
      last = now;
      sent = Date.now();
      busy = true;
      big.width = video.videoWidth;
      big.height = video.videoHeight;
      g.drawImage(video, 0, 0);
      big.toBlob(async (b) => {
        if (b && on && mine === turn) ada.phoneFrame(await b.arrayBuffer());
        busy = false;
      }, 'image/jpeg', 0.6);
    }, 1000 / fps);
    on = { id, stream, timer };
    // the monitor was unplugged or the computer slept: ask for it again
    stream.getVideoTracks()[0].onended = () => { stop(); ada.phoneFrame(null); };
  }

  ada.on('island:phone-view', (m) => { if (m) start(m); else stop(); });
})();
