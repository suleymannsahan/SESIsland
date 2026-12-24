<div align="center">

[Türkçe](README.md) · **English**

<img src="docs/logo.png" width="96" alt="Ada icon">

# Ada

**Talk to your computer in Turkish, and it gets done.**<br>
A voice assistant for Windows, and a small island that lives at the top of your screen.

<br>

<a href="https://github.com/suleymannsahan/SESIsland/releases/latest/download/Ada-Setup.exe">
  <img src="https://img.shields.io/badge/Download%20for%20Windows-Ada%20Setup-5cc8c4?style=for-the-badge&logo=windows11&logoColor=white&labelColor=1a2533" height="44" alt="Download for Windows">
</a>

<br><br>

<a href="https://github.com/suleymannsahan/SESIsland/releases/latest"><img src="https://img.shields.io/github/v/release/suleymannsahan/SESIsland?style=flat-square&label=release&color=1a2533" alt="Latest release"></a>
<img src="https://img.shields.io/badge/Windows-10%20%2F%2011-1a2533?style=flat-square" alt="Windows 10 / 11">
<a href="https://github.com/suleymannsahan/SESIsland/releases"><img src="https://img.shields.io/github/downloads/suleymannsahan/SESIsland/total?style=flat-square&label=downloads&color=1a2533" alt="Total downloads"></a>
<a href="https://github.com/suleymannsahan/SESIsland/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/suleymannsahan/SESIsland/ci.yml?style=flat-square&label=tests" alt="Test status"></a>
<a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-1a2533?style=flat-square" alt="MIT license"></a>

<br><br>

<img src="docs/asistan.webp" width="880" alt="Someone says “Ada, open the slides and go to slide three”; the screen edges light up and Ada does it with its own pointer">

<br><sub>“Ada, open the slides and go to slide three.”</sub>

</div>

<br>

> **SESIsland or Ada?** Same thing. The app is called **Ada** (Turkish for *island*); the repository is called **SESIsland**. The installer, menus and settings all say "Ada".
>
> Ada's interface is in Turkish. The screenshots below show the Turkish UI; labels in this README are translated.

> [!IMPORTANT]
> **The voice assistant arrives with 0.11, which is not released yet.** For now the button above downloads 0.7.6: the island and its tabs, without the assistant. To try it today, [run it from source](#development).

<details>
<summary><b>Contents</b></summary>

- **Voice assistant:** [What you can say](#what-you-can-say) · [Getting started](#getting-started) · [Calls](#-it-talks-for-you) · [Learning](#-it-learns) · [How it works](#how-it-works)
- **Ada:** [What is Ada?](#what-is-ada) · [What it does](#what-it-does) · [Requirements](#requirements) · [Install](#install) · [Command bar](#️-command-bar)
- **Tabs:** [Claude](#-claude) · [Music](#-music) · [Focus](#️-focus) · [Classes](#-classes) · [Tools](#-tools) · [Serial port](#-serial-port) · [System](#-system) · [Shelf](#️-shelf) · [Small touches](#-small-touches)
- [Plugins](#-plugins) · [Shortcuts](#shortcuts) · [Troubleshooting](#troubleshooting) · [Privacy](#privacy) · [Development](#development) · [Thanks](#thanks)

</details>

<br>

# 🎙️ Voice assistant

Press `Ctrl` `Alt` `S` once and speak. Your words appear on the island as you say them and the screen edges glow with your voice. It keeps listening until you turn it off. **It understands Turkish only**; in calls it can also speak English.

## What you can say

| | For example |
|---|---|
| **Apps and windows** | “Open Chrome” · “Close this” |
| **Sound and music** | “Set the volume to 30” · “Next song” · “Play Tarkan” |
| **Reminders** | “Remind me about the tea in 10 minutes” |
| **Selected text** | “Translate this into English” · “Make it shorter” |
| **Writing** | Dictation, or “write a short mail here saying I'll be late” |
| **On the screen** | “Open the slides and go to slide three” |
| **Code and boards** | “Fix this error in the project” · “Upload the code to the ESP32” |

When a ready command isn't enough, Claude takes over: it reads the buttons of the window in front, clicks and types with **Ada's own pointer**, and yours goes back to where it was. It asks before deleting, sending, paying or shutting down, and never types into a password field.

## Getting started

1. **Install and open Ada** on Windows 10 or 11.
2. **Press `Ctrl` `Alt` `S`.** A short tour helps you pick a microphone.
3. **Paste a free [Deepgram](https://console.deepgram.com/) key.** It turns speech into text; new accounts come with starting credit.
4. **Install [Claude Code](https://docs.claude.com/en/docs/claude-code/overview) and sign in** with your own paid Claude plan. Ready commands work without it.
5. For calls, also install [VB-CABLE](https://vb-audio.com/Cable/), a free virtual microphone.

## 📞 It talks for you

“Talk to Ahmet for me and ask when the report will be ready.” Then call Ahmet on WhatsApp, Discord or Zoom. Ada starts when he picks up, follows the conversation by itself, and gives you a report when the call ends. You hear both sides and can step in at any time.

<p align="center"><img src="docs/asistan-gorusme.png" width="880" alt="Left: Ada's call with Ahmet. Right: the report afterwards with a summary, what is expected of you, what was learned and what is still open"></p>

- **It never hides what it is.** Every call begins with Ada saying it is an AI assistant and that the talk is transcribed. This can't be turned off.
- **It is told not to make promises for you.** Payments, agreements and appointments are left to you.
- **The record stays with you,** as a readable text file in `Documents\Ada Görüşmeleri`.

## 🌱 It learns

<p align="center"><img src="docs/asistan-ogrenme.png" width="880" alt="Settings: sentences Ada turned into ready commands and wishes it always remembers"></p>

Once a day, while the computer is idle, Ada looks at your recent requests and turns the frequent ones into instant commands. It recognises the same wish in other words and remembers standing requests such as “from now on, keep answers short”. You can see and undo all of it. Deleting, sending and paying never become ready commands.

## How it works

```mermaid
flowchart LR
    A["🎙️ You speak"] --> B["Deepgram<br/>speech to text"]
    B --> C{"Ada<br/>ready command?"}
    C -- "Yes" --> D["⚡ Done at once<br/>on your computer"]
    C -- "No" --> E["🧠 Claude Code<br/>with your account"]
    E --> F["🖱️ Ada's pointer<br/>does it on screen"]
    D --> G["🌱 Learns"]
    F --> G
    G -. "a ready command next time" .-> C
```

<br>

# 🏝️ Ada

<p align="center"><img src="docs/ada.gif" width="820" alt="Ada: the music pill morphing into the panel"></p>

## What is Ada?

Ada is a thin strip at the top centre of your screen. When nothing is happening it waits as a tiny lighthouse. While Claude works it shows what Claude is doing; while music plays, the song; during a Pomodoro, the time left. Hover over it and it opens sideways; move away and it shrinks again.

<p align="center"><img src="docs/pills.png" width="900" alt="Ada's collapsed states: idle, Claude working, music, Pomodoro, class reminder"></p>

## What it does

| | Tab | In one line |
|---|---|---|
| ⌨️ | [Command bar](#️-command-bar) | `Ctrl` `Alt` `Space`: launch apps, calculate, set timers and alarms, play songs, jot notes, change settings |
| 🤖 | [Claude](#-claude) | Follow Claude Code / Desktop, approve permissions, answer questions, keep Claude going from the island |
| 🎵 | [Music](#-music) | Spotify, YouTube Music and anything playing on Windows: controls, search, add to playlist, synced lyrics, live audio bars |
| ⏱️ | [Focus](#️-focus) | Pomodoro, stopwatch, timers and alarms, silence notifications while focusing, daily and weekly summary |
| 📚 | [Classes](#-classes) | Class timetable, exam countdown, Google Calendar events and one-click meeting join |
| 🧮 | [Tools](#-tools) | Engineering calculator, resistor colour code, unit converter, notes, clipboard history |
| 🔌 | [Serial port](#-serial-port) | ESP32 / Arduino output, PASS/FAIL colours, live plot, CSV |
| 📊 | [System](#-system) | Weather, CPU, memory, NVIDIA GPU, battery |
| 🗂️ | [Shelf](#️-shelf) | Drop files on the island, drag them out wherever you need them |
| 🧩 | [Plugins](#-plugins) | Add your own tab to the island |

## Requirements

| | |
|---|---|
| **OS** | Windows 10 or 11, 64-bit |
| **Claude** | [Claude Code](https://docs.claude.com/en/docs/claude-code/overview) (terminal) and/or Claude Desktop. The Claude tab needs one of them; the other tabs work without Claude |
| **Spotify** *(optional)* | Controlling Spotify from the island needs a **Premium** account (Spotify's rule) and a free, one-time Client ID (5 steps in Settings). Without Premium, the Spotify app still shows up on the island through **music from any app** |
| **GPU info** *(optional)* | An NVIDIA card and driver (`nvidia-smi`) |

Ada has no server and no account. Apart from the optional parts, there is nothing else to install.

## Install

1. Press **Download for Windows** above and run `Ada-Setup.exe`.
2. The installer isn't code-signed yet, so Windows SmartScreen may warn you: **More info → Run anyway**.
3. On first launch Ada adds its Claude Code hooks to `~/.claude/settings.json` (the old file is kept as a dated backup). Start a new Claude Code session.
4. For your **music account**, follow the steps in Settings → Müzik: Spotify or YouTube Music, once and in a few minutes.

Ada tells you on the island when a new version is out.

## ⌨️ Command bar

Press `Ctrl` `Alt` `Space` anywhere and the island turns into a search box. Arrow keys to choose, `Enter` to run, `Esc` to close.

- **Launch apps:** type a few letters of the name (`vsc` → Visual Studio Code).
- **Calculate and convert:** `12*4.7k`, `1k||2.2k`, `20dBm`, `22AWG`; `Enter` copies the result.
- **Timers and alarms:** `15 dk çay` (15 min, "tea"), `1 sa 30 dk`, `7:30 kalk`.
- **Songs:** `çal <song>` searches Spotify and plays the one you pick.
- **Notes:** `not <text>` appends to the note in Tools, with the date and time.
- **Web:** `g esp32 pinout` searches Google.
- **Settings and tabs:** theme, `ses 40` (volume 40%), colour picker, QR, Pomodoro, shelf…

<p align="center"><img src="docs/palette.png" width="600" alt="Command bar"></p>

## 🤖 Claude

Follow Claude Code and Claude Desktop from the island. Approve permission requests without switching to the terminal or window, answer multiple-choice questions with one click, and hear when the job is done. Your usage limit is shown at the top.

<p align="center">
  <img src="docs/perm.png" width="49%" alt="Permission card">
  <img src="docs/ask.png" width="40%" alt="Question card">
</p>
<p align="center"><img src="docs/claude.png" width="820" alt="Claude sessions and usage limit"></p>

**Reply from the island:** when Claude Code finishes, the card offers **Continue**, **Test it**, **Explain**, **Commit** and a text box; what you type goes to Claude, which keeps working without you going back to the terminal. With several sessions running, the collapsed island shows them side by side, and the session list shows each one's last message.

<p align="center"><img src="docs/reply.png" width="480" alt="Quick reply from the island when a job is done"></p>

Claude Desktop gets the same card; your reply is typed into the Desktop window and sent.

**Usage:** switch the Claude tab to **Kullanım** (Usage) to see daily token use for the last 7 days (from Claude Code's own logs on this computer), how the weekly limit filled up, and the projects you worked on most.

<p align="center"><img src="docs/usage.png" width="820" alt="Daily tokens and weekly limit chart"></p>

## 🎵 Music

Control Spotify from the island: cover, progress, play/pause, shuffle, repeat, like, **add the current song to a playlist**, **search and play**, switch device. Synced lyrics scroll with the song, with an optional Turkish translation. If Spotify is closed, Ada opens it and then plays. The volume slider is the computer's master volume.

<p align="center"><img src="docs/music.png" width="820" alt="Music panel and synced lyrics"></p>
<p align="center"><img src="docs/music-search.png" width="820" alt="Searching Spotify"></p>

**YouTube Music:** Google offers no way to control it, so Ada talks to the open source [YouTube Music Desktop App](https://ytmdesktop.app/). Install it and sign in, turn on **Companion server** and **Enable companion authorization** under Integrations, then press **Bağlan** in Ada's Settings → Müzik and **Allow** in the window that opens.

**Music from any app:** YouTube (in the browser), VLC, Media Player or the Spotify app without the API… anything that reaches Windows' media controls appears on the island and can be controlled from there, lyrics included. With more than one source, pick one under **Sources**. The bars move with the actual sound coming out of the computer, and the island takes on the album cover's colour.

<p align="center"><img src="docs/music-media.png" width="820" alt="A song playing on YouTube, live audio bars and album colour"></p>

## ⏱️ Focus

Pomodoro ring, presets (25/5, 50/10, 15/3), music when focus starts, pause on breaks, notifications silenced during focus. Summary of today and the last 7 days.

<p align="center"><img src="docs/focus.png" width="820" alt="Pomodoro and daily summary"></p>

**Stopwatch:** switch from Pomodoro to Stopwatch on the Focus tab and it counts up from zero. Take laps, pause and reset; the elapsed time is added to today's focus time. It keeps counting while the island is hidden.

<p align="center"><img src="docs/stopwatch.png" width="820" alt="Stopwatch and laps"></p>

**Timers and alarms:** switch to **Sayaç** (Timer) and tap a preset or type `15 dk`, `7:30`. Several timers can run at once; pause them or add a minute. When one ends the island rings (even with sounds off) and offers **snooze 5 min**. Alarms that came due while Ada was closed ring when it starts.

<p align="center"><img src="docs/timers.png" width="820" alt="Timers and alarms"></p>

## 📚 Classes

Today's classes (now / next), days left until exams, and a reminder a few minutes before class. Connect your **Google Calendar** (with its iCal address) and events appear in the same list; the island lets you know before they start, and if there's a Meet / Zoom / Teams link, just press **Join**.

<p align="center"><img src="docs/ders.png" width="820" alt="Class timetable and exams"></p>

## 🧮 Tools

Engineering calculator (`4.7k*2`, `1k||2.2k`, `12V/220`, `1/(2pi*50Hz*100nF)`), quick notes and clipboard history. Clipboard history is never written to disk.

- **Resistor colour code:** click the bands to pick colours, or type a value (`4k7`, `220`, `1M`); 4 and 5 bands, nearest E24 value.
- **Colour picker** (`Ctrl` `Alt` `C`): the screen freezes; pick any pixel with the magnifier. HEX goes to the clipboard, RGB / HSL are one click away.
- **QR code:** turn the link or text on the clipboard into a QR code; copy the image or save it to the desktop.
- **Convert:** `20dBm` → 100 mW, `22AWG` → diameter/area/resistance, `1kHz` → period, `100nF` → capacitor code (104), `10mil` → mm, `25C` → °F, and nearest E12/E24/E96 values.

<p align="center"><img src="docs/tools.png" width="820" alt="Calculator, notes and clipboard"></p>
<p align="center"><img src="docs/resistor.png" width="820" alt="Resistor colour code"></p>

## 🔌 Serial port

Read ESP32 / Arduino output on the island. Lines containing `PASS` turn green, `FAIL` red; numbers in the lines (`temp:41.2`) become a live plot. Freeze the plot, choose the last 120/300/600 samples, hover to read values, hide series and save as **CSV** to the desktop. No drivers or extra modules needed.

<p align="center"><img src="docs/serial.png" width="820" alt="Serial port plot"></p>

## 📊 System

Weather (now and 3 days), CPU, memory, NVIDIA GPU temperature and load, battery, uptime. Choose your city once in Settings → Weather; the temperature also sits next to the lighthouse, and rain or snow falls on it.

<p align="center"><img src="docs/system.png" width="820" alt="System status"></p>

## 🗂️ Shelf

Drag files onto the island and Ada keeps them on the shelf. Later, drag them from here into any folder, a browser upload box or a message. Double-click to open, drag one at a time or all at once. Files aren't copied; Ada only remembers where they are.

<p align="center"><img src="docs/shelf.png" width="820" alt="File shelf"></p>

## ✨ Small touches

- **Camera / microphone dot:** a green dot while an app uses the camera, orange for the microphone (hover to see which app).
- **Devices:** when Bluetooth headphones, a mouse, keyboard, game controller, phone or a USB drive connects, the collapsed island shows its name and, if it has one, its battery. When a device's or the laptop's battery drops below the level you choose (Settings → Appearance), you get a warning.
- **Event animations:** a light ring and glow when a job is done, confetti when a Pomodoro ends, an amber pulse while a permission is waiting.
- **Theme:** midnight blue, pure black, light, or following Windows' light/dark mode; 7 accent colours or Windows' own accent, Compact / Normal / Large size. The island takes on a little of the wallpaper's colour.
- **Lively motion:** the island stretches like a drop as it opens, leans towards the cursor, numbers roll as they change and tabs slide. While Claude works, a light runs round its edge.
- **Claude and music together:** while Claude works, the song that's playing shows on the right of the collapsed island with its small cover.
- **Lighthouse:** stars and a moon at night, the sun rises in the morning, it sweats the day before an exam and puffs "z"s while asleep; rain, snow and storms show on it too. It yawns after a long stretch of work, focuses during a Pomodoro and turns its light to you when asking for permission. Snow on the roof in winter, a flower in spring, a falling leaf in autumn; dressed up for New Year, your birthday and national days.
- **Morning hello:** the first time you sit down each day it greets you with the weather, your classes and events.
- **Sound packs:** Classic, Soft, Mechanical keyboard, 8-bit.
- **Several monitors:** Settings → Screen → **the screen with the cursor** makes the island follow the mouse.
- **One-click updates:** when a new version is out a card appears; **Update** downloads it, checks it, installs it and restarts Ada.

## 🧩 Plugins

Add your own tab to Ada: a folder, a `plugin.json` and one JavaScript file that calls `Ada.tab({...})`. Plugins only run after you turn them on in Settings → Plugins. An example **exchange rates** plugin (dollar, euro, pound and a converter) installs with one click.

How to write one: [`PLUGINS.md`](PLUGINS.md) (in Turkish).

## Shortcuts

| Shortcut | |
|---|---|
| `Ctrl` `Alt` `S` | Voice assistant on / off |
| `Ctrl` `Alt` `Space` | Command bar |
| `Ctrl` `Alt` `Enter` | Music: play / pause |
| `Ctrl` `Alt` `→` / `←` | Next / previous song |
| `Ctrl` `Alt` `↑` / `↓` | Computer volume ±5 |
| `Ctrl` `Alt` `M` | Mute / unmute |
| `Ctrl` `Alt` `Y` / `N` | Claude: allow / deny |
| `Ctrl` `Alt` `P` | Start / pause Pomodoro |
| `Ctrl` `Alt` `K` | Start / pause stopwatch |
| `Ctrl` `Alt` `C` | Pick a colour from the screen |
| `Ctrl` `Alt` `A` | Open the island |

With the pointer over the island: the **wheel** changes volume, **horizontal scroll** (or `Shift` + wheel) changes song.

## Troubleshooting

Tray menu items are in Turkish; the English meaning is given in brackets.

<details>
<summary><b>No card on the island when Claude asks for permission</b></summary>

1. After opening Ada, start a **new session** in Claude Code; sessions that were already open use the old settings.
2. Right-click the tray icon: if it says **Claude Code hook'larını kur** (install hooks), press it. If it says *kaldır* (remove), they are installed.
3. Make sure only one Ada is running. If you see "Port 47821 kullanımda" (port in use), close the other Ada in the tray.
4. Tray → **Sorun giderme → Test bildirimi** (Troubleshooting → Test notification) to check that the island reacts.
5. For Claude Desktop, **Claude Desktop sohbetini izle (deneysel)** (watch Claude Desktop, experimental) must be on in the tray.

</details>

<details>
<summary><b>Spotify won't connect</b></summary>

- The **Redirect URI** in the Spotify developer dashboard must match the one in Settings exactly (`http://127.0.0.1:47822/callback`). `localhost` does not work.
- **Web API** must be ticked when creating the app.
- "Bu kontrol için Spotify Premium gerekiyor" (Premium required) comes from Spotify: play/pause, skip and similar controls need Premium. Without Premium the song still shows on the island through **music from any app**.
- If nothing is playing, start a song in Spotify; that's how the island finds the active device.
- **Yeniden bağlan** (reconnect) in Settings refreshes the permission in the browser.

</details>

<details>
<summary><b>Windows SmartScreen says "Windows protected your PC"</b></summary>

The installer isn't code-signed yet. Press **More info → Run anyway**. You can check that the file came from this repository by comparing its name with the Releases page.

</details>

<details>
<summary><b>Ada disappears during fullscreen games or videos</b></summary>

That's on purpose: with a fullscreen app in front, the island steps aside, and it still appears if Claude is waiting for permission. Turn it off with **Tam ekran uygulamalarda gizlen** (hide in fullscreen apps) in Settings.

</details>

<details>
<summary><b>Diagnostic report: what to attach when reporting a problem?</b></summary>

Right-click the tray icon → **Sorun giderme → Tanı raporu oluştur** (Troubleshooting → Create diagnostic report). `ada-tani.txt` is written to your desktop with the version, window state and recent events (no passwords or Spotify keys). Attach it to a [bug report](https://github.com/suleymannsahan/SESIsland/issues/new?template=hata.yml).

For Claude Desktop issues, **Desktop tanılama dosyası oluştur** (`ada-tanilama.txt`) in the same menu also helps.

</details>

## Privacy

- Ada has no server, asks for no account and sends no usage data.
- **The voice assistant** listens only while you have it on. Sound with speech in it goes to Deepgram (or Groq as a backup you choose) with your own key. Ada keeps no recordings.
- **Free-form requests** go to your own Claude account. If you allow screen use, the names of the buttons in front and, when needed, a screenshot go with them.
- **In calls** the computer's sound goes to Deepgram and the transcript to Claude; Ada's voice is made by Deepgram. Transcripts and reports stay on this computer.
- **Learning** shows your recent requests to your Claude account once a day. You can turn it off.
- Claude hooks only talk inside your computer (`127.0.0.1`).
- The Spotify sign-in token is kept in Windows' encrypted store; your password never reaches Ada.
- The usage limit is asked only of `api.anthropic.com`, with the login Claude Code saved on this computer.
- Clipboard history is never written to disk.
- For the audio bars, the computer's sound is only listened to in the moment; nothing is recorded or sent.
- The calendar is read directly from the iCal address you give; events are kept in memory only.
- The token chart is read from Claude Code's logs on this computer and sent nowhere.
- The colour picker's screenshot is never saved; it is gone once you pick.
- Other network requests: `lrclib.net` for lyrics, `mymemory.translated.net` if translation is on, `open-meteo.com` for weather (only your chosen city's location), `api.github.com` and `github.com` for updates.

## Development

```bash
git clone https://github.com/suleymannsahan/SESIsland.git
cd SESIsland
npm install
npm start          # run in development mode
npm test           # unit tests (also run on Linux / macOS)
npm run dist       # Windows installer + zip (needs Wine on Linux)
```

GitHub Actions runs the tests on every push. A version tag (`git tag v0.7.0 && git push origin v0.7.0`) builds the installer, attaches it to Releases and fills the release notes from [`CHANGELOG.md`](CHANGELOG.md). To contribute: [`CONTRIBUTING.md`](CONTRIBUTING.md).

<details>
<summary>Project structure</summary>

```
src/main.js              main process: window, tray, shortcuts, modules
src/preload.js           bridge between the UI and the main process
src/server.js            Claude Code hook server (127.0.0.1:47821)
src/hooks.js             ~/.claude/settings.json setup
src/describe.js          turns tool calls into short labels
src/desktop-watcher.js   Claude Desktop watcher (UI Automation)
src/usage.js             Claude usage limit (5-hour / weekly)
src/spotify.js           Spotify Web API (PKCE)
src/media.js             Windows media sessions (YouTube, VLC, Media Player…)
src/lyrics.js            LRCLIB lyrics + translation
src/volume.js            Windows master volume
src/pomodoro.js          Pomodoro      src/stopwatch.js  stopwatch
src/stats.js             daily summary src/store.js      small JSON store
src/calendar.js          Google Calendar (iCal) and recurring events
src/clip.js              clipboard history (memory only)
src/shelf.js             file shelf
src/serial.js            serial port monitor
src/system.js            CPU, memory, NVIDIA GPU
src/winctl.js            fullscreen detection, bring window to front
src/updater.js           version check against GitHub Releases, download and install
src/timers.js            timers and alarms      src/apps.js  Start menu apps
src/weather.js           weather (Open-Meteo)
src/tokens.js            Claude Code daily token count
src/plugins.js           plugins (ada-plugin://)   src/plugins-example/  exchange-rate plugin
src/wallpaper.js         the wallpaper colour under the island
src/picker/              colour picker window
src/renderer/            island UI: core.js + tab-*.js, palette.js (command bar),
                         viz.js (audio bars), devices.js, extras.js (colour, QR),
                         calc.js, electronics.js, timeparse.js, sounds.js (sound packs), settings
scripts/*.ps1            Windows helpers: UI Automation, media, volume, serial port,
                         camera/microphone (privacy), Bluetooth battery, window
test/                    unit tests (node --test)
```
</details>

## Thanks

- [twocode.nl](https://twocode.nl) — for the inspiration.
- [Deepgram](https://deepgram.com) — live speech recognition and Ada's voice in calls.
- [YouTube Music Desktop App](https://github.com/ytmdesktop/ytmdesktop) and [VB-CABLE](https://vb-audio.com/Cable/).
- [LRCLIB](https://lrclib.net) — free, community-run synced lyrics.
- [MyMemory](https://mymemory.translated.net) — lyrics translation.
- [Electron](https://www.electronjs.org) and [electron-builder](https://www.electron.build).

<br>

<div align="center">

MIT · Süleyman Emre Şahan

<sub>Songs, projects and classes in the screenshots are examples.</sub>

</div>
