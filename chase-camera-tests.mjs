import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {VIEWS, installChaseCamera} from './dist/chase-camera.js';

assert.equal(installChaseCamera(null), null, 'without the modelled vessel the game keeps its own two cameras');
const place = search => ({search}), assets = {vessel: true, framing: .8}, c = installChaseCamera(assets, place(''));
assert.equal(c.mode, 'close'); assert.equal(c.far, false); assert.equal(c.label, 'Close camera');
assert.deepEqual([c.next(), c.next(), c.next()], ['near', 'far', 'close'], 'one button steps through all three');
// The two existing cameras stay exactly as they were on this vessel.
c.set('near'); assert.deepEqual(c.framing(), {back: 28 * .8, up: 11.5 * .8, ahead: 27, aim: 2}); c.set('far'); assert.equal(c.far, true); assert.deepEqual(c.framing(), {back: 43 * .8, up: 18 * .8, ahead: 27, aim: 2});
c.set('close'); const close = c.framing(), near = {back: 28 * .8, up: 11.5 * .8}; assert(close.back < near.back && close.up < near.up, 'nearer and lower'); assert(c.framing(.46).back > close.back, 'a tall phone screen steps back');
// The horizon, the far water and the warning circle 35 units ahead stay in the picture, above the hull.
{ const half = 28 * Math.PI / 180, at = (z, y, lag = 0) => (-Math.atan2(close.up - y, close.back + lag + z) + Math.atan2(close.up - close.aim, close.back + lag + close.ahead)) / half; assert(at(1e5, 0) < .5 && at(1e5, 0) > 0, 'horizon in the upper half'); assert(at(35, 0) > at(7, 2) && at(35, 0) < .4, 'the warning circle is above the bow'); assert(at(-5.2, 1) > -1, 'the captain stands in the picture even at rest'); assert(at(-6.8, 1, 4.7) > -1, 'and the whole stern once under way'); }
assets.vessel = false; assert.equal(c.mode, 'near', 'the original hull keeps the original camera'); assert.deepEqual([c.next(), c.next()], ['far', 'near']);
assert.equal(installChaseCamera({vessel: true, framing: .8}, place('?view=far')).mode, 'far'); assert.equal(installChaseCamera({vessel: true, framing: .8}, place('?view=odd')).mode, 'close');
assert(Object.isFrozen(VIEWS)); const source = await fs.readFile('dist/chase-camera.js', 'utf8'); assert(!/logic\.js|stepRun|localStorage|fetch\(/.test(source));
const game = await fs.readFile('dist/game.js', 'utf8'); assert(game.includes("{back:farCamera?43:28,up:farCamera?18:11.5,ahead:27,aim:2}"), 'the shipped cameras are untouched');
console.log('PASS: close, near and far cameras: the shipped pair is unchanged, the close one keeps horizon, warning circle and stern in view, and it only exists with the modelled vessel.');
