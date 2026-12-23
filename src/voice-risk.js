'use strict';
// Which steps of the assistant can't be taken back? Deleting, sending something to somebody, paying,
// turning the computer off. Ada asks once before these, also when it otherwise works without asking.
// It looks at what a step does (the command, the button's name), so it does not depend on the model
// remembering to ask. It is a safety net, not a wall: Claude Code's own checks stay in place.
const { fold } = require('./voice-intents');

const KINDS = { delete: 'Silinecek', send: 'Gönderilecek', pay: 'Ödeme yapılacak', power: 'Bilgisayar kapanacak' };

const START = String.raw`(?:^|[\s;&|({"'\x60\/\\])`;
const COMMANDS = [
  ['delete', new RegExp(START + String.raw`(?:rm|rmdir|rd|del|erase|unlink|shred|diskpart|mkfs(?:\.\w+)?|format(?:\.com)?\s+[a-z]:)(?:\.exe)?(?=\s|$)`, 'i')],
  ['delete', /\b(?:Remove-\w+|Clear-(?:RecycleBin|Content|Disk)|Uninstall-\w+|Format-Volume)\b/i],
  ['delete', new RegExp(START + String.raw`ri\s+[^=]`)],
  ['delete', /(?:::|\.)Delete(?:Directory|File)?\(|\b(?:os\.(?:remove|unlink|rmdir)|shutil\.rmtree|rmSync|unlinkSync|send2trash)\b|\s-delete\b|\breg(?:\.exe)?\s+delete\b|\bwinget\s+(?:uninstall|remove)\b|\bDROP\s+(?:TABLE|DATABASE)\b/i],
  ['delete', /\bgit\s+(?:clean\b|reset\s+--hard|checkout\s+(?:--\s|\.)|restore\b|branch\s+-D\b|stash\s+(?:drop|clear))/],
  ['send', /\bgit\s+push\b|\b(?:npm|yarn|pnpm)\s+publish\b|\bSend-MailMessage\b|\bgh\s+(?:pr|issue|release|gist|repo)\s+(?:create|comment|merge|close|delete|edit)\b|\bsmtplib\b/i],
  ['send', /\bcurl(?:\.exe)?\b[^|;]*\s(?:-X\s*(?:POST|PUT|PATCH|DELETE)|--data\S*|-d|-F|--form|-T|--upload-file)\b|\b(?:Invoke-(?:RestMethod|WebRequest)|irm|iwr)\b[^|;]*-Method\s+['"]?(?:Post|Put|Patch|Delete)/i],
  ['power', /\b(?:Stop|Restart)-Computer\b|\bshutdown(?:\.exe)?\s+[\/-](?:s|r|h|p)\b/i],
];

// on folded text: button names and Claude's own few words about a step
const WORDS = [
  ['pay', /\b(?:satin al(?!d|in)\w*|siparis(?:i)? (?:ver|tamamla|onayla)\w*|odeme(?:yi)? (?:yap|tamamla|onayla)\w*|hemen ode|simdi ode|ode(?:yin?|r)?|buy(?: now)?|pay(?: now)?|purchase|place (?:your )?order|checkout|complete purchase|abone ol|subscribe)\b/],
  ['delete', /\b(?:sil(?:in|iyor|me|mek|sin)?|kalici olarak sil|tumunu sil|kaldir(?:iyor)?|(?:kutusunu|copu) bosalt|delete(?: forever| permanently)?|remove|uninstall|empty (?:trash|recycle bin))\b/],
  ['send', /\b(?:gonder(?:iyor|me|mek|ir|in)?|yolla(?:mak)?|yayinla(?:mak)?|teslim et|send(?: now)?|publish|submit|turn in|hand in|tweetle|post|reply all)\b/],
];

/** Text of a button or of a step ("Gönder", "Mesajı gönder") -> kind or '' */
function wordRisk(text) {
  const t = fold(text).replace(/[^a-z0-9]+/g, ' ').trim();
  // long names are content (a mail's subject), not a button
  if (!t || t.split(' ').length > 7) return '';
  // "Gönder ve sil" boxes, "silinenler", "gönderilenler" are places, and settings only mention it
  const hit = WORDS.find(([, re]) => re.test(t));
  return hit ? hit[0] : '';
}

const commandRisk = (cmd) => { const hit = COMMANDS.find(([, re]) => re.test(String(cmd || ''))); return hit ? hit[0] : ''; };

const clip = (s, n) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };

function stepRisk(st, nameOf) {
  const what = String(st.what || '');
  const did = st.do || st.kind;
  if (did === 'click') {
    const name = st.n !== undefined ? String(nameOf(st.n) || '') : String(st.name || '');
    const kind = wordRisk(name) || wordRisk(what);
    return kind ? { kind, label: name || what } : null;
  }
  if (did === 'keys') {
    const k = fold(st.keys).replace(/\s/g, '');
    if (k === 'shift+delete' || k === 'shift+del') return { kind: 'delete', label: what || 'Shift+Delete' };
    if (/^(?:ctrl\+)?enter$|^delete$|^del$|^space$|^ctrl\+d$|^alt\+s$/.test(k)) { const kind = wordRisk(what); return kind ? { kind, label: what } : null; }
  }
  // an Enter inside the text sends it in most chats
  if (did === 'type' && /\n/.test(String(st.text || ''))) { const kind = wordRisk(what); return kind ? { kind, label: what } : null; }
  return null;
}

/** tool call -> null | { kind, title, detail, key }. nameOf(n): the name of element n in Ada's list */
function risk(tool, input, nameOf = () => '') {
  const a = input || {};
  const make = (kind, label, detail) => ({ kind, title: `${KINDS[kind]}: ${clip(label, 70)}`, detail: String(detail || '').slice(0, 600), key: `${kind}|${tool}|${fold(label)}|${detail || ''}` });
  if (tool === 'Bash' || tool === 'PowerShell') {
    const kind = commandRisk(a.command);
    return kind ? make(kind, a.description || a.command, a.command) : null;
  }
  const own = /^mcp__ada__(\w+)$/.exec(tool || '');
  if (own) {
    const list = own[1] === 'steps' ? (Array.isArray(a.steps) ? a.steps : [])
      : [{ ...a, kind: { click: 'click', press_keys: 'keys', type_text: 'type' }[own[1]] }];
    const hits = list.map((s) => stepRisk(s, nameOf)).filter(Boolean);
    if (!hits.length) return null;
    const texts = list.filter((s) => (s.do || s.kind) === 'type' && s.text).map((s) => `Yazılacak: ${clip(s.text, 300)}`);
    return make(hits[0].kind, hits.map((h) => h.label).join(', '), texts.join('\n'));
  }
  // other connected tools (mail, chat, calendar…): go by the name
  const other = /^mcp__.+__([\w-]+)$/.exec(tool || '');
  if (other) {
    const n = other[1].toLowerCase().replace(/([a-z])-(?=[a-z])/g, '$1_');
    if (/(?:^|_)(?:get|list|search|read|find|fetch|query|draft)(?:_|$)|draft/.test(n)) return null;
    const kind = /(?:^|_)(?:delete|trash|remove|purge)(?:_|$)/.test(n) ? 'delete' : /(?:^|_)(?:pay|purchase|buy|order|checkout)(?:_|$)/.test(n) ? 'pay' : /(?:^|_)(?:send|reply|forward|post|publish|share|respond)(?:_|$)/.test(n) ? 'send' : '';
    if (!kind) return null;
    let detail = '';
    try { detail = JSON.stringify(a, null, 1); } catch { /* shown without it */ }
    return make(kind, other[1].replace(/[_-]+/g, ' '), detail);
  }
  return null;
}

module.exports = { risk, wordRisk, commandRisk, KINDS };
