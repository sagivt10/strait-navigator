import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from './dist/vendor/three.module.js';
import {createOcean} from './dist/ocean.js';
import {CAPTAIN_FACTOR,createHeroScene,installHeroScene} from './dist/hero-scene.js';
import {COURSE_LENGTH,DOCK,MISSILE_ZONES,channelAt} from './dist/logic.js';

// Nothing is created or hidden unless the localhost comparison is active.
assert.equal(installHeroScene(THREE,{comparison:null}),null);

const stage=quality=>{
  const scene=new THREE.Scene(),ocean=createOcean(THREE,{scene,quality}),captain=new THREE.Group(),harbor=new THREE.Group(),launcher=new THREE.Group(),shed=new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshBasicMaterial());
  captain.scale.setScalar(.8);harbor.add(shed);harbor.position.set(channelAt(-COURSE_LENGTH).center,0,-COURSE_LENGTH);scene.add(harbor,launcher);
  let follow;const comparison={attach(fn){follow=fn;fn(true);}};
  const hero=installHeroScene(THREE,{comparison,scene,ocean,captain,harbor,replaced:[launcher],channelAt,courseLength:COURSE_LENGTH,zones:MISSILE_ZONES,quality});
  return{scene,ocean,captain,harbor,launcher,shed,hero,show:value=>follow(value)};
};
for(const quality of ['high','mobile']){
  const s=stage(quality),{ocean,hero,captain}=s,original=ocean.material;
  // Same mesh, same vertex stage, same live uniforms: the hull rides the same waves.
  assert.notEqual(ocean.mesh.material,original);assert.equal(hero.seaMaterial.vertexShader,original.vertexShader);
  for(const key of Object.keys(ocean.uniforms))assert.equal(hero.seaMaterial.uniforms[key],ocean.uniforms[key],key);
  assert.match(hero.wake.material.vertexShader,/vec3 oceanWave\(vec2 p\)/);

  // The run is read only.
  const run=Object.freeze({x:0,z:8,heading:.2,speed:12});let time=0;
  const sail=(state,n)=>{for(let i=0;i<n;i++){time+=1/60;ocean.update(1/60,time,state,true);hero.update(1/60,time,state,true);}};
  for(let i=0;i<240;i++)sail(Object.freeze({x:-i*.04,z:8-i*.2,heading:.2,speed:12}),1);
  assert.equal(hero.wake.visible,true);assert.equal(ocean.wake.visible,false);
  for(const name of ['position','aWake'])assert(hero.wake.geometry.attributes[name].array.every(Number.isFinite),name);
  sail(run,1);assert.equal(hero.wake.visible,true,'a restart begins a fresh wake');
  hero.update(1/60,time,{...run,speed:0},false);

  // The captain's own reset cannot leave the scale half applied.
  captain.scale.setScalar(.8);sail(run,1);assert(Math.abs(captain.scale.x-.8*CAPTAIN_FACTOR)<1e-9);

  // Swapping back restores every original exactly.
  s.show(false);assert.equal(ocean.mesh.material,original);assert.equal(captain.scale.x,.8);assert(s.launcher.visible&&s.shed.visible&&!hero.root.visible);
  sail(run,20);assert.equal(captain.scale.x,.8);assert.equal(ocean.wake.visible,true);
  s.show(true);assert(!s.launcher.visible&&!s.shed.visible&&hero.root.visible);

  // Nothing solid may stand closer to the berth than the original pier fenders (2.27).
  const v=new THREE.Vector3(),port=hero.root.children.find(o=>o.name==='Harbour');let checked=0;
  for(const mesh of port.children)if(mesh.isMesh)for(let p=mesh.geometry.attributes.position,i=0;i<p.count;i++){v.fromBufferAttribute(p,i).add(port.position);assert(Number.isFinite(v.x+v.y+v.z));assert(!(Math.abs(v.x-DOCK.x)<2.27&&Math.abs(v.z-DOCK.z)<7),'berth stays clear');checked++;}
  const battery=hero.root.children.find(o=>o.name==='Launchers'),m=new THREE.Matrix4();assert.equal(battery.count,MISSILE_ZONES.length);
  MISSILE_ZONES.forEach((zone,n)=>{battery.getMatrixAt(n,m);const ch=channelAt(zone.z);for(let p=battery.geometry.attributes.position,i=0;i<p.count;i+=3){v.fromBufferAttribute(p,i).applyMatrix4(m);assert(Math.abs(v.x-ch.center)-ch.halfWidth>9,'launcher stays ashore');}});
  assert(hero.stats.triangles<90000,String(hero.stats.triangles));
  hero.dispose();assert.equal(ocean.mesh.material,original);assert(!s.scene.children.includes(hero.root));
  console.log(`PASS: ${quality} hero scene, ${Math.round(hero.stats.triangles)} triangles, ${checked} harbour vertices clear of the berth.`);
}
const source=fs.readFileSync('dist/hero-scene.js','utf8');
assert.doesNotMatch(source,/fetch\s*\(|XMLHttpRequest|stepRun|createRun|localStorage|Math\.random|addEventListener/);
assert.doesNotMatch(source,/\brun\.\w+\s*(=(?!=)|\+=|-=)/,'the run is never written');
console.log('PASS: hero scene is comparison-only, reversible and isolated from gameplay.');
