/**
 * Close framing for both endings: the captain's last line as the ship goes under, and the dance at the dock.
 * Also the picture behind the entry screen.
 *
 * Pure presentation maths. It is given where the captain's head and feet are on screen this frame and answers
 * where the camera goes; it never sees the run. The approved wide shots stay underneath: the defeat starts from the
 * gameplay camera, comes in for the line and goes back to the wide view of the empty water.
 */
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** Seconds after the final hit: hold the impact, be close before the line (2.00), stay for all of it (4.41), then let go. */
export const CLOSE = Object.freeze({from: .45, near: 1.7, hold: 4.45, wide: 5.15});
/** How much of the close view is in the picture at time t, 0..1. */
export function closeWeight(t) { return smooth(CLOSE.from, CLOSE.near, t) * (1 - smooth(CLOSE.hold, CLOSE.wide, t)); }

/** distance and height in captain heights; swing off the stern in radians; x, y: where his chest sits on screen, -1..1. */
export function defeatFraming(aspect = 1.78) {
  return aspect < 1 ? {fov: 44, distance: 2.9, swing: .92, height: .95, x: 0, y: .12} : {fov: 38, distance: 2.8, swing: .92, height: .95, x: 0, y: .08};
}
/** The score card of the speech covers the foot of a tall screen, or the lower right of a wide one: he dances clear of it. */
export function victoryFraming(aspect = 1.78, width = 1440) {
  if (aspect < 1) return {fov: 40, distance: 3.35, swing: -.2, height: .95, x: 0, y: .3};
  return {fov: 34, distance: 3.3, swing: -.22, height: .9, x: -.95 * Math.min(380, .46 * width) / width, y: .02};
}

/** Entry screen: from low behind his shoulder down the strait, with the ship in the gap the title, the form or the column leaves free. */
export function entryFraming(aspect = 1.78) {
  return aspect < 1 ? {fov: 64, distance: 5.6, swing: -.3, height: 1.75, x: 0, y: .3} : {fov: 56, distance: 5, swing: -.3, height: 1.6, x: .3, y: -.22};
}

/**
 * Places the camera and what it looks at. head, feet: world points. heading: the ship's. side: 1 or -1.
 * water: height of the sea at the captain; waterAt: under the camera, so a swell never covers the lens.
 */
export function placeClose(framing, {head, feet, heading, side = 1, tall, aspect, water = 0, waterAt = null}, position, look) {
  const fx = -Math.sin(heading), fz = -Math.cos(heading), rx = Math.cos(heading), rz = -Math.sin(heading), swing = framing.swing * side, d = framing.distance * tall;
  const bx = -fx * Math.cos(swing) + rx * Math.sin(swing), bz = -fz * Math.cos(swing) + rz * Math.sin(swing); // from the captain to the camera
  const chest = Math.max(feet.y + (head.y - feet.y) * .62, water + .22 * tall);          // as he goes under, the eye stops at the waterline
  const px = head.x + bx * d, pz = head.z + bz * d, sea = waterAt ? waterAt(px, pz) : water;
  position.set(px, Math.max(chest + (framing.height - .62) * tall, sea + .6 * tall), pz);
  const half = Math.tan(framing.fov * Math.PI / 360) * d, sideways = -framing.x * half * aspect;
  // Seen from the camera, right is up × back.
  look.set(head.x + bz * sideways, chest - framing.y * half, head.z - bx * sideways);
  return framing.fov;
}
