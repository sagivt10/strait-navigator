/**
 * Records the Season 3 review defeat cinematic as vertical MP4 files, with the game's own sound.
 *
 *   node tools/season3/defeat-video.mjs <out-dir> [width height]      (review server on :4190, default 390x844)
 *
 * One take in headless Chrome: a practice review voyage sails into the first missile salvo; when the warning
 * shows, the test browser takes the hull down to its last point (the only change to the run), and the missile
 * that follows ends the voyage through the game's own rules. Nothing is submitted: review voyages are practice.
 *
 * Pictures: the DevTools screencast (the whole page, subtitle and scorecard included). Sound: the game's own
 * Web Audio output, tapped where it reaches the speakers. Chrome itself then combines both into H.264/AAC MP4.
 * Two 50 ms tones sent only into the recording, at logged times, measure the recording path's latency; the sound is
 * shifted back by that much and the tones removed. The quote's place in the soundtrack is then found by matching the
 * clip file's own loudness envelope, and compared with the moment the game started it.
 */
import {spawn} from 'node:child_process';
import {mkdtemp, mkdir, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const BASE = process.env.SN_URL || 'http://localhost:4190/';
const OUT = process.argv[2] || join(tmpdir(), 'sn-defeat-video');
const W = Number(process.argv[3]) || 390, H = Number(process.argv[4]) || 844;
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function launch() {
  const profile = await mkdtemp(join(tmpdir(), 'sn-video-profile-'));
  const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--mute-audio',
    '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
    '--disable-extensions', '--disable-sync', '--use-angle=metal', '--enable-gpu', 'about:blank'], {stdio: ['ignore', 'ignore', 'pipe']});
  const url = await new Promise((resolve, reject) => {
    let text = ''; const timer = setTimeout(() => reject(new Error('Chrome did not start')), 20000);
    chrome.stderr.on('data', d => { text += d; const m = text.match(/DevTools listening on (ws:\/\/\S+)/); if (m) { clearTimeout(timer); resolve(m[1]); } });
  });
  const ws = new WebSocket(url); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let id = 0; const pending = new Map(), listeners = [];
  ws.onmessage = ({data}) => { const msg = JSON.parse(data); if (msg.id && pending.has(msg.id)) { const {resolve, reject} = pending.get(msg.id); pending.delete(msg.id); msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result); } else for (const f of [...listeners]) f(msg); };
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, {resolve, reject}); ws.send(JSON.stringify({id: n, method, params, sessionId})); });
  const {targetId} = await send('Target.createTarget', {url: 'about:blank'});
  const {sessionId} = await send('Target.attachToTarget', {targetId, flatten: true});
  const s = (method, params) => send(method, params, sessionId);
  await s('Page.enable'); await s('Runtime.enable');
  const once = name => new Promise(r => { const f = msg => { if (msg.method === name && msg.sessionId === sessionId) { listeners.splice(listeners.indexOf(f), 1); r(msg.params); } }; listeners.push(f); });
  const close = async () => { try { ws.close(); } catch {} chrome.kill('SIGTERM'); await sleep(300); await rm(profile, {recursive: true, force: true}); };
  return {s, once, close, on: f => listeners.push(f), sessionId};
}

// Before any page script: copy whatever reaches the speakers into a recordable stream, and log clip starts.
const TAP = `(() => {
  const connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (dest, ...rest) {
    const out = connect.call(this, dest, ...rest);
    try { if (dest instanceof AudioDestinationNode) { const ctx = this.context; if (!ctx.__tap) { ctx.__tap = ctx.createMediaStreamDestination(); window.__tapCtx = ctx; } connect.call(this, ctx.__tap); } } catch {}
    return out;
  };
  const start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (...a) { (window.__starts ||= []).push({at: performance.timeOrigin + performance.now(), duration: this.buffer ? this.buffer.duration : 0}); return start.apply(this, a); };
})();`;

// Chrome's MediaRecorder writes fragmented MP4 with the duration headers left empty (movie) or covering the first
// fragment only (tracks), so players stop or clamp seeking early. Compute each track's real length from its
// fragments and write it into the existing mvhd, tkhd, mdhd and mehd fields (same sizes, nothing else changes).
function fixDurations(buf) {
  const u32 = o => buf.readUInt32BE(o), u64 = o => Number(buf.readBigUInt64BE(o));
  const boxes = (start, end, list = []) => { for (let o = start; o + 8 <= end;) { let size = u32(o), hdr = 8; const type = buf.toString('latin1', o + 4, o + 8); if (size === 1) { size = u64(o + 8); hdr = 16; } if (size === 0) size = end - o; list.push({type, o, size, hdr}); if (['moov', 'trak', 'mdia', 'mvex', 'moof', 'traf'].includes(type)) boxes(o + hdr, o + size, list); o += size; } return list; };
  const all = boxes(0, buf.length), tracks = new Map(); let trackId = 0, timescale = null, trex = new Map();
  for (const b of all) {
    if (b.type === 'mvhd') timescale = buf[b.o + 8] === 1 ? u32(b.o + 28) : u32(b.o + 20);
    if (b.type === 'tkhd') { trackId = buf[b.o + 8] === 1 ? u32(b.o + 28) : u32(b.o + 20); tracks.set(trackId, {tkhd: b, end: 0}); }
    if (b.type === 'mdhd') tracks.get(trackId).mdhd = b;
    if (b.type === 'trex') trex.set(u32(b.o + 12), u32(b.o + 20));
  }
  let traf = null;
  for (const b of all) {
    if (b.type === 'tfhd') { const flags = u32(b.o + 8) & 0xffffff, id = u32(b.o + 12); let o = b.o + 16; if (flags & 1) o += 8; if (flags & 2) o += 4; traf = {id, def: flags & 8 ? u32(o) : trex.get(id), base: 0}; }
    if (b.type === 'tfdt') traf.base = buf[b.o + 8] === 1 ? u64(b.o + 12) : u32(b.o + 12);
    if (b.type === 'trun') {
      const flags = u32(b.o + 8) & 0xffffff, n = u32(b.o + 12); let o = b.o + 16, total = 0; if (flags & 1) o += 4; if (flags & 4) o += 4;
      const per = [0x100, 0x200, 0x400, 0x800].filter(f => flags & f).length * 4;
      for (let i = 0; i < n; i++) { total += flags & 0x100 ? u32(o) : traf.def; o += per; }
      const t = tracks.get(traf.id); t.end = Math.max(t.end, traf.base + total);
    }
  }
  let longest = 0;
  for (const t of tracks.values()) {
    const v = buf[t.mdhd.o + 8], scale = v === 1 ? u32(t.mdhd.o + 28) : u32(t.mdhd.o + 20);
    if (v === 1) buf.writeBigUInt64BE(BigInt(t.end), t.mdhd.o + 32); else buf.writeUInt32BE(t.end, t.mdhd.o + 24);
    const movie = Math.round(t.end / scale * timescale); longest = Math.max(longest, movie);
    if (buf[t.tkhd.o + 8] === 1) buf.writeBigUInt64BE(BigInt(movie), t.tkhd.o + 36); else buf.writeUInt32BE(movie, t.tkhd.o + 28);
    t.seconds = t.end / scale;
  }
  for (const b of all) {
    if (b.type === 'mvhd') { if (buf[b.o + 8] === 1) buf.writeBigUInt64BE(BigInt(longest), b.o + 32); else buf.writeUInt32BE(longest, b.o + 24); }
    if (b.type === 'mehd') { if (buf[b.o + 8] === 1) buf.writeBigUInt64BE(BigInt(longest), b.o + 12); else buf.writeUInt32BE(longest, b.o + 12); }
  }
  return [...tracks.values()].map(t => +t.seconds.toFixed(3));
}

const cdp = await launch(), {s, once} = cdp;
const evaluate = async expression => { const r = await s('Runtime.evaluate', {expression, awaitPromise: true, returnByValue: true}); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
const waitFor = async (expression, timeout = 30000, step = 20) => { const end = Date.now() + timeout; while (Date.now() < end) { try { if (await evaluate(expression)) return true; } catch {} await sleep(step); } return false; };
const epoch = () => evaluate('performance.timeOrigin+performance.now()');
const key = (type, k) => s('Input.dispatchKeyEvent', {type, key: k, code: k, windowsVirtualKeyCode: {ArrowUp: 38}[k] || 0});

try {
  await mkdir(OUT, {recursive: true});
  await s('Emulation.setDeviceMetricsOverride', {width: W, height: H, deviceScaleFactor: 2, mobile: true, screenOrientation: W > H ? {type: 'landscapePrimary', angle: 90} : {type: 'portraitPrimary', angle: 0}});
  await s('Emulation.setTouchEmulationEnabled', {enabled: true, maxTouchPoints: 5});
  await s('Page.addScriptToEvaluateOnNewDocument', {source: TAP});
  const loaded = once('Page.loadEventFired'); await s('Page.navigate', {url: `${BASE}?look=public&s3=D&hud=arc&intro=off`}); await loaded;
  if (!await waitFor(`!!document.getElementById('start')&&!document.getElementById('start').disabled&&!!globalThis.__snDebug`, 40000, 100)) throw new Error('page did not load');
  await sleep(800); await evaluate(`document.getElementById('start').scrollIntoView({block:'center'})`); await sleep(250);
  const c = await evaluate(`(()=>{const r=document.getElementById('start').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);
  await s('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x: c.x, y: c.y, id: 1}]}); await sleep(50); await s('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
  if (!await waitFor(`globalThis.__snDebug.state==='playing'`, 8000)) throw new Error('voyage did not start');

  // Sail; start recording a few seconds before the salvo zone.
  await key('keyDown', 'ArrowUp');
  await waitFor(`globalThis.__snDebug.run.z<=-170`, 120000, 50);
  const frames = []; cdp.on(msg => { if (msg.method === 'Page.screencastFrame') { frames.push({at: msg.params.metadata.timestamp * 1000, data: msg.params.data}); s('Page.screencastFrameAck', {sessionId: msg.params.sessionId}).catch(() => {}); } });
  await evaluate(`(()=>{const rec=new MediaRecorder(window.__tapCtx.__tap.stream,{mimeType:'audio/webm;codecs=opus',audioBitsPerSecond:160000});window.__chunks=[];rec.ondataavailable=e=>e.data.size&&__chunks.push(e.data);rec.start(200);window.__rec=rec;window.__recAt=performance.timeOrigin+performance.now();return true})()`);
  await s('Page.startScreencast', {format: 'jpeg', quality: 88, everyNthFrame: 1});
  // Calibration: a 50 ms tone into the recording only (never the speakers), at a logged time. Its delay in the recording is the tap's latency.
  const tone = () => evaluate(`(()=>{const c=window.__tapCtx,o=c.createOscillator(),g=c.createGain();g.gain.value=.6;o.frequency.value=1000;o.connect(g);g.connect(c.__tap);const at=performance.timeOrigin+performance.now();o.start();o.stop(c.currentTime+.05);return at})()`);
  await sleep(1200); const calAt = [await tone()]; await sleep(1000); calAt.push(await tone());

  await waitFor(`document.getElementById('reading').classList.contains('missile')||globalThis.__snDebug.state!=='playing'`, 120000, 20);
  await key('keyUp', 'ArrowUp');
  await evaluate(`(()=>{const r=globalThis.__snDebug.run;r.health=1;r.invulnerable=0;r.exposure=0;r.shieldUntil=0;return true})()`);
  await waitFor(`globalThis.__snDebug.state!=='playing'||!document.getElementById('reading').classList.contains('missile')`, 20000, 5);
  const hitAt = await epoch(), state = await evaluate(`globalThis.__snDebug.state`), cause = await evaluate(`globalThis.__snDebug.run.lastHit`);
  if (state !== 'lost') throw new Error(`the salvo missed (state ${state}); run again`);
  await waitFor(`globalThis.__snDebug.defeat.revealed`, 10000, 10);
  const revealAt = await epoch(); await sleep(3000);
  await s('Page.stopScreencast');
  const audio = await evaluate(`new Promise(r=>{__rec.onstop=async()=>{const b=new Blob(__chunks,{type:'audio/webm'});const fr=new FileReader();fr.onload=()=>r(fr.result);fr.readAsDataURL(b)};__rec.stop()})`);
  const info = await evaluate(`({recAt:window.__recAt,starts:window.__starts||[],defeat:globalThis.__snDebug.defeat})`);
  const quote = info.starts.filter(x => Math.abs(x.duration - 2.41) < .08 && x.at > hitAt - 50);
  const sequenceQuoteAt = info.defeat.events.find(e => e[0] === 'quote')?.[1];
  console.log(`take: ${frames.length} frames, cause ${cause}, quote clip starts ${quote.length}, quote at +${sequenceQuoteAt}s, scorecard ${(revealAt - hitAt) / 1000}s after the hit`);
  if (quote.length !== 1) throw new Error(`expected the quote exactly once, saw ${quote.length}`);

  // Compose in Chrome: frames drawn on their own timestamps, the recorded sound placed by its own start time.
  { const l = once('Page.loadEventFired'); await s('Page.navigate', {url: `${BASE}credits.html`}); await l; }
  const kept = frames.filter(f => f.at >= hitAt - 7600 && f.at <= revealAt + 2800);
  await evaluate(`(()=>{document.body.innerHTML='';window.__frames=[];return true})()`);
  for (let i = 0; i < kept.length; i += 25) await evaluate(`(()=>{__frames.push(...${JSON.stringify(kept.slice(i, i + 25).map(f => [f.at, f.data]))});return __frames.length})()`);
  await evaluate(`window.__audio=${JSON.stringify(audio)};true`);
  const results = {};
  for (const [name, from, to] of [['defeat-sequence-vertical', hitAt - 300, revealAt + 2200], ['defeat-gameplay-transition', Math.max(kept[0].at, hitAt - 7000), revealAt + 2600]]) {
    const out = await evaluate(`(async()=>{
      const W=${W > H ? 1280 : 720}, H=${W > H ? Math.round(1280 * H / W / 2) * 2 : Math.round(720 * H / W / 2) * 2}, from=${from}, to=${to}, recAt=${info.recAt}, quoteAt=${quote[0].at}, calAt=${JSON.stringify(calAt)};
      const canvas=Object.assign(document.createElement('canvas'),{width:W,height:H});document.body.append(canvas);const g=canvas.getContext('2d');
      const images=[];for(const [t,d] of __frames){if(t<from-1000||t>to+200)continue;const blob=await (await fetch('data:image/jpeg;base64,'+d)).blob();images.push([t,await createImageBitmap(blob)]);}
      const ctx=new AudioContext({sampleRate:48000});await ctx.resume();const buffer=await ctx.decodeAudioData(await (await fetch(__audio)).arrayBuffer());
      const ch=buffer.getChannelData(0),sr=buffer.sampleRate;
      // First loud 10 ms window from a given time (seconds into the recording), against the level just before it.
      const onsetFrom=(t,floor=.02)=>{const s0=Math.max(0,Math.floor(t*sr));let base=0,n=0;for(let i=Math.max(0,s0-sr*.3);i<s0;i++){base+=ch[i]*ch[i];n++;}base=Math.sqrt(base/Math.max(1,n));
        for(let i=s0;i<Math.min(ch.length-sr/100,s0+sr);i+=sr/100){let e=0;for(let j=0;j<sr/100;j++)e+=ch[i+j]*ch[i+j];if(Math.sqrt(e/(sr/100))>Math.max(floor,base*3))return i/sr;}return null;};
      const lags=calAt.map(at=>{const t=(at-recAt)/1000,h=onsetFrom(t-.25,.05);return h===null?null:h-t;}).filter(x=>x!==null);
      if(!lags.length)throw new Error('calibration tone not found in the recording');
      const latency=lags.reduce((a,b)=>a+b,0)/lags.length;
      for(const at of calAt){const t=(at-recAt)/1000+latency;for(const c of [0,1].slice(0,buffer.numberOfChannels)){const d=buffer.getChannelData(c);for(let i=Math.floor((t-.04)*sr);i<Math.floor((t+.13)*sr);i++)if(i>=0&&i<d.length)d[i]=0;}}   // the tones are not part of the soundtrack
      // Where the quote sits in the soundtrack: best match of the clip's own 10 ms loudness envelope, -0.3 to +0.6 s around the moment the game started it.
      const clip=await ctx.decodeAudioData(await (await fetch('./trump-country-winning-again.mp3')).arrayBuffer());
      const envelope=(d,rate,from,count)=>{const w=Math.round(rate/100),out=[];for(let k=0;k<count;k++){let e=0;const s0=Math.round(from*rate)+k*w;for(let j=0;j<w;j++){const v=d[s0+j]||0;e+=v*v;}out.push(Math.sqrt(e/w));}return out;};
      const ref=envelope(clip.getChannelData(0),clip.sampleRate,0,Math.floor(clip.duration*100)),mean=a=>a.reduce((x,y)=>x+y,0)/a.length;
      const expected=(quoteAt-recAt)/1000+latency;let best=-2,lag=null;
      for(let l=-30;l<=60;l++){const got=envelope(ch,sr,expected+l/100,ref.length),ma=mean(ref),mb=mean(got);let num=0,da=0,db=0;for(let k=0;k<ref.length;k++){const a=ref[k]-ma,b=got[k]-mb;num+=a*b;da+=a*a;db+=b*b;}const r=num/Math.sqrt(da*db||1);if(r>best){best=r;lag=l/100;}}
      const onset=lag===null?null:(quoteAt-recAt)/1000+lag;
      const dest=ctx.createMediaStreamDestination(),src=ctx.createBufferSource();src.buffer=buffer;src.connect(dest);
      const video=canvas.captureStream(30),stream=new MediaStream([...video.getVideoTracks(),...dest.stream.getAudioTracks()]);
      const rec=new MediaRecorder(stream,{mimeType:'video/mp4;codecs=avc1.42E01E,mp4a.40.2',videoBitsPerSecond:9e6,audioBitsPerSecond:192000});const chunks=[];rec.ondataavailable=e=>e.data.size&&chunks.push(e.data);
      const draw=t=>{let pick=images[0];for(const im of images){if(im[0]<=t)pick=im;else break;}g.drawImage(pick[1],0,0,W,H);};
      draw(from);rec.start(250);const offset=(from-recAt)/1000+latency;const t0=performance.now();src.start(ctx.currentTime,Math.max(0,offset));
      await new Promise(done=>{const tick=()=>{const t=from+(performance.now()-t0);draw(t);if(t<to)requestAnimationFrame(tick);else done();};requestAnimationFrame(tick);});
      await new Promise(r=>{rec.onstop=r;rec.stop();});src.stop();canvas.remove();
      const blob=new Blob(chunks,{type:'video/mp4'});const b64=await new Promise(r=>{const fr=new FileReader();fr.onload=()=>r(fr.result.split(',')[1]);fr.readAsDataURL(blob)});
      return {b64,seconds:(to-from)/1000,quoteInClip:(quoteAt-from)/1000,onsetInClip:onset===null?null:onset-(from-recAt)/1000,latency,lags,match:best,lag,width:W,height:H};
    })()`);
    const file = Buffer.from(out.b64, 'base64'), trackSeconds = fixDurations(file);
    await writeFile(join(OUT, `${name}.mp4`), file);
    results[name] = {seconds: +out.seconds.toFixed(2), size: `${out.width}x${out.height}`, quoteStartsAt: +out.quoteInClip.toFixed(3), quoteInSoundtrackAt: out.onsetInClip === null ? null : +out.onsetInClip.toFixed(3), quoteOffset: out.lag, matchCorrelation: +out.match.toFixed(3), trackSeconds, recordingLatencyRemoved: +out.latency.toFixed(3), calibrationTones: out.lags.map(x => +x.toFixed(3))};
    console.log(name, JSON.stringify(results[name]));
  }
  await writeFile(join(OUT, 'defeat-video.json'), JSON.stringify({cause, frames: frames.length, hitToScorecard: (revealAt - hitAt) / 1000, events: info.defeat.events, results}, null, 1));
} finally { await cdp.close(); }
