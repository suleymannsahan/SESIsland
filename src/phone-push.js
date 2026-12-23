'use strict';
// Notifications for paired phones (web push). The text is encrypted on this computer for that one
// phone; Apple's / Google's push service only carries it.
const webpush = require('web-push');

const HOSTS = /(?:^|\.)(?:push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/;

class PhonePush {
  /** store: the phones' store; vault: { encrypt, decrypt } for the signing key, or null */
  constructor(store, vault, { send = webpush.sendNotification } = {}) { this.store = store; this.vault = vault; this.post = send; }

  keys() {
    const s = this.store.get().push;
    if (s && this.vault) { try { return { publicKey: s.pub, privateKey: this.vault.decrypt(Buffer.from(s.key, 'base64')) }; } catch { /* made again below */ } }
    if (!this.vault) return null;
    const k = webpush.generateVAPIDKeys();
    // phones that signed up with an older key would not accept this one
    this.store.set({ push: { pub: k.publicKey, key: this.vault.encrypt(k.privateKey).toString('base64') }, devices: (this.store.get().devices || []).map(({ sub, ...d }) => d) });
    this.store.saveNow();
    return k;
  }

  /** The phone's subscription; only the push services phones really use are accepted. */
  subscribe(id, sub) {
    let u;
    try { u = new URL(sub.endpoint); } catch { throw new Error('Bildirim adresi geçersiz'); }
    const ok = u.protocol === 'https:' && !u.port && HOSTS.test(u.hostname) && sub.keys && /^[\w-]{20,200}=*$/.test(sub.keys.p256dh || '') && /^[\w-]{10,60}=*$/.test(sub.keys.auth || '');
    if (!ok) throw new Error('Bildirim adresi geçersiz');
    this.keys();   // made before the phone is noted: new keys forget older sign-ups
    this.set(id, { endpoint: u.href, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } });
  }

  set(id, sub) {
    this.store.set({ devices: (this.store.get().devices || []).map((d) => { const { sub: _old, ...rest } = d; return d.id !== id ? d : sub ? { ...rest, sub } : rest; }) });
    this.store.saveNow();
  }

  has(id) { return (this.store.get().devices || []).some((d) => d.id === id && d.sub); }

  /** ids: which phones ('' = all). Resolves to how many were reached. */
  async notify(ids, title, body, tag = 'ada') {
    const list = (this.store.get().devices || []).filter((d) => d.sub && (!ids || ids.includes(d.id)));
    const k = list.length ? this.keys() : null;
    if (!k) return 0;
    const text = JSON.stringify({ title: String(title).slice(0, 80), body: String(body || '').slice(0, 300), tag });
    const done = await Promise.all(list.map((d) => this.post(d.sub, text, { TTL: 3600, urgency: 'high', timeout: 15000, vapidDetails: { subject: 'https://github.com/suleymannsahan/SESIsland', ...k } })
      .then(() => 1, (e) => { if (e.statusCode === 404 || e.statusCode === 410) this.set(d.id, null); return 0; })));
    return done.reduce((a, b) => a + b, 0);
  }
}

module.exports = { PhonePush };
