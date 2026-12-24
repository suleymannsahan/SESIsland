'use strict';
// What is said to Ada about a call: starting one ("Ahmet'le teslim tarihini benim yerime konuş") and the
// few words that count while one is running. Everything else said during a call is not a command.
const { fold } = require('./voice-intents');

const TALK = '(?:konus|gorus|sohbet et|muhabbet et|cevap ver|devral)(?:ur musun|er misin|ir misin|abilir misin|ebilir misin|sana|sene|)';
const CHAT = 'Hâl hatır sor, serbestçe sohbet et.';
const strip = (s) => s.replace(/^[\s,.:;]+|[\s,.:;!?]+$/g, '').trim();

/** "Ahmet'le raporu ..." -> { who: 'Ahmet', rest: 'raporu ...' } */
function whoOf(text) {
  const m = /^(.{2,40}?)(?:['’](?:y?l[ae])|\s+(?:ile|beyle|hanımla|hocayla|hocamla))(?=\s|,|$)[\s,]*/iu.exec(text);
  if (!m) return { who: '', rest: text };
  return { who: m[0].replace(/['’]y?l[ae][\s,]*$/iu, '').replace(/\s+ile[\s,]*$/iu, '').replace(/(bey|hanım|hoca|hocam)[ly]+[ae][\s,]*$/iu, '$1').trim(), rest: strip(text.slice(m[0].length)) };
}
const big = (s) => (s ? s[0].toLocaleUpperCase('tr') + s.slice(1) : '');

/** What Ada is told when it asks "Ne konuşayım?" -> { who, goal } */
function briefOf(text) {
  const { who, rest } = whoOf(strip(String(text || '')));
  const goal = strip(rest.replace(/^(?:benim yerime )?(?:konuş|görüş)(?:up)?(?=[\s,]|$)[\s,]*(?:ve\s+)?/iu, ''));
  return { who, goal: big(goal) };
}

/** -> { who, goal, open? } or null */
function callOf(text) {
  const t = strip(String(text || ''));
  const f = fold(t);
  if (/^(?:benimle )?(?:gorusme )?prova(?:si)? (?:yap(?:alim)?|baslat)$/.test(f)) return { who: '', goal: CHAT, practice: true };
  if (/^(?:gorusme|konusma|arama) (?:kayitlari|gecmisi|dosyalari)(?:ni|mi|n?in klasorunu)? (?:ac|goster)$/.test(f)) return { who: '', goal: '', files: true };
  // the call has to be made too: that takes the screen, so Claude does it and hands the talk over (talk_for_me)
  if (/\bara(?:yip|yarak)?\b/.test(f) && /\b(?:yerime|konus|sohbet)\b/.test(f)) return null;
  if (/^(?:gorusmeyi (?:sen )?devral|gorusmeye (?:sen )?gir|gorusme(?:ler)?(?:i|imi|lerimi|leri)? (?:ac|goster)|(?:gorusme|konusma) (?:penceresini|asistanini) ac)$/.test(f)) return /devral$|gir$/.test(f) ? { who: '', goal: '' } : { who: '', goal: '', open: true };
  // the whole task in one go: "Benim yerime Ahmet'le konuş, raporu ne zaman teslim edeceğini sor"
  const long = /\bbenim yerime\b/.test(f) && /\b(?:konus|gorus)(?:up)?\b(?=.*\s\S+\s+\S+)/.test(f) && !new RegExp(`${TALK}$`).test(f);
  if (long) return briefOf(strip(t.replace(/[\s,]*benim yerime(?=[\s,]|$)[\s,]*/iu, ' ')));
  if (!new RegExp(`\\byerime\\b.*\\b${TALK}$|^${TALK} (?:benim )?yerime$`).test(f)) return null;
  // the same cuts on the words as they were said (fold keeps the number of words)
  const ws = t.split(/\s+/);
  const fw = ws.map((w) => fold(w));
  let end = fw.length;
  while (end > 0 && /^(?:konus|gorus|konusur|gorusur|konusabilir|gorusebilir|konussana|gorussene|sohbet|muhabbet|cevap|ver|verir|verebilir|et|eder|edebilir|etsene|devral|musun|misin)$/.test(fw[end - 1])) end--;
  const keep = ws.slice(0, end).filter((_w, i) => !/^(?:yerime)$/.test(fw[i]) && !(/^benim$/.test(fw[i]) && fw[i + 1] === 'yerime'));
  const { who, rest } = whoOf(strip(keep.join(' ')));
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

/** while Ada waits for "başla": what the owner answers */
function briefWord(text) {
  const f = fold(strip(String(text || '').replace(/^\s*ada\b[\s,.:!]*/iu, '')));
  if (/^(?:vazgec(?:tim)?|iptal(?: et)?|bosver|gerek yok|hayir|dur)$/.test(f)) return 'no';
  if (/^(?:once )?prova(?: yap(?:alim)?| olsun|yi baslat)?$/.test(f)) return 'practice';
  if (/^(?:evet|tamam|olur|hadi|hazirim)?\s*(?:basla(?:yabilirsin|yalim|t)?|gorusmeyi baslat|konus|konusabilirsin)$/.test(f)) return 'go';
  return '';
}

module.exports = { CHAT, briefOf, briefWord, callOf, duringCall };
