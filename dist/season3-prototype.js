/**
 * Season 3 prototype: the local experiment switch, mine visuals, Boost button and HUD.
 *
 * Localhost only, practice only. Without ?s3= on a local host this module does nothing
 * and the game is exactly the M5 candidate. The rules live in season3-logic.js.
 *
 *   ?s3=A   original M5 gameplay (practice)        ?s3=C   stored boost only
 *   ?s3=B   mines only                             ?s3=D   mines and stored boost
 *   &charge=1   start with one stored boost charge (C and D)
 */
import {isLocal} from './presentation.js';
import {MINE_FIELD_SPAN, MINE_RADIUS, MAX_BOOST_CHARGES, boostBlockReason} from './season3-logic.js';

export const SEASON3_VARIANTS = {
  A: {label: 'Original M5', mines: false, storedBoost: false},
  B: {label: 'Mines only', mines: true, storedBoost: false},
  C: {label: 'Stored boost only', mines: false, storedBoost: true},
  D: {label: 'Mines + stored boost', mines: true, storedBoost: true},
};

/** Season 3 release candidate (M7): the ranked rules, variant D with no stored boost at the start. No panel, no variant label. */
export const SEASON3_RELEASE = Object.freeze({variant: 'D', label: SEASON3_VARIANTS.D.label, charge: 0, release: true, config: Object.freeze({mines: true, storedBoost: true, startBoostCharges: 0})});

/** The experiment asked for in the address, or null: on any non-local host, always null. */
export function season3Variant(place = globalThis.location) {
  if (!isLocal(place)) return null;
  const query = new URLSearchParams(place.search || ''), variant = (query.get('s3') || '').toUpperCase();
  if (!SEASON3_VARIANTS[variant]) return null;
  const v = SEASON3_VARIANTS[variant], charge = v.storedBoost && query.get('charge') === '1' ? 1 : 0;
  return {variant, label: v.label, charge, config: {mines: v.mines, storedBoost: v.storedBoost, startBoostCharges: charge}};
}

const CSS = `
#s3-panel{position:fixed;top:10px;left:50%;transform:translateX(-50%);z-index:60;display:flex;flex-wrap:wrap;gap:6px;align-items:center;justify-content:center;
 max-width:min(96vw,560px);padding:7px 9px;border-radius:9px;background:#0d1f26ee;border:1px solid #f0b45b88;color:#f6e7c8;font:12px/1.2 system-ui,sans-serif;direction:ltr}
#s3-panel b{color:#ffc56b;letter-spacing:.04em;margin-right:2px}
#s3-panel button{font:inherit;color:#f6e7c8;background:#1c3a44;border:1px solid #6f8f96;border-radius:6px;padding:5px 8px;cursor:pointer;min-height:30px}
#s3-panel button[aria-pressed="true"]{background:#7a4a12;border-color:#ffc56b;color:#fff}
#s3-panel label{display:flex;gap:4px;align-items:center;cursor:pointer}
#s3-panel small{flex-basis:100%;text-align:center;color:#c9d6d2;font-size:11px}
body.s3-playing #s3-panel{display:none}
#s3-badge{position:fixed;top:max(6px,env(safe-area-inset-top));left:50%;transform:translateX(-50%);z-index:4;padding:3px 9px;border-radius:12px;background:#3d230acc;
 border:1px solid #ffc56b99;color:#ffdca4;font:11px/1.3 system-ui,sans-serif;pointer-events:none;white-space:nowrap;direction:ltr}
#s3-badge.warn{background:#6b1d12dd;border-color:#ff8b6a;color:#fff}
@media(max-width:700px) and (min-width:601px){#s3-badge{top:calc(max(6px,env(safe-area-inset-top)) + 46px);font-size:10px}}
#s3-boost{position:fixed;left:calc(50% + 64px);bottom:max(25px,env(safe-area-inset-bottom));width:96px;min-height:52px;display:flex;flex-direction:column;justify-content:center;
 align-items:center;gap:4px;border:1px solid #ffc56b77;border-radius:8px;background:#3b2a0edb;color:#ffe2ad;z-index:3;padding:7px 5px;direction:ltr;touch-action:manipulation;font:inherit}
#s3-boost strong{font-size:13px;font-weight:600}#s3-boost small{font-size:9px;white-space:nowrap}
#s3-boost.ready{background:#6a4510ee;border-color:#ffd38a;box-shadow:0 0 14px #ffb54a44}
#s3-boost.active{background:#a8661a;border-color:#fff1cf;color:#fff}
#s3-boost:disabled{opacity:.6}
@media(max-width:600px){#s3-boost{left:50%;transform:translateX(-50%);width:96px;min-height:44px;bottom:calc(max(28px,env(safe-area-inset-bottom)) + 56px)}#s3-boost strong{font-size:12px}#s3-boost small{font-size:8px}
 #s3-badge{top:calc(max(6px,env(safe-area-inset-top)) + 112px);max-width:min(230px,60vw);overflow:hidden;text-overflow:ellipsis}
 #s3-panel{display:grid;grid-template-columns:1fr 1fr;gap:4px;top:6px;padding:6px}#s3-panel b,#s3-panel label,#s3-panel small{grid-column:1/-1;text-align:center;justify-content:center}#s3-panel button{padding:4px 5px;font-size:11px;min-height:34px}}
`;

export function installSeason3Prototype(THREE, {scene, document, choice, onBoost, waterHeight = () => 0}) {
  if (!choice || !document?.body) return null;
  const style = document.createElement('style'); style.textContent = CSS; document.head.append(style);

  // ---- Experiment switch (lobby only; review voyages, never the release) ----
  if (!choice.release) {
  const panel = document.createElement('div'); panel.id = 's3-panel'; panel.setAttribute('role', 'group'); panel.setAttribute('aria-label', 'Season 3 prototype variant');
  const title = document.createElement('b'); title.textContent = 'S3 PROTOTYPE'; panel.append(title);
  const go = (variant, charge) => { const q = new URLSearchParams(globalThis.location.search); q.set('s3', variant); if (charge) q.set('charge', '1'); else q.delete('charge'); globalThis.location.search = q.toString(); };
  for (const [key, v] of Object.entries(SEASON3_VARIANTS)) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = `${key} · ${v.label}`; b.setAttribute('aria-pressed', String(key === choice.variant));
    b.addEventListener('click', () => go(key, choice.charge)); panel.append(b);
  }
  const label = document.createElement('label'), box = document.createElement('input'); box.type = 'checkbox'; box.checked = !!choice.charge;
  box.disabled = !SEASON3_VARIANTS[choice.variant].storedBoost; box.addEventListener('change', () => go(choice.variant, box.checked));
  label.append(box, ' Start with 1 boost charge'); panel.append(label);
  const note = document.createElement('small'); note.textContent = 'Practice only · nothing is submitted'; panel.append(note);
  document.body.append(panel);
  }

  const badge = document.createElement('div'); badge.id = 's3-badge'; document.body.append(badge);

  // ---- Boost button ----
  let button = null;
  if (choice.config.storedBoost) {
    button = document.createElement('button'); button.id = 's3-boost'; button.type = 'button'; button.disabled = true;
    button.innerHTML = '<strong>Boost ×0</strong><small>Space</small>'; button.setAttribute('aria-label', 'Boost. Space.'); button.setAttribute('aria-keyshortcuts', 'Space');
    button.addEventListener('pointerdown', e => { e.preventDefault(); onBoost(); });
    button.addEventListener('click', e => { if (e.detail === 0) onBoost(); }); // keyboard activation only; touch uses pointerdown
    document.querySelector('#intercept')?.after(button) ?? document.body.append(button);
  }

  // ---- Mines: temporary procedural model, one instanced draw per part ----
  let mines = null;
  if (choice.config.mines) {
    const count = 16, group = new THREE.Group(); group.name = 'season3-mines';
    const body = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(MINE_RADIUS, 1), new THREE.MeshStandardMaterial({color: '#2b2622', roughness: .55, metalness: .45}), count);
    const hornGeometry = new THREE.CylinderGeometry(.09, .16, .75, 6); hornGeometry.translate(0, MINE_RADIUS + .3, 0);
    const horns = new THREE.InstancedMesh(hornGeometry, new THREE.MeshStandardMaterial({color: '#b9a16c', roughness: .4, metalness: .6}), count * 7);
    const band = new THREE.InstancedMesh(new THREE.TorusGeometry(MINE_RADIUS * 1.02, .14, 6, 20), new THREE.MeshStandardMaterial({color: '#c8321f', emissive: '#7a1508', roughness: .5}), count);
    const lamp = new THREE.InstancedMesh(new THREE.SphereGeometry(.32, 10, 8), new THREE.MeshBasicMaterial({color: '#ff4a2e', toneMapped: false}), count);
    const foam = new THREE.InstancedMesh(new THREE.RingGeometry(MINE_RADIUS * 1.05, MINE_RADIUS * 1.9, 24), new THREE.MeshBasicMaterial({color: '#e9f4f1', transparent: true, opacity: .45, depthWrite: false}), count);
    for (const m of [body, horns, band, lamp, foam]) { m.frustumCulled = false; m.count = 0; group.add(m); }
    scene.add(group);
    const dirs = [[0, 1, 0], [1, .3, 0], [-1, .3, 0], [0, .3, 1], [0, .3, -1], [.7, .7, .7], [-.7, .7, -.7]].map(d => new THREE.Vector3(...d).normalize());
    const up = new THREE.Vector3(0, 1, 0), o = new THREE.Object3D(), h = new THREE.Object3D(), q = new THREE.Quaternion();
    mines = {group, body, horns, band, lamp, foam, dirs, up, o, h, q};
  }

  let shownContact = null, hudWarn = false;
  function updateMines(run, time) {
    if (!mines) return;
    const {body, horns, band, lamp, foam, dirs, up, o, h, q} = mines, list = (run.mines || []).filter(m => !m.detonated);
    body.count = band.count = lamp.count = foam.count = list.length; horns.count = list.length * dirs.length;
    list.forEach((m, i) => {
      const bob = waterHeight(m.x, m.z) + Math.sin(time * 1.7 + m.id) * .12, tilt = Math.sin(time * 1.1 + m.id * 2) * .08;
      o.position.set(m.x, bob + .35, m.z); o.rotation.set(tilt, m.id, -tilt * .7); o.scale.setScalar(1); o.updateMatrix(); body.setMatrixAt(i, o.matrix);
      dirs.forEach((d, j) => { q.setFromUnitVectors(up, d); h.quaternion.copy(o.quaternion).multiply(q); h.position.copy(o.position); h.updateMatrix(); horns.setMatrixAt(i * dirs.length + j, h.matrix); });
      o.rotation.set(Math.PI / 2 + tilt, 0, 0); o.updateMatrix(); band.setMatrixAt(i, o.matrix);
      const blink = (Math.sin(time * 6 + m.id) > .2 ? 1 : .35);
      o.position.set(m.x, bob + .35 + MINE_RADIUS + .95, m.z); o.rotation.set(0, 0, 0); o.scale.setScalar(blink); o.updateMatrix(); lamp.setMatrixAt(i, o.matrix);
      o.position.set(m.x, waterHeight(m.x, m.z) + .06, m.z); o.rotation.set(-Math.PI / 2, 0, 0); o.scale.setScalar(1 + Math.sin(time * 2 + m.id) * .06); o.updateMatrix(); foam.setMatrixAt(i, o.matrix);
    });
    for (const m of [body, horns, band, lamp, foam]) m.instanceMatrix.needsUpdate = true;
  }

  return {
    choice,
    reset() { shownContact = null; },
    /** A new mine contact since the last call: {x, z, hurt}, or null. */
    takeContact(run) {
      const c = run.lastMineContact; if (!c || c === shownContact) return null;
      shownContact = c; console.info(`S3 mine ${c.id} detonated at ${c.at.toFixed(2)} s${c.hurt ? ', hull hit' : ', hull protected'}`); return c;
    },
    update(run, state, time) { updateMines(run, time); document.body.classList.toggle('s3-playing', state !== 'intro'); },
    updateHUD(run, state) {
      const narrow = globalThis.matchMedia?.('(max-width:600px)').matches, parts = choice.release ? [] : [narrow ? `S3 ${choice.variant}` : `S3 ${choice.variant} · ${choice.label} · practice`];
      let warn = false;
      if (run.mines && run.state === 'playing') {
        const left = run.mines.filter(m => !m.detonated).length, ahead = run.z - MINE_FIELD_SPAN.near;
        if (ahead > 0 && ahead < 170) { parts.push(narrow ? `⚠ Mines ${Math.round(ahead)} m` : `⚠ Mines ahead ${Math.round(ahead)} m`); warn = true; }
        else if (run.z >= MINE_FIELD_SPAN.far - 6 && run.z <= MINE_FIELD_SPAN.near + 6) { parts.push(narrow ? '⚠ Minefield' : '⚠ In the minefield'); warn = true; }
        else if (run.mineFieldCleared === true) parts.push('Minefield cleared');
        else if (run.mineFieldCleared === false) parts.push(`Minefield passed · ${run.minesHit} hit`);
        if (left === 0 && run.minesTriggered) parts.push('all mines spent');
      }
      if (run.season3?.storedBoost && !choice.release) parts.push(`Boost ×${run.boostCharges}`);   // the release shows charges on the Boost button only
      badge.textContent = parts.join(' · '); badge.hidden = !parts.length; if (warn !== hudWarn) { hudWarn = warn; badge.classList.toggle('warn', warn); }
      if (button) {
        const reason = boostBlockReason(run), active = run.boostUntil > run.time, playing = state === 'playing';
        button.disabled = !playing || reason === 'empty' || reason === 'off';
        button.classList.toggle('ready', playing && !reason); button.classList.toggle('active', active);
        button.querySelector('strong').textContent = active ? `Boost ${Math.ceil(run.boostUntil - run.time)}s` : `Boost ×${run.boostCharges}`;
        button.querySelector('small').textContent = active ? 'Speed ×1.84' : reason === 'empty' ? 'Collect a boost crate' : reason === 'reverse' ? 'Forward first' : `Space · max ${MAX_BOOST_CHARGES}`;
      }
    },
    /** Red dots for live mines on the minimap. */
    radar(ctx, px, py, run) {
      if (!run.mines) return;
      ctx.fillStyle = '#ff5a3c';
      for (const m of run.mines) if (!m.detonated) { ctx.beginPath(); ctx.arc(px(m.x), py(m.z), 1.8, 0, Math.PI * 2); ctx.fill(); }
    },
  };
}
