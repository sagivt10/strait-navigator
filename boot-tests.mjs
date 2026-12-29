// Loading guard (dist/boot.js), preview lockout (netlify/functions) and public nickname filter (server/name-filter.js).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {publicCaptainName} from './server/name-filter.js';
const html = fs.readFileSync('dist/index.html', 'utf8');
assert(/<button id="start" class="primary" disabled>/.test(html), 'Start cannot be pressed before the game has loaded');
assert(html.indexOf('src="boot.js') < html.indexOf('src="game.js') && /game\.js\?v=21" onerror="snBootFailed\(\)"/.test(html), 'the guard runs before the game and hears a failed download');
for (const tag of ['og:title', 'og:image', 'og:url', 'twitter:card']) assert(html.includes(`"${tag}"`), tag);
assert(fs.statSync('dist/share.jpg').size < 400000);
function page() {
  const el = () => { const c = new Set(['hidden']), on = {}; return {hidden: true, disabled: true, textContent: '', on, classList: {add: x => c.add(x), remove: x => c.delete(x), contains: x => c.has(x)}, addEventListener: (k, f) => on[k] = f}; };
  const els = Object.fromEntries(['start', 'fallback', 'boot-status', 'sea'].map(k => [k, el()])), h2 = el(), p = el(), win = {}, timers = []; let seen;
  els.fallback.querySelector = q => q === 'h2' ? h2 : p;
  const window = {addEventListener: (k, f) => win[k] = f};
  vm.runInNewContext(fs.readFileSync('dist/boot.js', 'utf8'), {window, document: {getElementById: id => els[id]}, setTimeout: (f, ms) => timers.push({f, ms}), clearTimeout: n => { if (n) timers[n - 1].f = () => {}; }, MutationObserver: class { constructor(f) { seen = () => f([], this); } observe() {} disconnect() {} }});
  return {els, h2, window, win, timers, shown: () => !els.fallback.classList.contains('hidden'), ready: () => { els.start.disabled = false; seen(); }};
}
let t = page(); t.window.snBootFailed(); assert(t.shown()); assert.equal(t.h2.textContent, 'The game did not load');
t = page(); t.ready(); t.window.snBootFailed(); assert(!t.shown(), 'no alarm once the game runs');
t = page(); t.win.error({error: new Error('x'), filename: 'https://x/game.js?v=21'}); assert(t.shown()); t.ready(); assert(!t.shown(), 'a harmless early error does not stay on screen');
t = page(); t.win.error({error: new Error('x'), filename: 'https://x/lobby.js?v=22'}); t.win.error({filename: ''}); assert(!t.shown(), 'the leaderboard or an image cannot raise it');
t = page(); t.timers[0].f(); assert.equal(t.els['boot-status'].hidden, false, 'slow connection note'); assert.equal(t.timers[0].ms, 25000);
t = page(); t.ready(); t.els.sea.on.webglcontextlost(); t.els.sea.on.webglcontextrestored(); t.timers.at(-1).f(); assert(!t.shown(), 'a graphics hiccup that recovers is not reported');
t = page(); t.ready(); t.els.sea.on.webglcontextlost(); t.timers.at(-1).f(); assert(t.shown()); assert.equal(t.h2.textContent, 'The picture was lost');

// Previews never reach the database, even holding production secrets.
Object.assign(process.env, {SUPABASE_URL: 'https://db.example', SUPABASE_SECRET_KEY: 'sb_secret_test-only', LEADERBOARD_RATE_SALT: 'test-only-salt-abcdefghijklmnopqrstuvwxyz'});
let calls = 0; globalThis.fetch = async url => { calls++; return new Response(JSON.stringify(/board/.test(url) ? {version: 'v22-1', total: 0, entries: []} : true)); };
const fn = (await import('./netlify/functions/leaderboard.mjs')).default;
const ask = (host, deploy, path = '/api/leaderboard', method = 'GET') => fn(new Request(`https://${host}${path}`, {method}), {ip: '192.0.2.1', ...(deploy ? {deploy: {context: deploy}} : {})});
for (const [host, deploy] of [['deploy-preview-8--strait-navigator.netlify.app', 'deploy-preview'], ['deploy-preview-8--strait-navigator.netlify.app', undefined], ['deploy-preview-8--strait-navigator.netlify.app', 'production'], ['release--strait-navigator.netlify.app', 'branch-deploy'], ['straitnavigator.com', 'deploy-preview']])
  for (const [path, method] of [['/api/leaderboard', 'GET'], ['/api/runs?season=v22', 'POST'], ['/api/runs/00000000-0000-4000-8000-000000000000/submit', 'POST']]) { const r = await ask(host, deploy, path, method); assert.equal(r.status, 503); assert.equal((await r.json()).error.code, 'preview'); }
assert.equal(calls, 0, 'no database call from any non-production deploy');
for (const [host, deploy] of [['straitnavigator.com', 'production'], ['straitnavigator.com', undefined], ['strait-navigator.netlify.app', 'production']]) assert.equal((await ask(host, deploy)).status, 200);
assert.equal(calls, 6);

for (const bad of ['www.example.com', 'http evil', 'my-site.io', 'Captain Sh1t', 'F U C K', 'fuuuuck', 'Nazi', 'call 0521234567']) assert.equal(publicCaptainName(bad), 'Captain Tremendous', bad);
for (const good of ['Captain Tremendous', 'Dickens', 'Scunthorpe', 'Real Donald Trump', 'קפטן שגיא', 'Capt. J. Smith', 'Captain 47', 'Niger River', 'José', 'Mr. T', '2026', 'Кэп']) assert.equal(publicCaptainName(good), good, good);
console.log('PASS: loading guard, preview deployments cannot reach the ranking database, public nickname filter');
