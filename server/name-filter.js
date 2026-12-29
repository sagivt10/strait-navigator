// Public board only: a nickname that is a web address, contact detail or common slur is stored under the default name. The voyage still counts.
// Deliberately short and whole-word based, so ordinary names ("Dickens", "Scunthorpe") pass. It is a first line, not a replacement for removal on request.
import { DEFAULT_CAPTAIN_NAME } from '../dist/captain-name.js';
const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't' };
const WORDS = /^(?:fuck\w*|motherfuck\w*|shit\w*|bullshit|cunt\w*|nigg(?:er|a)s?|fag(?:got)?s?|kikes?|spics?|chinks?|gooks?|trann(?:y|ies)|retards?|whores?|sluts?|rapists?|pedos?|paedos?|pedophiles?|nazis?|hitler|kkk|heil)$/;
const LINK = /https?|www[ .]|\b[\w-]+\.(?:com|net|org|io|gg|ru|co|me|xyz|info|app|link|site|tv|ly|il)\b/i;
export function publicCaptainName(name) {
  if (LINK.test(name) || /\d{7,}/.test(name.replace(/[ .-]/g, ''))) return DEFAULT_CAPTAIN_NAME;
  const plain = name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[013457]/g, d => LEET[d]);
  const words = plain.split(/[^\p{L}\p{N}]+/u), joined = words.every(w => w.length <= 1) ? [words.join('')] : [];
  return [...words, ...joined].some(w => WORDS.test(w.replace(/(.)\1{2,}/g, '$1')) || WORDS.test(w)) ? DEFAULT_CAPTAIN_NAME : name;
}
