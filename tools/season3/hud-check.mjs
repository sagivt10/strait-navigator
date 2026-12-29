// Local review harness for the Thumb Arc HUD prototype.
//
// Drives a separate headless Chrome (throwaway profile, audio muted) against the local review server
// through the DevTools protocol, so it can send real simultaneous touch points, cancel touches,
// rotate the viewport and take screenshots. Nothing leaves this machine: the page is served from
// 127.0.0.1 by tools/season3/serve.mjs, whose /api answers 503, and every HUD prototype is practice only.
//
//   node tools/season3/serve.mjs 4190            (in another shell)
//   node tools/season3/hud-check.mjs <out-dir> [touch|layout|shots|all]
//
// CHROME=/path/to/chrome and SN_URL=http://localhost:4190/ override the defaults.
import {spawn} from 'node:child_process';
import {mkdtemp, mkdir, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const BASE = process.env.SN_URL || 'http://localhost:4190/';
const OUT = process.argv[2] || join(tmpdir(), 'sn-hud-check');
const MODE = process.argv[3] || 'all';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, pass, detail = '') => { results.push({name, pass: !!pass, detail}); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`); };

async function launch() {
  const profile = await mkdtemp(join(tmpdir(), 'sn-hud-profile-'));
  const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
    '--mute-audio', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
    '--disable-extensions', '--disable-sync', '--use-angle=metal', '--enable-gpu', 'about:blank'], {stdio: ['ignore', 'ignore', 'pipe']});
  const url = await new Promise((resolve, reject) => {
    let text = ''; const timer = setTimeout(() => reject(new Error('Chrome did not start')), 20000);
    chrome.stderr.on('data', d => { text += d; const m = text.match(/DevTools listening on (ws:\/\/\S+)/); if (m) { clearTimeout(timer); resolve(m[1]); } });
  });
  const ws = new WebSocket(url); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let id = 0; const pending = new Map(), listeners = [];
  ws.onmessage = ({data}) => { const msg = JSON.parse(data); if (msg.id && pending.has(msg.id)) { const {resolve, reject} = pending.get(msg.id); pending.delete(msg.id); msg.error ? reject(new Error(`${msg.error.message}`)) : resolve(msg.result); } else listeners.forEach(f => f(msg)); };
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, {resolve, reject}); ws.send(JSON.stringify({id: n, method, params, sessionId})); });
  const {targetId} = await send('Target.createTarget', {url: 'about:blank'});
  const {sessionId} = await send('Target.attachToTarget', {targetId, flatten: true});
  const s = (method, params) => send(method, params, sessionId);
  await s('Page.enable'); await s('Runtime.enable');
  const once = name => new Promise(r => { const f = msg => { if (msg.method === name && msg.sessionId === sessionId) { listeners.splice(listeners.indexOf(f), 1); r(msg.params); } }; listeners.push(f); });
  const close = async () => { try { ws.close(); } catch {} chrome.kill('SIGTERM'); await sleep(300); await rm(profile, {recursive: true, force: true}); };
  return {s, once, close, on: f => listeners.push(f)};
}

function page(cdp) {
  const {s, once} = cdp;
  const api = {
    on: cdp.on,
    s, insetsSupported: null,
    async view(width, height, {dpr = 1, insets = null} = {}) {
      await s('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor: dpr, mobile: width < 1000,
        screenOrientation: width > height ? {type: 'landscapePrimary', angle: 90} : {type: 'portraitPrimary', angle: 0}});
      await s('Emulation.setTouchEmulationEnabled', {enabled: true, maxTouchPoints: 5});
      try {
        const i = insets || {top: 0, bottom: 0, left: 0, right: 0};
        await s('Emulation.setSafeAreaInsetsOverride', {insets: {top: i.top, topMax: i.top, bottom: i.bottom, bottomMax: i.bottom, left: i.left, leftMax: i.left, right: i.right, rightMax: i.right}});
        api.insetsSupported = true;
      } catch { api.insetsSupported = false; }
    },
    async goto(url) { const loaded = once('Page.loadEventFired'); await s('Page.navigate', {url}); await loaded; },
    async eval(expression) {
      const r = await s('Runtime.evaluate', {expression, awaitPromise: true, returnByValue: true});
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    },
    async waitFor(expression, timeout = 20000, step = 100) {
      const end = Date.now() + timeout;
      while (Date.now() < end) { try { if (await api.eval(expression)) return true; } catch {} await sleep(step); }
      return false;
    },
    // CDP: touchEnd with points lifts exactly those fingers; touchEnd with none lifts every finger.
    lift: lifted => api.touch('touchEnd', lifted),
    touch: (type, points) => s('Input.dispatchTouchEvent', {type, touchPoints: points.map(p => ({x: p.x, y: p.y, id: p.id, radiusX: 8, radiusY: 8, force: 1}))}),
    // key is the character or key name; code is the physical key (defaults from key). keyDown carries the text, as a real key press does.
    key: (type, key, code = key === ' ' ? 'Space' : key.length === 1 && /[a-z]/i.test(key) ? `Key${key.toUpperCase()}` : key, extra = {}) => s('Input.dispatchKeyEvent', {type, key, code,
      windowsVirtualKeyCode: {ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Escape: 27, Enter: 13, Space: 32}[code] || (/^Key[A-Z]$/.test(code) ? code.charCodeAt(3) : 0),
      ...(type === 'keyDown' && key.length === 1 ? {text: key} : {}), ...extra}),
    center: id => api.eval(`(()=>{const r=document.getElementById(${JSON.stringify(id)}).getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2,w:r.width,h:r.height}})()`),
    async tap(id, pointId = 9) { const c = await api.center(id); await api.touch('touchStart', [{...c, id: pointId}]); await sleep(60); await api.touch('touchEnd', []); },
    dbg: expr => api.eval(`(()=>{const d=globalThis.__snDebug,run=d.run;return (${expr})})()`),
    async start(query) {
      await api.goto(`${BASE}?${query}`);
      if (!await api.waitFor(`!!document.getElementById('start')&&!document.getElementById('start').disabled&&!!globalThis.__snDebug`, 30000)) throw new Error('page did not load');
      await sleep(800); await api.eval(`document.getElementById('start').click()`);
      if (!await api.waitFor(`globalThis.__snDebug.state==='playing'`, 30000)) throw new Error('voyage did not start');
      await sleep(400);
    },
    async shot(file) { const {data} = await s('Page.captureScreenshot', {format: 'png'}); await writeFile(file, Buffer.from(data, 'base64')); },
    async driveTo(z, timeout = 240000) { await api.key('keyDown', 'ArrowUp'); const ok = await api.waitFor(`globalThis.__snDebug.run.z<=${z}||globalThis.__snDebug.state!=='playing'`, timeout, 50); return ok; },
  };
  return api;
}

const ARC = 'look=public&s3=D&charge=1&hud=arc&intro=off';

async function touchTests(p) {
  await p.view(390, 844); await p.start(ARC);
  const fps = await p.eval(`new Promise(r=>{let n=0;const t0=performance.now();const f=()=>{n++;if(performance.now()-t0<2000)requestAnimationFrame(f);else r(n/2)};requestAnimationFrame(f)})`);
  console.log(`headless frame rate ~${fps.toFixed(0)} fps (software timing, not a performance measurement)`);
  const j = await p.center('joystick');

  // 1. Joystick and Boost at the same time.
  await p.touch('touchStart', [{id: 1, x: j.x, y: j.y}]); await p.touch('touchMove', [{id: 1, x: j.x, y: j.y - 30}]); await sleep(200);
  const in1 = await p.dbg('d.input()'), b = await p.center('arc-boost');
  await p.touch('touchStart', [{id: 1, x: j.x, y: j.y - 30}, {id: 2, x: b.x, y: b.y}]); await sleep(250);
  const boosted = await p.dbg('run.boostUntil>run.time&&run.boostCharges===0'), in2 = await p.dbg('d.input()');
  await p.lift([{id: 2, x: b.x, y: b.y}]); await sleep(120);
  const kept = await p.eval(`({held:document.getElementById('joystick').classList.contains('arc-held'),cruise:!document.getElementById('cruise-stop').classList.contains('hidden'),pressed:document.getElementById('arc-boost').classList.contains('pressed')})`);
  await p.touch('touchMove', [{id: 1, x: j.x + 28, y: j.y - 24}]); await sleep(200);
  const in3 = await p.dbg('d.input()'), stick = await p.eval(`document.getElementById('stick').style.transform`);
  check('Joystick and Boost together: boost fires while the joystick finger keeps steering', in1.throttle > 0 && boosted && in2.throttle > 0 && in3.steer > 0 && in3.throttle > 0 && kept.held && !kept.cruise && !kept.pressed, `before ${JSON.stringify(in1)}, during ${JSON.stringify(in2)}, after lifting the boost finger ${JSON.stringify(kept)} then ${JSON.stringify(in3)}, stick ${stick}`);
  await p.touch('touchEnd', []); await sleep(200);
  const cruise = await p.dbg(`({input:d.input(),stop:!document.getElementById('cruise-stop').classList.contains('hidden')})`);
  check('Releasing the joystick keeps the existing cruise behaviour', cruise.input.throttle > 0 && cruise.input.steer === 0 && cruise.stop, JSON.stringify(cruise));
  await p.tap('cruise-stop', 5); await sleep(150);
  check('Stop cruise still works in the Arc layout', (await p.dbg('d.input().throttle')) === 0);
  const boostView = await p.eval(`({cls:document.getElementById('arc-boost').className,ring:getComputedStyle(document.querySelector('#arc-boost .arc-timer')).strokeDashoffset,badge:document.querySelector('#arc-boost .arc-badge text').textContent})`);
  check('Boost shows its active state, duration ring and charge badge', /active/.test(boostView.cls) && parseFloat(boostView.ring) > 0 && parseFloat(boostView.ring) < 100 && boostView.badge === '0', JSON.stringify(boostView));

  // 2. Steering while opening the map; rapid taps toggle it once.
  const m = await p.center('arc-map');
  await p.touch('touchStart', [{id: 1, x: j.x, y: j.y}]); await p.touch('touchMove', [{id: 1, x: j.x + 30, y: j.y - 25}]); await sleep(150);
  await p.touch('touchStart', [{id: 1, x: j.x + 30, y: j.y - 25}, {id: 2, x: m.x, y: m.y}]); await p.lift([{id: 2, x: m.x, y: m.y}]);
  await p.touch('touchStart', [{id: 1, x: j.x + 30, y: j.y - 25}, {id: 3, x: m.x, y: m.y}]); await p.lift([{id: 3, x: m.x, y: m.y}]); await sleep(200);
  const mapState = await p.dbg(`({open:document.body.classList.contains('arc-map-open'),steer:d.input().steer,shown:getComputedStyle(document.getElementById('map-toggle')).display})`);
  check('Map opens from the chevron while the other thumb steers', mapState.open && mapState.shown !== 'none' && mapState.steer > 0, JSON.stringify(mapState));
  check('A rapid double tap toggles the map once, not open-then-closed', mapState.open);
  const shown = await p.center('map-toggle');
  await p.touch('touchStart', [{id: 1, x: j.x + 30, y: j.y - 25}, {id: 6, x: shown.x, y: shown.y}]); await sleep(60); await p.lift([{id: 6, x: shown.x, y: shown.y}]); await sleep(200);
  check('A tap on the open map closes it while the other thumb steers', !(await p.eval(`document.body.classList.contains('arc-map-open')`)));
  await p.touch('touchEnd', []); await sleep(400); await p.tap('arc-map', 4); await sleep(450); await p.tap('arc-map', 7); await sleep(150);
  check('Map closes from the chevron', !(await p.eval(`document.body.classList.contains('arc-map-open')`)));
  await p.tap('cruise-stop', 5).catch(() => {});

  // 3. Touch cancellation does not leave input or pressed states behind.
  await p.touch('touchStart', [{id: 1, x: j.x, y: j.y}]); await p.touch('touchMove', [{id: 1, x: j.x, y: j.y - 35}]); await sleep(120);
  await p.touch('touchStart', [{id: 1, x: j.x, y: j.y - 35}, {id: 2, x: b.x, y: b.y}]); await sleep(80);
  await p.touch('touchCancel', []); await sleep(200);
  const cancelled = await p.dbg(`({input:d.input(),held:document.getElementById('joystick').classList.contains('arc-held'),pressed:document.querySelectorAll('.arc-eq.pressed').length,cruise:!document.getElementById('cruise-stop').classList.contains('hidden')})`);
  check('Cancelled touches clear steering, cruise and pressed states', cancelled.input.throttle === 0 && cancelled.input.steer === 0 && !cancelled.held && !cancelled.pressed && !cancelled.cruise, JSON.stringify(cancelled));

  // 4. Pause while steering: the simulation and timers stop, and nothing is stuck afterwards.
  await p.touch('touchStart', [{id: 1, x: j.x, y: j.y}]); await p.touch('touchMove', [{id: 1, x: j.x, y: j.y - 35}]); await sleep(150);
  const pz = await p.center('arc-pause');
  await p.touch('touchStart', [{id: 1, x: j.x, y: j.y - 35}, {id: 2, x: pz.x, y: pz.y}]); await p.lift([{id: 2, x: pz.x, y: pz.y}]); await sleep(150);
  const before = await p.dbg('({state:d.state,t:run.time,z:run.z,boost:run.boostUntil})'); await sleep(1200);
  const after = await p.dbg('({state:d.state,t:run.time,z:run.z,boost:run.boostUntil})');
  check('Pause button pauses while the joystick is held, and the run stops advancing', before.state === 'paused' && after.t === before.t && after.z === before.z && after.boost === before.boost, `${JSON.stringify(before)} → ${JSON.stringify(after)}`);
  const menu = await p.eval(`[...document.querySelectorAll('#pause .arc-menu button:not(.hidden)')].map(b=>b.textContent).concat(document.querySelector('#pause .arc-pause-meta')?.textContent||'')`);
  check('Pause menu lists resume, restart, camera, sound, shake, how to play and voyage time', ['Restart voyage', 'Camera: ', 'Sound:', 'Camera shake'].every(t => menu.some(x => x.startsWith(t))) && /Voyage time \d\d:\d\d/.test(menu.at(-1)) && await p.eval(`!!document.querySelector('#pause .arc-howto')&&!!document.getElementById('resume')`), menu.join(' | '));
  const sound0 = await p.eval(`document.getElementById('audio').getAttribute('aria-label')`);
  await p.eval(`[...document.querySelectorAll('#pause .arc-menu button')].find(b=>b.textContent.startsWith('Sound')).click()`);
  const sound1 = await p.eval(`({label:document.getElementById('audio').getAttribute('aria-label'),menu:[...document.querySelectorAll('#pause .arc-menu button')].find(b=>b.textContent.startsWith('Sound')).textContent})`);
  await p.eval(`[...document.querySelectorAll('#pause .arc-menu button')].find(b=>b.textContent.startsWith('Sound')).click()`);
  check('Sound toggle in the pause menu drives the existing sound control', sound0 !== sound1.label && /Sound: off/.test(sound1.menu), `${sound0} → ${sound1.label}`);
  const cam0 = await p.eval(`document.getElementById('camera-toggle').textContent`);
  await p.eval(`[...document.querySelectorAll('#pause .arc-menu button')].find(b=>b.textContent.startsWith('Camera:')).click()`);
  const cam1 = await p.eval(`document.getElementById('camera-toggle').textContent`);
  check('Camera choice in the pause menu drives the existing camera control', cam0 !== cam1, `${cam0} → ${cam1}`);
  await p.eval(`[...document.querySelectorAll('#pause .arc-menu button')].find(b=>b.textContent.startsWith('Camera:')).click()`);
  const rs = await p.center('resume');
  await p.touch('touchStart', [{id: 1, x: j.x, y: j.y - 35}, {id: 3, ...rs}]); await p.lift([{id: 3, ...rs}]); await sleep(300);
  const resumed = await p.dbg('({state:d.state,input:d.input()})');
  await p.touch('touchMove', [{id: 1, x: j.x + 30, y: j.y - 35}]); await sleep(150); const moved = await p.dbg('d.input()');
  await p.touch('touchEnd', []); await sleep(150); const released = await p.dbg('d.input()');
  check('After resume a finger still on the joystick does not steer or set cruise (no stuck input)', resumed.state === 'playing' && resumed.input.throttle === 0 && moved.throttle === 0 && moved.steer === 0 && released.throttle === 0, `${JSON.stringify(resumed)} ${JSON.stringify(moved)} ${JSON.stringify(released)}`);
  await p.touch('touchStart', [{id: 1, x: j.x, y: j.y}]); await p.touch('touchMove', [{id: 1, x: j.x, y: j.y - 30}]); await sleep(150);
  check('A new touch steers normally after resume', (await p.dbg('d.input().throttle')) > 0);
  await p.touch('touchCancel', []);

  // 5. Restart during an active boost.
  await p.tap('arc-pause', 2); await sleep(200);
  await p.eval(`[...document.querySelectorAll('#pause .arc-menu button')].find(b=>b.textContent==='Restart voyage').click()`);
  await p.waitFor(`globalThis.__snDebug.state==='playing'&&globalThis.__snDebug.run.time<2`, 20000); await sleep(400);
  await p.tap('arc-boost', 6); await sleep(250);
  const active = await p.dbg('run.boostUntil>run.time');
  await p.tap('arc-pause', 2); await sleep(200);
  await p.eval(`[...document.querySelectorAll('#pause .arc-menu button')].find(b=>b.textContent==='Restart voyage').click()`);
  await p.waitFor(`globalThis.__snDebug.state==='playing'&&globalThis.__snDebug.run.time<2`, 20000); await sleep(500);
  const restarted = await p.dbg(`({boostLeft:Math.max(0,run.boostUntil-run.time),charges:run.boostCharges,cls:document.getElementById('arc-boost').className,badge:document.querySelector('#arc-boost .arc-badge text').textContent,paused:!document.getElementById('pause').classList.contains('hidden')})`);
  check('Restart during an active boost starts clean: no boost running, one charge, ready button', active && restarted.boostLeft === 0 && restarted.charges === 1 && /ready/.test(restarted.cls) && restarted.badge === '1' && !restarted.paused, JSON.stringify(restarted));

  // 6. Rapid Boost taps spend one charge.
  const b2 = await p.center('arc-boost');
  for (let i = 0; i < 3; i++) { await p.touch('touchStart', [{id: 20 + i, ...b2}]); await p.touch('touchEnd', []); await sleep(40); }
  await sleep(200);
  check('Three rapid Boost taps spend exactly one charge', (await p.dbg('run.boostsUsed')) === 1 && (await p.dbg('run.boostCharges')) === 0, `used ${await p.dbg('run.boostsUsed')}`);

  // 7. Joystick and Intercept together, once a drone is in range; then the missile warning with dialogue.
  await p.key('keyDown', 'ArrowUp');
  const ready = await p.waitFor(`document.getElementById('arc-intercept').classList.contains('ready')||globalThis.__snDebug.state!=='playing'`, 240000, 50);
  await p.key('keyUp', 'ArrowUp');
  if (ready && await p.dbg(`d.state==='playing'`)) {
    const left0 = await p.dbg('run.interceptsLeft'), ic = await p.center('arc-intercept');
    await p.touch('touchStart', [{id: 1, x: j.x, y: j.y}]); await p.touch('touchMove', [{id: 1, x: j.x - 20, y: j.y - 35}]); await sleep(120);
    for (let i = 0; i < 3; i++) { await p.touch('touchStart', [{id: 1, x: j.x - 20, y: j.y - 35}, {id: 30 + i, ...ic}]); await p.lift([{id: 30 + i, ...ic}]); await sleep(30); }
    await sleep(200);
    const after1 = await p.dbg(`({left:run.interceptsLeft,input:d.input(),badge:document.querySelector('#arc-intercept .arc-badge text').textContent,cls:document.getElementById('arc-intercept').className,held:document.getElementById('joystick').classList.contains('arc-held')})`);
    check('Joystick and Intercept together: three quick taps make one intercept, steering unbroken, badge updated', after1.left === left0 - 1 && after1.input.throttle > 0 && after1.input.steer < 0 && after1.held && after1.badge === String(after1.left) && !/pressed/.test(after1.cls), `${left0} → ${JSON.stringify(after1)}`);
    await p.touch('touchEnd', []);
  } else check('Joystick and Intercept together', false, 'no intercept target came into range');

  await p.key('keyDown', 'ArrowUp');
  const warned = await p.waitFor(`document.getElementById('reading').classList.contains('missile')&&document.getElementById('toast').classList.contains('show')||globalThis.__snDebug.state!=='playing'`, 240000, 50);
  await p.key('keyUp', 'ArrowUp');
  if (warned && await p.dbg(`d.state==='playing'`)) {
    const stack = await p.eval(`(()=>{const r=id=>{const b=document.getElementById(id).getBoundingClientRect();return {top:b.top,bottom:b.bottom,left:b.left,right:b.right,h:b.height}};return {reading:r('reading'),toast:r('toast'),text:document.getElementById('readout').textContent,sub:document.getElementById('toast').textContent,lh:parseFloat(getComputedStyle(document.getElementById('toast')).lineHeight)}})()`);
    await p.shot(join(OUT, 'arc-missile-warning-390x844.png'));
    check('Missile warning stays above the dialogue, both visible, dialogue at most two lines', stack.reading.bottom <= stack.toast.top && stack.toast.h <= stack.lh * 2 + 14, `${stack.text} / ${stack.sub}`);
  } else check('Missile warning with dialogue', false, 'no missile warning with dialogue reached');
}

// ---- Layout sweep ----------------------------------------------------------------------------
const SIZES = [[320, 568], [360, 800], [375, 812], [390, 844], [412, 915], [430, 932], [844, 390], [1440, 900]];
const INSETS = {'390x844 iPhone insets': [390, 844, {top: 47, bottom: 34, left: 0, right: 0}], '844x390 iPhone insets': [844, 390, {top: 0, bottom: 21, left: 47, right: 47}]};
const MEASURE = `(()=>{
  const vw=innerWidth,vh=innerHeight,rect=n=>{const b=n.getBoundingClientRect();return {l:b.left,t:b.top,r:b.right,b:b.bottom,w:b.width,h:b.height}};
  const hit=n=>{const b=rect(n),m=48,gx=Math.max(0,(m-b.w)/2),gy=Math.max(0,(m-b.h)/2);return {l:b.l-gx,t:b.t-gy,r:b.r+gx,b:b.b+gy,w:Math.max(b.w,m),h:Math.max(b.h,m)}};
  const vis=n=>!!n&&getComputedStyle(n).display!=='none'&&getComputedStyle(n).visibility!=='hidden'&&n.getBoundingClientRect().width>0;
  const toast=document.getElementById('toast');toast.textContent='Trump, archive clip: “We are going to win so much, you may even get tired of winning.”';toast.classList.add('show');
  const cruise=document.getElementById('cruise-stop');cruise.classList.remove('hidden');
  const out={};const add=(k,n,h)=>{if(vis(n))out[k]=h?hit(n):rect(n)};
  add('bar',document.getElementById('arc-bar'));add('pause',document.getElementById('arc-pause'),1);add('chevron',document.getElementById('arc-map'));
  add('intercept',document.getElementById('arc-intercept'),1);add('boost',document.getElementById('arc-boost'),1);
  add('shield',document.getElementById('arc-shield'),1);add('repair',document.getElementById('arc-repair'),1);
  add('joystick',document.getElementById('joystick'));add('cruise',cruise,1);add('notes',document.getElementById('arc-notes'));
  const bar=document.getElementById('arc-bar'),clipped=[...bar.querySelectorAll('.arc-cell')].some(c=>c.scrollWidth>c.clientWidth+1);
  const lines=Math.round((toast.getBoundingClientRect().height-12)/parseFloat(getComputedStyle(toast).lineHeight));
  document.body.classList.add('arc-map-open');const map=rect(document.getElementById('map-toggle')),notesOpen=rect(document.getElementById('arc-notes'));document.body.classList.remove('arc-map-open');
  cruise.classList.add('hidden');toast.classList.remove('show');
  const cs=getComputedStyle(document.documentElement);
  return {vw,vh,out,map,notesOpen,clipped,lines,safe:{top:parseFloat(getComputedStyle(document.body).getPropertyValue('--probe-top'))||0}};
})()`;
function overlaps(a, b) { return a.l < b.r - .5 && b.l < a.r - .5 && a.t < b.b - .5 && b.t < a.b - .5; }

async function layoutSweep(p) {
  const cases = SIZES.map(([w, h]) => [`${w}x${h}`, w, h, null]).concat(Object.entries(INSETS).map(([k, [w, h, i]]) => [k, w, h, i]));
  for (const [name, w, h, insets] of cases) {
    await p.view(w, h, {insets});
    if (insets && !p.insetsSupported) { check(`Layout ${name}`, false, 'this Chrome cannot emulate safe-area insets'); continue; }
    await p.start(ARC + '&slots=1');
    const m = await p.eval(MEASURE), problems = [];
    const inset = insets || {top: 0, bottom: 0, left: 0, right: 0};
    for (const [k, r] of Object.entries(m.out)) {
      if (r.l < inset.left - .5 || r.t < inset.top - .5 || r.r > m.vw - inset.right + .5 || r.b > m.vh - inset.bottom + .5) problems.push(`${k} outside the safe area`);
    }
    const keys = Object.keys(m.out).filter(k => k !== 'bar');
    for (let i = 0; i < keys.length; i++) for (let k = i + 1; k < keys.length; k++) {
      const a = keys[i], b = keys[k];
      if (a === 'pause' || b === 'pause') continue; // inside the bar by design
      if (overlaps(m.out[a], m.out[b])) problems.push(`${a} overlaps ${b}`);
    }
    for (const k of keys) if (!['pause', 'chevron'].includes(k) && overlaps(m.out.bar, m.out[k])) problems.push(`bar overlaps ${k}`);
    for (const k of ['intercept', 'boost', 'shield', 'repair', 'joystick', 'cruise', 'bar', 'chevron']) if (m.out[k] && overlaps(m.map, m.out[k]) && k !== 'chevron') problems.push(`open map overlaps ${k}`);
    if (overlaps(m.map, m.notesOpen)) problems.push('open map overlaps notifications');
    for (const k of ['intercept', 'boost', 'shield', 'repair', 'joystick', 'cruise']) if (m.out[k] && overlaps(m.notesOpen, m.out[k])) problems.push(`notifications overlap ${k}`);
    if (m.clipped) problems.push('status bar text clipped');
    if (m.lines > 2) problems.push(`dialogue ${m.lines} lines`);
    check(`Layout ${name}: no overlaps, inside the safe area, bar not clipped, dialogue ≤ 2 lines`, !problems.length, problems.join('; ') || `dialogue ${m.lines} lines`);
    if (name === '390x844 iPhone insets' || name === '844x390 iPhone insets') await p.shot(join(OUT, `arc-layout-${name.replace(/ /g, '-')}.png`));
  }
  // Rotation while steering.
  await p.view(390, 844); await p.start(ARC);
  const j = await p.center('joystick');
  await p.touch('touchStart', [{id: 1, x: j.x, y: j.y}]); await p.touch('touchMove', [{id: 1, x: j.x, y: j.y - 30}]); await sleep(150);
  await p.view(844, 390); await sleep(400);
  const rotated = await p.eval(MEASURE), probs = [];
  for (const [k, r] of Object.entries(rotated.out)) if (r.r > rotated.vw + .5 || r.b > rotated.vh + .5) probs.push(`${k} off screen`);
  await p.touch('touchEnd', []); await sleep(200);
  const j2 = await p.center('joystick');
  await p.touch('touchStart', [{id: 2, x: j2.x, y: j2.y}]); await p.touch('touchMove', [{id: 2, x: j2.x + 25, y: j2.y - 25}]); await sleep(150);
  const steer = await p.dbg('d.input()'); await p.touch('touchEnd', []);
  check('Rotation mid-voyage: layout follows, joystick works at its new place', !probs.length && j2.x > 600 && steer.steer > 0 && steer.throttle > 0, `${probs.join('; ')} joystick now at ${Math.round(j2.x)},${Math.round(j2.y)}`);
}

// ---- Matching screenshots --------------------------------------------------------------------
async function screenshots(p) {
  for (const [w, h] of [[390, 844], [844, 390]]) {
    for (const hud of ['classic', 'arc']) {
      await p.view(w, h, {dpr: 2}); await p.start(`look=public&s3=D&charge=1&hud=${hud}&intro=off`);
      await p.driveTo(-400); await p.key('keyUp', 'ArrowUp');
      await p.eval(`document.getElementById('toast').classList.remove('show')`);
      await sleep(120); await p.shot(join(OUT, `${hud}-${w}x${h}.png`));
      const z = await p.dbg('Math.round(run.z)'); console.log(`shot ${hud} ${w}x${h} at z ${z}`);
    }
  }
  await p.view(390, 844, {dpr: 2}); await p.start(ARC + '&slots=1');
  await p.driveTo(-200); await p.key('keyUp', 'ArrowUp');
  await p.tap('arc-map'); await sleep(300); await p.shot(join(OUT, 'arc-map-open-slots-390x844.png'));
  await p.tap('arc-pause'); await sleep(300); await p.shot(join(OUT, 'arc-pause-menu-390x844.png'));
}

// ---- End states and key moments, per HUD and size (M6) ---------------------------------------
// To reach the minefield, the harbour or a loss quickly, this moves the ship in the TEST browser only
// (through the local review hook); nothing is submitted, and the voyage is practice.
const VISIBLE = `(()=>{const ids=['arc-equip','arc-intercept','arc-boost','joystick','intercept','s3-boost','arc-bar','arc-map','arc-notes','cruise-stop','map-toggle','hud','toast','reading'];
  const out={};for(const id of ids){const n=document.getElementById(id);if(!n)continue;const b=n.getBoundingClientRect(),cs=getComputedStyle(n);
  const vis=b.width>0&&b.height>0&&cs.display!=='none'&&cs.visibility!=='hidden'&&parseFloat(cs.opacity)>0.05&&b.bottom>0&&b.top<innerHeight&&b.right>0&&b.left<innerWidth;
  let p=n.parentElement;let hidden=false;while(p){const c=getComputedStyle(p);if(c.display==='none'||c.visibility==='hidden'||parseFloat(c.opacity)<=0.05){hidden=true;break;}p=p.parentElement;}
  out[id]=vis&&!hidden;}return out;})()`;
const LAYOUT = `(()=>{const r=id=>{const n=document.getElementById(id)||document.querySelector(id);if(!n)return null;const b=n.getBoundingClientRect();return {t:Math.round(b.top),b:Math.round(b.bottom),h:Math.round(b.height),w:Math.round(b.width)}};
  const panel=document.querySelector('#result .result.panel');let content=0;if(panel){for(const c of panel.children){const b=c.getBoundingClientRect();if(b.height>0)content=Math.max(content,b.bottom-panel.getBoundingClientRect().top);}}
  return {vh:innerHeight,canvas:r('sea'),result:r('result'),panel:r('#result .result.panel'),panelContent:Math.round(content),body:document.body.className};})()`;
export const STATE_SHOTS = ['gameplay', 'missile', 'minefield', 'boost', 'map', 'pause', 'docking', 'victory-speech', 'scorecard', 'restart', 'defeat'];
const CONTROLS = ['arc-equip', 'arc-intercept', 'arc-boost', 'joystick', 'intercept', 's3-boost', 'cruise-stop'];
async function states(p, {sizes = [[390, 844], [844, 390]], huds = ['classic', 'arc'], query = 'look=public&s3=D&charge=1', tag = 'states'} = {}) {
  const dir = join(OUT, tag); await mkdir(dir, {recursive: true});
  const report = {};
  for (const [w, h] of sizes) for (const hud of huds) {
    const key = `${hud}-${w}x${h}`, rec = report[key] = {};
    const shot = async name => { await sleep(150); await p.shot(join(dir, `${key}-${name}.png`)); rec[name] = {visible: await p.eval(VISIBLE), layout: await p.eval(LAYOUT), state: await p.dbg('d.state')}; };
    await p.view(w, h, {dpr: 2}); await p.start(`${query}&hud=${hud}&intro=off`);
    await p.eval(`(async()=>{window.__s3=await import('./season3-logic.js');window.__s2=await import('./logic.js?v=21');return true})()`);
    await p.driveTo(-250); await p.key('keyUp', 'ArrowUp'); await shot('gameplay');
    await p.key('keyDown', 'ArrowUp');
    await p.waitFor(`document.getElementById('reading').classList.contains('missile')||globalThis.__snDebug.state!=='playing'`, 120000, 50);
    await p.key('keyUp', 'ArrowUp'); await shot('missile'); await p.dbg('(run.invulnerable=60,true)');
    await p.waitFor(`!document.getElementById('reading').classList.contains('missile')`, 15000, 100); await sleep(1200);
    await p.dbg(`(run.z=__s3.MINE_FIELD_SPAN.near+32,run.x=__s2.channelAt(run.z).center-11,run.heading=0,run.speed=0,run.missiles=[],run.exposure=0,run.health=2,run.invulnerable=60,true)`); await sleep(900); await shot('minefield');
    await p.dbg(`(run.z=__s3.MINE_FIELD_SPAN.far-60,run.x=__s2.channelAt(run.z).center,run.boostCharges=Math.max(1,run.boostCharges),true)`); await sleep(300);
    await p.key('keyDown', ' '); await sleep(60); await p.key('keyUp', ' '); await sleep(700); await shot('boost');
    if (hud === 'arc') await p.tap('arc-map'); else await p.tap('map-toggle'); await sleep(400); await shot('map');
    if (hud === 'arc') await p.tap('arc-map', 8); else await p.tap('map-toggle', 8); await sleep(300);
    await p.eval(`dispatchEvent(new Event('blur'))`); await sleep(400); await shot('pause');
    await p.eval(`document.getElementById('resume').click()`); await sleep(400);
    await p.dbg(`(run.missiles=[],run.exposure=0,run.health=2,run.invulnerable=60,run.z=-__s2.COURSE_LENGTH+2.5,run.x=__s2.DOCK.x,run.heading=0,run.speed=1,run.boostUntil=0,true)`);
    await p.waitFor(`globalThis.__snDebug.state==='docking'`, 5000, 30); await sleep(700); await shot('docking');
    await p.waitFor(`document.body.classList.contains('celebrating-score')||globalThis.__snDebug.state==='lost'`, 30000, 100); await sleep(1500); await shot('victory-speech');
    if (process.env.SN_CHECK_END && hud === 'arc') {
      const skip = await p.eval(`(()=>{const b=document.getElementById('sn-skip');if(!b)return null;const r=b.getBoundingClientRect();return {w:r.width,h:r.height,shown:getComputedStyle(b).display!=='none'}})()`);
      check(`${key}: Skip speech button shown during the speech, at least 48 px tall`, skip?.shown && skip.h >= 48, JSON.stringify(skip));
      await p.tap('sn-skip', 11); await sleep(600);
      check(`${key}: Skip speech goes straight to the scorecard`, await p.eval(`!document.body.classList.contains('celebrating-score')&&!document.getElementById('result').classList.contains('hidden')&&!document.getElementById('again').disabled`));
    }
    rec.speechSeconds = await p.eval(`(async()=>{const t0=performance.now();while(document.body.classList.contains('celebrating-score')&&performance.now()-t0<45000)await new Promise(r=>setTimeout(r,250));return Math.round((performance.now()-t0)/1000)})()`);
    await sleep(2500); await shot('scorecard');
    rec.score = await p.eval(`(document.querySelector('#score-report')?.innerText||'').split('\\n').filter(Boolean).slice(0,14)`);
    await p.eval(`document.getElementById('again').click()`); await p.waitFor(`globalThis.__snDebug.state==='playing'&&globalThis.__snDebug.run.time<3`, 30000, 100); await sleep(800); await shot('restart');
    await p.dbg(`(run.health=1,run.invulnerable=0,run.exposure=2,true)`);
    await p.waitFor(`globalThis.__snDebug.state==='lost'`, 15000, 50); await p.waitFor(`!globalThis.__snDebug.defeat||globalThis.__snDebug.defeat.revealed`, 15000, 50); await sleep(2500); await shot('defeat');
    console.log(`${key}: speech ${rec.speechSeconds}s; states ${STATE_SHOTS.map(n => rec[n]?.state).join(',')}`);
    if (process.env.SN_CHECK_END) {
      const shownAt = n => CONTROLS.filter(c => rec[n]?.visible[c]);
      for (const n of ['docking', 'victory-speech', 'scorecard', 'defeat']) check(`${key}: no gameplay controls visible at ${n}`, !shownAt(n).length, shownAt(n).join(', '));
      const sp = rec['victory-speech'].layout, empty = sp.result && sp.panel ? sp.result.h - sp.panel.h : 0;
      check(`${key}: speech view keeps the full 3D view and has no empty panel`, sp.canvas.h === sp.vh && empty <= 24, `canvas ${sp.canvas.h}/${sp.vh}, empty ${empty}px`);
      const back = rec.restart.visible;
      check(`${key}: restart restores the controls`, hud === 'arc' ? back['arc-intercept'] && back['arc-boost'] && back.joystick : back.intercept || back.joystick, JSON.stringify(back));
      check(`${key}: scorecard shows a points total`, rec.score.some(l => /PTS/.test(l)), rec.score.slice(0, 3).join(' | '));
    }
  }
  await writeFile(join(dir, 'report.json'), JSON.stringify(report, null, 1));
  return report;
}


// ---- Defeat cinematic (review voyages) ---------------------------------------------------------
const LINE = 'Our country is winning again.';
const SNAP = `(()=>{const r=globalThis.__snDebug.run;return JSON.stringify({x:r.x,z:r.z,heading:r.heading,health:r.health,hits:r.hits,distance:r.distance,time:r.time,state:r.state,lastHit:r.lastHit,missilesDodged:r.missilesDodged,supportCollected:r.supportCollected})})()`;
const END_HIDDEN = [...CONTROLS, 'arc-bar', 'arc-notes', 'arc-map', 'map-toggle', 'hud', 'toast', 'reading'];
async function defeatTests(p) {
  const dir = join(OUT, 'defeat'); await mkdir(dir, {recursive: true});
  const D = () => p.dbg('d.defeat'), A = () => p.dbg('d.audio');
  const at = (t, timeout = 20000) => p.waitFor(`(globalThis.__snDebug.defeat?.t||0)>=${t}||globalThis.__snDebug.defeat?.revealed`, timeout, 10);
  const shownEnd = async () => { const v = await p.eval(VISIBLE); return END_HIDDEN.filter(id => v[id]); };
  const card = () => p.eval(`({kicker:document.getElementById('result-kicker').textContent,title:document.getElementById('result-title').textContent,copy:document.getElementById('result-copy').textContent,
    again:document.getElementById('again').textContent.trim(),againOn:!document.getElementById('again').disabled,shown:!document.getElementById('result').classList.contains('hidden'),
    stats:[...document.querySelectorAll('#result-stats div')].map(d=>d.innerText.replace(/\s+/g,' ').trim()),body:document.body.className})`);
  // A trusted tap on Start, so the browser lets the voyage's audio play.
  async function begin(query, {w = 390, h = 844, touch = true, before = null} = {}) {
    await p.view(w, h, {dpr: 2});
    if (!touch) await p.s('Emulation.setTouchEmulationEnabled', {enabled: false});
    await p.goto(`${BASE}?${query}`);
    if (!await p.waitFor(`!!document.getElementById('start')&&!document.getElementById('start').disabled&&!!globalThis.__snDebug`, 30000)) throw new Error('page did not load');
    await sleep(700); if (before) await before();
    await p.eval(`document.getElementById('start').scrollIntoView({block:'center'})`); await sleep(250);
    const c = await p.center('start');
    if (touch) { await p.touch('touchStart', [{...c, id: 30}]); await sleep(50); await p.touch('touchEnd', []); }
    else { for (const type of ['mousePressed', 'mouseReleased']) await p.s('Input.dispatchMouseEvent', {type, x: c.x, y: c.y, button: 'left', clickCount: 1}); }
    if (!await p.waitFor(`globalThis.__snDebug.state==='playing'`, 5000)) { await p.eval(`document.getElementById('start').click()`); await p.waitFor(`globalThis.__snDebug.state==='playing'`, 30000); }
    await p.eval(`(async()=>{window.__s2=await import('./logic.js?v=21');window.__sc=await import('./scoring.js?v=21');return true})()`);
  }
  const lost = () => p.waitFor(`globalThis.__snDebug.state==='lost'`, 30000, 10);
  const fresh = async (x, y, id = 40) => { await p.touch('touchStart', [{x, y, id}]); await sleep(40); await p.touch('touchEnd', [{x, y, id}]); };

  // 1. The whole sequence, unskipped: drone lock, portrait, Arc.
  await begin(`look=public&s3=D&hud=arc&intro=off&defeat=1`);
  await p.key('keyDown', 'ArrowUp'); await lost(); await p.key('keyUp', 'ArrowUp');
  const snap0 = await p.eval(SNAP);
  await at(.12); check('Defeat: controls, map, top bar and notes hidden from the first frames', !(await shownEnd()).length, (await shownEnd()).join(', '));
  await at(.3); await p.shot(join(dir, 'arc-390x844-1-impact.png'));
  await p.key('keyDown', 'ArrowUp'); await sleep(120); await p.key('keyUp', 'ArrowUp');
  await at(1.5); await p.shot(join(dir, 'arc-390x844-2-sinking.png')); // a capture freezes the page for about 0.3 s: early enough not to delay the line at 2.0 s
  await at(2.4); let d = await D();
  check('Defeat: the quote starts once, at 2 s, with the exact subtitle', d.plays === 1 && d.quote === 'playing' && d.subtitle === LINE, `plays ${d.plays}, ${d.quote}, "${d.subtitle}", events ${JSON.stringify(d.events)}`);
  let a = await A(); check('Underwater ending: the line and the last bubble are both scheduled as voices', a.ctx === 'running' && a.voices === 2 && a.bubbleLoaded && a.line >= 0, JSON.stringify(a));
  await at(3.9); const seaBefore = (await A()).sea; await at(4.4); a = await A();
  check('Underwater ending: the sea goes under with the voice (4.08 s) and stays down', seaBefore > .04 && a.sea < .25 * seaBefore && a.voices === 2, `sea ${seaBefore} -> ${a.sea} at line +${a.line}`);
  await at(4.38); await p.shot(join(dir, 'arc-390x844-3-punchline.png'));
  await at(4.95); await p.shot(join(dir, 'arc-390x844-4-empty-water.png'));
  d = await D(); check('Defeat: the ship is under and only rings and bubbles remain by 5 s', d.rings >= 1 && d.subtitle === '', `rings ${d.rings}, subtitle "${d.subtitle}"`);
  await at(5.05); a = await A(); check('Underwater ending: the sea is back after the bubble (4.95 s)', a.sea > .5 * seaBefore, `sea ${a.sea} vs ${seaBefore} at line +${a.line}`);
  await p.waitFor(`globalThis.__snDebug.defeat.revealed`, 5000, 10); d = await D();
  const quoteAt = d.events.find(e => e[0] === 'quote')?.[1], shownAt = d.events.find(e => e[0] === 'played')?.[1];
  check('Defeat: quote at 2.0 s, scorecard at 5.1 s, and the clock kept to real time', quoteAt >= 1.98 && quoteAt <= 2.1 && shownAt >= 5.09 && shownAt <= 5.25 && Math.abs(d.wallSeconds - d.t) < .35, `quote ${quoteAt}, scorecard ${shownAt}, wall ${d.wallSeconds} vs ${d.t}`);
  await sleep(1500); await p.shot(join(dir, 'arc-390x844-5-scorecard.png'));
  const snap1 = await p.eval(SNAP);
  check('Defeat: the run is not touched during the cinematic (position, hull, distance, time, state)', snap0 === snap1, snap0 === snap1 ? '' : `${snap0} -> ${snap1}`);
  let c = await card(); const run = JSON.parse(snap1), left = 1800 - Math.floor(Math.min(1800, run.distance));
  check('Defeat: MISSION FAILED, "So much winning.", the cause, and Try again', c.title === 'MISSION FAILED' && c.copy === 'So much winning.' && c.kicker === 'FINAL HIT · DRONE LOCK' && /^Try again/.test(c.again) && c.againOn && c.shown, JSON.stringify(c));
  check('Defeat: distance left matches the route the scorecard counts', c.stats.some(t => t.startsWith(`${left.toLocaleString('en-US')} m`)), `${left} m; ${c.stats.join(' | ')}`);
  const total = await p.eval(`__sc.scoreRun(globalThis.__snDebug.run).total`), shownTotal = await p.eval(`(document.querySelector('#score-report')?.innerText||'').replace(/,/g,'')`);
  check('Defeat: the scorecard total is the scoring module\'s own total', new RegExp(`(^|\\D)${total}\\s*PTS`).test(shownTotal), `scoreRun ${total}`);
  await sleep(2500); d = await D(); check('Defeat: no second quote and no subtitle after the scorecard', d.plays === 1 && d.subtitle === '', `plays ${d.plays}`);
  a = await A(); check('Underwater ending: nothing left playing at the scorecard', a.voices === 0, JSON.stringify(a));
  await p.tap('again', 31); await p.waitFor(`globalThis.__snDebug.state==='playing'`, 8000, 20); await sleep(400);
  let v = await p.eval(VISIBLE); d = await D(); c = await card();
  check('Defeat: Try again restores the controls and clears the cinematic', v['arc-intercept'] && v.joystick && v['arc-bar'] && d.phase === 'none' && !d.shipHidden && d.rings === 0 && !/sn-defeat/.test(c.body), JSON.stringify({v, d: {phase: d.phase, rings: d.rings, ship: d.shipHidden}}));

  // 2. Mine, skipped by keyboard during the sinking.
  await begin(`look=public&s3=D&hud=arc&intro=off&defeat=mine`); await lost(); d = await D();
  await at(1.5); await p.key('keyDown', 'Escape'); await sleep(30); await p.key('keyUp', 'Escape'); await sleep(250); d = await D(); c = await card();
  check('Mine: final hit from a mine, named on the scorecard', JSON.parse(await p.eval(SNAP)).lastHit === 'mine' && c.kicker === 'FINAL HIT · MINE', c.kicker);
  check('Skip (Escape) during the sinking: scorecard at once, nothing playing', d.revealed && d.skipped === 'key' && d.subtitle === '' && c.shown, `t ${d.t}, ${d.skipped}`);
  await sleep(1500); d = await D(); check('Skip before the quote: the quote never starts later', d.plays === 0, `plays ${d.plays}`);

  // 3. Missile: wait for a real salvo, take the last hull point off, hold still.
  await begin(`look=public&s3=D&hud=arc&intro=off`);
  await p.driveTo(-250); await p.waitFor(`document.getElementById('reading').classList.contains('missile')||globalThis.__snDebug.state!=='playing'`, 120000, 30);
  await p.key('keyUp', 'ArrowUp'); await p.dbg('(run.health=1,run.invulnerable=0,run.exposure=0,run.shieldUntil=0,true)');
  await p.waitFor(`globalThis.__snDebug.state==='lost'||!document.getElementById('reading').classList.contains('missile')`, 20000, 10);
  const missileHit = JSON.parse(await p.eval(SNAP)).lastHit;
  if (await p.dbg(`d.state==='lost'`)) {
    await at(.35); await p.shot(join(dir, 'arc-390x844-missile-impact.png'));
    await p.waitFor(`globalThis.__snDebug.defeat.revealed`, 8000, 20); c = await card(); d = await D();
    check('Missile: final hit from a missile plays the full sequence and names it', missileHit === 'missile' && c.kicker === 'FINAL HIT · MISSILE' && d.plays === 1, `${missileHit}, ${c.kicker}, plays ${d.plays}`);
  } else check('Missile: final hit from a missile plays the full sequence and names it', false, `the salvo missed (state ${await p.dbg('d.state')})`);

  // 4. Boost active at the final hit; 5. two fingers held through the hit; a tap before the guard does nothing.
  await begin(`look=public&s3=D&charge=1&hud=arc&intro=off&defeat=1`);
  const joy = await p.center('joystick'), mapButton = await p.center('arc-map');
  await p.touch('touchStart', [{...joy, id: 1}]); await sleep(40); await p.touch('touchMove', [{x: joy.x, y: joy.y - 40, id: 1}]);
  await sleep(600); await p.tap('arc-boost', 2); await sleep(300);
  const boosting = await p.dbg('run.boostUntil>run.time');
  await p.touch('touchStart', [{x: joy.x, y: joy.y - 40, id: 1}, {...mapButton, id: 3}]);
  await lost();
  check('Boost: the final hit lands during an active boost', boosting, `boosting ${boosting}`);
  await at(.15); await fresh(195, 300, 50); await sleep(80); d = await D();
  check('Guard: a tap in the first 0.45 s (the last steering or equipment press) does not skip', d.running && !d.skipped, `t ${d.t}`);
  await at(.7); await p.touch('touchMove', [{x: joy.x + 30, y: joy.y - 50, id: 1}, {...mapButton, id: 3}]); await p.lift([{...mapButton, id: 3}]);
  await at(1.0); await p.touch('touchEnd', []); await sleep(120); d = await D();
  check('Held fingers: moving and lifting the fingers already down when the ship was hit does not skip', d.running && !d.skipped, `t ${d.t}`);
  v = await p.eval(VISIBLE); const cue = await p.eval(`!!document.querySelector('#supply-cue')&&getComputedStyle(document.querySelector('#supply-cue')).visibility!=='hidden'&&getComputedStyle(document.querySelector('#supply-cue')).opacity>0.05`);
  check('Boost: no boost button, cue or equipment left on screen', !v['arc-boost'] && !v['arc-equip'] && !cue, JSON.stringify({boost: v['arc-boost'], cue}));
  await at(1.3); await fresh(195, 300, 51); await sleep(120); d = await D();
  check('Fresh tap after the guard skips to the scorecard', d.revealed && d.skipped === 'tap', `${d.skipped} at ${d.t}`);
  await p.tap('again', 32); await p.waitFor(`globalThis.__snDebug.state==='playing'`, 8000, 20); await sleep(300);
  v = await p.eval(VISIBLE); check('Restart right after a skip works at once, controls back', v['arc-intercept'] && v['arc-boost'] && v.joystick, JSON.stringify(v));

  // 6. Map open at the final hit.
  await begin(`look=public&s3=D&hud=arc&intro=off&defeat=1`); await p.tap('arc-map', 4); await sleep(300);
  const mapOpen = await p.eval(`document.body.classList.contains('arc-map-open')||document.body.className`); await lost(); await at(.2);
  const radar = await p.eval(`(()=>{const n=document.getElementById('radar');if(!n)return false;const cs=getComputedStyle(n),b=n.getBoundingClientRect();return b.width>0&&cs.visibility!=='hidden'&&parseFloat(cs.opacity)>.05})()`);
  check('Map open at the final hit: the map is hidden for the cinematic', !radar && !(await shownEnd()).length, `${mapOpen}; radar shown ${radar}`);
  await p.shot(join(dir, 'arc-390x844-map-open-defeat.png'));

  // 7. Muted: the subtitle still shows, nothing plays, the results still come.
  await begin(`look=public&s3=D&hud=arc&intro=off&defeat=1`, {before: () => p.eval(`document.getElementById('audio').click()`)});
  await lost(); await at(2.5); d = await D();
  check('Muted: subtitle shown, no audio', d.subtitle === LINE && d.quote === 'silent' && d.plays === 0 && (await A()).voices === 0, `${d.quote}, "${d.subtitle}"`);
  await p.waitFor(`globalThis.__snDebug.defeat.revealed`, 6000, 20); d = await D();
  check('Muted: results on time', d.events.some(e => e[0] === 'played' && e[1] < 5.3), JSON.stringify(d.events));

  // 8. Skip in every phase with the Skip button; restart straight after.
  for (const [phase, t] of [['engine', .7], ['water', 1.6], ['quote', 2.8], ['silence', 4.7]]) {
    await begin(`look=public&s3=D&hud=arc&intro=off&defeat=1`); await lost(); await at(t);
    const before = await D(), aBefore = await A(); await p.tap('sn-defeat-skip', 60); await sleep(120); d = await D(); c = await card();
    const aSkip = await A();
    const stopped = before.quote === 'playing' ? d.quote === 'stopped' : true;
    check(`Skip in the ${phase} phase (${t} s): scorecard at once, quote stopped`, d.revealed && d.skipped === 'tap' && c.shown && d.subtitle === '' && stopped, `${before.phase} -> ${d.quote}, skipped ${d.skipped}`);
    await sleep(phase === 'engine' || phase === 'water' ? 1800 : 300); d = await D();
    check(`Skip in the ${phase} phase: the line and any pending bubble stopped, none later`, aSkip.voices === 0 && (await A()).voices === 0, `voices ${aBefore.voices} -> ${aSkip.voices}`);
    check(`Skip in the ${phase} phase: no quote afterwards`, d.plays === (before.plays || 0), `plays ${before.plays} -> ${d.plays}`);
    await p.tap('again', 33); const back = await p.waitFor(`globalThis.__snDebug.state==='playing'`, 3000, 10); d = await D();
    check(`Skip in the ${phase} phase: Try again at once`, back && d.phase === 'none', d.phase);
  }

  // 9. Five defeats in a row, with skips and a full one; then a win on the same page.
  await begin(`look=public&s3=D&hud=arc&intro=off&defeat=1`);
  const loops = [];
  for (let i = 0; i < 5; i++) {
    await lost(); const when = [.8, 2.6, null, 1.3, 4.5][i];
    if (when === null) await p.waitFor(`globalThis.__snDebug.defeat.revealed`, 9000, 20); else { await at(when); await fresh(195, 320, 70 + i); }
    await sleep(150); d = await D(); loops.push(`${d.skipped || 'full'}@${d.t}:plays${d.plays}`);
    await p.tap('again', 34); await p.waitFor(`globalThis.__snDebug.state==='playing'`, 5000, 10); await sleep(200);
    const ai = await A(); if (ai.voices || ai.line !== null) loops.push(`LEFTOVER voices ${ai.voices} line ${ai.line}`);
  }
  d = await D(); v = await p.eval(VISIBLE);
  check('Five defeats and restarts in a row: one quote at most each, nothing left over (no voice or line carried into the next voyage)', loops.every(l => /plays[01]$/.test(l)) && d.phase === 'none' && d.rings === 0 && !d.shipHidden && v['arc-intercept'] && v.joystick, loops.join(' '));
  // A win after those defeats (the shortcut stays off for a voyage started from the page without it).
  await begin(`look=public&s3=D&hud=arc&intro=off`);
  await p.dbg('(run.health=1,run.invulnerable=0,run.exposure=2,true)'); await lost(); await at(.6); await fresh(195, 320, 80); await sleep(150);
  await p.tap('again', 35); await p.waitFor(`globalThis.__snDebug.state==='playing'`, 5000, 10); await sleep(300);
  await p.dbg(`(run.missiles=[],run.exposure=0,run.health=2,run.invulnerable=60,run.z=-__s2.COURSE_LENGTH+2.5,run.x=__s2.DOCK.x,run.heading=0,run.speed=1,true)`);
  await p.waitFor(`document.body.classList.contains('celebrating-score')`, 30000, 50); await sleep(400); c = await card(); d = await D();
  check('Victory after a defeat: the speech view as before, nothing of the defeat left', c.title === 'Tremendous docking.' && /^Sail again/.test(c.again) && !/sn-defeat/.test(c.body) && d.phase === 'none' && !d.shipHidden, JSON.stringify({title: c.title, again: c.again, phase: d.phase}));

  // 10. Landscape, full sequence.
  await begin(`look=public&s3=D&hud=arc&intro=off&defeat=1`, {w: 844, h: 390}); await p.key('keyDown', 'ArrowUp'); await lost(); await p.key('keyUp', 'ArrowUp');
  let box = null;
  for (const [t, name] of [[.3, '1-impact'], [1.8, '2-sinking'], [2.5, ''], [4.38, '3-punchline'], [4.95, '4-empty-water']]) { await at(t); if (name) await p.shot(join(dir, `arc-844x390-${name}.png`)); else box = await p.eval(`(()=>{const r=n=>{const b=document.getElementById(n).getBoundingClientRect();return {l:b.left,t:b.top,r:b.right,b:b.bottom,h:b.height}};return {sub:r('sn-defeat-sub'),skip:r('sn-defeat-skip'),w:innerWidth,h:innerHeight}})()`); }
  check('Landscape: subtitle and Skip on screen, apart, Skip at least 48 px tall', box.sub.b <= box.h && box.skip.b <= box.h && box.skip.h >= 48 && !(box.sub.r > box.skip.l && box.sub.b > box.skip.t), JSON.stringify(box));
  await p.waitFor(`globalThis.__snDebug.defeat.revealed`, 6000, 20); await sleep(1500); await p.shot(join(dir, 'arc-844x390-5-scorecard.png'));
  c = await card(); check('Landscape: scorecard with Try again', c.shown && /^Try again/.test(c.again), c.again);

  // 11. Desktop, mouse and keyboard: Classic HUD (no touch), a click skips, Enter skips.
  await begin(`look=public&s3=D&intro=off&defeat=1`, {w: 1280, h: 800, touch: false});
  const hud = await p.eval(`document.body.classList.contains('hud-arc')?'arc':'classic'`); await lost(); await at(1.2);
  for (const type of ['mousePressed', 'mouseReleased']) await p.s('Input.dispatchMouseEvent', {type, x: 640, y: 380, button: 'left', clickCount: 1});
  await sleep(120); d = await D(); check(`Desktop (${hud} HUD): a mouse click skips`, d.revealed && d.skipped === 'tap', `${d.skipped}`);
  await p.eval(`document.getElementById('again').click()`); await p.waitFor(`globalThis.__snDebug.state==='playing'`, 5000, 10); await lost(); await at(.9);
  await p.s('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13}); await p.s('Input.dispatchKeyEvent', {type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13});
  await sleep(120); d = await D(); check('Desktop: Enter skips', d.revealed && d.skipped === 'key', `${d.skipped}`);
  await p.s('Emulation.setTouchEmulationEnabled', {enabled: true, maxTouchPoints: 5});

  // 12. Backgrounded mid-quote: straight to the results, the quote stopped, nothing resumes on return.
  await begin(`look=public&s3=D&hud=arc&intro=off&defeat=1`); await lost(); await at(2.6);
  await p.eval(`dispatchEvent(new Event('blur'))`); await sleep(150); d = await D(); c = await card();
  check('Backgrounded during the quote: results shown, quote and pending bubble stopped', d.revealed && d.skipped === 'paused' && d.quote === 'stopped' && c.shown && (await A()).voices === 0, `${d.skipped}, ${d.quote}`);
  await p.eval(`dispatchEvent(new Event('focus'))`); await sleep(2500); d = await D();
  check('Back in the foreground: nothing replays', d.plays === 1 && d.subtitle === '' && (await A()).voices === 0, `plays ${d.plays}`);
}

// Release candidate (M7): the standard entry with no review parameters, ranked on the RC server's test leaderboard.
// ?debug=1 (local hosts only) exposes the read-only debug handle; nothing in the run is changed here, so the
// voyage the server re-sails is exactly the one played.
const RC = process.env.SN_RC_URL || 'http://localhost:4197/';
// The graphics players get: the Season 3 look loads these models; the old Season 2 look (localhost without ?look=public) loads neither.
const newGraphics = p => p.waitFor(`(()=>{const n=performance.getEntriesByType('resource').map(e=>e.name);return /captain-v2-/.test(n)&&/patrol-vessel-v1-/.test(n)})()`, 20000);
async function rcTests(p) {
  const dir = join(OUT, 'rc'); await mkdir(dir, {recursive: true});
  const ui = () => p.eval(`({panel:!!document.getElementById('s3-panel'),selector:!!document.querySelector('[aria-label="HUD prototype"]'),
    badge:(document.getElementById('s3-badge')||{}).textContent||'',badgeHidden:!!document.getElementById('s3-badge')?.hidden,arc:document.body.classList.contains('hud-arc'),
    rank:(document.getElementById('rank-mode')||{}).textContent||'',env:!!document.getElementById('rc-env'),toast:(document.getElementById('toast')||{}).textContent||'',
    debug:typeof globalThis.__snDebug,skipProto:!!document.getElementById('sn-defeat-skip')})`);
  async function open(query, {w = 390, h = 844, touch = true} = {}) {
    await p.view(w, h, {dpr: 2});
    if (!touch) await p.s('Emulation.setTouchEmulationEnabled', {enabled: false});
    await p.goto(`${RC}${query}`);
    return p.waitFor(`!!document.getElementById('start')&&!document.getElementById('start').disabled`, 30000);
  }
  async function start(touch = true) {
    await p.eval(`document.getElementById('start').scrollIntoView({block:'center'})`); await sleep(250);
    const c = await p.center('start');
    if (touch) { await p.touch('touchStart', [{...c, id: 30}]); await sleep(50); await p.touch('touchEnd', []); }
    else for (const type of ['mousePressed', 'mouseReleased']) await p.s('Input.dispatchMouseEvent', {type, x: c.x, y: c.y, button: 'left', clickCount: 1});
    return p.waitFor(`globalThis.__snDebug?.state==='playing'`, 20000);
  }
  // 1. Plain entry: release UI only, no debug handle.
  await open('');
  let u = await ui();
  check('RC entry: no prototype panel, no HUD switch, no debug handle, local-test label shown', !u.panel && !u.selector && u.debug === 'undefined' && u.env, JSON.stringify(u));
  check('RC entry: the new graphics (modelled captain and patrol vessel), as players get them', await newGraphics(p));
  // 2. Phone portrait, touch: Thumb Arc, ranked, zero boost, then a natural loss through the game's own rules.
  await open('?debug=1'); await sleep(600); await p.shot(join(dir, 'rc-390x844-lobby.png'));
  check('RC phone: lobby without prototype panels', !(await ui()).panel && !(await ui()).selector);
  await start(); await sleep(1500); u = await ui(); let r = await p.dbg(`({season3:run.season3,charges:run.boostCharges,state:d.state})`);
  check('RC phone: Thumb Arc on touch, ranked voyage, Season 3 rules with no stored boost', u.arc && u.rank === 'Ranked voyage' && r.charges === 0 && r.season3.mines && r.season3.storedBoost && r.season3.startBoostCharges === 0 && !/S3|practice|prototype/i.test(u.badge), JSON.stringify({u, r}));
  await p.shot(join(dir, 'rc-390x844-playing.png'));
  await p.key('keyDown', 'ArrowUp');
  const lostOk = await p.waitFor(`globalThis.__snDebug.state==='lost'||globalThis.__snDebug.state==='won'`, 300000, 100); await p.key('keyUp', 'ArrowUp');
  const end = await p.dbg(`({state:run.state,lastHit:run.lastHit,time:run.time,minesHit:run.minesHit})`);
  check('RC phone: a ranked voyage ends through the rules alone (forward, no steering)', lostOk && end.state === 'lost', JSON.stringify(end));
  await p.waitFor(`globalThis.__snDebug.defeat?.running`, 3000, 20); await sleep(2400); await p.shot(join(dir, 'rc-390x844-defeat-quote.png'));
  const a = await p.dbg('d.audio'); check('RC phone: the defeat line plays with its underwater ending on a ranked voyage', a.voices >= 1 && a.bubbleLoaded, JSON.stringify(a));
  await p.waitFor(`globalThis.__snDebug.defeat.revealed`, 8000, 20);
  const saved = await p.waitFor(`/Replay verified|leaderboard/i.test(document.getElementById('score-report')?.innerText||'')&&/#\\s?\\d|Rank/i.test(document.getElementById('score-report')?.innerText||'')`, 20000, 100);
  await sleep(1200); await p.shot(join(dir, 'rc-390x844-scorecard.png'));
  const local = await p.eval(`(async()=>{const {scoreRun}=await import('./scoring.js?v=21');return scoreRun(globalThis.__snDebug.run).total})()`);
  const board = await p.eval(`fetch('/api/leaderboard',{cache:'no-store'}).then(r=>r.json())`);
  const report = await p.eval(`(document.getElementById('score-report')?.innerText||'').replace(/\\s+/g,' ').slice(0,400)`);
  check('RC phone: the server re-sailed the replay and saved it on the Season 3 test board with the same score', saved && board.version === 'v22-1' && board.entries.some(e => e.score === local), `local ${local}; board ${JSON.stringify(board.entries.map(e => [e.score, e.status]))}; ${report}`);
  check('RC phone: defeat scorecard says Try again, the cause, and Season 3 rules', /Try again/.test(await p.eval(`document.getElementById('again').textContent`)) && /Season 3 rules/.test(await p.eval(`document.getElementById('score-report')?.innerText||''`)), report);
  // 3. Restart: a new ranked voyage straight away.
  await p.tap('again', 31); const again = await p.waitFor(`globalThis.__snDebug.state==='playing'`, 8000, 20); await sleep(1500); u = await ui();
  check('RC phone: Try again starts a new ranked voyage at once', again && u.rank === 'Ranked voyage' && (await p.dbg('run.boostCharges')) === 0, u.rank);
  // 4. The review shortcut and the variant switch do nothing without a review voyage.
  await open('?debug=1&defeat=1&charge=1'); await start(); await sleep(4200); r = await p.dbg(`({state:d.state,health:run.health,charges:run.boostCharges})`); u = await ui();
  check('RC: &defeat=1 and &charge=1 are ignored outside review voyages', r.state === 'playing' && r.health === 2 && r.charges === 0 && u.rank === 'Ranked voyage', JSON.stringify(r));
  // 5. Desktop with a mouse: Thumb Arc (unified HUD), ranked, no panels, key badges; landscape phone: Arc without key badges.
  await open('?debug=1', {w: 1280, h: 800, touch: false}); await start(false); await sleep(1500); u = await ui(); await p.shot(join(dir, 'rc-1280x800-playing.png'));
  check('RC desktop: Thumb Arc HUD with a mouse, ranked, no prototype badge', u.arc && u.rank === 'Ranked voyage' && !u.panel && !/S3|practice/i.test(u.badge), JSON.stringify(u));
  const badges = () => p.eval(`[...document.querySelectorAll('.arc-eq .arc-key')].map(k=>({text:k.textContent,shown:getComputedStyle(k).display!=='none'}))`);
  let b = await badges(); check('RC desktop: W and Space badges shown on the equipment buttons', b.length === 2 && b.every(x => x.shown) && b.map(x => x.text).join() === 'W,Space', JSON.stringify(b));
  await p.s('Emulation.setTouchEmulationEnabled', {enabled: true, maxTouchPoints: 5});
  await open('?debug=1', {w: 844, h: 390}); await start(); await sleep(1500); u = await ui(); await p.shot(join(dir, 'rc-844x390-playing.png'));
  check('RC phone landscape: Thumb Arc, ranked', u.arc && u.rank === 'Ranked voyage', JSON.stringify(u));
  b = await badges(); check('RC phone: no keyboard badges on a touch-only device', b.length === 2 && b.every(x => !x.shown), JSON.stringify(b));
  // 6. A review voyage still works on localhost, and stays practice.
  await open('?look=public&s3=D&hud=arc'); await start(); await sleep(1200); u = await ui();
  check('RC: a review voyage (?s3=D&hud=arc) keeps its panel and stays practice', u.panel && /Practice/.test(u.rank), JSON.stringify(u));
}

// Unified HUD, desktop keyboard: real key events through Chrome (no touch), on the release entry of the RC server.
// Physical codes, combined keys, held keys, the Hebrew layout (key text differs, code is the same), mouse clicks on the buttons.
// Charges are added through the debug handle, so these voyages are practice-quality evidence only (the server would refuse them).
async function keysTests(p) {
  const dir = join(OUT, 'keys'); await mkdir(dir, {recursive: true});
  const st = () => p.dbg(`({state:d.state,input:d.input(),left:run.interceptsLeft,charges:run.boostCharges,boosting:run.boostUntil>run.time,speed:run.speed,heading:run.heading,
    toast:document.getElementById('toast').textContent,arc:document.body.classList.contains('hud-arc'),pressedI:document.getElementById('arc-intercept').classList.contains('pressed'),
    lean:document.getElementById('joystick').classList.contains('arc-keys'),thumb:getComputedStyle(document.querySelector('#stick .arc-thumb')).transform})`);
  for (const [w, h] of [[1440, 900], [1280, 800]]) {
    await p.view(w, h, {dpr: 1}); await p.s('Emulation.setTouchEmulationEnabled', {enabled: false});
    await p.goto(`${RC}?debug=1`); await p.waitFor(`!!document.getElementById('start')&&!document.getElementById('start').disabled`, 30000); await sleep(800);
    await p.shot(join(dir, `desktop-${w}x${h}-lobby.png`));
    const c = await p.center('start'); for (const type of ['mousePressed', 'mouseReleased']) await p.s('Input.dispatchMouseEvent', {type, x: c.x, y: c.y, button: 'left', clickCount: 1});
    await p.waitFor(`globalThis.__snDebug?.state==='playing'`, 20000); await sleep(1200);
    check(`${w}x${h}: the new graphics, as players get them`, await newGraphics(p));
    let s = await st(); check(`${w}x${h}: Thumb Arc on a desktop, ranked voyage`, s.arc && s.state === 'playing', JSON.stringify(s));
    await p.shot(join(dir, `desktop-${w}x${h}-start.png`));
    // Accelerate while steering, then intercept: movement never drops.
    await p.key('keyDown', 'ArrowUp'); await p.key('keyDown', 'ArrowLeft'); await sleep(900);
    s = await st(); check(`${w}x${h}: ↑ + ← together: throttle and left steer; the joystick thumb leans up-left`, s.input.throttle > 0 && s.input.steer === -1 && s.lean && /matrix\(1, 0, 0, 1, -[\d.]+, -[\d.]+\)/.test(s.thumb), JSON.stringify({input: s.input, thumb: s.thumb}));
    await p.dbg(`(document.getElementById('toast').textContent='',true)`); await p.key('keyDown', 'w'); await sleep(40);
    s = await st(); check(`${w}x${h}: W while accelerating and turning: an intercept attempt, button flash, throttle and steering kept`,
      (/No eligible drone|No intercepts/.test(s.toast) || s.left < 1) && s.pressedI && s.input.throttle > 0 && s.input.steer === -1, JSON.stringify(s));
    await p.shot(join(dir, `desktop-${w}x${h}-intercept-key.png`));
    await p.dbg(`(document.getElementById('toast').textContent='',true)`);
    for (let i = 0; i < 5; i++) { await p.key('keyDown', 'w', 'KeyW', {autoRepeat: true}); await sleep(30); }
    s = await st(); check(`${w}x${h}: held W (auto-repeat) acts once`, s.toast === '', s.toast); await p.key('keyUp', 'w');
    // Hebrew layout: the W key types ׳ (geresh); the physical code is still KeyW.
    await p.dbg(`(document.getElementById('toast').textContent='',true)`); await p.key('keyDown', '\u05f3', 'KeyW'); await sleep(40); await p.key('keyUp', '\u05f3', 'KeyW');
    s = await st(); check(`${w}x${h}: Hebrew layout: the W key intercepts`, /No eligible drone|No intercepts/.test(s.toast) || s.left < 1, s.toast);
    // Boost during a turn, Space held: one charge, steering kept.
    await p.dbg('(run.boostCharges=2,true)'); await p.key('keyUp', 'ArrowLeft'); await p.key('keyDown', 'ArrowRight'); await sleep(300);
    await p.key('keyDown', ' '); for (let i = 0; i < 4; i++) { await sleep(40); await p.key('keyDown', ' ', 'Space', {autoRepeat: true}); } await sleep(150);
    s = await st(); check(`${w}x${h}: Space during a right turn: boost on, one charge used, throttle and steering kept`, s.boosting && s.charges === 1 && s.input.throttle > 0 && s.input.steer === 1, JSON.stringify(s));
    await p.shot(join(dir, `desktop-${w}x${h}-boost-turn.png`));
    await p.key('keyUp', ' ');
    // Legacy keys do nothing; ↓ slows or reverses.
    await p.dbg('(run.boostUntil=run.time,true)');
    for (const k of ['a', 'd', 's', 'q', 'f', 'e']) await p.key('keyDown', k); await sleep(200);
    s = await st(); check(`${w}x${h}: legacy A/S/D/Q/F/E keys do nothing`, s.charges === 1 && !s.boosting && s.input.steer === 1 && s.input.throttle > 0, JSON.stringify(s));
    for (const k of ['a', 'd', 's', 'q', 'f', 'e', 'ArrowRight', 'ArrowUp']) await p.key('keyUp', k);
    await p.key('keyDown', 'ArrowDown'); await sleep(500); s = await st(); check(`${w}x${h}: ↓ slows down or reverses`, s.input.throttle < 0 && s.input.steer === 0, JSON.stringify(s.input)); await p.key('keyUp', 'ArrowDown');
    // Mouse click on the boost button still works.
    const bb = await p.center('arc-boost'); await p.dbg('(run.boostUntil=run.time,true)');
    for (const type of ['mousePressed', 'mouseReleased']) await p.s('Input.dispatchMouseEvent', {type, x: bb.x, y: bb.y, button: 'left', clickCount: 1});
    await sleep(150); s = await st(); check(`${w}x${h}: a mouse click on Boost works`, s.boosting && s.charges === 0, JSON.stringify(s));
    const size = await p.eval(`(()=>{const r=id=>{const b=document.getElementById(id).getBoundingClientRect();return [Math.round(b.width),Math.round(innerWidth-b.right),Math.round(innerHeight-b.bottom),Math.round(b.left)]};return {intercept:r('arc-intercept'),joystick:r('joystick')}})()`);
    check(`${w}x${h}: desktop layout scaled 1.2× and off the edges`, size.intercept[0] === 70 && size.joystick[0] === 144 && size.joystick[1] >= 20, JSON.stringify(size));
    await p.dbg(`(run.invulnerable=0,true)`);
  }
  // Phone, touch: the approved layout is unchanged and shows no key hints.
  await p.view(390, 844, {dpr: 2}); await p.goto(`${RC}?debug=1`); await p.waitFor(`!!document.getElementById('start')&&!document.getElementById('start').disabled`, 30000); await sleep(800);
  await p.eval(`document.getElementById('start').click()`); await p.waitFor(`globalThis.__snDebug?.state==='playing'`, 20000); await sleep(1500);
  const phone = await p.eval(`(()=>{const b=document.getElementById('arc-intercept').getBoundingClientRect(),j=document.getElementById('joystick').getBoundingClientRect();
    return {intercept:[Math.round(b.width),Math.round(b.left),Math.round(innerHeight-b.bottom)],joystick:Math.round(j.width),keys:[...document.querySelectorAll('.arc-key')].filter(k=>getComputedStyle(k).display!=='none').length,
    hint:getComputedStyle(document.querySelector('#arc-hints .arc-on-keys')).display}})()`);
  check('Phone 390x844: approved sizes and positions unchanged, no key badges or key hints', phone.intercept[0] === 58 && phone.intercept[1] === 24 && phone.joystick === 120 && phone.keys === 0 && phone.hint === 'none', JSON.stringify(phone));
  await p.shot(join(dir, 'phone-390x844-playing.png'));
  await p.view(844, 390, {dpr: 2}); await sleep(800); await p.shot(join(dir, 'phone-844x390-playing.png'));
}

// A hosted build (SN_LIVE_URL): the page a visitor gets, with no debug handle. Starts a voyage and leaves it unfinished,
// so no score is ever saved; on production this opens ranked tickets, which expire by themselves.
async function liveTests(p) {
  const url = process.env.SN_LIVE_URL, rank = process.env.SN_LIVE_RANK || 'Ranked voyage', dir = join(OUT, 'live'), errors = []; await mkdir(dir, {recursive: true});
  await p.s('Log.enable');
  p.on(m => {
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text);
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push(`${m.params.entry.text} ${m.params.entry.url || ''}`);
  });
  for (const [name, w, h, touch] of [['desktop', 1440, 900, false], ['phone', 390, 844, true]]) {
    await p.view(w, h, {dpr: touch ? 2 : 1}); await p.s('Emulation.setTouchEmulationEnabled', {enabled: touch, ...(touch ? {maxTouchPoints: 5} : {})});
    await p.goto(url); await p.waitFor(`!!document.getElementById('start')&&!document.getElementById('start').disabled`, 40000);
    check(`${name}: the new graphics load`, await newGraphics(p)); await sleep(1500); await p.shot(join(dir, `${name}-lobby.png`));
    const c = await p.eval(`(()=>{const b=document.getElementById('start');b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);
    if (touch) { await p.touch('touchStart', [{...c, id: 60}]); await sleep(50); await p.touch('touchEnd', []); }
    else for (const type of ['mousePressed', 'mouseReleased']) await p.s('Input.dispatchMouseEvent', {type, x: c.x, y: c.y, button: 'left', clickCount: 1});
    await p.waitFor(`document.body.classList.contains('arc-playing')`, 20000); await sleep(1500);
    if (await p.eval(`document.body.classList.contains('filming')`)) await p.key('keyDown', 'Escape').then(() => p.key('keyUp', 'Escape'));
    await p.waitFor(`!document.body.classList.contains('filming')`, 15000); await sleep(1200);
    await p.key('keyDown', 'ArrowUp'); await sleep(2500);
    const u = await p.eval(`({arc:document.body.classList.contains('hud-arc'),rank:document.getElementById('rank-mode').textContent,knots:+document.querySelector('.arc-speed strong').textContent,
      badges:[...document.querySelectorAll('.arc-key')].filter(k=>getComputedStyle(k).display!=='none').length,panel:!!document.getElementById('s3-panel'),debug:typeof globalThis.__snDebug})`);
    await p.shot(join(dir, `${name}-sailing.png`)); await p.key('keyUp', 'ArrowUp');
    check(`${name}: new HUD, sailing, "${rank}", no review tools`, u.arc && u.knots > 0 && u.rank.includes(rank) && u.badges === (touch ? 0 : 2) && !u.panel && u.debug === 'undefined', JSON.stringify(u));
  }
  const real = errors.filter(e => !(process.env.SN_LIVE_RANK && /\/api\//.test(e)));
  check('no page errors', real.length === 0, real.slice(0, 3).join(' | '));
}

// Frame times through both endings, by half second: a stall here moves the spoken line.
async function framesTests(p) {
  for (const [name, [w, h, touch]] of Object.entries(CINE_SIZES).filter(([n]) => !process.env.SN_SIZE || n === process.env.SN_SIZE)) {
    await p.view(w, h, {dpr: touch ? 2 : 1}); if (!touch) await p.s('Emulation.setTouchEmulationEnabled', {enabled: false});
    await p.start('look=public&s3=D&hud=arc&intro=off&defeat=1');
    await p.eval(`(()=>{const f=window.__f=[];let l=performance.now();const s=n=>{const d=globalThis.__snDebug;f.push([d.state,+(d.defeat?.t||0).toFixed(3),+(n-l).toFixed(1)]);l=n;requestAnimationFrame(s)};requestAnimationFrame(s)})()`);
    await p.key('keyDown', 'ArrowUp'); await p.waitFor(`globalThis.__snDebug.state==='lost'`, 30000, 20); await p.key('keyUp', 'ArrowUp'); await p.waitFor(`globalThis.__snDebug.defeat.revealed`, 12000, 100);
    const ev = await p.dbg('d.defeat.events'), say = n => ev.find(e => e[0] === n)?.[1]; console.log(`${name}: no screenshots: line at ${say('quote') ?? say('quote-silent')} s, scorecard at ${say('played')} s`);
    if (process.env.SN_SHOT) { await p.eval(`document.getElementById('again').click()`); await p.waitFor(`globalThis.__snDebug.state==='playing'`, 8000, 10); await p.key('keyDown', 'ArrowUp'); await p.waitFor(`globalThis.__snDebug.state==='lost'`, 30000, 10); await p.key('keyUp', 'ArrowUp');
      await p.waitFor(`(globalThis.__snDebug.defeat?.t||0)>=1.8`, 8000, 5); const a = Date.now(); await p.shot(join(OUT, 'x-frames.png')); const took = Date.now() - a; await p.waitFor(`globalThis.__snDebug.defeat.t>2.4`, 5000, 10); const q = (await p.dbg('d.defeat.events')).find(e => e[0] === 'quote')?.[1]; console.log(`${name}: a screenshot at 1.8 s took ${took} ms: line at ${q} s`); }
    const f = await p.eval('window.__f'), lost = f.filter(x => x[0] === 'lost'), sail = f.filter(x => x[0] === 'playing').slice(20).map(x => x[2]).sort((a, b) => a - b), rows = {};
    for (const [, t, ms] of lost) (rows[Math.floor(t * 2) / 2] ??= []).push(ms);
    console.log(`${name}: sailing median ${sail[sail.length >> 1]} ms, worst ${sail.at(-1)} | defeat: ${Object.entries(rows).sort((a, b) => a[0] - b[0]).map(([t, v]) => `${t}s ${v.length}f worst ${Math.max(...v)}`).join(' · ')} | stalls over 60 ms: ${JSON.stringify(lost.filter(x => x[2] > 60).map(x => x.slice(1)))}`);
  }
}

// What one visit downloads, first and returning, phone and desktop (release entry; localhost serves uncompressed files).
async function weightTests(p) {
  await p.s('Network.enable'); let got = []; const by = new Map(); p.on(m => { if (m.method === 'Network.responseReceived') by.set(m.params.requestId, m.params.response.url); if (m.method === 'Network.loadingFinished' && by.has(m.params.requestId)) got.push([by.get(m.params.requestId), m.params.encodedDataLength]); });
  for (const [name, w, h, touch] of [['phone', 390, 844, true], ['desktop', 1440, 900, false]]) {
    await p.view(w, h, {dpr: touch ? 2 : 1}); await p.s('Emulation.setTouchEmulationEnabled', {enabled: touch, ...(touch ? {maxTouchPoints: 5} : {})}); await p.s('Network.clearBrowserCache'); got = [];
    await p.goto(`${RC}?debug=1&intro=off`); await p.waitFor(`!!document.getElementById('start')&&!document.getElementById('start').disabled`, 30000); await sleep(1500); const lobby = got.length, api0 = got.filter(x => /\/api\//.test(x[0])).length;
    await p.eval(`document.getElementById('start').click()`); await p.waitFor(`globalThis.__snDebug.state==='playing'`, 20000); await sleep(3000); const sum = r => got.filter(x => r.test(x[0])).reduce((a, x) => a + x[1], 0) / 1e6;
    console.log(`${name}: ${got.length} files (${lobby} before Start), ${sum(/./).toFixed(1)} MB: models ${sum(/\.glb/).toFixed(1)}, code ${sum(/\.js|\.css|\.html|\/\?/).toFixed(1)}, audio ${sum(/\.mp3|\.wav/).toFixed(1)}; ranking calls in the lobby ${api0}, by the start of the voyage ${got.filter(x => /\/api\//.test(x[0])).length}`);
  }
}

// "Reduce motion" in the system settings: the defeat keeps the earlier wide view, and still reaches the scorecard.
async function calmTests(p) {
  await p.view(390, 844, {dpr: 1}); await p.s('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-motion', value: 'reduce'}]});
  await p.start('look=public&s3=D&hud=arc&intro=off&defeat=1'); await p.key('keyDown', 'ArrowUp'); await p.waitFor(`globalThis.__snDebug.state==='lost'`, 30000, 10); await p.key('keyUp', 'ArrowUp'); const seen = [];
  for (const t of [1, 2.5, 4]) { await p.waitFor(`(globalThis.__snDebug.defeat?.t||0)>=${t}`, 8000, 5); seen.push((await p.dbg('d.view')).distance); }
  check('Reduced motion: no close move in the defeat', seen.every(d => d > 11), seen.join(', ')); check('Reduced motion: the scorecard follows', await p.waitFor(`globalThis.__snDebug.defeat.revealed`, 8000, 20));
}

// Measured framing of both endings (review voyages; localhost debug handle): where his head is, how big he is, the waterline, both hands, and the reset.
async function endingTests(p) {
  const V = () => p.dbg('d.view'), size = v => (v.head[1] - v.feet[1]) / 2;
  for (const [name, [w, h, touch]] of Object.entries(CINE_SIZES)) {
    await p.view(w, h, {dpr: touch ? 2 : 1}); if (!touch) await p.s('Emulation.setTouchEmulationEnabled', {enabled: false});
    await p.start('look=public&s3=D&hud=arc&intro=off&defeat=1'); await p.eval(`(async()=>{window.__s2=await import('./logic.js?v=21');return true})()`); const before = await V();
    await p.key('keyDown', 'ArrowUp'); await p.waitFor(`globalThis.__snDebug.state==='lost'`, 30000, 10); await p.key('keyUp', 'ArrowUp'); const hit = await V();
    const seen = []; for (const t of [2.05, 2.5, 3, 3.5, 3.9, 4.3]) { await p.waitFor(`(globalThis.__snDebug.defeat?.t||0)>=${t}`, 8000, 5); seen.push({t, ...await V()}); }
    check(`${name}: defeat: impact on the gameplay camera, then close for the whole line`, hit.distance > 12 && seen.every(v => v.distance < 8), `impact ${hit.distance}, line ${seen.map(v => v.distance)}`);
    check(`${name}: defeat: face in the picture, above the subtitle, and above water through the line`, seen.every(v => Math.abs(v.head[0]) < .45 && v.head[1] > -.1 && v.head[1] < .8 && v.headAboveSea > 0) && size(seen[1]) > .3, seen.map(v => `${v.t}: ${v.head} sea ${v.headAboveSea}`).join('; '));
    check(`${name}: defeat: lens stays above the water; both hands closed`, seen.every(v => v.lensAboveSea > .8) && seen.slice(1).every(v => v.curl.every(c => c > 1.2)), `lens ${seen.map(v => v.lensAboveSea)}`);
    await p.waitFor(`globalThis.__snDebug.defeat.revealed`, 5000, 10); await sleep(900); const end = await V(); check(`${name}: defeat: back on the wide view of the empty water`, end.distance > 14 && end.fov > 50, `distance ${end.distance}, lens ${end.fov}`);
    await p.eval(`document.getElementById('again').click()`); await p.waitFor(`globalThis.__snDebug.state==='playing'`, 8000, 10); await sleep(250); let v = await V();
    check(`${name}: restart after a defeat: hands open, gameplay lens and camera`, v.fist === 0 && v.curl.every(c => c < 1e-3) && v.fov === before.fov && Math.abs(v.distance - before.distance) < 3, JSON.stringify(v));
    await p.start('look=public&s3=D&hud=arc&intro=off'); await p.eval(`(async()=>{window.__s2=await import('./logic.js?v=21');return true})()`);
    await p.dbg(`(run.missiles=[],run.exposure=0,run.health=2,run.invulnerable=60,run.z=-__s2.COURSE_LENGTH+2.5,run.x=__s2.DOCK.x,run.heading=0,run.speed=1,true)`);
    await p.waitFor(`globalThis.__snDebug.state==='won'`, 20000, 10); await sleep(1800); const dance = []; for (let i = 0; i < 14; i++) { dance.push(await V()); await sleep(200); }
    const card = await p.eval(`(()=>{const r=document.querySelector('#result .result.panel').getBoundingClientRect();return r.height?{x:r.left/innerWidth*2-1,y:1-r.top/innerHeight*2}:null})()`);
    check(`${name}: victory: close, whole figure in the picture, both hands closed throughout`, dance.every(d => d.distance < 9 && size(d) > .3 && d.head[1] < .85 && d.feet[1] > -1 && Math.abs(d.head[0]) < .8 && d.curl.every(c => c > 1.4)), `size ${size(dance[0]).toFixed(2)}, curl ${Math.min(...dance.flatMap(d => d.curl))}`);
    check(`${name}: victory: clear of the score card`, card && dance.slice(-3).every(d => w < h ? d.feet[1] > card.y : Math.max(d.head[0], d.feet[0]) + .3 * h / w < card.x + .12), JSON.stringify({card, head: dance.at(-1).head, feet: dance.at(-1).feet}));
    await p.tap('sn-skip', 11); await sleep(700); await p.eval(`document.getElementById('again').click()`); await p.waitFor(`globalThis.__snDebug.state==='playing'`, 8000, 10); await sleep(250); v = await V();
    check(`${name}: restart after a victory: hands open, gameplay lens and camera`, v.fist === 0 && v.curl.every(c => c < 1e-3) && v.fov === before.fov, JSON.stringify(v));
  }
}

// A whole ranked voyage with real key presses: the project's own test pilot reads the run and a keyboard sails it, until one is won.
// Nothing in the run is changed, so the server re-sails exactly what was played. Then the board, restart, and the archives.
async function winTests(p) {
  const {planner, unpack, PACK} = await import('./key-pilot.mjs'), dir = join(OUT, 'win'); await mkdir(dir, {recursive: true});
  await p.view(1280, 800); await p.s('Emulation.setTouchEmulationEnabled', {enabled: false}); await p.goto(`${RC}?debug=1&intro=off`); await p.waitFor(`!!document.getElementById('start')&&!document.getElementById('start').disabled`, 30000);
  await p.eval(`document.getElementById('captain-name-field').value='Captain Autopilot';document.getElementById('start').click()`);
  const held = new Set(), hold = async (key, on) => { if (on === held.has(key)) return; on ? held.add(key) : held.delete(key); await p.key(on ? 'keyDown' : 'keyUp', key); }, press = async key => { await p.key('keyDown', key); await p.key('keyUp', key); };
  let end = null, tries = 0, paused = false;
  for (; tries < 4 && end?.state !== 'won'; tries++) {
    if (!await p.waitFor(`globalThis.__snDebug.state==='playing'`, 20000, 20)) { check(`Voyage ${tries + 1} starts`, false, await p.dbg('d.state')); return; } const plan = planner(), stop = Date.now() + 240000; end = null;
    while (Date.now() < stop) {
      const r = await p.eval(`(()=>{const d=globalThis.__snDebug;return {state:d.state,run:JSON.stringify(d.run,${PACK})}})()`), run = unpack(r.run);
      if (r.state === 'won' || r.state === 'lost') { end = {state: r.state, health: run.health, time: run.time, collected: run.supportCollected, boosts: run.boostsUsed, mines: run.minesHit, intercepted: run.intercepted.length, name: run.playerName}; break; }
      if (r.state !== 'playing' && r.state !== 'docking') { await sleep(50); continue; }
      const c = plan(run); await hold('ArrowUp', c.throttle > 0); await hold('ArrowDown', c.throttle < 0); await hold('ArrowLeft', c.steer < 0); await hold('ArrowRight', c.steer > 0);
      if (c.intercept) await press('w'); if (c.boost) await press(' ');
      if (!paused && run.time > 20) { // background and back, once, in the middle of a ranked voyage
        paused = true; for (const k of [...held]) await hold(k, false); await p.eval(`dispatchEvent(new Event('blur'))`); await sleep(300); const a = await p.dbg('({s:d.state,t:run.time})'); await sleep(900); const b = await p.dbg('({s:d.state,t:run.time})');
        check('Backgrounded in a ranked voyage: paused, the clock stands still', a.s === 'paused' && b.s === 'paused' && a.t === b.t, JSON.stringify([a, b])); await p.eval(`document.getElementById('resume').click()`); await sleep(150); check('and it resumes', (await p.dbg('d.state')) === 'playing');
      }
      await sleep(12);
    }
    for (const k of [...held]) await hold(k, false); console.log(`voyage ${tries + 1}: ${JSON.stringify(end)}`);
    if (!end) { check(`Voyage ${tries + 1} ends within four minutes`, false); return; } if (end.state === 'won') break;
    await p.waitFor(`/Replay verified/i.test(document.getElementById('score-report')?.innerText||'')&&!document.getElementById('again').disabled`, 15000, 100); check(`Lost ranked voyage ${tries + 1}: verified and saved by the server`, /Replay verified/i.test(await p.eval(`document.getElementById('score-report').innerText`))); await sleep(1500); await p.eval(`document.getElementById('again').click()`); await p.waitFor(`globalThis.__snDebug.state!=='lost'`, 8000, 20);
  }
  check('A full voyage sailed with the keyboard reaches the dock', end?.state === 'won', JSON.stringify(end)); if (end?.state !== 'won') return;
  check('Pickups, boost and interception were used on the way', end.collected > 0 && end.boosts > 0 && end.intercepted > 0, JSON.stringify(end));
  await sleep(2500); await p.shot(join(dir, 'dance.png')); await p.waitFor(`!document.body.classList.contains('celebrating-score')&&!document.getElementById('result').classList.contains('hidden')&&!document.getElementById('again').disabled`, 45000, 100); await sleep(2500); await p.shot(join(dir, 'result.png'));
  const report = await p.eval(`document.getElementById('score-report').innerText`), total = +(report.replace(/,/g, '').match(/(\d+)\s*PTS/) || [])[1], board = await p.eval(`fetch('/api/leaderboard').then(r=>r.json())`), own = board.entries.find(e => e.score === total && e.name === 'Captain Autopilot');
  const local = await p.eval(`import('./scoring.js?v=21').then(m=>m.scoreRun(globalThis.__snDebug.run).total)`);
  check('Victory: replay verified, and page, scoring module and leaderboard agree on the score', /Replay verified/i.test(report) && own?.status === 'won' && local === total, JSON.stringify({total, local, rank: own?.rank, board: board.version}));
  await p.goto(`${RC}leaderboard.html`); await sleep(900); const page = await p.eval(`document.body.innerText`); check('Leaderboard page lists the voyage', page.includes('Captain Autopilot') && page.includes(total.toLocaleString('en-US')));
  for (const [q, title] of [['v21', 'Season 2'], ['v20', 'Season 1']]) { await p.goto(`${RC}leaderboard.html?season=${q}`); await sleep(700); const x = await p.eval(`document.body.innerText`); check(`${title} archive opens and does not list it`, new RegExp(`${title} · archive`).test(x) && !x.includes('Captain Autopilot')); }
  await p.goto(RC); await p.waitFor(`!document.getElementById('start').disabled`, 30000); await p.eval(`document.getElementById('entry-board-open').click()`); await sleep(900); await p.shot(join(dir, 'returning-board.png')); check('Returning visit: the lobby leaderboard shows the saved voyage', (await p.eval(`document.getElementById('entry-board').innerText`)).includes(`${total.toLocaleString('en-US')} points`));
}

// Saving when things go wrong: no connection at the end, retry, reload, the same voyage sent twice, no server at the start; and mute.
async function saveTests(p) {
  await p.s('Network.enable'); const net = offline => p.s('Network.emulateNetworkConditions', {offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1}), report = () => p.eval(`document.getElementById('score-report')?.innerText||''`), count = () => p.eval(`fetch('/api/leaderboard').then(r=>r.json()).then(b=>b.entries.filter(e=>e.name===${JSON.stringify(ME)}).length)`);
  const ME = `Captain Retry ${Math.floor(Math.random() * 1e4)}`; let sent = null; p.on(m => { if (m.method === 'Network.requestWillBeSent' && /submit$/.test(m.params.request.url) && m.params.request.postData) sent = {url: m.params.request.url, body: m.params.request.postData}; });
  const open = async () => { await p.goto(`${RC}?debug=1&intro=off`); await p.waitFor(`!!document.getElementById('start')&&!document.getElementById('start').disabled`, 30000); }, sail = async () => { await p.waitFor(`globalThis.__snDebug.state==='playing'`, 20000, 20); await p.key('keyDown', 'ArrowUp'); await p.waitFor(`globalThis.__snDebug.state==='lost'`, 120000, 50); await p.key('keyUp', 'ArrowUp'); };
  await p.view(390, 844, {dpr: 1}); await open(); await p.eval(`document.getElementById('captain-name-field').value=${JSON.stringify(ME)};document.getElementById('start').click()`); await p.waitFor(`globalThis.__snDebug.state==='playing'`, 20000, 20);
  await p.eval(`document.getElementById('audio').click()`); await p.key('keyDown', 'ArrowUp'); await sleep(1500); await net(true); await p.waitFor(`globalThis.__snDebug.state==='lost'`, 120000, 50); await p.key('keyUp', 'ArrowUp');
  await p.waitFor(`globalThis.__snDebug.defeat?.revealed`, 12000, 50); check('Muted: the defeat plays without a voice', (await p.dbg('d.audio.voices')) === 0);
  await p.waitFor(`!!document.querySelector('.rank-retry')`, 15000, 100); let text = await report(); check('No connection at the end: the page says it is not saved yet and offers a retry', /not saved|retry/i.test(text) && !/Replay verified/i.test(text));
  await net(false); check('and nothing reached the board', (await count()) === 0); await p.eval(`document.querySelector('.rank-retry').click()`); await p.waitFor(`/Replay verified/i.test(document.getElementById('score-report').innerText)`, 15000, 50); check('Retry saves it, once', /Replay verified/i.test(await report()) && (await count()) === 1);
  const again = await p.eval(`fetch(${JSON.stringify(sent.url)},{method:'POST',headers:{'content-type':'application/json'},body:${JSON.stringify(sent.body)}}).then(r=>r.status)`), body = JSON.parse(sent.body); body.name = 'Someone Else';
  const forged = await p.eval(`fetch(${JSON.stringify(sent.url)},{method:'POST',headers:{'content-type':'application/json'},body:${JSON.stringify(JSON.stringify(body))}}).then(r=>r.status)`); check('The same voyage sent twice stays one entry; a changed copy is refused', again === 200 && forged === 409 && (await count()) === 1, `${again}, ${forged}`);
  await p.eval(`document.getElementById('again').click()`); await p.waitFor(`globalThis.__snDebug.state==='playing'`, 20000, 20); await p.key('keyDown', 'ArrowUp'); await sleep(1200); await net(true); await p.waitFor(`globalThis.__snDebug.state==='lost'`, 120000, 50); await p.key('keyUp', 'ArrowUp'); await p.waitFor(`!!document.querySelector('.rank-retry')`, 20000, 100);
  await net(false); await open(); await sleep(2500); check('Closed before saving: the next visit sends it by itself', (await count()) === 2, `${await count()}`);
  await p.s('Network.setBlockedURLs', {urls: ['*/api/runs*']}); await open(); await p.eval(`document.getElementById('start').click()`); await sail(); await p.waitFor(`globalThis.__snDebug.defeat?.revealed`, 12000, 50); await sleep(500);
  check('No ranking service at the start: a practice voyage, said plainly, nothing saved', /Practice/.test(await p.eval(`document.getElementById('rank-mode').textContent`)) && /practice/i.test(await report()) && (await count()) === 2); await p.s('Network.setBlockedURLs', {urls: []});
}

// The entry screen (M8) on the release entry: hierarchy, one-tap start, first and returning visits, help, leaderboard, small screens.
async function entryTests(p) {
  const dir = join(OUT, 'entry'); await mkdir(dir, {recursive: true});
  const load = async (w, h, touch) => { await p.view(w, h, {dpr: touch ? 2 : 1}); await p.s('Emulation.setTouchEmulationEnabled', {enabled: touch, ...(touch ? {maxTouchPoints: 5} : {})});
    await p.s('Emulation.setEmulatedMedia', {features: [{name: 'pointer', value: touch ? 'coarse' : 'fine'}, {name: 'hover', value: touch ? 'none' : 'hover'}]});
    await p.goto(`${RC}?debug=1`); await p.waitFor(`!!document.getElementById('start')&&!document.getElementById('start').disabled`, 30000); await sleep(900); };
  const look = () => p.eval(`(()=>{const seen=e=>{if(!e)return false;const r=e.getBoundingClientRect(),c=getComputedStyle(e);return r.width>0&&r.height>0&&c.visibility!=='hidden'&&c.display!=='none'};
    const q=s=>document.querySelector(s),r=e=>{const b=e.getBoundingClientRect();return {t:Math.round(b.top),b:Math.round(b.bottom),l:Math.round(b.left),r:Math.round(b.right),h:Math.round(b.height)}},small=[...document.querySelectorAll('#overlay button,#overlay input')].filter(seen).filter(e=>e.getBoundingClientRect().height<44).map(e=>e.id||e.textContent);
    return {vh:innerHeight,vw:innerWidth,wide:q('#overlay').scrollWidth,title:r(q('.entry-title h1')),start:r(q('#start')),secondary:r(q('#entry-how')),name:q('#captain-name-field').value,nameBox:r(q('#captain-name-field')),tip:seen(q('#entry-tip')),tipText:[...document.querySelectorAll('#entry-tip span')].filter(seen).map(e=>e.innerText).join(),
      how:q('#intro-how').open,board:seen(q('#entry-board')),hud:['hud','arc-bar','arc-equip','joystick','controls'].filter(i=>seen(document.getElementById(i))),small,note:q('#captain-name-note').innerText}})()`);
  const click = async (id, touch) => { await p.eval(`document.getElementById(${JSON.stringify(id)}).scrollIntoView({block:'nearest',behavior:'instant'})`); await sleep(60); const c = await p.center(id); if (touch) { await p.touch('touchStart', [{...c, id: 70}]); await sleep(50); await p.touch('touchEnd', []); } else for (const type of ['mousePressed', 'mouseReleased']) await p.s('Input.dispatchMouseEvent', {type, x: c.x, y: c.y, button: 'left', clickCount: 1}); await sleep(450); };
  for (const [w, h, touch] of [[390, 844, true], [320, 568, true], [844, 390, true], [768, 1024, true], [1440, 900, false], [1280, 720, false]]) {
    const key = `${w}x${h}`; await p.goto(RC); await p.eval(`localStorage.clear()`); await load(w, h, touch); let u = await look(); await p.shot(join(dir, `${key}-first.png`));
    check(`${key}: title, name, Start and both links fit without scrolling`, u.title.t >= 0 && u.secondary.b <= u.vh && u.start.b <= u.vh && u.start.h >= 48 && u.wide <= u.vw, JSON.stringify({title: u.title, start: u.start, secondary: u.secondary, wide: u.wide}));
    check(`${key}: first visit: default name, one short tip for this device, disclosure, no voyage controls behind`, u.name === 'Captain Tremendous' && u.tip && (touch ? /joystick/ : /↑/).test(u.tipText) && /public/.test(u.note) && !u.hud.length && !u.board && !u.how, JSON.stringify({name: u.name, tip: u.tipText, hud: u.hud}));
    check(`${key}: every control is at least 44 px tall`, !u.small.length, u.small.join(', '));
    await click('entry-how', touch); u = await look(); await p.shot(join(dir, `${key}-how.png`)); const wording = await p.eval(`[...document.querySelectorAll('.entry-steps span')].filter(e=>e.offsetWidth).map(e=>e.innerText).join(' ')`);
    check(`${key}: How to play opens in place, for this device only`, u.how && (touch ? /joystick/.test(wording) && !/Press/.test(wording) : /Press W/.test(wording) && !/Tap/.test(wording)), wording.slice(0, 80)); await click('entry-how', touch);
    await click('entry-board-open', touch); await p.waitFor(`!/Loading/.test(document.querySelector('#entry-board [data-board-rows]').textContent)`, 5000); u = await look(); await p.shot(join(dir, `${key}-board.png`));
    check(`${key}: Leaderboard opens and loads on request`, u.board && !/Loading|unavailable/.test(await p.eval(`document.getElementById('entry-board').innerText`))); await p.eval(`document.getElementById('entry-board').scrollTop=0`); await click('entry-board-close', touch);
    check(`${key}: and closes again`, !(await look()).board);
  }
  // A returning captain: the name is kept, the tip is gone, one press starts a ranked voyage.
  await load(390, 844, true); await p.eval(`(()=>{const n=document.getElementById('captain-name-field');n.focus();n.value='  Captain <b>Wave</b>  ';n.dispatchEvent(new Event('input'))})()`); await click('start', true);
  if (await p.waitFor(`document.body.classList.contains('filming')`, 6000)) { await sleep(700); await p.key('keyDown', 'Escape'); await p.key('keyUp', 'Escape'); }
  await p.waitFor(`globalThis.__snDebug.state==='playing'`, 12000); await sleep(500);
  const kept = await p.eval(`({saved:localStorage.getItem('strait-captain-name-v1'),rank:document.getElementById('rank-mode').textContent,entry:document.body.classList.contains('entry-open'),bar:getComputedStyle(document.getElementById('arc-bar')).visibility})`);
  check('Start: name cleaned and saved, ranked voyage, entry screen gone, controls back', kept.saved === 'Captain bWaveb' && kept.rank === 'Ranked voyage' && !kept.entry && kept.bar === 'visible', JSON.stringify(kept));
  await p.eval(`document.getElementById('help').click()`); await sleep(400); let help = await look(); await p.shot(join(dir, '390x844-help-in-voyage.png'));
  check('Help during a voyage: instructions and Back to sea only', help.how && !help.board && /Back to sea/.test(await p.eval(`document.getElementById('start').textContent`)) && await p.eval(`getComputedStyle(document.querySelector('.entry-title')).display==='none'&&document.getElementById('captain-name-row').classList.contains('hidden')`));
  await click('start', true); check('Back to sea resumes the same voyage', await p.eval(`globalThis.__snDebug.state==='playing'&&globalThis.__snDebug.run.time>0`));
  await load(390, 844, true); const back = await look(); await p.shot(join(dir, '390x844-returning.png')); check('Returning visit: saved name, no tip', back.name === 'Captain bWaveb' && !back.tip, JSON.stringify({name: back.name, tip: back.tip}));
}

// Frames of both endings at three sizes, for before/after comparison (SN_URL picks the build; SN_SIZE one size).
export const CINE_SIZES = {portrait: [390, 844, true], landscape: [844, 390, true], desktop: [1440, 900, false]};
async function cineShots(p) {
  const dir = join(OUT, 'cine'); await mkdir(dir, {recursive: true});
  for (const [name, [w, h, touch]] of Object.entries(CINE_SIZES)) {
    if (process.env.SN_SIZE && process.env.SN_SIZE !== name) continue;
    const open = async query => {
      await p.view(w, h, {dpr: touch ? 2 : 1}); if (!touch) await p.s('Emulation.setTouchEmulationEnabled', {enabled: false});
      await p.start(query); await p.eval(`(async()=>{window.__s2=await import('./logic.js?v=21');return true})()`);
    };
    await open('look=public&s3=D&hud=arc&intro=off&defeat=1'); await p.key('keyDown', 'ArrowUp');
    await p.waitFor(`globalThis.__snDebug.state==='lost'`, 30000, 10); await p.key('keyUp', 'ArrowUp');
    for (const t of [.25, 1, 1.7, 2.3, 2.9, 3.5, 4.1, 4.5, 4.95]) { await p.waitFor(`(globalThis.__snDebug.defeat?.t||0)>=${t}`, 8000, 8); await p.shot(join(dir, `defeat-${name}-${t.toFixed(2)}.png`)); }
    await open('look=public&s3=D&hud=arc&intro=off');
    await p.dbg(`(run.missiles=[],run.exposure=0,run.health=2,run.invulnerable=60,run.z=-__s2.COURSE_LENGTH+2.5,run.x=__s2.DOCK.x,run.heading=0,run.speed=1,true)`);
    await p.waitFor(`globalThis.__snDebug.state==='won'`, 20000, 10); const t0 = Date.now();
    for (const t of [.4, 1.5, 2.8, 4.2, 4.5, 6, 8]) { await sleep(Math.max(0, t * 1000 - (Date.now() - t0))); await p.shot(join(dir, `victory-${name}-${t.toFixed(1)}.png`)); }
    console.log(`${name}: frames in ${dir}`);
  }
}

// Desktop frame times on the release entry in the graphics players get: 20 s of sailing per run, measured from 1 s in
// (the start hitch is reported apart). Run it alone: another browser on the same GPU spoils the numbers.
async function perfTests(p, runs = 2) {
  for (let i = 0; i < runs; i++) {
    await p.view(1440, 900, {dpr: 2}); await p.s('Emulation.setTouchEmulationEnabled', {enabled: false});
    await p.goto(`${RC}?debug=1&intro=off`); await p.waitFor(`!!document.getElementById('start')&&!document.getElementById('start').disabled`, 30000);
    const fresh = await newGraphics(p); await sleep(1500);
    await p.eval(`(()=>{document.getElementById('start').click();globalThis.__f=[];let last=performance.now();const go=now=>{__f.push([globalThis.__snDebug.state,now-last]);last=now;requestAnimationFrame(go)};requestAnimationFrame(go)})()`);
    await p.waitFor(`globalThis.__snDebug.state==='playing'`, 20000, 20); await p.dbg('(run.invulnerable=60,true)'); await p.key('keyDown', 'ArrowUp'); await sleep(21000); await p.key('keyUp', 'ArrowUp');
    const r = await p.eval(`(()=>{const a=__f.filter(x=>x[0]==='playing').map(x=>x[1]);let t=0,i=0;while(i<a.length&&t<1000)t+=a[i++];const s=a.slice(i).sort((x,y)=>x-y),q=k=>+s[Math.min(s.length-1,Math.floor(s.length*k))].toFixed(1);
      return {frames:s.length,median:q(.5),p95:q(.95),p99:q(.99),worst:q(1),startWorst:+Math.max(...a.slice(0,i)).toFixed(1),state:__snDebug.state}})()`);
    check(`perf run ${i + 1}: desktop 1440x900 at DPR 2, new graphics, p95 <= 20 ms`, fresh && r.p95 <= 20, JSON.stringify(r));
  }
}

// Soak (M7 audit): consecutive ranked release voyages in one page. After each voyage: forced GC, then heap, DOM nodes
// and listeners; console errors and uncaught exceptions are collected throughout. Natural losses only (forward, no steering).
async function soakTests(p, rounds = Number(process.env.SN_ROUNDS || 6)) {
  const errors = [], rows = [];
  await p.s('Log.enable'); await p.s('Performance.enable');
  p.on(msg => {
    if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text);
    if (msg.method === 'Runtime.consoleAPICalled' && ['error', 'assert'].includes(msg.params.type)) errors.push(msg.params.args.map(a => a.value ?? a.description).join(' '));
    if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') errors.push(`${msg.params.entry.source}: ${msg.params.entry.text} ${msg.params.entry.url || ''}`);
  });
  const metrics = async () => { await p.s('HeapProfiler.collectGarbage'); await sleep(300); const m = Object.fromEntries((await p.s('Performance.getMetrics')).metrics.map(x => [x.name, x.value])); const doc = await p.eval(`(()=>{const all=document.getElementsByTagName('*').length,rows=[...document.querySelectorAll('.leader-row')].reduce((n,r)=>n+1+r.getElementsByTagName('*').length,0);return {all,rows}})()`); return {heapMB: +(m.JSHeapUsedSize / 1048576).toFixed(1), nodes: doc.all - doc.rows, boardRowNodes: doc.rows, textAndDetached: m.Nodes - doc.all, listeners: m.JSEventListeners}; };
  await p.view(390, 844, {dpr: 2}); await p.goto(`${RC}?debug=1`);
  await p.waitFor(`!!document.getElementById('start')&&!document.getElementById('start').disabled`, 30000);
  await sleep(500); const c = await p.center('start'); await p.touch('touchStart', [{...c, id: 40}]); await sleep(50); await p.touch('touchEnd', []);
  for (let i = 0; i < rounds; i++) {
    await p.waitFor(`globalThis.__snDebug?.state==='playing'`, 20000, 50);
    if (i === 0) rows.push({round: 0, ...(await metrics())});
    await p.key('keyDown', 'ArrowUp');
    await p.waitFor(`globalThis.__snDebug.state==='lost'||globalThis.__snDebug.state==='won'`, 300000, 100); await p.key('keyUp', 'ArrowUp');
    const end = await p.dbg(`({state:run.state,lastHit:run.lastHit,time:+run.time.toFixed(1)})`);
    await p.waitFor(`globalThis.__snDebug.defeat?.revealed||!document.getElementById('result').classList.contains('hidden')`, 30000, 50);
    await p.waitFor(`/Replay verified|saved/i.test(document.getElementById('score-report')?.innerText||'')`, 15000, 100);
    const audio = await p.dbg('d.audio');
    rows.push({round: i + 1, ...end, voices: audio.voices, ...(await metrics())});
    console.log(`soak round ${i + 1}: ${JSON.stringify(rows[rows.length - 1])}`);
    await p.tap('again', 41);
  }
  await p.waitFor(`globalThis.__snDebug?.state==='playing'`, 20000, 50); await sleep(1000);
  const board = await p.eval(`fetch('/api/leaderboard',{cache:'no-store'}).then(r=>r.json())`);
  console.table(rows);
  const first = rows[1], last = rows[rows.length - 1];
  check(`soak: ${rounds} consecutive ranked voyages, each verified and saved`, board.total >= rounds, `board ${board.total} entries`);
  check('soak: no console errors or uncaught exceptions', errors.length === 0, errors.slice(0, 5).join(' | '));
  check('soak: no voices left over at any scorecard', rows.slice(1).every(r => r.voices === 0), rows.map(r => r.voices).join(','));
  check('soak: heap after GC does not grow round over round (≤ 4 MB from round 1 to the last)', last.heapMB - first.heapMB <= 4, `${first.heapMB} → ${last.heapMB} MB`);
  check('soak: DOM nodes (outside leaderboard rows, which grow by one row per saved voyage), text-or-detached nodes and listeners stable', last.nodes - first.nodes <= 40 && last.textAndDetached - first.textAndDetached <= 200 && last.listeners - first.listeners <= 20, `nodes ${first.nodes} → ${last.nodes}, board-row nodes ${first.boardRowNodes} → ${last.boardRowNodes}, text and detached nodes ${first.textAndDetached} → ${last.textAndDetached}, listeners ${first.listeners} → ${last.listeners}`);
  await writeFile(join(OUT, 'soak.json'), JSON.stringify({rows, errors}, null, 2));
}

// Where do DOM nodes accumulate between voyages? Counts elements per nearest ancestor with an id, after each voyage.
async function domDiff(p, rounds = 3) {
  const snap = () => p.eval(`(()=>{const m={},sig=e=>e.tagName.toLowerCase()+(e.id?'#'+e.id:'')+(e.classList.length?'.'+[...e.classList].join('.'):'');for(const e of document.querySelectorAll('*')){const path=[];let a=e;while(a&&path.length<4){path.unshift(sig(a));if(a.id)break;a=a.parentElement;}const k=path.join(' > ');m[k]=(m[k]||0)+1;}m.__total=document.getElementsByTagName('*').length;return m})()`);
  await p.view(390, 844, {dpr: 2}); await p.goto(`${RC}?debug=1`);
  await p.waitFor(`!!document.getElementById('start')&&!document.getElementById('start').disabled`, 30000);
  await sleep(500); const c = await p.center('start'); await p.touch('touchStart', [{...c, id: 40}]); await sleep(50); await p.touch('touchEnd', []);
  const snaps = [];
  for (let i = 0; i < rounds; i++) {
    await p.waitFor(`globalThis.__snDebug?.state==='playing'`, 20000, 50);
    await p.key('keyDown', 'ArrowUp'); await p.waitFor(`globalThis.__snDebug.state!=='playing'`, 300000, 100); await p.key('keyUp', 'ArrowUp');
    await p.waitFor(`globalThis.__snDebug.defeat?.revealed`, 30000, 50); await sleep(4000);
    snaps.push(await snap()); await p.tap('again', 41);
  }
  const keys = new Set(snaps.flatMap(Object.keys));
  for (const k of keys) { const v = snaps.map(s => s[k] || 0); if (v[v.length - 1] !== v[0]) console.log(`grows: ${k} ${v.join(' → ')}`); }
}

async function probe(p) {
  // Does a plain click handler see a tap made while another finger is held elsewhere?
  await p.view(390, 844); await p.start(ARC);
  await p.eval(`(()=>{const b=document.createElement('button');b.id='probe-btn';b.textContent='probe';b.style.cssText='position:fixed;left:150px;top:300px;width:90px;height:60px;z-index:99';globalThis.__clicks=0;b.onclick=()=>__clicks++;document.body.append(b)})()`);
  const j = await p.center('joystick'), t = await p.center('probe-btn');
  await p.touch('touchStart', [{id: 1, ...t}]); await sleep(60); await p.touch('touchEnd', []); await sleep(300);
  const alone = await p.eval('__clicks');
  await p.touch('touchStart', [{id: 1, x: j.x, y: j.y}]); await sleep(60);
  await p.touch('touchStart', [{id: 1, x: j.x, y: j.y}, {id: 2, ...t}]); await sleep(60); await p.lift([{id: 2, ...t}]); await sleep(300);
  const whileHeld = await p.eval('__clicks') - alone; await p.touch('touchEnd', []);
  console.log(`plain onclick: single tap -> ${alone} click(s); tap while another finger is held -> ${whileHeld} click(s)`);
}

const cdp = await launch(), p = page(cdp);
await mkdir(OUT, {recursive: true});
try {
  if (MODE === 'probe') await probe(p);
  if (MODE === 'defeat') await defeatTests(p);
  if (MODE === 'rc') await rcTests(p);
  if (MODE === 'keys') await keysTests(p);
  if (MODE === 'perf') await perfTests(p);
  if (MODE === 'cine') await cineShots(p);
  if (MODE === 'frames') await framesTests(p);
  if (MODE === 'weight') await weightTests(p);
  if (MODE === 'calm') await calmTests(p);
  if (MODE === 'endings') await endingTests(p);
  if (MODE === 'win') await winTests(p);
  if (MODE === 'save') await saveTests(p);
  if (MODE === 'entry') await entryTests(p);
  if (MODE === 'live') await liveTests(p);
  if (MODE === 'soak') await soakTests(p);
  if (MODE === 'domdiff') await domDiff(p);
  if (MODE === 'states') await states(p, {tag: process.env.SN_TAG || 'states', ...(process.env.SN_SIZES ? {sizes: process.env.SN_SIZES.split(',').map(x => x.split('x').map(Number))} : {})});
  if (MODE === 'all' || MODE === 'touch') await touchTests(p);
  if (MODE === 'all' || MODE === 'layout') await layoutSweep(p);
  if (MODE === 'all' || MODE === 'shots') await screenshots(p);
} catch (e) { check('harness', false, e.stack); }
finally { await cdp.close(); }
await writeFile(join(OUT, `results-${MODE}.json`), JSON.stringify(results, null, 2));
const failed = results.filter(r => !r.pass).length;
console.log(`${results.length - failed}/${results.length} checks passed.`);
process.exit(failed ? 1 : 0);
