'use strict';
const {
  app, BrowserWindow, ipcMain, screen, Tray, Menu, Notification, nativeImage, shell, safeStorage, globalShortcut, clipboard, dialog,
  desktopCapturer, session, systemPreferences, net, protocol, powerMonitor,
} = require('electron');
const { pathToFileURL } = require('url');
const path = require('path');
const fs = require('fs');
const { HookServer } = require('./server');
const hooks = require('./hooks');
const { DesktopWatcher } = require('./desktop-watcher');
const config = require('./config');
const { makeTrayIcon } = require('./icon');
const { Spotify } = require('./spotify');
const { Lyrics } = require('./lyrics');
const { Pomodoro } = require('./pomodoro');
const { Stopwatch } = require('./stopwatch');
const { Stats } = require('./stats');
const { SystemMonitor } = require('./system');
const { ClipHistory } = require('./clip');
const { SerialMonitor } = require('./serial');
const { WinCtl } = require('./winctl');
const { ClaudeUsage } = require('./usage');
const { Updater, download: downloadUpdate, newer } = require('./updater');
const { Store, today } = require('./store');
const { SystemVolume } = require('./volume');
const { MediaSessions } = require('./media');
const { Shelf } = require('./shelf');
const { PsLoop } = require('./psloop');
const { Calendar } = require('./calendar');
const { Timers } = require('./timers');
const { Apps } = require('./apps');
const { Weather } = require('./weather');
const { TokenStats } = require('./tokens');
const { Plugins } = require('./plugins');
const { Devices } = require('./devices');
const { Wallpaper } = require('./wallpaper');
const { Voice, findClaude } = require('./voice');
const voiceIntents = require('./voice-intents');
const { ScreenMcp } = require('./screen-mcp');
const { LiveStt } = require('./live-stt');
const { Aura } = require('./aura');
const plus = require('./voice-plus');
const { CallWindow } = require('./call-window');
const { Prefs, Grow, wantsReview, wantsList } = require('./voice-grow');
const { YtMusic } = require('./ytmusic');
const { TextClaude } = require('./text-claude');
const board = require('./board');
const dictation = require('./dictation');
const { PhoneServer, tsServe, tsOff, wavOf } = require('./phone');
const { PhonePush } = require('./phone-push');
const { risk: riskOf, wordRisk } = require('./voice-risk');
const { Shortcuts, Learned, isWrong, FAILED } = require('./voice-memory');
const os = require('os');

// plugin files are served to the island from their own folder only (see plugins.js)
protocol.registerSchemesAsPrivileged([{ scheme: 'ada-plugin', privileges: { standard: true, secure: true } }]);

const PORT = 47821;
const BASE_W = 880;
const BASE_H = 460;

let win = null;
let tray = null;
let server = null;
let watcher = null;
let hidden = false;           // hidden from the tray menu
let fullscreenHidden = false; // stepped aside for a fullscreen app
let spotify = null;
let ytm = null;             // YouTube Music, through its desktop app (src/ytmusic.js)
// whose player the island shows and the voice commands use
const music = () => (ytm && ytm.token && config.get().musicApp === 'ytmusic' ? ytm : spotify);
const musicOn = () => { const m = music(); return !!(m && m.status().connected); };
const musicPlaying = () => { const m = music(); return !!(m && m.status().connected && m.state && m.state.isPlaying); };
let lyrics = null;
let settingsWin = null;
let pomo = null;
let watch = null;
let stats = null;
let sys = null;
let clip = null;
let serial = null;
let winctl = null;
let usage = null;
let updater = null;
let updateBusy = false;
let updateReady = null;     // { version, file } downloaded in the background and checked
let notifiedVersion = '';

// Download a new version quietly as soon as it is found, so "Güncelle" installs at once.
async function predownload(u) {
  if (process.platform !== 'win32' || !u.installer || config.get().autoUpdate === false) return;
  if (updateBusy || (updateReady && updateReady.version === u.version)) return;
  updateBusy = true;
  try {
    const file = await downloadUpdate(u, path.join(app.getPath('temp'), 'ada-update'), {
      fetch: (...a) => net.fetch(...a),
      // "Güncelle" was pressed while this was still downloading: show how far it is
      onProgress: (pct) => { if (installWhenReady) mod('update', { ...u, stage: 'downloading', pct }); },
    });
    updateReady = { version: u.version, file };
    updater.latest = { ...u, file };
    diag('update', `hazır ${u.version}`);
    if (installWhenReady) {
      mod('update', { ...u, stage: 'installing' });
      installingNow = true;
      setTimeout(() => { runInstaller(file, true); app.quit(); }, 800);
    } else {
      mod('update', { ...u, stage: 'ready' });
    }
  } catch (e) {
    diag('update', `arka planda inmedi: ${e.message}`);
    if (installWhenReady) mod('update', { ...u, stage: 'error', error: e.message });
    installWhenReady = false;
  } finally {
    updateBusy = false;
  }
}
let installWhenReady = false;

function runInstaller(file, restart) {
  config.set({ updatedFrom: app.getVersion() });
  // NSIS: /S = silent, --force-run = start Ada again when done
  require('child_process').spawn(file, restart ? ['/S', '--force-run'] : ['/S'], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
}
let installingNow = false;
let schedule = null;
let notes = null;
let minuteTimer = null;
let sysVol = null;
let media = null;
let shelf = null;
let privacy = null;
let calendar = null;
let timers = null;
let apps = null;
let weather = null;
let tokens = null;
let plugins = null;
let devices = null;
let lastBtConnect = 0;
let wallpaper = null;
let voice = null;
let voiceWin = null;        // scripts/window.ps1 and scripts/screen.ps1, running only while the assistant is on
let voiceScreen = null;
let voiceUia = null;
let phone = null;           // the page for the phone, while it is turned on
let grow = null;            // what the assistant turns into ready commands by itself (src/voice-grow.js)
let prefs = null;           // lasting wishes: "bundan sonra kısa cevap ver"
let calls = null;           // calls Ada makes for you (src/call-window.js)
let voiceLive = null;       // the live speech-to-text connection
let voiceMcp = null;
let voiceTrail = [];        // what Claude did on the screen for the sentence it is working on
let shortcuts = null;       // the user's own phrases
let learned = null;         // how requests were done before
let push = null;            // notifications for paired phones
let usageHist = null;
let privacyState = { cam: [], mic: [] };
let launching = null;     // { name, arg, startedAt } while Spotify is being opened

if (!app.requestSingleInstanceLock()) {
  app.quit();
}
app.setAppUserModelId('com.emre.ada');

// ================================================================= window
// display: 0 = main screen, 1… = that screen, -1 = follow the cursor to whichever screen it is on
let followDisplay = null;
function targetDisplay() {
  const all = screen.getAllDisplays();
  const i = Number(config.get().display) || 0;
  if (i === -1) {
    if (!followDisplay || !all.some((d) => d.id === followDisplay.id)) followDisplay = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    return all.find((d) => d.id === followDisplay.id) || followDisplay;
  }
  if (i > 0 && all[i]) return all[i];
  return screen.getPrimaryDisplay();
}

function bounds() {
  const cfg = config.get();
  const scale = Math.max(0.8, Math.min(1.3, Number(cfg.scale) || 1));
  const w = Math.round(BASE_W * scale);
  const h = Math.round(BASE_H * scale);
  const { workArea } = targetDisplay();
  let x = workArea.x + (workArea.width - w) / 2;
  if (cfg.position === 'left') x = workArea.x + 8;
  if (cfg.position === 'right') x = workArea.x + workArea.width - w - 8;
  return { x: Math.round(x), y: workArea.y, width: w, height: h, scale };
}


function createWindow() {
  const b = bounds();
  win = new BrowserWindow({
    x: b.x,
    y: b.y,
    width: b.width,
    height: b.height,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    focusable: false,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  // Sound bars: the island asks for the system sound (loopback). The screen track it comes with
  // is stopped right away; nothing is recorded or stored.
  try {
    session.defaultSession.setDisplayMediaRequestHandler((_req, cb) => {
      let answered = false;
      const answer = (v) => { if (answered) return; answered = true; try { cb(v); } catch { /* request already gone */ } };
      desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } })
        .then((src) => {
          if (!src[0]) return answer({});
          // system sound is only available on Windows; elsewhere the island keeps its CSS bars
          answer(process.platform === 'win32' ? { video: src[0], audio: 'loopback' } : { video: src[0] });
        })
        .catch(() => answer({}));
    });
  } catch { /* older Electron */ }
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true);
  win.setIgnoreMouseEvents(true, { forward: true });
  win.loadFile(path.join(__dirname, 'renderer', 'island.html'));
  win.webContents.on('did-finish-load', () => win.webContents.setZoomFactor(b.scale));
  win.once('ready-to-show', () => { applyVisibility(); startPointerWatch(); });
  // ADA_DEBUG=1: print renderer errors to the terminal (used for testing).
  if (process.env.ADA_DEBUG) {
    win.webContents.on('console-message', (_e, level, message, line, source) => {
      if (level >= 2) console.log(`[renderer] ${message} (${path.basename(source)}:${line})`);
    });
    win.webContents.on('render-process-gone', (_e, d) => console.log('[renderer gone]', d.reason));
  }
  // Never navigate away from the island.
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  screen.on('display-metrics-changed', placeWindow);
  screen.on('display-added', placeWindow);
  screen.on('display-removed', placeWindow);
}

function placeWindow() {
  if (!win || win.isDestroyed()) return;
  const b = bounds();
  win.setBounds({ x: b.x, y: b.y, width: b.width, height: b.height });
  win.webContents.setZoomFactor(b.scale);
  if (winctl) winctl.restartWatch(adaPoint());
}

// A point inside the island's window in physical pixels (what Win32 MonitorFromPoint expects).
function adaPoint() {
  const b = bounds();
  const p = { x: b.x + Math.round(b.width / 2), y: b.y + 10 };
  try { return screen.dipToScreenPoint(p); } catch { return p; }
}

// What the island sees of the settings (plus Windows' accent colour for the "Windows" accent).
function publicConfig() {
  let systemAccent = '';
  try { systemAccent = systemPreferences.getAccentColor ? systemPreferences.getAccentColor() : ''; } catch { /* not on this OS */ }
  return { ...config.get(), systemAccent };
}

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function mod(name, data) {
  send('mod:state', { mod: name, data });
}

// Something on the island needs the user even during a fullscreen game.
function urgent() {
  if (!server) return false;
  const snap = server.snapshot();
  return snap.permissions.length > 0 || snap.sessions.some((s) => s.status === 'question');
}

function applyVisibility() {
  if (!win || win.isDestroyed()) return;
  const stepAside = fullscreenHidden && config.get().hideFullscreen && !urgent();
  const show = !hidden && !stepAside;
  if (show && !win.isVisible()) win.showInactive();
  if (!show && win.isVisible()) win.hide();
}

// ================================================================= notifications
function quietNow() {
  return pomo && pomo.phase === 'focus' && !pomo.paused && pomo.settings.quietFocus;
}

function notify(title, body, { force = false } = {}) {
  if (!config.get().notifications) return;
  if (!force && quietNow()) return;
  if (!Notification.isSupported()) return;
  const n = new Notification({ title, body, silent: true });
  n.on('click', () => send('island:expand', true));
  n.show();
}

// ================================================================= tray
function buildTray() {
  tray = new Tray(makeTrayIcon(nativeImage));
  tray.setToolTip('Ada');
  refreshTrayMenu();
  tray.on('click', toggleHidden);
}

function refreshTrayMenu() {
  if (!tray) return;
  const cfg = config.get();
  const installed = hooks.isInstalled(PORT);
  const menu = Menu.buildFromTemplate([
    { label: hidden ? 'Adayı göster' : 'Adayı gizle', click: toggleHidden },
    { label: 'Ayarlar…', click: () => openSettings() },
    { type: 'separator' },
    {
      label: pomo && pomo.phase !== 'idle' ? (pomo.paused ? 'Pomodoro: devam et' : 'Pomodoro: duraklat') : 'Pomodoro başlat',
      click: () => pomo.toggle(),
    },
    ...(pomo && pomo.phase !== 'idle' ? [{ label: 'Pomodoro: bitir', click: () => pomo.stop() }] : []),
    { label: watch && watch.running ? 'Kronometre: duraklat' : watch && watch.elapsed() > 0 ? 'Kronometre: devam et' : 'Kronometre başlat', click: () => watch.toggle() },
    ...(watch && watch.elapsed() > 0 ? [{ label: 'Kronometre: sıfırla', click: () => watch.reset() }] : []),
    { type: 'separator' },
    {
      label: installed ? 'Claude Code hook\'larını kaldır' : 'Claude Code hook\'larını kur',
      click: () => {
        try {
          if (installed) {
            hooks.uninstall(PORT);
            send('island:toast', { kind: 'info', text: 'Hook\'lar kaldırıldı' });
          } else {
            hooks.install(PORT);
            send('island:toast', { kind: 'info', text: 'Hook\'lar kuruldu · yeni oturum başlat' });
          }
        } catch (e) {
          send('island:toast', { kind: 'error', text: 'Hook hatası: ' + e.message });
        }
        refreshTrayMenu();
      },
    },
    {
      label: 'Claude Desktop sohbetini izle (deneysel)',
      type: 'checkbox',
      checked: cfg.desktopWatcher,
      click: (item) => {
        config.set({ desktopWatcher: item.checked });
        item.checked ? startWatcher() : stopWatcher();
      },
    },
    {
      label: 'Sorun giderme',
      submenu: [
        { label: 'Tanı raporu oluştur (masaüstüne)', click: () => writeDiagnostics().catch((e) => send('island:toast', { kind: 'error', text: 'Rapor yazılamadı: ' + e.message })) },
        { label: 'Test bildirimi', click: () => server && server.demo() },
        {
          label: 'Desktop tanılama dosyası oluştur',
          click: async () => {
            const out = path.join(app.getPath('desktop'), 'ada-tanilama.txt');
            try {
              await DesktopWatcher.dump(scriptsDir(), out);
              shell.openPath(out);
            } catch (e) {
              send('island:toast', { kind: 'error', text: 'Tanılama başarısız: ' + e.message });
            }
          },
        },
        {
          label: 'Desktop\'u 60 sn kaydet',
          click: async () => {
            const out = path.join(app.getPath('desktop'), 'ada-kayit.txt');
            send('island:toast', { kind: 'info', text: 'Kayıt başladı · 60 sn' });
            try {
              await DesktopWatcher.record(scriptsDir(), out, 60);
              send('island:toast', { kind: 'info', text: 'Kayıt bitti · masaüstünde ada-kayit.txt' });
              shell.showItemInFolder(out);
            } catch (e) {
              send('island:toast', { kind: 'error', text: 'Kayıt başarısız: ' + e.message });
            }
          },
        },
        {
          label: 'Log dosyasını göster',
          click: () => {
            const p = logPath();
            if (fs.existsSync(p)) shell.showItemInFolder(p);
            else send('island:toast', { kind: 'info', text: 'Henüz log yok' });
          },
        },
        { label: 'Ayar klasörünü aç', click: () => shell.openPath(app.getPath('userData')) },
      ],
    },
    { type: 'separator' },
    { label: 'Çıkış', click: () => app.quit() },
  ]);
  tray.setContextMenu(menu);
}

function toggleHidden() {
  hidden = !hidden;
  applyVisibility();
  refreshTrayMenu();
}

// ================================================================= claude desktop watcher
function scriptsDir() {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'scripts')
    : path.join(__dirname, '..', 'scripts');
}

function logPath() {
  return path.join(app.getPath('userData'), 'ada-log.txt');
}

function startWatcher() {
  if (watcher || process.platform !== 'win32') return;
  watcher = new DesktopWatcher(scriptsDir(), config.get().desktopPatterns, logPath());
  watcher.on('state', (s) => server.desktopState(s));
  watcher.on('error', (msg) => send('island:toast', { kind: 'error', text: 'Desktop izleyici: ' + msg }));
  watcher.start();
}

function stopWatcher() {
  if (!watcher) return;
  watcher.stop();
  watcher = null;
  server.desktopState({ state: 'gone' });
}

function decideFirst(decision) {
  const p = server && server.snapshot().permissions[0];
  if (!p) return false;
  if (p.id.startsWith('desktop:')) {
    if (watcher) watcher.click(decision);
    server.clearDesktopPermission();
  } else {
    server.decide(p.id, decision);
  }
  return true;
}

// ================================================================= settings window
function openSettings(section) {
  if (settingsWin && !settingsWin.isDestroyed()) {
    settingsWin.show();
    settingsWin.focus();
    if (section) settingsWin.webContents.send('settings:section', section);
    return;
  }
  settingsWin = new BrowserWindow({
    width: 960,
    height: 780,
    title: 'Ada · Ayarlar',
    backgroundColor: '#121b26',
    autoHideMenuBar: true,
    resizable: true,
    minWidth: 760,
    minHeight: 520,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  settingsWin.setMenu(null);
  settingsWin.loadFile(path.join(__dirname, 'renderer', 'settings.html'), { query: { section: section || '' } });
  settingsWin.webContents.on('will-navigate', (e) => e.preventDefault());
  settingsWin.on('closed', () => { settingsWin = null; });
}

function sendSettings(channel, payload) {
  if (settingsWin && !settingsWin.isDestroyed()) settingsWin.webContents.send(channel, payload);
}

// ================================================================= spotify
function setupSpotify() {
  const vault = safeStorage.isEncryptionAvailable()
    ? { encrypt: (s) => safeStorage.encryptString(s), decrypt: (b) => { try { return safeStorage.decryptString(b); } catch { return null; } } }
    : null;
  // ADA_SPOTIFY_API / ADA_SPOTIFY_ACCOUNTS point Ada at a fake Spotify for tests.
  spotify = new Spotify(app.getPath('userData'), vault, {
    api: process.env.ADA_SPOTIFY_API || undefined,
    accounts: process.env.ADA_SPOTIFY_ACCOUNTS || undefined,
  });
  lyrics = new Lyrics();
  let lastErr = 0;
  spotify.on('state', (st) => { if (music() === spotify) send('music:state', st); });
  spotify.on('status', (st) => { sendSettings('settings:spotify', st); send('music:state', music().publicState()); });
  ytm = new YtMusic(app.getPath('userData'), vault, { host: process.env.ADA_YTM_HOST || undefined, google: process.env.ADA_YT_API || undefined });
  ytm.on('state', (st) => { if (music() === ytm) send('music:state', st); });
  ytm.on('status', (st) => { sendSettings('settings:ytmusic', st); send('music:state', music().publicState()); });
  ytm.on('track', (t) => { if (music() === ytm) newSong(t); });
  ytm.start();
  spotify.on('login', (r) => {
    sendSettings('settings:login', r);
    send('island:toast', r.ok ? { kind: 'info', text: 'Spotify bağlandı' } : { kind: 'error', text: 'Spotify bağlantısı başarısız: ' + r.error });
  });
  spotify.on('track', (t) => { if (music() === spotify) newSong(t); });
  spotify.on('error', (e) => {
    // Network blips are common; only surface an error once every 30 s.
    if (Date.now() - lastErr < 30000) return;
    lastErr = Date.now();
    send('island:toast', { kind: 'error', text: 'Spotify: ' + e.message });
  });
  spotify.start();
}

async function newSong(track) {
  stats.add('songs');
  send('music:lyrics', { trackId: track.id, status: 'loading' });
  const r = await lyrics.get(lyricTrack(track));
  send('music:lyrics', { trackId: track.id, ...r });
}
// "Artist - Song (Official Video)" is how videos are named; lyrics are looked up without that
const lyricTrack = (t) => (/^yt:/.test(t.id) ? cleanMediaTrack({ id: t.id, title: t.name, artist: t.artists, album: t.album, dur: t.duration }) : t);

function friendlySpotifyError(e) {
  if (e.reason === 'NO_ACTIVE_DEVICE' || /no active device/i.test(e.message)) return 'Açık bir Spotify cihazı yok · Spotify\'ı aç ya da Cihazlar\'dan seç';
  if (e.reason === 'PREMIUM_REQUIRED' || e.status === 403) return 'Bu kontrol için Spotify Premium gerekiyor';
  if (e.reason === 'not_connected') return 'Spotify bağlı değil · Müzik sekmesinden bağla';
  return e.message;
}

const PLAY_ACTIONS = new Set(['toggle', 'playContext', 'playLiked', 'playTrack']);
const noDevice = (e) => e && (e.reason === 'NO_ACTIVE_DEVICE' || e.status === 404 && /device/i.test(e.message));

async function musicDo(name, arg) {
  if (music() === ytm) return ytmDo(name, arg);
  if (!spotify || !spotify.status().connected) return { ok: false, error: 'Müzik hesabı bağlı değil · Ayarlar, Müzik' };
  if (arg && /^yt:/.test(arg.uri || '')) return { ok: false, error: 'Bu, YouTube Music\'e ait. Ayarlar, Müzik bölümünden YouTube Music\'i seç.' };
  try {
    await spotify.action(name, arg);
    return { ok: true };
  } catch (e) {
    if (noDevice(e) && PLAY_ACTIONS.has(name)) return startOnDevice(name, arg);
    return { ok: false, error: friendlySpotifyError(e) };
  }
}

// YouTube Music: when its app is closed, open it, wait for it and then do what was asked.
async function ytmDo(name, arg) {
  try {
    if (!ytm.online && PLAY_ACTIONS.has(name)) {
      send('island:event', { type: 'spotify-launch', app: 'YouTube Music', stage: 'opening' });
      if (!(await openYtm())) { const error = 'YouTube Music uygulaması açılmadı. Kendin açıp tekrar dene.'; send('island:event', { type: 'spotify-launch', app: 'YouTube Music', stage: 'failed', error }); return { ok: false, error }; }
      await ytm.action(name === 'toggle' ? 'toggle' : name, arg);
      send('island:event', { type: 'spotify-launch', app: 'YouTube Music', stage: 'playing', device: 'Bilgisayar' });
      return { ok: true, launching: true };
    }
    await ytm.action(name, arg);
    return { ok: true };
  } catch (e) { return { ok: false, error: e.message }; }
}
async function openYtm() {
  try { await shell.openExternal('ytmd://'); } catch { return false; }
  const until = Date.now() + 40000;
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, 1000));
    if (ytm.online) { await new Promise((r) => setTimeout(r, 3000)); return true; }   // the page itself needs a moment
  }
  return false;
}

// Nothing is playing anywhere: use a Spotify that is open but idle, or open the Spotify app,
// wait until it shows up as a device, then play what was asked.
function pickDevice(list) {
  if (!list || !list.length) return null;
  return list.find((d) => d.type === 'Computer') || list[0];
}

async function startOnDevice(name, arg) {
  try {
    const now = pickDevice(await spotify.devices());
    if (now) {
      await spotify.action(name, arg, { deviceId: now.id });
      return { ok: true };
    }
  } catch { /* fall through to launching */ }
  if (launching) { launching = { name, arg, startedAt: launching.startedAt }; return { ok: true, launching: true }; }
  launching = { name, arg, startedAt: Date.now() };
  send('island:event', { type: 'spotify-launch', stage: 'opening' });
  try {
    await shell.openExternal('spotify:');
  } catch {
    // Spotify app not installed: the web player becomes a device once it loads
    await shell.openExternal('https://open.spotify.com/').catch(() => {});
  }
  const deadline = Date.now() + 40 * 1000;
  const poll = async () => {
    if (!launching) return;
    let dev = null;
    try { dev = pickDevice(await spotify.devices()); } catch { /* keep waiting */ }
    if (dev) {
      const job = launching;
      launching = null;
      // a freshly opened app sometimes refuses the first command for a moment
      for (let tries = 0; tries < 4; tries++) {
        try {
          await spotify.action(job.name, job.arg, { deviceId: dev.id });
          send('island:event', { type: 'spotify-launch', stage: 'playing', device: dev.name });
          return;
        } catch (e) {
          await new Promise((r) => setTimeout(r, 1500));
          if (tries === 3) send('island:event', { type: 'spotify-launch', stage: 'failed', error: friendlySpotifyError(e) });
        }
      }
      return;
    }
    if (Date.now() > deadline) {
      launching = null;
      send('island:event', { type: 'spotify-launch', stage: 'failed', error: 'Spotify açılmadı. Uygulamayı kendin açıp tekrar dene.' });
      return;
    }
    setTimeout(poll, 1500);
  };
  setTimeout(poll, 2500);
  return { ok: true, launching: true };
}

// Play / pause / next / previous for whatever is playing: Spotify through its API, anything else
// (YouTube in a browser, VLC, the Spotify app without the API) through Windows media sessions.
function transport(name) {
  const spOn = musicOn();
  const spPlaying = musicPlaying();
  if (!spPlaying && media) {
    const s = media.active({ skip: spOn ? music().status().app : '', title: spOn && music().state && music().state.track ? music().state.track.name : '' });
    if (s && (s.status === 'playing' || !spOn)) {
      media.command(name, s.id);
      return { ok: true };
    }
  }
  if (!spOn) return { ok: false, error: 'Çalan bir şey yok' };
  return musicDo(name);
}

// YouTube-style titles ("Artist - Song (Official Video)") cleaned up for the lyrics search.
function cleanMediaTrack({ id, title, artist, album, dur }) {
  let name = String(title || '').trim();
  let art = String(artist || '').replace(/\s*-\s*Topic$/i, '').replace(/\s*VEVO$/i, '').trim();
  name = name.replace(/\s*[([][^)\]]*(official|video|audio|lyric|visuali[sz]er|\bhd\b|\b4k\b|\bmv\b|klip|resmi|şarkı sözleri|sözleri)[^)\]]*[)\]]/gi, '').trim();
  const dash = name.match(/^(.+?)\s+[-–—|]\s+(.+)$/);
  if (dash) { art = dash[1].trim(); name = dash[2].trim(); }
  name = name.replace(/\s+(ft\.?|feat\.?)\s+.*$/i, '').replace(/["“”]/g, '').trim();
  return { id: String(id), name, artists: art, firstArtist: art.split(/,|&| x | ve /i)[0].trim(), album: album || '', duration: Number(dur) || 0 };
}

// ================================================================= weather location
function locateForWeather() {
  return new Promise((resolve, reject) => {
    if (process.platform !== 'win32') return reject(new Error('Sadece Windows'));
    require('child_process').execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(scriptsDir(), 'locate.ps1')],
      { windowsHide: true, timeout: 25000 }, (err, out) => {
        let j = null;
        try { j = JSON.parse(String(out || '').trim().split(/\r?\n/).pop()); } catch { /* nothing */ }
        if (!j || !Number.isFinite(j.lat) || !Number.isFinite(j.lon)) {
          diag('locate', (j && j.error) || (err && err.message) || 'yok');
          return reject(new Error('Konum alınamadı. Windows Ayarlar → Gizlilik → Konum\'da masaüstü uygulamalarına izin ver ya da şehrini yaz.'));
        }
        const place = { name: 'Konumun', admin: '', country: '', lat: j.lat, lon: j.lon, auto: true };
        config.set({ weatherPlace: place });
        weather.setPlace(place);
        weather.start();
        diag('locate', `${j.lat},${j.lon} ±${j.acc}m`);
        resolve(place);
      });
  });
}

// ================================================================= devices
// "Headphones (WH-1000XM4)" -> "WH-1000XM4"
function shortDeviceName(name) {
  const m = /\(([^()]*(?:\([^()]*\))?[^()]*)\)\s*$/.exec(name || '');
  let s = (m ? m[1] : name || '').replace(/^\d+-\s*/, '');
  s = s.replace(/\s*(Stereo|Hands-Free( AG Audio)?|Handsfree|Audio)\s*$/i, '').trim();
  return s || name;
}
const HEADPHONES = /(bluetooth|hands-?free|airpods|buds|headphone|headset|kulakl|\bwh-|\bwf-|jbl|beats|bose|soundcore|\bqcy|xm[3-6]|earbud|\bpods?\b)/i;

function btBattery(name) {
  return new Promise((resolve) => {
    if (process.platform !== 'win32' || !name) return resolve(null);
    require('child_process').execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(scriptsDir(), 'btbattery.ps1'), '-Name', name],
      { windowsHide: true, timeout: 9000 }, (err, out) => {
        const n = parseInt(String(out || '').trim(), 10);
        resolve(err || Number.isNaN(n) ? null : Math.max(0, Math.min(100, n)));
      });
  });
}

async function onAudioDevice(full) {
  if (config.get().deviceCards === false) return;
  // Bluetooth headphones already got their own "connected" pill a moment ago
  if (Date.now() - lastBtConnect < 12000) return;
  const headphones = HEADPHONES.test(full);
  const name = headphones ? shortDeviceName(full) : full;
  const battery = headphones ? await btBattery(name) : null;
  send('island:event', { type: 'device', kind: headphones ? 'headphones' : 'speaker', name, full, battery });
}

// ================================================================= pomodoro
function setupPomodoro() {
  watch = new Stopwatch();
  watch.on('state', (s) => { mod('stopwatch', s); refreshTrayMenu(); });
  watch.on('focus', (mins) => stats.add('focusMin', mins));
  // a long-running stopwatch still adds its minutes to today's focus time
  setInterval(() => { if (watch.running) watch.flushFocus(); }, 60 * 1000);

  pomo = new Pomodoro(app.getPath('userData'));
  pomo.on('state', (s) => { mod('pomodoro', s); refreshTrayMenu(); });
  pomo.on('phase', async ({ phase }) => {
    const st = pomo.settings;
    const playing = musicPlaying();
    if (phase === 'focus' && st.musicOnFocus && musicOn()) {
      if (st.musicUri) await musicDo(st.musicUri === 'liked' ? 'playLiked' : 'playContext', { uri: st.musicUri });
      else if (!playing) await musicDo('toggle');
    }
    if ((phase === 'short' || phase === 'long') && st.pauseOnBreak && playing) await musicDo('toggle');
  });
  pomo.on('end', ({ phase, skipped, minutes, next }) => {
    if (phase === 'focus' && !skipped) {
      stats.add('pomodoros');
      stats.add('focusMin', minutes);
    }
    if (skipped) return;
    const title = phase === 'focus' ? 'Odak bitti' : 'Mola bitti';
    const body = next === 'focus' ? 'Sıradaki: odak' : next === 'long' ? `Uzun mola · ${pomo.settings.longMin} dk` : `Kısa mola · ${pomo.settings.shortMin} dk`;
    send('island:event', { type: 'pomodoro', phase, next, summary: body });
    notify(`Pomodoro · ${title}`, body, { force: true });
  });
}

// ================================================================= small modules
function setupModules() {
  const ud = app.getPath('userData');
  stats = new Stats(ud);
  stats.on('change', (s) => mod('stats', s));

  sys = new SystemMonitor();
  sys.on('state', (s) => mod('system', s));
  sys.start();

  clip = new ClipHistory(clipboard);
  clip.setEnabled(config.get().clipboard);
  clip.on('state', (s) => mod('clip', s));
  clip.start();

  serial = new SerialMonitor(scriptsDir());
  serial.on('state', (s) => mod('serial', s));

  schedule = new Store(ud, 'schedule', { classes: [], exams: [] });
  notes = new Store(ud, 'notes', { text: '' });

  // plan limits over time: one point per change or per hour, two weeks kept
  usageHist = new Store(ud, 'usage-history', { points: [] });
  usage = new ClaudeUsage();
  usage.on('state', (s) => {
    mod('usage', s);
    if (!s || !s.available) return;
    const pts = usageHist.get().points || [];
    const last = pts[pts.length - 1];
    const p = { t: Date.now(), five: s.five ? s.five.pct : null, week: s.week ? s.week.pct : null };
    if (!last || p.t - last.t > 55 * 60000 || last.five !== p.five || last.week !== p.week) {
      const keep = pts.filter((x) => p.t - x.t < 15 * 86400000);
      keep.push(p);
      usageHist.set({ points: keep.slice(-2000) });
      mod('usageHistory', usageHist.get());
    }
  });
  usage.start();

  tokens = new TokenStats();
  tokens.on('state', (st) => mod('tokens', st));
  tokens.start();

  updater = new Updater(app.getVersion(), { fetch: (...a) => net.fetch(...a) });
  updater.setRepo(config.get().updateRepo);
  updater.on('available', (u) => {
    // the hourly check finds the same version again: tell the island once, keep the downloaded file
    if (updateReady && updateReady.version === u.version) { updater.latest = { ...u, file: updateReady.file }; return; }
    mod('update', u);
    if (notifiedVersion !== u.version) {
      notifiedVersion = u.version;
      send('island:event', { type: 'update', summary: `Ada ${u.version} hazır`, ...u });
    }
    predownload(u);
  });
  updater.start();
  // after sleep the hourly timer may be far behind: look again shortly after waking up
  try { powerMonitor.on('resume', () => setTimeout(() => updater.check().catch(() => {}), 30 * 1000)); } catch { /* not on this OS */ }
  // just updated by the island: say so once
  const from = config.get().updatedFrom;
  if (from && newer(app.getVersion(), from)) {
    setTimeout(() => send('island:event', { type: 'updated', version: app.getVersion(), from, page: `https://github.com/${config.get().updateRepo}/releases/tag/v${app.getVersion()}` }), 4000);
  }
  if (from) config.set({ updatedFrom: '' });

  shelf = new Shelf(ud, (p) => app.getFileIcon(p, { size: 'normal' }));
  shelf.on('state', (st) => mod('shelf', st));
  shelf.load().catch(() => {});

  apps = new Apps(scriptsDir(), (p) => app.getFileIcon(p, { size: 'normal' }));
  setTimeout(() => apps.load().catch(() => {}), 8000);

  weather = new Weather((...a) => net.fetch(...a));
  weather.on('state', (st) => mod('weather', st));
  weather.setPlace(config.get().weatherPlace);
  weather.start();
  // no city chosen yet: ask Windows where this computer is, once
  setTimeout(() => { if (!config.get().weatherPlace && config.get().weatherAuto !== false) locateForWeather().catch(() => {}); }, 10000);

  timers = new Timers(ud);
  timers.on('state', (st) => mod('timers', st));
  timers.on('ring', (t) => {
    const what = t.label || (t.kind === 'alarm' ? 'Alarm' : 'Süre doldu');
    send('island:event', { type: 'timer-ring', id: t.id, kind: t.kind, label: t.label, dur: t.dur, end: t.end, late: t.late, summary: what });
    if (t.phone) phoneTell(t.phone, t.kind === 'alarm' ? 'Alarm' : 'Süre doldu', t.label || (t.kind === 'alarm' ? new Date(t.end).toTimeString().slice(0, 5) : 'Kurduğun sayaç bitti'), 'sure');
    notify(t.kind === 'alarm' ? `⏰ ${what}` : `⏱ ${what}`, t.kind === 'alarm' ? new Date(t.end).toTimeString().slice(0, 5) : 'Zamanlayıcı bitti');
    if (hidden) toggleHidden();
  });
  timers.start();

  calendar = new Calendar();
  calendar.on('state', (st) => mod('calendar', st));
  calendar.setUrl(config.get().calendarUrl);
  calendar.start();

  media = new MediaSessions(scriptsDir());
  media.on('state', (st) => mod('media', st));
  if (config.get().media !== false) media.start();

  sysVol = new SystemVolume(scriptsDir());
  let lastDev = null;
  sysVol.on('state', (v) => {
    mod('volume', v);
    if (v.dev && lastDev !== null && v.dev !== lastDev) onAudioDevice(v.dev);
    if (v.dev) lastDev = v.dev;
  });

  // Bluetooth devices and USB drives: a pill when they come and go, a warning when a battery runs low
  devices = new Devices(scriptsDir(), { threshold: () => Number(config.get().lowBattery) || 0 });
  devices.on('state', (st) => mod('devices', st));
  devices.on('connect', (d) => {
    if (d.conn === 'bt') lastBtConnect = Date.now();
    if (config.get().deviceCards !== false) send('island:event', { type: 'device-on', ...d });
  });
  devices.on('disconnect', (d) => { if (config.get().deviceCards !== false) send('island:event', { type: 'device-off', ...d }); });
  devices.on('battery', (d) => { if (config.get().deviceCards !== false && Date.now() - lastBtConnect < 30000) send('island:event', { type: 'device-on', ...d, again: true }); });
  devices.on('low', (d) => {
    send('island:event', { type: 'device-low', ...d });
    notify(`${d.name} pili azaldı`, `%${d.battery} kaldı`);
  });
  if (config.get().deviceCards !== false) devices.start();

  privacy = new PsLoop(scriptsDir(), 'privacy.ps1');
  privacy.on('message', (m) => {
    const list = (x) => (Array.isArray(x) ? x : x ? [x] : []).map(String);
    privacyState = { cam: list(m.cam), mic: list(m.mic) };
    const talking = privacyState.mic.filter((n) => CALLERS.test(n));
    if (calls) calls.callers(talking);
    lookAround();
    mod('privacy', privacyState);
    if (fullscreenHidden) applyVisibility();
  });
  if (config.get().privacyDots !== false) privacy.start();
  sysVol.start();

  winctl = new WinCtl(scriptsDir());
  winctl.on('fullscreen', (fs_) => { fullscreenHidden = fs_; diag('fullscreen', fs_); applyVisibility(); });
  if (config.get().hideFullscreen) winctl.startWatch(adaPoint());

  wallpaper = new Wallpaper(nativeImage, (c) => mod('wall', c));
  if (config.get().wallTint !== false) wallpaper.start();
  screen.on('display-metrics-changed', () => { if (wallpaper && config.get().wallTint !== false) wallpaper.refresh(true); });

  // once a minute: class reminders, the daily summary and the morning hello
  const minute = () => {
    checkClassReminder();
    checkCalendarReminder();
    checkDailySummary();
    checkGreeting();
  };
  minuteTimer = setInterval(minute, 60 * 1000);
  setTimeout(minute, 5000);
}

// The first time you are at the computer each day (from 5 in the morning): a short hello on the island.
function dayKey(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function firstName() {
  const n = String(config.get().userName || '').trim();
  if (n) return n.split(/\s+/)[0];
  try {
    const u = os.userInfo().username.split(/[\s._-]+/)[0];
    return /^[A-Za-zÇĞİÖŞÜçğıöşü]{2,}$/.test(u) && !/^(user|admin|administrator|root|kullanici|kullanıcı|pc|owner|yonetici|yönetici)$/i.test(u) ? u[0].toLocaleUpperCase('tr') + u.slice(1) : '';
  } catch { return ''; }
}
function checkGreeting() {
  if (config.get().greeting === false || !win || win.isDestroyed()) return;
  const now = new Date();
  if (now.getHours() < 5) return;
  const today = dayKey(now);
  if (config.get().greetedDay === today) return;
  let idle = 0;
  try { idle = powerMonitor.getSystemIdleTime(); } catch { /* not on this OS */ }
  if (idle > 60) return;            // nobody at the computer yet
  config.set({ greetedDay: today });
  send('island:event', { type: 'greet', name: firstName(), hour: now.getHours() });
  if (config.get().voiceMorning !== false && times) setTimeout(() => note({ text: 'Bugün', say: daySay(), card: true }), 7500);
  setTimeout(tellNews, 26000);
}

function nowHM(d = new Date()) {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
function toMin(hm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hm || '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}
const remindedClasses = new Set();

function checkClassReminder() {
  const lead = Number(config.get().classReminder) || 0;
  if (!lead) return;
  const d = new Date();
  const dow = ((d.getDay() + 6) % 7) + 1; // Monday = 1
  const cur = d.getHours() * 60 + d.getMinutes();
  for (const c of schedule.get().classes || []) {
    if (Number(c.day) !== dow) continue;
    const start = toMin(c.start);
    if (start == null) continue;
    const key = `${today()}:${c.id}`;
    if (start - cur <= lead && start - cur >= 0 && !remindedClasses.has(key)) {
      remindedClasses.add(key);
      const body = `${c.start}${c.room ? ' · ' + c.room : ''}`;
      send('island:event', { type: 'class', summary: `${c.name} · ${start - cur} dk sonra`, room: c.room, start: c.start, name: c.name });
      notify(`${c.name} ${start - cur} dk sonra`, body);
    }
  }
}

const remindedEvents = new Set();
function checkCalendarReminder() {
  const lead = Number(config.get().calendarReminder) || 0;
  if (!lead || !calendar) return;
  const now = Date.now();
  for (const ev of calendar.state.events || []) {
    if (ev.allDay) continue;
    const left = Math.round((ev.start - now) / 60000);
    if (left < 0 || left > lead || remindedEvents.has(ev.id)) continue;
    remindedEvents.add(ev.id);
    const hm = new Date(ev.start).toTimeString().slice(0, 5);
    send('island:event', { type: 'calendar', id: ev.id, title: ev.title, start: ev.start, location: ev.location, link: ev.link, summary: `${ev.title} · ${left} dk sonra` });
    notify(`${ev.title} ${left ? left + ' dk sonra' : 'başlıyor'}`, [hm, ev.location].filter(Boolean).join(' · '));
  }
}

function checkDailySummary() {
  const t = config.get().summaryTime;
  if (!t) return;
  if (config.get().lastSummary === today()) return;
  const cur = toMin(nowHM());
  const target = toMin(t);
  if (target == null || cur < target) return;
  config.set({ lastSummary: today() });
  send('island:event', { type: 'summary', summary: 'Günün özeti', stats: stats.summary() });
}

// ================================================================= shortcuts
// ================================================================= colour picker & QR
// The picker freezes a screenshot of the display under the cursor in a full-screen window with a
// magnifier; a click picks the pixel. Nothing is saved; the screenshot lives only in that window.
let pickerWin = null;
async function pickColor() {
  if (pickerWin && !pickerWin.isDestroyed()) { pickerWin.focus(); return null; }
  const pt = screen.getCursorScreenPoint();
  const d = screen.getDisplayNearestPoint(pt);
  const size = { width: Math.round(d.size.width * d.scaleFactor), height: Math.round(d.size.height * d.scaleFactor) };
  // the island steps out of the picture for a moment
  const op = win.getOpacity();
  win.setOpacity(0);
  let src;
  try {
    await new Promise((r) => setTimeout(r, 120));
    const list = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size });
    src = list.find((x) => String(x.display_id) === String(d.id)) || list[0];
  } finally {
    win.setOpacity(op || 1);
  }
  if (!src || src.thumbnail.isEmpty()) throw new Error('Ekran görüntüsü alınamadı');
  const dataUrl = src.thumbnail.toDataURL();
  return new Promise((resolve) => {
    pickerWin = new BrowserWindow({
      x: d.bounds.x, y: d.bounds.y, width: d.bounds.width, height: d.bounds.height,
      frame: false, resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
      skipTaskbar: true, alwaysOnTop: true, show: false, backgroundColor: '#000000', enableLargerThanScreen: true,
      webPreferences: { preload: path.join(__dirname, 'picker', 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false },
    });
    pickerWin.setAlwaysOnTop(true, 'screen-saver');
    pickerWin.loadFile(path.join(__dirname, 'picker', 'picker.html'));
    let done = false;
    const finish = (c) => {
      if (done) return;
      done = true;
      ipcMain.removeListener('picker:done', onDone);
      if (pickerWin && !pickerWin.isDestroyed()) pickerWin.destroy();
      pickerWin = null;
      resolve(c);
    };
    const onDone = (e, c) => { if (pickerWin && e.sender === pickerWin.webContents) finish(c); };
    ipcMain.on('picker:done', onDone);
    pickerWin.on('closed', () => finish(null));
    // Losing focus no longer closes the picker: on Windows the focus can bounce back to the island
    // (or another window) right after the picker opens, which used to close it at once. It stays
    // until a colour is picked, Esc or a right click. While it's open it takes the focus back.
    pickerWin.on('blur', () => setTimeout(() => {
      if (done || !pickerWin || pickerWin.isDestroyed()) return;
      pickerWin.moveTop();
      pickerWin.focus();
    }, 60));
    pickerWin.webContents.once('did-finish-load', () => {
      pickerWin.webContents.send('picker:image', { dataUrl, scaleFactor: d.scaleFactor });
      pickerWin.setBounds(d.bounds);
      pickerWin.show();
      pickerWin.focus();
    });
  });
}

async function pickColorToIsland() {
  try {
    const c = await pickColor();
    if (!c || !/^#[0-9A-F]{6}$/.test(c.hex)) return null;
    clipboard.writeText(c.hex);
    send('island:event', { type: 'color', hex: c.hex, r: c.r, g: c.g, b: c.b });
    return c.hex;
  } catch (e) {
    send('island:toast', { kind: 'error', text: e.message });
    return null;
  }
}

let lastQr = null;
async function makeQr(text) {
  const t = String(text || clipboard.readText() || '').trim();
  if (!t) throw new Error('Panoda metin yok · “qr <metin>” yaz');
  if (t.length > 1500) throw new Error('Metin QR için çok uzun');
  const QR = require('qrcode');
  const url = await QR.toDataURL(t, { margin: 1, width: 360, errorCorrectionLevel: 'M', color: { dark: '#0f1a26', light: '#ffffff' } });
  lastQr = { text: t, url };
  send('island:event', { type: 'qr', text: t, url });
  return true;
}

// Command bar: the island turns into a search box and takes the keyboard.
function openPalette() {
  if (!win || win.isDestroyed()) return;
  if (hidden) toggleHidden();
  if (fullscreenHidden) { fullscreenHidden = false; applyVisibility(); }
  typingInIsland = true;
  win.setFocusable(true);
  win.setIgnoreMouseEvents(false);
  win.show();
  win.focus();
  send('island:palette', true);
  diag('palette', 'open');
}

// ================================================================= voice assistant
let voiceVault = null;
let claudeFirst = 0;        // when Claude first did or wrote something for this sentence
function setupVoice() {
  const vault = safeStorage.isEncryptionAvailable()
    ? { encrypt: (s) => safeStorage.encryptString(s), decrypt: (b) => safeStorage.decryptString(b) }
    : null;
  voiceVault = vault;
  shortcuts = new Shortcuts(new Store(app.getPath('userData'), 'voice-shortcuts', { list: [] }));
  const plusStore = (name, d) => new Store(app.getPath('userData'), name, d);
  calls = new CallWindow({
    store: plusStore('voice-calls', { calls: [], last: {} }), config, diag,
    liveKey: () => voice.key('live'),
    // an account name ("suleymannsahan") is not something to say to a person
    ownerName: () => { const n = String(config.get().userName || '').trim(); return /^\p{Lu}\p{Ll}+(?:\s\p{L}.*)?$/u.test(n) ? n : ''; },
    folder: path.join(app.getPath('documents'), 'Ada Görüşmeleri'),
    style: (who) => prefs.style(who),
    mic: (args) => micDo(args),
    quiet: (on) => hushMusic(on),
    changed: (who) => send('island:voice', { call: who }),
    tell: (title, body, asks, here) => { note({ text: title, say: body, card: true, ok: !asks }); if (!here) phoneTell('', title, body.slice(0, 400), 'gorusme'); },
  });
  calls.giveBack();
  calls.keepOld();
  grow = new Grow(plusStore('voice-grow', { log: [], made: [], last: 0, news: [] }));
  prefs = new Prefs(plusStore('voice-prefs', { list: [] }));
  times = new plus.Times(plusStore('voice-times', { list: [] }));
  fixes = new plus.Fixes(plusStore('voice-fixes', { list: [] }));
  habits = new plus.Habits(plusStore('voice-habits', { pairs: {} }));
  // Ada was closed in the middle of studying: notifications come back
  if (config.get().studyWas && Date.now() - (config.get().studyWas.at || 0) > 6 * 3600 * 1000) study(false);
  learned = new Learned(new Store(app.getPath('userData'), 'voice-learned', { list: [] }));
  server.risk = (tool, input) => (config.get().voiceAuto && config.get().voiceRisk ? riskOf(tool, input, (n) => (voiceMcp ? voiceMcp.nameOf(n) : '')) : null);
  server.on('risk', (p) => { if (phoneJob) phoneTell(phoneJob, 'Ada soruyor', `${p.title} · Onaylıyor musun?`, 'soru'); });
  voice = new Voice(app.getPath('userData'), vault, {
    fetch: (...a) => net.fetch(...a),
    onSession: (id) => server.voiceIds.add(id),
    onEnd: (id) => { screenWork(false); server.endVoice(id); },
    onIdle: (id) => { screenWork(false); server.idleVoice(id); },
    hooked: (id) => server.sessions.has(id),
    onNoHooks: () => { diag('voice', 'hook yok'); send('island:toast', { kind: 'error', text: 'Claude Code hook\'ları çalışmıyor: silme ve gönderme onayını Claude kendisi soracak' }); },
    onLive: (live) => { if (!claudeFirst && (live.step || live.write)) claudeFirst = Date.now(); send('island:voice', { live }); if (phone) phone.broadcast({ t: 'live', ...live }); },
    sttUrl: process.env.ADA_STT_URL || undefined, // a fake server for tests
  });
}

function openVoice() {
  if (!win || win.isDestroyed()) return;
  if (hidden) toggleHidden();
  if (fullscreenHidden) { fullscreenHidden = false; applyVisibility(); }
  send('island:voice', 'toggle'); // the window never takes the focus: "this window" stays the user's
}

const FAKE_WIN = !!process.env.ADA_FAKE_WIN; // tests answer in place of the PowerShell helpers
// A PowerShell helper that answers each numbered command with one line.
class PsAsk {
  constructor(script) { this.script = script; this.loop = null; this.seq = 0; this.waits = new Map(); }
  warm() {
    if (this.loop) return;
    this.loop = new PsLoop(scriptsDir(), this.script);
    this.loop.on('message', (j) => { const f = this.waits.get(j.id); if (f) { this.waits.delete(j.id); f(j); } });
    this.loop.start();
  }
  ask(cmd, ms) {
    if (process.platform !== 'win32' && !FAKE_WIN) return Promise.reject(new Error('Bu komut sadece Windows\'ta çalışır'));
    this.warm();
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => { this.waits.delete(id); reject(new Error('Windows yanıt vermedi')); }, ms);
      this.waits.set(id, (j) => { clearTimeout(t); resolve(j); });
      if (!this.loop.send({ id, ...cmd })) { clearTimeout(t); this.waits.delete(id); reject(new Error('Windows yardımcısı çalışmadı')); }
    });
  }
  stop() { if (this.loop) this.loop.stop(); this.loop = null; this.waits.clear(); }
}
function warmVoice() {
  if (process.platform !== 'win32' && !FAKE_WIN) return;
  if (!voiceWin) voiceWin = new PsAsk('window.ps1');
  voiceWin.warm();
  if (!voiceScreen) voiceScreen = new PsAsk('screen.ps1');
  if (!voiceUia) voiceUia = new PsAsk('uia.ps1');
  voiceScreen.warm();
  voiceUia.warm();
}
function coolVoice() {
  if (voiceWin) voiceWin.stop();
  if (voiceScreen) voiceScreen.stop();
  if (voiceUia) voiceUia.stop();
}
// The buttons, boxes and links of the window in front. A program that does not answer in time gets a
// fresh helper instead of blocking the next question.
async function screenItems(ms = 3500) {
  if (!voiceUia) voiceUia = new PsAsk('uia.ps1');
  try { return await voiceUia.ask({ max: 300 }, ms); } catch (e) { voiceUia.stop(); if (process.platform === 'win32') voiceUia.warm(); throw e; }
}
// The list of the window in front, read while the sentence is still on its way, so Claude has it at once.
let screenPre = null;
function peekScreen() {
  if (!config.get().voiceScreen || (screenPre && Date.now() - screenPre.at < 1500)) return;
  screenPre = { at: Date.now(), list: screenItems(1500).catch(() => ({ ok: false })) };
}
async function screenBrief() {
  peekScreen();
  const p = screenPre.at > Date.now() - 4000 ? screenPre : (screenPre = null, peekScreen(), screenPre);
  screenPre = null;
  const r = await Promise.race([p.list, new Promise((ok) => setTimeout(() => ok({ ok: false }), 900))]);
  const els = r.ok ? (r.items || []).slice(0, 80) : [];
  if (els.length < 3) return '';
  voiceMcp.els = els;
  voiceMcp.byList = true;
  return `[ekran] Öndeki pencere: ${JSON.stringify(String(r.title || '').slice(0, 120))}\n${els.map((e, i) => `${i + 1} ${e[0]} ${JSON.stringify(e[1])}`).join('\n')}\n[/ekran]\n`;
}
// ---- the light round the screen and Ada's own pointer
let aura = null;
let auraRest = null;
function theAura() {
  if (!aura) {
    aura = new Aura({
      home: () => (win && !win.isDestroyed() ? screen.getDisplayMatching(win.getBounds()) : screen.getPrimaryDisplay()),
      opts: () => { const c = config.get(); return { edge: c.voiceAura !== false, cursor: c.voiceCursor !== false, still: c.motion === false, home: c.position === 'left' ? 12 : c.position === 'right' ? 88 : 50 }; },
      onShow: () => { try { if (win && !win.isDestroyed() && win.isVisible()) win.moveTop(); } catch { /* closing */ } },
    });
  }
  return aura;
}
const LIGHTS = ['off', 'speech', 'think', 'work', 'done', 'error'];
ipcMain.on('voice:light', (e, m) => {
  if (!win || e.sender !== win.webContents || !m || !LIGHTS.includes(m.mode)) return;
  // not over a game or a film
  if (m.mode === 'speech' && !(calls && calls.on)) duckDown(); else { clearTimeout(duck.off); duck.off = setTimeout(duckUp, 500); }
  const away = fullscreenHidden && config.get().hideFullscreen;
  theAura().light(away ? 'off' : m.mode, Number.isFinite(m.level) ? Math.max(0, Math.min(1, m.level)) : undefined);
});
function restSoon(ms) {
  clearTimeout(auraRest);
  auraRest = setTimeout(() => {
    if (!aura || (voiceMcp && voiceMcp.active)) return;
    aura.rest();
    if (!voiceOnNow) setTimeout(() => { if (!voiceOnNow && !(voiceMcp && voiceMcp.active)) aura.close(); }, 1500);
  }, ms);
}
// Every use of the mouse and keyboard goes through here: Ada's pointer glides there first, then the real
// one does the click in a blink and goes back to where you had it (ghost).
async function handDo(cmd, byClaude) {
  if (!voiceScreen) voiceScreen = new PsAsk('screen.ps1');
  const ask = (c) => voiceScreen.ask(c, 40000);
  if (cmd.c === 'look') return aura ? aura.shielded(() => ask(cmd)) : ask(cmd);
  if (config.get().voiceCursor === false) return ask(cmd);
  const a = theAura();
  const { label, ...real } = cmd;
  if (label) a.label(label);
  const go = { ...real, ghost: true };
  const still = () => { if (byClaude && !(voiceMcp && voiceMcp.active)) throw new Error('Asistan durduruldu'); };
  try {
    if (cmd.c === 'click') { await a.move(cmd.x, cmd.y); still(); a.press(cmd.count); return await ask(go); }
    if (cmd.c === 'scroll') { await a.move(cmd.x, cmd.y); still(); a.scroll(cmd.n > 0); return await ask(go); }
    if (cmd.c === 'drag') { await a.move(cmd.x, cmd.y); still(); a.press(1); const [r] = await Promise.all([ask(go), a.move(cmd.x2, cmd.y2)]); return r; }
    if (cmd.c === 'type' || byClaude) a.type();
    return await ask(real);
  } finally { restSoon(1400); }
}
async function screenDo(cmd) {
  voiceActing = true;
  setPointer(false);
  try {
    const r = await handDo(cmd);
    if (r.ok) return r;
    throw new Error(r.error === 'password' ? 'Bu bir şifre alanı, onu sen yaz' : /blocked/.test(r.error) ? 'Windows bu pencereye izin vermiyor' : 'Olmadı');
  } finally { voiceActing = false; }
}
function startLive() {
  stopLive();
  const key = voice.key('live');
  if (!key) return;
  const l = new LiveStt(key, { url: process.env.ADA_LIVE_URL || undefined });
  voiceLive = l;
  l.on('text', (t) => { if (voiceLive === l) {
      // a complete, harmless command: the island acts on it now, not after the pause
      if (noisy()) t = fromName(t) || t;
      const now = !voiceConfirm && !server.riskNow() && voiceIntents.instant(voiceIntents.addressed(t).rest, { apps: apps.list.map((a) => a.name) });
      send('island:voice', { hearing: t, now });
    } });
  l.on('state', (s) => { if (voiceLive === l && s.error) send('island:toast', { kind: 'error', text: s.error }); });
  l.start();
}
function stopLive() { if (voiceLive) voiceLive.stop(); voiceLive = null; }

async function voiceWinDo(cmd) {
  if (!voiceWin) voiceWin = new PsAsk('window.ps1');
  const j = await voiceWin.ask(cmd, 6000);
  if (!j.ok) throw new Error(j.error === 'none' || j.error === 'gone' ? 'Öndeki pencereyi bulamadım' : 'Pencere komutu çalışmadı');
  return j;
}

// While Claude uses the screen the island is left out of its pictures (you still see it), and lets
// Claude's clicks through to the program underneath.
let voiceActing = false;
function screenWork(on) {
  if (voiceMcp) voiceMcp.active = on;
  if (!on) { voiceActing = false; restSoon(900); }
  try { win.setContentProtection(!!on); } catch { /* not on this OS */ }
}

// all: with everything the user has connected to Claude Code (slower)
function voiceOpts(mcp, all) {
  const c = config.get();
  const risk = !!(c.voiceAuto && c.voiceRisk);
  const light = c.voiceLight !== false && !all ? lightConfig({ risk, ask: !c.voiceAuto }) : '';
  return { cwd: app.getPath('documents'), model: c.voiceModel === 'auto' ? 'haiku' : c.voiceModel || '', auto: !!c.voiceAuto, mcp, risk: risk ? riskConfig() : '', light };
}

// The hook that asks before steps that can't be taken back, only for the assistant's own Claude.
function lightConfig(o) {
  const f = path.join(app.getPath('userData'), 'voice-light.json');
  fs.writeFileSync(f, JSON.stringify(hooks.lightSettings(PORT, o)), { mode: 0o600 });
  return f;
}
function riskConfig() {
  const f = path.join(app.getPath('userData'), 'voice-settings.json');
  fs.writeFileSync(f, JSON.stringify(hooks.riskSettings(PORT)));
  return f;
}

// Claude's access to the screen: returns the path of the --mcp-config file.
async function screenConfig() {
  if (!voiceMcp) {
    const m = new ScreenMcp({
      run: (cmd) => handDo(cmd, true),
      list: () => screenItems(),
      openApp: async (name) => {
        await apps.load();
        const hit = voiceIntents.findApp(name, apps.list.map((a) => a.name));
        if (!hit || hit.do !== 'launch') return null;
        return apps.launch(hit.name, shell) ? hit.name : null;
      },
      openUrl: (u) => shell.openExternal(u),
      front: async () => { const w = await voiceWinDo({ c: 'get' }).catch(() => null); return w ? `${w.hwnd} ${w.title}` : ''; },
      pick: (items, name) => bestItem(items, voiceIntents.targetForms(name)),
      risky: (name) => !!wordRisk(name),
      onStep: (now) => { send('island:voice', { live: { now } }); if (config.get().voiceCursor !== false) theAura().label(now); },
      onAct: (on) => { voiceActing = on; if (on) setPointer(false); },
      onTrail: (x) => { voiceTrail.push(x); },
      talk: async (a) => {
        const r = await calls.plan({ who: String(a.who || '').trim(), goal: String(a.goal || '').trim() }, '');
        note({ ...r, text: 'Benim yerime konuş' });
        // ready before the call rings: the window, the voice and the microphone
        if (r.started) await Promise.race([calls.going, new Promise((ok) => setTimeout(ok, 12000))]);
        return r;
      },
      guard: (tool, input, onClose) => server.guard(voice.proc ? voice.proc.id : 'asistan', tool, input, onClose),
    });
    await m.start();
    voiceMcp = m;
  }
  const f = path.join(app.getPath('userData'), 'voice-mcp.json');
  fs.writeFileSync(f, JSON.stringify(voiceMcp.config()), { mode: 0o600 });
  return f;
}

const POWER = {
  lock: { say: 'Kilitlendi', cmd: ['rundll32.exe', ['user32.dll,LockWorkStation']] },
  sleep: { ask: 'Bilgisayar uykuya geçsin mi?', say: 'Uykuya geçiyor', cmd: ['rundll32.exe', ['powrprof.dll,SetSuspendState', '0,1,0']] },
  shutdown: { ask: 'Bilgisayar kapansın mı? Kaydetmediklerin kaybolabilir.', say: 'Bilgisayar 20 saniye sonra kapanıyor · durdurmak için “iptal” de', cmd: ['shutdown.exe', ['/s', '/t', '20']], delay: 20000 },
  restart: { ask: 'Bilgisayar yeniden başlasın mı? Kaydetmediklerin kaybolabilir.', say: 'Bilgisayar 20 saniye sonra yeniden başlıyor · durdurmak için “iptal” de', cmd: ['shutdown.exe', ['/r', '/t', '20']], delay: 20000 },
};
let shutdownUntil = 0;
function runPower(p) {
  if (process.platform !== 'win32') throw new Error('Bu komut sadece Windows\'ta çalışır');
  require('child_process').execFile(p.cmd[0], p.cmd[1], { windowsHide: true }, () => {});
  if (p.delay) shutdownUntil = Date.now() + p.delay;
  return { say: p.say, card: !!p.delay };
}

// The element whose name fits best what was said: exact, then beginning, then a whole word inside.
function bestItem(items, names) {
  const fold = voiceIntents.fold;
  const plain = (s) => fold(s).replace(/[^a-z0-9ğ]+/g, ' ').trim();
  let best = null;
  for (const [ni, n] of names.entries()) {
    const want = plain(n);
    if (!want) continue;
    for (const e of items) {
      const have = plain(e[1]);
      let s = have === want ? 100 : have.startsWith(want + ' ') ? 80 : want.length >= 3 && ` ${have} `.includes(` ${want} `) ? 60 : want.length >= 4 && have.startsWith(want) ? 50 : 0;
      if (!s) continue;
      s -= ni * 6 + Math.min(20, (have.length - want.length) / 4) + (e[0] === 'Button' || e[0] === 'Hyperlink' || e[0] === 'MenuItem' || e[0] === 'TabItem' ? 0 : 4);
      if (!best || s > best.s) best = { s, e };
    }
  }
  return best && best.s > 25 ? best.e : null;
}

// The windows that belong to an app: by its program, or a title that ends in its name ("… - Google Chrome").
// A page or a song that only mentions the name is not enough.
function appWindows(items, name, names) {
  const f = voiceIntents.fold;
  const full = f(name);
  const words = [...new Set([...names.map(f), ...full.split(' ')])].filter((w) => w.length >= 4 && !/^(?:google|microsoft|visual|studio|windows|desktop)$/.test(w)).map((w) => w.replace(/ /g, ''));
  return items.filter(([, proc, title]) => {
    const p = f(proc);
    const t = f(title);
    return p === full.replace(/ /g, '') || words.some((w) => p === w || p.startsWith(w + '.')) || (p !== 'explorer' && t === full) || t.endsWith(`- ${full}`);
  });
}

// ---- what it keeps in mind while the assistant is on
let times = null;
let fixes = null;
let habits = null;
const undo = new plus.Undo();
let lastPlan = null;        // for "aynısını yap": { plan } or { claude: text }
let lastApp = '';           // for "onu kapat"
let lastHeard = { text: '', at: 0 };
let hearTook = { at: 0, ms: 0 };
const note = (x) => send('island:voice', { note: x });

let texter = null;
const textClaude = () => { if (!texter) texter = new TextClaude(); return texter; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The selected text of the program in front, through the clipboard, which gets its old content back.
function keepClipboard() {
  const f = clipboard.availableFormats();
  const was = {};
  try {
    if (f.some((x) => /^text\/plain/.test(x))) was.text = clipboard.readText();
    if (f.includes('text/html')) was.html = clipboard.readHTML();
    if (f.includes('text/rtf')) was.rtf = clipboard.readRTF();
    if (f.some((x) => /^image\//.test(x))) was.image = clipboard.readImage();
  } catch { /* something unusual: left as it is */ }
  return () => { if (Object.keys(was).length) clipboard.write(was); else clipboard.clear(); if (clip) clip.last = was.text || ''; };
}
async function selectedText() {
  const w = await voiceWinDo({ c: 'get' });
  const all = await voiceWinDo({ c: 'windows' }).catch(() => ({ items: [] }));
  const proc = ((all.items || []).find((x) => x[0] === w.hwnd) || [])[1] || '';
  if (plus.TERMINALS.test(proc)) throw new Error('Terminalde seçili metinle çalışamıyorum');
  const back = keepClipboard();
  clipboard.clear();
  await screenDo({ c: 'keys', keys: 'ctrl+c' });
  let text = '';
  for (let i = 0; i < 16 && !text; i++) { await sleep(50); text = clipboard.readText(); }
  if (clip) clip.last = text;
  if (!text.trim()) { back(); return null; }
  return { text, hwnd: w.hwnd, back };
}
async function doTextJob(job) {
  const sel = await selectedText();
  if (!sel) throw new Error('Önce metni seç, sonra söyle');
  try {
    if (sel.text.length > 20000) throw new Error('Seçili metin çok uzun');
    const out = await textClaude().ask(plus.textPrompt(job, sel.text));
    if (!out) throw new Error('Claude boş cevap verdi');
    if (job.show) return { say: out.replace(/\s+/g, ' '), card: true, speak: true };
    if (clip) clip.items = [{ text: out, at: Date.now() }, ...clip.items].slice(0, 20);
    const now = await voiceWinDo({ c: 'get' }).catch(() => ({}));
    if (now.hwnd !== sel.hwnd) { sel.back = () => {}; clipboard.writeText(out); if (clip) clip.last = out; return { say: 'Pencere değişti, sonucu panoya koydum', card: true }; }
    clipboard.writeText(out);
    if (clip) clip.last = out;
    await screenDo({ c: 'keys', keys: 'ctrl+v' });
    await sleep(400);
    undo.push('Eski metin geri geldi', () => screenDo({ c: 'keys', keys: 'ctrl+z' }));
    return { say: job.say };
  } finally { sel.back(); }
}

// "derse başlıyorum": the user's own list, a pomodoro, and quiet from Ada
async function study(on) {
  const c = config.get();
  if (!on) {
    if (c.studyWas) config.set({ notifications: c.studyWas.notifications !== false, studyWas: null });
    if (pomo && pomo.phase !== 'idle') pomo.stop();
    return { say: 'Ders modu kapandı, eline sağlık' };
  }
  if (!c.studyWas) config.set({ studyWas: { notifications: c.notifications !== false, at: Date.now() }, notifications: false });
  const bad = [];
  const ctx = { apps: apps.list.map((a) => a.name) };
  for (const line of String(c.studyItems || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 12)) {
    try {
      if (/^https:\/\//i.test(line)) await shell.openExternal(line);
      else if (/^[a-z]:[\\/]/i.test(line)) { if (await shell.openPath(path.normalize(line))) throw new Error('yok'); } else {
        const p = voiceIntents.plan(line, ctx);
        if (!p || p.some((a) => ['study', 'power', 'again'].includes(a.do))) throw new Error('anlaşılmadı');
        for (const a of p) await VOICE_DO[a.do](a);
      }
    } catch { bad.push(line); }
  }
  if (pomo.phase === 'idle' || pomo.paused) pomo.toggle();
  return bad.length ? { ok: false, card: true, say: `Ders modu açıldı ama şunlar açılamadı: ${bad.join(', ')}` } : { say: 'Ders modu açık · pomodoro başladı' };
}

// ---- the board
let boardJob = null;
async function explain(what, out) {
  const s = await textClaude().ask(plus.textPrompt({ ask: `${what} Türkçe, en fazla üç kısa cümleyle sebebi ve ilk denenecek çözümü yaz.` }, out)).catch(() => '');
  return s.replace(/\s+/g, ' ') || String(out).split('\n')[0].slice(0, 200);
}
async function boardDo(cmd) {
  if (cmd === 'explain') {
    const lines = serial.lines.slice(-80).map((l) => l.text).join('\n');
    if (!lines.trim()) throw new Error('Seri portta okunacak bir şey yok · önce portu aç');
    return { say: await explain('Bir mikrodenetleyicinin seri port çıktısı. Hata varsa açıkla, yoksa ne yaptığını söyle.', lines), card: true };
  }
  if (boardJob) throw new Error('Kart işi zaten sürüyor');
  const dir = config.get().boardDir;
  if (!dir) { openSettings('sesli'); throw new Error('Önce Ayarlar\'dan kart projesinin klasörünü seç'); }
  const p = board.detect(dir);
  if (!p) throw new Error('Bu klasörde PlatformIO ya da Arduino projesi yok');
  const upload = cmd === 'upload';
  const ports = upload ? await serial.list().catch(() => []) : [];
  const nameOf = (x) => String((x && (x.port || x.name || x)) || '');
  const usb = ports.filter((x) => /CP210|CH34|CH910|FTDI|USB|Arduino|ESP|Silicon/i.test(JSON.stringify(x)));
  const port = nameOf(ports.find((x) => nameOf(x) === serial.port) || usb[0] || (ports.length === 1 ? ports[0] : ''));
  const job = board.command(p, dir, { upload, port, fqbn: config.get().boardFqbn });
  const wasOpen = serial.status === 'open' || serial.status === 'opening';
  if (upload && wasOpen) serial.close();   // the port can only be used by one program
  boardJob = board.run(job, { cwd: dir });
  boardJob.done.then(async (r) => {
    boardJob = null;
    if (!r.ok) { note({ ok: false, card: true, text: upload ? 'Karta yükleme' : 'Derleme', say: await explain('Bir mikrodenetleyici projesinin derleme ya da yükleme çıktısı.', board.trouble(r.out)) }); return; }
    if (!upload) { note({ say: 'Derleme tamam' }); return; }
    note({ say: `Karta yüklendi${port ? ` · ${port}` : ''}` });
    if (!port) return;
    // look at what it says for a few seconds: does it crash at start?
    const from = serial.seq;
    await sleep(700);
    serial.open(port, p.baud);
    await sleep(8000);
    const got = serial.lines.filter((l) => l.id > from).map((l) => l.text).join('\n');
    if (board.CRASH.test(got)) note({ ok: false, card: true, text: 'Kart açılırken çöküyor', say: await explain('Bir mikrodenetleyicinin açılıştaki seri port çıktısı; program çöküyor.', got.slice(-5000)) });
  }).catch((e) => { boardJob = null; note({ ok: false, card: true, say: e.message }); });
  return { say: upload ? 'Derleyip yüklüyorum, bitince söylerim' : 'Derliyorum, bitince söylerim' };
}

// ---- Claude Code in a project of the user's, in the background; its session shows on the island as usual
const coders = new Map();
function projects() {
  return String(config.get().voiceProjects || '').split(/\r?\n/).map((l) => /^\s*(.+?)\s*=\s*(.+?)\s*$/.exec(l)).filter(Boolean).map((m) => ({ name: m[1], dir: path.normalize(m[2].replace(/^"|"$/g, '')) }));
}
function projectDo({ name, text, stop }) {
  if (stop) {
    const on = [...coders.values()].filter((v) => v.proc && v.proc.turn);
    for (const v of on) v.cancel();
    return { say: on.length ? 'Projedeki iş durduruldu' : 'Projede çalışan bir iş yok' };
  }
  const list = projects();
  if (!list.length) { openSettings('sesli'); throw new Error('Önce Ayarlar\'a projenin klasörünü ekle'); }
  const want = voiceIntents.fold(name);
  const hit = want ? list.find((x) => voiceIntents.fold(x.name) === want) || list.find((x) => voiceIntents.fold(x.name).includes(want)) : list[0];
  if (!hit) throw new Error(`“${name}” adında bir proje yok · Ayarlar'dan ekleyebilirsin`);
  let isDir = false;
  try { isDir = fs.statSync(hit.dir).isDirectory(); } catch { /* gone */ }
  if (!isDir) throw new Error(`${hit.name} klasörü bulunamadı`);
  let v = coders.get(hit.dir);
  if (!v) { v = new Voice(app.getPath('userData'), voiceVault, {}); coders.set(hit.dir, v); }
  if (v.proc && v.proc.turn) throw new Error(`${hit.name} projesinde hâlâ önceki iş sürüyor`);
  clearTimeout(v.bye);
  const c = config.get();
  v.ask(text, { cwd: hit.dir, model: ['opus', 'sonnet'].includes(c.voiceModel) ? c.voiceModel : 'sonnet', auto: !!c.voiceAuto, mcp: '', risk: '', effort: 'medium', coding: true }, '', 45 * 60 * 1000)
    .then((r) => { if (r.cancelled) return; note({ text: hit.name, say: r.say, card: true, speak: true }); phoneTell('', `${hit.name} bitti`, r.say, 'proje'); })
    .catch((e) => { note({ ok: false, card: true, text: hit.name, say: e.message }); phoneTell('', `${hit.name}: olmadı`, e.message, 'proje'); })
    .finally(() => { v.bye = setTimeout(() => v.close(), 10 * 60 * 1000); });
  return { say: `${hit.name} projesinde başladım, bitince söylerim` };
}

const daySay = () => plus.dayText({ ...schedule.get(), events: (calendar && calendar.state.events) || [], timers: timers.list(), weather: weather && weather.state });

/** one command, remembered for "geri al" and "aynısını yap" */
async function doOne(a, device) {
  if (a.do === 'volume' || a.do === 'mute') duckUp();   // the change is meant for the real volume
  const vol = { ...sysVol.state };
  const r = await VOICE_DO[a.do](a, device);
  if (r.miss || r.confirm) return r;
  if (a.do === 'volume' && vol.available) undo.push(`Ses %${vol.vol}`, () => { sysVol.set(vol.vol); if (vol.muted && !sysVol.state.muted) sysVol.toggleMute(); });
  if (a.do === 'mute' && !!vol.muted !== !!sysVol.state.muted) undo.push(vol.muted ? 'Ses kapandı' : 'Ses açıldı', () => sysVol.toggleMute());
  if (a.do === 'launch') { lastApp = a.name; undo.push(`${a.name} kapanıyor`, () => VOICE_DO.quit({ name: a.name, names: [a.name] })); }
  if (a.do === 'quit') { lastApp = a.name; undo.push(`${a.name} açılıyor`, () => VOICE_DO.launch({ name: a.name })); }
  if (a.do === 'switch' && a.app) lastApp = a.app;
  if (a.do === 'theme') undo.push('Eski görünüm', () => VOICE_DO.theme({ dark: !a.dark }));
  return r;
}

// ---- dictation: what is said goes where the cursor is, until "dikteyi bitir"
let dict = null;            // { d: Dictation, timer }
const DICT_QUIET = 90 * 1000;
function dictStop(say) {
  if (!dict) return;
  clearTimeout(dict.timer);
  dict = null;
  send('island:voice', { dict: false });
  if (say) note({ say });
}
function dictWait() { clearTimeout(dict.timer); dict.timer = setTimeout(() => dictStop('Bir süredir ses yok, dikteyi kapattım'), DICT_QUIET); }
async function dictate(said, soon) {
  if (soon && !dictation.isOff(said)) return { text: said, wait: true };
  const x = dict.d.take(said);
  if (x && x.off) { const n = dict.d.n; dictStop(); return { text: said, say: n ? `Dikte bitti · ${n} kelime` : 'Dikte kapandı' }; }
  dictWait();
  if (!x) return { text: said, typed: true };
  try {
    if (x.keys) for (let i = 0; i < x.times; i++) await screenDo({ c: 'keys', keys: x.keys });
    else await screenDo({ c: 'type', text: x.type });
  } catch (e) { dictStop(); throw e; }     // a password box, a window that takes no typing
  return { text: said, typed: true, did: 'yazıldı' };
}

// "… bir mail yaz": Claude writes it, Ada puts it where the cursor is
async function doDraft({ ask, here }) {
  const w = await voiceWinDo({ c: 'get' });
  // without "buraya" only into a box that is being written in; otherwise Claude does the whole job
  if (!here) { const f = await writingFocused(); if (!f) return { miss: true }; }
  const out = await textClaude().ask(dictation.draftPrompt(ask, firstName()), 60000);
  if (!out) throw new Error('Claude boş cevap verdi');
  if (clip) clip.items = [{ text: out, at: Date.now() }, ...clip.items].slice(0, 20);
  const now = await voiceWinDo({ c: 'get' }).catch(() => ({}));
  const put = () => { clipboard.writeText(out); if (clip) clip.last = out; };
  if (now.hwnd !== w.hwnd) { put(); return { say: 'Pencere değişti, taslağı panoya koydum', card: true }; }
  const back = keepClipboard();
  try { put(); await screenDo({ c: 'keys', keys: 'ctrl+v' }); await sleep(400); } finally { back(); }
  undo.push('Taslak silindi', () => screenDo({ c: 'keys', keys: 'ctrl+z' }));
  return { say: 'Taslak hazır · göndermeden önce oku' };
}
async function writingFocused() {
  if (!voiceScreen) voiceScreen = new PsAsk('screen.ps1');
  const r = await voiceScreen.ask({ c: 'focus' }, 3000).catch(() => null);
  return !!(r && r.ok && r.edit);
}

// ---- music steps back while you talk, and comes back after
const duck = { was: null, to: 0, off: null, cap: null, vain: 0, rest: 0 };
function duckDown() {
  clearTimeout(duck.off);
  if (duck.was !== null || Date.now() < duck.rest || config.get().voiceDuck === false || !sysVol || !sysVol.state.available || sysVol.state.muted) return;
  const m = media && media.active();
  if (!(musicPlaying() || (m && m.status === 'playing')) || sysVol.state.vol < 8) return;
  duck.was = sysVol.state.vol;
  duck.to = Math.max(4, Math.round(duck.was * 0.35));
  sysVol.set(duck.to);
  duck.cap = setTimeout(duckUp, 12000);
}
function duckUp() {
  clearTimeout(duck.off);
  clearTimeout(duck.cap);
  if (duck.was === null) return;
  // turned by hand meanwhile: that stays
  if (Math.abs(sysVol.state.vol - duck.to) <= 1) sysVol.set(duck.was);
  duck.was = null;
}
// the song's own words set it off twice in a row: leave the music alone for a while
function duckSaw(useful) {
  if (useful) { duck.vain = 0; return; }
  if (duck.was !== null && ++duck.vain >= 2) { duck.vain = 0; duck.rest = Date.now() + 5 * 60000; duckUp(); }
}

// ---- when Ada should not listen
// Another program holds the microphone (WhatsApp, Discord, a page): the user is talking to somebody there.
const CALLERS = /whatsapp|webview|discord|zoom|teams|skype|telegram|slack|webex|signal|facetime|messenger|instagram|chrome|edge|brave|firefox|opera|vivaldi|claude/i;
const inCall = () => privacyState.mic.some((n) => CALLERS.test(n));
// Something is playing: words in the room are probably the song's. Only a sentence with "Ada" counts then.
const noisy = () => { const m = media && media.active(); return musicPlaying() || !!(m && m.status === 'playing'); };
let around = '';
function lookAround() {
  const s = { away: inCall() && !(calls && calls.on), music: noisy() };
  if (JSON.stringify(s) === around) return;
  around = JSON.stringify(s);
  send('island:voice', { around: s });
}
setInterval(() => { if (voiceOnNow) lookAround(); }, 700);
/** the part from the last "Ada" on, '' without one */
function fromName(said) { const m = [...String(said).matchAll(/(?:^|[\s,.!?])(ada)(?=[\s,.!?]|$)/giu)].pop(); return m ? said.slice(m.index).replace(/^[\s,.!?]+/, '') : ''; }

// music stops for a call and goes on afterwards
let hushed = false;
async function hushMusic(on) {
  if (on ? hushed || !noisy() : !hushed) return;
  hushed = on;
  if (!on && noisy()) return;
  await transport('toggle').catch(() => {});
}
/** scripts/mic.ps1: which microphone is Windows' default */
function micDo(args) {
  if (process.platform !== 'win32') return Promise.resolve({ ok: false, error: 'windows değil' });
  return new Promise((resolve) => {
    require('child_process').execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(scriptsDir(), 'mic.ps1'), ...args], { windowsHide: true, timeout: 15000 }, (e, out) => {
      try { resolve(JSON.parse(String(out).trim().split('\n').pop())); } catch { resolve({ ok: false, error: e ? e.message : 'cevap yok' }); }
    });
  });
}

let voiceConfirm = null;    // { run } waiting for "Evet"
const askFirst = (question, run) => { voiceConfirm = { run }; return { confirm: question }; };
const mustOk = (r) => { if (r && r.ok === false) throw new Error(r.error); };

// One action from voice-intents.js -> { say, speak?, confirm? }; throws with a message to show.
const VOICE_DO = {
  volume: ({ to, by }) => {
    if (!sysVol.state.available) throw new Error('Bilgisayar sesine ulaşamadım');
    if (sysVol.state.muted && (to > 0 || by > 0)) sysVol.toggleMute();
    if (to != null) sysVol.set(to); else sysVol.step(by);
    return { say: `Ses %${sysVol.state.vol}` };
  },
  mute: ({ on }) => {
    if (!sysVol.state.available) throw new Error('Bilgisayar sesine ulaşamadım');
    if (!!sysVol.state.muted !== on) sysVol.toggleMute();
    return { say: on ? 'Ses kapandı' : 'Ses açıldı' };
  },
  media: async ({ cmd }) => {
    if (cmd === 'next' || cmd === 'prev') { mustOk(await transport(cmd)); return { say: cmd === 'next' ? 'Sonraki şarkı' : 'Önceki şarkı' }; }
    const sp = musicPlaying();
    const m = media && media.active();
    const playing = sp || !!(m && m.status === 'playing');
    if (playing === (cmd === 'play')) return { say: playing ? 'Zaten çalıyor' : 'Zaten duruyor' };
    mustOk(await transport('toggle'));
    return { say: cmd === 'play' ? 'Çalıyor' : 'Duraklatıldı' };
  },
  song: async ({ q }) => {
    const m = music();
    if (!musicOn()) throw new Error('Şarkı çalmak için Ayarlar, Müzik bölümünden Spotify\'ı ya da YouTube Music\'i bağla');
    if (m === ytm && !ytm.key) { await shell.openExternal(`https://music.youtube.com/search?q=${encodeURIComponent(q)}`); return { say: 'Arama sayfasını açtım. Kendim çalmam için Ayarlar, Müzik\'ten arama anahtarını ekle.', card: true }; }
    const r = await m.search(q);
    const t = ((r && (r.tracks || r)) || [])[0];
    if (!t) throw new Error(`“${q}” bulunamadı`);
    mustOk(await musicDo('playTrack', { uri: t.uri, albumUri: t.albumUri || '' }));
    return { say: `${t.name}${t.artists ? ' · ' + t.artists : ''}` };
  },
  launch: ({ name }) => { if (!apps.launch(name, shell)) throw new Error(`${name} açılamadı`); return { say: `${name} açılıyor` }; },
  url: ({ url, name }) => { shell.openExternal(url); return { say: `${name} açılıyor` }; },
  dictate: async () => {
    if (!voiceOnNow) throw new Error('Dikte için bilgisayarda dinleme açık olmalı');
    if (voice.proc && voice.proc.turn) throw new Error('Claude işini bitirsin, sonra başlayalım');
    await voiceWinDo({ c: 'get' });
    dictStop();
    dict = { d: new dictation.Dictation(), timer: null };
    dictWait();
    send('island:voice', { dict: true });
    return { say: 'Yazıyorum · bitince “dikteyi bitir” de' };
  },
  call: async ({ who, goal, open, practice, files }, device) => { if (device) throw new Error('Bunu bilgisayarın başındayken söyle'); if (files) { await calls.openFolder(); return { say: 'Görüşme kayıtları açılıyor' }; } if (open) { calls.open(); return { say: 'Görüşmeler açık' }; } return calls.plan({ who, goal, practice }, lastHeard.text); },
  draft: (a) => doDraft(a),
  help: async () => {
    const [w, all] = await Promise.all([voiceWinDo({ c: 'get' }), voiceWinDo({ c: 'windows' })]).catch(() => [{}, {}]);
    const h = plus.helpFor(((all.items || []).find((x) => x[0] === w.hwnd) || [])[1]);
    return { say: h.title, list: h.list, card: true };
  },
  day: () => ({ say: daySay(), card: true, speak: true }),
  study: ({ on }) => study(on),
  text: ({ job }) => doTextJob(job),
  board: ({ cmd }) => boardDo(cmd),
  project: (a) => projectDo(a),
  inpage: async ({ q }) => { await screenDo({ c: 'keys', keys: 'ctrl+f' }); await sleep(250); await screenDo({ c: 'type', text: q }); return { say: `Sayfada: ${q}` }; },
  theme: ({ dark }) => {
    if (process.platform !== 'win32') throw new Error('Bu komut sadece Windows\'ta çalışır');
    for (const k of ['AppsUseLightTheme', 'SystemUsesLightTheme']) require('child_process').execFile('reg.exe', ['add', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize', '/v', k, '/t', 'REG_DWORD', '/d', dark ? '0' : '1', '/f'], { windowsHide: true }, () => {});
    return { say: dark ? 'Karanlık mod' : 'Aydınlık mod' };
  },
  that: async ({ cmd }) => {
    if (!lastApp) throw new Error('Hangisini kastettiğini bilmiyorum, adını söyle');
    return cmd === 'quit' ? doOne({ do: 'quit', name: lastApp, names: [lastApp] }) : doOne({ do: 'launch', name: lastApp });
  },
  undo: async () => {
    const x = undo.take();
    if (x) { await x.run(); return { say: `Geri alındı · ${x.say}` }; }
    await screenDo({ c: 'keys', keys: 'ctrl+z' });
    return { say: 'Geri alındı' };
  },
  again: async (a, device) => {
    if (!lastPlan) throw new Error('Tekrarlayacak bir şey yok');
    if (lastPlan.claude) return { claude: lastPlan.claude };
    const said = [];
    for (const x of lastPlan.plan) { const r = await doOne(x, device); if (r.confirm || r.miss) return r; said.push(r.say); }
    return { say: said.join(' · ') };
  },
  folder: async ({ which, say }) => {
    if (which === 'trash') { require('child_process').execFile('explorer.exe', ['shell:RecycleBinFolder'], () => {}); return { say }; } const e = await shell.openPath(app.getPath(which)); if (e) throw new Error('Klasör açılamadı'); return { say }; },
  page: ({ page, say }) => { shell.openExternal(`ms-settings:${page}`); return { say }; },
  find: ({ q }) => { shell.openExternal(`search-ms:displayname=${encodeURIComponent(q)}&query=${encodeURIComponent(q)}&crumb=location:${encodeURIComponent(app.getPath('home'))}`); return { say: `Dosyalarda aranıyor: ${q}` }; },
  bright: async ({ to, by }, _d, quiet) => {
    if (!voiceWin) voiceWin = new PsAsk('window.ps1');
    const r = await voiceWin.ask({ c: 'bright', ...(to != null ? { to } : { by }) }, 6000);
    if (!r.ok) throw new Error('Bu ekranın parlaklığı buradan değişmiyor');
    if (!quiet && Number.isFinite(r.was)) undo.push(`Parlaklık %${r.was}`, () => VOICE_DO.bright({ to: r.was }, '', true));
    return { say: `Parlaklık %${r.v}` };
  },
  quit: async ({ name, names }) => {
    const r = await voiceWinDo({ c: 'windows' });
    const hits = appWindows(r.items || [], name, names);
    if (!hits.length) return { say: `${name} zaten açık değil` };
    const run = async () => { for (const x of hits) await voiceWinDo({ c: 'close', hwnd: x[0] }); return { say: `${name} kapanıyor` }; };
    return config.get().voiceAuto ? run() : askFirst(`${name} kapansın mı?`, run);
  },
  web: ({ q }) => { CALLS.palette.web(q); return { say: `Aranıyor: ${q}` }; },
  note: ({ text }) => { CALLS.palette.note(text); return { say: 'Nota eklendi' }; },
  timer: ({ timer }, from) => {
    const made = timers.add({ ...timer, phone: from });
    if (made && made.id) undo.push('Sayaç silindi', () => timers.remove(made.id));
    const T = require('./renderer/timeparse');
    return { say: timer.kind === 'alarm' ? `Alarm kuruldu · ${new Date(timer.at).toTimeString().slice(0, 5)}${new Date(timer.at).getDate() !== new Date().getDate() ? ' (yarın)' : ''}${timer.label ? ` · ${timer.label}` : ''}` : `${T.human(timer.ms)} sayaç başladı${timer.label ? ` · ${timer.label}` : ''}` };
  },
  pomodoro: ({ cmd }) => {
    if (cmd === 'stop') { pomo.stop(); return { say: 'Pomodoro bitti' }; }
    const running = pomo.phase !== 'idle' && !pomo.paused;
    if (cmd === 'pause') { if (running) pomo.toggle(); return { say: running ? 'Pomodoro duraklatıldı' : 'Pomodoro çalışmıyor' }; }
    if (!running) pomo.toggle();
    return { say: 'Pomodoro başladı' };
  },
  keys: async ({ keys, say }) => { await screenDo({ c: 'keys', keys }); return { say }; },
  type: async ({ text }) => { await screenDo({ c: 'type', text }); return { say: 'Yazıldı' }; },
  press: async ({ names, name, button, count }) => {
    // the list that was read while you were still speaking, if it is fresh
    const pre = screenPre && Date.now() - screenPre.at < 1500 ? await screenPre.list : null;
    let e = pre && pre.ok ? bestItem(pre.items || [], names) : null;
    if (!e) { const r = await screenItems(); e = r.ok ? bestItem(r.items || [], names) : null; }
    if (!e) return { miss: true };   // not in the list: Claude looks for it with its own eyes
    await screenDo({ c: 'click', x: Math.round(e[2] + e[4] / 2), y: Math.round(e[3] + e[5] / 2), button, count, label: String(e[1] || name) });
    return { say: `Tıklandı · ${String(e[1] || name).slice(0, 40)}` };
  },
  switch: async ({ names, app: name }) => {
    const r = await voiceWinDo({ c: 'windows' });
    const words = names.map((n) => voiceIntents.fold(n)).filter((n) => n.length >= 2);
    const hit = words.map((w) => (r.items || []).find((x) => voiceIntents.fold(x[1]).includes(w.replace(/ /g, '')) || voiceIntents.fold(x[2]).includes(w))).find(Boolean);
    if (hit) { await voiceWinDo({ c: 'front', hwnd: hit[0] }); return { say: String(hit[2]).slice(0, 50) }; }
    if (name) return VOICE_DO.launch({ name });
    return { miss: true };
  },
  window: async ({ cmd }) => {
    if (cmd === 'desktop' || cmd === 'screenshot') { await voiceWinDo({ c: cmd }); return { say: cmd === 'desktop' ? 'Masaüstü' : 'Ekran görüntüsü alındı' }; }
    // the window that is in front now; a click on the island must not change which one is meant
    const w = await voiceWinDo({ c: 'get' });
    // closing only asks the program to close, so it can still offer to save
    if (cmd === 'close' && config.get().voiceAuto) { await voiceWinDo({ c: 'close', hwnd: w.hwnd }); return { say: 'Pencere kapanıyor' }; }
    if (cmd === 'close') return askFirst(`“${(w.title || 'Bu pencere').slice(0, 80)}” kapansın mı?`, async () => { await voiceWinDo({ c: 'close', hwnd: w.hwnd }); return { say: 'Pencere kapanıyor' }; });
    await voiceWinDo({ c: cmd, hwnd: w.hwnd });
    undo.push('Pencere eski hâlinde', () => voiceWinDo({ c: 'restore', hwnd: w.hwnd }));
    return { say: { minimize: 'Küçültüldü', maximize: 'Büyütüldü', left: 'Sola alındı', right: 'Sağa alındı' }[cmd] };
  },
  power: ({ cmd }) => { const p = POWER[cmd]; return p.ask && (!config.get().voiceAuto || config.get().voiceRisk) ? askFirst(p.ask, () => runPower(p)) : runPower(p); },
  ask: ({ what }) => {
    const now = new Date();
    if (what === 'time') return { say: `Saat ${now.toTimeString().slice(0, 5)}`, speak: true };
    if (what === 'date') return { say: `Bugün ${now.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', weekday: 'long' })}`, speak: true };
    if (what === 'weather') {
      const w = weather.state;
      if (!w || !w.now) throw new Error('Hava durumu için Ayarlar\'dan şehrini seç');
      return { say: `${w.now.text}, ${w.now.temp} derece, hissedilen ${w.now.feels}.`, speak: true };
    }
    const dow = ((now.getDay() + 6) % 7) + 1;
    const list = (schedule.get().classes || []).filter((c) => Number(c.day) === dow).sort((a, b) => String(a.start).localeCompare(String(b.start)));
    return { say: list.length ? `Bugün ${list.length} dersin var: ${list.map((c) => `${c.start} ${c.name}`).join(', ')}.` : 'Bugün ders görünmüyor.', speak: true };
  },
};

// what was heard last and what came of it, for Settings; kept in memory only
let voiceHeard = [];
const heard = (text, what) => { voiceHeard = [{ at: Date.now(), text: String(text).slice(0, 300), what: String(what || '').slice(0, 160) }, ...voiceHeard].slice(0, 15); };

let voiceOnNow = false;
let voiceEpoch = 0;         // raised when the assistant is turned off: what is on its way is dropped
let followUntil = 0;        // right after an answer the name is not needed
// The assistant hears everything said in the room. Quick commands are clear by themselves; what goes
// to Claude, and closing things, needs the name - or a talk that is going on.
// direct: said on purpose (a tap on the phone); open: the name is not needed, but chat is still left out
// device: the phone it came from
async function voiceHandle(said0, { busy, soon, direct, open, device } = {}) {
  if (dict && !device) return dictate(said0, soon);
  // a song or a film in the room: what doesn't call Ada by name is not for it
  if (!device && !direct && noisy() && !(calls && calls.brief) && !(busy && voiceIntents.isStop(said0))) {
    const mine = fromName(said0);
    if (!mine) return soon ? { text: said0, wait: true } : { text: said0, ignored: true };
    said0 = mine;
  }
  // about a call. While one is running nothing else counts: the microphone hears the other side too.
  if (calls && !device) {
    const w = (await calls.answer(said0, soon)) || calls.word(said0);
    if (w) return { text: said0, ...w };
    if (calls.on) return soon ? { text: said0, wait: true } : { text: said0, ignored: true };
  }
  const { named: byName, rest } = voiceIntents.addressed(said0);
  const named = byName || !!direct;
  let text = fixes.apply(rest || said0);
  const ctx = { apps: apps.list.map((a) => a.name) };
  // a step that can't be taken back is waiting. A lone "evet" in the room is not enough for it.
  const asked = server.riskNow();
  if (asked) {
    const yes = voiceIntents.yesNo(said0);
    if (soon) return { text, wait: true };
    if (yes === false && !voiceIntents.isStop(said0)) { server.decide(asked.id, 'deny'); return { text, say: 'Tamam, o adımı yapmıyorum' }; }
    if (yes && (named || /^onayl/.test(voiceIntents.fold(text)))) { server.decide(asked.id, 'allow'); return { text, say: 'Onaylandı' }; }
  }
  // the first short pause: only what is complete and harmless; everything else waits for the end
  if (soon) {
    const quick = voiceConfirm ? null : voiceIntents.plan(text, { apps: apps.list.map((a) => a.name) });
    // an order for Claude that already ends in its verb starts now too
    const order = !quick && !voiceConfirm && !asked && (named || open || !config.get().voiceName || Date.now() < followUntil) && voiceIntents.complete(text);
    if (!(busy && voiceIntents.isStop(said0)) && !voiceIntents.early(quick) && !order) return { text, wait: true };
    if (quick && quick.some((a) => a.do === 'quit') && !(named || open || !config.get().voiceName || Date.now() < followUntil)) return { text, wait: true };
  }
  if (voiceConfirm) {
    const yes = voiceIntents.yesNo(said0);
    if (yes !== null) { const c = voiceConfirm; voiceConfirm = null; return yes ? { text, ...(await c.run()) } : { text, say: 'Vazgeçtim' }; }
  }
  if (voiceIntents.isOff(said0)) return { text, off: true };
  if (voiceIntents.isStop(said0)) {
    if (Date.now() < shutdownUntil && process.platform === 'win32') {
      shutdownUntil = 0;
      require('child_process').execFile('shutdown.exe', ['/a'], { windowsHide: true }, () => {});
      return { text, stop: busy, say: 'Kapatma iptal edildi' };
    }
    if (busy) return { text, stop: true };
  }
  if (soon && (shortcuts.match(text) || Shortcuts.teach(text, ctx))) return { text, wait: true };
  if (voiceIntents.isRestart(said0)) { setTimeout(restartAda, 900); return { text, say: 'Yeniden başlıyorum' }; }
  const meant = plus.Fixes.teach(text);
  if (meant) {
    if (soon) return { text, wait: true };
    const heardAs = Date.now() - lastHeard.at < 90 * 1000 ? lastHeard.text : '';
    learned.undo();
    if (heardAs) fixes.learn(heardAs, meant);
    text = meant;                      // and do what was meant right away
  } else if (!soon || voiceIntents.plan(text, ctx)) lastHeard = { text, at: Date.now() };
  if (isWrong(text) && (grow.undo() || prefs.undo() || learned.undo())) return { text, say: 'Unuttum. Nasıl istediğini bir daha söyle.' };
  const lesson = Shortcuts.teach(text, ctx, named);
  if (lesson) {
    const k = shortcuts.save(lesson.name, lesson.steps);
    shortcutsChanged();
    return { text, say: `Öğrendim · “${k.name}” deyince: ${k.steps.join(', ')}`, card: true };
  }
  if (wantsReview(text)) { growNow(true); return { text, say: 'Son komutlarına bakıyorum, bitince söylerim' }; }
  if (wantsList(text)) { const l = grow.made(); const p = prefs.list(); return { text, card: true, say: l.length || p.length ? `${[l.length ? `${l.length} komutu hazır hale getirdim` : '', p.length ? `${p.length} isteğini aklımda tutuyorum` : ''].filter(Boolean).join(', ')}.` : 'Henüz yeni bir şey öğrenmedim. Biraz kullandıkça öğreneceğim.', list: [...l.slice(0, 6).map((x) => x.text), ...p.slice(0, 4).map((x) => (x.who ? `${x.who}: ${x.text}` : x.text))] }; }
  const wish = Prefs.teach(text);
  if (wish) {
    if (soon) return { text, wait: true };
    prefs.add(wish);
    return { text, card: true, say: wish.call ? `Tamam, ${wish.who ? `${wish.who} ile` : 'görüşmelerde'} böyle konuşacağım: ${wish.text}` : `Bunu hep hatırlayacağım: ${wish.text}` };
  }
  const gone = Shortcuts.forget(text);
  if (gone) { const ok = shortcuts.remove(gone); shortcutsChanged(); return { text, say: ok ? `“${gone}” silindi` : `“${gone}” adında bir kısayol yok` }; }
  const mine = named || open || !config.get().voiceName || Date.now() < followUntil;
  if (named && !rest) { followUntil = Date.now() + 30000; return { text, say: 'Efendim?', speak: true }; }
  voiceConfirm = null;
  const own = shortcuts.match(text);
  if (own) { diag('voice', 'kısayol'); return runShortcut(own, text, ctx, device); }
  const plan = voiceIntents.plan(text, ctx);
  if (!mine && (!plan || plan.some((a) => a.do === 'power' || a.do === 'quit' || (a.do === 'window' && a.cmd === 'close')))) return { text, unnamed: true };
  const toClaude = () => {
    if (named || Date.now() < followUntil) return { text, claude: true };
    const f = voiceIntents.forMe(text);
    return f === 'no' ? { text, ignored: true } : { text, claude: true, maybe: f === 'maybe' };
  };
  if (!plan) {
    const to = toClaude();
    // a sentence that became a ready command (voice-grow.js)
    const ready = to.claude && !busy ? grow.match(text) : null;
    if (ready) {
      try { diag('voice', 'kendi öğrendiği'); return await runShortcut({ name: '', steps: ready.steps }, text, ctx, device); } catch (e) { diag('voice', `olmadı: ${e.message}`); grow.undo(); }
    }
    // done the same way twice already: repeat it without waiting for Claude
    const steps = to.claude && !busy && config.get().voiceAuto && config.get().voiceScreen ? learned.ready(text) : null;
    if (steps) {
      try { await replay(steps); diag('voice', 'öğrenilmiş'); return { text, say: 'Öğrendiğim gibi yaptım · yanlışsa “öyle değil” de' }; } catch (e) { diag('voice', `öğrenilmiş olmadı: ${e.message}`); }
    }
    return to;
  }
  diag('voice', plan.map((a) => a.do).join('+'));
  const said = [];
  let speak = false;
  let card = false;
  let ok = true;
  let list;
  for (const a of plan) {
    const r = await doOne(a, device);
    if (r.miss) return { text, claude: true, maybe: !named };
    if (r.claude) return { text: r.claude, claude: true };
    card = card || !!r.card;
    if (r.list) list = r.list;
    if (r.ok === false) ok = false;
    // a question stops the rest of a longer sentence
    if (r.confirm) return { text, ...r };
    said.push(r.say);
    speak = speak || r.speak || false;
  }
  if (!plan.some((a) => ['again', 'undo', 'power', 'that', 'day', 'ask', 'help', 'dictate', 'draft', 'call'].includes(a.do))) lastPlan = { plan };
  const h = config.get().voiceSuggest !== false && !busy ? habits.saw(text, plan) : null;
  if (h) setTimeout(() => suggest(h), 3500);
  return { text, say: said.join(' · '), speak, card, ok, list };
}
// the same two commands together for the third time: one word for both?
function suggest(h) {
  if (voiceConfirm || (voice.proc && voice.proc.turn)) return;
  const have = shortcuts.list().map((x) => voiceIntents.fold(x.name));
  const name = ['Her zamanki', 'Her zamanki iki', 'Her zamanki üç'].find((x) => !have.includes(voiceIntents.fold(x)));
  if (!name) return;
  note(askFirst(`Hep birlikte yapıyorsun: ${h.steps.join(', ')}. “${name}” deyince ikisini de yapayım mı?`, () => { shortcuts.save(name, h.steps); shortcutsChanged(); return { say: `Tamam · “${name}” de, yeter`, card: true }; }));
}

// ---- the user's own phrases
// Commands Ada understands run right away, in order. From the first one that needs Claude on, the rest
// goes to Claude together, so the order stays right.
async function runShortcut(own, text, ctx, device) {
  const said = [];
  for (const [i, step] of own.steps.entries()) {
    const plan = voiceIntents.plan(step, ctx);
    let miss = !plan;
    for (const a of plan || []) {
      const r = await doOne(a, device);
      if (r.confirm) return { text, ...r };
      if (r.miss) { miss = true; break; }
      said.push(r.say);
    }
    if (!miss) continue;
    const rest = own.steps.slice(i);
    return { text: rest.length === 1 ? rest[0] : `Şunları sırayla yap: ${rest.map((s, k) => `${k + 1}) ${s}`).join(' ')}`, claude: true };
  }
  return { text, say: [own.name, ...said].filter(Boolean).join(' · ') };
}
function shortcutsChanged() { if (phone) phone.broadcast({ t: 'macros', list: shortcuts.list().map((x) => x.name) }); }

// ---- the daily look back: Claude reads what was said and proposes ready commands, voice-grow.js keeps the safe ones
let growing = false;
async function growNow(byHand) {
  if (growing || !grow) return;
  growing = true;
  const c = new TextClaude({ model: 'sonnet', system: 'Bir sesli asistanın komut kayıtlarını inceliyorsun. Yalnızca istenen JSON\'u yaz, başka hiçbir şey yazma.' });
  try {
    await apps.load().catch(() => {});
    const added = await grow.review((p) => c.ask(p, 120000), { apps: apps.list.map((a) => a.name) });
    diag('voice', `kendini geliştirme: ${added.length} komut`);
    if (byHand) note({ text: 'Kendimi geliştirdim', card: true, say: added.length ? `${added.length} komutu hazır hale getirdim, artık beklemeden yapacağım.` : 'Hazır hale getirebileceğim yeni bir komut bulamadım.', list: added.map((x) => x.text).slice(0, 8) });
  } catch (e) { diag('voice', `kendini geliştirme olmadı: ${e.message}`); if (byHand) note({ ok: false, say: e.message, card: true }); } finally { c.stop(); growing = false; }
}
setInterval(() => {
  if (!grow || config.get().voiceGrow === false || !grow.due() || powerMonitor.getSystemIdleTime() < 300 || inCall() || (calls && calls.on) || (voice && voice.proc && voice.proc.turn) || !findClaude()) return;
  growNow(false);
}, 5 * 60 * 1000);
function tellNews() {
  const n = grow ? grow.news() : [];
  if (n.length) note({ text: 'Kendimi geliştirdim', card: true, say: `Son komutlarından ${n.length} tanesini hızlandırdım. İstemediğini söyleyince “öyle değil” de.`, list: n.slice(0, 6) });
}

// ---- repeating what was learned. Every step is checked; anything unexpected ends it and Claude takes over.
async function replay(steps) {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const front = () => voiceWinDo({ c: 'get' }).then((w) => w.hwnd, () => '');
  let before = null;        // set after something was opened: the window that was in front until then
  for (const s of steps) {
    if (s.do === 'launch' || s.do === 'url') {
      before = await front();
      if (s.do === 'launch') VOICE_DO.launch({ name: s.name }); else await shell.openExternal(s.url);
      continue;
    }
    // keys may only go to the window that was just opened
    if (before !== null && s.do === 'keys') {
      const until = Date.now() + 8000;
      let now = '';
      while (Date.now() < until) { await wait(250); now = await front(); if (now && now !== before) break; }
      if (!now || now === before) throw new Error('pencere gelmedi');
      await wait(700);
    }
    if (s.do === 'keys') await screenDo({ c: 'keys', keys: s.keys });
    if (s.do === 'press') {
      const until = Date.now() + (before === null ? 2500 : 9000);
      const want = voiceIntents.fold(s.name);
      let e = null;
      while (!e && Date.now() < until) {
        const r = await screenItems().catch(() => ({ ok: false }));
        e = r.ok ? (r.items || []).find((x) => voiceIntents.fold(x[1]) === want) : null;
        if (!e) await wait(300);
      }
      if (!e) throw new Error(`“${s.name}” görünmüyor`);
      await screenDo({ c: 'click', x: Math.round(e[2] + e[4] / 2), y: Math.round(e[3] + e[5] / 2), button: s.button || 'left', count: s.count || 1, label: s.name });
    }
    before = null;
    await wait(250);
  }
}

// ---- Ada itself: starting again, and noticing that its program file was replaced meanwhile
function restartAda() {
  if (updateReady && fs.existsSync(updateReady.file)) { installingNow = true; config.set({ voiceResume: voiceOnNow ? Date.now() : 0 }); runInstaller(updateReady.file, true); app.quit(); return; }
  config.set({ voiceResume: voiceOnNow ? Date.now() : 0 });
  app.relaunch();
  app.quit();
}
// Electron's own fs shows an .asar as a folder; the original one sees the file
const buildMark = () => { try { const st = require('original-fs').statSync(path.join(process.resourcesPath, 'app.asar')); return `${st.size}:${st.mtimeMs}`; } catch { return ''; } };
const builtAs = buildMark();
let freshTold = false;
const isFresh = () => (updateReady ? updateReady.version : builtAs && buildMark() && buildMark() !== builtAs ? 'yeni dosya' : '');
function lookFresh() {
  const v = isFresh();
  if (!v || freshTold) return;
  freshTold = true;
  if (phone) phone.broadcast({ t: 'fresh' });
  if (!updateReady) send('island:toast', { kind: 'info', text: 'Ada\'nın yeni sürümü hazır · “kendini yeniden başlat” de' });
}
setInterval(lookFresh, 30000);
// the new version starts by itself once you have left the computer alone for a while and nothing is going on
setInterval(() => {
  if (!freshTold || !isFresh() || updateReady || powerMonitor.getSystemIdleTime() < 120 || Date.now() - lastHeard.at < 120000) return;
  const busy = (calls && (calls.on || calls.isOpen)) || (voice && voice.proc && voice.proc.turn) || boardJob || voiceConfirm || [...coders.values()].some((v) => v.proc && v.proc.turn) || (server && server.pending.size) || (pomo && pomo.phase !== 'idle') || (phone && [...phone.clients].some((c) => c.front)) || (settingsWin && !settingsWin.isDestroyed()) || (tourWin && !tourWin.isDestroyed());
  if (!busy) restartAda();
}, 20000);

// ================================================================= the phone
// Claude starts ahead of the first sentence, so that one doesn't wait for it.
function warmClaude() {
  if (voice.proc && !voice.proc.dead) return;
  Promise.resolve(config.get().voiceScreen ? screenConfig() : '').then((mcp) => { if (!voice.proc || voice.proc.dead) voice.warm(voiceOpts(mcp)); }).catch(() => {});
}

// ---- the first minutes: microphone, key, a first command
let tourWin = null;
function openTour() {
  if (tourWin && !tourWin.isDestroyed()) { tourWin.show(); tourWin.focus(); return; }
  tourWin = new BrowserWindow({
    width: 680, height: 720, useContentSize: true, resizable: false, maximizable: false, fullscreenable: false, title: 'Ada · Tanıtım turu', backgroundColor: '#0d1520', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  tourWin.setMenu(null);
  tourWin.loadFile(path.join(__dirname, 'welcome', 'welcome.html'));
  tourWin.webContents.on('will-navigate', (e) => e.preventDefault());
  tourWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  tourWin.on('closed', () => { tourWin = null; });
}
/** Does Deepgram take this key? Kept only when it does. */
function tryLiveKey(k) {
  const key = String(k || '').trim();
  if (!/^[\x21-\x7e]{20,200}$/.test(key)) return Promise.reject(new Error('Bu bir API anahtarına benzemiyor'));
  return new Promise((resolve, reject) => {
    const l = new LiveStt(key, { url: process.env.ADA_LIVE_URL || undefined });
    const end = (e) => { clearTimeout(t); l.stop(); if (e) { reject(new Error(e)); return; } try { voice.setKey(key, 'live'); if (voiceOnNow) startLive(); resolve(true); } catch (x) { reject(x); } };
    const t = setTimeout(() => end('Deepgram\'a ulaşılamadı. İnternetini kontrol edip yeniden dene.'), 9000);
    l.on('state', (s) => { if (s.open) end(''); else if (s.error) end(/geçersiz/.test(s.error) ? 'Deepgram bu anahtarı kabul etmedi. Tamamını kopyaladığına bak.' : s.error); });
    l.start();
  });
}

const PHONE_PORT = 47822;
let phoneIdle = null;
function phoneReady() {
  warmVoice();
  apps.load().catch(() => {});
  clearTimeout(phoneIdle);
  phoneIdle = setTimeout(() => { if (!voiceOnNow && !(voice.proc && voice.proc.turn)) { voice.close(); coolVoice(); } }, 10 * 60 * 1000);
}

// What was asked from each phone lately. A phone in a pocket loses its connection, so the answer is kept
// here and shown when the page opens again.
const phoneJobs = [];       // { n, device, text, say?, ok, at }
let phoneSeq = 0;
let phoneJob = '';          // the phone Claude is working for now
const mates = (device) => (phone ? [...phone.clients].filter((c) => c.device === device) : []);
/** A notification, unless that phone is looking at the page right now. */
function phoneTell(device, title, body, tag) {
  if (!push || (device && mates(device).some((c) => c.front))) return;
  push.notify(device ? [device] : null, title, body, tag).catch((e) => diag('bildirim', e.message));
}

async function phoneCommand(ws, text, how) {
  const job = { n: `${Date.now().toString(36)}${++phoneSeq}`, device: ws.device, text, at: Date.now() };
  // to every open page of this phone: it may have reconnected while the work went on
  const out = (m) => { for (const c of mates(ws.device)) phone.send(c, m.t === 'heard' || m.t === 'say' || m.t === 'confirm' ? { ...m, n: job.n } : m); if (m.t === 'say') Object.assign(job, { say: m.say, ok: m.ok !== false }); };
  const working = () => !!(voice.proc && voice.proc.turn);
  phoneReady();
  const began = Date.now();
  let shown = false;
  const show = () => { if (!shown) { shown = true; phoneJobs.push(job); if (phoneJobs.length > 20) phoneJobs.shift(); out({ t: 'heard', text }); } };
  try {
    const r = await voiceHandle(text, { busy: working(), device: ws.device, ...how });
    if (r.ignored) { heard(text, 'telefondan · sohbet gibi, geçtim'); out({ t: 'nothing', text: 'Komut gibi değildi, geçtim' }); return; }
    show();
    heard(text, `telefondan · ${r.claude ? 'Claude\'a gönderildi' : r.say || r.confirm || 'tamam'}`);
    if (r.off) { if (voiceOnNow) send('island:voice', 'toggle'); out({ t: 'say', say: 'Bilgisayardaki dinleme kapandı' }); return; }
    if (r.stop) { CALLS.voice.cancel(); out({ t: 'say', say: r.say || 'Durdurdum' }); return; }
    if (r.confirm) { out({ t: 'confirm', question: r.confirm }); return; }
    if (!r.claude) { times.add({ kind: 'quick', hear: 0, first: Date.now() - began, total: Date.now() - began }); out({ t: 'say', say: r.list ? `${r.say}: ${r.list.join(' · ')}` : r.say || 'Tamam' }); return; }
    if (working()) { out({ t: 'say', ok: false, say: 'Claude başka bir iş yapıyor. Bitmesini bekle ya da Durdur\'a bas.' }); return; }
    send('island:voice', { remote: text });
    let c;
    phoneJob = ws.device;
    try { c = await CALLS.voice.claude({ text: r.text, maybe: !!r.maybe, quiet: true }); } catch (e) { send('island:voice', { remoteEnd: { ok: false, say: e.message } }); phoneTell(ws.device, 'Olmadı', e.message, 'is'); throw e; } finally { phoneJob = ''; }
    if (!c.cancelled) phoneTell(ws.device, 'İş bitti', c.say, 'is');
    send('island:voice', { remoteEnd: c.cancelled ? {} : { say: c.say } });
    out({ t: 'say', say: c.cancelled ? 'Durduruldu' : c.say });
  } catch (e) { show(); out({ t: 'say', ok: false, say: e.message }); }
}

function phonePerms(state) {
  if (phone) phone.broadcast({ t: 'perms', list: (state || server.snapshot()).permissions.filter((p) => p.voice).map((p) => ({ id: p.id, title: p.title, risk: !!p.risk, detail: String(p.detail || '').slice(0, 600) })) });
}

// ---- the live picture of the screen, for phones that are looking right now
let phoneScreen = 0;        // which monitor
let phoneFrame = null;      // the latest picture, for a phone that joins
let phoneViewing = '';
let screenLocked = false;
let phoneRect = null;       // the shown monitor in real pixels
const viewers = () => (phone ? [...phone.clients].filter((c) => c.watching) : []);
async function phoneView() {
  let id = '';
  let n = 0;
  if (viewers().length) {
    const list = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } }).catch(() => []);
    n = list.length;
    if (phoneScreen >= n) phoneScreen = 0;
    if (n) {
      id = list[phoneScreen].id;
      const all = screen.getAllDisplays();
      const d = all.find((x) => String(x.id) === list[phoneScreen].display_id) || all[phoneScreen] || all[0];
      phoneRect = process.platform === 'win32' ? screen.dipToScreenRect(null, d.bounds) : d.bounds;
    }
  }
  const fast = viewers().some((c) => c.touching);
  if (n && phone) phone.broadcast({ t: 'screens', n, at: phoneScreen, locked: screenLocked });
  if (id + fast === phoneViewing) return;
  phoneViewing = id + fast;
  phoneFrame = null;
  send('island:phone-view', id ? { id, fps: fast ? 12 : 6 } : null);
}
ipcMain.on('phone:frame', (e, buf) => {
  if (!win || e.sender !== win.webContents) return;
  if (!buf) { phoneViewing = ''; setTimeout(phoneView, 1500); return; }
  if (buf.byteLength > 4e6) return;
  phoneFrame = Buffer.from(buf);
  // a slow connection skips pictures instead of falling behind
  for (const c of viewers()) if (c.bufferedAmount < 150000) c.send(phoneFrame);
});
function watchLock() {
  const set = (v) => () => { screenLocked = v; if (phone) phone.broadcast({ t: 'locked', locked: v }); };
  try { powerMonitor.on('lock-screen', set(true)); powerMonitor.on('unlock-screen', set(false)); } catch { /* not on this OS */ }
}

// The finger on the phone is the mouse: the same helper Claude uses, but without the slow glide. Clicks
// on the island itself reach the island.
const TOUCH_KEYS = new Set(['enter', 'backspace', 'esc', 'tab', 'delete', 'left', 'right', 'up', 'down', 'win', 'alt+tab', 'ctrl+a', 'ctrl+c', 'ctrl+v', 'ctrl+z', 'space']);
async function touchAsk(cmd) {
  if (!voiceScreen) voiceScreen = new PsAsk('screen.ps1');
  const r = await voiceScreen.ask({ ...cmd, quick: true }, 15000);
  if (!r.ok) throw new Error(r.error === 'password' ? 'Şifre alanına buradan yazılmıyor' : /blocked/.test(r.error) ? 'Windows bu pencereye izin vermiyor' : 'Olmadı');
}
async function phoneTouch(ws, m) {
  if (screenLocked) throw new Error('Bilgisayar kilitli');
  phoneReady();
  if (m.k === 'type') { const text = String(m.text || '').slice(0, 2000); if (text) await touchAsk({ c: 'type', text }); return; }
  if (m.k === 'key') { if (TOUCH_KEYS.has(m.keys)) await touchAsk({ c: 'keys', keys: m.keys }); return; }
  // a tap on a picture of the other monitor would land in the wrong place
  if (!phoneRect || m.at !== phoneScreen) return;
  const at = (u, v) => {
    if (!(u >= 0 && u <= 1 && v >= 0 && v <= 1)) throw new Error('Olmadı');
    return [phoneRect.x + Math.min(phoneRect.width - 1, Math.round(u * phoneRect.width)), phoneRect.y + Math.min(phoneRect.height - 1, Math.round(v * phoneRect.height))];
  };
  const [x, y] = at(m.x, m.y);
  if (m.k === 'click') await touchAsk({ c: 'click', x, y, button: m.button === 'right' ? 'right' : 'left', count: 1 });
  else if (m.k === 'drag') { const [x2, y2] = at(m.x2, m.y2); await touchAsk({ c: 'drag', x, y, x2, y2 }); }
  else if (m.k === 'scroll') {
    // several small moves while one is under way become one
    ws.roll = { x, y, n: ((ws.roll && ws.roll.n) || 0) + Math.max(-20, Math.min(20, Math.round(Number(m.n) || 0))) };
    if (ws.rolling) return;
    ws.rolling = true;
    try { while (ws.roll && ws.roll.n) { const r = ws.roll; ws.roll = null; await touchAsk({ c: 'scroll', x: r.x, y: r.y, n: Math.max(-20, Math.min(20, r.n)) }); } } finally { ws.rolling = false; ws.roll = null; }
  }
}

function phoneClient(ws) {
  const out = (m) => phone && phone.send(ws, m);
  let pieces = null;
  let bytes = 0;
  let live = null;
  const key = voice.key('live');
  if (key) {
    live = new LiveStt(key, { url: process.env.ADA_LIVE_URL || undefined });
    live.on('text', (t) => out({ t: 'hearing', text: t }));
    live.start();
  }
  ws.on('close', () => { if (live) live.stop(); phoneView(); });
  phoneReady();
  phonePerms();
  out({ t: 'macros', list: shortcuts.list().map((x) => x.name) });
  out({ t: 'push', on: !!push && push.has(ws.device) });
  const mine = phoneJobs.filter((j) => j.device === ws.device).slice(-6);
  if (mine.length) out({ t: 'recent', list: mine.map(({ n, text, say, ok }) => ({ n, text, say, ok })), busy: phoneJob === ws.device });
  if (isFresh()) out({ t: 'fresh' });
  // one after the other, so quick sentences keep their order
  let chain = Promise.resolve();
  ws.on('message', async (d, bin) => {
    if (bin) {
      if (!pieces || (bytes += d.length) > 32000 * 40) return;
      pieces.push(d);
      if (live) live.push(d);
      return;
    }
    let m;
    try { m = JSON.parse(String(d)); } catch { return; }
    if (m.t === 'start') { pieces = []; bytes = 0; if (live) live.clear(); return; }
    if (m.t === 'end' && pieces) {
      const mine = pieces;
      pieces = null;
      chain = chain.then(async () => {
        try {
          let text = live && live.open ? await live.finalize() : '';
          if (live) live.clear();
          if (!text && voice.key()) text = await voice.transcribe(wavOf(mine), 'audio/wav', 'Ada, Türkçe konuşma. Chrome, Spotify, YouTube, Claude, Arduino, ESP32.');
          if (!text && !voice.key() && !(live && live.open)) throw new Error((live && live.fatal) || 'Bilgisayarda ses tanıma anahtarı yok');
          if (!text || voiceIntents.isGhost(text)) { out({ t: 'nothing', text: 'Anlayamadım, tekrar söyle' }); return; }
          phoneCommand(ws, text, m.open ? { open: true } : { direct: true });
        } catch (e) { out({ t: 'nothing', text: e.message }); }
      });
      return;
    }
    if (m.t === 'text') { const t = String(m.text || '').trim().slice(0, 2000); if (t) phoneCommand(ws, t, { direct: true }); return; }
    if (m.t === 'stop') { CALLS.voice.cancel(); out({ t: 'nothing', text: 'Durduruldu' }); return; }
    if (m.t === 'confirm') { CALLS.voice.confirm(m.yes === true).then((r) => out({ t: 'say', say: r.say || 'Vazgeçtim' }), (e) => out({ t: 'say', ok: false, say: e.message })); return; }
    // only the assistant's own requests, never those of other Claude Code sessions
    if (m.t === 'decide') { if (server.snapshot().permissions.some((p) => p.id === m.id && p.voice)) server.decide(m.id, m.ok === true ? 'allow' : 'deny'); return; }
    if (m.t === 'watch') {
      ws.watching = m.on === true;
      if (ws.watching && phoneFrame) ws.send(phoneFrame);
      phoneView();
      return;
    }
    if (m.t === 'monitor') { phoneScreen++; phoneView(); return; }
    if (m.t === 'front') { ws.front = m.on === true; if (ws.front && !screenLocked) { phoneReady(); warmClaude(); } return; }
    if (m.t === 'touching') { ws.touching = m.on === true; phoneView(); return; }
    if (m.t === 'touch') { phoneTouch(ws, m).catch((e) => out({ t: 'oops', text: e.message })); return; }
    if (m.t === 'restart') { out({ t: 'oops', text: 'Yeniden başlıyor…' }); setTimeout(restartAda, 400); return; }
    // the page on the home screen is a separate "browser" and has to be paired on its own
    if (m.t === 'code') { const c = phone.newCode(); out({ t: 'code', code: `${c.slice(0, 4)}-${c.slice(4)}` }); return; }
    if (m.t === 'push-key') { const k = push && push.keys(); out(k ? { t: 'push-key', key: k.publicKey } : { t: 'oops', text: 'Bu bilgisayarda bildirim anahtarı saklanamıyor' }); return; }
    if (m.t === 'push-on') {
      try { push.subscribe(ws.device, m.sub || {}); out({ t: 'push', on: true }); push.notify([ws.device], 'Ada', 'Bildirimler açık. İşin bitince buradan haber veririm.').then((n) => { if (!n) out({ t: 'oops', text: 'Bildirim gönderilemedi, sonra tekrar dene' }); }); } catch (e) { out({ t: 'oops', text: e.message }); }
      return;
    }
    if (m.t === 'push-off' && push) { push.set(ws.device, null); out({ t: 'push', on: false }); }
  });
}

// Turns the phone page on: -> { on, host } or what is still missing.
async function phoneOn() {
  if (!phone) {
    const store = new Store(app.getPath('userData'), 'phones', { devices: [] });
    const p = new PhoneServer(store);
    push = new PhonePush(store, voiceVault);
    p.on('open', phoneClient);
    await p.start(PHONE_PORT);
    phone = p;
  }
  // tests put their own https in front
  const r = process.env.ADA_PHONE_HOST ? { host: process.env.ADA_PHONE_HOST } : await tsServe(phone.port);
  if (!r.host) return { on: false, ...r };
  phone.host = r.host;
  config.set({ voicePhone: true });
  return { on: true, host: r.host };
}
function phoneOff() {
  if (phone) phone.stop();
  phone = null;
  push = null;
  phoneView();
  if (config.get().voicePhone && !process.env.ADA_PHONE_HOST) tsOff();
  config.set({ voicePhone: false });
}

const SHORTCUTS = [
  ['CommandOrControl+Alt+S', 'Sesli asistan: aç / kapat (çalışırken: durdur)', () => openVoice()],
  ['CommandOrControl+Alt+Space', 'Komut çubuğu', () => openPalette()],
  ['CommandOrControl+Alt+Enter', 'Müzik: oynat / duraklat', () => transport('toggle')],
  ['CommandOrControl+Alt+Right', 'Müzik: sonraki', () => transport('next')],
  ['CommandOrControl+Alt+Left', 'Müzik: önceki', () => transport('prev')],
  ['CommandOrControl+Alt+Up', 'Bilgisayar sesi +5', () => sysVol.step(5)],
  ['CommandOrControl+Alt+Down', 'Bilgisayar sesi −5', () => sysVol.step(-5)],
  ['CommandOrControl+Alt+M', 'Bilgisayar sesini kapat / aç', () => sysVol.toggleMute()],
  ['CommandOrControl+Alt+Y', 'Claude: izin ver', () => decideFirst('allow') || (voiceConfirm && (send('island:voice', 'yes'), true)) || send('island:toast', { kind: 'info', text: 'Bekleyen izin yok' })],
  ['CommandOrControl+Alt+N', 'Claude: reddet', () => decideFirst('deny') || (voiceConfirm && (send('island:voice', 'no'), true)) || send('island:toast', { kind: 'info', text: 'Bekleyen izin yok' })],
  ['CommandOrControl+Alt+P', 'Pomodoro: başlat / duraklat', () => pomo.toggle()],
  ['CommandOrControl+Alt+K', 'Kronometre: başlat / duraklat', () => watch.toggle()],
  ['CommandOrControl+Alt+C', 'Ekrandan renk seç', () => pickColorToIsland()],
  ['CommandOrControl+Alt+A', 'Adayı aç', () => { if (hidden) toggleHidden(); send('island:expand', true); }],
];
let shortcutReport = [];

function registerShortcuts() {
  globalShortcut.unregisterAll();
  shortcutReport = [];
  if (!config.get().shortcuts) return;
  for (const [acc, label, fn] of SHORTCUTS) {
    let ok = false;
    try { ok = globalShortcut.register(acc, () => { try { fn(); } catch { /* ignore */ } }); } catch { ok = false; }
    shortcutReport.push({ acc: acc.replace('CommandOrControl', 'Ctrl'), label, ok });
  }
}

// ================================================================= ipc: island
// ---- click-through
// The island window is transparent and covers more than the island itself. The main process
// checks where the cursor is (25 times a second) against the island's real outline and only
// takes mouse input while the cursor is over it. DOM mouseenter/mouseleave is not reliable for
// this on Windows: after a click in a non-activating window it can report a leave, and the
// next click would fall through to the app below.
let islandRect = null;           // CSS px inside the window, already scaled to DIPs
let pointerInside = false;
let holdPointer = false;         // dragging a slider or typing: keep the input
let pointerTimer = null;
let typingInIsland = false;      // an input in the island has keyboard focus

ipcMain.on('island:rect', (_e, r) => {
  if (!r || !win || win.isDestroyed()) return;
  const z = win.webContents.getZoomFactor();
  islandRect = { x: r.x * z, y: r.y * z, w: r.w * z, h: r.h * z };
});
ipcMain.on('island:hold', (_e, on) => { holdPointer = !!on; });
// kept for older renderers
ipcMain.on('island:mouse', () => {});

function setPointer(inside) {
  if (voiceActing) inside = false;
  if (inside === pointerInside) return;
  pointerInside = inside;
  win.setIgnoreMouseEvents(!inside, { forward: true });
  // Windows: a window that can never take focus may stop getting clicks after the first one.
  // While the cursor is over the island it may take focus; it gives it back when the cursor leaves.
  if (process.platform === 'win32' && !typingInIsland) {
    win.setFocusable(inside);
    if (!inside && win.isFocused()) win.blur();
  }
  diag('pointer', inside);
  send('island:pointer', inside);
}

// ---- diagnostics: a small ring buffer of what happened, written out on request
const diagLog = [];
function diag(kind, data) {
  diagLog.push({ t: new Date().toISOString().slice(11, 23), kind, data });
  if (diagLog.length > 400) diagLog.shift();
}
ipcMain.on('island:diag', (_e, kind, data) => diag('r:' + kind, data));

async function writeDiagnostics() {
  const out = path.join(app.getPath('desktop'), 'ada-tani.txt');
  let rendererState = null;
  try { rendererState = await win.webContents.executeJavaScript('window.Ada && Ada.debugState ? Ada.debugState() : null'); } catch { /* ignore */ }
  const report = {
    version: app.getVersion(),
    when: new Date().toString(),
    windowBounds: win.getBounds(),
    visible: win.isVisible(),
    focusable: win.isFocusable(),
    focused: win.isFocused(),
    zoom: win.webContents.getZoomFactor(),
    islandRect,
    cursor: screen.getCursorScreenPoint(),
    pointerInside,
    holdPointer,
    typingInIsland,
    hidden,
    fullscreenHidden,
    displays: screen.getAllDisplays().map((d) => ({ id: d.id, bounds: d.bounds, workArea: d.workArea, scale: d.scaleFactor })),
    config: { position: config.get().position, display: config.get().display, scale: config.get().scale, hideFullscreen: config.get().hideFullscreen },
    renderer: rendererState,
    events: diagLog,
  };
  fs.writeFileSync(out, JSON.stringify(report, null, 2));
  shell.showItemInFolder(out);
}

let pointerNear = false;
function startPointerWatch() {
  clearInterval(pointerTimer);
  pointerTimer = setInterval(() => {
    if (!win || win.isDestroyed() || !win.isVisible() || !islandRect) return;
    const p = screen.getCursorScreenPoint();
    if (holdPointer && !voiceActing) return setPointer(true);
    followCursorScreen(p);
    const b = win.getBounds();
    const m = 3; // a little slack around the rounded edges
    const inside = p.x >= b.x + islandRect.x - m && p.x <= b.x + islandRect.x + islandRect.w + m
      && p.y >= b.y + islandRect.y - m && p.y <= b.y + islandRect.y + islandRect.h + m;
    setPointer(inside);
    // close but not over it yet: the island leans towards the cursor a little
    const n = 44;
    const near = !inside && p.x >= b.x + islandRect.x - n && p.x <= b.x + islandRect.x + islandRect.w + n
      && p.y >= b.y + islandRect.y - n && p.y <= b.y + islandRect.y + islandRect.h + n;
    if (near !== pointerNear) { pointerNear = near; send('island:near', near); }
  }, 40);
}

// "Follow the cursor": after the cursor has stayed on another screen for a moment, move there.
let followSince = 0;
function followCursorScreen(p) {
  if (Number(config.get().display) !== -1 || pointerInside || typingInIsland) { followSince = 0; return; }
  const d = screen.getDisplayNearestPoint(p);
  if (followDisplay && d.id === followDisplay.id) { followSince = 0; return; }
  if (!followSince) { followSince = Date.now(); return; }
  if (Date.now() - followSince < 700) return;
  followSince = 0;
  followDisplay = d;
  placeWindow();
}

// Typing in the island (notes, calculator, serial) needs a focusable window for a moment.
ipcMain.on('island:focusable', (_e, on) => {
  if (!win || win.isDestroyed()) return;
  typingInIsland = !!on;
  win.setFocusable(!!on || (process.platform === 'win32' && pointerInside));
  if (on) win.focus();
  diag('typing', !!on);
});

ipcMain.on('island:decide', (_e, { id, decision }) => {
  if (!server) return;
  if (id && id.startsWith('desktop:')) {
    if (watcher) watcher.click(decision);
    server.clearDesktopPermission();
  } else {
    server.decide(id, decision);
  }
});

// Dragging files off the shelf into Explorer, a browser upload box, an e-mail…
ipcMain.on('shelf:drag', (e, paths) => {
  const list = (Array.isArray(paths) ? paths : [paths]).filter((p) => shelf && shelf.has(p));
  if (!list.length) return;
  let icon = shelf.icon(list[0]);
  if (!icon || icon.isEmpty()) icon = nativeImage.createFromPath(path.join(__dirname, '..', 'assets', 'icon.png')).resize({ width: 32 });
  if (!icon || icon.isEmpty()) icon = makeTrayIcon(nativeImage);
  try { e.sender.startDrag({ file: list[0], files: list, icon }); } catch (err) { diag('shelf-drag', err.message); }
});

ipcMain.on('island:answer', (_e, { askId, answers }) => { if (server) server.answerAsk(askId, answers || null); });
ipcMain.on('island:dismiss', (_e, sessionId) => server && server.dismiss(sessionId));

ipcMain.on('island:focusSession', async (_e, s) => {
  if (!winctl || !s) return;
  const ok = s.source === 'desktop'
    ? await winctl.focus(['claude'])
    : await winctl.focus(['WindowsTerminal', 'Code', 'Cursor', 'pwsh', 'powershell', 'cmd', 'claude'], s.project);
  if (!ok) send('island:toast', { kind: 'info', text: 'Pencere bulunamadı' });
});

ipcMain.handle('island:init', () => ({
  config: publicConfig(),
  state: server ? server.snapshot() : null,
  music: spotify ? music().publicState() : null,
  mods: {
    pomodoro: pomo ? pomo.snapshot() : null,
    stopwatch: watch ? watch.snapshot() : null,
    stats: stats ? stats.summary() : null,
    clip: clip ? clip.snapshot() : null,
    serial: serial ? serial.snapshot() : null,
    schedule: schedule ? schedule.get() : null,
    notes: notes ? notes.get() : null,
    usage: usage ? usage.state : null,
    update: updater ? updater.latest : null,
    volume: sysVol ? sysVol.state : null,
    media: media ? media.snapshot() : null,
    shelf: shelf ? shelf.snapshot() : null,
    privacy: privacyState,
    calendar: calendar ? calendar.state : null,
    timers: timers ? timers.snapshot() : null,
    weather: weather ? weather.state : null,
    tokens: tokens ? tokens.state : null,
    usageHistory: usageHist ? usageHist.get() : null,
    devices: devices ? devices.state : null,
    wall: wallpaper && config.get().wallTint !== false ? wallpaper.state : null,
    plugins: plugins ? plugins.list.filter((p) => (config.get().pluginsEnabled || {})[p.id]) : [],
  },
}));

ipcMain.handle('music:action', (_e, { name, arg }) => musicDo(name, arg));
ipcMain.handle('viz:source', async () => {
  try {
    const src = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } });
    return src[0] ? src[0].id : null;
  } catch { return null; }
});

ipcMain.handle('music:list', async (_e, kind) => {
  try {
    if (kind === 'playlists') return { ok: true, items: await music().playlists() };
    if (kind === 'devices') return { ok: true, items: await music().devices() };
    return { ok: false, error: 'Bilinmeyen liste' };
  } catch (e) {
    return { ok: false, error: friendlySpotifyError(e) };
  }
});

ipcMain.handle('music:lyrics', async () => {
  const t = music() && music().state && music().state.track;
  if (!t) return { status: 'none' };
  return { trackId: t.id, ...(await lyrics.get(lyricTrack(t))) };
});

ipcMain.handle('music:translate', async () => {
  const t = music() && music().state && music().state.track;
  if (!t) return { ok: false, error: 'Çalan şarkı yok' };
  const l = await lyrics.get(lyricTrack(t));
  if (!l.lines || !l.lines.length) return { ok: false, error: 'Söz yok' };
  try {
    return { ok: true, trackId: t.id, lines: await lyrics.translate(t.id, l.lines) };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// Generic module calls from the island and the settings window.
const CALLS = {
  pomodoro: {
    toggle: () => pomo.toggle(),
    start: (phase) => pomo.start(phase || 'focus'),
    stop: () => pomo.stop(),
    skip: () => pomo.skip(),
    settings: (patch) => pomo.setSettings(patch),
  },
  stopwatch: {
    toggle: () => watch.toggle(),
    lap: () => watch.lap(),
    reset: () => watch.reset(),
  },
  stats: { get: () => stats.summary() },
  system: { fast: (on) => sys.setFast(on) },
  clip: {
    copy: (i) => clip.copy(i),
    remove: (i) => clip.remove(i),
    clear: () => clip.clear(),
  },
  serial: {
    list: () => serial.list(),
    open: ({ port, baud }) => serial.open(port, baud),
    close: () => serial.close(),
    send: (text) => serial.send(text),
    clear: () => serial.clear(),
    csv: () => {
      const d = new Date();
      const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}${String(d.getSeconds()).padStart(2, '0')}`;
      const out = path.join(app.getPath('desktop'), `ada-seri-${stamp}.csv`);
      fs.writeFileSync(out, '\ufeff' + serial.csv());
      shell.showItemInFolder(out);
      return path.basename(out);
    },
  },
  schedule: {
    get: () => schedule.get(),
    set: (data) => {
      const clean = {
        classes: (data.classes || []).slice(0, 80).map((c, i) => ({
          id: String(c.id || `c${Date.now()}${i}`), day: Math.max(1, Math.min(7, Number(c.day) || 1)),
          start: String(c.start || '').slice(0, 5), end: String(c.end || '').slice(0, 5),
          name: String(c.name || '').slice(0, 80), room: String(c.room || '').slice(0, 40),
        })).filter((c) => c.name),
        exams: (data.exams || []).slice(0, 40).map((x, i) => ({
          id: String(x.id || `e${Date.now()}${i}`), date: String(x.date || '').slice(0, 10),
          time: String(x.time || '').slice(0, 5), name: String(x.name || '').slice(0, 80),
        })).filter((x) => x.name && /^\d{4}-\d{2}-\d{2}$/.test(x.date)),
      };
      schedule.set(clean);
      mod('schedule', schedule.get());
      return schedule.get();
    },
  },
  notes: {
    set: (text) => { notes.set({ text: String(text || '').slice(0, 20000) }); return true; },
  },
  usage: { refresh: () => usage.refresh(), tokens: () => tokens.refresh() },
  volume: {
    set: (v) => sysVol.set(v),
    toggleMute: () => sysVol.toggleMute(),
  },
  ytmusic: {
    status: () => ytm.status(),
    connect: async () => {
      if (!ytm.online) await ytm.call('GET', '/state', undefined, 4000).catch((e) => { if (e.code === 'offline') throw e; });
      await ytm.connect((code) => sendSettings('settings:ytmusic', { ...ytm.status(), code }));
      applySettings({ musicApp: 'ytmusic' });
      send('island:toast', { kind: 'info', text: 'YouTube Music bağlandı' });
      return ytm.status();
    },
    disconnect: () => { ytm.disconnect(); applySettings({ musicApp: 'spotify' }); return ytm.status(); },
    setKey: async (k) => { await ytm.setKey(k); return ytm.status(); },
    open: () => shell.openExternal('ytmd://').then(() => true),
  },
  spotify: {
    search: (q) => music().search(q),
    addToPlaylist: async ({ id, uri }) => {
      try { await music().addToPlaylist(id, uri); return { ok: true }; } catch (e) {
        if (e.status === 403) return { ok: false, error: 'Bu listeye ekleme izni yok · Ayarlar\'dan Spotify\'a yeniden bağlan', reauth: true };
        return { ok: false, error: friendlySpotifyError(e) };
      }
    },
  },
  plugins: {
    list: () => ({ dir: plugins.dir, plugins: plugins.scan().map((p) => ({ ...p, enabled: !!(config.get().pluginsEnabled || {})[p.id] })) }),
    setEnabled: ({ id, on }) => {
      const en = { ...(config.get().pluginsEnabled || {}) };
      if (on) en[String(id)] = true; else delete en[String(id)];
      config.set({ pluginsEnabled: en });
      setTimeout(() => { if (win && !win.isDestroyed()) win.webContents.reload(); }, 300);
      return true;
    },
    openDir: () => { plugins.scan(); shell.openPath(plugins.dir); return plugins.dir; },
    installExample: () => {
      const id = plugins.install(path.join(__dirname, 'plugins-example', 'doviz'));
      config.set({ pluginsEnabled: { ...(config.get().pluginsEnabled || {}), [id]: true } });
      setTimeout(() => { if (win && !win.isDestroyed()) win.webContents.reload(); }, 300);
      return id;
    },
    // small helpers a plugin can use
    fetch: async ({ url }) => {
      const u = new URL(String(url));
      if (u.protocol !== 'https:') throw new Error('Sadece https');
      const ac = new AbortController();
      const t = setTimeout(() => ac.abort(), 10000);
      try {
        const res = await net.fetch(u.href, { signal: ac.signal, headers: { 'User-Agent': 'Ada-plugin' } });
        const text = (await res.text()).slice(0, 1024 * 1024);
        return { status: res.status, text };
      } finally { clearTimeout(t); }
    },
    load: (id) => plugins.load(String(id)),
    save: ({ id, data }) => plugins.save(String(id), data),
  },
  claude: {
    reply: ({ sessionId, text }) => server.sendReply(String(sessionId), String(text || '')),
    hold: (sessionId) => server.holdReply(String(sessionId)),
    release: (sessionId) => server.releaseReply(String(sessionId)),
    desktopReply: async (text) => {
      const t = String(text || '').trim().slice(0, 4000);
      if (!t || !winctl) return false;
      const ok = await winctl.paste(['claude'], t);
      if (ok) server.clearDesktopPermission();
      return ok;
    },
  },
  shelf: {
    add: (paths) => shelf.add(paths),
    remove: (p) => shelf.remove(String(p)),
    clear: () => shelf.clear(),
    open: (p) => { if (shelf.has(p)) return shell.openPath(p); return 'yok'; },
    reveal: (p) => { if (shelf.has(p)) shell.showItemInFolder(p); return true; },
  },
  media: {
    cmd: ({ c, id, ms }) => media.command(String(c), String(id), Number(ms) || 0),
    transport: (name) => transport(['toggle', 'next', 'prev'].includes(name) ? name : 'toggle'),
    lyrics: (t) => lyrics.get(cleanMediaTrack(t || {})),
  },
  picker: { color: () => pickColorToIsland() },
  phone: {
    status: () => ({ on: !!(phone && phone.host), host: phone ? phone.host : '', devices: phone ? phone.devices.map(({ id, name, at }) => ({ id, name, at })) : [] }),
    on: () => phoneOn(),
    off: () => { phoneOff(); return true; },
    code: async () => {
      if (!phone || !phone.host) throw new Error('Önce telefonu aç');
      const code = phone.newCode();
      const qr = await require('qrcode').toDataURL(`${phone.scheme}://${phone.host}/#${code}`, { margin: 1, width: 300, color: { dark: '#0f1a26', light: '#ffffff' } });
      return { code: `${code.slice(0, 4)}-${code.slice(4)}`, qr };
    },
    remove: (id) => { if (phone) phone.remove(String(id)); return true; },
  },
  voice: {
    status: () => ({ key: !!voice.key(), live: !!voice.key('live'), claude: !!findClaude(), hooks: hooks.isInstalled(PORT) }),
    heard: () => voiceHeard,
    memory: () => ({ shortcuts: shortcuts.list(), learned: learned.list().map(({ key, text, times }) => ({ key, text, times })) }),
    tour: () => { openTour(); return true; },
    calls: () => { calls.open(); return true; },
    callEnd: () => { calls.end(); return true; },
    around: () => { around = ''; lookAround(); return true; },
    tourDone: () => { config.set({ voiceToured: true }); return true; },
    tryLiveKey: (k) => tryLiveKey(k),
    listen: (on) => { if (!!on !== voiceOnNow) openVoice(); return true; },
    speed: () => times.summary(),
    clearSpeed: () => { times.clear(); return true; },
    fixes: () => fixes.list(),
    grown: () => ({ made: grow.made(), prefs: prefs.list(), last: grow.store.get().last || 0 }),
    dropMade: (text) => { grow.drop(String(text)); return true; },
    dropPref: (id) => { prefs.drop(String(id)); return true; },
    growNow: () => { growNow(true); return true; },
    dropFix: (from) => { fixes.drop(String(from)); return true; },
    boardInfo: () => { const d = config.get().boardDir; const p = d ? board.detect(d) : null; return { dir: d, kind: p ? p.kind : '', tool: p ? !!(p.kind === 'pio' ? board.findPio() : board.findArduino()) : false }; },
    pickFolder: async (what) => {
      const r = await dialog.showOpenDialog(...(settingsWin && !settingsWin.isDestroyed() ? [settingsWin] : []), { properties: ['openDirectory'], title: what === 'board' ? 'Kart projesinin klasörü' : 'Proje klasörü' });
      if (r.canceled || !r.filePaths[0]) return '';
      if (what === 'board') config.set({ boardDir: r.filePaths[0] });
      return r.filePaths[0];
    },
    saveShortcut: ({ name, steps, was }) => { const k = shortcuts.save(name, steps); if (was && was !== k.name) shortcuts.remove(was); shortcutsChanged(); return k; },
    dropShortcut: (name) => { shortcuts.remove(String(name)); shortcutsChanged(); return true; },
    dropLearned: (key) => { learned.drop(String(key)); return true; },
    setKey: (k) => voice.setKey(k),
    setLiveKey: (k) => { voice.setKey(k, 'live'); if (voiceOnNow) startLive(); return true; },
    ready: (on) => {
      voiceOnNow = !!on;
      if (on && privacy) privacy.start();   // knows when a call is going on
      if (!on) { dictStop(); duckUp(); setTimeout(() => { if (aura && !voiceOnNow && !(voiceMcp && voiceMcp.active)) aura.close(); }, 1500); stopLive(); voiceEpoch++; followUntil = 0; if (!phone || !phone.clients.size) { voice.close(); coolVoice(); } return true; }
      const ok = !!(voice.key() || voice.key('live'));
      if (!ok) voiceOnNow = false;
      if (ok) {
        startLive();
        warmVoice();
        theAura().warm();
        apps.load().catch(() => {});
        // Claude gets ready while you take a breath; a problem shows up with the first sentence
        const c = config.get();
        server.voiceAuto = !!c.voiceAuto;
        warmClaude();
      }
      return ok;
    },
    // soon: the first short pause of a sentence that may go on
    hear: async ({ audio, mime, busy, soon, tail, quiet }) => {
      const epoch = voiceEpoch;
      const spokeAt = Date.now() - (Number(quiet) || 0);
      // only a few spellings: commands in the hint would come back as things nobody said
      let text = '';
      const live = voiceLive;
      if (live && live.open) text = await live.finalize(soon ? 500 : 900);
      const viaLive = !!text;
      if (!text && voice.key() && !((soon || tail) && live && live.open)) text = await voice.transcribe(audio, String(mime || ''), 'Ada, Türkçe konuşma. Chrome, Spotify, YouTube, Claude, Arduino, ESP32.', !!soon);
      else if (!text && live && live.fatal && !voice.key()) throw new Error(live.fatal);
            if (!soon && live) { if (text) live.consume(text); else live.clear(); }
      hearTook = { at: spokeAt, ms: Date.now() - spokeAt };
      if (soon && !text) return { wait: true };
      if (epoch !== voiceEpoch) return { cancelled: true };
      if (!busy && voiceIntents.forMe(text) !== 'no') peekScreen();
      if (voiceIntents.isGhost(text)) { if (soon) return { wait: true }; heard(text, 'anlaşılmadı'); return { empty: true, heard: text.slice(0, 120) }; }
      try {
        const r = await voiceHandle(text, { busy, soon });
        if (!soon || !r.wait) duckSaw(!(r.ignored || r.unnamed));
        if (r.wait) return r;
        if (r.say && !r.typed && !r.off && !r.stop && !r.unnamed && !r.confirm) times.add({ kind: 'quick', hear: Math.min(hearTook.ms, Date.now() - spokeAt), first: Date.now() - spokeAt, total: Date.now() - spokeAt });
        if (soon && viaLive) live.consume(text);
        heard(text, r.ignored ? 'bana söylenmemiş gibi, geçtim' : r.unnamed ? '“Ada” denmediği için bana söylenmedi saydım' : r.typed ? r.did || 'boş geçti' : r.off ? 'dinleme kapatıldı' : r.stop ? 'durduruldu' : r.claude && busy ? 'sıraya alındı' : r.claude ? 'Claude\'a gönderildi' : r.confirm ? 'onay istendi' : r.say);
        return r;
      } catch (e) { heard(text, `olmadı: ${e.message}`); throw e; }
    },
    drop: () => { if (voiceLive) voiceLive.clear(); return true; },
    // quiet: a phone asked, and hears about the end by itself
    claude: async ({ text, maybe, quiet }) => {
      const c = config.get();
      server.voiceAuto = !!c.voiceAuto;
      const mcp = c.voiceScreen ? await screenConfig() : '';
      let brief = '';
      if (mcp) { screenWork(true); voiceMcp.shot = null; voiceMcp.byList = false; brief = await screenBrief().catch(() => ''); }
      const model = c.voiceModel === 'auto' ? (voiceIntents.simple(text) ? 'haiku' : 'sonnet') : '';
      voiceTrail = [];
      claudeFirst = 0;
      if (!maybe) lastPlan = { claude: String(text || '') };
      const began = Date.now() - hearTook.at < 6000 ? hearTook : { at: Date.now(), ms: 0 };
      const word = !quiet && voiceIntents.wantsWord(text);
      const long = voiceIntents.wantsWord(text) ? 30 * 60 * 1000 : undefined;
      let r;
      try { r = await voice.ask((maybe ? '[belki] ' : '') + brief + (mcp ? learned.hint(text) : '') + prefs.hint() + String(text || '').slice(0, 4000), voiceOpts(mcp, voiceIntents.needsAll(text)), model, long); } catch (e) { if (word) phoneTell('', 'Olmadı', e.message, 'is'); throw e; }
      if (!r.cancelled) times.add({ kind: 'claude', hear: began.ms, first: (claudeFirst || Date.now()) - began.at, total: Date.now() - began.at });
      if (!r.cancelled && !maybe) grow.saw({ text, ms: Date.now() - began.at, ok: !FAILED.test(voiceIntents.fold(r.say || '')), what: voiceTrail.map((x) => x.name || x.url || x.keys || '').filter(Boolean).slice(0, 5).join(' → ') });
      if (word && !r.cancelled) phoneTell('', 'İş bitti', r.say, 'is');
      if (!r.cancelled) learned.learn(text, voiceTrail, { say: r.say, clean: (r.tools || []).every((x) => /^mcp__ada__/.test(x) || x === 'ToolSearch') });
      if (/^\W*YOK\W*$/.test(r.say || '')) { heard(text, 'bana söylenmemiş, geçtim'); return { cancelled: true }; }
      followUntil = Date.now() + 30000 + String(r.say || '').length * 80; // while it is read, and a while after
      return r;
    },
    confirm: async (yes) => {
      const c = voiceConfirm;
      voiceConfirm = null;
      if (!c || !yes) return { say: '' };
      return c.run();
    },
    cancel: () => { screenWork(false); voice.cancel(); return true; },
  },
  qr: {
    make: (text) => makeQr(text),
    copy: () => { if (!lastQr) return false; clipboard.writeImage(nativeImage.createFromDataURL(lastQr.url)); return true; },
    save: () => {
      if (!lastQr) return false;
      const d = new Date();
      const out = path.join(app.getPath('desktop'), `ada-qr-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}${String(d.getSeconds()).padStart(2, '0')}.png`);
      fs.writeFileSync(out, nativeImage.createFromDataURL(lastQr.url).toPNG());
      shell.showItemInFolder(out);
      return path.basename(out);
    },
  },
  palette: {
    apps: async () => (await apps.load()).map((a) => a.name),
    icon: (name) => apps.icon(String(name)),
    launch: (name) => apps.launch(String(name), shell),
    web: (q) => { shell.openExternal(`https://www.google.com/search?q=${encodeURIComponent(String(q).slice(0, 300))}`); return true; },
    copy: (text) => { clipboard.writeText(String(text).slice(0, 10000)); return true; },
    note: (text) => {
      const cur = notes.get().text || '';
      const d = new Date();
      const stamp = `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      const next = `${cur.replace(/\s+$/, '')}${cur.trim() ? '\n' : ''}• ${String(text).trim()} (${stamp})`;
      notes.set({ text: next.slice(-20000) });
      mod('notes', notes.get());
      return true;
    },
    play: ({ uri, albumUri }) => musicDo('playTrack', { uri, albumUri }),
    set: (patch) => applySettings(patch),
    hide: () => { if (!hidden) toggleHidden(); return true; },
    diag: () => writeDiagnostics(),
  },
  weather: {
    find: (name) => weather.find(String(name || '').slice(0, 80)),
    set: (place) => {
      const p = place && Number.isFinite(Number(place.lat)) && Number.isFinite(Number(place.lon))
        ? { name: String(place.name || '').slice(0, 80), admin: String(place.admin || '').slice(0, 80), country: String(place.country || '').slice(0, 80), lat: Number(place.lat), lon: Number(place.lon) }
        : null;
      config.set({ weatherPlace: p });
      weather.setPlace(p);
      weather.start();
      return p;
    },
    refresh: () => weather.refresh(),
    locate: () => locateForWeather(),
  },
  timers: {
    add: (t) => timers.add(t || {}),
    remove: (id) => timers.remove(String(id)),
    snooze: ({ id, min }) => timers.snooze(String(id), Math.max(1, Math.min(60, Number(min) || 5))),
    pause: (id) => timers.togglePause(String(id)),
    addTime: ({ id, ms }) => timers.addTime(String(id), Math.max(-3600000, Math.min(3600000, Number(ms) || 60000))),
  },
  calendar: {
    refresh: () => calendar.refresh(),
    open: (link) => {
      try {
        const u = new URL(String(link));
        if (u.protocol === 'https:' && /(^|\.)(meet\.google\.com|zoom\.us|teams\.microsoft\.com|teams\.live\.com)$/.test(u.hostname)) { shell.openExternal(u.href); return true; }
      } catch { /* not a link */ }
      return false;
    },
  },
  update: {
    check: async () => {
      updater.setRepo(config.get().updateRepo);
      const r = await updater.check().catch(() => null);
      return r || { none: true };
    },
    open: () => updater.latest && shell.openExternal(updater.latest.url),
    page: () => updater.latest && shell.openExternal(updater.latest.page),
    // one click: download, check, install silently, restart on the new version
    install: async () => {
      const u = updater.latest;
      if (!u) return { error: 'Yeni sürüm bilgisi yok' };
      if (process.platform !== 'win32' || !u.installer) { shell.openExternal(u.url); return { opened: true }; }
      const push = (st) => mod('update', { ...u, ...st });
      // already downloaded in the background: install right away
      if (updateReady && updateReady.version === u.version && fs.existsSync(updateReady.file)) {
        push({ stage: 'installing' });
        installingNow = true;
        diag('update', `kuruluyor ${u.version}`);
        setTimeout(() => { runInstaller(updateReady.file, true); app.quit(); }, 800);
        return { installing: true };
      }
      // the background download is still running: finish it, then install
      if (updateBusy) { installWhenReady = true; push({ stage: 'downloading', pct: 0 }); return { waiting: true }; }
      updateBusy = true;
      push({ stage: 'downloading', pct: 0 });
      try {
        const file = await downloadUpdate(u, path.join(app.getPath('temp'), 'ada-update'), {
          fetch: (...a) => net.fetch(...a),
          onProgress: (pct) => push({ stage: 'downloading', pct }),
        });
        push({ stage: 'installing' });
        installingNow = true;
        diag('update', `kuruluyor ${u.version}`);
        setTimeout(() => { runInstaller(file, true); app.quit(); }, 1200);
        return { installing: true };
      } catch (e) {
        updateBusy = false;
        push({ stage: 'error', error: e.message });
        return { error: e.message };
      }
    },
  },
};

ipcMain.handle('mod:call', async (_e, { mod: m, fn, arg }) => {
  const f = CALLS[m] && CALLS[m][fn];
  if (!f) return { ok: false, error: 'bilinmeyen çağrı' };
  try {
    const r = await f(arg);
    return { ok: true, result: r === undefined ? null : r };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// ================================================================= ipc: settings window
// sound of the sentence being spoken, for the live connection
ipcMain.on('voice:pcm', (e, buf) => { if (voiceLive && win && e.sender === win.webContents && buf && buf.byteLength < 65536) voiceLive.push(Buffer.from(buf)); });

ipcMain.on('app:settings', (_e, section) => openSettings(section));

ipcMain.handle('settings:get', () => ({
  config: config.get(),
  spotify: spotify.status(),
  ytmusic: ytm.status(),
  version: app.getVersion(),
  loginAtStart: app.getLoginItemSettings().openAtLogin,
  displays: screen.getAllDisplays().map((d, i) => ({ i, label: `${i === 0 ? 'Ana ekran' : `Ekran ${i + 1}`} · ${d.size.width}×${d.size.height}`, primary: d.id === screen.getPrimaryDisplay().id })),
  shortcuts: shortcutReport,
  pomodoro: pomo.settings,
  schedule: schedule.get(),
}));

const SETTABLE = {
  sound: 'bool', notifications: 'bool', desktopWatcher: 'bool', hideFullscreen: 'bool', sleepy: 'bool',
  albumColor: 'bool', glass: 'bool', visualizer: 'bool', media: 'bool', shortcuts: 'bool', clipboard: 'bool', translateLyrics: 'bool',
  weatherRest: 'bool', autoUpdate: 'bool', lowBattery: 'int', privacyDots: 'bool', deviceCards: 'bool', quickReply: 'int', calendarUrl: 'url', calendarReminder: 'int',
  voiceAura: 'bool', voiceCursor: 'bool', voiceDuck: 'bool', voiceLight: 'bool', voiceMorning: 'bool', voiceSuggest: 'bool', voiceGrow: 'bool', musicApp: ['spotify', 'ytmusic'], studyItems: 'lines', voiceProjects: 'lines', boardFqbn: 'fqbn', voiceTalk: 'bool', voiceAuto: 'bool', voiceRisk: 'bool', voiceScreen: 'bool', voiceName: 'bool', voiceMic: 'label', voiceModel: ['auto', 'sonnet', 'haiku', 'opus', ''], wallTint: 'bool', motion: 'bool', edgeGlow: 'bool', fenerMoods: 'bool', seasons: 'bool', greeting: 'bool', userName: 'name', birthday: 'md',
  soundPack: ['klasik', 'yumusak', 'mekanik', 'bit'],
  skin: ['slate', 'black', 'light', 'auto'], accent: ['deniz', 'gok', 'lila', 'mercan', 'fener', 'yosun', 'pembe', 'windows'],
  position: ['center', 'left', 'right'], display: 'display', scale: 'num', summaryTime: 'hm', classReminder: 'int', updateRepo: 'repo',
};

function applySettings(patch) {
  const clean = {};
  for (const [k, v] of Object.entries(patch || {})) {
    const t = SETTABLE[k];
    if (!t) continue;
    if (t === 'bool') clean[k] = !!v;
    else if (t === 'int') clean[k] = Math.max(0, Math.round(Number(v) || 0));
    else if (t === 'display') clean[k] = Math.max(-1, Math.round(Number(v) || 0));
    else if (t === 'num') clean[k] = Math.max(0.8, Math.min(1.3, Number(v) || 1));
    else if (t === 'hm') clean[k] = /^\d{1,2}:\d{2}$/.test(v) || v === '' ? v : config.get()[k];
    else if (t === 'repo') clean[k] = /^[\w.-]+\/[\w.-]+$/.test(v) || v === '' ? v : config.get()[k];
    else if (t === 'url') clean[k] = /^(https|webcal):\/\/\S+$/i.test(String(v).trim()) || v === '' ? String(v).trim() : config.get()[k];
    else if (t === 'name') clean[k] = String(v || '').replace(/[<>"]/g, '').trim().slice(0, 30);
    else if (t === 'lines') clean[k] = String(v || '').slice(0, 4000);
    else if (t === 'fqbn') clean[k] = /^[\w-]+:[\w-]+:[\w-]+(?::[\w=,.-]+)?$/.test(String(v).trim()) ? String(v).trim() : config.get()[k];
    else if (t === 'label') clean[k] = String(v || '').slice(0, 200);
    else if (t === 'md') clean[k] = /^\d{1,2}[./-]\d{1,2}$/.test(String(v).trim()) || v === '' ? String(v).trim() : config.get()[k];
    else if (Array.isArray(t) && t.includes(v)) clean[k] = v;
  }
  config.set(clean);
  if ('desktopWatcher' in clean) clean.desktopWatcher ? startWatcher() : stopWatcher();
  if ('hideFullscreen' in clean) clean.hideFullscreen ? winctl.startWatch(adaPoint()) : winctl.stopWatch();
  if ('shortcuts' in clean) registerShortcuts();
  if ('clipboard' in clean) clip.setEnabled(clean.clipboard);
  if ('calendarUrl' in clean) { calendar.setUrl(clean.calendarUrl); calendar.start(); }
  if ('deviceCards' in clean) clean.deviceCards ? devices.start() : devices.stop();
  if ('wallTint' in clean) { if (clean.wallTint) wallpaper.start(); else { clearInterval(wallpaper.timer); wallpaper.state = null; mod('wall', null); } }
  if ('lowBattery' in clean) { clean.lowBattery = Math.min(50, clean.lowBattery); config.set({ lowBattery: clean.lowBattery }); }
  if ('quickReply' in clean) { clean.quickReply = Math.min(60, clean.quickReply); config.set({ quickReply: clean.quickReply }); server.replyWindow = clean.quickReply; }
  if ('privacyDots' in clean) {
    if (clean.privacyDots) privacy.start();
    else { privacy.stop(); privacyState = { cam: [], mic: [] }; mod('privacy', privacyState); }
  }
  if ('media' in clean) clean.media ? media.start() : (media.stop(), media.state = { available: false, current: '', sessions: [] }, media.push());
  if ('display' in clean) followDisplay = null;
  if ('position' in clean || 'display' in clean || 'scale' in clean) placeWindow();
  if ('musicApp' in clean) { send('music:state', music().publicState()); const t = music().state && music().state.track; if (t) newSong(t); }
  if ('updateRepo' in clean) { updater.setRepo(clean.updateRepo); updater.start(); }
  if ('loginAtStart' in (patch || {})) app.setLoginItemSettings({ openAtLogin: !!patch.loginAtStart });
  send('island:config', publicConfig());
  refreshTrayMenu();
  return config.get();
}
ipcMain.handle('settings:set', (_e, patch) => applySettings(patch));

ipcMain.handle('spotify:connect', async (_e, clientId) => {
  try {
    spotify.setClientId(clientId);
    const url = await spotify.beginLogin();
    await shell.openExternal(url);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('spotify:disconnect', () => { spotify.disconnect(); return { ok: true }; });
ipcMain.handle('spotify:playlists', async () => {
  try { return { ok: true, items: await music().playlists() }; } catch (e) { return { ok: false, error: friendlySpotifyError(e) }; }
});

// Only these sites may be opened from Ada's pages.
const OPENABLE = ['ytmdesktop.app', 'console.cloud.google.com', 'music.youtube.com', 'developer.spotify.com', 'lrclib.net', 'www.spotify.com', 'github.com', 'mymemory.translated.net', 'calendar.google.com', 'console.groq.com', 'console.deepgram.com', 'tailscale.com', 'login.tailscale.com'];
ipcMain.on('app:open', (_e, url) => {
  try {
    const u = new URL(url);
    if (u.protocol === 'https:' && OPENABLE.includes(u.hostname)) shell.openExternal(url);
  } catch { /* ignore */ }
});

// ================================================================= lifecycle
app.whenReady().then(() => {
  config.load(app.getPath('userData'));
  plugins = new Plugins(app.getPath('userData'));
  plugins.scan();
  protocol.handle('ada-plugin', (req) => {
    const f = plugins.resolve(req.url, config.get().pluginsEnabled || {});
    if (!f) return new Response('', { status: 404 });
    return net.fetch(pathToFileURL(f).toString());
  });
  createWindow();
  try { systemPreferences.on('accent-color-changed', () => send('island:config', publicConfig())); } catch { /* not on this OS */ }

  setupModules();
  setupPomodoro();

  server = new HookServer(PORT);
  server.replyWindow = Number(config.get().quickReply) || 0;
  server.on('state', (state) => { phonePerms(state); send('island:state', state); applyVisibility(); });
  server.on('event', (ev) => {
    send('island:event', ev);
    if (ev.type === 'permission') notify(`${ev.project} · izin istiyor`, ev.summary, { force: true });
    if (ev.type === 'question') notify(`${ev.project} · soru soruyor`, ev.summary, { force: true });
    if (ev.type === 'done') {
      stats.add('claudeDone');
      notify(`${ev.project} · tamamlandı`, ev.summary || 'İş bitti.');
    }
  });
  server.on('error', (e) => send('island:toast', { kind: 'error', text: e.message }));
  server.start();

  buildTray();

  // First run: install hooks automatically, with a backup of the user's settings.
  const cfg = config.get();
  if (!cfg.hooksOffered) {
    try {
      hooks.install(PORT);
      setTimeout(() => send('island:toast', { kind: 'info', text: 'Claude Code bağlandı · yeni oturum başlat' }), 1500);
    } catch (e) {
      setTimeout(() => send('island:toast', { kind: 'error', text: 'Hook kurulamadı: ' + e.message }), 1500);
    }
    config.set({ hooksOffered: true });
    refreshTrayMenu();
  }
  // Hooks written by an older Ada are rewritten (new events, no shell).
  if (hooks.isOutdated(PORT)) {
    try {
      hooks.install(PORT);
      setTimeout(() => send('island:toast', { kind: 'info', text: 'Hook\'lar güncellendi · yeni Claude Code oturumu başlat' }), 1500);
    } catch (e) {
      setTimeout(() => send('island:toast', { kind: 'error', text: 'Hook güncellenemedi: ' + e.message }), 1500);
    }
  }
  if (cfg.desktopWatcher) startWatcher();
  setupSpotify();
  setupVoice();
  watchLock();
  if (config.get().voicePhone) phoneOn().catch((e) => diag('phone', e.message));
  registerShortcuts();
  // it was listening when it had to start again: go on listening
  const resume = config.get().voiceResume;
  if (resume) { config.set({ voiceResume: 0 }); if (Date.now() - resume < 5 * 60000) setTimeout(() => send('island:voice', 'toggle'), 3500); }
});

app.on('second-instance', () => {
  if (hidden) toggleHidden();
  send('island:expand', true);
});

app.on('window-all-closed', (e) => e.preventDefault());

app.on('will-quit', () => globalShortcut.unregisterAll());

app.on('before-quit', () => {
  // a downloaded update goes in quietly when Ada closes (next start is the new version)
  if (!installingNow && updateReady && config.get().autoUpdate !== false && fs.existsSync(updateReady.file)) {
    installingNow = true;
    try { runInstaller(updateReady.file, false); } catch { /* try again next time */ }
  }
  clearInterval(minuteTimer);
  clearInterval(pointerTimer);
  if (spotify) { spotify.stop(); spotify.closeAuthServer(); }
  if (watcher) watcher.stop();
  if (server) server.stop();
  duckUp();
  if (sysVol && sysVol.setTimer) sysVol.write(`set ${sysVol.pendingSet}`);
  if (texter) texter.stop();
  if (calls) { calls.stop(); calls.d.store.saveNow(); }
  for (const v of coders.values()) v.close();
  if (boardJob) boardJob.stop();
  if (serial) serial.close();
  if (winctl) winctl.stopWatch();
  if (voice) voice.close();
  if (ytm) ytm.stop();
  for (const x of [learned, shortcuts, times, fixes, habits, grow, prefs]) if (x) x.store.saveNow();
  stopLive();
  if (phone) phone.stop();
  coolVoice();
  if (voiceMcp) voiceMcp.stop();
  if (sys) sys.stop();
  if (sysVol) sysVol.stop();
  if (media) media.stop();
  if (privacy) privacy.stop();
  if (devices) devices.stop();
  if (clip) clip.stop();
  if (usage) usage.stop();
  if (updater) updater.stop();
  if (calendar) calendar.stop();
  if (weather) weather.stop();
  if (watch) watch.flushFocus();
  for (const s of [schedule, notes, stats && stats.store, pomo && pomo.store, shelf && shelf.store, timers && timers.store, usageHist]) if (s) s.saveNow();
  if (tokens) tokens.stop();
  if (timers) timers.stop();
});
