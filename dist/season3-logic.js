/**
 * Season 3 prototype rules: floating mines and a stored, tap-to-use boost.
 *
 * Season 2 rules in logic.js stay frozen. Season 3 play and ranked replay
 * both use this module. It is
 * a fork of logic.js's step, with two additions that are off unless a run asks:
 *
 *   createRun({supportSeed, season3: {mines: true, storedBoost: true, startBoostCharges: 1}})
 *
 * With both off, stepRun here gives the same run as logic.js (season3-tests.mjs
 * checks this voyage by voyage). Hull, damage and scoring are Season 2's: a mine is
 * one more reason for damage(), so it costs one hull point and counts as one hit.
 */
import {
  COURSE_LENGTH, MAX_SPEED, MAX_INTERCEPTS, MAX_HEALTH, MAX_SUPPORT_EARNED, SUPPORT_PASSES_REQUIRED,
  SUPPORT_DELAY, BOOST_DURATION, SUPPORT_DOCK_CUTOFF, SHIELD_DURATION, SHIELD_CHARGES,
  SUPPORT_DROP_LIFETIME, SUPPORT_PICKUP_RADIUS, SUPPORT_DROP_DISTANCE, HULL_MARGIN,
  DOCK, DRONES, MISSILE_ZONES, channelAt, droneAt, damage, selectInterceptTarget, fireIntercept,
  createRun as createSeason2Run,
} from './logic.js?v=21';

// Everything shared with Season 2 (route, drones, missiles, damage, interception) is Season 2's own.
export * from './logic.js?v=21';
export const SEASON3_PROTOTYPE = 's3-proto-1';

// ---- Mines ---------------------------------------------------------------
// The hull is a segment from stern to bow plus its half-beam, so a mine alongside
// and a mine dead ahead both detonate where they visibly touch.
export const MINE_RADIUS = 1.5, SHIP_HALF_BEAM = 2.1, SHIP_HALF_LENGTH = 5.2;
export const MINE_CONTACT = MINE_RADIUS + SHIP_HALF_BEAM;
// A crate never lands this close to a mine: pickup radius, contact and a margin.
export const MINE_CRATE_CLEARANCE = SUPPORT_PICKUP_RADIUS + MINE_CONTACT + 4;
export const MAX_BOOST_CHARGES = 2;

// One authored field on the wide straight after drone 2 and before the -533 missile
// gap. Offsets are from the channel centre, so the field follows the route. Two
// staggered rows: a slalom through the middle, or open water along either bank. The middle
// mine of the first row sits on the line a boat holding straight from the start would take.
export const MINE_FIELDS = [
  {name: 'Straight gate', rows: [{z: -464, offsets: [-27, 5, 31]}, {z: -502, offsets: [-12, 16]}]},
];
export function mineLayout(fields = MINE_FIELDS) {
  const mines = [];
  for (const field of fields) for (const row of field.rows) {
    const ch = channelAt(row.z);
    for (const offset of row.offsets) mines.push({id: mines.length + 1, x: ch.center + offset, z: row.z, radius: MINE_RADIUS, detonated: false});
  }
  return mines;
}
export const MINE_FIELD_SPAN = (() => {
  const zs = MINE_FIELDS.flatMap(f => f.rows.map(r => r.z));
  return {near: Math.max(...zs), far: Math.min(...zs)};
})();

/** Distance from a mine to the hull's centre line, from stern to bow. */
export function hullDistance(run, x, z) {
  const fx = -Math.sin(run.heading), fz = -Math.cos(run.heading);
  const along = Math.max(-SHIP_HALF_LENGTH, Math.min(SHIP_HALF_LENGTH, (x - run.x) * fx + (z - run.z) * fz));
  return Math.hypot(x - (run.x + fx * along), z - (run.z + fz * along));
}

function checkMines(run, legacyMineProtection) {
  if (!run.mines) return;
  for (const mine of run.mines) {
    if (mine.detonated || Math.abs(mine.z - run.z) > SHIP_HALF_LENGTH + MINE_CONTACT) continue;
    if (hullDistance(run, mine.x, mine.z) >= MINE_CONTACT) continue;
    // A new mine bypasses an earlier hit's grace period. Never stack damage in
    // one simulation step. damage() still sets the normal cooldown for other hazards.
    if (!legacyMineProtection && run.lastHitTime !== run.time) run.invulnerable = 0;
    const hurt = damage(run, 'mine');
    mine.detonated = true; mine.detonatedAt = run.time; mine.hurt = hurt;
    run.minesTriggered++; if (hurt) run.minesHit++;
    run.lastMineContact = {id: mine.id, at: run.time, x: mine.x, z: mine.z, hurt};
    if (run.state !== 'playing') return;
  }
}
// Count a field as passed cleanly once the bow is beyond its last row without a mine hit there.
function trackMineFields(run) {
  if (!run.mines || run.mineFieldCleared !== null) return;
  if (run.z < MINE_FIELD_SPAN.far - 12) run.mineFieldCleared = !run.mines.some(m => m.detonated && m.hurt);
}

// ---- Stored boost -------------------------------------------------------
/** Why a tap on Boost would do nothing now, or '' when it would start a boost. */
export function boostBlockReason(run) {
  if (!run.season3?.storedBoost) return 'off';
  if (run.state !== 'playing') return 'not-playing';
  if (run.boostCharges < 1) return 'empty';
  if (run.boostUntil > run.time) return 'active';
  if (run.speed < -.5) return 'reverse';
  return '';
}
/** One tap: spend a stored charge for BOOST_DURATION seconds. Replay event ['b']. */
export function activateBoost(run) {
  if (boostBlockReason(run)) return false;
  run.boostCharges--; run.boostsUsed++; run.boostUntil = run.time + BOOST_DURATION;
  run.lastBoostActivation = {at: run.time, x: run.x, z: run.z, speed: run.speed};
  return true;
}

export function createRun({supportSeed, season3 = {}} = {}) {
  const run = createSeason2Run({supportSeed});
  const mines = !!season3.mines, storedBoost = !!season3.storedBoost;
  const start = storedBoost ? Math.max(0, Math.min(MAX_BOOST_CHARGES, Math.floor(season3.startBoostCharges || 0))) : 0;
  run.season3 = {mines, storedBoost, startBoostCharges: start};
  run.mines = mines ? mineLayout() : null;
  run.minesHit = 0; run.minesTriggered = 0; run.lastMineContact = null; run.mineFieldCleared = mines ? null : undefined;
  run.boostCharges = start; run.boostsUsed = 0; run.boostChargesCollected = 0; run.lastBoostActivation = null;
  return run;
}

// ---- Season 2 step, forked ------------------------------------------------
// Everything below is logic.js's step. Lines marked S3 are the only additions.
function clearSupport(run){run.supportPending=null;run.supportDrop=null;run.boostUntil=0;run.shieldUntil=0;run.shieldCharges=0;run.lastShieldIntercept=null;}
function shieldActive(run){return run.shieldCharges>0&&run.shieldUntil>run.time;}
function expireShield(run){if(!shieldActive(run)){run.shieldUntil=0;run.shieldCharges=0;}}
function trackSupportProgress(run){
  for(let id=0;id<DRONES.length;id++){
    const past=DRONES[id].z-run.z;
    if(past<=28||past>=85||run.intercepted.includes(id)||run.failedDrones.includes(id)||!run.dodgedDrones.includes(id)||run.supportPassedDrones.includes(id))continue;
    run.supportPassedDrones.push(id);
    if(run.supportEarned>=MAX_SUPPORT_EARNED)continue;
    run.supportProgress++;
    if(run.supportProgress>=SUPPORT_PASSES_REQUIRED){
      run.supportProgress=0;run.supportEarned++;run.supportCharges=Math.min(MAX_SUPPORT_EARNED,run.supportCharges+1);
    }
  }
}
function nextSupportRandom(run){
  let value=run.supportRandomState=(run.supportRandomState+0x6D2B79F5)>>>0;
  value=Math.imul(value^(value>>>15),value|1);
  value^=value+Math.imul(value^(value>>>7),value|61);
  return((value^(value>>>14))>>>0)/0x100000000;
}
function boostEligible(run){return run.season3?.storedBoost?run.boostCharges<MAX_BOOST_CHARGES:run.boostUntil<=run.time;} // S3
function dispatchSupport(run){
  if(run.state!=='playing'||run.supportCharges<1||run.supportPending||run.supportDrop||run.distance>=COURSE_LENGTH-SUPPORT_DOCK_CUTOFF||run.z<=-COURSE_LENGTH+SUPPORT_DOCK_CUTOFF)return;
  const eligible=[];
  if(boostEligible(run))eligible.push('boost'); // S3
  if(run.interceptsLeft<MAX_INTERCEPTS)eligible.push('intercept');
  if(run.health<MAX_HEALTH)eligible.push('health');
  if(!shieldActive(run))eligible.push('shield');
  if(!eligible.length)return;
  const kind=eligible[Math.floor(nextSupportRandom(run)*eligible.length)];
  let z=run.z-SUPPORT_DROP_DISTANCE;const id=run.supportDispatched+1,side=id%2?1:-1;
  let ch=channelAt(z),x=Math.max(ch.center-ch.halfWidth+12,Math.min(ch.center+ch.halfWidth-12,run.x+side*16));
  // S3: a crate that would land among the mines is carried just past the field.
  if(run.mines&&run.mines.some(m=>!m.detonated&&Math.hypot(m.x-x,m.z-z)<MINE_CRATE_CLEARANCE)){
    z=MINE_FIELD_SPAN.far-MINE_CRATE_CLEARANCE-4;ch=channelAt(z);x=Math.max(ch.center-ch.halfWidth+12,Math.min(ch.center+ch.halfWidth-12,run.x+side*16));
  }
  run.supportCharges--;run.supportDispatched++;
  run.lastSupportDispatch={id,kind,at:run.time,x,z};
  run.supportPending={...run.lastSupportDispatch,deliverAt:run.time+SUPPORT_DELAY};
}
function updateSupportDelivery(run){
  const p=run.supportPending;
  if(p&&run.time>=p.deliverAt){
    run.supportDrop={id:p.id,kind:p.kind,x:p.x,z:p.z,spawnedAt:p.deliverAt,expiresAt:p.deliverAt+SUPPORT_DROP_LIFETIME,radius:SUPPORT_PICKUP_RADIUS};
    run.supportDelivered++;run.lastSupportDelivery={id:p.id,kind:p.kind,at:p.deliverAt,x:p.x,z:p.z};run.supportPending=null;
  }
  if(run.supportDrop&&run.time>=run.supportDrop.expiresAt){
    const d=run.supportDrop;
    run.supportIgnored++;run.lastSupportIgnored={id:d.id,kind:d.kind,at:d.expiresAt,x:d.x,z:d.z};run.supportDrop=null;
  }
}
function collectSupportDrop(run){
  const d=run.supportDrop;
  if(!d||Math.hypot(run.x-d.x,run.z-d.z)>d.radius)return;
  const stored=!!run.season3?.storedBoost; // S3
  const boostFull=stored?run.boostCharges>=MAX_BOOST_CHARGES:run.boostUntil>run.time; // S3
  if(d.kind==='intercept'&&run.interceptsLeft>=MAX_INTERCEPTS||d.kind==='boost'&&boostFull||d.kind==='health'&&run.health>=MAX_HEALTH||d.kind==='shield'&&shieldActive(run))return;
  if(d.kind==='boost'){if(stored){run.boostCharges++;run.boostChargesCollected++;}else run.boostUntil=run.time+BOOST_DURATION;} // S3
  else if(d.kind==='health')run.health=Math.min(MAX_HEALTH,run.health+1);
  else if(d.kind==='shield'){run.shieldUntil=run.time+SHIELD_DURATION;run.shieldCharges=SHIELD_CHARGES;}
  else run.interceptsLeft=Math.min(MAX_INTERCEPTS,run.interceptsLeft+1);
  run.supportCollected++;run.lastSupportPickup={id:d.id,kind:d.kind,at:run.time,x:d.x,z:d.z};run.supportDrop=null;
}
function launchMissiles(run){
  if(run.time-run.lastVolleyAt<5)return;
  for(let i=0;i<MISSILE_ZONES.length;i++){
    const zone=MISSILE_ZONES[i];
    if(Math.abs(run.z-zone.z)>=zone.triggerRange||run.time<run.missileCooldowns[i])continue;
    const targetZ=run.z-Math.cos(run.heading)*35,targetChannel=channelAt(targetZ),coast=channelAt(zone.z);
    const targetX=Math.max(targetChannel.center-targetChannel.halfWidth+12,Math.min(targetChannel.center+targetChannel.halfWidth-12,run.x));
    const count=zone.paired?2:1;
    for(let shot=0;shot<count;shot++){
      const inward=targetX>targetChannel.center?-1:1;
      const x=shot?Math.max(targetChannel.center-targetChannel.halfWidth+12,Math.min(targetChannel.center+targetChannel.halfWidth-12,targetX+inward*27)):targetX;
      run.missiles.push({id:++run.missileId,zoneIndex:i,start:run.time,impactAt:run.time+3.2,x,z:targetZ-shot*8,fromX:coast.center+zone.side*(shot?-1:1)*(coast.halfWidth+17),fromZ:zone.z,radius:10,resolved:false});
    }
    run.missileCooldowns[i]=i>=6?1e9:run.time+(zone.paired?11.5:9.5);
    run.lastVolleyAt=run.time;break;
  }
}
function interceptThreateningMissiles(run,dt){
  for(const m of run.missiles){
    if(!shieldActive(run))break;
    if(m.resolved||run.time<m.impactAt-.8||m.impactAt<run.time-dt||Math.hypot(run.x-m.x,run.z-m.z)>m.radius+8)continue;
    const p=Math.max(0,Math.min(1,(run.time-m.start-.7)/Math.max(.1,m.impactAt-m.start-.7)));
    const event={id:m.id,at:run.time,from:{x:run.x,y:2.4,z:run.z},target:{x:m.fromX+(m.x-m.fromX)*p,y:5*(1-p)+Math.sin(p*Math.PI)*12,z:m.fromZ+(m.z-m.fromZ)*p}};
    m.intercepted=true;m.resolved=true;m.interceptedAt=run.time;m.shieldIntercept=event;
    run.shieldCharges--;run.missilesIntercepted++;run.lastShieldIntercept=event;
    if(run.shieldCharges===0)run.shieldUntil=0;
  }
}
export function stepRun(run,input,dt,legacyMineProtection=false){
  dt=Number.isFinite(dt)?Math.min(.05,Math.max(0,dt)):0;
  if(dt===0){
    if(run.state==='playing'){
      run.activeDrone=detectDrone(run);run.detected=run.activeDrone>=0;
      run.lockStage=run.detected?(run.exposure>.6?'locked':'acquiring'):'clear';
    }
    return run;
  }
  if(run.state==='docking'){
    clearSupport(run);run.time+=dt;run.dockProgress=Math.min(1,run.dockProgress+dt/3.5);
    const p=run.dockProgress,s=p*p*(3-2*p);
    run.x=run.dockStart.x+(DOCK.x-run.dockStart.x)*s;run.z=run.dockStart.z+(DOCK.z-run.dockStart.z)*s;
    run.heading=run.dockStart.heading*(1-s);run.speed=run.dockStart.speed*(1-s);
    if(p>=1){run.state='won';run.speed=0;}return run;
  }
  if(run.state!=='playing')return run;
  run.time+=dt;run.invulnerable=Math.max(0,run.invulnerable-dt);expireShield(run);updateSupportDelivery(run);
  const throttle=Math.max(-1,Math.min(1,input.throttle||0)),steer=Math.max(-1,Math.min(1,input.steer||0));
  const boosted=run.boostUntil>run.time;
  const target=throttle>0?(boosted?28:MAX_SPEED)*throttle:throttle<0?4*throttle:0;
  const acceleration=throttle<0&&run.speed>0?7:throttle?3.8:1.7;
  run.speed+=Math.max(-acceleration*dt,Math.min(acceleration*dt,target-run.speed));
  run.heading-=steer*.65*Math.min(1,.25+Math.abs(run.speed)/6)*dt*Math.sign(run.speed||1);
  run.x-=Math.sin(run.heading)*run.speed*dt;run.z-=Math.cos(run.heading)*run.speed*dt;
  run.z=Math.max(-COURSE_LENGTH-36,Math.min(24,run.z));
  const ch=channelAt(run.z),offset=run.x-ch.center,edge=ch.halfWidth-.65-Math.abs(Math.sin(run.heading))*.5;run.nearBank=Math.abs(offset)>edge-3;
  if(Math.abs(offset)>edge){run.x=ch.center+Math.sign(offset)*edge;run.speed*=.96;}
  run.activeDrone=detectDrone(run);run.detected=run.activeDrone>=0;
  run.exposure=Math.max(0,Math.min(1,run.exposure+(run.detected?1.05:-.35)*dt));
  run.lockStage=run.detected?(run.exposure>.6?'locked':'acquiring'):'clear';
  if(run.exposure>=1)damage(run,'drone');
  if(run.state!=='playing')return run;
  trackDroneEscape(run,dt);trackSupportProgress(run);launchMissiles(run);
  interceptThreateningMissiles(run,dt);
  for(const m of run.missiles)if(!m.resolved&&run.time>=m.impactAt){
    m.resolved=true;
    const clearance=Math.hypot(run.x-m.x,run.z-m.z)-m.radius;
    if(clearance<2+HULL_MARGIN)damage(run,'missile');
    else{
      run.missilesDodged++;
      if(clearance<=16&&run.speed>1.25&&Number.isInteger(m.zoneIndex)&&!run.cleanMissileZones.includes(m.zoneIndex)){
        run.cleanMissileZones.push(m.zoneIndex);
      }
    }
  }
  run.missiles=run.missiles.filter(m=>run.time<m.impactAt+1.7);
  run.distance=Math.max(run.distance,Math.min(COURSE_LENGTH,-run.z));
  if(run.state!=='playing')return run;
  checkMines(run,legacyMineProtection);trackMineFields(run); // S3: after missiles, before pickup, like every other hit.
  if(run.state!=='playing')return run;
  collectSupportDrop(run);
  const angle=((run.heading+Math.PI)%(Math.PI*2)+Math.PI*2)%(Math.PI*2)-Math.PI;
  if(run.z<=-COURSE_LENGTH+3&&Math.abs(run.x-DOCK.x)<10&&Math.abs(angle)<.5&&Math.abs(run.speed)<3.2){
    run.state='docking';run.heading=angle;run.dockStart={x:run.x,z:run.z,heading:angle,speed:run.speed};run.dockProgress=0;
    run.missiles=[];run.exposure=0;run.detected=false;run.lockStage='clear';clearSupport(run);
  }
  dispatchSupport(run);
  return run;
}
function trackDroneEscape(run,dt){
  if(run.state!=='playing')return;
  if(run.detected){
    if(!run.droneEncounter||run.droneEncounter.id!==run.activeDrone)run.droneEncounter={id:run.activeDrone,peak:0,hits:run.hits,clear:0};
    const e=run.droneEncounter;e.peak=Math.max(e.peak,run.exposure);e.clear=0;
  }else if(run.droneEncounter){
    const e=run.droneEncounter;e.clear+=dt;
    if(e.clear>=1.15){
      if(e.peak>=.25&&run.hits===e.hits&&!run.failedDrones.includes(e.id)&&!run.dodgedDrones.includes(e.id)&&!run.intercepted.includes(e.id)){run.droneDodges++;run.dodgedDrones.push(e.id);}
      run.droneEncounter=null;
    }
  }
  for(let id=0;id<DRONES.length;id++){
    if(run.intercepted.includes(id))continue;
    const past=DRONES[id].z-run.z;
    if(past>28&&past<85&&!run.dodgedDrones.includes(id)&&!run.failedDrones.includes(id)){run.droneDodges++;run.dodgedDrones.push(id);}
  }
}
function detectDrone(run){return DRONES.findIndex((d,id)=>{if(run.intercepted.includes(id))return false;const p=droneAt(d,run.time);return Math.hypot(run.x-p.scanX,run.z-p.scanZ)<p.radius+1.5;});}

// ---- Prototype replay (local tests only; no server reads it) --------------
export const SEASON3_REPLAY_VERSION = 's3-proto-replay-1';
/** Replays [dt, throttle, steer], ['i'] and ['b'] events. Throws on an impossible event. */
export function replaySeason3(seed, season3, events) {
  const run = createRun({supportSeed: seed, season3});
  for (const event of events) {
    if (event.length === 1 && event[0] === 'i') { if (!fireIntercept(run)) throw new Error('Impossible interception.'); }
    else if (event.length === 1 && event[0] === 'b') { if (!activateBoost(run)) throw new Error('Impossible boost.'); }
    else stepRun(run, {throttle: event[1], steer: event[2]}, event[0]);
  }
  return run;
}
