/**
 * Season 3: the Thumb Arc HUD (owner-approved Option B), the default on phones and desktops alike.
 *
 * Locally, ?hud=classic keeps the existing HUD as the control. On a desktop the same layout is a little
 * larger, and the equipment buttons carry their keyboard shortcuts (W, Space).
 * The choice is independent of the ?s3= gameplay variant, and both HUDs run the same rules:
 * this module only reads the run and calls the game's own actions (intercept, boost, pause).
 * It never writes to the run, so it cannot change gameplay or replays.
 *
 *   right thumb  the existing joystick, moved to the bottom-right and restyled (same maths)
 *   left thumb   Intercept and Boost on a compact arc; &slots=1 previews the future shield/repair slots
 *   top          one status bar (hull, distance, speed, pause) and a chevron for the existing map
 *   sky          one notification stack: danger first, then mines, then feedback and dialogue
 */
import {isLocal} from './presentation.js';
import {COURSE_LENGTH, MAX_HEALTH, BOOST_DURATION} from './logic.js?v=21';
import {MINE_FIELD_SPAN} from './season3-logic.js';

/** True on a touch-first device (a phone or tablet), false with a mouse. */
export const coarsePointer = () => !!globalThis.matchMedia?.('(pointer: coarse)')?.matches;

/**
 * The HUD asked for in the address, or null. Always null on a non-local host.
 * A Season 3 review voyage (?s3=) without ?hud= gets Thumb Arc on every device;
 * ?hud=classic keeps the comparison available locally.
 */
export function hudChoice(place = globalThis.location, {release = false} = {}) {
  return reviewHud(place) || (release ? {hud: 'arc', slots: false, implicit: true, release: true} : null);
}
/** Season 3 release: with release set, a voyage without a review choice gets Thumb Arc, on touch and with a mouse alike. */
function reviewHud(place) {
  if (!isLocal(place)) return null;
  const query = new URLSearchParams(place.search || ''), asked = (query.get('hud') || '').toLowerCase();
  const hud = asked === 'arc' || asked === 'classic' ? asked : query.has('s3') ? 'arc' : '';
  if (!hud) return null;
  return {hud, slots: hud === 'arc' && query.get('slots') === '1', implicit: hud !== asked};
}

export const knots = speed => Math.round(Math.abs((Number(speed) || 0) * 1.94384));
export function formatRemaining(metres) {
  const m = Math.max(0, Math.round(Number(metres) || 0));
  return m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${m} m`;
}

/** Mine warning for the danger line, or ''. Same thresholds as the Season 3 badge. */
export function mineWarning(run) {
  if (!run.mines || run.state !== 'playing') return '';
  const ahead = run.z - MINE_FIELD_SPAN.near;
  if (ahead > 0 && ahead < 170) return `Mines ahead · ${Math.round(ahead)} m`;
  if (run.z >= MINE_FIELD_SPAN.far - 6 && run.z <= MINE_FIELD_SPAN.near + 6) return 'In the minefield';
  return '';
}

/**
 * Everything the Arc HUD shows, from the run alone. Pure: reads, never writes.
 * target is the intercept target index, or -1 when none is eligible.
 */
export function arcView(run, {state = 'playing', target = -1, storedBoost = false} = {}) {
  const playing = state === 'playing', remaining = Math.max(0, COURSE_LENGTH + run.z);
  const boostLeft = Math.max(0, (run.boostUntil ?? 0) - run.time), charges = run.boostCharges ?? 0;
  const boost = !storedBoost ? 'hidden' : boostLeft > 0 ? 'active' : charges > 0 ? (playing ? 'ready' : 'unavailable') : 'empty';
  const intercept = run.interceptsLeft <= 0 ? 'empty' : playing && target >= 0 ? 'ready' : 'unavailable';
  return {
    hull: {value: run.health, max: MAX_HEALTH, fraction: Math.max(0, Math.min(1, run.health / MAX_HEALTH))},
    remaining, distanceText: formatRemaining(remaining), knots: knots(run.speed),
    intercept: {state: intercept, count: run.interceptsLeft, target},
    boost: {state: boost, count: charges, fraction: boostLeft > 0 ? Math.min(1, boostLeft / BOOST_DURATION) : 0, seconds: Math.ceil(boostLeft)},
    mines: mineWarning(run),
  };
}

export function interceptLabel(v) {
  const n = v.count, left = `${n} ${n === 1 ? 'charge' : 'charges'} left`;
  return v.state === 'empty' ? 'Intercept: no charges left' : v.state === 'ready' ? `Intercept drone ${v.target + 1}. ${left}` : `Intercept: no target in range. ${left}`;
}
export function boostLabel(v) {
  return v.state === 'active' ? `Boost active, ${v.seconds} seconds left. ${v.count} stored` : v.state === 'empty' ? 'Boost: none stored. Collect a boost crate' : `Boost for 8 seconds. ${v.count} stored`;
}

// ---- Geometry (CSS px at 390 x 844, from SN-Mobile.html Option B) ----------------------
// Equipment centres, measured from the bottom-left corner; joystick centre from the bottom-right.
export const ARC_LAYOUT = {
  intercept: {x: 53, y: 73, d: 58}, boost: {x: 50, y: 146, d: 46}, shield: {x: 108, y: 125, d: 40}, repair: {x: 127, y: 69, d: 40},
  joystick: {x: 76, y: 95, d: 120, thumb: 42}, bar: {margin: 15, width: 360, height: 44, radius: 22}, minTarget: 48,
};

const INK = '#061d2a', CYAN = '#61f4e2', AMBER = '#ffd067', LIME = '#bcfa86', WHITE = '#f7feff', IDLE = '#a7c4db';
const ICON = {
  intercept: `<path d="M-4 -10A11 11 0 0 0 -10 -4M4 -10A11 11 0 0 1 10 -4M-10 4A11 11 0 0 0 -4 10M10 4A11 11 0 0 1 4 10M0 -13V-7M0 13V7M-13 0H-7M13 0H7" class="arc-stroke"/><circle r="3" class="arc-fill"/>`,
  boost: `<path d="M3 -12L-8 2H-1L-3 12L8 -2H1Z" class="arc-stroke arc-fill" stroke-width="1.5"/>`,
  shield: `<path d="M0 -11L10 -7V0Q9 8 0 12Q-9 8 -10 0V-7ZM-4 0L-1 3L5 -3" class="arc-stroke"/>`,
  repair: `<path d="M-3 -10H3V-3H10V3H3V10H-3V3H-10V-3H-3Z" class="arc-stroke" stroke-width="1.8"/>`,
  ship: `<svg viewBox="-12 -9 24 17" width="24" height="17" aria-hidden="true"><path d="M-10 0L0 -4L10 0L6 6H-6ZM-5 -2V-7H5V-2" fill="none" stroke="${WHITE}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/></svg>`,
  flag: `<svg viewBox="-6 -9 12 18" width="12" height="18" aria-hidden="true"><path d="M-4 7V-7L5 -4L-4 0" fill="none" stroke="${CYAN}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/></svg>`,
  pause: `<svg viewBox="-17 -17 34 34" width="34" height="34" aria-hidden="true"><circle r="17" fill="${INK}" fill-opacity=".85"/><path d="M-3 -5V5M3 -5V5" stroke="${WHITE}" stroke-width="3" stroke-linecap="round"/></svg>`,
  chevron: `<svg viewBox="-12 -5.5 24 11" width="24" height="11" aria-hidden="true"><rect x="-12" y="-5.5" width="24" height="11" rx="5" fill="${INK}"/><path d="M-4 -1.5L0 1.5L4 -1.5" fill="none" stroke="${CYAN}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  warn: `<svg viewBox="-8 -8 16 16" width="14" height="14" aria-hidden="true"><path d="M0 -6.5L7 6H-7Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M0 -2V2M0 3.8V4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`,
};

function equipSVG(kind, r, badge) {
  const pad = 6, box = r + pad;
  return `<svg viewBox="${-box} ${-box} ${box * 2} ${box * 2}" width="${box * 2}" height="${box * 2}" aria-hidden="true" focusable="false">`
    + (kind === 'boost' ? `<circle class="arc-timer" r="${r + 3.5}" pathLength="100" transform="rotate(-90)"/>` : '')
    + `<circle class="arc-face" r="${r}"/><circle class="arc-inner" r="${r - 3}"/>${ICON[kind]}`
    + (badge ? `<g class="arc-badge" transform="translate(${(r * .72).toFixed(1)} ${(-r * .72).toFixed(1)})"><circle r="8"/><text y="3.5" text-anchor="middle">0</text></g>` : '')
    + '</svg>';
}

// Lengths scale with --arc-s: 1 on phones (the approved layout, unchanged), larger on a desktop screen.
const px = n => `calc(${n}px * var(--arc-s))`;
const at = (key, side = 'left') => {
  const g = ARC_LAYOUT[key];
  return `${side}:calc(var(--arc-${side}) + ${px(g.x - g.d / 2)});bottom:calc(var(--arc-bottom) + ${px(g.y - g.d / 2)});width:${px(g.d)};height:${px(g.d)}`;
};

const CSS = `
body.hud-arc{--arc-top:max(24px,calc(env(safe-area-inset-top,0px) + 6px));--arc-left:env(safe-area-inset-left,0px);--arc-right:env(safe-area-inset-right,0px);
 --arc-bottom:max(0px,calc(env(safe-area-inset-bottom,0px) - 30px));--arc-s:1;--arc-lift:0px;--arc-ink:${INK};--arc-cyan:${CYAN};--arc-amber:${AMBER};--arc-lime:${LIME};--arc-white:${WHITE};--arc-idle:${IDLE}}
/* The classic pieces this layout replaces. Hidden, not removed: the game still drives them. */
body.hud-arc header,body.hud-arc .health-preserved,body.hud-arc #hud .mission,body.hud-arc .helm,body.hud-arc .controls-hint,body.hud-arc .telegraph,
body.hud-arc .joystick-label,body.hud-arc #intercept,body.hud-arc #s3-boost,body.hud-arc #s3-badge,body.hud-arc .supply-cue,body.hud-arc .read-icon,
body.hud-arc #map-toggle{display:none!important}
body.hud-arc .vignette{background:linear-gradient(180deg,rgba(2,18,26,.30),transparent 16%,transparent 82%,rgba(2,18,26,.38))}

#arc-bar{position:fixed;z-index:5;top:var(--arc-top);left:50%;transform:translateX(-50%);width:min(${ARC_LAYOUT.bar.width}px,calc(100vw - ${ARC_LAYOUT.bar.margin * 2}px));height:${ARC_LAYOUT.bar.height}px;
 border-radius:${ARC_LAYOUT.bar.radius}px;background:rgba(6,29,42,.86);display:flex;align-items:center;padding:0 5px 0 14px;gap:0;color:var(--arc-white);
 font:700 15px/1 Arial,"Noto Sans Hebrew",sans-serif;direction:ltr;pointer-events:none;user-select:none;-webkit-user-select:none}
#arc-bar .arc-cell{display:flex;align-items:center;gap:7px;flex:1 1 auto;justify-content:center;min-width:0;white-space:nowrap}
#arc-bar .arc-hull{flex:0 0 auto;justify-content:flex-start;gap:6px}
#arc-bar .arc-sep{flex:0 0 1px;height:18px;background:#537282;margin:0 6px}
.arc-pips{display:flex;gap:3px}.arc-pips i{display:block;width:14px;height:8px;border-radius:2px;background:var(--arc-lime)}
.arc-pips i.off{background:transparent;box-shadow:inset 0 0 0 1.4px #8aa2a4}.arc-hull.low .arc-pips i:not(.off){background:#ff9b79}
#arc-bar .arc-speed small{font-size:9px;color:var(--arc-cyan);margin-left:4px;letter-spacing:.04em}#arc-bar .arc-speed strong{font-size:16px;min-width:2ch;text-align:right}
#arc-pause{all:unset;box-sizing:border-box;flex:0 0 44px;height:44px;display:grid;place-items:center;pointer-events:auto;cursor:pointer;border-radius:50%;touch-action:none;-webkit-tap-highlight-color:transparent}
#arc-pause:focus-visible,#arc-map:focus-visible,.arc-eq:focus-visible,.arc-menu button:focus-visible{outline:2px solid var(--arc-cyan);outline-offset:2px}
#arc-pause.pressed svg circle{fill:#123b4d}
/* The chevron sits on the bar's lower edge; its 56 x 48 touch area extends up into the bar, which takes no touches there. */
#arc-map{all:unset;box-sizing:border-box;position:fixed;z-index:6;top:calc(var(--arc-top) + ${ARC_LAYOUT.bar.height - 22}px);left:50%;transform:translateX(-50%);width:56px;height:48px;
 display:flex;justify-content:center;align-items:flex-start;padding-top:16px;cursor:pointer;touch-action:none;-webkit-tap-highlight-color:transparent}
#arc-map svg{transition:transform .15s}#arc-map[aria-expanded="true"] svg{transform:rotate(180deg)}
body.hud-arc.arc-map-open #map-toggle{display:block!important;position:fixed!important;z-index:4;top:calc(var(--arc-top) + ${ARC_LAYOUT.bar.height + 22}px)!important;left:50%!important;right:auto!important;
 transform:translateX(-50%);width:118px!important;padding:5px!important;border-radius:10px;border:1px solid #ffffff2e;background:rgba(6,29,42,.82);backdrop-filter:none}
body.hud-arc.arc-map-open #map-toggle #radar{width:106px!important;height:159px!important;border-radius:6px}
body.hud-arc.arc-map-open #map-toggle .radar-label{font-size:8px;color:#c2f7fd}

#arc-notes{position:fixed;z-index:4;top:calc(var(--arc-top) + ${ARC_LAYOUT.bar.height + 28}px);left:50%;transform:translateX(-50%);width:min(360px,calc(100vw - 30px));
 display:flex;flex-direction:column;align-items:center;gap:6px;pointer-events:none;direction:ltr}
body.hud-arc.arc-map-open #arc-notes{top:calc(var(--arc-top) + ${ARC_LAYOUT.bar.height + 22 + 196}px)}
body.hud-arc #arc-notes>*{position:static!important;transform:none!important;margin:0!important;left:auto!important;top:auto!important;max-width:100%!important;min-width:0!important;
 width:auto!important;box-shadow:none;backdrop-filter:none!important;text-align:center!important}
body.hud-arc #reading{display:flex;align-items:center;gap:8px;padding:6px 12px!important;border-radius:16px;border:1px solid #ffffff26;background:rgba(6,29,42,.80);opacity:1;transition:none}
body.hud-arc #reading.quiet{display:none!important}
body.hud-arc #reading strong{font-size:clamp(12px,3.4vw,14px)!important;line-height:1.3!important;max-width:none!important;font-weight:700;color:var(--arc-white)}
body.hud-arc #reading .exposure-bar{width:28px;height:3px}
body.hud-arc #reading.detected,body.hud-arc #reading.locked{background:rgba(92,22,16,.88);border-color:#ff8b6a}
body.hud-arc #reading.missile{background:rgba(84,52,8,.90);border-color:var(--arc-amber)}
#arc-mines{display:flex;align-items:center;gap:6px;padding:6px 12px;border-radius:16px;background:rgba(92,22,16,.88);border:1px solid #ff8b6a;color:#fff;font:700 clamp(12px,3.4vw,14px)/1.3 Arial,sans-serif}
#arc-mines.hidden{display:none}
body.hud-arc #toast{padding:6px 12px!important;border-radius:12px!important;border:0!important;background:rgba(6,29,42,.80)!important;color:var(--arc-white)!important;
 font-size:clamp(12px,3.3vw,14px)!important;line-height:1.35!important;font-weight:600;text-shadow:0 1px 2px #000a;
 display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;opacity:1;transition:none}
body.hud-arc #toast:not(.show){display:none!important}
body.hud-arc #toast.show{animation:arc-in .16s ease-out}
@keyframes arc-in{from{opacity:0;transform:translateY(-3px)}to{opacity:1;transform:none}}
#arc-cue{padding:4px 10px;border-radius:12px;background:rgba(6,29,42,.62);color:#ffe3a5;font:400 11px/1.3 Arial,sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
#arc-cue.hidden{display:none}#arc-cue.ammo{color:#a9f1ff}#arc-cue.health{color:#c9f7a8}#arc-cue.shield{color:#ddcaff}

#arc-equip{position:fixed;inset:auto auto 0 0;width:0;height:0;z-index:5;pointer-events:none}
.arc-eq{all:unset;box-sizing:border-box;position:fixed;display:grid;place-items:center;border-radius:50%;cursor:pointer;pointer-events:auto;touch-action:none;
 user-select:none;-webkit-user-select:none;-webkit-tap-highlight-color:transparent}
.arc-eq svg{overflow:visible;pointer-events:none;width:calc(100% + 12px);height:calc(100% + 12px);flex:none}
.arc-eq::after{content:"";position:absolute;inset:min(0px,calc((100% - ${ARC_LAYOUT.minTarget}px) / 2));border-radius:50%}
#arc-intercept{${at('intercept')}}#arc-boost{${at('boost')}}#arc-shield{${at('shield')}}#arc-repair{${at('repair')}}
.arc-eq .arc-face{fill:var(--arc-ink);fill-opacity:.88;stroke-width:1.4}.arc-eq .arc-inner{fill:none;stroke:#ffffff30}
.arc-eq .arc-stroke{fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.arc-eq .arc-badge text{font:700 10px Arial,sans-serif;fill:var(--arc-ink)}.arc-eq .arc-badge circle{stroke:var(--arc-ink);stroke-width:1.1}
#arc-intercept .arc-face{stroke:var(--arc-cyan)}#arc-intercept .arc-stroke{stroke:var(--arc-cyan)}#arc-intercept .arc-fill{fill:var(--arc-cyan)}#arc-intercept .arc-badge circle{fill:var(--arc-cyan)}
#arc-intercept.ready .arc-face{fill:#0d4a52;fill-opacity:.94;stroke-width:2.2}#arc-intercept.ready .arc-inner{stroke:#61f4e288}
#arc-intercept.ready{filter:drop-shadow(0 0 5px #61f4e266)}
#arc-intercept.unavailable .arc-face{stroke:#61f4e266}#arc-intercept.unavailable .arc-stroke{stroke:#61f4e2aa}#arc-intercept.unavailable .arc-fill{fill:#61f4e2aa}
#arc-boost .arc-face{stroke:var(--arc-amber)}#arc-boost .arc-stroke{stroke:var(--arc-amber)}#arc-boost .arc-fill{fill:var(--arc-amber)}#arc-boost .arc-badge circle{fill:var(--arc-amber)}
#arc-boost .arc-timer{fill:none;stroke:var(--arc-amber);stroke-width:2.6;stroke-linecap:round;stroke-dasharray:100;stroke-dashoffset:100;opacity:0}
#arc-boost.active .arc-timer{opacity:1}#arc-boost.active .arc-face{fill:#5a3d07;fill-opacity:.95}
#arc-boost.unavailable .arc-face{stroke:#ffd06766}
#arc-boost.ready .arc-face{fill:#5c3f0b;fill-opacity:.95;stroke-width:2.2}#arc-boost.ready .arc-inner{stroke:#ffd06788}#arc-boost.ready{filter:drop-shadow(0 0 5px #ffd06766)}
.arc-eq.empty .arc-face{stroke-dasharray:3 3}
.arc-eq.gained{animation:arc-gained .9s ease-out 1}
@keyframes arc-gained{0%{transform:scale(1)}25%{transform:scale(1.18)}100%{transform:scale(1)}}
@media (prefers-reduced-motion:reduce){.arc-eq.gained{animation:none}}
/* First voyage of a tab: short captions on the icon-only controls, gone after 12 s. */
#arc-hints span{position:fixed;z-index:5;font:700 11px/1 Arial,sans-serif;letter-spacing:.4px;color:#f7feff;background:rgba(6,29,42,.82);
 padding:5px 8px;border-radius:9px;pointer-events:none;opacity:0;transition:opacity .5s;white-space:nowrap}
body.arc-hints #arc-hints span{opacity:1}
#arc-hint-intercept{left:calc(var(--arc-left) + ${px(ARC_LAYOUT.intercept.x + ARC_LAYOUT.intercept.d / 2 + 8)});bottom:calc(var(--arc-bottom) + ${px(ARC_LAYOUT.intercept.y - 10)})}
#arc-hint-boost{left:calc(var(--arc-left) + ${px(ARC_LAYOUT.boost.x + ARC_LAYOUT.boost.d / 2 + 8)});bottom:calc(var(--arc-bottom) + ${px(ARC_LAYOUT.boost.y - 10)})}
#arc-hint-steer{right:calc(var(--arc-right) + ${px(ARC_LAYOUT.joystick.x)});transform:translateX(50%);bottom:calc(var(--arc-bottom) + var(--arc-lift) + ${px(ARC_LAYOUT.joystick.y + ARC_LAYOUT.joystick.d / 2 + 10)})}
.arc-eq.empty .arc-face{stroke:#a7c4db66;fill-opacity:.62}.arc-eq.empty .arc-stroke{stroke:#a7c4db99}.arc-eq.empty .arc-fill{fill:#a7c4db55}.arc-eq.empty .arc-badge circle{fill:#a7c4db}
.arc-eq.pressed .arc-face{fill:#1b917d;fill-opacity:.95;stroke:#fff}#arc-boost.pressed .arc-face{fill:#a8661a}
.arc-eq.hidden{display:none}
.arc-future{cursor:default;pointer-events:none;opacity:.72}.arc-future .arc-face{stroke:var(--arc-idle);fill-opacity:.62;stroke-dasharray:3 3}.arc-future .arc-stroke{stroke:var(--arc-idle)}
body.hud-arc:not(.arc-slots) .arc-future{display:none}

/* The existing joystick, moved and restyled. Same element, same handlers, same maths. */
body.hud-arc #joystick{display:block!important;position:fixed!important;z-index:5;margin:0!important;right:calc(var(--arc-right) + ${px(ARC_LAYOUT.joystick.x - ARC_LAYOUT.joystick.d / 2)});
 bottom:calc(max(${px(ARC_LAYOUT.joystick.y - ARC_LAYOUT.joystick.d / 2)},calc(env(safe-area-inset-bottom,0px) + 4px)) + var(--arc-lift));width:${px(ARC_LAYOUT.joystick.d)}!important;height:${px(ARC_LAYOUT.joystick.d)}!important;
 border:0!important;background:transparent!important;border-radius:50%;box-shadow:none}
body.hud-arc #joystick::before{display:none}body.hud-arc #joystick .joystick-ring{display:none}
body.hud-arc #joystick .arc-joy{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:visible}
.arc-joy .o{fill:var(--arc-ink);fill-opacity:.39;stroke:#ffffffaa;stroke-width:1}.arc-joy .i{fill:none;stroke:#ffffff50;stroke-width:1}
.arc-joy .m{fill:none;stroke:var(--arc-white);stroke-width:2;stroke-linecap:round;stroke-linejoin:round;opacity:.85}
body.hud-arc #joystick:is(.arc-held,.arc-keys) .arc-joy .o{fill-opacity:.55;stroke:var(--arc-cyan)}
body.hud-arc #joystick[data-cruise=on] .arc-joy .o{stroke:var(--arc-cyan);stroke-width:2}
body.hud-arc #joystick[data-cruise=on] .arc-joy .i{stroke:#61f4e270}
body.hud-arc #stick{width:${px(ARC_LAYOUT.joystick.thumb)}!important;height:${px(ARC_LAYOUT.joystick.thumb)}!important;left:${px((ARC_LAYOUT.joystick.d - ARC_LAYOUT.joystick.thumb) / 2)}!important;
 top:${px((ARC_LAYOUT.joystick.d - ARC_LAYOUT.joystick.thumb) / 2)}!important;border:0!important;background:transparent!important;box-shadow:none!important;font-size:0!important;color:transparent}
#stick .arc-thumb{width:100%;height:100%;overflow:visible}.arc-thumb .t1{fill:var(--arc-ink);fill-opacity:.9;stroke:#c2f7fd;stroke-width:1.4}.arc-thumb .t2{fill:none;stroke:#ffffff38}
.arc-thumb path{fill:var(--arc-cyan)}body.hud-arc #joystick:is(.arc-held,.arc-keys) .arc-thumb .t1{fill:#0d4a52;stroke:var(--arc-cyan);stroke-width:2}
body.hud-arc #cruise-stop{left:auto;right:calc(var(--arc-right) + ${px(ARC_LAYOUT.joystick.x)});transform:translateX(50%);
 bottom:calc(max(${px(ARC_LAYOUT.joystick.y - ARC_LAYOUT.joystick.d / 2)},calc(env(safe-area-inset-bottom,0px) + 4px)) + var(--arc-lift) + ${px(ARC_LAYOUT.joystick.d + 8)});
 min-height:44px;padding:0 14px;border-radius:22px;border:1px solid #61f4e266;background:rgba(6,29,42,.82);color:var(--arc-white);font:700 12px Arial,sans-serif}

/* Pause menu: the existing pause overlay, with the secondary controls gathered into it. */
body.hud-arc #pause .panel{max-height:calc(100dvh - 24px);overflow:auto;padding:22px 22px 18px;width:min(360px,calc(100vw - 24px))}
body.hud-arc #pause h2{font-size:28px}body.hud-arc #pause .arc-pause-meta{font:13px/1.5 Arial,sans-serif;color:#c2dfe2;margin:8px 0 14px}
.arc-menu{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px}
.arc-menu button{min-height:44px;border-radius:10px;border:1px solid #ffffff26;background:#0b2a38;color:var(--arc-white);font:600 12px/1.25 Arial,sans-serif;padding:6px 8px}
.arc-menu button.hidden{display:none}
.arc-howto{grid-column:1/-1;text-align:left;font:12px/1.55 Arial,sans-serif;color:#c2dfe2}.arc-howto summary{min-height:44px;display:flex;align-items:center;justify-content:center;cursor:pointer;color:var(--arc-white);font-weight:600}
.arc-howto p{margin:4px 0 8px}
body.hud-arc #pause{backdrop-filter:blur(3px)}

/* The intro film hides the HUD and fades it back in for the countdown, as it does the classic one. */
body.hud-arc.filming :is(#arc-bar,#arc-map,#arc-notes,#arc-equip,.arc-eq){opacity:0!important;visibility:hidden;pointer-events:none!important}
body.hud-arc.filming.counting :is(#arc-bar,#arc-map,#arc-notes,#arc-equip,.arc-eq:not(.arc-future)){opacity:1!important;visibility:visible;transition:opacity .9s}
body.hud-arc.filming.counting .arc-eq:not(.arc-future){pointer-events:auto!important}
body.hud-arc.filming.counting.arc-slots .arc-future{opacity:.72!important;visibility:visible}
body.hud-arc.filming:not(.counting) #arc-hints{display:none}

/* Keyboard shortcuts on the equipment buttons: shown where a mouse or trackpad exists, never on a touch-only phone. */
.arc-key{position:absolute;left:50%;bottom:-7px;transform:translateX(-50%);display:none;min-width:18px;height:16px;padding:0 5px;box-sizing:border-box;border-radius:4px;
 background:var(--arc-white);color:var(--arc-ink);font:700 10px/16px Arial,sans-serif;text-align:center;letter-spacing:.02em;box-shadow:0 1px 0 #00000066;pointer-events:none;white-space:nowrap}
#arc-hints .arc-on-keys{display:none}
@media (any-pointer:fine){.arc-eq .arc-key{display:block}.arc-eq.empty .arc-key{opacity:.6}#arc-hints .arc-on-keys{display:inline}#arc-hints .arc-on-touch{display:none}}
/* Desktop: the same layout, a little larger and off the screen edges. Phones and tablets keep the approved sizes. */
@media (pointer:fine) and (min-width:900px) and (min-height:620px){
 body.hud-arc{--arc-s:1.2;--arc-left:22px;--arc-right:22px;--arc-bottom:18px;--arc-lift:18px}
 .arc-key{height:18px;line-height:18px;font-size:11px;bottom:-9px}
}

/* Landscape phones: map beside the bar, smaller notification stack. */
@media (orientation:landscape) and (max-height:500px){
 body.hud-arc{--arc-top:max(8px,env(safe-area-inset-top))}
 #arc-notes{width:min(380px,calc(100vw - 340px))}
 body.hud-arc.arc-map-open #arc-notes{top:calc(var(--arc-top) + ${ARC_LAYOUT.bar.height + 28}px)}
 body.hud-arc.arc-map-open #map-toggle{top:var(--arc-top)!important;left:auto!important;right:calc(var(--arc-right) + 14px)!important;transform:none;width:96px!important}
 body.hud-arc.arc-map-open #map-toggle #radar{width:84px!important;height:126px!important}
 body.hud-arc #pause .panel{width:min(520px,calc(100vw - 24px))}.arc-menu{grid-template-columns:repeat(4,1fr)}
}
@media (orientation:portrait) and (max-height:700px){body.hud-arc.arc-map-open #arc-cue{display:none}}
@media (max-width:340px){#arc-bar{padding-left:10px;font-size:13px}#arc-bar .arc-sep{margin:0 4px}#arc-bar .arc-speed strong{font-size:14px}.arc-pips i{width:11px}}
`;

function el(document, tag, props = {}, html = '') {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) if (k === 'className') node.className = v; else node.setAttribute(k, v);
  if (html) node.innerHTML = html;
  return node;
}

/**
 * Press handling for touch: fires on pointerdown so a second finger is never blocked by the
 * joystick's finger, ignores the click that follows, keeps keyboard activation (click detail 0),
 * and refuses a repeat within 300 ms so one tap is one action.
 */
function pressable(node, act, {guard = 300} = {}) {
  let last = -Infinity;
  const fire = () => { const now = performance.now(); if (now - last < guard) return; last = now; act(); };
  const up = () => node.classList.remove('pressed');
  node.addEventListener('pointerdown', e => { if (e.button > 0) return; e.preventDefault(); node.classList.add('pressed'); fire(); });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave']) node.addEventListener(type, up);
  node.addEventListener('click', e => { if (e.detail === 0) fire(); });
}

/**
 * Tap handling for menu buttons: a press and release on the same button activates it, even while
 * another finger is still on the joystick (Chrome makes no click for such a tap). The trusted click
 * that may follow is swallowed so one tap is one action; keyboard and programmatic clicks still work.
 */
function tappable(node, act) {
  let down = null, quietUntil = 0;
  node.addEventListener('pointerdown', e => { if (e.button > 0) return; down = e.pointerId; });
  node.addEventListener('pointercancel', () => { down = null; });
  node.addEventListener('pointerup', e => {
    if (e.pointerId !== down) return; down = null;
    const r = node.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
    quietUntil = performance.now() + 450; act();
  });
  node.addEventListener('click', e => { if (e.isTrusted && performance.now() < quietUntil) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  return node;
}

/** HUD A/B switch for the local prototype lobby: joins the Season 3 panel when it is there. */
export function installHudSelector(document, choice) {
  if (!document?.body) return null;
  const current = choice?.hud || 'classic';
  let panel = document.getElementById('s3-panel');
  if (!panel) {
    panel = el(document, 'div', {id: 's3-panel', role: 'group', 'aria-label': 'HUD prototype'});
    panel.style.cssText = 'position:fixed;top:10px;left:50%;transform:translateX(-50%);z-index:60;display:flex;flex-wrap:wrap;gap:6px;align-items:center;justify-content:center;max-width:min(96vw,560px);padding:7px 9px;border-radius:9px;background:#0d1f26ee;border:1px solid #61f4e288;color:#e7f6f4;font:12px/1.2 system-ui,sans-serif';
    document.body.append(panel);
    const style = el(document, 'style'); style.textContent = 'body.arc-playing #s3-panel{display:none}'; document.head.append(style);
  }
  const go = (hud, slots) => {
    const q = new URLSearchParams(globalThis.location.search); q.set('hud', hud);
    if (hud === 'arc' && slots) q.set('slots', '1'); else q.delete('slots');
    globalThis.location.search = q.toString();
  };
  const row = el(document, 'div', {id: 'hud-choice', role: 'group', 'aria-label': 'HUD layout'});
  row.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;align-items:center;justify-content:center;flex-basis:100%;grid-column:1/-1';
  const title = el(document, 'b'); title.textContent = 'HUD'; title.style.color = CYAN; row.append(title);
  for (const [key, text] of [['classic', 'Classic'], ['arc', 'Thumb Arc']]) {
    const b = el(document, 'button', {type: 'button', 'aria-pressed': String(key === current)}); b.textContent = text;
    b.addEventListener('click', () => go(key, choice?.slots)); row.append(b);
  }
  const label = el(document, 'label'), box = el(document, 'input', {type: 'checkbox'});
  box.checked = !!choice?.slots; box.disabled = current !== 'arc'; box.addEventListener('change', () => go('arc', box.checked));
  label.append(box, ' Preview future slots'); row.append(label);
  const note = panel.querySelector('small'); if (note) panel.insertBefore(row, note); else panel.append(row);
  return row;
}

/**
 * Builds the Arc HUD around the existing game elements. actions: {intercept, boost, pause}.
 * Returns {update(run, state, target)}; update is called from the game's own HUD refresh.
 */
export function installArcHud({document, choice, storedBoost = false, actions}) {
  if (!document?.body || choice?.hud !== 'arc') return null;
  const $ = id => document.getElementById(id), body = document.body;
  const style = el(document, 'style', {id: 'hud-arc-css'}); style.textContent = CSS; document.head.append(style);
  body.classList.add('hud-arc'); body.classList.toggle('arc-slots', !!choice.slots);

  // ---- Top status bar ----
  const pips = Array.from({length: MAX_HEALTH}, () => '<i></i>').join('');
  const bar = el(document, 'div', {id: 'arc-bar', role: 'group', 'aria-label': 'Voyage status'},
    `<div class="arc-cell arc-hull" role="img" aria-label="Hull">${ICON.ship}<span class="arc-pips">${pips}</span></div><span class="arc-sep"></span>`
    + `<div class="arc-cell arc-dist" role="img" aria-label="Distance to the harbor">${ICON.flag}<strong>0 m</strong></div><span class="arc-sep"></span>`
    + `<div class="arc-cell arc-speed" role="img" aria-label="Speed"><strong>0</strong><small>KN</small></div><span class="arc-sep"></span>`
    + `<button id="arc-pause" type="button" aria-label="Pause voyage">${ICON.pause}</button>`);
  const mapButton = el(document, 'button', {id: 'arc-map', type: 'button', 'aria-expanded': 'false', 'aria-controls': 'map-toggle', 'aria-label': 'Show navigation map'}, ICON.chevron);
  body.append(bar, mapButton);
  const hull = bar.querySelector('.arc-hull'), pipNodes = [...bar.querySelectorAll('.arc-pips i')];
  const distance = bar.querySelector('.arc-dist strong'), distanceCell = bar.querySelector('.arc-dist');
  const speed = bar.querySelector('.arc-speed strong'), speedCell = bar.querySelector('.arc-speed');
  pressable($('arc-pause'), () => actions.pause());
  const setMap = open => { body.classList.toggle('arc-map-open', open); mapButton.setAttribute('aria-expanded', String(open)); mapButton.setAttribute('aria-label', open ? 'Hide navigation map' : 'Show navigation map'); };
  pressable(mapButton, () => setMap(!body.classList.contains('arc-map-open')));
  // A tap on the open map closes it. The game answers touches on the map itself (no click comes while
  // another finger steers), so close on a touch that lifts inside it as well as on a click.
  const mapView = $('map-toggle');
  if (mapView) {
    let down = null;
    mapView.addEventListener('pointerdown', e => { down = e.pointerId; });
    mapView.addEventListener('pointercancel', () => { down = null; });
    mapView.addEventListener('pointerup', e => {
      if (e.pointerId !== down) return; down = null;
      const r = mapView.getBoundingClientRect();
      if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) setMap(false);
    });
    mapView.addEventListener('click', () => setMap(false));
  }

  // ---- Notification stack: danger, mines, feedback and dialogue, passive cue ----
  const notes = el(document, 'div', {id: 'arc-notes'});
  const mines = el(document, 'div', {id: 'arc-mines', className: 'hidden', role: 'alert'}, `${ICON.warn}<span></span>`);
  const cue = el(document, 'div', {id: 'arc-cue', className: 'hidden'});
  notes.append(...[$('reading'), mines, $('toast'), cue].filter(Boolean));
  body.append(notes);

  // ---- Equipment arc ----
  const equip = el(document, 'div', {id: 'arc-equip', role: 'group', 'aria-label': 'Equipment'});
  const intercept = el(document, 'button', {id: 'arc-intercept', type: 'button', className: 'arc-eq unavailable', 'aria-label': 'Intercept', 'aria-keyshortcuts': 'W'},
    equipSVG('intercept', 29, true) + '<span class="arc-key" aria-hidden="true">W</span>');
  const boost = el(document, 'button', {id: 'arc-boost', type: 'button', className: `arc-eq empty${storedBoost ? '' : ' hidden'}`, 'aria-label': 'Boost', 'aria-keyshortcuts': 'Space'},
    equipSVG('boost', 23, true) + '<span class="arc-key" aria-hidden="true">Space</span>');
  const shield = el(document, 'div', {id: 'arc-shield', className: 'arc-eq arc-future', role: 'img', 'aria-label': 'Future slot: shield. Automatic today, not a button'}, equipSVG('shield', 20, false));
  const repair = el(document, 'div', {id: 'arc-repair', className: 'arc-eq arc-future', role: 'img', 'aria-label': 'Future slot: repair. Automatic today, not a button'}, equipSVG('repair', 20, false));
  equip.append(intercept, boost, shield, repair); body.append(equip);
  const hints = el(document, 'div', {id: 'arc-hints', 'aria-hidden': 'true'},
    '<span id="arc-hint-steer"><b class="arc-on-touch">Drag to steer</b><b class="arc-on-keys">Arrow keys: sail and steer</b></span><span id="arc-hint-intercept">Intercept</span>'
    + (storedBoost ? '<span id="arc-hint-boost">Boost · collect crates</span>' : ''));
  body.append(hints);
  let hintsSeen = false;
  try { hintsSeen = globalThis.sessionStorage?.getItem('sn-arc-hints') === '1'; } catch {}
  pressable(intercept, () => actions.intercept());
  if (storedBoost) pressable(boost, () => actions.boost());
  const interceptBadge = intercept.querySelector('.arc-badge text'), boostBadge = boost.querySelector('.arc-badge text'), boostTimer = boost.querySelector('.arc-timer');

  // ---- Joystick skin ----
  const joystick = $('joystick'), stick = $('stick');
  if (joystick && stick) {
    const r = ARC_LAYOUT.joystick.d / 2;
    const marks = [0, 90, 180, 270].map(a => `<path class="m" transform="rotate(${a})" d="M-5 ${10 - r}l5 -4 5 4"/>`).join('');
    joystick.insertAdjacentHTML('afterbegin', `<svg class="arc-joy" viewBox="${-r} ${-r} ${r * 2} ${r * 2}" aria-hidden="true"><circle class="o" r="${r - .5}"/><circle class="i" r="${r - 6}"/>${marks}</svg>`);
    stick.textContent = '';
    stick.insertAdjacentHTML('beforeend', '<svg class="arc-thumb" viewBox="-21 -21 42 42" aria-hidden="true"><circle class="t1" r="20.3"/><circle class="t2" r="17"/><path d="M0 -9L7 7L0 4L-7 7Z"/></svg>');
    joystick.setAttribute('aria-label', 'Steering joystick. Drag up to sail, sideways to steer. Release to hold course. On a keyboard: arrow up to accelerate, arrow down to slow down or reverse, arrow left and right to steer.');
    joystick.setAttribute('aria-keyshortcuts', 'ArrowUp ArrowDown ArrowLeft ArrowRight');
    joystick.addEventListener('pointerdown', () => joystick.classList.add('arc-held'));
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) joystick.addEventListener(type, () => joystick.classList.remove('arc-held'));
  }

  // ---- Pause menu: the existing overlay, plus the secondary controls ----
  const pausePanel = $('pause')?.querySelector('.panel'), menu = el(document, 'div', {className: 'arc-menu'});
  const meta = el(document, 'p', {className: 'arc-pause-meta'});
  const item = (label, act) => { const b = el(document, 'button', {type: 'button'}); b.textContent = label; b.addEventListener('click', act); tappable(b, () => b.click()); menu.append(b); return b; };
  const restart = item('Restart voyage', () => $('restart')?.click());
  const camera = item('Camera', () => { $('camera-toggle')?.click(); refreshMenu(); });
  const sound = item('Sound', () => { $('audio')?.click(); refreshMenu(); });
  const shake = item('Camera shake', () => { $('shake-choice')?.click(); refreshMenu(); });
  const howto = el(document, 'details', {className: 'arc-howto'}, '<summary>How to play</summary>'
    + '<p><b>Right thumb.</b> Drag the joystick up to sail and sideways to steer. Let go to hold your course; drag down or tap Stop cruise to coast.</p>'
    + '<p><b>Left thumb.</b> Intercept knocks out the cyan-marked drone when it lights up. Boost (amber) gives 8 seconds of extra speed when you have one stored.</p>'
    + '<p><b>Keyboard.</b> ↑ accelerate, ↓ slow down or reverse, ← → steer, W intercept, Space boost. Keys combine: steer, sail and use equipment at the same time.</p>'
    + '<p>Supply crates, Iron Dome and repairs work automatically. Avoid drone beams, missile circles and mines. Slow to 6 knots at the harbor.</p>');
  menu.append(howto);
  const resume = $('resume'); if (resume) tappable(resume, () => resume.click());
  if (pausePanel) {
    const p = pausePanel.querySelector('p'); if (p) p.replaceWith(meta); else pausePanel.querySelector('h2')?.after(meta);
    pausePanel.append(menu);
  }
  function refreshMenu() {
    meta.textContent = `Voyage time ${$('timer')?.textContent || '00:00'} · ${$('rank-mode')?.textContent || 'Practice'}`;
    camera.textContent = `Camera: ${($('camera-toggle')?.textContent || 'Near').trim().replace(/ camera$/i, '')}`;
    sound.textContent = $('audio')?.getAttribute('aria-label') === 'Unmute sound' ? 'Sound: off' : 'Sound: on';
    const shakeButton = $('shake-choice'); shake.classList.toggle('hidden', !shakeButton); if (shakeButton) shake.textContent = shakeButton.textContent;
    restart.disabled = !!$('restart')?.disabled;
  }

  // Keyboard feedback, presentation only: W and Space flash their button as a tap does; the joystick thumb leans with the arrows.
  // The game reads the keys itself; nothing here changes the run.
  const arrows = new Set(), thumb = stick?.querySelector('.arc-thumb');
  const lean = () => {
    if (!thumb) return;
    const x = (arrows.has('ArrowRight') ? 1 : 0) - (arrows.has('ArrowLeft') ? 1 : 0), y = (arrows.has('ArrowDown') ? 1 : 0) - (arrows.has('ArrowUp') ? 1 : 0);
    thumb.style.transform = x || y ? `translate(calc(${x * 13}px * var(--arc-s)),calc(${y * 13}px * var(--arc-s)))` : '';
    joystick?.classList.toggle('arc-keys', !!(x || y));
  };
  const flash = node => { node.classList.add('pressed'); setTimeout(() => node.classList.remove('pressed'), 140); };
  globalThis.addEventListener?.('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.target?.closest?.('input,textarea,[contenteditable="true"]')) return;
    if (lastState !== 'playing') return;
    if (e.code?.startsWith('Arrow')) { arrows.add(e.code); lean(); }
    else if (!e.repeat && e.code === 'KeyW') flash(intercept);
    else if (!e.repeat && e.code === 'Space' && storedBoost) flash(boost);
  });
  globalThis.addEventListener?.('keyup', e => { if (arrows.delete(e.code)) lean(); });
  globalThis.addEventListener?.('blur', () => { arrows.clear(); lean(); });

  // Escape pauses and resumes on a keyboard.
  let lastState = 'intro';
  globalThis.addEventListener?.('keydown', e => {
    if (e.key !== 'Escape' || e.repeat || e.defaultPrevented) return; // already used, e.g. to skip the opening film
    if (lastState === 'playing' || lastState === 'docking') actions.pause(); else if (lastState === 'paused') $('resume')?.click();
  });

  const STATES = ['ready', 'unavailable', 'empty', 'active'];
  const setState = (node, value) => { for (const k of STATES) node.classList.toggle(k, k === value); };
  const shown = {};
  const put = (key, value, apply) => { if (shown[key] !== value) { shown[key] = value; apply(value); } };
  return {
    view: arcView,
    update(run, state, target = -1) {
      if (state !== 'playing' && arrows.size) { arrows.clear(); lean(); }
      lastState = state;
      const hinting = !hintsSeen && state === 'playing' && run.time < 12;
      if (!hintsSeen && state === 'playing' && run.time >= 12) { hintsSeen = true; try { globalThis.sessionStorage?.setItem('sn-arc-hints', '1'); } catch {} }
      body.classList.toggle('arc-hints', hinting);
      body.classList.toggle('arc-playing', state !== 'intro');
      const v = arcView(run, {state, target, storedBoost});
      put('hull', `${v.hull.value}/${v.hull.max}`, () => {
        pipNodes.forEach((p, i) => p.classList.toggle('off', i >= v.hull.value));
        hull.classList.toggle('low', v.hull.value > 0 && v.hull.value < v.hull.max);
        hull.style.setProperty('--hull', String(v.hull.fraction)); // ready for a continuous bar later
        hull.setAttribute('aria-label', `Hull ${v.hull.value} of ${v.hull.max}`);
      });
      put('distance', v.distanceText, t => { distance.textContent = t; distanceCell.setAttribute('aria-label', `${t} to the harbor`); });
      put('speed', v.knots, k => { speed.textContent = String(k); speedCell.setAttribute('aria-label', `Speed ${k} knots`); });
      put('intercept', `${v.intercept.state}|${v.intercept.count}|${v.intercept.target}`, () => {
        setState(intercept, v.intercept.state); interceptBadge.textContent = String(v.intercept.count);
        intercept.setAttribute('aria-label', interceptLabel(v.intercept)); intercept.setAttribute('aria-disabled', String(v.intercept.state !== 'ready'));
      });
      if (storedBoost) {
        put('boost', `${v.boost.state}|${v.boost.count}|${v.boost.seconds}`, () => {
          // A collected charge: one short pulse on the button, nothing else on screen.
          if (state === 'playing' && shown.boostCount !== undefined && v.boost.count > shown.boostCount) {
            boost.classList.remove('gained'); void boost.offsetWidth; boost.classList.add('gained');
          }
          shown.boostCount = v.boost.count;
          setState(boost, v.boost.state); boostBadge.textContent = String(v.boost.count);
          boost.setAttribute('aria-label', boostLabel(v.boost)); boost.setAttribute('aria-disabled', String(v.boost.state !== 'ready'));
        });
        put('boostRing', Math.round(v.boost.fraction * 200), () => boostTimer.style.strokeDashoffset = String(100 - v.boost.fraction * 100));
      }
      put('mines', v.mines, t => { mines.classList.toggle('hidden', !t); mines.querySelector('span').textContent = t; });
      const supply = $('supply-cue'), visible = !!supply && !supply.classList.contains('hidden');
      const cueText = visible ? [$('supply-label')?.textContent, $('supply-status')?.textContent].filter(Boolean).join(' · ') : '';
      const kind = visible ? ['ammo', 'health', 'shield'].find(k => supply.classList.contains(k)) || '' : '';
      put('cue', `${cueText}|${kind}`, () => { cue.className = `${cueText ? '' : 'hidden '}${kind}`.trim(); cue.textContent = cueText; });
      if (state === 'paused') refreshMenu();
    },
  };
}

/* ---- Review voyages: end of voyage and restart (both HUDs) ----------------------------------- */
// Review voyages are practice, so the live leaderboard never loads. The speech view was built around seven
// board rows and reserved up to 58 % of a portrait screen for them, leaving an empty navy block. Here the
// 3D view stays full screen (game.js skips the split for review voyages) and the speech shows as a compact card.
const REVIEW_CSS = `
#sn-skip{display:none}
/* No pull-to-refresh, overscroll bounce or pinch zoom from a swipe on the sea; overlays keep their own scrolling. */
:root:has(body.sn-review),body.sn-review{overscroll-behavior:none}
body.sn-review #sea{touch-action:none}
body.sn-review.sn-docking :is(#arc-equip,.arc-eq,#joystick,#cruise-stop,#intercept,#s3-boost,#controls,.helm,.telegraph,.controls-hint,#arc-map),
body.sn-review.sn-over :is(#arc-equip,.arc-eq,#joystick,#cruise-stop,#intercept,#s3-boost,#controls,.helm,.telegraph,.controls-hint,#arc-map,#arc-bar,#arc-notes,#map-toggle,#s3-badge,#hud,#reading,#supply-cue){
 opacity:0!important;visibility:hidden!important;pointer-events:none!important;transition:opacity .35s,visibility 0s .35s}
body.sn-review.celebrating-score #result{inset:auto 0 0 0!important;width:auto!important;height:auto!important;max-height:48dvh;
 padding:0 10px calc(10px + env(safe-area-inset-bottom))!important;overflow:auto;background:none!important}
body.sn-review.celebrating-score #result .result.panel{min-height:0!important;border:1px solid #c4dec840!important;border-radius:14px!important;
 background:rgba(6,29,42,.88)!important;padding:10px 0 6px!important;box-shadow:0 10px 30px #00000066!important}
body.sn-review.celebrating-score #result :is(.demo-board,.leaderboard,.board-rows){display:none!important}
body.sn-review.celebrating-score > :is(.vignette){right:0!important;bottom:0!important}
body.sn-review.celebrating-score > header{right:max(8px,env(safe-area-inset-right))!important}
body.sn-review.celebrating-score #victory-review-note{display:block;margin:2px 12px 0;font:12px/1.4 Arial,sans-serif;color:#c2dfe2}
body.sn-review.celebrating-score #sn-skip{display:flex;align-items:center;justify-content:center;gap:6px;margin:8px 12px 4px;width:calc(100% - 24px);min-height:48px;
 border-radius:10px;border:1px solid #ffffff38;background:#0b2a38;color:#f7feff;font:700 15px/1 Arial,sans-serif;cursor:pointer;touch-action:manipulation}
@media (orientation:landscape){body.sn-review.celebrating-score #result{inset:auto 12px 12px auto!important;width:min(380px,46vw)!important;max-height:calc(100dvh - 24px);padding:0 0 env(safe-area-inset-bottom)!important}}
/* Scorecard and defeat: the score stays where it is; Play again stays in reach at the bottom. */
body.sn-review:not(.celebrating-score) #result .result-actions{position:sticky;bottom:0;z-index:3;margin-top:8px;padding:14px 0 calc(10px + env(safe-area-inset-bottom));
 background:linear-gradient(180deg,#08212d00,#08212df2 28%)}
body.sn-review:not(.celebrating-score) #again{width:100%;min-height:52px;font-size:17px}
body.sn-review #result .result-footer{margin:6px 0 0;font-size:10px;line-height:1.35;opacity:.75}
`;

/**
 * End-of-voyage presentation for review voyages (any ?hud=, or any ?s3= voyage). Presentation only:
 * hides controls once the voyage ends, adds a Skip button to the speech card, keeps Play again in reach.
 * Returns {update(state)} or null.
 */
export function installReviewEnd({document, choice, actions = {}}) {
  if (!choice) return null;
  const body = document.body, $ = id => document.getElementById(id);
  if (!$('sn-review-css')) document.head.append(el(document, 'style', {id: 'sn-review-css'}, REVIEW_CSS));
  body.classList.add('sn-review');
  const skip = el(document, 'button', {id: 'sn-skip', type: 'button', 'aria-label': 'Skip the closing speech and show the scorecard'}, 'Skip speech <span aria-hidden="true">›</span>');
  const panel = document.querySelector('#result .result.panel'), actionsRow = panel?.querySelector('.result-actions');
  if (panel) panel.insertBefore(skip, actionsRow || null);
  tappable(skip, () => actions.skip?.());
  skip.addEventListener('click', e => { if (e.detail === 0) actions.skip?.(); }); // keyboard
  return {
    update(state) {
      body.classList.toggle('sn-docking', state === 'docking');
      body.classList.toggle('sn-over', state === 'won' || state === 'lost');
    },
  };
}
