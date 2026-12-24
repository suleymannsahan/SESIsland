'use strict';
// The assistant's "eyes and hands": a small MCP server inside Ada that Claude Code connects to.
// It listens on 127.0.0.1 only, on a random port, and wants a secret made anew at every start.
// The work itself is done by scripts/screen.ps1; every step is announced so the island can show it.
const http = require('http');
const { randomBytes, timingSafeEqual } = require('crypto');

const what = { type: 'string', description: 'Ne yaptığını anlatan çok kısa Türkçe metin, kullanıcı bunu ekranda görür. Örnek: "Kaydet düğmesi"' };
const xy = { x: { type: 'integer', description: 'Son ekran görüntüsündeki yatay piksel' }, y: { type: 'integer', description: 'Son ekran görüntüsündeki dikey piksel' } };
const obj = (properties, required) => ({ type: 'object', properties, required, additionalProperties: false });
const n = { type: 'integer', minimum: 1, description: 'elements listesindeki numara (koordinat yerine)' };
const name = { type: 'string', description: 'Tıklanacak öğenin ekranda yazan adı; henüz açılmamış bir ekrandaysa görünmesi beklenir (n yerine)' };
const TOOLS = [
  { name: 'elements', description: 'Öndeki pencerenin düğme, kutu ve bağlantılarını numaralı liste olarak verir. Ekran görüntüsünden hızlı ve kesindir: önce bunu dene, liste boş ya da yetersizse look kullan.', inputSchema: obj({}, []) },
  { name: 'look', description: 'Ekranın görüntüsünü verir. İlk tıklamadan önce mutlaka çağır. screen verilmezse öndeki pencerenin ekranı.', inputSchema: obj({ screen: { type: 'integer', minimum: 0 } }, []) },
  { name: 'click', description: 'Listedeki n numaralı öğeye ya da x, y noktasına tıklar, sonra yeni durumu verir.', inputSchema: obj({ n, name, ...xy, button: { type: 'string', enum: ['left', 'right'] }, count: { type: 'integer', minimum: 1, maximum: 3 }, what }, ['what']) },
  { name: 'type_text', description: 'Odaktaki alana klavyeden yazar, sonra ekran görüntüsünü verir. Şifre alanına yazmaz.', inputSchema: obj({ text: { type: 'string', maxLength: 5000 }, what }, ['text', 'what']) },
  { name: 'press_keys', description: 'Tuşa ya da kısayola basar: "enter", "ctrl+s", "alt+tab", "win+d". Sonra ekran görüntüsünü verir.', inputSchema: obj({ keys: { type: 'string' }, what }, ['keys', 'what']) },
  { name: 'scroll', description: 'O noktada kaydırır; amount pozitifse yukarı, negatifse aşağı (en çok 20).', inputSchema: obj({ ...xy, amount: { type: 'integer', minimum: -20, maximum: 20 } }, ['x', 'y', 'amount']) },
  { name: 'drag', description: 'Bir noktadan diğerine sürükler.', inputSchema: obj({ ...xy, to_x: { type: 'integer' }, to_y: { type: 'integer' }, what }, ['x', 'y', 'to_x', 'to_y', 'what']) },
  { name: 'steps', description: 'EN HIZLI YOL: işin tamamını tek çağrıda yapar (uygulama aç, adıyla tıkla, yaz, tuşa bas) ve sonunda son durumu verir. Sonraki ekranlardaki öğeleri name ile ver, görünmeleri beklenir. Örnek: [{do:open_app,name:"Not Defteri"},{do:type,text:"merhaba"}]', inputSchema: obj({ steps: { type: 'array', minItems: 1, maxItems: 12, items: obj({ do: { type: 'string', enum: ['open_app', 'open_url', 'click', 'type', 'keys', 'scroll', 'wait'] }, n, name, url: { type: 'string' }, ...xy, button: { type: 'string', enum: ['left', 'right'] }, count: { type: 'integer', minimum: 1, maximum: 3 }, text: { type: 'string', maxLength: 5000 }, keys: { type: 'string' }, amount: { type: 'integer', minimum: -20, maximum: 20 }, ms: { type: 'integer', minimum: 0, maximum: 3000 }, what }, ['do', 'what']) } }, ['steps']) },
  { name: 'open_app', description: 'Başlat menüsündeki bir uygulamayı adıyla açar, sonra ekran görüntüsünü verir. Tıklayarak aramaktan hızlıdır.', inputSchema: obj({ name: { type: 'string' } }, ['name']) },
  { name: 'talk_for_me', description: 'Kullanıcı bir aramada ya da görüşmede onun yerine konuşmanı, sohbet etmeni isterse bunu çağır. Ada karşı taraf açınca kendisi konuşur, bitince rapor verir. Aramayı da sen başlatacaksan ÖNCE bunu çağır, sonra ara.', inputSchema: obj({ who: { type: 'string', maxLength: 120, description: 'Karşıdaki kişi, bilinmiyorsa boş' }, goal: { type: 'string', maxLength: 2000, description: 'Ne konuşulacağı, kullanıcının söylediği bütün ayrıntılarla. Konu vermediyse: serbestçe sohbet et' } }, ['who', 'goal']) },
  { name: 'open_url', description: 'Varsayılan tarayıcıda bir https adresi açar, sonra ekran görüntüsünü verir.', inputSchema: obj({ url: { type: 'string' } }, ['url']) },
];

class ScreenMcp {
  /** run(cmd) -> screen.ps1's answer; openApp(name) -> name or null; openUrl(url); onStep(text) */
  constructor({ run, list, openApp, openUrl, onStep, settle = 200, front, pick, risky, onAct, onTrail, guard, talk }) {
    Object.assign(this, { run, list, openApp, openUrl, settle });
    this.front = front || (async () => '');      // what is in front now, as one string (window and title)
    this.pick = pick || (() => null);            // (items, name) -> the item that fits the name best
    this.risky = risky || (() => false);         // is a button with this name one that can't be taken back?
    this.onStep = onStep || (() => {});
    this.onAct = onAct || (() => {});   // (true) just before the mouse or keyboard is used, (false) after
    this.onTrail = onTrail || (() => {});   // what was done, by name: { do: 'launch' | 'url' | 'press' | 'keys' | 'type' | 'other', … }
    this.guard = guard || (async () => {});  // (tool, input, onClose) throws when the user says no
    this.talk = talk || null;
    this.token = randomBytes(32).toString('hex');
    this.els = [];         // the last element list, physical pixels
    this.byList = false;   // Claude works with the list: answer with the list, not a picture
    this.shot = null;      // how the last picture maps to the real screen
    this.active = false;   // answers only while the assistant is working
    this.http = null;
    this.port = 0;
  }

  start() {
    return new Promise((resolve, reject) => {
      this.http = http.createServer((q, s) => this.handle(q, s));
      this.http.once('error', reject);
      this.http.listen(0, '127.0.0.1', () => { this.port = this.http.address().port; resolve(this.port); });
    });
  }

  stop() { if (this.http) this.http.close(); this.http = null; }

  config() {
    return { mcpServers: { ada: { type: 'http', alwaysLoad: true, url: `http://127.0.0.1:${this.port}/mcp`, headers: { Authorization: `Bearer ${this.token}` } } } };
  }

  allowed(req) {
    const got = Buffer.from(String(req.headers.authorization || ''));
    const want = Buffer.from(`Bearer ${this.token}`);
    return req.headers.host === `127.0.0.1:${this.port}` && !req.headers.origin && got.length === want.length && timingSafeEqual(got, want);
  }

  handle(req, res) {
    const end = (code, body) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(body ? JSON.stringify(body) : undefined); };
    if (!this.allowed(req)) return end(401);
    if (req.method === 'DELETE') return end(200);
    if (req.method !== 'POST') return end(405);
    let raw = '';
    req.setEncoding('utf8').on('data', (d) => { raw += d; if (raw.length > 1e6) req.destroy(); });
    req.on('end', async () => {
      let m;
      try { m = JSON.parse(raw); } catch { return end(400); }
      if (m.id === undefined) return end(202);
      const ok = (result) => end(200, { jsonrpc: '2.0', id: m.id, result });
      if (m.method === 'initialize') return ok({ protocolVersion: (m.params && m.params.protocolVersion) || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'ada', version: '1.0.0' } });
      if (m.method === 'ping') return ok({});
      if (m.method === 'tools/list') return ok({ tools: TOOLS });
      if (m.method !== 'tools/call') return end(200, { jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'yok' } });
      try { 
        const a = m.params.arguments || {};
        if (this.active) await this.guard(`mcp__ada__${m.params.name}`, a, (f) => res.on('close', () => { if (!res.writableEnded) f(); }));
        return ok(await this.call(m.params.name, a));
       } catch (e) { return ok({ isError: true, content: [{ type: 'text', text: this.explain(e) }] }); }
    });
  }

  explain(e) {
    const t = String((e && e.message) || e);
    if (t === 'password') return 'Bu bir şifre alanı. Şifre yazma; kullanıcıdan kendisinin yazmasını iste ve dur.';
    if (/blocked/.test(t)) return 'Windows girişi engelledi (yönetici penceresi olabilir). Kullanıcıya söyle.';
    if (/^key:/.test(t)) return `Bilinmeyen tuş: ${t.slice(4)}`;
    return t;
  }

  async do(cmd) {
    if (!this.active) throw new Error('Asistan durduruldu');
    const acts = cmd.c !== 'look';
    if (acts) this.onAct(true);
    let r;
    try { r = await this.run(cmd); } finally { if (acts) this.onAct(false); }
    if (!r.ok) throw new Error(r.error || 'Olmadı');
    return r;
  }

  // where to click: a number from the list, or a point in the last picture
  spot(a) {
    if (a.n === undefined) return this.real(a.x, a.y);
    const e = this.els[a.n - 1];
    if (!e) throw new Error('Listede bu numara yok · elements ile yenile');
    return { x: Math.round(e[2] + e[4] / 2), y: Math.round(e[3] + e[5] / 2) };
  }

  /** a click target: by number, by point, or by name (waited for, up to 6 s) */
  async target(a) {
    if (a.n !== undefined || !a.name) return { p: this.spot(a), a };
    const until = Date.now() + 6000;
    for (;;) {
      const r = this.list ? await this.list().catch(() => ({ ok: false })) : { ok: false };
      if (!this.active) throw new Error('Asistan durduruldu');
      const e = r.ok ? this.pick(r.items || [], String(a.name)) : null;
      if (e) {
        // the question before such a button was asked about the name Claude gave, not about this one
        if (this.risky(e[1]) && !this.risky(a.name) && !this.risky(a.what || '')) throw new Error(`Bulunan öğe ${JSON.stringify(String(e[1]))}. Bunu istiyorsan tam adıyla yeniden tıkla.`);
        this.els = [e];
        this.byList = true;
        return { p: { x: Math.round(e[2] + e[4] / 2), y: Math.round(e[3] + e[5] / 2) }, a: { ...a, n: 1 } };
      }
      if (Date.now() > until) throw new Error(`${JSON.stringify(String(a.name))} ekranda bulunamadı · elements ya da look ile bak`);
      await new Promise((ok) => setTimeout(ok, 150));
    }
  }

  /** opens something and goes on as soon as its window is there */
  async open(f, hint) {
    const was = await this.front().catch(() => '');
    await f();
    const low = (s) => String(s).toLocaleLowerCase('tr');
    const until = Date.now() + 5000;
    if (hint && low(was).includes(low(hint))) { await new Promise((r) => setTimeout(r, this.settle)); return; }
    while (Date.now() < until) {
      await new Promise((r) => setTimeout(r, 100));
      if (!this.active) throw new Error('Asistan durduruldu');
      const now = await this.front().catch(() => '');
      if (now && now !== was) break;
    }
    await new Promise((r) => setTimeout(r, this.settle));
  }

  async startApp(name) {
    let hit = null;
    await this.open(async () => { hit = await this.openApp(String(name || '')); if (!hit) throw new Error(`${JSON.stringify(String(name || ''))} adında bir uygulama bulunamadı`); this.onStep(`Açıyor · ${hit}`); }, name);
    this.onTrail({ do: 'launch', name: hit });
    return hit;
  }

  async startUrl(url) {
    const u = new URL(String(url));
    if (u.protocol !== 'https:') throw new Error('Sadece https adresleri açılır');
    this.onStep(`Açıyor · ${u.hostname}`);
    await this.open(() => this.openUrl(u.href));
    this.onTrail(u.href.length < 300 ? { do: 'url', url: u.href } : { do: 'other' });
  }

  /** name of element n in the last list */
  nameOf(i) { const e = this.els[i - 1]; return e ? String(e[1]) : ''; }
  // a click on a named element can be found again another day, a click on a point can't
  note(a) {
    const name = a.n === undefined ? '' : this.nameOf(a.n);
    this.onTrail(name ? { do: 'press', name, button: a.button === 'right' ? 'right' : 'left', count: a.count || 1, what: String(a.what || '') } : { do: 'other' });
  }

  async listing(note) {
    const r = this.list ? await this.list().catch((e) => ({ ok: false, error: e.message })) : { ok: false };
    if (!this.active) throw new Error('Asistan durduruldu');
    this.els = r.ok ? (r.items || []).slice(0, 120) : [];
    if (this.els.length < 3) { this.byList = false; return null; }
    this.byList = true;
    return { content: [{ type: 'text', text: `${note ? note + '. ' : ''}Öndeki pencere: ${JSON.stringify(String(r.title || '').slice(0, 120))}\n${this.els.map((e, i) => `${i + 1} ${e[0]} ${JSON.stringify(e[1])}`).join('\n')}` }] };
  }

  // picture coordinates -> physical pixels
  real(x, y) {
    const s = this.shot;
    if (!s) throw new Error('Önce look ile ekrana bak');
    if (!(x >= 0 && y >= 0 && x < s.w && y < s.h)) throw new Error(`Koordinat görüntünün dışında (${s.w}×${s.h})`);
    return { x: Math.round(s.ox + x / s.scale), y: Math.round(s.oy + y / s.scale) };
  }

  async picture(note, screen) {
    const s = await this.do({ c: 'look', screen: Number.isInteger(screen) ? screen : -1 });
    this.shot = s;
    return { content: [
      { type: 'text', text: `${note ? note + '. ' : ''}Ekran ${s.screen} (toplam ${s.screens}), görüntü ${s.w}×${s.h}. Öndeki pencere: ${JSON.stringify(String(s.title || '').slice(0, 120))}` },
      { type: 'image', data: s.jpg, mimeType: 'image/jpeg' },
    ] };
  }

  async after(note, wait = this.settle) {
    await new Promise((r) => setTimeout(r, wait));
    return (this.byList && await this.listing(note)) || this.picture(note);
  }

  async call(name, a) {
    if (!this.active) throw new Error('Asistan durduruldu');
    const w = String(a.what || '').slice(0, 60);
    switch (name) {
      case 'elements': {
        this.onStep('Düğmelere bakıyor');
        return (await this.listing('')) || this.picture('Bu pencere düğme listesi vermiyor, görüntüyü kullan');
      }
      case 'look': this.onStep('Ekrana bakıyor'); this.byList = false; return this.picture('', a.screen);
      case 'click': { const { p, a: hit } = await this.target(a); this.onStep(`Tıklıyor · ${w}`); await this.do({ c: 'click', ...p, button: a.button === 'right' ? 'right' : 'left', count: a.count || 1 }); this.note(hit); return this.after('Tıklandı'); }
      case 'type_text': this.onStep(`Yazıyor · ${w}`); await this.do({ c: 'type', text: String(a.text || '').slice(0, 5000) }); this.onTrail({ do: 'type' }); return this.after('Yazıldı');
      case 'press_keys': this.onStep(`${String(a.keys).slice(0, 30)} · ${w}`); await this.do({ c: 'keys', keys: String(a.keys || '') }); this.onTrail({ do: 'keys', keys: String(a.keys || ''), what: w }); return this.after('Basıldı');
      case 'scroll': { const p = this.real(a.x, a.y); this.onStep('Kaydırıyor'); await this.do({ c: 'scroll', ...p, n: a.amount }); this.onTrail({ do: 'other' }); return this.after('Kaydırıldı', 400); }
      case 'drag': { const p = this.real(a.x, a.y); const q = this.real(a.to_x, a.to_y); this.onStep(`Sürüklüyor · ${w}`); await this.do({ c: 'drag', ...p, x2: q.x, y2: q.y }); this.onTrail({ do: 'other' }); return this.after('Sürüklendi'); }
      case 'steps': {
        for (const st of (Array.isArray(a.steps) ? a.steps : []).slice(0, 12)) {
          const sw = String(st.what || '').slice(0, 60);
          if (st.do === 'open_app') await this.startApp(st.name);
          else if (st.do === 'open_url') await this.startUrl(st.url);
          else if (st.do === 'click') { const { p, a: hit } = await this.target(st); this.onStep(`Tıklıyor · ${sw}`); await this.do({ c: 'click', ...p, button: st.button === 'right' ? 'right' : 'left', count: st.count || 1 }); this.note(hit); }
          else if (st.do === 'type') { this.onStep(`Yazıyor · ${sw}`); await this.do({ c: 'type', text: String(st.text || '').slice(0, 5000) }); this.onTrail({ do: 'type' }); }
          else if (st.do === 'keys') { this.onStep(`${String(st.keys).slice(0, 30)} · ${sw}`); await this.do({ c: 'keys', keys: String(st.keys || '') }); this.onTrail({ do: 'keys', keys: String(st.keys || ''), what: sw }); }
          else if (st.do === 'scroll') { const p = this.real(st.x, st.y); this.onStep('Kaydırıyor'); await this.do({ c: 'scroll', ...p, n: st.amount || -3 }); this.onTrail({ do: 'other' }); }
          else if (st.do === 'wait') await new Promise((r) => setTimeout(r, Math.min(3000, Math.max(0, Number(st.ms) || 300))));
          else throw new Error('Bilinmeyen adım');
          if (!this.active) throw new Error('Asistan durduruldu');
          await new Promise((r) => setTimeout(r, Math.min(60, this.settle)));
        }
        return this.after('Adımlar yapıldı');
      }
      case 'talk_for_me': {
        if (!this.talk) throw new Error('Görüşme özelliği kapalı');
        this.onStep('Görüşmeye hazırlanıyor');
        const r = await this.talk(a);
        this.onTrail({ do: 'other' });
        return { content: [{ type: 'text', text: r.started ? 'Hazır: Ada karşı taraf konuşunca kendisi başlayacak. Kullanıcı aramayı da istediyse şimdi başlat, sonra işini bitir. Aramaya dokunma, kapatma.' : `Önce kullanıcının şu soruya cevabı gerekiyor: "${r.say}" Soruyu Ada sordu, cevabı o alacak. Aramayı başlatma, yalnızca "Cevabını bekliyorum" de.` }] };
      }
      case 'open_app': {
        const hit = await this.startApp(a.name);
        return this.after(`${hit} açıldı`, 0);
      }
      case 'open_url': {
        await this.startUrl(a.url);
        return this.after('Açıldı', 0);
      }
      default: throw new Error('Böyle bir araç yok');
    }
  }
}

module.exports = { ScreenMcp, TOOLS };
