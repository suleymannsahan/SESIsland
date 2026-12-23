'use strict';
// Local HTTP server that receives Claude Code hook events and keeps session state.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const { describeTool, permissionDetail, lastAssistantText } = require('./describe');

const STALE_MS = 30 * 60 * 1000;
const DONE_LINGER_MS = 9000;
const ASK_TIMEOUT_MS = 60 * 1000;
const RISK_MAX_MS = 5 * 60 * 1000;   // how long a step that can't be taken back waits for "Evet"
const REPLY_MAX_MS = 68 * 1000;   // the Stop hook's curl gives up after 75 s

class HookServer extends EventEmitter {
  constructor(port) {
    super();
    this.port = port;
    this.sessions = new Map();     // id -> session
    this.pending = new Map();      // reqId -> { req: publicData, res, sessionId }
    this.seq = 0;
    this.http = null;
    this.timer = null;
    this.voiceIds = new Set();     // sessions started by the voice assistant (it shows them itself)
    this.voiceAuto = false;        // the assistant works without asking (see voice.js)
    this.risk = null;              // (tool, input) -> { kind, title, detail, key } | null, see voice-risk.js
    this.riskOk = new Set();       // what the user said yes to, until the sentence is done
    this.replies = new Map();      // sessionId -> { res, until, started, timer }
    this.replyWindow = 15;         // seconds a finished session waits for a reply (0 = off)
  }

  start() {
    this.http = http.createServer((req, res) => this.handle(req, res));
    this.http.on('error', (e) => {
      if (e.code === 'EADDRINUSE') this.emit('error', new Error(`Port ${this.port} kullanımda · Ada zaten açık olabilir`));
      else this.emit('error', e);
    });
    this.http.listen(this.port, '127.0.0.1');
    this.timer = setInterval(() => this.sweep(), 30 * 1000);
  }

  stop() {
    clearInterval(this.timer);
    for (const id of [...this.pending.keys()]) this.answer(id, null);
    for (const id of [...this.replies.keys()]) this.releaseReply(id);
    if (this.http) this.http.close();
  }

  // ------------------------------------------------------------ http
  handle(req, res) {
    if (req.method === 'GET' && req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end('{"ok":true,"app":"ada"}');
    }
    if (req.method !== 'POST' || !req.url.startsWith('/hook')) {
      res.writeHead(404); return res.end();
    }
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (c) => { body += c; if (body.length > 5e6) req.destroy(); });
    req.on('end', () => {
      let ev;
      try { ev = JSON.parse(body); } catch { res.writeHead(400); return res.end('{}'); }
      try {
        if (/[?&]wait=risk\b/.test(req.url)) return this.onRisk(ev, res);
        if (/[?&]wait=ask\b/.test(req.url)) return this.onAsk(ev, res);
        this.onHook(ev, res, { hold: /[?&]wait=reply\b/.test(req.url) });
      } catch (e) {
        this.emit('error', e);
        if (!res.headersSent) { res.writeHead(200); res.end('{}'); }
      }
    });
  }

  reply(res, obj = {}) {
    // a permission seen in Claude Desktop has no one waiting on the line
    if (!res || res.headersSent || res.writableEnded) return;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(obj));
  }

  // ------------------------------------------------------------ sessions
  session(ev) {
    const id = ev.session_id || 'bilinmeyen';
    let s = this.sessions.get(id);
    if (!s) {
      const cwd = ev.cwd || '';
      s = {
        id,
        source: 'code',
        project: cwd ? path.basename(cwd) : 'Claude Code',
        cwd,
        status: 'idle',
        activity: '',
        lastMessage: '',
        question: null,
        tools: 0,
        startedAt: Date.now(),
        updatedAt: Date.now(),
      };
      if (this.voiceIds.has(id)) { s.voice = true; s.project = 'Asistan'; }
      this.sessions.set(id, s);
    }
    s.updatedAt = Date.now();
    if (ev.transcript_path) s.transcript = ev.transcript_path;
    return s;
  }

  onHook(ev, res, opts = {}) {
    const name = ev.hook_event_name;
    const s = this.session(ev);
    // anything new from this session ends a waiting quick reply
    if (name !== 'Stop' && name !== 'SubagentStop' && this.replies.has(s.id)) this.releaseReply(s.id);

    switch (name) {
      case 'SessionStart':
        s.status = 'idle';
        s.activity = 'Oturum başladı';
        break;

      case 'UserPromptSubmit':
        s.status = 'working';
        s.activity = 'Düşünüyor…';
        s.prompt = (ev.prompt || '').slice(0, 200);
        s.question = null;
        clearTimeout(s.doneTimer);
        break;

      case 'PreToolUse':
        // A question waiting on the island keeps the session in the question state.
        s.status = s.question && s.question.askId ? 'question' : 'working';
        s.activity = describeTool(ev.tool_name, ev.tool_input);
        s.tools += 1;
        if (ev.tool_name === 'AskUserQuestion' && !(s.question && s.question.askId)) {
          s.status = 'question';
          const q = (ev.tool_input && ev.tool_input.questions && ev.tool_input.questions[0]) || {};
          s.question = {
            text: q.question || 'Claude bir soru soruyor',
            options: (q.options || []).map((o) => o.label).slice(0, 4),
          };
            this.emit('event', { type: 'question', sessionId: s.id, project: s.project, summary: s.question.text });
        }
        break;

      case 'PostToolUse':
        if (s.status !== 'done') s.status = 'working';
        if (s.question) s.question = null;
        this.clearPendingFor(s.id, true);
        break;

      case 'PermissionRequest': {
        // Working without asking: Claude Code's own check already lets ordinary steps through. What it
        // stops as risky stays undone and Claude says so; nothing is allowed blindly here.
        if (s.voice && this.voiceAuto) { this.reply(res); return; }
        s.status = 'waiting';
        const reqId = `r${++this.seq}`;
        const pub = {
          id: reqId,
          sessionId: s.id,
          project: s.project,
          source: 'code',
          voice: !!s.voice,
          tool: ev.tool_name,
          title: describeTool(ev.tool_name, ev.tool_input),
          detail: permissionDetail(ev.tool_name, ev.tool_input),
          at: Date.now(),
        };
        this.pending.set(reqId, { pub, res, sessionId: s.id });
        // If Claude Code gives up (answered in the terminal, timeout, Ctrl+C) curl closes the socket.
        res.on('close', () => {
          if (this.pending.has(reqId)) { this.pending.delete(reqId); this.afterPermission(s); this.push(); }
        });
        this.emit('event', { type: 'permission', sessionId: s.id, project: s.project, summary: pub.title });
        this.push();
        return; // reply later
      }

      case 'Notification':
        if (/waiting for your input/i.test(ev.message || '') && s.status !== 'done') {
          s.status = 'idle';
          s.activity = 'Senden yanıt bekliyor';
        }
        break;

      case 'Stop':
      case 'SubagentStop':
        if (name === 'SubagentStop') break;
        this.clearPendingFor(s.id);
        s.status = 'done';
        s.question = null;
        s.lastMessage = lastAssistantText(s.transcript) || s.lastMessage;
        s.activity = 'Tamamlandı';
        s.replyUntil = 0;
        // the assistant shows and reads its own answer: no card, and no waiting for a reply
        if (s.voice) { s.status = 'idle'; break; }
        if (opts.hold && this.replyWindow > 0 && s.source === 'code') {
          this.releaseReply(s.id);
          const r = { res, started: Date.now(), until: Date.now() + this.replyWindow * 1000, timer: null };
          r.timer = setTimeout(() => this.releaseReply(s.id), this.replyWindow * 1000);
          this.replies.set(s.id, r);
          res.on('close', () => {
            if (this.replies.get(s.id) !== r) return;
            clearTimeout(r.timer);
            this.replies.delete(s.id);
            s.replyUntil = 0;
            this.push();
          });
          s.replyUntil = r.until;
        }
        this.emit('event', { type: 'done', sessionId: s.id, project: s.project, summary: s.lastMessage, replyUntil: s.replyUntil });
        clearTimeout(s.doneTimer);
        s.doneTimer = setTimeout(() => {
          if (s.status === 'done') { s.status = 'idle'; s.activity = 'Hazır'; this.push(); }
        }, Math.max(DONE_LINGER_MS, s.replyUntil ? s.replyUntil - Date.now() : 0));
        if (s.replyUntil) { this.push(); return; } // answered when the reply window closes
        break;

      case 'SessionEnd':
        this.releaseReply(s.id);
        this.clearPendingFor(s.id);
        this.sessions.delete(s.id);
        break;

      default:
        break;
    }
    this.reply(res);
    this.push();
  }

  // The assistant works without asking, but a step that can't be taken back (delete, send, pay) waits
  // here for one "Evet". No answer means no.
  onRisk(ev, res) {
    const s = this.session(ev);
    const r = s.voice && this.risk ? this.risk(ev.tool_name, ev.tool_input || {}) : null;
    if (!r || this.riskOk.has(r.key)) return this.reply(res);
    s.status = 'waiting';
    const reqId = `r${++this.seq}`;
    const pub = { id: reqId, sessionId: s.id, project: s.project, source: 'code', voice: true, risk: r.kind, tool: ev.tool_name, title: r.title, detail: r.detail, at: Date.now() };
    const timer = setTimeout(() => this.answer(reqId, 'late'), RISK_MAX_MS);
    this.pending.set(reqId, { pub, res, sessionId: s.id, timer, key: r.key });
    res.on('close', () => { if (this.pending.has(reqId)) { clearTimeout(timer); this.pending.delete(reqId); this.afterPermission(s); this.push(); } });
    this.emit('event', { type: 'permission', sessionId: s.id, project: s.project, summary: r.title });
    this.emit('risk', pub);
    this.push();
    return undefined;
  }

  /** The same question for Ada's own screen tools, asked by Ada itself, so it does not depend on Claude
   *  Code running the hook. One "Evet" is good for one step. onClose(f): f runs if Claude gives up. */
  guard(sessionId, tool, input, onClose = () => {}) {
    const r = this.risk ? this.risk(tool, input) : null;
    if (!r) return Promise.resolve();
    if (this.riskOk.delete(r.key)) return Promise.resolve();
    return new Promise((resolve, reject) => {
      let gone = () => {};
      const res = { headersSent: false, writableEnded: false, writeHead() {}, on: (_e, f) => { gone = f; },
        end: (b) => { const o = JSON.parse(b).hookSpecificOutput; this.riskOk.delete(r.key); if (!o || o.permissionDecision === 'allow') resolve(); else reject(new Error(o.permissionDecisionReason)); } };
      onClose(() => { gone(); reject(new Error('Vazgeçildi')); });
      this.voiceIds.add(sessionId);
      this.onRisk({ session_id: sessionId, hook_event_name: 'PreToolUse', tool_name: tool, tool_input: input }, res);
    });
  }

  /** the step that is waiting for "Evet" right now */
  riskNow() { const p = [...this.pending.values()].find((x) => x.pub.risk); return p ? p.pub : null; }

  // AskUserQuestion: hold the hook until the question is answered on the island (or released).
  onAsk(ev, res) {
    if (ev.hook_event_name !== 'PreToolUse' || ev.tool_name !== 'AskUserQuestion') return this.reply(res);
    const s = this.session(ev);
    const questions = ((ev.tool_input && ev.tool_input.questions) || []).slice(0, 4).map((q) => ({
      question: String(q.question || ''),
      header: String(q.header || ''),
      multiSelect: !!q.multiSelect,
      options: (q.options || []).slice(0, 6).map((o) => ({ label: String(o.label || ''), description: String(o.description || '') })),
    }));
    if (!questions.length) return this.reply(res);
    const askId = `a${++this.seq}`;
    this.asks = this.asks || new Map();
    // If nobody answers on the island within a minute, let the terminal ask as usual.
    const timer = setTimeout(() => this.answerAsk(askId, null), ASK_TIMEOUT_MS);
    this.asks.set(askId, { res, sessionId: s.id, input: ev.tool_input, timer });
    s.status = 'question';
    s.question = { askId, text: questions[0].question, options: questions[0].options.map((o) => o.label), questions, until: Date.now() + ASK_TIMEOUT_MS };
    res.on('close', () => {
      if (this.asks.has(askId)) {
        this.asks.delete(askId);
        if (s.question && s.question.askId === askId) s.question = { ...s.question, askId: null };
        this.push();
      }
    });
    this.emit('event', { type: 'question', sessionId: s.id, project: s.project, summary: questions[0].question });
    this.push();
  }

  /** answers: { [question text]: "label" | ["label", ...] } or null to answer in the terminal. */
  answerAsk(askId, answers) {
    const a = this.asks && this.asks.get(askId);
    if (!a) return false;
    this.asks.delete(askId);
    clearTimeout(a.timer);
    const s = this.sessions.get(a.sessionId);
    if (!answers) {
      this.reply(a.res, {});
      if (s && s.question) s.question = { ...s.question, askId: null };
    } else {
      const flat = Object.fromEntries(Object.entries(answers).map(([k, v]) => [k, Array.isArray(v) ? v.join(', ') : String(v)]));
      this.reply(a.res, {
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'allow',
          updatedInput: { ...a.input, answers: flat },
        },
      });
      if (s) { s.question = null; s.status = 'working'; s.activity = 'Yanıtın iletildi'; }
    }
    this.push();
    return true;
  }

  // ------------------------------------------------------------ quick reply after Stop
  releaseReply(sessionId) {
    const r = this.replies.get(sessionId);
    if (!r) return false;
    this.replies.delete(sessionId);
    clearTimeout(r.timer);
    this.reply(r.res, {});
    const s = this.sessions.get(sessionId);
    if (s) s.replyUntil = 0;
    this.push();
    return true;
  }

  /** The user is typing a reply: keep the window open a while longer. Returns the new deadline. */
  holdReply(sessionId) {
    const r = this.replies.get(sessionId);
    if (!r) return 0;
    r.until = Math.min(r.started + REPLY_MAX_MS, Date.now() + 60 * 1000);
    clearTimeout(r.timer);
    r.timer = setTimeout(() => this.releaseReply(sessionId), Math.max(0, r.until - Date.now()));
    const s = this.sessions.get(sessionId);
    if (s) s.replyUntil = r.until;
    this.push();
    return r.until;
  }

  /** Sends Claude back to work with the user's text (the Stop hook blocks with it as the reason). */
  sendReply(sessionId, text) {
    const r = this.replies.get(sessionId);
    const msg = String(text || '').trim().slice(0, 4000);
    if (!r || !msg) return false;
    this.replies.delete(sessionId);
    clearTimeout(r.timer);
    this.reply(r.res, { decision: 'block', reason: `Kullanıcı Ada üzerinden yanıt verdi: ${msg}` });
    const s = this.sessions.get(sessionId);
    if (s) {
      clearTimeout(s.doneTimer);
      s.status = 'working';
      s.activity = 'Yanıtın iletildi';
      s.prompt = msg.slice(0, 200);
      s.replyUntil = 0;
    }
    this.push();
    return true;
  }

  /** A sentence is done (or was stopped): the assistant's session rests until the next one. */
  idleVoice(id) {
    const s = this.sessions.get(id);
    if (!s || !this.voiceIds.has(id)) return;
    this.clearPendingFor(id);
    this.riskOk.clear();
    s.status = 'idle';
    s.activity = '';
    s.question = null;
    this.push();
  }

  /** The assistant's Claude process ended or was stopped (a killed one sends no SessionEnd). */
  endVoice(id) {
    if (!this.voiceIds.has(id)) return;
    this.clearPendingFor(id);
    this.sessions.delete(id);
    this.push();
  }

  afterPermission(s) {
    const stillWaiting = [...this.pending.values()].some((p) => p.sessionId === s.id);
    if (!stillWaiting && s.status === 'waiting') s.status = 'working';
  }

  // keepRisk: another step ended while one still waits for its "Evet"
  clearPendingFor(sessionId, keepRisk) {
    for (const [id, p] of this.pending) {
      if (p.sessionId === sessionId && !(keepRisk && p.pub.risk)) this.answer(id, null);
    }
    for (const [id, a] of (this.asks || new Map())) {
      if (a.sessionId === sessionId) this.answerAsk(id, null);
    }
  }

  // decision: 'allow' | 'deny' | 'ask' (= let the terminal ask)
  decide(reqId, decision) {
    this.answer(reqId, decision);
  }

  answer(reqId, decision) {
    const p = this.pending.get(reqId);
    if (!p) return;
    this.pending.delete(reqId);
    clearTimeout(p.timer);
    let out = {};
    if (p.pub.risk) {
      if (decision === 'allow') this.riskOk.add(p.key);
      const why = decision === 'late' ? 'Kullanıcı beş dakika içinde cevap vermedi, bu adım yapılmadı. Başka yoldan deneme; neyin beklediğini söyle ve bitir.' : 'Kullanıcı bu adıma hayır dedi. Başka yoldan deneme; yapılmadığını kısaca söyle.';
      out = { hookSpecificOutput: { hookEventName: 'PreToolUse', ...(decision === 'allow' ? { permissionDecision: 'allow', permissionDecisionReason: 'Kullanıcı onayladı.' } : { permissionDecision: 'deny', permissionDecisionReason: why }) } };
    } else if (decision === 'allow') {
      out = { hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'allow' } } };
    } else if (decision === 'deny') {
      out = { hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'deny', message: 'Kullanıcı Ada üzerinden reddetti.' } } };
    }
    this.reply(p.res, out);
    const s = this.sessions.get(p.sessionId);
    if (s) {
      this.afterPermission(s);
      if (decision === 'deny') s.activity = 'İzin reddedildi';
    }
    this.push();
  }

  dismiss(sessionId) {
    const s = this.sessions.get(sessionId);
    if (s && s.status === 'done') { s.status = 'idle'; s.activity = 'Hazır'; this.push(); }
  }

  // ------------------------------------------------------------ Claude Desktop (chat)
  desktopState(st) {
    const id = 'desktop';
    if (st.state === 'gone') {
      this.sessions.delete(id);
      this.pending.delete('desktop:1');
      return this.push();
    }
    let s = this.sessions.get(id);
    if (!s) {
      s = { id, source: 'desktop', project: 'Claude Desktop', status: 'idle', activity: 'Hazır', lastMessage: '', tools: 0, startedAt: Date.now(), updatedAt: Date.now() };
      this.sessions.set(id, s);
    }
    const prev = s.status;
    s.updatedAt = Date.now();
    if (st.title) s.project = st.title;

    if (st.state === 'permission') {
      s.status = 'waiting';
      s.activity = 'İzin istiyor';
      if (!this.pending.has('desktop:1')) {
        const pub = {
          id: 'desktop:1',
          sessionId: id,
          project: s.project,
          source: 'desktop',
          tool: 'Claude Desktop',
          title: st.prompt ? `${st.prompt} · kullanmak istiyor` : 'Bir araç kullanmak için izin istiyor',
          detail: st.prompt ? '' : [...new Set(st.buttons || [])].slice(0, 6).join('  ·  '),
          at: Date.now(),
        };
        this.pending.set('desktop:1', { pub, res: null, sessionId: id });
        this.emit('event', { type: 'permission', sessionId: id, project: s.project, summary: pub.title });
      }
    } else {
      this.pending.delete('desktop:1');
      if (st.state === 'working') {
        s.question = null;
        s.status = 'working';
        s.activity = 'Yanıt yazıyor…';
      } else if (st.state === 'question') {
        if (s.status !== 'question') {
          s.status = 'question';
          s.activity = 'Senden yanıt bekliyor';
          s.question = { text: 'Claude senden bir yanıt bekliyor', options: [] };
          this.emit('event', { type: 'question', sessionId: id, project: s.project, summary: s.question.text });
        }
      } else if (st.state === 'idle') {
        s.question = null;
        if (prev === 'working' || prev === 'waiting' || prev === 'question') {
          s.status = 'done';
          s.activity = 'Tamamlandı';
          // Claude Desktop has no hook to wait on: a reply is typed into its window instead
          const until = this.replyWindow > 0 ? Date.now() + this.replyWindow * 1000 : 0;
          this.emit('event', { type: 'done', sessionId: id, project: s.project, summary: 'Yanıt hazır.', replyUntil: until, desktop: true });
          clearTimeout(s.doneTimer);
          s.doneTimer = setTimeout(() => { if (s.status === 'done') { s.status = 'idle'; s.activity = 'Hazır'; this.push(); } }, DONE_LINGER_MS);
        } else if (s.status !== 'done') {
          s.status = 'idle';
          s.activity = 'Hazır';
        }
      }
    }
    this.push();
  }

  clearDesktopPermission() {
    this.pending.delete('desktop:1');
    const s = this.sessions.get('desktop');
    if (s && s.status === 'waiting') { s.status = 'working'; s.activity = 'Yanıt yazıyor…'; }
    this.push();
  }

  // ------------------------------------------------------------ state
  sweep() {
    const now = Date.now();
    for (const [id, s] of this.sessions) {
      if (s.source === 'code' && now - s.updatedAt > STALE_MS && ![...this.pending.values()].some((p) => p.sessionId === id)) {
        this.sessions.delete(id);
      }
    }
    this.push();
  }

  snapshot() {
    const sessions = [...this.sessions.values()]
      .map(({ doneTimer, transcript, ...rest }) => rest)
      .sort((a, b) => b.updatedAt - a.updatedAt);
    const permissions = [...this.pending.values()].map((p) => p.pub).sort((a, b) => a.at - b.at);
    return { sessions, permissions };
  }

  push() { this.emit('state', this.snapshot()); }

  // ------------------------------------------------------------ demo (tray → Test bildirimi)
  demo() {
    const fake = (ev) => this.onHook(ev, { headersSent: false, writableEnded: false, writeHead() {}, end() {}, on() {} });
    const sid = 'demo-' + Date.now();
    const base = { session_id: sid, cwd: 'C:/Users/emre/projeler/ada-demo' };
    fake({ ...base, hook_event_name: 'UserPromptSubmit', prompt: 'README dosyasını güncelle' });
    setTimeout(() => fake({ ...base, hook_event_name: 'PreToolUse', tool_name: 'Read', tool_input: { file_path: 'C:/proj/README.md' } }), 1200);
    setTimeout(() => fake({ ...base, hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_input: { file_path: 'C:/proj/README.md' } }), 2600);
    setTimeout(() => {
      const reqId = `r${++this.seq}`;
      const s = this.sessions.get(sid);
      if (!s) return;
      s.status = 'waiting';
      const pub = {
        id: reqId, sessionId: sid, project: s.project, source: 'code', tool: 'Bash',
        title: describeTool('Bash', { command: 'npm run build' }),
        detail: permissionDetail('Bash', { command: 'npm run build && npm test' }), at: Date.now(),
      };
      this.pending.set(reqId, {
        pub, sessionId: sid,
        res: { headersSent: false, writableEnded: false, writeHead() {}, end: () => {
          setTimeout(() => {
            s.lastMessage = 'README güncellendi: kurulum adımları ve ekran görüntüleri eklendi.';
            fake({ ...base, hook_event_name: 'Stop' });
          }, 1500);
        } },
      });
      this.emit('event', { type: 'permission', sessionId: sid, project: s.project, summary: pub.title });
      this.push();
    }, 4200);
  }
}

module.exports = { HookServer };
