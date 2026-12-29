/**
 * Season 3 review voyages only: the defeat cinematic ("Our country is winning again.").
 *
 * A presentation layer that runs after the voyage has ended. It never reads or writes the run's
 * simulation: game.js finalizes the result once, then hands this layer a copy of the last pose.
 * Each frame, after every other system has placed the ship (waves, sea motion, scene assets),
 * applyShip() adds the sinking offset on top. The next frame starts again from the unmodified pose,
 * so nothing accumulates and the run's coordinates are never touched.
 *
 * Timeline (seconds after the final hit):
 *   0.00–0.40  final impact: the game's own hit reaction; controls are already hidden
 *   0.40–1.20  engine failure: engine sound off, wake fades, momentum bleeds off, camera pulls back
 *   1.20–2.00  taking water: bow-first, slight roll
 *   2.00–4.41  the quote, once; "again" lands as the ship is almost under
 *   4.41–5.10  quiet: bubbles and rings on empty water
 *   5.10       results
 */

export const DEFEAT = Object.freeze({impact: .4, engine: 1.2, sink: 1.2, quote: 2, quoteLength: 2.41, gone: 4.75, results: 5.1, armed: .45, pitch: .24, roll: .14, pivot: .3});
export const DEFEAT_LINE = 'Our country is winning again.';
export const DEFEAT_PHASES = Object.freeze(['impact', 'engine', 'water', 'quote', 'silence', 'results']);

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;

export function defeatPhase(t) {
  return t < DEFEAT.impact ? 'impact' : t < DEFEAT.sink ? 'engine' : t < DEFEAT.quote ? 'water' : t < DEFEAT.quote + DEFEAT.quoteLength ? 'quote' : t < DEFEAT.results ? 'silence' : 'results';
}

/**
 * The ship's sinking pose at time t, as fractions and angles. Pure, so it can be tested.
 * drift: share of the remaining momentum already travelled. down: share of the full sinking depth.
 * pitch is bow-down (negative about the ship's own X axis); roll is to one side.
 */
export function sinkPose(t, side = 1) {
  const u = clamp((t - DEFEAT.sink) / (DEFEAT.gone - DEFEAT.sink), 0, 1);
  return {
    drift: 1 - Math.exp(-1.5 * Math.max(0, t)),
    settle: .18 * smooth(.4, 1.2, t),                                   // buoyancy goes before the bow does
    down: Math.pow(u, 3) + .7 * smooth(DEFEAT.gone - .2, DEFEAT.gone + .75, t),     // slow at first: the hull stays readable; the mast goes last, after "again"     // slow at first: the hull stays readable, then goes
    pitch: -DEFEAT.pitch * smooth(1.15, 3.9, t),
    roll: (side < 0 ? -1 : 1) * (DEFEAT.roll * smooth(1.5, 4.3, t) + .025 * Math.sin(2.2 * (t - 1.2)) * smooth(1.2, 2, t)),
  };
}

/** Where the camera wants to be at time t, relative to the sinking point: pulls back and swings to a three-quarter view. */
/** The captain as the ship goes: he turns to the camera, closes his hands and raises his right arm to the sky by the time the line starts. */
export function captainPose(t) { return {turn: smooth(.9, 1.8, t), fist: smooth(1.3, 1.9, t), raise: smooth(1.45, 2.2, t)}; }

export function defeatShot(t, {aspect = 1, base = {back: 28, up: 11.5, ahead: 27, aim: 2}} = {}) {
  const b = smooth(.4, 3.2, t), look = smooth(.3, 1.6, t), portrait = aspect < 1;   // the eye settles on the ship early; the camera keeps easing back
  return {back: mix(base.back, portrait ? 23 : 17.5, b), up: mix(base.up, portrait ? 7.5 : 6, b), swing: .36 * b,
    ahead: mix(base.ahead, -3, look) + 3 * smooth(4.2, 5.2, t), aim: mix(base.aim, portrait ? .7 : -.4, look)};   // aim at what is still above water: the deckhouse and the stern
}

const CSS = `
body.sn-defeat :is(#toast,#captain-bubble,#arc-equip,.arc-eq,#joystick,#cruise-stop,#intercept,#s3-boost,#controls,.helm,.telegraph,.controls-hint,#arc-map,#arc-bar,#arc-notes,#map-toggle,#s3-badge,#hud,#reading,#supply-cue,#radar,#arc-cue,#arc-mines,#arc-hints){
 opacity:0!important;visibility:hidden!important;pointer-events:none!important;transition:none!important}
#sn-defeat-layer{position:fixed;inset:0;z-index:30;display:none;touch-action:none;-webkit-tap-highlight-color:transparent}
body.sn-defeat-run #sn-defeat-layer{display:block}
#sn-defeat-sub{position:fixed;left:50%;bottom:calc(max(18px,env(safe-area-inset-bottom)) + 92px);transform:translateX(-50%);z-index:31;
 max-width:min(88vw,560px);padding:9px 16px;border-radius:10px;background:rgba(4,18,26,.62);color:#f4fbfc;
 font:600 clamp(16px,4.4vw,21px)/1.3 Georgia,'Times New Roman',serif;letter-spacing:.2px;text-align:center;
 opacity:0;transition:opacity .25s;pointer-events:none;text-shadow:0 1px 2px rgba(0,0,0,.5)}
#sn-defeat-sub.show{opacity:1}
@media (orientation:landscape) and (max-height:500px){#sn-defeat-sub{bottom:calc(max(10px,env(safe-area-inset-bottom)) + 14px);font-size:17px;padding:7px 14px}}
#sn-defeat-skip{position:fixed;right:calc(max(12px,env(safe-area-inset-right)) + 4px);bottom:calc(max(12px,env(safe-area-inset-bottom)) + 4px);z-index:32;
 min-width:72px;min-height:48px;padding:0 14px;border:1px solid rgba(255,255,255,.22);border-radius:24px;background:rgba(4,18,26,.42);
 color:rgba(244,251,252,.82);font:600 14px/1 Arial,sans-serif;letter-spacing:.3px;display:none;cursor:pointer}
body.sn-defeat-run #sn-defeat-skip{display:block}
@media (prefers-reduced-motion:reduce){#sn-defeat-sub{transition:none}}`;

/**
 * @param THREE three.js
 * @param o.ship the ship group (pose offset only, after everything else)
 * @param o.waterAt (x,z) => water height there, or null
 * @param o.spray the sea's existing spray emitter ({emit}), or null
 * @param o.mask {uFloat, uShip} uniforms of the cinematic sea that hide water inside the hull, or null
 * @param o.play () => boolean: start the archive clip once; false when muted, missing or refused
 * @param o.stop () => void: stop archive voices
 * @param o.reveal () => void: show the scorecard
 */
export function createDefeatCinematic(THREE, {scene, ship, document, waterAt = null, spray = null, mask = null, play = () => false, stop = () => {}, reveal = () => {}, reducedMotion = null}) {
  const body = document.body;
  if (!document.getElementById('sn-defeat-css')) { const style = document.createElement('style'); style.id = 'sn-defeat-css'; style.textContent = CSS; document.head.append(style); }
  const layer = document.createElement('div'); layer.id = 'sn-defeat-layer'; layer.setAttribute('aria-hidden', 'true');
  const sub = document.createElement('div'); sub.id = 'sn-defeat-sub'; sub.setAttribute('role', 'status'); sub.setAttribute('aria-live', 'polite');
  const skipButton = document.createElement('button'); skipButton.id = 'sn-defeat-skip'; skipButton.type = 'button'; skipButton.textContent = 'Skip ›'; skipButton.setAttribute('aria-label', 'Skip to the result');
  body.append(layer, sub, skipButton);

  // Ripples on the water where the ship went down: flat rings bent over the waves on the CPU (a handful of vertices).
  const SEGMENTS = 64, rings = Array.from({length: 3}, () => {
    const geometry = new THREE.BufferGeometry(), position = new Float32Array(SEGMENTS * 2 * 3), index = [];
    for (let i = 0; i < SEGMENTS; i++) { const a = i * 2, b = ((i + 1) % SEGMENTS) * 2; index.push(a, b, a + 1, b, b + 1, a + 1); }
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3).setUsage(THREE.DynamicDrawUsage)); geometry.setIndex(index);
    const material = new THREE.MeshBasicMaterial({color: 0xd8f3f2, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide});
    const mesh = new THREE.Mesh(geometry, material); mesh.frustumCulled = false; mesh.visible = false; mesh.renderOrder = 3; scene.add(mesh);
    return {mesh, born: Infinity, life: 2.6, from: 1.5, to: 8};
  });

  const local = new THREE.Quaternion(), euler = new THREE.Euler(0, 0, 0, 'YXZ'), box = new THREE.Box3(), keepQ = new THREE.Quaternion(), keepP = new THREE.Vector3(), pivotA = new THREE.Vector3(), pivotB = new THREE.Vector3();
  let running = false, holding = false, t = 0, startedAt = 0, revealed = false, quoteState = 'pending', armedAt = DEFEAT.armed, info = null, depth = 9, length = 12, beam = 4;
  let center = {x: 0, z: 0}, savedFloat = null, hidShip = false, emitClock = 0, seed = 1, plays = 0, skipped = null, events = [];
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const reduced = () => !!reducedMotion?.matches;

  function measure() {
    // The hull's size at rest, whatever its heading: the depth needed to put all of it under.
    keepQ.copy(ship.quaternion); keepP.copy(ship.position); ship.quaternion.identity(); ship.position.set(0, 0, 0); ship.updateMatrixWorld(true);
    box.setFromObject(ship); ship.quaternion.copy(keepQ); ship.position.copy(keepP); ship.updateMatrixWorld(true);
    if (!Number.isFinite(box.min.y) || box.isEmpty()) return;
    length = clamp(box.max.z - box.min.z, 4, 40); beam = clamp(box.max.x - box.min.x, 2, 16);
    const above = clamp(box.max.y, 1, 20);
    // Pitched about a point near the stern, the stern hardly rises: the whole ship goes, bow first, not a see-saw.
    depth = above * .5 + beam / 2 * Math.sin(DEFEAT.roll);     // the bow-down pitch and the late .7 take the rest under
  }

  function onPointer(e) { if (running && t >= armedAt && e.isPrimary !== false) { e.preventDefault(); skip('tap'); } }
  function onKey(e) {
    if (!running || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (!['Escape', 'Enter', ' '].includes(e.key)) return;
    e.preventDefault(); e.stopImmediatePropagation(); if (t >= armedAt) skip('key');
  }
  layer.addEventListener('pointerdown', onPointer);
  skipButton.addEventListener('pointerdown', onPointer);
  skipButton.addEventListener('click', e => { if (running && e.detail === 0 && t >= armedAt) skip('key'); });
  globalThis.addEventListener?.('keydown', onKey, true);

  function start({x, z, heading, speed = 0, side = 1, cause = ''}) {
    reset();
    info = {x, z, heading, speed: clamp(Math.abs(speed), 0, 9), side: side < 0 ? -1 : 1, cause};
    center = {x, z}; seed = 1 + (Math.floor(Math.abs(x * 31 + z * 17)) % 100000); measure();
    savedFloat = mask?.uFloat ? mask.uFloat.value.x : null;
    running = true; holding = true; t = 0; startedAt = performance.now(); events.push(['start', 0]);
    body.classList.add('sn-defeat', 'sn-defeat-run');
  }

  function showSub(on) { sub.textContent = on ? DEFEAT_LINE : ''; sub.classList.toggle('show', on); }

  function finishCinematic(how) {
    if (!running) return;
    running = false; skipped = how === 'played' ? null : how; events.push([how, +t.toFixed(3)]);
    body.classList.remove('sn-defeat-run'); showSub(false);
    if (how !== 'played') { stop(); quoteState = quoteState === 'playing' ? 'stopped' : quoteState; t = Math.max(t, DEFEAT.results); }
    if (!revealed) { revealed = true; reveal(); }
  }

  /** Skip: stop the quote and show the scorecard now. Safe at any moment, and more than once. */
  function skip(how = 'skip') { if (running) finishCinematic(how); return true; }

  function ringAt(ring, age) {
    const k = clamp(age / ring.life, 0, 1), radius = mix(ring.from, ring.to, 1 - Math.pow(1 - k, 2)), width = .5 + .8 * k, p = ring.mesh.geometry.attributes.position;
    for (let i = 0; i < SEGMENTS; i++) {
      const a = i / SEGMENTS * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      for (let j = 0; j < 2; j++) { const r = radius + (j ? width : 0), px = center.x + c * r, pz = center.z + s * r; p.setXYZ(i * 2 + j, px, (waterAt ? waterAt(px, pz) : 0) + .08, pz); }
    }
    p.needsUpdate = true; ring.mesh.material.opacity = .24 * Math.pow(1 - k, 1.6) * Math.min(1, age * 6); ring.mesh.visible = k < 1;
  }

  function bubbles(dt) {
    if (!spray) return;
    const sinking = t > DEFEAT.sink, after = t > DEFEAT.gone, rate = reduced() ? 10 : after ? 26 * Math.max(0, 1 - (t - DEFEAT.gone) / 2.2) : sinking ? 42 : 0;
    emitClock += dt * rate;
    while (emitClock >= 1) {
      emitClock -= 1;
      // Beads where the hull meets the water: within the hull's outline while it goes, then over the spot.
      const along = after ? (random() - .5) * 3 : (random() - .7) * length * .8, across = (random() - .5) * (after ? 3 : beam * 1.1);
      const h = info.heading, fx = -Math.sin(h), fz = -Math.cos(h), rx = Math.cos(h), rz = -Math.sin(h);
      const x = center.x + fx * along + rx * across, z = center.z + fz * along + rz * across, y = (waterAt ? waterAt(x, z) : 0) + .3, mist = random() < .35 ? 1 : 0;
      spray.emit({x, z, y, vx: (random() - .5) * .8, vz: (random() - .5) * .8, vy: .6 + random() * (after ? 1.2 : 2.2), life: .5 + random() * .6,
        size: .25 + random() * .45, grow: mist ? 1.4 : .3, drag: 1.2, fall: 6, mist, alpha: mist ? .3 : .7});
    }
  }

  function splash(count, strength) {
    if (!spray || reduced()) return;
    const h = info.heading, fx = -Math.sin(h), fz = -Math.cos(h);
    for (let i = 0; i < count; i++) {
      const a = random() * Math.PI * 2, x = center.x + fx * length * .35 + Math.cos(a) * 1.2, z = center.z + fz * length * .35 + Math.sin(a) * 1.2, out = 1 + random() * 2;
      spray.emit({x, z, y: (waterAt ? waterAt(x, z) : 0) + .3, vx: Math.cos(a) * out, vz: Math.sin(a) * out, vy: (1.5 + random() * 2.5) * strength, life: .6 + random() * .5,
        size: .5 + random() * .7, grow: 1.2, drag: .8, fall: 9, mist: random() < .4 ? 1 : 0, alpha: .75});
    }
  }

  /** Advance by real elapsed seconds (capped by the caller). */
  function update(elapsed) {
    if (!holding) return;
    const dt = clamp(elapsed, 0, .25), before = t; t += dt;
    if (running) {
      if (before < DEFEAT.sink && t >= DEFEAT.sink) { splash(10, 1); events.push(['water', +t.toFixed(3)]); }
      if (before < DEFEAT.quote && t >= DEFEAT.quote) {
        let ok = false; try { ok = !!play(); } catch { ok = false; }
        plays += ok ? 1 : 0; quoteState = ok ? 'playing' : 'silent'; showSub(true); events.push([ok ? 'quote' : 'quote-silent', +t.toFixed(3)]);
      }
      if (quoteState === 'playing' && t >= DEFEAT.quote + DEFEAT.quoteLength + .1) quoteState = 'done';
      if (before < DEFEAT.quote + DEFEAT.quoteLength + .35 && t >= DEFEAT.quote + DEFEAT.quoteLength + .35) showSub(false);
      if (before < 4.4 && t >= 4.4) { splash(14, .8); rings[0].born = t; }
      if (before < 4.85 && t >= 4.85) rings[1].born = t;
      if (t >= DEFEAT.results) finishCinematic('played');
    }
    if (before < 5.5 && t >= 5.5) rings[2].born = t;
    bubbles(dt);
    for (const ring of rings) if (t >= ring.born) ringAt(ring, t - ring.born); else ring.mesh.visible = false;
    if (!running && t > 9) holding = false;  // a few seconds of settling under the scorecard, then nothing more to draw
  }

  /** Call after every other system has placed the ship this frame. */
  function applyShip() {
    if (!info) return;
    const pose = sinkPose(t, info.side), way = info.speed / 1.5 * pose.drift, fx = -Math.sin(info.heading), fz = -Math.cos(info.heading);
    center = {x: info.x + fx * way, z: info.z + fz * way};
    ship.position.x += fx * way; ship.position.z += fz * way;
    ship.position.y -= pose.settle + depth * pose.down;
    euler.set(pose.pitch, 0, pose.roll, 'YXZ'); local.setFromEuler(euler);
    pivotA.set(0, 0, length * DEFEAT.pivot).applyQuaternion(ship.quaternion);           // bow at -Z, so +Z is towards the stern
    ship.quaternion.multiply(local); pivotB.set(0, 0, length * DEFEAT.pivot).applyQuaternion(ship.quaternion);
    ship.position.add(pivotA.sub(pivotB));
    const under = pose.down >= 1.66;                       // fully under: nothing left to clip against the troughs
    if (under !== hidShip) { hidShip = under; ship.visible = !under; }
    if (mask) {
      // The cinematic sea hides water inside the hull so waves never cross a low deck. A sinking hull must flood instead.
      if (t >= DEFEAT.sink && mask.uFloat) mask.uFloat.value.x = 1e4;
      if (mask.uShip) { mask.uShip.value.x = center.x + (pose.down > .3 ? 1e5 : 0); mask.uShip.value.y = center.z; }  // once the deck is under, no hull foam or sun shadow is left on the water
    }
  }

  /** Overrides the chase camera's targets. */
  function shot(position, look, aspect, base) {
    if (!info) return false;
    const s = defeatShot(t, {aspect, base}), h = info.heading, fx = -Math.sin(h), fz = -Math.cos(h), rx = Math.cos(h), rz = -Math.sin(h);
    const swing = s.swing * info.side, bx = -fx * Math.cos(swing) + rx * Math.sin(swing), bz = -fz * Math.cos(swing) + rz * Math.sin(swing);
    const water = waterAt ? waterAt(center.x, center.z) : 0;
    position.set(center.x + bx * s.back, Math.max(water + 3, s.up), center.z + bz * s.back);
    look.set(center.x + fx * s.ahead, water + s.aim, center.z + fz * s.ahead);
    return true;
  }

  function reset() {
    if (running) stop();
    running = false; holding = false; t = 0; revealed = false; quoteState = 'pending'; info = null; skipped = null; plays = 0; events = []; emitClock = 0;
    body.classList.remove('sn-defeat', 'sn-defeat-run'); showSub(false);
    if (hidShip) { hidShip = false; ship.visible = true; }
    if (savedFloat !== null && mask?.uFloat) mask.uFloat.value.x = savedFloat; savedFloat = null;
    for (const ring of rings) { ring.born = Infinity; ring.mesh.visible = false; }
  }

  return {start, update, applyShip, shot, skip, reset,
    get running() { return running; }, get holding() { return holding; }, get active() { return !!info; }, get side() { return info?.side || 1; }, get heading() { return info?.heading || 0; }, get time() { return t; },
    get state() { return {running, t: +t.toFixed(3), phase: info ? defeatPhase(t) : 'none', quote: quoteState, plays, skipped, revealed, depth: +depth.toFixed(2), events: events.slice(), shipHidden: hidShip, rings: rings.filter(r => r.mesh.visible).length, subtitle: sub.classList.contains('show') ? sub.textContent : '',
      wallSeconds: info ? +((performance.now() - startedAt) / 1000).toFixed(3) : 0}; }};
}
