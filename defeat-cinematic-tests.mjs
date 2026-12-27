// The defeat cinematic: timeline, sinking pose and the rules that keep it a review-only presentation layer.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {DEFEAT, DEFEAT_LINE, defeatPhase, sinkPose, defeatShot, captainPose} from './dist/defeat-cinematic.js';
import {ARCHIVE_QUOTES} from './dist/quotes.js';

// 1. Timeline: the brief's beats.
assert.equal(DEFEAT_LINE, ARCHIVE_QUOTES.winning.text, 'the subtitle is the clip\'s own text');
assert.equal(DEFEAT.quoteLength, ARCHIVE_QUOTES.winning.duration, 'the timeline uses the clip\'s own length');
assert.equal(DEFEAT.quote, 2); assert.equal(DEFEAT.results, 5.1);
assert.ok(DEFEAT.quote + DEFEAT.quoteLength < DEFEAT.results && DEFEAT.results - (DEFEAT.quote + DEFEAT.quoteLength) >= .6, 'about half a second of quiet before the results');
for (const [t, phase] of [[0, 'impact'], [.39, 'impact'], [.4, 'engine'], [1.19, 'engine'], [1.2, 'water'], [2, 'quote'], [4.4, 'quote'], [4.42, 'silence'], [5.09, 'silence'], [5.1, 'results']]) assert.equal(defeatPhase(t), phase, `phase at ${t}`);
assert.ok(DEFEAT.armed >= .4 && DEFEAT.armed < 1, 'a tap only skips after the last steering or equipment press is behind');
console.log('PASS: defeat timeline: impact, engine, water, quote at 2.0 s for the clip\'s 2.41 s, quiet, results at 5.1 s');

// 2. Sinking pose: afloat during the impact, bow first, never back up, all of it under after "again".
let last = sinkPose(0);
assert.ok(last.down === 0 && last.pitch === 0); assert.equal(sinkPose(.39).down, 0, 'still afloat through the impact');
for (let t = 0; t <= 8; t += .05) {
  const pose = sinkPose(t);
  assert.ok(pose.down >= last.down - 1e-9, `never rises (t ${t.toFixed(2)})`);
  assert.ok(pose.pitch <= 0 && pose.pitch >= -DEFEAT.pitch - 1e-9, 'bow down, within the limit');
  assert.ok(pose.drift >= last.drift - 1e-9 && pose.drift <= 1, 'momentum only bleeds off');
  last = pose;
}
assert.ok(sinkPose(2).down < .05, 'only taking water at 2 s: the hull still reads');
assert.ok(sinkPose(2.6).pitch < -.1, 'clearly bow first by the time the quote is under way');
assert.ok(sinkPose(4.41).down > sinkPose(3.4).down * 2 && sinkPose(4.41).down < 1, 'almost under as "again" lands, not before');
assert.ok(sinkPose(5.6).down >= 1.6, 'all of it under, mast included, before the camera holds on empty water');
assert.ok(Math.sign(sinkPose(3, 1).roll) === 1 && Math.sign(sinkPose(3, -1).roll) === -1, 'rolls to the chosen side');
console.log('PASS: sinking pose: afloat for the impact, bow first with a roll, monotonic, almost under at "again", gone after');

// 3. Camera: pulls back and swings, closer framing in portrait, settles on the ship early.
const portrait = defeatShot(4, {aspect: .46}), landscape = defeatShot(4, {aspect: 2.16}), start = defeatShot(0, {aspect: .46});
assert.equal(start.back, 28); assert.equal(start.swing, 0);
assert.ok(portrait.back < start.back && portrait.back > landscape.back, 'portrait keeps the ship framed in a narrow view');
assert.ok(defeatShot(1.6).ahead < 0 && defeatShot(6).ahead > defeatShot(4).ahead, 'aims at what is above water, then at the spot');
console.log('PASS: defeat camera: pull-back and three-quarter swing, portrait framing');

// 3b. Captain: turns to the camera, closes his hands and raises his right arm before the line starts, and holds it as he goes under.
for (const k of ['turn', 'fist', 'raise']) { assert.equal(captainPose(.8)[k], 0, `${k}: nothing during the impact`); assert.equal(captainPose(DEFEAT.quote + .2)[k], 1, `${k}: complete as the line starts`); assert.equal(captainPose(5)[k], 1, `${k}: held to the end`); }
assert.ok(captainPose(1.6).turn > captainPose(1.6).raise, 'he turns before the arm goes up');
console.log('PASS: defeat captain: turns to the camera, fists closed and right arm up by the line, held while he goes under');

// 4. Source rules: a presentation layer for review voyages only.
const module = await readFile('dist/defeat-cinematic.js', 'utf8'), game = await readFile('dist/game.js', 'utf8'), audio = await readFile('dist/audio.js', 'utf8');
assert.ok(!/\brun\./.test(module) && !/from '\.\/(logic|season3-logic|scoring|replay)\.js/.test(module), 'the cinematic never reads or writes the run, and never imports the rules');
assert.ok(!/fetch\(|XMLHttpRequest|sendBeacon/.test(module), 'the cinematic sends nothing');
assert.ok(game.includes("if(hudProto){defeatFx=createDefeatCinematic("), 'created only for review voyages (local or the Wi-Fi review server)');
assert.ok(game.includes("}else if(defeatFx){") && game.includes("}else{revealResults();beep(110,1,.12);}}"), 'without it, a defeat shows the scorecard at once, as before');
assert.equal((game.match(/finishRanking\(\)/g) || []).length, 2, 'ranking is finalized once, in finish(), before any cinematic');
assert.ok(game.includes("&&!rankedChallenge&&state==='playing'&&run.time>=3"), 'the review shortcut never runs on a ranked voyage');
assert.ok(game.includes("if(defeatFx){defeatFx.reset();quoteDirector.counts.winning=2;"), 'review voyages keep this clip for the defeat, so it is never heard just before');
assert.ok(game.includes("function autoPause(){if(starting)pauseAfterStart=true;if(defeatFx?.running)defeatFx.skip('paused');"), 'a hidden tab or lost focus goes straight to the results');
assert.ok(game.includes('if(defeatFx?.running)soundscape.smooth(soundscape.engine?.gain,0,.3);'), 'the engine fades out under the sinking, through the approved sound module\'s own fader');
assert.ok(!audio.includes('engine = true'), 'the approved, hash-locked sound module is not changed');
assert.ok(game.includes("$('again').firstChild.nodeValue=!win&&hudProto?'Try again ':'Sail again ';"), 'public wording unchanged');
assert.ok(game.includes('animateCaptain(dt);if(defeatFx)poseDefeatCaptain();'), 'the captain pose exists only with the review cinematic');
assert.ok(!/run\./.test(game.slice(game.indexOf('function poseDefeatCaptain'), game.indexOf('function playDefeatLine'))), 'the captain pose never reads or writes the run');
console.log('PASS: defeat cinematic is review-only, never touches the run or the ranking, and leaves public behaviour as it was');
