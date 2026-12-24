// M7 release candidate: game.js exactly as shipped (no review switch, Season 3 rules, release HUD, defeat cinematic),
// in the shared integration harness with a fake ranked client. The server side is season3-backend-tests.mjs.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {replayRun,REPLAY_VERSION,BOARD_VERSION} from './dist/season3-replay.js';
import {scoreRun} from './dist/scoring.js';
let resolveStart,createCalls=0,queued=[];
globalThis.snReleaseBuild=true;
globalThis.rankedTestClient={
 begin(){createCalls++;return new Promise(resolve=>{resolveStart=resolve;});},
 retryPending(){return Promise.resolve([]);},
 queue(challenge,name,replay){const item={challenge,body:{name,replay}};queued.push(item);return item;},
 submit(){return new Promise(()=>{});},
 board(){return Promise.resolve({entries:[],total:0});},
};
let harness=await fs.readFile('integration-tests.mjs','utf8');
harness=harness.slice(0,harness.indexOf("el('help').click()"));
harness=harness.replace("from './dist/logic.js'",`from ${JSON.stringify(new URL('./dist/logic.js',import.meta.url).href)}`);
harness=harness.replace("({begin:()=>null,retryPending:()=>Promise.resolve([]),board:()=>new Promise(()=>{})})",'globalThis.rankedTestClient');
harness=harness.replace('celebrationResults,scoreRevealed,victoryViewport});','celebrationResults,scoreRevealed,victoryViewport,rankedChallenge,replayRecorder,rankedResult,starting,defeatFx,season3,hudProto});');
harness+='\nglobalThis.releaseHarness={advance,el,key,globalHandlers};';
await import('data:text/javascript;base64,'+Buffer.from(harness).toString('base64'));
const {advance,el,key}=releaseHarness;
const flush=()=>new Promise(resolve=>setImmediate(resolve));
const g=()=>getGameTestState();
const challenge={id:'rc-run-1',token:'opaque',seed:8,version:REPLAY_VERSION,boardVersion:BOARD_VERSION,expiresAt:'2030-01-01T00:00:00Z'};
const events=()=>g().replayRecorder.snapshot().events;

// 1. The plain entry is the Season 3 release: ranked, variant D rules, no stored boost, release HUD.
el('start').click();assert.equal(createCalls,1,'the release asks for a ranked ticket');resolveStart(challenge);await flush();
assert.equal(g().state,'playing');assert.equal(el('rank-mode').textContent,'Ranked voyage');
assert.deepEqual(g().run.season3,{mines:true,storedBoost:true,startBoostCharges:0});assert.equal(g().run.boostCharges,0);assert(g().run.mines.length>0,'the mine field is laid');
assert(g().hudProto?.release&&g().season3?.release,'release HUD and release rules, not a review voyage');assert.equal(globalThis.__snDebug,undefined,'no debug handle without ?debug=1');
console.log('PASS: release entry is ranked, Season 3 variant D, mines laid, zero stored boost, no debug handle.');

// 2. Boost with nothing stored: refused, nothing recorded, speed unchanged.
key('keydown','ArrowUp');advance(2);const speed=g().run.speed;key('keydown','q');key('keyup','q');advance(.1);
assert(!(g().run.boostUntil>g().run.time),'no boost without a charge');assert(/No boost stored/.test(el('toast').textContent));
assert(!events().some(e=>e[0]==='b'),'a refused boost is not recorded');assert(g().run.speed<=speed+1.5);
console.log('PASS: an empty Boost is refused with "No boost stored", is not recorded and changes nothing.');

// 3. A natural loss: the defeat cinematic plays before the scorecard, the replay is v22 and re-sails to the same score.
for(let i=0;i<300&&g().state==='playing';i++)advance(1);
assert.equal(g().state,'lost');assert.equal(queued.length,1);
assert(g().defeatFx?.running||g().defeatFx?.state?.running,'the defeat cinematic runs on a ranked release voyage');assert(el('result').classList.contains('hidden'),'scorecard waits for the cinematic');
for(let i=0;i<70&&el('result').classList.contains('hidden');i++)advance(.1);
assert(!el('result').classList.contains('hidden'),'scorecard after the cinematic');assert.equal(el('again').firstChild.nodeValue,'Try again ');
const replay=queued[0].body.replay;assert.equal(replay.version,'v22-replay-1');
const verified=replayRun(challenge.seed,replay);assert.equal(verified.run.state,'lost');assert.deepEqual(scoreRun(g().run),verified.result);
console.log(`PASS: natural loss (${g().run.lastHit}), defeat cinematic before the scorecard, Try again, v22 replay re-sails to the same score (${verified.result.total}).`);

// 4. Try again: a fresh ranked voyage with clean state. A boost the voyage never earned is recorded, and the server refuses it.
el('again').click();assert.equal(createCalls,2);resolveStart({...challenge,id:'rc-run-2',seed:5});await flush();
assert.equal(g().state,'playing');assert.equal(g().run.health,2);assert.equal(g().run.boostCharges,0);assert.equal(g().run.supportSeed,5);assert.equal(events().length<=2,true);
key('keydown','ArrowUp');advance(2);g().run.boostCharges=1;   // test-only tampering: a charge the simulation never granted
key('keydown','f');key('keyup','f');advance(.1);assert(g().run.boostUntil>g().run.time,'Boost runs with a charge');assert(events().some(e=>e[0]==='b'),'the boost is recorded in the replay');
for(let i=0;i<300&&g().state==='playing';i++)advance(1);
assert.equal(queued.length,2);assert.throws(()=>replayRun(5,queued[1].body.replay),/Impossible boost/,'the server refuses a boost the voyage never earned');
console.log('PASS: Try again starts clean and ranked; Boost is recorded; a boost without an earned charge is refused by the replay check.');
