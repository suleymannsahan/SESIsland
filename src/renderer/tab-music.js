'use strict';
/* global Ada, ada */
// Music tab (Spotify or YouTube Music, whichever is chosen in Settings; 'spotify' below means that account): now playing, controls, volume, lyrics (+ translation), playlists, devices.
(() => {
  const { S, ui, I, esc, mmss, island } = Ada;
  const m = {
    sub: 'lyrics',
    lists: { playlists: null, devices: null, loading: null, error: '' },
    lyr: { trackId: null, status: 'none', lines: [] },
    trans: { trackId: null, lines: null, loading: false, on: false },
    seekDrag: null,
    volDrag: false,
    q: '',
    results: null,          // { tracks, albums, playlists }
    searching: false,
    searchTimer: null,
    adding: null,           // playlist id being added to
    lyricIdx: -1,
    albumFor: null,
    src: null,              // source picked by hand: 'spotify' or a Windows media session id
    mlyrKey: null,          // media track whose lyrics were asked for
  };

  const player = () => (S.music && S.music.player) || null;
  const track = () => (player() && player().track) || null;

  // ------------------------------------------------------------ sources: Spotify + Windows media
  const spConnected = () => !!(S.music && S.music.connected);
  const yt = () => !!(S.music && S.music.app === 'ytmusic');
  const appName = () => (S.music && S.music.appName) || 'Spotify';
  // the account's own program also shows up in Windows; once is enough
  const own = (x) => (yt() ? x.ytmusic || (!!track() && x.title === track().name && !/^(?:Chrome|Edge|Firefox|Brave|Opera|Vivaldi)$/.test(x.app)) : x.spotify);
  const media = () => S.mods.media || { available: false, sessions: [], current: '' };
  // with Spotify connected its own (richer) view is used, so the Spotify app's Windows session is skipped
  const mediaList = () => (media().sessions || []).filter((x) => !(spConnected() && own(x)));
  function source() {
    const list = mediaList();
    if (m.src === 'spotify' && spConnected()) return 'spotify';
    if (m.src && m.src !== 'spotify' && list.some((x) => x.id === m.src)) return m.src;
    const p = player();
    if (p && p.isPlaying && p.track) return 'spotify';
    const playing = list.find((x) => x.status === 'playing');
    if (playing) return playing.id;
    if (spConnected() && p && p.track) return 'spotify';
    if (list.length) return (list.find((x) => x.id === media().current) || list[0]).id;
    return 'spotify';
  }
  const msess = (id = source()) => mediaList().find((x) => x.id === id) || null;
  const mPos = (x) => {
    if (!x) return 0;
    const ms = x.status === 'playing' ? x.pos + (Date.now() - x.at) : x.pos;
    return x.dur ? Math.max(0, Math.min(ms, x.dur)) : Math.max(0, ms);
  };
  const mTrackId = (x) => 'm:' + x.id + ':' + x.key;
  Ada.musicPlaying = () => !!((player() && player().isPlaying) || mediaList().some((x) => x.status === 'playing'));
  const APP_ICON = '<svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="12" rx="2"/><path d="M10.5 8.8v6.4l5-3.2z" class="f"/></svg>';
  const deviceIcon = (type) => (/smartphone|tablet/i.test(type) ? I.phone : /speaker|avr|stb|tv|cast/i.test(type) ? I.speaker : I.computer);

  function position() {
    if (m.seekDrag != null) return m.seekDrag;
    if (source() !== 'spotify') return mPos(msess());
    const p = player();
    if (!p || !p.track) return 0;
    const ms = p.isPlaying ? p.progress + (Date.now() - p.at) : p.progress;
    return Math.min(ms, p.track.duration);
  }
  function duration() {
    if (source() !== 'spotify') { const x = msess(); return x ? x.dur : 0; }
    return track() ? track().duration : 0;
  }

  // ------------------------------------------------------------ album colour
  function albumColor(url) {
    if (!url || S.config.albumColor === false) { island.style.removeProperty('--album'); m.albumFor = null; return; }
    if (m.albumFor === url) return;
    m.albumFor = url;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = c.height = 16;
        const g = c.getContext('2d', { willReadFrequently: true });
        g.drawImage(img, 0, 0, 16, 16);
        const d = g.getImageData(0, 0, 16, 16).data;
        let best = null;
        let bestScore = -1;
        // pick the most saturated, not-too-dark pixel bucket
        for (let i = 0; i < d.length; i += 4) {
          const r = d[i], gg = d[i + 1], b = d[i + 2];
          const max = Math.max(r, gg, b), min = Math.min(r, gg, b);
          const sat = max ? (max - min) / max : 0;
          const score = sat * 2 + max / 255;
          if (max > 60 && score > bestScore) { bestScore = score; best = [r, gg, b]; }
        }
        if (!best) return island.style.removeProperty('--album');
        // lift dark colours so they stay visible on the slate background
        const max = Math.max(...best);
        const k = max < 170 ? 170 / max : 1;
        const [r, gg, b] = best.map((v) => Math.min(255, Math.round(v * k)));
        island.style.setProperty('--album', `rgb(${r}, ${gg}, ${b})`);
      } catch {
        island.style.removeProperty('--album');
      }
    };
    img.onerror = () => island.style.removeProperty('--album');
    img.src = url;
  }

  // ------------------------------------------------------------ views
  function leftHtml() {
    const p = player();
    const t = track();
    const repeatOn = p.repeat !== 'off';
    return `
      <div class="np">
        ${t.cover ? `<img class="cover" src="${esc(t.cover)}" alt="" data-morph="cover">` : '<span class="cover" data-morph="cover"></span>'}
        <div class="meta">
          <div class="t-name" title="${esc(t.name)}"><span data-morph="title" data-morph-text>${esc(t.name)}</span></div>
          <div class="t-artist" title="${esc(t.artists)}"><span data-morph="artist" data-morph-text>${esc(t.artists)}</span></div>
          ${p.device ? `<div class="t-dev">${deviceIcon(p.device.type)}<span>${esc(p.device.name)}</span>${p.isPlaying ? '<span class="eq on dev-eq" data-viz aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>' : ''}</div>` : ''}
        </div>
        ${t.episode ? '' : `<div class="np-acts">
          <button class="ic like ${p.liked ? 'on' : ''}" data-act="m:like" title="${p.liked ? 'Beğenilenlerden çıkar' : 'Beğen'}" aria-pressed="${!!p.liked}">${p.liked ? I.liked : I.heart}</button>
          ${yt() ? '' : `<button class="ic sm add ${m.sub === 'add' ? 'on' : ''}" data-act="m:sub" data-id="add" title="Playliste ekle">${I.plus}</button>`}
        </div>`}
      </div>
      <div class="seek">
        <span class="tm" data-live="cur">0:00</span>
        <div class="bar" data-seek="1" role="slider" aria-label="Şarkıda ilerle">
          <div class="fill" data-live="fill"></div><div class="knob" data-live="knob"></div>
        </div>
        <span class="tm">${mmss(t.duration)}</span>
      </div>
      <div class="ctrl">
        <button class="ic sm ${p.shuffle ? 'on' : ''}" data-act="m:shuffle" title="Karıştır" aria-pressed="${p.shuffle}">${I.shuffle}</button>
        <button class="ic" data-act="m:prev" title="Önceki · Ctrl+Alt+←">${I.prev}</button>
        <button class="ic big" data-act="m:toggle" title="${p.isPlaying ? 'Duraklat' : 'Oynat'} · Ctrl+Alt+Boşluk">${p.isPlaying ? I.pause : I.play}</button>
        <button class="ic" data-act="m:next" title="Sonraki · Ctrl+Alt+→">${I.next}</button>
        <button class="ic sm ${repeatOn ? 'on' : ''}" data-act="m:repeat" title="${p.repeat === 'track' ? 'Şarkıyı tekrarla' : p.repeat === 'context' ? 'Listeyi tekrarla' : 'Tekrar kapalı'}" aria-pressed="${repeatOn}">${I.repeat}${p.repeat === 'track' ? '<em>1</em>' : ''}</button>
      </div>
      ${volHtml()}`;
  }

  // A Windows media session (YouTube in a browser, VLC, the Spotify app without the API…)
  function mediaLeftHtml(x) {
    const playing = x.status === 'playing';
    return `
      <div class="np">
        ${x.thumb ? `<img class="cover" src="${esc(x.thumb)}" alt="" data-morph="cover">` : `<span class="cover app-cover" data-morph="cover">${APP_ICON}</span>`}
        <div class="meta">
          <div class="t-name" title="${esc(x.title)}"><span data-morph="title" data-morph-text>${esc(x.title || x.app)}</span></div>
          <div class="t-artist" title="${esc(x.artist)}"><span data-morph="artist" data-morph-text>${esc(x.artist || '—')}</span></div>
          <div class="t-dev src-app">${APP_ICON}<span>${esc(x.app)}</span></div>
        </div>
        <span class="eq ${playing ? 'on' : ''} np-eq" data-viz aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>
      </div>
      ${x.dur ? `<div class="seek">
        <span class="tm" data-live="cur">0:00</span>
        <div class="bar ${x.seek ? '' : 'ro'}" ${x.seek ? 'data-seek="1"' : ''} role="slider" aria-label="İlerleme">
          <div class="fill" data-live="fill"></div><div class="knob" data-live="knob"></div>
        </div>
        <span class="tm">${mmss(x.dur)}</span>
      </div>` : '<div class="seek-gap"></div>'}
      <div class="ctrl">
        <button class="ic" data-act="m:prev" title="Önceki · Ctrl+Alt+←" ${x.prev ? '' : 'disabled'}>${I.prev}</button>
        <button class="ic big" data-act="m:toggle" title="${playing ? 'Duraklat' : 'Oynat'} · Ctrl+Alt+Boşluk">${playing ? I.pause : I.play}</button>
        <button class="ic" data-act="m:next" title="Sonraki · Ctrl+Alt+→" ${x.next ? '' : 'disabled'}>${I.next}</button>
      </div>
      ${volHtml()}`;
  }

  function sourcesBody() {
    const list = mediaList();
    const cur = source();
    const rows = [];
    if (spConnected()) {
      const p = player();
      const t = track();
      rows.push(`<button class="li ${cur === 'spotify' ? 'on' : ''}" data-act="m:src" data-id="spotify">
        ${t && t.coverSmall ? `<img class="li-art" src="${esc(t.coverSmall)}" alt="">` : `<span class="li-art dev">${I.note}</span>`}
        <span class="li-name">${esc(t ? t.name : appName())}<small>${appName()}${t ? ' · ' + esc(t.artists) : ''}</small></span>
        <span class="li-meta">${p && p.isPlaying ? 'çalıyor' : ''}</span></button>`);
    }
    for (const x of list) {
      rows.push(`<button class="li ${cur === x.id ? 'on' : ''}" data-act="m:src" data-id="${esc(x.id)}">
        ${x.thumb ? `<img class="li-art" src="${esc(x.thumb)}" alt="">` : `<span class="li-art dev">${APP_ICON}</span>`}
        <span class="li-name">${esc(x.title || x.app)}<small>${esc(x.app)}${x.artist ? ' · ' + esc(x.artist) : ''}</small></span>
        <span class="li-meta">${x.status === 'playing' ? 'çalıyor' : x.status === 'paused' ? 'duraklatıldı' : ''}</span></button>`);
    }
    if (!rows.length) {
      return `<div class="sub"><p class="hint">${media().available === false && media().error ? 'Windows medya bilgisine ulaşılamadı.' : 'Şu an hiçbir uygulamada medya yok. YouTube, VLC ya da başka bir oynatıcıda bir şey başlat, burada görünür.'}</p></div>`;
    }
    const tip = spConnected() ? '' : `<p class="hint mini">Spotify'ı ya da YouTube Music'i bağlarsan arama ve listelerin de burada açılır. <button class="btn-text sm" data-act="settings" data-id="spotify">Bağla</button></p>`;
    return `<div class="sub list">${rows.join('')}${tip}</div>`;
  }

  // The slider controls the computer's master volume (Windows), not Spotify's own volume.
  function volHtml() {
    const v = S.mods.volume;
    if (!v || !v.available || v.vol == null) return '';
    const icon = v.muted || v.vol === 0 ? I.volOff : I.vol;
    return `<div class="vol">
        <button class="ic xs vol-btn ${v.muted ? 'muted' : ''}" data-act="m:mute" title="${v.muted ? 'Sesi aç' : 'Sessize al'} · Ctrl+Alt+M">${icon}</button>
        <input type="range" min="0" max="100" step="1" value="${v.vol}" data-vol="1" aria-label="Bilgisayar sesi">
        <span class="tm" data-live="volnum">${v.vol}</span>
      </div>`;
  }

  function curSub() {
    const sp = source() === 'spotify';
    const hasTrack = sp ? !!track() : !!msess();
    let sub = m.sub;
    if ((sub === 'lyrics' || sub === 'add') && !hasTrack) sub = spConnected() ? 'playlists' : 'sources';
    if (sub === 'add' && (!sp || yt())) sub = 'lyrics';
    if (sub === 'devices' && yt()) sub = 'playlists';
    if (!spConnected() && ['search', 'playlists', 'devices', 'add'].includes(sub)) sub = hasTrack ? 'lyrics' : 'sources';
    return sub;
  }

  function segs() {
    const sub = curSub();
    const b = (id, label) => `<button class="seg ${sub === id ? 'on' : ''}" data-act="m:sub" data-id="${id}">${label}</button>`;
    const sp = source() === 'spotify';
    const hasTrack = sp ? !!track() : !!msess();
    const canTranslate = sp && sub === 'lyrics' && hasTrack && (m.lyr.status === 'synced' || m.lyr.status === 'plain');
    const many = mediaList().length + (spConnected() ? 1 : 0) > 1 || !spConnected();
    return `<div class="segs">${hasTrack ? b('lyrics', 'Sözler') : ''}${spConnected() ? b('search', 'Ara') + b('playlists', 'Listeler') + (yt() ? '' : b('devices', 'Cihazlar')) : ''}${many ? b('sources', 'Kaynaklar') : ''}
      ${canTranslate ? `<button class="seg tr ${m.trans.on ? 'on' : ''}" data-act="m:translate" title="Sözleri Türkçeye çevir">${m.trans.loading ? '…' : 'TR'}</button>` : ''}
    </div>`;
  }

  function subBody() {
    const sub = curSub();
    if (sub === 'sources') return sourcesBody();
    if (sub === 'lyrics') return lyricsBody();
    if (sub === 'search') return searchBody();
    if (sub === 'add') return addBody();
    if (m.lists.loading === sub) return '<div class="sub"><p class="hint">Yükleniyor…</p></div>';
    if (m.lists.error) return `<div class="sub"><p class="hint err">${esc(m.lists.error)}</p></div>`;
    const ctx = (player() && player().context) || '';
    if (sub === 'playlists') {
      const items = m.lists.playlists;
      if (!items) return '<div class="sub"></div>';
      const isLiked = /:collection$|^yt:list:LM$/.test(ctx);
      const liked = `<button class="li ${isLiked ? 'on' : ''}" data-act="m:playLiked"><span class="li-art liked-art">${I.liked}</span><span class="li-name">Beğenilen şarkılar</span><span class="li-meta">${isLiked ? 'çalıyor' : ''}</span></button>`;
      const rows = items.map((pl) => `
        <button class="li ${ctx === pl.uri ? 'on' : ''}" data-act="m:playContext" data-id="${esc(pl.uri)}">
          ${pl.cover ? `<img class="li-art" src="${esc(pl.cover)}" alt="">` : '<span class="li-art"></span>'}
          <span class="li-name">${esc(pl.name)}</span>
          <span class="li-meta">${ctx === pl.uri ? 'çalıyor' : pl.count != null ? `${pl.count} şarkı` : ''}</span>
        </button>`).join('');
      return `<div class="sub list">${liked}${rows || '<p class="hint">Hiç playlistin yok.</p>'}</div>`;
    }
    const items = m.lists.devices;
    if (!items) return '<div class="sub"></div>';
    if (!items.length) return '<div class="sub"><p class="hint">Cihaz bulunamadı. Spotify\'ı bilgisayarında ya da telefonunda aç, sonra burayı yenile.</p></div>';
    return `<div class="sub list">${items.map((d) => `
      <button class="li ${d.active ? 'on' : ''}" data-act="m:transfer" data-id="${esc(d.id)}">
        <span class="li-art dev">${deviceIcon(d.type)}</span>
        <span class="li-name">${esc(d.name)}</span>
        <span class="li-meta">${d.active ? 'çalıyor' : ''}</span>
      </button>`).join('')}</div>`;
  }

  function searchBody() {
    if (yt() && !S.music.canSearch) return '<div class="sub"><p class="hint">Şarkı aramak için ücretsiz bir arama anahtarı gerekiyor. Listelerin anahtarsız da çalışır.</p><p class="hint"><button class="btn-allow sm" data-act="settings" data-id="spotify">Anahtar ekle</button></p></div>';
    if (!m.q.trim()) return `<div class="sub"><p class="hint">${yt() ? 'Şarkı ya da sanatçı ara.' : 'Şarkı, sanatçı, albüm ya da playlist ara.'}</p></div>`;
    if (m.searching && !m.results) return '<div class="sub"><p class="hint">Aranıyor…</p></div>';
    const r = m.results || { tracks: [], albums: [], playlists: [] };
    if (!r.tracks.length && !r.albums.length && !r.playlists.length) return `<div class="sub"><p class="hint">"${esc(m.q)}" için sonuç yok.</p></div>`;
    const cur = track() && track().uri;
    const tracks = r.tracks.map((x) => `
      <button class="li ${cur === x.uri ? 'on' : ''}" data-act="m:playTrack" data-id="${esc(x.uri)}" data-album="${esc(x.albumUri)}">
        ${x.cover ? `<img class="li-art" src="${esc(x.cover)}" alt="">` : '<span class="li-art"></span>'}
        <span class="li-name">${esc(x.name)}<small>${esc(x.artists)}</small></span>
        <span class="li-meta">${x.duration ? mmss(x.duration) : ''}</span>
      </button>`).join('');
    const ctx = (arr, kind) => arr.map((x) => `
      <button class="li" data-act="m:playContext" data-id="${esc(x.uri)}">
        ${x.cover ? `<img class="li-art" src="${esc(x.cover)}" alt="">` : '<span class="li-art"></span>'}
        <span class="li-name">${esc(x.name)}<small>${kind}${x.sub ? ' · ' + esc(x.sub) : ''}</small></span>
        <span class="li-meta"></span>
      </button>`).join('');
    return `<div class="sub list tall">
      ${tracks ? `<div class="li-group">Şarkılar</div>${tracks}` : ''}
      ${r.albums.length ? `<div class="li-group">Albümler</div>${ctx(r.albums, 'Albüm')}` : ''}
      ${r.playlists.length ? `<div class="li-group">Playlistler</div>${ctx(r.playlists, 'Playlist')}` : ''}
    </div>`;
  }

  function addBody() {
    const t = track();
    if (!t) return '<div class="sub"><p class="hint">Şu an çalan bir şarkı yok.</p></div>';
    if (S.music && S.music.needsReauth) {
      return `<div class="sub"><p class="hint">Playliste ekleyebilmem için Spotify'a bir kez yeniden bağlanman gerekiyor.</p>
        <p class="hint"><button class="btn-allow sm" data-act="settings" data-id="spotify">Yeniden bağlan</button></p></div>`;
    }
    if (m.lists.loading === 'playlists') return '<div class="sub"><p class="hint">Yükleniyor…</p></div>';
    const items = (m.lists.playlists || []).filter((p) => p.editable);
    if (!m.lists.playlists) return '<div class="sub"></div>';
    if (!items.length) return '<div class="sub"><p class="hint">Ekleyebileceğin bir playlist yok. Spotify\'da bir liste oluştur, burada görünür.</p></div>';
    return `<div class="sub list">
      <div class="li-group">"${esc(t.name)}" şuraya eklensin:</div>
      ${items.map((pl) => `
        <button class="li" data-act="m:add" data-id="${esc(pl.id)}" ${m.adding === pl.id ? 'disabled' : ''}>
          ${pl.cover ? `<img class="li-art" src="${esc(pl.cover)}" alt="">` : '<span class="li-art"></span>'}
          <span class="li-name">${esc(pl.name)}</span>
          <span class="li-meta">${m.adding === pl.id ? 'ekleniyor…' : pl.count != null ? `${pl.count} şarkı` : ''}</span>
        </button>`).join('')}
    </div>`;
  }

  function lyricsBody() {
    const x = source() === 'spotify' ? null : msess();
    const t = x ? { id: mTrackId(x) } : track();
    const l = m.lyr;
    if (!t || l.trackId !== t.id || l.status === 'loading') return '<div class="sub lyrics"><p class="hint">Sözler aranıyor…</p></div>';
    if (l.status === 'instrumental') return '<div class="sub lyrics"><p class="hint">Enstrümantal</p></div>';
    if (l.status === 'error') return '<div class="sub lyrics"><p class="hint">Sözlere ulaşılamadı.</p></div>';
    if (l.status !== 'synced' && l.status !== 'plain') return '<div class="sub lyrics"><p class="hint">Bu şarkının sözleri bulunamadı.</p></div>';
    const synced = l.status === 'synced';
    const tr = m.trans.on && m.trans.trackId === t.id && m.trans.lines ? m.trans.lines : null;
    return `<div class="sub lyrics ${synced ? 'synced' : 'plain'} ${tr ? 'with-tr' : ''}" data-live="lyrics">
      ${l.lines.map((x, i) => `<p data-i="${i}">${x.text ? esc(x.text) : '<span class="gap">♪</span>'}${tr && tr[i] ? `<small>${esc(tr[i])}</small>` : ''}</p>`).join('')}
    </div>`;
  }

  function body() {
    const src = source();
    const x = src === 'spotify' ? null : msess();
    if (!spConnected() && !x) {
      return `<div class="m-empty">
        <p><b>Spotify'ı ya da YouTube Music'i bağla</b>, çalan şarkıyı, listelerini ve sözleri buradan yönet. Bağlamasan da YouTube, VLC gibi uygulamalarda çalanlar burada görünür.</p>
        <button class="btn-allow" data-act="settings" data-id="spotify">Hesap bağla</button>
      </div>`;
    }
    const left = x ? mediaLeftHtml(x) : track()
      ? leftHtml()
      : `<div class="m-empty"><p>Şu an bir şey çalmıyor. Sağdan bir şarkı ara ya da bir liste seç; ${appName()} kapalıysa ben açarım.</p></div>${volHtml()}`;
    const searchBox = curSub() === 'search' && !(yt() && !S.music.canSearch)
      ? `<input type="text" class="m-search" data-msearch="1" placeholder="${yt() ? 'Ara: şarkı, sanatçı' : 'Ara: şarkı, sanatçı, albüm'}" spellcheck="false" autocomplete="off" aria-label="${appName()} içinde ara">`
      : '';
    return `<div class="m-grid">
      <div class="m-left" data-region="m-left">${left}</div>
      <div class="m-right">
        <div data-region="m-segs">${segs()}</div>
        ${searchBox}
        <div class="m-sub" data-region="m-sub">${subBody()}</div>
      </div>
    </div>`;
  }

  // ------------------------------------------------------------ actions
  async function act(name, arg) {
    const r = await ada.music(name, arg);
    if (!r.ok) Ada.toast({ kind: 'error', text: r.error });
    return r;
  }

  async function loadList(kind, force) {
    if (!force && m.lists[kind]) return;
    m.lists.loading = kind;
    m.lists.error = '';
    Ada.render();
    const r = await ada.musicList(kind);
    m.lists.loading = null;
    if (r.ok) m.lists[kind] = r.items; else m.lists.error = r.error;
    Ada.render();
  }

  function openSub(id) {
    m.sub = id;
    m.lists.error = '';
    if (id === 'playlists' || id === 'add') loadList('playlists');
    if (id === 'devices') loadList('devices', true);
    Ada.render();
    if (id === 'search') {
      setTimeout(() => {
        const box = Ada.$('[data-msearch]');
        if (!box) return;
        ui.holdOpen = true;
        ada.hold(true);
        ada.focusable(true);
        setTimeout(() => { box.focus(); box.select(); }, 40);
      }, 160);
    }
  }

  async function translate() {
    const t = track();
    if (!t) return;
    if (m.trans.on) { m.trans.on = false; return Ada.render(); }
    m.trans.on = true;
    if (m.trans.trackId === t.id && m.trans.lines) return Ada.render();
    m.trans.loading = true;
    Ada.render();
    const r = await ada.translate();
    m.trans.loading = false;
    if (r.ok && r.trackId === t.id) m.trans = { trackId: t.id, lines: r.lines, loading: false, on: true };
    else { m.trans.on = false; Ada.toast({ kind: 'error', text: r.error || 'Çeviri başarısız' }); }
    Ada.render();
  }

  // ------------------------------------------------------------ live updates
  function tick(root, force) {
    const dur = duration();
    if (!dur && !root.querySelector('[data-live="lyrics"]')) return;
    const pos = position();
    const ratio = dur ? Math.min(1, pos / dur) : 0;
    const pct = (ratio * 100).toFixed(2) + '%';
    const fill = root.querySelector('[data-live="fill"]');
    if (fill) {
      fill.style.width = pct;
      root.querySelector('[data-live="knob"]').style.left = pct;
      root.querySelector('[data-live="cur"]').textContent = mmss(pos);
    }
    const pf = root.querySelector('[data-live="pillfill"]');
    if (pf) pf.style.width = pct;

    const box = root.querySelector('[data-live="lyrics"]');
    if (box && box.classList.contains('synced')) {
      const lines = m.lyr.lines;
      let idx = -1;
      for (let i = 0; i < lines.length; i++) { if (lines[i].t <= pos + 250) idx = i; else break; }
      if (idx !== m.lyricIdx || force) {
        box.querySelectorAll('p').forEach((el, i) => { el.classList.toggle('past', i < idx); el.classList.toggle('on', i === idx); });
        const cur = idx >= 0 ? box.querySelector(`p[data-i="${idx}"]`) : null;
        if (cur) box.scrollTo({ top: cur.offsetTop - box.clientHeight / 2 + cur.offsetHeight / 2, behavior: force ? 'auto' : 'smooth' });
        else if (force) box.scrollTo({ top: 0 });
        m.lyricIdx = idx;
      }
    }
  }

  // seek by click or drag
  island.addEventListener('mousedown', (e) => {
    const bar = e.target.closest('[data-seek]');
    if (!bar || !duration()) return;
    e.preventDefault();
    const dur = duration();
    const src = source();
    const at = (ev) => {
      const r = bar.getBoundingClientRect();
      return Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)) * dur;
    };
    ui.drag = true;
    ada.hold(true);
    m.seekDrag = at(e);
    tick(Ada.inner, true);
    const move = (ev) => { m.seekDrag = at(ev); tick(Ada.inner, true); };
    const up = (ev) => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      const ms = at(ev);
      m.seekDrag = null;
      ui.drag = false;
      if (src === 'spotify') act('seek', ms);
      else {
        const x = msess(src);
        if (x) { x.pos = ms; x.at = Date.now(); }
        ada.call('media', 'cmd', { c: 'seek', id: src, ms });
      }
      Ada.afterPointerAction();
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  });

  island.addEventListener('input', (e) => {
    if (e.target.matches('[data-msearch]')) return onSearchInput(e.target.value);
    if (!e.target.matches('[data-vol]')) return;
    if (!ui.drag) ada.hold(true);
    ui.drag = true;
    const n = Ada.$('[data-live="volnum"]');
    if (n) n.textContent = e.target.value;
    ada.call('volume', 'set', Number(e.target.value)); // live: the main process throttles it
  });
  island.addEventListener('change', (e) => {
    if (!e.target.matches('[data-vol]')) return;
    ui.drag = false;
    ada.call('volume', 'set', Number(e.target.value));
    Ada.afterPointerAction();
  });
  island.addEventListener('keydown', (e) => {
    if (!e.target.matches('[data-msearch]')) return;
    if (e.key === 'Enter') {
      // Enter plays the first song
      const first = m.results && m.results.tracks && m.results.tracks[0];
      if (first) play('playTrack', { uri: first.uri, albumUri: first.albumUri }, first.name);
    }
  });

  function onSearchInput(v) {
    m.q = v;
    clearTimeout(m.searchTimer);
    if (!v.trim()) { m.results = null; m.searching = false; return Ada.render(); }
    if (yt() && v.trim().length < 3) return;
    m.searchTimer = setTimeout(async () => {
      const q = m.q;
      m.searching = true;
      Ada.render();
      const r = await ada.call('spotify', 'search', q);
      if (q !== m.q) return;           // a newer search is on its way
      m.searching = false;
      if (r.ok) m.results = r.result;
      else Ada.toast({ kind: 'error', text: r.error });
      Ada.render();
    }, yt() ? 1100 : 320);          // YouTube gives a hundred searches a day: wait until the typing is over
  }

  async function play(name, arg, label) {
    const r = await act(name, arg);
    if (r.ok && !r.launching && label) Ada.toast({ kind: 'info', text: `Çalıyor: ${label}` });
  }

  async function addTo(id) {
    const t = track();
    if (!t) return;
    m.adding = id;
    Ada.render();
    const r = await ada.call('spotify', 'addToPlaylist', { id, uri: t.uri });
    m.adding = null;
    const res = r.ok ? r.result : { ok: false, error: r.error };
    const pl = (m.lists.playlists || []).find((p) => p.id === id);
    if (res.ok) {
      Ada.toast({ kind: 'info', text: `"${t.name}" → ${pl ? pl.name : 'playlist'} listesine eklendi` });
      if (pl && pl.count != null) pl.count += 1;
      m.sub = 'lyrics';
    } else Ada.toast({ kind: 'error', text: res.error });
    Ada.render();
  }
  island.addEventListener('wheel', (e) => {
    const s = e.target.closest('.vol');
    if (!s) return;
    const input = s.querySelector('input');
    e.preventDefault();
    const v = Math.max(0, Math.min(100, Number(input.value) + (e.deltaY < 0 ? 2 : -2)));
    input.value = v;
    Ada.$('[data-live="volnum"]').textContent = v;
    ada.call('volume', 'set', v);
  }, { passive: false });

  // ------------------------------------------------------------ lyrics for Windows media
  async function mediaLyrics() {
    const x = source() === 'spotify' ? null : msess();
    if (!x || !x.title) return;
    const id = mTrackId(x);
    if (m.mlyrKey === id) return;
    m.mlyrKey = id;
    m.lyr = { trackId: id, status: 'loading', lines: [] };
    if (m.trans.trackId !== id) m.trans = { trackId: null, lines: null, loading: false, on: !!S.config.translateLyrics };
    Ada.render();
    const r = await ada.call('media', 'lyrics', { id, title: x.title, artist: x.artist, album: x.album, dur: x.dur });
    if (m.mlyrKey !== id) return;
    const l = r.ok && r.result ? r.result : { status: 'error' };
    m.lyr = { trackId: id, status: l.status, lines: l.lines || [] };
    Ada.render();
  }

  // what's playing right now, for other pills (Claude at work, a device…): { cover, name, artist } or null
  function nowPlaying() {
    const p = player();
    const t = track();
    if (t && p.isPlaying) return { cover: t.coverSmall, name: t.name, artist: t.artists };
    const x = mediaList().find((y) => y.status === 'playing');
    return x ? { cover: x.thumb, name: x.title || x.app, artist: x.artist || x.app } : null;
  }
  // a small cover + sound bars that sits at the end of another pill
  Ada.musicMini = () => {
    const n = nowPlaying();
    if (!n) return '';
    return `<span class="pmusic" title="${esc(n.name)}${n.artist ? ' · ' + esc(n.artist) : ''}">
      ${n.cover ? `<img class="pm-cover" src="${esc(n.cover)}" alt="" data-morph="cover">` : `<span class="pm-cover app-cover" data-morph="cover">${APP_ICON}</span>`}
      <span class="pm-name">${esc(n.name)}</span>
      <span class="eq on" data-viz aria-hidden="true"><i></i><i></i><i></i><i></i></span>
    </span>`;
  };

  // ------------------------------------------------------------ register
  Ada.tab({
    id: 'music',
    label: 'Müzik',
    icon: I.note,
    pillRank: 3,
    badge() { return Ada.musicPlaying() ? '<span class="eq on mini" data-viz><i></i><i></i><i></i></span>' : ''; },
    status() { return Ada.musicPlaying() ? 'music' : 'idle'; },
    wantsFocus() { return Ada.musicPlaying(); },
    pill() {
      const n = nowPlaying();
      if (!n) return null;
      const { cover, name, artist } = n;
      return {
        status: 'music',
        html: `<div class="pill music-pill">
          ${cover ? `<img class="mini-cover" src="${esc(cover)}" alt="" data-morph="cover">` : `<span class="mini-cover app-cover" data-morph="cover">${APP_ICON}</span>`}
          <span class="proj" data-morph="title" data-morph-text>${esc(name)}</span>
          <span class="act" data-morph="artist" data-morph-text>${esc(artist)}</span>
          <span class="eq on" data-viz aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>
          <span class="mini-prog" aria-hidden="true"><b data-live="pillfill"></b></span>
        </div>`,
      };
    },
    body,
    tick(root, force) { tick(root, force); },
    after(root) {
      m.lyricIdx = -1;
      const box = root.querySelector('[data-msearch]');
      if (box && document.activeElement !== box && box.value !== m.q) box.value = m.q;
    },
    onEnter() {
      if (curSub() === 'lyrics' && source() !== 'spotify') mediaLyrics();
      if (spConnected() && !track() && m.sub === 'lyrics' && source() === 'spotify') openSub('playlists');
    },
    onLeave() { m.src = null; },
    onAct(a, id, el) {
      if (!a.startsWith('m:')) return false;
      const name = a.slice(2);
      const src = source();
      if (src !== 'spotify' && ['toggle', 'next', 'prev'].includes(name)) {
        ada.call('media', 'cmd', { c: name, id: src });
        return true;
      }
      if (name === 'src') {
        m.src = id;
        if (curSub() === 'lyrics' && id !== 'spotify') mediaLyrics();
        if (id === 'spotify') {
          const t = track();
          m.lyr = t ? { trackId: null, status: 'loading', lines: [] } : m.lyr;
          if (t) ada.lyrics().then((l) => { if (l && l.trackId && source() === 'spotify') { m.lyr = { trackId: l.trackId, status: l.status, lines: l.lines || [] }; Ada.render(); } });
        }
        Ada.render();
      } else if (name === 'sub') {
        openSub(m.sub === id && id === 'add' ? 'lyrics' : id);
        if (id === 'lyrics' && source() !== 'spotify') mediaLyrics();
      } else if (name === 'translate') translate();
      else if (name === 'mute') ada.call('volume', 'toggleMute');
      else if (name === 'add') addTo(id);
      else if (name === 'playTrack') { play('playTrack', { uri: id, albumUri: el.dataset.album || '' }); }
      else if (name === 'playContext') { play('playContext', { uri: id }); if (m.sub !== 'search') m.sub = 'lyrics'; }
      else if (name === 'playLiked') { play('playLiked'); m.sub = 'lyrics'; }
      else if (name === 'transfer') act('transfer', id).then(() => setTimeout(() => loadList('devices', true), 900));
      else act(name);
      return true;
    },
    onMod(mod, v) {
      if (mod === 'media') {
        const x = source() === 'spotify' ? null : msess();
        if (x) albumColor(x.thumb || null);
        else if (!track()) albumColor(null);
        if (x && ui.hovered && ui.tab === 'music' && curSub() === 'lyrics') mediaLyrics();
        return;
      }
      if (mod !== 'volume' || ui.drag) return;
      const input = Ada.$('[data-vol]');
      if (input && v && v.vol != null) {
        input.value = v.vol;
        const n = Ada.$('[data-live="volnum"]');
        if (n) n.textContent = v.vol;
      }
    },
    onMusic() {
      const t = track();
      const app = (S.music && S.music.app) || '';
      if (m.app !== undefined && m.app !== app) { m.lists = { playlists: null, devices: null, loading: null, error: '' }; m.results = null; m.q = ''; }
      m.app = app;
      if (source() !== 'spotify') return;
      if (t && m.lyr.trackId !== t.id) {
        m.lyr = { trackId: t.id, status: 'loading', lines: [] };
        if (m.trans.trackId !== t.id) m.trans = { trackId: null, lines: null, loading: false, on: !!S.config.translateLyrics };
      }
      albumColor(t ? t.coverSmall || t.cover : null);
    },
    init() {
      const t = track();
      if (t) {
        albumColor(t.coverSmall || t.cover);
        ada.lyrics().then((l) => { if (l && l.trackId) { m.lyr = { trackId: l.trackId, status: l.status, lines: l.lines || [] }; Ada.render(); } });
      }
      m.trans.on = !!S.config.translateLyrics;
      ada.on('music:lyrics', async (l) => {
        if (source() !== 'spotify' || !track() || l.trackId !== track().id) return;
        m.lyr = { trackId: l.trackId, status: l.status, lines: l.lines || [] };
        Ada.render();
        if (m.trans.on && (l.status === 'synced' || l.status === 'plain')) { m.trans.on = false; translate(); }
      });
    },
    onEvent(ev) {
      if (ev.type !== 'spotify-launch') return;
      if (ev.stage === 'opening') {
        Ada.showCard({ key: 'sp-open', status: 'music', sticky: true,
          html: `<div class="card-head"><span class="spin" aria-hidden="true"></span><span class="proj">${esc(ev.app || 'Spotify')} açılıyor…</span></div>
                 <p class="msg">Hazır olunca istediğin şarkıyı başlatacağım.</p>` });
      } else if (ev.stage === 'playing') {
        Ada.showCard({ key: 'sp-ok', status: 'music', until: Date.now() + 3500,
          html: `<div class="card-head"><span class="glyph" data-s="done"></span><span class="proj">${esc(ev.app || 'Spotify')} açıldı</span><span class="what">${esc(ev.device || '')} üzerinde çalıyor</span></div>` });
      } else {
        Ada.showCard({ key: 'sp-fail', status: 'error', until: Date.now() + 7000,
          html: `<div class="card-head"><span class="glyph" data-s="waiting"></span><span class="proj">${esc(ev.app || 'Spotify')}</span><span class="what">başlatılamadı</span></div>
                 <p class="msg">${esc(ev.error || '')}</p>` });
      }
    },
    onConfig(c) {
      if (c.albumColor === false) { island.style.removeProperty('--album'); m.albumFor = null; return; }
      m.albumFor = null;
      const x = source() === 'spotify' ? null : msess();
      if (x) albumColor(x.thumb || null);
      else if (track()) albumColor(track().coverSmall);
    },
  });
})();
