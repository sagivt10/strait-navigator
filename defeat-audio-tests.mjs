// Underwater ending of the defeat line: timing against the approved reference, voice lifecycle, sources.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {SUBMERGE, BUBBLE_FILE, dryLevel, wetLevel, ambienceLevel, seaTarget, playSubmergedLine, applyUnderwaterAmbience} from './dist/defeat-audio.js';
import {DEFEAT} from './dist/defeat-cinematic.js';
const pass = name => console.log(`PASS: ${name}`);
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

// 1. Timing: measured from the reference soundtrack, mapped onto the cinematic, inside its 5.1 s.
{
  const bubbleLength = 0.874292;   // last-bubble.wav, 41,966 frames at 48 kHz
  assert.equal(SUBMERGE.cut, 2.082); assert.equal(SUBMERGE.bubble, 2.142); assert.equal(SUBMERGE.back, 2.952);
  assert.equal(SUBMERGE.dryFade, .122); assert.equal(SUBMERGE.wetIn, .105); assert.equal(SUBMERGE.wetOut, .17); assert.equal(SUBMERGE.wetLevel, .58); assert.equal(SUBMERGE.lowpass, 490); assert.equal(SUBMERGE.backFade, .14);
  // The reference edit's own offsets between its events (sink.sh: 4.42 cut, 4.48 bubble, 5.29 back) are kept exactly.
  assert(near(SUBMERGE.bubble - SUBMERGE.cut, 4.48 - 4.42, 1e-9) && near(SUBMERGE.back - SUBMERGE.cut, 5.29 - 4.42, 1e-9));
  // The cut lands on the trailing "and", after "again" and before the clip ends (2.448 s).
  assert(SUBMERGE.cut > 2.06 && SUBMERGE.cut < 2.448);
  const end = DEFEAT.quote + SUBMERGE.bubble + bubbleLength, back = DEFEAT.quote + SUBMERGE.back + SUBMERGE.backFade;
  assert(end < DEFEAT.results && back < DEFEAT.results, 'everything finishes before the scorecard; the sequence keeps its length');
  pass(`timing: cut ${DEFEAT.quote + SUBMERGE.cut} s, bubble ${DEFEAT.quote + SUBMERGE.bubble}–${end.toFixed(3)} s, sea back ${(DEFEAT.quote + SUBMERGE.back).toFixed(3)} s, scorecard ${DEFEAT.results} s unchanged`);
}

// 2. Envelopes: the voice fades, the filtered copy flashes, the sea dips and returns.
{
  assert.equal(dryLevel(0), 1); assert.equal(dryLevel(2.08), 1); assert(near(dryLevel(2.082 + .061), .5, 1e-9)); assert.equal(dryLevel(2.3), 0);
  assert.equal(wetLevel(2.0), 0); assert(near(wetLevel(2.082 + .105), .58)); assert.equal(wetLevel(2.4), 0); assert(wetLevel(2.2) > 0);
  assert.equal(ambienceLevel(1), 1); assert.equal(ambienceLevel(2.5), 0); assert.equal(ambienceLevel(2.952), 0); assert(near(ambienceLevel(2.952 + .07), .5, 1e-9));
  assert.equal(ambienceLevel(3.2), 1); assert.equal(ambienceLevel(NaN), 1);
  for (let e = 0; e < 4; e += .001) { const m = ambienceLevel(e); assert(m >= 0 && m <= 1); }
  pass('envelopes: voice fade, low-passed flash, sea dip and 140 ms return');
}

// 3. Fake Web Audio: refusals, voice registration, schedule, and stopVoices stops both sources.
function fakeSound({state = 'running', muted = false, paused = false, voices = 0} = {}) {
  const log = [];
  const param = name => ({value: 1, events: [], setValueAtTime(v, t) { this.events.push(['set', v, t]); }, linearRampToValueAtTime(v, t) { this.events.push(['ramp', v, t]); }, setTargetAtTime(v, t, k) { this.events.push(['target', v, t, k]); }, cancelScheduledValues() {}});
  const node = kind => ({kind, connected: [], gain: param(kind), frequency: param('f'), connect(n) { this.connected.push(n); return n; }, disconnect() { this.connected = []; log.push(['disconnect', kind]); }});
  const ctx = {state, currentTime: 10, destination: node('destination'),
    createBufferSource() { const n = node('source'); n.start = t => log.push(['start', n.buffer.name, t]); n.stop = () => log.push(['stop', n.buffer?.name]); return n; },
    createGain() { return node('gain'); }, createBiquadFilter() { return node('biquad'); }};
  const sound = {ctx, muted, paused, dead: false, voices: new Set(), duckUntil: 0, phase: 2, master: node('master'), sea: node('sea'), drone: node('drone'),
    smooth(p, v, k) { p.setTargetAtTime(v, ctx.currentTime, k); },
    stopVoices() { for (const v of [...this.voices]) { try { v.o.stop(); v.o.disconnect(); v.g.disconnect(); } catch {} this.voices.delete(v); } }};
  for (let i = 0; i < voices; i++) sound.voices.add({o: {stop() {}, disconnect() {}}, g: {disconnect() {}}});
  return {sound, log};
}
{
  const line = {name: 'line', duration: 2.448}, bubble = {name: 'bubble', duration: .874};
  for (const opts of [{state: 'suspended'}, {muted: true}, {paused: true}, {voices: 7}]) assert.equal(playSubmergedLine(fakeSound(opts).sound, line, bubble), null, JSON.stringify(opts));
  assert.equal(playSubmergedLine(fakeSound().sound, null, bubble), null);
  { const {sound, log} = fakeSound(); assert(playSubmergedLine(sound, line, null), 'a bubble that failed to load leaves the underwater line intact'); assert.equal(sound.voices.size, 1); assert(!log.some(e => e[1] === 'bubble')); }
  const {sound, log} = fakeSound(), got = playSubmergedLine(sound, line, bubble);
  assert.deepEqual(got, {startedAt: 10}); assert.equal(sound.voices.size, 2);
  assert.deepEqual(log.filter(l => l[0] === 'start'), [['start', 'line', 10], ['start', 'bubble', 10 + SUBMERGE.bubble]]);
  assert(near(sound.duckUntil, 10 + 2.448 + .2), 'ducks the sea like playClip');
  const [lineVoice, bubbleVoice] = [...sound.voices];
  assert.equal(lineVoice.g.gain.value, .75, 'same voice level as playClip');
  const [dry, filter] = lineVoice.g.connected; assert.equal(filter.kind, 'biquad'); assert.equal(filter.frequency.value, 490);
  assert.equal(dry.connected[0], sound.master); assert.equal(filter.connected[0].connected[0], sound.master);
  assert.deepEqual(dry.gain.events.at(-1), ['ramp', 0, 10 + SUBMERGE.cut + SUBMERGE.dryFade]);
  assert.equal(bubbleVoice.g.connected[0], sound.ctx.destination, 'bubble over the finished mix, as in the reference');
  sound.stopVoices(); assert.equal(sound.voices.size, 0); assert.deepEqual(log.filter(l => l[0] === 'stop').map(l => l[1]), ['line', 'bubble']);
  pass('voices: refused when suspended, muted, paused or full; line and bubble registered; stopVoices stops both, including a bubble not yet started');
}
{
  const {sound} = fakeSound(); const line = {startedAt: 10};
  sound.ctx.currentTime = 11; assert.equal(applyUnderwaterAmbience(sound, line), 1); assert.equal(sound.sea.gain.events.length, 0, 'no override outside the moment');
  sound.ctx.currentTime = 10 + 2.6; assert.equal(applyUnderwaterAmbience(sound, line), 0); assert.deepEqual(sound.sea.gain.events.at(-1), ['target', 0, 12.6, .02]);
  sound.ctx.currentTime = 10 + 2.952 + .07; applyUnderwaterAmbience(sound, line); assert(near(sound.sea.gain.events.at(-1)[1], seaTarget(sound) * .5, 1e-9));
  assert.equal(applyUnderwaterAmbience(sound, null), 1); sound.paused = true; assert.equal(applyUnderwaterAmbience(sound, line), 1);
  pass('ambience: overridden only during the moment, never while paused or without a line');
}

// 4. Sources: the approved module is untouched and mirrored exactly; the asset is the approved file; the game wires it.
{
  const audio = await readFile('dist/audio.js', 'utf8'), game = await readFile('dist/game.js', 'utf8');
  assert(audio.includes('this.smooth(this.sea.gain, playing ? (.26 + .055 * Math.sin(this.phase * .37))*duck : 0, .6);'), 'seaTarget mirrors Soundscape.update');
  assert(audio.includes("const duck = this.ctx.currentTime < this.duckUntil ? .3 : 1;"));
  const wav = await readFile(`dist/${BUBBLE_FILE}`);
  assert.equal(createHash('sha256').update(wav).digest('hex'), 'baa3622abf3db15902418459ac7a3eed2ed60d82f4dd0e201ee68794fb326e56', 'last-bubble.wav is the approved Last-Bubble.wav, byte for byte');
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF'); assert.equal(wav.readUInt32LE(24), 48000);
  assert(/defeatLine=playSubmergedLine\(soundscape,archiveBuffers\.get\('winning'\),archiveBuffers\.get\('bubble'\)\|\|null\)/.test(game));
  assert(game.includes('applyUnderwaterAmbience(soundscape,defeatLine)') && game.includes('defeatLine=null;if(defeatFx){defeatFx.reset();'));
  assert(!/playClip\(archiveBuffers\.get\('winning'\)\)/.test(game), 'the defeat line no longer plays without its ending');
  assert(!/Math\.random|run\.|stepRun|scoreRun/.test(await readFile('dist/defeat-audio.js', 'utf8')), 'presentation only: no randomness, no run access');
  pass('sources: audio.js unchanged and mirrored, approved bubble asset byte-identical, wired into the defeat line and reset');
}
