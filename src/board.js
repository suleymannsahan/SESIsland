'use strict';
// "Kodu karta yükle": builds and uploads the project in the chosen folder with PlatformIO or arduino-cli,
// whichever the project is made for. Programs are started directly, without a shell.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const isFile = (f) => { try { return fs.statSync(f).isFile(); } catch { return false; } };
const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
const first = (l) => l.find(isFile) || '';
const inPath = (exe, env) => String(env.PATH || env.Path || '').split(path.delimiter).filter(Boolean).map((d) => path.join(d, exe));

function findPio(env = process.env, home = os.homedir()) {
  const x = process.platform === 'win32';
  const dir = path.join(home, '.platformio', 'penv', x ? 'Scripts' : 'bin');
  return first([path.join(dir, x ? 'pio.exe' : 'pio'), path.join(dir, x ? 'platformio.exe' : 'platformio'), ...inPath(x ? 'pio.exe' : 'pio', env)]);
}
function findArduino(env = process.env) {
  const exe = process.platform === 'win32' ? 'arduino-cli.exe' : 'arduino-cli';
  const inside = path.join('resources', 'app', 'lib', 'backend', 'resources', exe);
  return first([...inPath(exe, env), ...[env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Programs'), env.ProgramFiles, 'C:\\Program Files'].filter(Boolean).flatMap((d) => ['Arduino IDE', 'arduino-ide'].map((n) => path.join(d, n, inside)))]);
}

/** What kind of project is in the folder? { kind, baud, fqbn } or null */
function detect(dir) {
  const ini = read(path.join(dir, 'platformio.ini'));
  if (ini) return { kind: 'pio', baud: Number((/^\s*monitor_speed\s*=\s*(\d+)/m.exec(ini) || [])[1]) || 115200 };
  let list = [];
  try { list = fs.readdirSync(dir); } catch { return null; }
  // arduino-cli wants the sketch to have its folder's name
  const ino = list.find((f) => f.toLowerCase() === `${path.basename(dir)}.ino`.toLowerCase()) || list.find((f) => /\.ino$/i.test(f));
  if (!ino) return null;
  const code = read(path.join(dir, ino));
  const yaml = read(path.join(dir, 'sketch.yaml'));
  return { kind: 'arduino', baud: Number((/Serial\.begin\s*\(\s*(\d+)/.exec(code) || [])[1]) || 115200, fqbn: (/^\s*default_fqbn:\s*["']?([\w:.,=-]+)/m.exec(yaml) || [])[1] || '' };
}

/** { file, args } for the job. port: '' = found by itself (PlatformIO) */
function command(p, dir, { upload, port, fqbn }) {
  if (p.kind === 'pio') {
    const file = findPio();
    if (!file) throw new Error('PlatformIO bulunamadı');
    return { file, args: ['run', '-d', dir, ...(upload ? ['-t', 'upload', ...(port ? ['--upload-port', port] : [])] : [])] };
  }
  const file = findArduino();
  if (!file) throw new Error('Arduino IDE\'nin komut aracı bulunamadı');
  if (upload && !port) throw new Error('Kart bulunamadı · kabloyu kontrol et');
  return { file, args: ['compile', '-b', p.fqbn || fqbn || 'esp32:esp32:esp32', ...(upload ? ['-u', '-p', port] : []), dir] };
}

/** The lines that say what went wrong, for a person or for Claude. */
function trouble(out) {
  const lines = String(out || '').replace(/\u001b\[[\d;]*m/g, '').split(/\r?\n/).map((l) => l.trimEnd()).filter(Boolean);
  const bad = lines.filter((l) => /\berror\b|fatal|undefined reference|failed|not found|could not|no such|A fatal|exit status/i.test(l));
  return (bad.length ? bad.slice(0, 25) : lines.slice(-25)).join('\n').slice(0, 5000);
}
// what a crashing ESP32 or Arduino prints
const CRASH = /Guru Meditation|Backtrace:|abort\(\) was called|assert failed|Brownout detector|Stack smashing|panic'?ed|LoadProhibited|StoreProhibited|Task watchdog got triggered|flash read err/i;

function run({ file, args }, { cwd, onLine = () => {}, ms = 10 * 60 * 1000 } = {}) {
  let p = null;
  const done = new Promise((resolve) => {
    let out = '';
    try { p = spawn(file, args, { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, PYTHONIOENCODING: 'utf-8' } }); } catch (e) { resolve({ ok: false, out: e.message }); return; }
    const t = setTimeout(() => p.kill(), ms);
    const take = (d) => { out = (out + d).slice(-200000); const l = String(d).trim().split(/\r?\n/).pop(); if (l) onLine(l); };
    p.stdout.setEncoding('utf8').on('data', take);
    p.stderr.setEncoding('utf8').on('data', take);
    p.on('error', (e) => { clearTimeout(t); resolve({ ok: false, out: e.message }); });
    p.on('close', (code) => { clearTimeout(t); resolve({ ok: code === 0, out }); });
  });
  return { done, stop: () => { try { if (p) p.kill(); } catch { /* gone */ } } };
}

module.exports = { detect, command, trouble, run, CRASH, findPio, findArduino };
