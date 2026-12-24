'use strict';
const fs = require('fs');
const path = require('path');

// Button names Claude Desktop shows. English and Turkish variants; the tray's
// "Desktop tanılama dosyası" writes the real names so these can be tuned in config.json.
const DEFAULTS = {
  sound: true,
  notifications: true,
  desktopWatcher: true,
  hooksOffered: false,
  // layout
  position: 'center',        // center | left | right
  display: 0,                // index in screen.getAllDisplays(); 0 = primary
  scale: 1,                  // 0.8 … 1.3
  hideFullscreen: true,      // step aside for fullscreen games, videos and slides
  sleepy: true,              // shrink and dim when nothing happens for a while
  albumColor: true,          // tint the island with the album cover's colour
  glass: true,               // frosted, translucent island
  visualizer: true,          // live sound bars (listens to the system sound, records nothing)
  media: true,               // show YouTube, VLC… (Windows media sessions) on the island
  skin: 'slate',             // slate (deep blue) | black (like a phone's island)
  accent: 'deniz',           // deniz | gok | lila | mercan | fener | yosun | pembe | windows
  privacyDots: true,         // green / orange dot while the camera / microphone is in use
  deviceCards: true,         // a pill when headphones, mice, USB drives… connect; charger in / out
  lowBattery: 20,            // warn when a device's (or the laptop's) battery drops to this % (0 = off)
  quickReply: 15,            // seconds a finished Claude Code session waits for a reply from the island (0 = off)
  autoUpdate: true,          // a downloaded update installs by itself when Ada closes
  pluginsEnabled: {},        // { <plugin id>: true } — plugins run only after being turned on
  motion: true,             // liquid opening, leaning towards the cursor, rolling numbers
  edgeGlow: true,           // a light running round the edge while Claude works
  wallTint: true,           // take on a little of the wallpaper's colour
  fenerMoods: true,         // the lighthouse yawns, focuses, turns its light to you
  seasons: true,            // snow, flowers, leaves, a party hat…
  greeting: true,           // a hello the first time you sit down each day
  userName: '',             // the name in that hello ('' = from the Windows user name)
  birthday: '',             // 'DD.MM'
  soundPack: 'klasik',      // klasik | yumusak | mekanik | bit
  greetedDay: '',
  weatherPlace: null,        // { name, admin, country, lat, lon } chosen in Settings
  weatherRest: true,         // temperature next to the lighthouse
  calendarUrl: '',           // secret iCal address of a calendar (Google Calendar → Settings → Integrate)
  calendarReminder: 10,      // minutes before an event; 0 = off
  shortcuts: true,
  voiceAura: true,           // colours round the screen while you talk to the assistant
  voiceCursor: true,         // the assistant has a pointer of its own and leaves yours where it is
  voiceMorning: true,        // the day on one card after the morning hello
  voiceGrow: true,           // once a day Claude turns the day's sentences into ready commands
  musicApp: 'spotify',       // whose player the island shows: spotify | ytmusic
  voiceSuggest: true,        // offers a shortcut for commands that always go together
  studyItems: '',            // "derse başlıyorum": one command, folder or address per line
  studyWas: null,            // { notifications, at } while the study mode is on
  voiceProjects: '',         // "projede …": one project per line, "ad = C:\\klasör"
  boardDir: '',              // "kodu karta yükle": the project's folder
  boardFqbn: 'esp32:esp32:esp32', // the board, for Arduino sketches that don't name one
  voiceDuck: true,           // music gets quieter while you talk
  voiceLight: true,          // the assistant's Claude carries only what it needs, so it answers sooner
  voiceToured: false,        // the first-run tour was finished
  voiceTalk: false,          // the voice assistant reads Claude's answers aloud (it can't listen meanwhile)
  voiceAuto: false,          // Claude works without asking on the island (Claude Code's auto mode)
  voiceRisk: true,           // …but asks once before deleting, sending, paying, turning off the computer
  voiceScreen: false,        // Claude may see the screen and use mouse and keyboard
  voiceName: true,           // sentences for Claude must start with "Ada" (it listens all the time)
  voicePhone: false,         // commands from a paired phone (over Tailscale)
  voiceMic: '',              // name of the microphone ('' = Windows' default)
  voiceModel: 'auto',        // auto (haiku for simple things, else sonnet) | sonnet | haiku | opus | '' (Claude Code's own setting)
  voiceSix: false,           // moved to the automatic model once
  clipboard: true,
  translateLyrics: false,
  summaryTime: '21:30',      // '' turns the daily summary off
  lastSummary: '',
  classReminder: 10,         // minutes before a class; 0 = off
  updateRepo: 'suleymannsahan/SESIsland', // owner/repo on GitHub for update checks
  patternsVersion: 3,
  // Learned from Claude Desktop's accessibility tree (ada-kayit.txt). English and Turkish variants.
  desktopPatterns: {
    working: '^(Stop response|Stop|Stop generating|Claude is responding|Claude is thinking|Yanıtı durdur|Durdur|Claude yanıt veriyor|Claude düşünüyor)$',
    allow: '^(Allow for this session|Allow for this chat|Allow once|Allow|Always allow|Allow always|Bu oturum için izin ver|Bir kez izin ver|İzin ver|Her zaman izin ver)$',
    allowOnce: '^(Allow once|Allow for this session|Allow for this chat|Allow|Bir kez izin ver|Bu oturum için izin ver|İzin ver)$',
    deny: '^(Decline|Deny|Don\'t allow|Reddet|İzin verme)$',
    waiting: '^(Needs your input|Girdin gerekiyor|Yanıtını bekliyor)$',
    prompt: '^(?:Claude wants to use|Permission request:|Claude şunu kullanmak istiyor:?)\\s*(.+)$',
    session: '^(.+) (?:Running|Awaiting input|Çalışıyor|Yanıt bekliyor)$',
    // Exact button names, in the order the island's "İzin ver" / "Reddet" should try them.
    allowNames: ['Allow once', 'Allow for this session', 'Allow for this chat', 'Allow', 'Bir kez izin ver', 'Bu oturum için izin ver', 'İzin ver'],
    denyNames: ['Decline', 'Deny', "Don't allow", 'Reddet', 'İzin verme'],
  },
};

let file = null;
let data = { ...DEFAULTS };

function load(dir) {
  file = path.join(dir, 'config.json');
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!raw.updateRepo) delete raw.updateRepo; // older versions saved it empty
    if (!raw.voiceSix) { delete raw.voiceModel; raw.voiceSix = true; }
    delete raw.dragX;                           // dragging the island was taken out in 0.7.4
    // Patterns saved by an older version are dropped so new defaults take effect.
    const userPatterns = raw.patternsVersion === DEFAULTS.patternsVersion ? (raw.desktopPatterns || {}) : {};
    data = { ...DEFAULTS, ...raw, patternsVersion: DEFAULTS.patternsVersion, desktopPatterns: { ...DEFAULTS.desktopPatterns, ...userPatterns } };
  } catch {
    data = { ...DEFAULTS };
  }
  save();
}

function save() {
  if (!file) return;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(data, null, 2));
  } catch { /* best effort */ }
}

function get() { return data; }
function set(patch) { data = { ...data, ...patch }; save(); }

module.exports = { load, get, set, DEFAULTS };
