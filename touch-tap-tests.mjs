import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

// In-play buttons must answer a touch even while another finger holds the joystick. Chrome makes no
// click for such a tap, so the buttons listen to the touch itself and ignore the click that may follow.
const source = await fs.readFile('dist/game.js', 'utf8');
const start = source.indexOf('function touchTap('), end = source.indexOf('\n}\n', start) + 2;
assert.ok(start > 0 && end > start, 'touchTap is defined in game.js');
assert.ok(source.includes("touchTap($('intercept'),tryIntercept,{onDown:true});"), 'Intercept fires as the finger lands');
assert.ok(source.includes("for(const id of ['map-toggle','camera-toggle','cruise-stop'])touchTap($(id),$(id).onclick);"), 'map, camera and cruise-stop use touch taps');
assert.ok(source.indexOf("$('camera-toggle').onclick=") < start && source.indexOf("$('cruise-stop').onclick=") < start, 'wrapped after their handlers exist');
assert.ok(!source.slice(end).includes("$('intercept').onclick="), 'nothing replaces the wrapped Intercept handler');

let now = 0;
const performance = {now: () => now};
const touchTap = new Function('performance', `${source.slice(start, end)}return touchTap;`)(performance);
function button({disabled = false} = {}) {
  const listeners = {};
  return {disabled, onclick: null, addEventListener: (type, f) => (listeners[type] ||= []).push(f), getBoundingClientRect: () => ({left: 0, top: 0, right: 60, bottom: 60}),
    emit(type, e = {}) { for (const f of listeners[type] || []) f({preventDefault() { this.prevented = true; }, ...e}); },
    click(detail = 1) { this.onclick?.({detail}); }};
}
const touch = (b, {id = 2, x = 30, y = 30, lift = true} = {}) => { b.emit('pointerdown', {pointerType: 'touch', pointerId: id, clientX: 30, clientY: 30}); now += 80; if (lift) b.emit('pointerup', {pointerType: 'touch', pointerId: id, clientX: x, clientY: y}); };

{ // Intercept: one action per tap, at touch-down, whether or not a click follows.
  const b = button(); let n = 0; touchTap(b, () => n++, {onDown: true});
  touch(b, {lift: false}); assert.equal(n, 1, 'fires on touch-down, before the finger lifts');
  b.emit('pointerup', {pointerType: 'touch', pointerId: 2, clientX: 30, clientY: 30}); now += 60; b.click(); assert.equal(n, 1, 'the click after the tap is ignored');
  now += 1000; touch(b); assert.equal(n, 2, 'tap while steering (no click at all) still fires');
  now += 1000; b.click(); assert.equal(n, 3, 'mouse click fires');
  b.emit('pointerdown', {pointerType: 'mouse', pointerId: 1}); assert.equal(n, 3, 'mouse press waits for its click');
  touch(b); b.click(0); assert.equal(n, 5, 'keyboard click (detail 0) still fires right after a tap');
  b.onclick(); assert.equal(n, 6, 'a direct call with no event still fires');
}
{ // Map, camera, cruise-stop: fire when the finger lifts inside; sliding off cancels.
  const b = button(); let n = 0; touchTap(b, () => n++);
  touch(b, {lift: false}); assert.equal(n, 0, 'nothing on touch-down');
  b.emit('pointerup', {pointerType: 'touch', pointerId: 2, clientX: 30, clientY: 30}); assert.equal(n, 1, 'fires on lift inside');
  now += 60; b.click(); assert.equal(n, 1, 'following click ignored');
  now += 1000; touch(b, {x: 200, y: 30}); assert.equal(n, 1, 'lift outside cancels');
  touch(b, {lift: false}); b.emit('pointercancel', {pointerId: 2}); b.emit('pointerup', {pointerType: 'touch', pointerId: 2, clientX: 30, clientY: 30}); assert.equal(n, 1, 'cancelled touch does nothing');
  touch(b, {id: 3, lift: false}); b.emit('pointerup', {pointerType: 'touch', pointerId: 4, clientX: 30, clientY: 30}); assert.equal(n, 1, 'another finger lifting does not count');
  now += 1000; b.click(); assert.equal(n, 2, 'mouse click fires');
}
{ // A disabled button stays inert to touch.
  const b = button({disabled: true}); let n = 0; touchTap(b, () => n++, {onDown: true}); touch(b); assert.equal(n, 0);
  const c = button({disabled: true}); let m = 0; touchTap(c, () => m++); touch(c); assert.equal(m, 0);
}
console.log('touch tap tests passed');
