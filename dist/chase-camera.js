/**
 * Chase views for the cinematic look. 'near' and 'far' are the game's own two
 * cameras, unchanged; 'close' is lower and nearer, so the captain and the waves carry
 * the picture while the water ahead stays open. The button steps through all three.
 * Presentation only: it is never handed to the simulation.
 */
export const VIEWS = Object.freeze({
  // back and up place the camera, ahead and aim the point it looks at. At full speed the follow lag adds about 4.7 to back.
  close: Object.freeze({label: 'Close camera', back: 16.4, up: 7.4, ahead: 30, aim: 2.2, narrow: 1.14}),
  near: Object.freeze({label: 'Near camera', back: 28, up: 11.5, ahead: 27, aim: 2, framed: true}),
  far: Object.freeze({label: 'Far camera', back: 43, up: 18, ahead: 27, aim: 2, framed: true})
});
const ORDER = Object.keys(VIEWS);

/** Null unless the modelled vessel is there: the close view is composed for it. */
export function installChaseCamera(assets, place = globalThis.location) {
  if (!assets) return null;
  const asked = new URLSearchParams(place?.search || '').get('view'); let mode = ORDER.includes(asked) ? asked : 'close';
  const now = () => mode === 'close' && !assets.vessel ? 'near' : mode; // with the original hull the close view would sit in its stern
  return {
    get mode() { return now(); }, get far() { return now() === 'far'; }, get label() { return VIEWS[now()].label; },
    set(value) { if (ORDER.includes(value)) mode = value; return now(); },
    next() { mode = now(); do mode = ORDER[(ORDER.indexOf(mode) + 1) % ORDER.length]; while (mode === 'close' && !assets.vessel); return now(); },
    /** Distances for this frame. aspect: a tall phone screen steps back a little, or the hull would fill it. */
    framing(aspect = 1.78) { const v = VIEWS[now()], k = v.framed ? assets.framing || 1 : aspect < .8 ? v.narrow : 1; return {back: v.back * k, up: v.up * k, ahead: v.ahead, aim: v.aim}; }
  };
}
