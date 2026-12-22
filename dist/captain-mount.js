/**
 * Where the captain stands on the patrol vessel, and the socket for the next character.
 *
 * The anchor is in metres: its scale turns metres into game units, so a replacement
 * GLB built at its true height (feet at the origin, Y up, facing -Z) needs no tuning:
 *   sceneAssets.captain.attach(await loader.loadAsync('./models/captain.glb'))
 * A figure without clips can follow the game's own gestures instead: see captain-v2.js and wear().
 * Sizes multiply a realistic person (1). 'now' is the present figure at its present size, or CAPTAIN_SIZE for a new one.
 */
export const CAPTAIN_HEIGHT = 1.8;
/** Chosen by eye in play: 60% above the first version's 2. His head is level with the bridge roof, his feet and hands clear everything on deck. */
export const CAPTAIN_SIZE = 3.2;
/** Clip names a replacement may bring. Only idle is required; a missing one falls back to idle. */
export const CAPTAIN_CLIPS = Object.freeze({idle: true, talk: true, warning: false, hit: false, dodge: false, victory: true, defeat: false}); // true: loops
const PRESENT = {height: 4.31, scale: .8 * .62, feet: [0, 1.65, 3.55]}; // the current figure inside its holder

export function createCaptainMount(THREE, {anchor, captain, home, unitsPerMetre}) {
  const socket = new THREE.Group(), model = new THREE.Group(); socket.name = 'captain_present'; model.name = 'captain_model'; anchor.add(socket, model);
  let figure = null, mixer = null, actions = {}, playing = '', size = 'now', active = false, until = 0, seen = null;
  const tall = PRESENT.height * PRESENT.scale;
  function place() {
    const factor = size === 'now' ? (model.children.length ? CAPTAIN_SIZE : tall / (CAPTAIN_HEIGHT * unitsPerMetre)) : Number(size); anchor.scale.setScalar(unitsPerMetre * factor);
    // The old figure is taller than a person inside its holder; bring it to CAPTAIN_HEIGHT and put its feet on the anchor.
    const s = CAPTAIN_HEIGHT / tall; socket.scale.setScalar(s); socket.position.set(-PRESENT.feet[0] * s, -PRESENT.feet[1] * s, -PRESENT.feet[2] * s);
  }
  function use(value, next = size) {
    active = !!value; size = next; place(); const own = active && !model.children.length;
    (active ? socket : home).add(captain); captain.visible = !active || own; model.visible = active;
  }
  /** Accepts a loaded GLB ({scene, animations}). Returns the clips it recognised. */
  function attach({scene, animations = []}) {
    detach(); model.add(scene); scene.traverse(o => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; o.frustumCulled = !o.isSkinnedMesh; } });
    if (animations.length) { mixer = new THREE.AnimationMixer(scene); for (const clip of animations) if (Object.hasOwn(CAPTAIN_CLIPS, clip.name)) { const a = actions[clip.name] = mixer.clipAction(clip); if (!CAPTAIN_CLIPS[clip.name]) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; } } cue('idle'); }
    use(active); return Object.keys(actions);
  }
  /** Puts on a figure that follows the holder's pose, or takes it off with null. */
  function wear(next) { if (next === figure) return; detach(); figure = next; if (next) { next.reset(); model.add(next.root); } if (active) use(true); }
  function detach() { figure = null; mixer?.stopAllAction(); mixer = null; actions = {}; playing = ''; model.clear(); if (active) use(true); }
  function cue(name) {
    if (!actions[name]) name = 'idle'; if (name === playing || !actions[name]) return; const before = actions[playing], next = actions[name];
    next.reset().play(); if (before) next.crossFadeFrom(before, .25, false); playing = name; until = CAPTAIN_CLIPS[name] ? 0 : next.getClip().duration;
  }
  /** Picks a clip from what happened in the run. It only reads. */
  function update(dt, run, state, motion = null) {
    if (figure && active) return figure.update(dt, {...motion, run, state});
    if (!mixer) return; mixer.update(dt); if (until > 0 && (until -= dt) <= 0) { until = 0; cue('idle'); }
    const now = {hits: run.hits, missile: run.missileId, dodges: run.droneDodges + run.missilesDodged};
    if (state === 'won') cue('victory'); else if (state === 'lost') cue('defeat'); else if (seen) { if (now.hits > seen.hits) cue('hit'); else if (now.missile > seen.missile) cue('warning'); else if (now.dodges > seen.dodges) cue('dodge'); else if (playing === 'victory' || playing === 'defeat') cue('idle'); } seen = now;
  }
  place(); return {anchor, model, use, attach, wear, detach, cue, update, get figure() { return figure; }, get size() { return size; }, get clip() { return playing; }};
}
