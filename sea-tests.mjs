import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from './dist/vendor/three.module.js';
import {createOcean} from './dist/ocean.js';
import {installHeroScene} from './dist/hero-scene.js';
import {CAMERA_SHARES, HULL, createSeaMotion, installSeaMotion, seaRequested} from './dist/sea-motion.js';
import {MAX_HEIGHT, SHELTER, STRENGTHS, WAVES, exactSin, exposure, sampleSea, seaGLSL, seaPhases} from './dist/sea-state.js';
import {COURSE_LENGTH, DOCK, MISSILE_ZONES, channelAt} from './dist/logic.js';

// ---- The mathematics
let worst=0;for(let i=0;i<200000;i++){const x=(i/200000-.5)*8000;worst=Math.max(worst,Math.abs(exactSin(x)-Math.sin(x)));}assert(worst<1e-6,`sine error ${worst}`);
const a={},b={};let top=0;
for(let i=0;i<20000;i++){
  const x=(i*37.7)%110-30,z=20-(i*91.3)%1840,t=(i*.613)%600,e=1e-3;
  sampleSea(x,z,t,1,0,a);assert.deepEqual({...a},{...sampleSea(x,z,t,1,0,b)},'same input, same sea');
  top=Math.max(top,Math.abs(a.height));assert(Math.abs(a.height)<=MAX_HEIGHT);
  if(i%40===0&&exposure(z)>.999){ // the slope and rise really are the derivatives of the height
    const h=(dx,dz,dt)=>sampleSea(x+dx,z+dz,t+dt,1,0,b).height;
    assert(Math.abs((h(e,0,0)-h(-e,0,0))/(2*e)-a.slopeX)<2e-3);assert(Math.abs((h(0,e,0)-h(0,-e,0))/(2*e)-a.slopeZ)<2e-3);assert(Math.abs((h(0,0,e)-h(0,0,-e))/(2*e)-a.rise)<2e-3);
  }
}
assert(top>1,'the open sea is lively');
assert.deepEqual(STRENGTHS,{calm:.6,standard:1,rough:1.4});
assert(Math.abs(sampleSea(9,-700,50,1.4,0,a).height-1.4*sampleSea(9,-700,50,1,0,b).height)<1e-12,'strength only scales the same waves');
// Sheltered berth: less than a fifth of a unit at the dock at any strength.
assert(SHELTER.enter[1]<COURSE_LENGTH);for(let t=0;t<200;t+=.5)assert(Math.abs(sampleSea(DOCK.x,DOCK.z,t,STRENGTHS.rough).height)<MAX_HEIGHT*1.4*SHELTER.inside+1e-9);
for(let z=20;z>-1850;z--)assert(Math.abs(exposure(z)-exposure(z-1))<.02,'shelter changes gradually');

// The GLSL twin carries the same numbers. Evaluate its text with JavaScript.
{
  const glsl=seaGLSL(),terms=[...glsl.split('vec3 oceanWave')[1].split('vec2 seaCrests')[0].matchAll(/dot\(p, vec2\(([^,]+), ([^)]+)\)\) - uPhase\[(\d)\], s = ([\d.]+) \* \(1\.0 - smoothstep\(([\d.]+), ([\d.]+), d\)\);\s+sum \+= s \* vec3\(sin\(a\) - ([\d.]+) \* cos/g)].map(m=>m.slice(1).map(Number));
  assert.equal(terms.length,WAVES.length);
  for(let i=0;i<4000;i++){
    const x=(i*13.1)%100-20,z=-(i*7.9)%1800,t=(i*.77)%600,d=(i*1.7)%330,phase=seaPhases(t);let h=0;
    for(const [kx,kz,n,size,from,to,peak] of terms){const p=kx*x+kz*z-phase[n],u=Math.max(0,Math.min(1,(d-from)/(to-from)));h+=size*(1-u*u*(3-2*u))*(Math.sin(p)-peak*Math.cos(2*p));}
    assert(Math.abs(h*exposure(z)-sampleSea(x,z,t,1,d,a).height)<1e-3,'drawn and sampled heights agree');
  }
  assert.doesNotMatch(glsl,/for\s*\(/);
}

// ---- Only on request, only on localhost
assert(seaRequested({hostname:'localhost',search:'?coast=cinematic&sea=dynamic'}));assert(!seaRequested({hostname:'localhost',search:'?coast=cinematic'}));
assert(seaRequested({hostname:'example.com',search:''}));assert(seaRequested({hostname:'localhost',search:'?look=public'}));assert(!seaRequested({hostname:'example.com',search:'?look=classic&sea=dynamic'}));assert(!seaRequested(undefined));
assert.equal(installSeaMotion(THREE,{comparison:null,hero:null,requested:true}),null);assert.equal(installSeaMotion(THREE,{comparison:{},hero:{},requested:false}),null);

// ---- The moving parts
const stage=(quality,extra={})=>{
  const scene=new THREE.Scene(),ocean=createOcean(THREE,{scene,quality}),captain=new THREE.Group(),harbor=new THREE.Group(),ship=new THREE.Group(),camera=new THREE.PerspectiveCamera(56,1.6,.2,2200);harbor.position.set(channelAt(-COURSE_LENGTH).center,0,-COURSE_LENGTH);
  const flat=g=>{const m=new THREE.Mesh(g,new THREE.MeshBasicMaterial());m.rotation.x=-Math.PI/2;m.position.y=.3;scene.add(m);return m;};
  const drone={footprint:flat(new THREE.CircleGeometry(15,64)),ring:flat(new THREE.RingGeometry(14.8,15.1,80)),sweep:flat(new THREE.PlaneGeometry(30,.28))},missiles=new Map([[1,{ring:flat(new THREE.RingGeometry(9.8,10.2,64)),area:flat(new THREE.CircleGeometry(10,48))}]]),buoy=new THREE.Group();buoy.position.set(40,0,-600);
  const followers=[],comparison={attach(fn){followers.push(fn);fn(true);}},hero=installHeroScene(THREE,{comparison,scene,ocean,captain,harbor,channelAt,courseLength:COURSE_LENGTH,zones:MISSILE_ZONES,quality});
  const sea=createSeaMotion(THREE,{hero,scene,ocean,ship,camera,buoys:[buoy],drones:[drone],missiles,quality,reducedMotion:null,...extra});sea.setEnabled(true);
  return{scene,ocean,ship,camera,hero,sea,drone,missiles,buoy,followers};
};
const sail=(s,seconds,{fps=60,z0=-400,speed=15.2,t0=30}={})=>{
  const log=[];for(let i=0;i<seconds*fps;i++){
    const time=t0+i/fps,run=Object.freeze({x:5,z:z0-speed*i/fps,heading:.05,speed,time});
    s.ocean.update(1/fps,time,run,true);s.ship.position.set(run.x,9,run.z);s.ship.rotation.set(0,run.heading,0);s.sea.update(1/fps,run,'playing');s.hero.update(1/fps,time,run,true);
    const before=s.camera.quaternion.clone(),y=s.camera.position.y;s.sea.holdCamera();assert(before.equals(s.camera.quaternion),'the horizon never tilts');
    const bow=new THREE.Vector3(0,0,HULL.bow).applyQuaternion(s.ship.quaternion);log.push({y:s.ship.position.y,bow:s.ship.position.y+bow.y,lift:s.camera.position.y-y,gap:s.sea.gap,impact:s.sea.uniforms.uImpact.value,q:s.ship.quaternion.toArray()});assert(log.at(-1).q.every(Number.isFinite));
  }return log;
};
const span=(log,key)=>Math.max(...log.map(v=>v[key]))-Math.min(...log.map(v=>v[key]));
for(const quality of ['high','mobile']){
  const s=stage(quality),{ocean,hero,sea,drone}=s,rows={};
  assert.equal(ocean.mesh.material,sea.seaMaterial);assert.match(sea.seaMaterial.vertexShader,/uPhase/);assert.doesNotMatch(sea.seaMaterial.fragmentShader,/undefined|NaN|\$\{/);assert.doesNotMatch(sea.wakeMaterial.fragmentShader,/undefined|NaN|\$\{/);
  for(const key of ['uShip','uAnchor','uSun'])assert.equal(sea.uniforms[key],ocean.uniforms[key],key);
  for(const [name,k] of Object.entries(STRENGTHS)){sea.setStrength(k);sea.snap();const log=sail(s,40);rows[name]={heave:span(log,'y'),landings:log.filter((v,i)=>i&&v.impact>log[i-1].impact+.02).length,low:Math.min(...log.map(v=>v.gap)),spray:log.some(v=>v.impact>.1)};}
  assert(rows.calm.heave<rows.standard.heave&&rows.standard.heave<rows.rough.heave,'three different seas');assert(rows.calm.landings<rows.standard.landings&&rows.standard.landings<=rows.rough.landings);assert(rows.standard.spray);
  assert(rows.rough.low>-1.9,`the sea stays below the foredeck: ${rows.rough.low}`);

  // Camera shares: nothing is left behind from frame to frame, and the shares keep their order.
  sea.setStrength(1);sea.snap();const heave=span(sail(s,30),'y'),shares=CAMERA_SHARES.map(c=>{sea.setCamera(c);sea.snap();return span(sail(s,30),'lift')/heave;});
  shares.forEach((v,i)=>assert(Math.abs(v-CAMERA_SHARES[i])<.05,`camera share ${v}`));
  // Reduced motion: no camera movement, half the hull's, the same sea.
  sea.setReduced(true);sea.snap();const quiet=sail(s,30);assert(Math.max(...quiet.map(v=>Math.abs(v.lift)))<.01);sea.setReduced(false);

  // Marks lie on the water, keep their size, and are handed back untouched.
  assert.equal(drone.footprint.geometry.type,'RingGeometry');assert.equal(drone.footprint.geometry.parameters.outerRadius,15);assert.equal(drone.ring.geometry.parameters.outerRadius,15.1);
  const shader={uniforms:{},vertexShader:'void main(){\n#include <project_vertex>\n}',fragmentShader:''};drone.ring.material.onBeforeCompile(shader);assert.match(shader.vertexShader,/afloat\.y \+= uRide/);assert.equal(shader.uniforms.uRide.value,1);
  const missile=s.missiles.get(1);missile.ring.removeFromParent();missile.area.removeFromParent();s.missiles.clear();sail(s,.1);

  // Off, and C, return every object.
  sea.setEnabled(false);assert.equal(ocean.mesh.material,hero.seaMaterial);assert.equal(drone.footprint.geometry.type,'CircleGeometry');assert.equal(shader.uniforms.uRide.value,0);assert(!sea.spray.points.visible);assert.equal(ocean.mesh.geometry.attributes.position.count,ocean.stats.surfaceVertices);
  const still=s.camera.position.y;s.sea.update(1/60,{x:5,z:-400,heading:0,speed:9,time:80},'playing');s.sea.holdCamera();const rested=s.camera.position.y;s.sea.update(1/60,{x:5,z:-400,heading:0,speed:9,time:80},'playing');assert.equal(s.camera.position.y,rested);assert(Math.abs(still-rested)<1);
  // Switching off gives the camera back at once; a camera the game has re-placed is left alone.
  sea.setEnabled(true);s.camera.position.y=11.5;sail(s,12);assert(Math.abs(sea.lift)>.01);sea.setEnabled(false);assert(Math.abs(s.camera.position.y-11.5)<1e-9);
  sea.setEnabled(true);sail(s,12);s.camera.position.y=11.5;sea.setEnabled(false);assert.equal(s.camera.position.y,11.5);
  sea.setEnabled(true);for(const f of s.followers)f(false);sea.setEnabled(false);assert.equal(ocean.mesh.material,ocean.material);
  assert(sea.stats.triangles<=(quality==='high'?101000:42000));sea.dispose();
  console.log(`PASS: ${quality} dynamic sea; landings in 40 s calm ${rows.calm.landings}, standard ${rows.standard.landings}, rough ${rows.rough.landings}; heave ${Object.values(rows).map(v=>v.heave.toFixed(2)).join(' / ')}.`);
}
// Motion may not depend on frame rate.
{const at=fps=>{const s=stage('high');return sail(s,20,{fps}).at(-1).bow;};const slow=at(30),fast=at(120);assert(Math.abs(slow-fast)<.2,`bow at 30 fps ${slow}, at 120 fps ${fast}`);}

for(const file of ['dist/sea-state.js','dist/sea-motion.js']){const source=fs.readFileSync(file,'utf8');assert.doesNotMatch(source,/fetch\s*\(|XMLHttpRequest|stepRun|createRun|localStorage|Math\.random|logic\.js/,file);assert.doesNotMatch(source,/\brun\.\w+\s*(=(?!=)|\+=|-=)/,'the run is never written');}
assert.doesNotMatch(fs.readFileSync('dist/sea-state.js','utf8'),/\bDate\b|performance|globalThis|import /,'the sea is a pure function of place and voyage time');
for(const file of ['dist/logic.js','dist/replay.js','dist/scoring.js','server/api.js'])assert.doesNotMatch(fs.readFileSync(file,'utf8'),/sea-state|sea-motion/,'gameplay does not know about the waves');
console.log('PASS: one sea for drawing and sampling; localhost-only, reversible, cosmetic.');
