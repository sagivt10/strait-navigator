/**
 * Underwater ending of the defeat line ("Our country is winning again").
 *
 * The owner approved this timing in a reference edit (Sinking-Review.mp4, made by sink.sh). Measured
 * in that edit's own soundtrack, relative to the moment the quote starts:
 *   2.082 s  the voice and the sea fade out over 122 ms, on the trailing "and"
 *   2.082 s  a 490 Hz low-passed copy fades in over 105 ms at 0.58, then out over 170 ms
 *   2.142 s  last-bubble.wav plays once, at the level of the game's own output
 *   2.952 s  the sea comes back over 140 ms
 * The cinematic starts the quote at 2.0 s, so these land at 4.082, 4.142 and 4.952 s, before the
 * scorecard at 5.1 s: the sequence keeps its length.
 *
 * Presentation only: it reads nothing from the run and changes nothing in it. Every source is
 * registered as a voice of the sound module, so mute, pause, skip, backgrounding and the next
 * voyage's reset stop it exactly like any other clip. dist/audio.js is unchanged.
 */
export const SUBMERGE = Object.freeze({
  cut: 2.082, dryFade: .122,
  wetIn: .105, wetOut: .17, wetLevel: .58, lowpass: 490,
  bubble: 2.142, bubbleGain: 1,
  back: 2.952, backFade: .14,
  seaUnder: .8,               // share of the sea left under a 490 Hz low-pass (it is already low-passed at 1200 Hz)
  voiceGain: .75,             // same as Soundscape.playClip
});
export const BUBBLE_FILE = 'last-bubble.wav';

const clamp01 = v => Math.max(0, Math.min(1, v));
/** Gain of the unfiltered voice at e seconds after the quote starts. */
export function dryLevel(e) { return e < SUBMERGE.cut ? 1 : clamp01(1 - (e - SUBMERGE.cut) / SUBMERGE.dryFade); }
/** Gain of the low-passed copy at e seconds after the quote starts. */
export function wetLevel(e) {
  const {cut, wetIn, wetOut, wetLevel: top} = SUBMERGE, peak = cut + wetIn;
  if (e <= cut) return 0;
  if (e < peak) return top * (e - cut) / wetIn;
  return top * clamp01(1 - (e - peak) / wetOut);
}
/** Multiplier for the sea and drone ambience: 1 outside the underwater moment. */
export function ambienceLevel(e) {
  const {cut, back, backFade, seaUnder} = SUBMERGE;
  if (!(e >= cut)) return 1;
  if (e >= back + backFade) return 1;
  if (e >= back) return clamp01((e - back) / backFade);
  return clamp01(dryLevel(e) + seaUnder * wetLevel(e));
}
/** The sea gain Soundscape.update aims for this frame (mirrors the approved module, which stays unchanged). */
export function seaTarget(sound) {
  const duck = sound.ctx.currentTime < sound.duckUntil ? .3 : 1;
  return (.26 + .055 * Math.sin(sound.phase * .37)) * duck;
}

/**
 * Play the defeat line with its underwater ending. Same refusals as Soundscape.playClip.
 * @returns {{startedAt:number}|null} audio-clock start time, or null when nothing was played
 */
export function playSubmergedLine(sound, line, bubble = null) {
  if (!line || !sound?.ctx || sound.ctx.state !== 'running' || sound.paused || sound.muted || sound.dead || sound.voices.size >= 7) return null;
  const c = sound.ctx, t0 = c.currentTime, S = SUBMERGE;
  const o = c.createBufferSource(), g = c.createGain(), dry = c.createGain(), lp = c.createBiquadFilter(), wet = c.createGain();
  o.buffer = line; g.gain.value = S.voiceGain;
  lp.type = 'lowpass'; lp.frequency.value = S.lowpass;
  dry.gain.setValueAtTime(1, t0); dry.gain.setValueAtTime(1, t0 + S.cut); dry.gain.linearRampToValueAtTime(0, t0 + S.cut + S.dryFade);
  wet.gain.setValueAtTime(0, t0); wet.gain.setValueAtTime(0, t0 + S.cut);
  wet.gain.linearRampToValueAtTime(S.wetLevel, t0 + S.cut + S.wetIn); wet.gain.linearRampToValueAtTime(0, t0 + S.cut + S.wetIn + S.wetOut);
  o.connect(g); g.connect(dry); dry.connect(sound.master); g.connect(lp); lp.connect(wet); wet.connect(sound.master);
  const voice = {o, g}; sound.voices.add(voice);
  sound.duckUntil = t0 + line.duration + .2;
  o.onended = () => { for (const n of [o, g, dry, lp, wet]) { try { n.disconnect(); } catch {} } sound.voices.delete(voice); };
  o.start(t0);
  if (bubble) {
    // Straight to the output, like the reference mix: the bubble was laid over the finished soundtrack.
    const b = c.createBufferSource(), bg = c.createGain();
    b.buffer = bubble; bg.gain.value = S.bubbleGain; b.connect(bg); bg.connect(c.destination);
    const bv = {o: b, g: bg}; sound.voices.add(bv);
    b.onended = () => { try { b.disconnect(); bg.disconnect(); } catch {} sound.voices.delete(bv); };
    b.start(t0 + S.bubble);
  }
  return {startedAt: t0};
}

/** Per frame, after Soundscape.update: hold the ambience down while the line is under water. */
export function applyUnderwaterAmbience(sound, line) {
  if (!line || !sound?.ctx || sound.paused || sound.dead || !sound.sea) return 1;
  const m = ambienceLevel(sound.ctx.currentTime - line.startedAt);
  if (m < 1) { sound.smooth(sound.sea.gain, seaTarget(sound) * m, .02); sound.smooth(sound.drone.gain, 0, .02); }
  return m;
}
