'use strict';
// A bare Claude for work on a piece of text (translate, shorten, explain an error): no tools, no files,
// no hooks, so it answers quickly and can't do anything but write. It starts with the first request and
// stops by itself after a while.
const { spawn } = require('child_process');
const os = require('os');
const { findClaude } = require('./voice');
const { TEXT_SYSTEM } = require('./voice-plus');

const IDLE_MS = 10 * 60 * 1000;
const FRESH = 8;           // requests before it starts over, so old texts don't pile up

class TextClaude {
  constructor({ model = 'haiku', system = TEXT_SYSTEM } = {}) { this.model = model; this.system = system; this.c = null; this.queue = Promise.resolve(); }

  start() {
    if (this.c && !this.c.dead && this.c.used < FRESH) return this.c;
    this.stop();
    const f = findClaude();
    if (!f) throw new Error('Claude Code bulunamadı');
    const p = spawn(f.file, [...f.pre, '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--tools', '', '--strict-mcp-config',
      '--setting-sources', '', '--no-session-persistence', '--effort', 'low', '--model', this.model, '--system-prompt', this.system], { cwd: os.tmpdir(), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    const c = { p, used: 0, dead: false, done: null, err: '' };
    let buf = '';
    p.stdout.setEncoding('utf8').on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        let m;
        try { m = JSON.parse(line); } catch { continue; }
        if (m.type === 'result' && c.done) c.done(m.is_error || m.subtype !== 'success' ? { error: String(m.result || 'Claude bir hata verdi') } : { text: String(m.result || '') });
      }
    });
    p.stderr.setEncoding('utf8').on('data', (d) => { c.err = (c.err + d).slice(-600); });
    p.stdin.on('error', () => {});
    const gone = () => { if (c.dead) return; c.dead = true; if (c.done) c.done({ error: c.err.trim() || 'Claude kapandı' }); };
    p.on('error', gone);
    p.on('close', gone);
    this.c = c;
    return c;
  }

  /** the answer as it is, line breaks included */
  ask(prompt, ms = 45000) {
    const run = () => new Promise((resolve, reject) => {
      let c;
      try { c = this.start(); } catch (e) { reject(e); return; }
      clearTimeout(this.idle);
      const t = setTimeout(() => end({ error: 'Claude yanıt vermedi' }), ms);
      const end = (r) => {
        clearTimeout(t);
        c.done = null;
        c.used++;
        this.idle = setTimeout(() => this.stop(), IDLE_MS);
        if (this.idle.unref) this.idle.unref();
        if (r.error) { this.stop(); reject(new Error(/login|authentic/i.test(r.error) ? 'Claude Code\'a giriş yapılmamış' : r.error.slice(0, 200))); } else resolve(r.text.trim());
      };
      c.done = end;
      try { c.p.stdin.write(JSON.stringify({ type: 'user', message: { role: 'user', content: prompt } }) + '\n'); } catch (e) { end({ error: e.message }); }
    });
    const r = this.queue.then(run, run);
    this.queue = r.catch(() => {});
    return r;
  }

  stop() { clearTimeout(this.idle); const c = this.c; this.c = null; if (c && !c.dead) { c.dead = true; try { c.p.kill(); } catch { /* gone */ } } }
}

module.exports = { TextClaude };
