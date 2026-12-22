/**
 * The course, shown once before a voyage: captain, strait, flight along the real route,
 * harbour, and back to the helm. Localhost comparison only, with the modelled assets.
 *
 * It runs entirely before the game's reset(). The run on screen is a stage copy: its clock
 * counts up to zero so waves and drones flow into the voyage without a jump, and reset()
 * then builds the real run. Nothing is stepped, scored, timed, recorded or sent here, and
 * skipping ends in that same reset(). Options: intro=off, intro=always.
 */
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x)), ease = x => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
export const COUNT = Object.freeze({from: 3, beat: .8}), COUNT_LENGTH = COUNT.from * COUNT.beat;
const DIP = .16; // seconds of darkness on each side of a cut

/**
 * Every shot is a list of keys: [seconds, camera x y z, looks at x y z, lens]. Places along the route are
 * given from the middle of the channel, so the camera can never meet the cliffs. home: the chase camera's pose.
 */
export function storyboard({channelAt, courseLength, harbour, ship, home, aspect = 1.78}) {
  const at = (z, off, y) => [channelAt(z).center + off, y, z], tall = aspect < .8, lens = v => tall ? v * 1.22 : v, [sx, sz] = ship;
  const shots = [
    {name: 'captain', focus: 'ship', keys: [ // his face, then round his shoulder and up until the strait opens
      [0, sx + 3.2, 2.2, sz + .7, sx + .05, 2.02, sz + 5, lens(25)], [1.5, sx + 4.2, 2.5, sz + 2.2, sx + .05, 2.02, sz + 4.8, lens(26)],
      [2.8, sx + 7.2, 8.6, sz + 18, sx, 3.4, sz - 6, lens(42)], [4.3, sx + 3, 21, sz + 37, sx, 4, sz - 60, lens(52)]]},
    {name: 'narrows', focus: 'camera', keys: [ // low over the water, under the first drones
      [0, ...at(-70, -13, 8), ...at(-205, 8, 13), lens(58)], [1.05, ...at(-182, -9, 7), ...at(-300, 6, 13), lens(58)], [2.2, ...at(-305, 12, 15), ...at(-460, 2, 15), lens(58)]]},
    {name: 'bend', focus: 'camera', keys: [ // high over the turn, with the patrols and the guns below
      [0, ...at(-560, 24, 58), ...at(-745, -14, 12), lens(54)], [1.1, ...at(-660, 12, 52), ...at(-850, -8, 14), lens(54)], [2.3, ...at(-780, -8, 44), ...at(-980, 4, 16), lens(54)]]},
    {name: 'harbour', focus: 'harbour', keys: tall ? [ // a tall screen cannot hold both, so it turns from the lighthouse to the dock
      [0, harbour[0] - 40, 17, harbour[1] + 84, harbour[0] - 25, 11, harbour[1] - 46, lens(42)], [1.1, harbour[0] - 26, 14, harbour[1] + 72, harbour[0] - 6, 9, harbour[1] - 44, lens(42)], [2.2, harbour[0] - 6, 12, harbour[1] + 62, harbour[0] + 27, 6, harbour[1] - 38, lens(42)]] : [ // lighthouse first, the dock behind it
      [0, harbour[0] - 46, 18, harbour[1] + 96, harbour[0] - 6, 10, harbour[1] - 44, lens(42)], [1.1, harbour[0] - 31, 13.5, harbour[1] + 68, harbour[0] + 5, 8, harbour[1] - 42, lens(41)], [2.2, harbour[0] - 12, 10, harbour[1] + 50, harbour[0] + 15, 6, harbour[1] - 36, lens(41)]]},
    {name: 'helm', focus: 'ship', settle: true, keys: [ // down behind the stern, into the player's own view
      [0, sx - 13, 26, sz + 50, sx, 6, sz - 80, home.fov], [1.4, ...home.position, ...home.target, home.fov]]}
  ];
  let start = 0; for (const s of shots) { s.start = start; s.length = s.keys.at(-1)[0]; start += s.length; } return {shots, count: start, length: start + COUNT_LENGTH};
}
/** Smooth through every key, with the speed the neighbouring keys imply. A settling shot arrives at rest. */
export function pose(shot, t, out = []) {
  const k = shot.keys, n = k.length; t = clamp(t, 0, shot.length); let i = 0; while (i < n - 2 && t > k[i + 1][0]) i++;
  const a = k[i], b = k[i + 1], span = b[0] - a[0], u = (t - a[0]) / span, u2 = u * u, u3 = u2 * u;
  const slope = (j, c) => { if (shot.settle && j === n - 1) return 0; const p = k[Math.max(0, j - 1)], q = k[Math.min(n - 1, j + 1)]; return (q[c] - p[c]) / (q[0] - p[0]); };
  for (let c = 1; c < 8; c++) out[c - 1] = (2 * u3 - 3 * u2 + 1) * a[c] + (u3 - 2 * u2 + u) * span * slope(i, c) + (3 * u2 - 2 * u3) * b[c] + (u3 - u2) * span * slope(i + 1, c);
  return out;
}
/** Reduced motion: every view holds almost still, and the flights are left out. */
export function gentle(board) {
  const shots = board.shots.filter(s => s.name !== 'narrows' && s.name !== 'bend').map(s => {
    if (s.settle) return {...s, keys: [[0, ...s.keys.at(-1).slice(1)], [.6, ...s.keys.at(-1).slice(1)]]};
    const still = s.keys[1]; return {...s, keys: [[0, ...still.slice(1)], [2.6, ...still.slice(1)]]};
  }); let start = 0; for (const s of shots) { s.start = start; s.length = s.keys.at(-1)[0]; start += s.length; } return {shots, count: start, length: start + COUNT_LENGTH};
}

const CSS = `
#intro-film{position:fixed;inset:0;z-index:9;pointer-events:none;color:#f3f1e8;font-family:"Avenir Next","Segoe UI",system-ui,sans-serif;overflow:hidden}
#intro-film .dark{position:absolute;inset:0;background:#02090d}
#intro-film .bar{position:absolute;left:0;right:0;height:9vh;background:#02090d;transition:transform .7s cubic-bezier(.4,0,.2,1)}
#intro-film .bar.top{top:0;transform:translateY(-101%)}#intro-film .bar.low{bottom:0;transform:translateY(101%)}
#intro-film.framed .bar{transform:none}
#intro-film .title{position:absolute;left:0;right:0;bottom:27vh;text-align:center;text-shadow:0 1px 22px #001018b0,0 0 2px #00101880}
#intro-film .title b{display:block;font-weight:300;font-size:clamp(20px,3.5vw,58px);letter-spacing:.42em;text-indent:.42em;opacity:0;transition:opacity .9s,letter-spacing 2.6s cubic-bezier(.2,.6,.2,1)}
#intro-film .title i{display:block;width:min(150px,22vw);height:1px;margin:1.5vh auto;background:#f3f1e8;opacity:0;transform:scaleX(0);transition:opacity .8s,transform 1.1s}
#intro-film .title span{display:block;font-size:clamp(11px,1.1vw,17px);letter-spacing:.3em;text-indent:.3em;text-transform:uppercase;opacity:0;transition:opacity .8s}
#intro-film .title b.on{opacity:1;letter-spacing:.5em}#intro-film .title i.on{opacity:.65;transform:none}#intro-film .title span.on{opacity:.92}
#intro-film .count{position:absolute;left:0;right:0;top:24vh;text-align:center;font-weight:200;font-size:clamp(70px,15vh,150px);line-height:1;text-shadow:0 2px 30px #001018a0}
#intro-film button{pointer-events:auto;position:absolute;right:max(18px,env(safe-area-inset-right));bottom:max(16px,env(safe-area-inset-bottom));min-width:104px;min-height:46px;padding:0 20px;border:1px solid #f3f1e855;border-radius:24px;background:#071f2bb8;color:#f3f1e8;font:500 14px/1 inherit;letter-spacing:.04em;cursor:pointer}
body.counting #intro-film button{right:auto;left:50%;bottom:auto;top:calc(24vh + clamp(70px,15vh,150px) + 14px);transform:translateX(-50%);min-height:44px;background:#071f2b80}
#intro-film button:hover{background:#17414f}#intro-film button small{opacity:.6;margin-left:8px;font-size:11px}
@media(pointer:coarse){#intro-film button{min-height:52px;min-width:120px}#intro-film button small{display:none}}
body.filming header,body.filming #hud,body.filming #reading,body.filming #toast,body.filming #controls,body.filming #captain-bubble,body.filming .credits-link{opacity:0!important;visibility:hidden;pointer-events:none!important}
body.filming.counting header,body.filming.counting #hud,body.filming.counting #controls{opacity:1!important;visibility:visible;transition:opacity .9s}
body.filming.counting #controls{pointer-events:auto!important}`;

/** Null unless the modelled comparison is on. */
export function installIntroFilm(THREE, {assets, place = globalThis.location, document = globalThis.document, reducedMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)'), ...options}) {
  if (!assets || !document?.createElement) return null;
  const query = new URLSearchParams(place?.search || ''), when = ['off', 'always'].includes(query.get('intro')) ? query.get('intro') : 'first';
  return createIntroFilm(THREE, {assets, document, when, calm: () => query.get('motion') === 'reduced' || !!reducedMotion?.matches, ...options});
}

export function createIntroFilm(THREE, {assets, document, when = 'first', calm = () => false, camera, ocean, channelAt, courseLength, harbour, ship, home, sound = () => {}, onStage = () => {}}) {
  const look = new THREE.Vector3(), values = []; let ui = null, board = null, done = null, t = 0, shot = null, counting = false, beat = 0, frames = 0, spent = 0, checked = false, leaving = null;
  function build() {
    const style = document.createElement('style'); style.textContent = CSS; document.head.append(style); const make = (tag, name, parent, text = '') => { const e = document.createElement(tag); e.className = name; e.textContent = text; parent.append(e); return e; };
    const root = document.createElement('div'); root.id = 'intro-film'; root.setAttribute('role', 'region'); root.setAttribute('aria-label', 'Course introduction');
    const dark = make('div', 'dark', root); make('div', 'bar top', root); make('div', 'bar low', root); const title = make('div', 'title', root), name = make('b', '', title, 'STRAIT OF HORMUZ'), rule = make('i', '', title), distance = make('span', '', title), count = make('div', 'count', root); count.setAttribute('aria-live', 'assertive');
    const skip = make('button', '', root, 'Skip'); skip.type = 'button'; skip.setAttribute('aria-label', 'Skip the introduction'); make('small', '', skip, 'Esc'); skip.addEventListener('click', () => end(true));
    return {root, dark, name, rule, distance, count, skip};
  }
  const cls = (e, on) => e.classList.toggle('on', on);
  const shotAt = time => board.shots.findLast(s => time >= s.start) || board.shots[0];
  const focusOf = s => s.focus === 'camera' ? [camera.position.x + (look.x - camera.position.x) * .35, camera.position.z + (look.z - camera.position.z) * .35] : s.focus === 'harbour' ? [harbour[0] - 12, harbour[1] + 20] : ship();

  /** stage: the run being shown. onEnd(skipped) must start the real voyage. */
  function play({onEnd}) {
    ui ??= build(); document.body.append(ui.root); document.body.classList.add('filming'); document.body.classList.remove('counting'); clearTimeout(leaving); ui.root.style.opacity = 1; ui.root.style.transition = ''; ui.skip.hidden = false;
    const aspect = camera.aspect; board = storyboard({channelAt, courseLength, harbour, ship: ship(), home: home(), aspect}); if (calm()) board = gentle(board);
    done = onEnd; t = 0; shot = null; counting = false; beat = 0; frames = 0; spent = 0; checked = false; ui.count.textContent = ''; for (const e of [ui.name, ui.rule, ui.distance]) cls(e, false); ui.dark.style.opacity = 1;
    const [, z] = ship(); ui.distance.textContent = `${Math.round(courseLength + z).toLocaleString('en-US')} m to harbour`;
    onStage(-board.length);
  }
  /** Draws one frame from each cut while the picture is still dark, so no shot stutters on its first frame. */
  function prime(draw) { for (const s of board.shots) { t = s.start; aim(); draw(); } t = 0; aim(); }
  function aim() {
    shot = shotAt(t); pose(shot, t - shot.start, values); camera.position.set(values[0], values[1], values[2]); look.set(values[3], values[4], values[5]);
    if (camera.fov !== values[6]) { camera.fov = values[6]; camera.updateProjectionMatrix(); } camera.lookAt(look); camera.updateMatrixWorld(); const f = focusOf(shot); assets.lookFrom({x: f[0], z: f[1]});
  }
  /** elapsed: real seconds since the last frame, so a slow machine sees fewer frames and not a longer film. */
  function update(elapsed) {
    if (!done) return; elapsed = clamp(elapsed, 0, .25); frames++; spent += elapsed; t += elapsed;
    // A machine that cannot draw the flight smoothly goes straight to the helm.
    if (!checked && spent > 1.6) { checked = true; if (frames / spent < 14) t = Math.max(t, board.shots.at(-1).start); }
    onStage(Math.min(0, t - board.length)); aim();
    let dark = 1 - ease(t / .7); for (const s of board.shots) if (s.start > 0) dark = Math.max(dark, 1 - Math.abs(t - s.start) / DIP); ui.dark.style.opacity = clamp(dark, 0, 1).toFixed(3);
    const framed = t < board.count - .5; ui.root.classList.toggle('framed', framed); const reveal = board.shots[0].length * .5, off = board.shots.at(-2).start + board.shots.at(-2).length * .55; cls(ui.name, t > reveal && t < off); cls(ui.rule, t > reveal + 1.4 && t < off); cls(ui.distance, t > reveal + 1.8 && t < off);
    if (t >= board.count) {
      if (!counting) { counting = true; document.body.classList.add('counting'); }
      const left = COUNT.from - Math.floor((t - board.count) / COUNT.beat); if (left !== beat && left > 0) { beat = left; ui.count.textContent = left; sound('count', left); }
      const u = (t - board.count) % COUNT.beat / COUNT.beat; ui.count.style.opacity = (1 - ease(u * 1.15 - .1)).toFixed(3); ui.count.style.transform = `scale(${(1.12 - .16 * u).toFixed(3)})`;
    }
    if (t >= board.length) end(false);
  }
  /** The far water and the harbour follow the camera instead of the moored ship. Call after the sea's own update. */
  function placeSea() { if (!done) return; const [x, z] = focusOf(shot); ocean.mesh.position.set(x, 0, z); ocean.uniforms.uAnchor.value.set(x, z); }
  function end(skipped) {
    if (!done) return; const finish = done; done = null; counting = false; assets.lookFrom(null); document.body.classList.remove('filming', 'counting'); ui.root.classList.remove('framed'); ui.skip.hidden = true; for (const e of [ui.name, ui.rule, ui.distance]) cls(e, false); ui.count.textContent = ''; ui.dark.style.opacity = 0;
    // A skipped film would cut hard from a cliff to the stern; a breath of dark hides it without delaying the start.
    if (skipped) { ui.dark.style.opacity = .85; requestAnimationFrame?.(() => { ui.dark.style.transition = 'opacity .3s'; ui.dark.style.opacity = 0; }); }
    const root = ui.root, dark = ui.dark; leaving = setTimeout(() => { if (!done) { dark.style.transition = ''; root.remove(); } }, 900); finish(skipped);
  }
  const SKIP = ['Escape', 'Enter', ' '];
  return {play, prime, update, placeSea, skip: () => end(true), when,
    /** True when the key was the film's to use. */
    key(event) { if (!done || event.repeat || event.ctrlKey || event.metaKey || event.altKey || !SKIP.includes(event.key)) return false; event.preventDefault?.(); end(true); return true; },
    /** A small second button beside 'Sail again': retries stay instant, the film stays available. */
    addReplay(button, start) {
      if (when !== 'first' || !button?.after) return; const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Sail again with the introduction'; b.style.cssText = 'all:unset;display:block;margin:12px auto 0;padding:8px 10px;cursor:pointer;font-size:12px;color:#b2c7c7;text-decoration:underline;text-underline-offset:3px'; b.addEventListener('click', start); button.after(b);
    },
    get active() { return !!done; }, get counting() { return !!done && counting; }, get time() { return t; }, get board() { return board; }, get shot() { return shot?.name; },
    seek(value) { t = value; aim(); }};
}
