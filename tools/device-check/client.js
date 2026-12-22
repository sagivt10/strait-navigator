// Appended to game.js in memory by server.mjs, so it shares that module's scope.
// Sails the real route with the real simulation and loop, and times the original, the ocean build and the ocean build with the modelled assets.
{
  const ui = document.createElement('div');
  ui.dir = 'rtl'; ui.style.cssText = 'position:fixed;inset:0;z-index:9999;display:grid;place-content:center;gap:14px;padding:20px;background:#071f2bee;color:#eef4ea;font:17px/1.5 system-ui;overflow:auto;text-align:center';
  const paint = html => { ui.innerHTML = html; }, button = (id, text) => `<button id="${id}" style="font:600 19px system-ui;padding:14px 22px;border:0;border-radius:10px;background:#c8ee9b;color:#10262e">${text}</button>`;
  document.body.append(ui);
  const views = [['יציאה', 8], ['עיקול', -513], ['1250 מ׳', -1250], ['נמל', -1700]];
  const versions = [['original', 'מקור'], ['ocean', 'ים חדש'], ['assets', 'דגמים חדשים']], show = version => { coastline.show(version !== 'original'); sceneAssets.choose('models', version === 'assets'); };
  const stats = list => { const a = list.slice().sort((x, y) => x - y), sum = a.reduce((x, y) => x + y, 0), at = q => +a[Math.min(a.length - 1, Math.floor(a.length * q))].toFixed(1); return {fps: +(1000 * a.length / sum).toFixed(1), median: at(.5), p95: at(.95), p99: at(.99), slow: +(100 * a.filter(x => x > 34).length / a.length).toFixed(1)}; };
  const tick = () => new Promise(resolve => globalThis.requestAnimationFrame(resolve));
  let sailing = false, crew = 0;
  // The game loop must run exactly once per display frame: restarting it retires the old chain.
  const restart = () => { last = performance.now(); globalThis.__checkHold = false; requestAnimationFrame(globalThis.__checkFrame); };
  const steer = () => { const c = channelAt(run.z - 45).center, want = -Math.atan2(c - run.x, 45); joy = {throttle: 1, steer: Math.max(-1, Math.min(1, -(want - run.heading) * 3))}; run.invulnerable = 9; };
  const pilot = id => { if (sailing && id === crew) { steer(); globalThis.requestAnimationFrame(() => pilot(id)); } };
  /** Same seed and fixed steps every time, so both versions show the same scene. */
  function seek(z) {
    globalThis.__checkHold = true; sailing = false; soundOn = false; reset(null); run = createRun({supportSeed: 7}); state = 'playing';
    const draw = renderer.render, quiet = globalThis.requestAnimationFrame; renderer.render = () => {}; let t = performance.now(); last = t;
    globalThis.requestAnimationFrame = () => 0;
    try { for (let i = 0; i < 9000 && (run.z > z || i < 60); i++) { if (z < 8) steer(); else { joy = {throttle: 0, steer: 0}; run.invulnerable = 9; } frame(t += 1000 / 60); } } finally { renderer.render = draw; globalThis.requestAnimationFrame = quiet; }
    sailing = true; pilot(++crew); restart();
  }
  async function live(seconds) {
    const times = []; let hidden = false, draws = 0; for (let end = performance.now() + 900; performance.now() < end;) await tick();
    draws = globalThis.__checkDraws; for (let before = performance.now(), end = before + seconds * 1000; before < end;) { await tick(); const now = performance.now(); times.push(now - before); before = now; hidden ||= document.hidden || state === 'paused'; }
    return {times, hidden, drawn: +((globalThis.__checkDraws - draws) / times.length).toFixed(2)};
  }
  /** Forced synchronous frames: shows headroom that the display's refresh rate hides. */
  function forced(count = 40) { globalThis.__checkHold = true; const gl = renderer.getContext(), pixel = new Uint8Array(4), a = []; for (let i = 0; i < count + 6; i++) { const s = performance.now(); renderer.render(scene, camera); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); if (i > 5) a.push(performance.now() - s); } restart(); return +a.sort((x, y) => x - y)[count >> 1].toFixed(1); }
  function device() { const gl = renderer.getContext(), info = gl.getExtension('WEBGL_debug_renderer_info'); return {browser: navigator.userAgent, gpu: info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : 'unknown', window: [innerWidth, innerHeight, devicePixelRatio], canvas: [renderer.domElement.width, renderer.domElement.height], quality: comparisonQuality, waves: seaMotion.state.waves, reducedMotion: seaMotion.reduced, coastTriangles: Math.round(coastline.stats.triangles), models: models()}; }
  /** Download, waiting time and texture memory of the modelled assets. Heap size exists in Chrome only. */
  function models() { const files = performance.getEntriesByType('resource').filter(r => r.name.includes('/models/')); let texels = 0; for (const t of sceneAssets.textures) texels += (t.image?.width || 0) * (t.image?.height || 0); return {files: files.length, megabytes: +(files.reduce((n, r) => n + (r.decodedBodySize || r.transferSize), 0) / 1e6).toFixed(2), readyMs: Math.round(sceneAssets.loadMs), textureMB: Math.round(texels * 4 * 4 / 3 / 1e6), failed: sceneAssets.failed, heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) : null}; }
  const line = text => paint(`<b>${text}</b> <span>· לא לגעת במסך</span>`), small = () => { ui.style.cssText += ';inset:auto 0 0 0;padding:10px;display:block'; }, large = () => { ui.style.inset = '0'; ui.style.display = 'grid'; };
  const deliver = report => fetch('/report', {method: 'POST', body: JSON.stringify(report)}).then(r => r.ok, () => false);
  async function begin(heatMinutes) {
    let lock = null; try { lock = await navigator.wakeLock?.request('screen'); } catch {}
    small(); const report = {at: new Date().toISOString(), device: device(), rows: [], heat: null}, pools = new Map();
    if (heatMinutes) {
      report.heat = []; show('assets'); const start = performance.now(); seek(8);
      while (performance.now() - start < heatMinutes * 60000) { if (run.z < -1650 || state !== 'playing') { while (document.hidden) await new Promise(r => setTimeout(r, 500)); seek(8); } line(`בדיקת התחממות ${Math.floor((performance.now() - start) / 1000)} / ${heatMinutes * 60} שניות`); const {times, hidden} = await live(14); report.heat.push({second: Math.round((performance.now() - start) / 1000), ...stats(times), hidden}); }
    } else for (const order of [versions, [...versions].reverse()]) for (const [name, z] of views) for (const [version, title] of order) {
      line(`${name} · ${title}`); show(version); seek(z);
      const key = `${name}|${version}`, pool = pools.get(key) || {times: [], forced: [], drawn: [], hidden: false}; const sample = await live(5); pool.times.push(...sample.times); pool.drawn.push(sample.drawn); pool.hidden ||= sample.hidden; pool.forced.push(forced()); pool.calls = renderer.info.render.calls; pool.triangles = renderer.info.render.triangles; pools.set(key, pool);
    }
    for (const [key, pool] of pools) { const [view, version] = key.split('|'); report.rows.push({view, version, ...stats(pool.times), forced: Math.min(...pool.forced), calls: pool.calls, triangles: pool.triangles, drawsPerFrame: Math.max(...pool.drawn), hidden: pool.hidden}); }
    sailing = false; globalThis.__checkHold = true; show('assets'); lock?.release?.(); const saved = await deliver(report); large();
    const rows = (report.heat || report.rows).map(r => `<tr><td>${r.view ?? r.second + ' ש׳'}</td><td>${versions.find(v => v[0] === r.version)?.[1] ?? ''}</td><td>${r.fps}</td><td>${r.p95}</td><td>${r.forced ?? ''}</td></tr>`).join('');
    paint(`<b>${saved ? 'הדוח נשמר במחשב' : 'הדוח לא נשמר. צלמו את המסך הזה'}</b><table style="margin:auto;border-spacing:12px 3px" dir="rtl"><tr><th></th><th></th><th>FPS</th><th>p95 ms</th><th>רינדור ms</th></tr>${rows}</table>${report.rows.concat(report.heat || []).some(r => r.hidden) ? '<span>המסך הוסתר במהלך הבדיקה; כדאי לחזור עליה</span>' : ''}${button('again-check', 'חזרה')}`);
    document.getElementById('again-check').onclick = () => location.reload(); globalThis.__checkReport = report;
  }
  const minutes = Number(new URLSearchParams(location.search).get('minutes')) || 10;
  const wait = async () => { paint('<b>טוען את המשחק…</b>'); while (!visualsReady) await tick(); paint(`<b>בדיקת ביצועים</b><span>הספינה תפליג לבד. השאירו את המסך דולק ואל תעברו לאפליקציה אחרת.</span><span>נטענה ${comparisonQuality === 'mobile' ? 'הגרסה הקלה לטלפון' : 'הגרסה המלאה למחשב'}</span>${button('go-check', 'בדיקה מהירה, כ־3 דקות')}${button('go-heat', `בדיקת התחממות, ${minutes} דקות`)}`); document.getElementById('go-check').onclick = () => begin(0); document.getElementById('go-heat').onclick = () => begin(minutes); };
  wait();
}
