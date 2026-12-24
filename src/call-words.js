'use strict';
// What is said to Ada about a call: starting one ("Ahmet'le teslim tarihini benim yerime konuş") and the
// few words that count while one is running. Everything else said during a call is not a command.
const { fold } = require('./voice-intents');

const TALK = '(?:konus|gorus)(?:ur musun|abilir misin|sana|)';
const strip = (s) => s.replace(/^[\s,.:;]+|[\s,.:;!?]+$/g, '').trim();

/** -> { who, goal } or null */
function callOf(text) {
  const t = strip(String(text || ''));
  const f = fold(t);
  if (/^(?:gorusmeyi (?:sen )?devral|gorusmeye (?:sen )?gir|gorusme(?:ler)?(?:i|imi|lerimi|leri)? (?:ac|goster)|(?:gorusme|konusma) (?:penceresini|asistanini) ac)$/.test(f)) return { who: '', goal: '' };
  if (!new RegExp(`\\byerime\\b.*\\b${TALK}$|^${TALK} (?:benim )?yerime$`).test(f)) return null;
  // the same cuts on the words as they were said (fold keeps the number of words)
  const ws = t.split(/\s+/);
  const fw = ws.map((w) => fold(w));
  let end = fw.length;
  while (end > 0 && /^(?:konus|gorus|konusur|gorusur|konusabilir|gorusebilir|konussana|gorussene|musun|misin)$/.test(fw[end - 1])) end--;
  const keep = ws.slice(0, end).filter((_w, i) => !/^(?:yerime)$/.test(fw[i]) && !(/^benim$/.test(fw[i]) && fw[i + 1] === 'yerime'));
  let rest = strip(keep.join(' '));
  let who = '';
  const m = /^(.{2,40}?)(?:['’](?:y?l[ae])|\s+(?:ile|beyle|hanımla|hocayla|hocamla))(?=\s|$)[\s,]*/iu.exec(rest);
  if (m) { who = m[0].replace(/['’]y?l[ae][\s,]*$/iu, '').replace(/\s+ile[\s,]*$/iu, '').replace(/(bey|hanım|hoca|hocam)[ly]+[ae][\s,]*$/iu, '$1').trim(); rest = strip(rest.slice(m[0].length)); }
  return { who, goal: rest ? `${rest[0].toLocaleUpperCase('tr')}${rest.slice(1)} konuş.` : '' };
}

/** during a call: { do: 'start' | 'end' | 'mine' | 'yours' | 'tell', text } or null */
function duringCall(text) {
  const t = strip(String(text || '').replace(/^\s*ada\b[\s,.:!]*/iu, ''));
  const f = fold(t);
  if (/^(?:gorusmeyi|konusmayi) (?:baslat|baslatabilirsin)$/.test(f)) return { do: 'start' };
  if (/^(?:gorusmeyi|konusmayi|aramayi) (?:bitir|sonlandir|kapat)$/.test(f)) return { do: 'end' };
  if (/^(?:ben (?:devralayim|konusayim|konusacagim|devraliyorum)|(?:gorusmeyi|sozu) ben (?:aliyorum|devraliyorum))$/.test(f)) return { do: 'mine' };
  if (/^(?:sen (?:devam et|konus|devral)|gorusmeyi sana birakiyorum)$/.test(f)) return { do: 'yours' };
  const m = /^(?:ona )?(?:şunu|sunu)\s+(söyle|sor|ilet)[\s,:.]+(.{2,})$/iu.exec(t);
  if (m) return { do: 'tell', text: `${/sor/i.test(m[1]) ? 'Şunu sor' : 'Şunu söyle'}: ${m[2]}` };
  return null;
}

module.exports = { callOf, duringCall };
