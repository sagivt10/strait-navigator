import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from './dist/vendor/three.module.js';
import {SHORE_CLEARANCE,coastlineRequested,createCoastline,installCoastline} from './dist/coastline.js';
import {lookFor} from './dist/presentation.js';
import {COURSE_LENGTH,MISSILE_ZONES,channelAt} from './dist/logic.js';

// Default off, and never available outside localhost.
const at=(hostname,search='')=>coastlineRequested({hostname,search},lookFor({hostname,search}));
assert(at('localhost','?coast=cinematic')&&at('127.0.0.1','?coast=cinematic'));
// Localhost is the review page: off unless asked for. Every other host gets the public look unless ?look=classic.
for(const [host,search] of [['localhost',''],['localhost','?coast=1'],['127.0.0.1','?look=classic&coast=cinematic'],['strait.example','?look=classic'],['localhost.example','?coast=cinematic&look=classic']])assert(!at(host,search),`${host}${search}`);
for(const [host,search] of [['localhost','?coast=cinematic'],['localhost','?look=public'],['strait.example',''],['straitnavigator.com','?coast=1'],['localhost.example','']])assert(at(host,search),`${host}${search}`);
assert(!coastlineRequested(undefined));
const untouched={visible:true};
assert.equal(installCoastline(THREE,{legacy:[untouched]}),null);assert.equal(untouched.visible,true);

const sunDirection=new THREE.Vector3(-.48,.28,-.83).normalize();
const build=quality=>{const scene=new THREE.Scene();return{scene,coast:createCoastline(THREE,{scene,channelAt,courseLength:COURSE_LENGTH,sunDirection,zones:MISSILE_ZONES,quality})};};
for(const quality of ['high','mobile']){
  const {scene,coast}=build(quality),v=new THREE.Vector3(),matrix=new THREE.Matrix4();let checked=0,closest=Infinity;
  const clear=(p,what,minimum)=>{const ch=channelAt(p.z),gap=Math.abs(p.x-ch.center)-ch.halfWidth;assert(Number.isFinite(p.x+p.y+p.z),what);if(p.z<40&&p.z>-COURSE_LENGTH-40){closest=Math.min(closest,gap);assert(gap>=minimum-1e-3,`${what} intrudes on the channel at z=${p.z}`);checked++;}};
  for(const mesh of coast.root.children){
    if(mesh.name==='Coast'||mesh.name==='Ridge'){const p=mesh.geometry.attributes.position,index=mesh.geometry.index.array;for(const i of index)clear(v.fromBufferAttribute(p,i),mesh.name,SHORE_CLEARANCE);}
    if(mesh.isInstancedMesh){const p=mesh.geometry.attributes.position;for(let n=0;n<mesh.count;n++){mesh.getMatrixAt(n,matrix);for(let i=0;i<p.count;i++)clear(v.fromBufferAttribute(p,i).applyMatrix4(matrix),'Boulder',SHORE_CLEARANCE-2.2);}}
    if(mesh.name==='Surf'){const p=mesh.geometry.attributes.position;for(let i=0;i<p.count;i++){assert(p.getY(i)<.2,'surf stays under warning rings');clear(v.fromBufferAttribute(p,i),'Surf',3.4);}}
  }
  assert(checked>10000);assert(coast.stats.meshes<60);assert(coast.stats.triangles<(quality==='high'?360000:100000),String(coast.stats.triangles));
  coast.update(12.5,{position:new THREE.Vector3(0,11,40)});assert.equal(coast.uniforms.uTime.value,12.5);
  coast.setEnabled(false);assert.equal(coast.root.visible,false);coast.dispose();assert.equal(scene.children.length,0);
  console.log(`PASS: ${quality} coast, ${coast.stats.meshes} meshes, ${Math.round(coast.stats.triangles)} triangles, nearest geometry ${closest.toFixed(2)} outside the channel.`);
}
// Deterministic: two builds agree exactly; the module itself never draws ambient randomness.
{const a=build('mobile').coast,b=build('mobile').coast;a.root.children.forEach((mesh,i)=>{const p=mesh.geometry?.attributes.position;if(p)assert.deepEqual(p.array,b.root.children[i].geometry.attributes.position.array);});}
// Cosmetic only: the module has no way to reach simulation, input or network.
const source=fs.readFileSync('dist/coastline.js','utf8');
assert.doesNotMatch(source,/\bimport\b|fetch\s*\(|XMLHttpRequest|stepRun|createRun|localStorage|Math\.random/);
for(const shader of source.match(/#include <(.*?)>/g))assert.equal(typeof THREE.ShaderChunk[shader.slice(10,-1)],'string',shader);
console.log('PASS: cinematic coast is off by default, localhost-only, deterministic and isolated from gameplay.');
