/**
 * Captain V2: a skinned figure on a Mixamo skeleton, without clips of its own.
 *
 * The game already decides what the captain does (speech, missile alarm, dodge,
 * hit, victory dance) and poses two shoulder pivots and a holder for it. This
 * figure follows those same values, so every gesture keeps its moment and length,
 * and adds what a skeleton allows: elbows, knees, breath, and a back that stays
 * upright while the deck rolls. Cosmetic only; it reads poses and writes bones.
 */
const BONES = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', ...['Left', 'Right'].flatMap(s => ['Shoulder', 'Arm', 'ForeArm', 'Hand', 'UpLeg', 'Leg', 'Foot', 'ToeBase'].map(n => s + n))];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), smooth = v => { const t = clamp(v, 0, 1); return t * t * (3 - 2 * t); };
const HANG = .24; // radians the arms stand off the body, so the sleeves clear the jacket

/** Throws when the skeleton is not usable; the caller then keeps the previous captain. */
export function createCaptainFigure(THREE, scene, {height = 1.8, holder, arms, high = true}) {
  const bones = {}; let mesh = null; scene.traverse(o => { if (o.isBone) bones[o.name.replace(/^mixamorig:?/, '')] ??= o; if (o.isSkinnedMesh) mesh ??= o; });
  const missing = BONES.filter(n => !bones[n]); if (!mesh || missing.length) throw new Error(`The captain's skeleton is incomplete: ${missing.join(', ') || 'no skinned mesh'}`);
  const outer = new THREE.Group(), root = new THREE.Group(), turn = new THREE.Group(); outer.name = 'captain_v2'; turn.add(scene); root.add(turn); outer.add(root); scene.updateMatrixWorld(true);
  // Face -Z whichever way the file faces: the toes know. Then feet on the floor and true height.
  const at = name => bones[name].getWorldPosition(new THREE.Vector3()), heel = at('LeftFoot').add(at('RightFoot')), toe = at('LeftToeBase').add(at('RightToeBase')).sub(heel);
  turn.rotation.y = -Math.atan2(-toe.x, -toe.z); mesh.geometry.computeBoundingBox(); const box = mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld), scale = height / (box.max.y - box.min.y); turn.scale.setScalar(scale); turn.position.y = -box.min.y * scale;
  mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true; const material = mesh.material;
  // The suit is matt cloth. This scene's bright sky would still polish it, so the reflections are held back.
  material.metalness = 0; material.envMapIntensity = .45; material.side = THREE.FrontSide;
  // He mostly stands with the low sun in front of him. A little of his own colour keeps face and hair readable.
  material.emissive.set('#ffffff'); material.emissiveMap = material.map; material.emissiveIntensity = .2;
  const textures = []; for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap']) if (material[key]) { material[key].anisotropy = high ? 8 : 2; textures.push(material[key]); }

  // The scene has no shadow pass, so his feet get a soft dark patch that stays on the deck.
  const N = 32, soft = new Uint8Array(N * N * 4); for (let i = 0; i < N * N; i++) { const d = Math.hypot((i % N + .5) / N * 2 - 1, ((i / N | 0) + .5) / N * 2 - 1); soft[i * 4] = 12; soft[i * 4 + 1] = 18; soft[i * 4 + 2] = 28; soft[i * 4 + 3] = 170 * smooth(1 - d); }
  const patch = new THREE.DataTexture(soft, N, N); patch.colorSpace = THREE.SRGBColorSpace; patch.magFilter = THREE.LinearFilter; patch.needsUpdate = true;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(1.15, .95).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({map: patch, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2})); floor.name = 'captain_shadow'; floor.position.y = .015; floor.renderOrder = 1; outer.add(floor);

  root.updateMatrixWorld(true); const rest = {}, inRoot = new THREE.Quaternion(), whole = root.getWorldQuaternion(new THREE.Quaternion()).invert();
  for (const n of BONES) rest[n] = {q: bones[n].getWorldQuaternion(new THREE.Quaternion()).premultiply(whole), local: bones[n].quaternion.clone()};
  const hips = bones.Hips, hipsUp = new THREE.Vector3(0, 1, 0).applyQuaternion(hips.parent.getWorldQuaternion(new THREE.Quaternion()).invert()).multiplyScalar(1 / hips.parent.getWorldScale(new THREE.Vector3()).y);
  const thigh = at('LeftLeg').add(at('RightLeg')).sub(at('LeftUpLeg')).sub(at('RightUpLeg')).multiplyScalar(.5), shin = at('LeftFoot').add(at('RightFoot')).sub(at('LeftLeg')).sub(at('RightLeg')).multiplyScalar(.5), hipsRest = hips.position.clone();
  const sides = ['Left', 'Right'].map((name, i) => {
    const way = i ? 1 : -1, from = at(`${name}ForeArm`).sub(at(`${name}Arm`)).normalize(), fore = at(`${name}Hand`).sub(at(`${name}ForeArm`)).normalize(), down = new THREE.Vector3(way * Math.sin(HANG), -Math.cos(HANG), 0);
    return {name, way, hang: new THREE.Quaternion().setFromUnitVectors(from, down), foreHang: new THREE.Quaternion().setFromUnitVectors(fore, down), flex: .35};
  });
  // Fingers, for a closed hand on request (the defeat scene of review voyages). Each joint bends about the knuckle line,
  // towards the palm: the palm side is the one the thumb sits on. Nothing touches them unless asked.
  const fingers = [];
  for (const side of ['Left', 'Right']) {
    const j = n => bones[`${side}Hand${n}`];
    if (!['Index1', 'Pinky1', 'Middle1', 'Thumb2'].every(j)) continue;
    const across = at(`${side}HandIndex1`).sub(at(`${side}HandPinky1`)).normalize(), along = at(`${side}HandMiddle1`).sub(at(`${side}Hand`)).normalize();
    let palm = new THREE.Vector3().crossVectors(across, along).normalize(); if (palm.dot(at(`${side}HandThumb2`).sub(at(`${side}Hand`))) < 0) palm.negate();
    const curl = (bone, tip, toward, angle) => {
      if (!bone || !tip) return; const dir = tip.getWorldPosition(new THREE.Vector3()).sub(bone.getWorldPosition(new THREE.Vector3())).normalize();
      const axis = new THREE.Vector3().crossVectors(dir, toward).normalize(); if (!Number.isFinite(axis.x) || axis.lengthSq() < .5) return;
      fingers.push({bone, rest: bone.quaternion.clone(), axis: axis.applyQuaternion(bone.getWorldQuaternion(new THREE.Quaternion()).invert()), angle});
    };
    for (const f of ['Index', 'Middle', 'Ring', 'Pinky']) [1.3, 1.5, 1.05].forEach((angle, k) => curl(j(f + (k + 1)), j(f + (k + 2)), palm, angle));
    // The thumb folds in over the first two fingers.
    const over = at(`${side}HandMiddle2`).sub(at(`${side}HandThumb1`)).normalize();
    curl(j('Thumb1'), j('Thumb2'), over, .45); curl(j('Thumb2'), j('Thumb3'), palm, .5); curl(j('Thumb3'), j('Thumb4'), palm, .55);
  }
  /** Asked for by the game, 0..1: the right arm held up (the game lifts it; this steadies it and faces the head forward), closed hands, and how far the chin lifts with the arm (less when the camera is at eye level). */
  const pose = {raise: 0, fist: 0, chin: 1}; let curled = false;

  const q = new THREE.Quaternion(), p = new THREE.Quaternion(), e = new THREE.Euler(), X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1) , arm = new THREE.Quaternion(), bend = new THREE.Quaternion();
  /** Orientation of a bone's parent, in the figure's own frame. */
  function above(bone, out) { out.identity(); for (let o = bone.parent; o && o !== root; o = o.parent) out.premultiply(o.quaternion); return out; }
  /** Gives a bone an orientation in the figure's frame. Call from the hips outwards. */
  function aim(name, wanted) { bones[name].quaternion.copy(above(bones[name], inRoot).invert()).multiply(wanted); }
  const home = {x: holder.position.x}; let clock = 0, crouch = 0, jolt = 0, hits = null, speech = 0;

  /** tilt: the ship's pitch and roll. impact: 0..1 as the bow lands. */
  function update(dt, {state = 'playing', tilt = null, impact = 0, run = null} = {}) {
    if (state === 'paused' || state === 'help') return; clock += Math.min(dt, .1);
    const yaw = holder.rotation.y, c = Math.cos(yaw), s = Math.sin(yaw), won = state === 'won';
    // His feet stay down: the old figure's victory hop becomes a bounce in the knees.
    root.rotation.set(0, yaw, holder.rotation.z * .6); root.position.set((holder.position.x - home.x) * .84, 0, 0); floor.position.x = root.position.x; floor.rotation.y = yaw;
    if (run && hits !== null && run.hits > hits) jolt = 1; hits = run ? run.hits : null; jolt *= Math.exp(-dt * 3.2);
    const raised = Math.max(Math.abs(arms[0].rotation.z), Math.abs(arms[1].rotation.z)), want = clamp(.10 + impact * .34 + jolt * .42 + (won ? .16 + .16 * Math.sin(clock * 8) : 0) + smooth(raised / 2) * .07, 0, .62);
    crouch += (want - crouch) * (1 - Math.exp(-dt * 9));
    // Knees: thighs forward, shins back, feet flat. The hips come down by exactly what the legs lose.
    hips.position.copy(hipsRest).addScaledVector(hipsUp, (thigh.y + shin.y) * (1 - Math.cos(crouch)) + (thigh.z - shin.z) * Math.sin(crouch));
    aim('Hips', q.copy(rest.Hips.q));
    for (const side of ['Left', 'Right']) { aim(`${side}UpLeg`, q.setFromAxisAngle(X, crouch).multiply(rest[`${side}UpLeg`].q)); aim(`${side}Leg`, q.setFromAxisAngle(X, -crouch).multiply(rest[`${side}Leg`].q)); aim(`${side}Foot`, q.copy(rest[`${side}Foot`].q)); }
    // The deck tilts under the feet; the back answers, so the head stays close to upright. Seen in the figure's own frame.
    const px = tilt ? -tilt.x * .7 : 0, rz = tilt ? -tilt.z * .7 : 0, leanX = clamp(px * c - rz * s, -.3, .3) - crouch * .42 - jolt * .22, leanZ = clamp(px * s + rz * c, -.3, .3), breath = Math.sin(clock * 1.7) * .014;
    ['Spine', 'Spine1', 'Spine2'].forEach((n, i) => aim(n, p.setFromEuler(e.set(leanX * (i + 1) / 3 + breath * i, 0, leanZ * (i + 1) / 3)).multiply(rest[n].q)));
    const talk = clamp((-arms[1].rotation.x - .2) / .3, 0, 1) * (1 - smooth(Math.abs(arms[1].rotation.z) / .5)); speech += (talk - speech) * (1 - Math.exp(-dt * 8));
    const gaze = pose.raise > 0 ? smooth(pose.raise) : 0, look = (Math.sin(clock * .43) * .16 * (1 - speech) + speech * .35) * (1 - gaze), nod = (speech * Math.sin(clock * 9) * .045 + jolt * .16) * (1 - gaze);
    aim('Neck', p.setFromEuler(e.set(leanX * .55 + nod * .4 + gaze * .06 * pose.chin, look * .4, leanZ * .5)).multiply(rest.Neck.q)); aim('Head', p.setFromEuler(e.set(leanX * .2 + nod + gaze * .12 * pose.chin, look, leanZ * .2, 'YXZ')).multiply(rest.Head.q)); e.order = 'XYZ';
    for (let i = 0; i < 2; i++) {
      const {name, way, hang, foreHang} = sides[i], a = arms[i].rotation, lifted = Math.abs(a.z), low = 1 - smooth(lifted / .6), back = Math.max(0, -a.x - .2);
      // Victory: fists pump in turn at chest height, clear of the face. Otherwise:
      // the old figure's straight arm swings back as it speaks; this one lifts its forearm and talks with its hand.
      const x = won ? .12 + (a.x - .8) * .5 : a.x + .2 + low * back * (1.35 + (i ? .22 * Math.sin(clock * 5.2) : 0)), bent = won ? 1.42 + (a.x - .8) * .3 : .34 + low * back * (3.4 + Math.sin(clock * 6.1 + i) * .55) + (1 - low) * (.45 + .12 * Math.sin(clock * 7 + i)) + crouch * .4;
      const hold = i === 1 && pose.raise > 0 ? smooth(pose.raise) : 0;
      sides[i].flex += (clamp(hold ? bent + (.3 - bent) * hold : bent, .1, 1.7) - sides[i].flex) * (1 - Math.exp(-dt * 11));
      arm.setFromEuler(e.set(x, 0, a.z)).premultiply(p.setFromEuler(e.set(leanX * .6, 0, leanZ * .6)));
      // Above shoulder height the collar bone carries part of the way, or the sleeve would fold.
      aim(`${name}Shoulder`, q.setFromAxisAngle(Z, way * clamp((lifted - .7) * .3, 0, .42)).premultiply(p).multiply(rest[`${name}Shoulder`].q));
      aim(`${name}Arm`, q.copy(arm).multiply(hang).multiply(rest[`${name}Arm`].q));
      aim(`${name}ForeArm`, q.copy(arm).multiply(bend.setFromAxisAngle(X, sides[i].flex)).multiply(foreHang).multiply(rest[`${name}ForeArm`].q));
    }
    const fist = clamp(pose.fist, 0, 1);
    if (fist > 0 || curled) { for (const f of fingers) f.bone.quaternion.copy(f.rest).multiply(q.setFromAxisAngle(f.axis, f.angle * smooth(fist))); curled = fist > 0; }
  }
  /** Back to the pose in the file. */
  function reset() { for (const n of BONES) bones[n].quaternion.copy(rest[n].local); hips.position.copy(hipsRest); root.position.set(0, 0, 0); root.rotation.set(0, 0, 0); clock = crouch = jolt = speech = 0; hits = null; pose.raise = pose.fist = 0; pose.chin = 1; for (const f of fingers) f.bone.quaternion.copy(f.rest); curled = false; }
  return {root: outer, mesh, floor, material, bones, textures, pose, fingers: fingers.length, fingerRest: name => fingers.find(f => f.bone === bones[name])?.rest, update, reset, dispose() { outer.removeFromParent(); mesh.geometry.dispose(); floor.geometry.dispose(); floor.material.dispose(); patch.dispose(); material.dispose(); for (const t of textures) t.dispose(); mesh.skeleton.dispose(); }};
}
