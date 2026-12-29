import {helmDrag,releaseCruise,resolveThrottle} from './touch-helm.js';
import {HULL_WIDTH_SCALE,HULL_LENGTH_SCALE} from './logic.js?v=21';
import {Season3LeaderboardClient} from './season3-leaderboard-client.js';
import {ReplayRecorder} from './season3-replay.js';
import {renderLiveScoreReport} from './live-score-view.js?v=21';
import {SCORING_RULES} from './scoring.js?v=21';
import {animateLeaderboardEntry} from './score-entry.js';
import {loadCaptainName,saveCaptainName} from './captain-name.js';
import * as THREE from './vendor/three.module.js';
import {GLTFLoader} from './vendor/GLTFLoader.js';
import {createOcean} from './ocean.js';
import {createAtmosphere} from './atmosphere.js';
import {installCoastline} from './coastline.js';
import {lookFor,isLocal} from './presentation.js';
import {installHeroScene} from './hero-scene.js';
import {installSeaMotion} from './sea-motion.js';
import {installSceneAssets} from './scene-assets.js';
import {installChaseCamera} from './chase-camera.js';
import {installIntroFilm} from './intro-film.js';
import {installImpactFeedback} from './impact-feedback.js';
import {installOrdnance} from './ordnance-visuals.js';
import {seaGLSL} from './sea-state.js';
import {createSupportVisuals} from './support-visuals.js?v=20';
import {createShieldVisuals} from './shield-visuals.js';
import {CaptainAnimator} from './captain-animation.js';
import {installCaptainModel,loadOptionalCaptain} from './captain-model.js';
import {HazardEffects} from './effects.js';
import {Soundscape} from './audio.js?v=8';
import {OpeningSpeech} from './opening-speech.js';
import {OPENING_QUOTE,ARCHIVE_QUOTES,QuoteDirector} from './quotes.js?v=19';
import {COURSE_LENGTH,MAX_HEALTH,SHIELD_DURATION,SHIELD_CHARGES,CHANNEL_HALF_WIDTH,DOCK,DRONES,MISSILE_ZONES,channelAt,createRun as createSeason2Run,droneAt,stepRun as stepSeason2Run,INTERCEPT_RANGE,selectInterceptTarget,fireIntercept} from './logic.js?v=21';
// Season 3 release candidate (M7): every voyage sails the Season 3 rules (mines, stored boost, no boost at the start),
// ranked on board v22-1 when the server offers it. A review voyage (local or the Wi-Fi review server, with ?s3= or ?hud=)
// keeps the prototype tools: variant panel, HUD switch, defeat shortcut, debug handle. Review voyages are always practice.
import * as Season3 from './season3-logic.js';
import {season3Variant,installSeason3Prototype,SEASON3_RELEASE} from './season3-prototype.js';
const season3Review=season3Variant(globalThis.location),season3=season3Review||SEASON3_RELEASE;let s3proto=null;
// HUD: Thumb Arc on touch, Classic with a mouse. Presentation only: it reads the run and calls the same actions.
import {hudChoice,installArcHud,installHudSelector,installReviewEnd} from './hud-arc.js';import {createDefeatCinematic,captainPose} from './defeat-cinematic.js';import {playSubmergedLine,applyUnderwaterAmbience,BUBBLE_FILE} from './defeat-audio.js';import {closeWeight,defeatFraming,victoryFraming,entryFraming,placeClose} from './ending-camera.js';
const hudReview=hudChoice(globalThis.location),hudProto=hudReview||hudChoice(globalThis.location,{release:true}),review=!!(season3Review||hudReview);let arcHud=null,reviewEnd=null,defeatFx=null,defeatDemo=null;
const createRun=options=>season3?Season3.createRun({...options,season3:season3.config}):createSeason2Run(options);
const stepRun=season3?Season3.stepRun:stepSeason2Run;
const $=id=>document.getElementById(id);
const leaderboardClient=new Season3LeaderboardClient();
let rankedChallenge=null,replayRecorder=null,rankedNoticeShown=false,starting=false,pauseAfterStart=false,voyageGeneration=0,rankedResult=null;
leaderboardClient.retryPending().then(results=>{const failed=results.filter(result=>result.status==='rejected');const notice=$('recovery-status');if(notice&&failed.length)notice.textContent=failed.map(result=>`A previous voyage was not saved: ${result.reason.message}`).join(' ');});
function rankMode(text){const el=$('rank-mode');if(el)el.textContent=text;}
function requestReset(withFilm=false){
 if(starting||!visualsReady)return;
 starting=true;pauseAfterStart=false;state='starting';clearControls();unlockSound();soundscape.pause();
 $('start').disabled=true;$('again').disabled=true;$('restart').disabled=true;rankMode('Connecting…');
 const generation=++voyageGeneration;
 // A static-only host remains playable, but is explicitly a practice game.
 const begin=review?null:leaderboardClient.begin(); // Review voyages (prototype variants and HUD switches) never ask for a ranked ticket.
 const complete=challenge=>{
  if(generation!==voyageGeneration)return;
  if(film&&film.when!=='off'&&(withFilm||film.when==='always'))rollFilm(challenge,generation);else launch(challenge);
 };
 if(begin&&typeof begin.then==='function')begin.then(complete,()=>complete(null));else complete(begin);
}
function launch(challenge){
 starting=false;$('start').disabled=false;$('restart').disabled=false;$('again').disabled=false;
 reset(challenge);if(pauseAfterStart||document.hidden)autoPause();
}
// The introduction plays on a stage copy of the run, before reset(). However it ends, the voyage starts from the same reset().
function rollFilm(challenge,generation){
 hazardEffects.reset();blast?.reset();ordnance?.reset();supportVisuals.reset();shieldVisuals.reset();captainAnimator.reset();setCelebrationView(false);cancelOpeningSpeech();stopMusic();
 run=createRun({supportSeed:0});state='cinematic';mooringLines.visible=false;ship.position.set(run.x,0,run.z);ship.rotation.set(0,0,0);resize();updateHUD();
 for(const id of ['overlay','result','pause'])$(id).classList.add('hidden');$('toast').classList.remove('show');if(chase)$('camera-toggle').textContent=chase.label;unlockSound();trumpReactUntil=time+2.2;
 film.play({onEnd(){
  if(generation!==voyageGeneration)return;
  const helm={keys:[...keys],held:[...held],joy,joyPointer,stick:$('stick').style.transform}; // a course already held during the countdown is kept
  launch(challenge);resize();if(state!=='playing')return;
  for(const k of helm.keys)keys.add(k);for(const k of helm.held)held.add(k);joy=helm.joy;joyPointer=helm.joyPointer;$('stick').style.transform=helm.stick;
 }});
 film.prime(()=>{sceneAssets.update(0,time,run,state);film.placeSea();renderer.render(scene,camera);});
}
function animateLiveEntry(options={}){
 return animateLeaderboardEntry($('score-report'),{...options,announcementText:rankedResult?.entry?`Your voyage ranks ${rankedResult.entry.rank} of ${rankedResult.board.total}.`:null});
}
function renderRankedResult(generation){
 if(generation!==voyageGeneration||!rankedResult)return;
 scoreEntry?.cancel();scoreEntry=null;
 renderLiveScoreReport($('score-report'),run,rankedResult);
 const retry=$('score-report').querySelector?.('.rank-retry');
 if(retry)retry.onclick=()=>saveRankedResult(generation);
 if(scoreRevealed)scoreEntry=animateLiveEntry({waitForVisibility:!celebrationResults});
}
function saveRankedResult(generation){
 if(generation!==voyageGeneration||!rankedResult?.pending)return;
 const item=rankedResult.pending;
 rankedResult.state='saving';rankedResult.message=null;renderRankedResult(generation);
 leaderboardClient.submit(item).then(result=>{
  if(generation!==voyageGeneration)return;
  rankedResult={state:'saved',board:result.board,entry:result.entry,verifiedRun:result.verifiedRun};renderRankedResult(generation);
 },error=>{
  if(generation!==voyageGeneration)return;
  const terminal=error.status>=400&&error.status<500&&error.status!==429;
  rankedResult.state=terminal?'rejected':'pending';
  rankedResult.message=terminal?'This voyage could not be ranked. Please start a new voyage.':item.persisted?'Not saved yet. Your replay is kept in this browser for another attempt. Retry while the ticket is valid.':'Not saved yet. Browser storage is unavailable. Keep this tab open and retry saving.';
  renderRankedResult(generation);
 });
}
function finishRanking(){
 const generation=voyageGeneration,replay=replayRecorder?.snapshot();
 rankedResult={state:'practice',message:replayRecorder?.error||null};
 if(rankedChallenge&&replay){
  rankedResult={state:'saving',pending:leaderboardClient.queue(rankedChallenge,run.playerName,replay)};
  saveRankedResult(generation);
 }else{
  renderRankedResult(generation);
  if(!review)leaderboardClient.board().then(board=>{if(generation===voyageGeneration&&rankedResult?.state==='practice'){rankedResult.board=board;renderRankedResult(generation);}},()=>{});
 }
}

let renderer;
try{renderer=new THREE.WebGLRenderer({canvas:$('sea'),antialias:true,alpha:false,powerPreference:'high-performance'});}catch(e){$('fallback').classList.remove('hidden');throw e;}
renderer.setPixelRatio(Math.min(devicePixelRatio,1.8));renderer.setSize(innerWidth,innerHeight);renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.15;
const scene=new THREE.Scene();scene.background=new THREE.Color('#9cbdc8');scene.fog=new THREE.FogExp2('#9cbdc8',.0027);
const camera=new THREE.PerspectiveCamera(56,innerWidth/innerHeight,.2,2200);camera.position.set(0,11.5,36);const cameraTarget=new THREE.Vector3(0,2,-19);camera.lookAt(cameraTarget);
const hemisphere=new THREE.HemisphereLight(0xc7e8e7,0x233330,2.0);scene.add(hemisphere);const sun=new THREE.DirectionalLight(0xffeac2,3.2);sun.position.set(-80,150,80);scene.add(sun);
const waterUniforms={time:{value:0},sun:{value:new THREE.Vector3(-.4,.8,.35)}};
const waterMaterial=new THREE.ShaderMaterial({uniforms:waterUniforms,vertexShader:`varying vec3 vWorld; varying vec3 vNorm; uniform float time; void main(){vec3 p=position;float t=time;float a=p.x*.10+t*.65;float b=p.z*.13-t*.7;float c=(p.x+p.z)*.22+t*.8;p.y+=sin(a)*.32+sin(b)*.22+sin(c)*.08;vNorm=normalize(vec3(-cos(a)*.032-cos(c)*.0176,1.,-cos(b)*.0286-cos(c)*.0176));vWorld=(modelMatrix*vec4(p,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.);}`,fragmentShader:`varying vec3 vWorld;varying vec3 vNorm;uniform float time;uniform vec3 sun;void main(){vec3 n=normalize(vNorm);vec3 eye=normalize(cameraPosition-vWorld);float fres=pow(1.-max(dot(eye,n),0.),3.);float spec=pow(max(dot(reflect(-sun,n),eye),0.),130.);float swell=sin(vWorld.x*.32+time*.8)*sin(vWorld.z*.23-time*.6);vec3 col=mix(vec3(.026,.205,.255),vec3(.105,.38,.43),.45+swell*.12);col=mix(col,vec3(.47,.68,.71),fres*.72);col+=vec3(.98,.88,.65)*spec*.8;float glint=pow(max(0.,sin(vWorld.x*1.6+vWorld.z*1.8+time)*sin(vWorld.z*1.9-time)),12.);col+=glint*.018;float fog=1.-exp(-length(cameraPosition-vWorld)*.0014);col=mix(col,vec3(.5,.68,.7),fog);gl_FragColor=vec4(col,1.);}`});
const waterGeo=new THREE.PlaneGeometry(3800,3800,200,200);waterGeo.rotateX(-Math.PI/2);const sea=new THREE.Mesh(waterGeo,waterMaterial);sea.position.y=-.38;sea.position.z=-COURSE_LENGTH*.5;scene.add(sea);
const ocean=createOcean(THREE,{scene,waterLevel:-.38,quality:innerWidth<600?'mobile':'high'});const atmosphere=createAtmosphere(THREE,{scene,sunDirection:ocean.sunDirection});let visualMode='B';sun.shadow.mapSize.set(innerWidth<600?512:1024,innerWidth<600?512:1024);sun.shadow.camera.left=sun.shadow.camera.bottom=-18;sun.shadow.camera.right=sun.shadow.camera.top=18;sun.shadow.camera.near=1;sun.shadow.camera.far=180;sun.shadow.bias=-.0005;sun.shadow.normalBias=.025;sun.shadow.camera.updateProjectionMatrix();scene.add(sun.target);

function mat(color,extra={}){return new THREE.MeshStandardMaterial({color,roughness:.78,metalness:.05,...extra});}
const white=mat('#e5e4d4'),hullMat=mat('#143d49',{metalness:.35,roughness:.42}),deckMat=mat('#c2c4b3'),glass=mat('#173640',{roughness:.18,metalness:.65}),dark=mat('#122b33'),orange=mat('#eb8e48');
function box(g,x,y,z,w,h,d,m){const o=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),m);o.position.set(x,y,z);g.add(o);return o;}
function cylinder(g,x,y,z,rt,rb,h,m,segments=12){const o=new THREE.Mesh(new THREE.CylinderGeometry(rt,rb,h,segments),m);o.position.set(x,y,z);g.add(o);return o;}
function hull(){const outline=[[0,-5.8],[1.9,-3.1],[2.3,1.4],[2,4.8],[-2,4.8],[-2.3,1.4],[-1.9,-3.1]],pos=[],colors=[];let n=outline.length;for(let i=0;i<n;i++){let a=outline[i],b=outline[(i+1)%n];for(const p of [[a[0],1.5,a[1]],[b[0],1.5,b[1]],[b[0]*.75,-.4,b[1]*.88],[a[0],1.5,a[1]],[b[0]*.75,-.4,b[1]*.88],[a[0]*.75,-.4,a[1]*.88],[0,1.5,0],[b[0],1.5,b[1]],[a[0],1.5,a[1]]])pos.push(...p);}const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.computeVertexNormals();return new THREE.Mesh(g,hullMat);}
const ship=new THREE.Group();ship.add(hull());box(ship,0,1.51,.6,3.65,.18,6.8,deckMat);box(ship,0,2.15,.3,2.9,1.2,3.4,white);box(ship,0,2.9,-.15,2.75,.9,2.4,white);box(ship,0,3.05,-1.37,2.4,.48,.08,glass);box(ship,1.4,3.02,-.15,.06,.5,2,glass);box(ship,-1.4,3.02,-.15,.06,.5,2,glass);box(ship,0,3.49,-.15,3.15,.14,2.8,white);box(ship,0,1.8,3.5,2.6,.5,1.6,orange);cylinder(ship,.55,4.6,.3,.07,.1,2.2,white,8);box(ship,.55,5.45,.3,1.7,.12,.2,white);cylinder(ship,-.5,3.8,.5,.25,.32,.7,dark);cylinder(ship,0,1.9,-3.7,.14,.14,.65,white,8);box(ship,0,2.2,-3.7,1.7,.08,.08,white);
for(let s of [-1,1]){for(let z of [-3,-1.5,1.2,2.7,4.1])cylinder(ship,s*1.95,1.95,z,.035,.035,.9,white,5);box(ship,s*1.95,2.4,1,0.045,.045,6.8,white);const ring=new THREE.Mesh(new THREE.TorusGeometry(.34,.11,6,16),orange);ring.position.set(s*1.5,2.4,1.5);ring.rotation.y=Math.PI/2;ship.add(ring);}scene.add(ship);
const proceduralShipParts=ship.children.slice();
ship.scale.set(HULL_WIDTH_SCALE,1,HULL_LENGTH_SCALE);
// Small stern pennant; CanvasTexture keeps the model self-contained.
{
 const c=document.createElement('canvas');c.width=76;c.height=40;const g=c.getContext('2d');
 for(let i=0;i<13;i++){g.fillStyle=i%2?'#f5f4ed':'#b62534';g.fillRect(0,i*40/13,76,Math.ceil(40/13));}
 g.fillStyle='#254570';g.fillRect(0,0,31,22);
 g.fillStyle='#f9f8ef';for(let row=0;row<4;row++)for(let col=0;col<6;col++)g.fillRect(2+col*4.7,2+row*5,1.5,1.5);
 const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;
 const pole=new THREE.Mesh(new THREE.CylinderGeometry(.031,.031,1.6,6),new THREE.MeshStandardMaterial({color:'#c8c4ad'}));
 pole.position.set(1.18,2.45,4.0);ship.add(pole);
 const pennant=new THREE.Mesh(new THREE.PlaneGeometry(1.04,.55),new THREE.MeshBasicMaterial({map:t,side:THREE.DoubleSide}));
 pennant.position.set(1.69,3.0,4.0);pennant.rotation.y=.22;ship.add(pennant);
}

const captain=new THREE.Group(),skin=mat('#dca47f'),hairMat=mat('#dfba63'),suit=mat('#152936'),tieMat=mat('#c43430'),shoe=mat('#182127');
function ellipsoid(g,x,y,z,rx,ry,rz,m){const o=new THREE.Mesh(new THREE.SphereGeometry(1,24,16),m);o.position.set(x,y,z);o.scale.set(rx,ry,rz);g.add(o);return o;}
box(captain,-.39,.2,-.1,.55,.35,.95,shoe);box(captain,.39,.2,-.1,.55,.35,.95,shoe);box(captain,-.39,.89,0,.5,1.15,.56,suit);box(captain,.39,.89,0,.5,1.15,.56,suit);const jacket=ellipsoid(captain,0,2.05,0,.95,.88,.51,suit);box(captain,0,2.35,-.48,.44,1.05,.04,white);const tie=new THREE.Mesh(new THREE.ConeGeometry(.19,.95,4),tieMat);tie.rotation.z=Math.PI;tie.position.set(0,2.17,-.54);captain.add(tie);ellipsoid(captain,0,3.28,-.03,.73,.83,.67,skin);ellipsoid(captain,0,3.25,-.68,.18,.17,.19,skin);ellipsoid(captain,-.74,3.28,0,.13,.2,.15,skin);ellipsoid(captain,.74,3.28,0,.13,.2,.15,skin);const hairTop=ellipsoid(captain,-.08,3.96,-.03,.83,.29,.7,hairMat);hairTop.rotation.z=-.12;const swoop=ellipsoid(captain,-.17,3.84,-.48,.75,.22,.36,hairMat);swoop.rotation.z=-.18;box(captain,-.28,3.43,-.665,.15,.07,.045,dark);box(captain,.28,3.43,-.665,.15,.07,.045,dark);box(captain,0,3.02,-.67,.3,.045,.025,mat('#a16851'));for(const side of[-1,1]){const brow=box(captain,side*.28,3.58,-.65,.32,.055,.04,hairMat);brow.rotation.z=side*.1;}
const captainArms=[];for(const side of[-1,1]){const a=new THREE.Group();a.position.set(side*.86,2.57,0);box(a,side*.07,-.46,0,.4,1.03,.48,suit);box(a,side*.07,-1.02,-.1,.4,.35,.45,white);ellipsoid(a,side*.07,-1.25,-.13,.25,.29,.25,skin);captain.add(a);captainArms.push(a);}captain.scale.setScalar(.8);captain.position.set(0,1.65,3.0);ship.add(captain);
let captainAnimator=new CaptainAnimator({root:captain,captainArms});const captainAnimationState={state:'intro',speech:0};

// Procedural coastal world, with no external assets.
let seed=83;function random(){seed=(seed*16807)%2147483647;return(seed-1)/2147483646;}
function rockTexture(){const canvas=document.createElement('canvas');canvas.width=128;canvas.height=128;const ctx=canvas.getContext('2d');ctx.fillStyle='#8b8d83';ctx.fillRect(0,0,128,128);for(let i=0;i<6000;i++){let v=Math.floor(85+random()*90);ctx.fillStyle=`rgba(${v},${v+3},${v-5},${.05+random()*.3})`;ctx.fillRect(random()*128,random()*128,1+random()*6,.5+random()*3);}const tex=new THREE.CanvasTexture(canvas);tex.wrapS=tex.wrapT=THREE.RepeatWrapping;tex.repeat.set(2,2);tex.colorSpace=THREE.SRGBColorSpace;return tex;}
const rockMap=rockTexture(),rockMats=['#8d9488','#a3a38e','#b0ad99','#7e8d7a'].map(c=>mat(c,{map:rockMap,roughness:1}));const grass=mat('#737e57',{roughness:1});
const legacyCoastStart=scene.children.length;
// A phone held sideways is wider than 600 px but is still a phone.
const comparisonQuality=innerWidth<600||innerHeight<600&&globalThis.matchMedia?.('(pointer:coarse)')?.matches?'mobile':'high';
for(let side of [-1,1])for(let i=0;i<130;i++){const radius=11+random()*20,height=18+random()*40,z=50-i*15+random()*7,ch=channelAt(z);let x=ch.center+side*(ch.halfWidth+radius*1.9+random()*22);const rock=new THREE.Mesh(new THREE.IcosahedronGeometry(radius,2),rockMats[i%4]);rock.position.set(x,height*.21-5,z);rock.scale.set(1.3+random(),height/radius,1.3);rock.rotation.set(random()*.35,random()*Math.PI,random()*.2);const bounds=new THREE.Box3().setFromObject(rock);const edge=side>0?bounds.min.x-ch.center:ch.center-bounds.max.x;if(edge<ch.halfWidth+9){x+=side*(ch.halfWidth+9-edge);rock.position.x=x;}scene.add(rock);if(i%3===0){const top=new THREE.Mesh(new THREE.IcosahedronGeometry(radius*.7,1),grass);top.scale.set(1.3,.32,1);top.position.set(x,height*.65-3,z);scene.add(top);}}
// Cinematic coast: the public look, or asked for on localhost (?coast=cinematic, then C). Null with ?look=classic.
const coastline=installCoastline(THREE,{look:lookFor(),scene,legacy:scene.children.slice(legacyCoastStart),channelAt,courseLength:COURSE_LENGTH,sunDirection:ocean.sunDirection,zones:MISSILE_ZONES,quality:comparisonQuality});
const harbor=new THREE.Group(),concrete=mat('#a7a998',{roughness:.96}),pierTrim=mat('#697d7b'),rubber=mat('#17252a',{roughness:.9}),brass=mat('#a5a27d',{metalness:.65,roughness:.4});
box(harbor,47,-1.7,-56,78,5,38,mat('#777f6f'));box(harbor,47,1.35,-56,78,1.2,38,concrete);box(harbor,22,-.3,-18,18,3.4,60,pierTrim);box(harbor,22,1.65,-18,18,.45,61,concrete);
for(let z=-44;z<=8;z+=4){box(harbor,22,1.9,z,17.8,.018,.035,mat('#7b8d86'));box(harbor,13.25,1.92,z,1.1,.02,1.8,z%8===0?orange:white);}
for(const z of[-5,-17,-29,-41]){cylinder(harbor,14.7,2.35,z,.22,.28,.85,brass,12);box(harbor,14.7,2.65,z,.7,.18,.2,brass);const fender=cylinder(harbor,12.77,.75,z,.5,.5,2,rubber,16);fender.rotation.z=.08;}
for(const z of[-44,-32,-20,-8,4]){cylinder(harbor,30.4,2.7,z,.055,.055,1.65,white,8);box(harbor,30.4,3.5,z-5,.06,.06,10,white);}
for(const z of[-37,-7]){cylinder(harbor,28.5,5.0,z,.12,.17,6,white,10);box(harbor,28.0,8.0,z,1.6,.16,.5,white);const light=new THREE.Mesh(new THREE.SphereGeometry(.22,12,8),new THREE.MeshBasicMaterial({color:'#ffe2a2'}));light.position.set(27.5,7.85,z);harbor.add(light);}
box(harbor,42,6.3,-59,22,10,18,mat('#b6baa9'));box(harbor,42,11.5,-59,24,.6,20,mat('#536d70'));box(harbor,41.5,4.8,-49.9,5.8,6.1,.08,dark);for(const x of[34,49])box(harbor,x,8.3,-49.85,4,2,.1,glass);for(const x of[61,67])for(const z of[-44,-50])box(harbor,x,3.2,z,4.5,3,4,mat(x===61?'#8b9f9d':'#b4a389'));
cylinder(harbor,-24,9,-49,1.3,2.1,18,white,20);cylinder(harbor,-24,18.3,-49,2.1,2.1,1.1,orange,20);cylinder(harbor,-24,19.6,-49,1.5,1.5,1.5,glass,20);cylinder(harbor,-24,20.8,-49,0,2.2,1.2,white,20);const lamp=new THREE.Mesh(new THREE.SphereGeometry(.7,12,8),new THREE.MeshBasicMaterial({color:'#fff1b8'}));lamp.position.set(-24,19.5,-49);harbor.add(lamp);
const signCanvas=document.createElement('canvas');signCanvas.width=512;signCanvas.height=128;const signCtx=signCanvas.getContext('2d');signCtx.fillStyle='#15343b';signCtx.fillRect(0,0,512,128);signCtx.fillStyle='#dcebc8';signCtx.textAlign='center';signCtx.font='bold 54px Arial';signCtx.fillText('HARBOR 01',256,83);const signTex=new THREE.CanvasTexture(signCanvas);signTex.colorSpace=THREE.SRGBColorSpace;const sign=new THREE.Mesh(new THREE.PlaneGeometry(12,3),new THREE.MeshBasicMaterial({map:signTex}));sign.position.set(42,12.4,-48.8);harbor.add(sign);
harbor.position.set(channelAt(-COURSE_LENGTH).center,0,-COURSE_LENGTH);scene.add(harbor);
const mooringLines=new THREE.Group();for(const offset of[-3,3]){const points=[new THREE.Vector3(DOCK.x+2.25,1.6,DOCK.z+offset),new THREE.Vector3(DOCK.x+3.15,1.35,DOCK.z+offset),new THREE.Vector3(channelAt(-COURSE_LENGTH).center+14.7,2.65,offset<0?-COURSE_LENGTH-17:-COURSE_LENGTH-5)];const rope=new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points),12,.04,6,false),mat('#c0b195'));mooringLines.add(rope);}mooringLines.visible=false;scene.add(mooringLines);
function buoy(x,z,color){const b=new THREE.Group();cylinder(b,0,.4,0,.6,1.1,.8,mat(color));cylinder(b,0,1.7,0,.1,.17,2.4,white,6);const m=new THREE.Mesh(new THREE.SphereGeometry(.3,8,6),new THREE.MeshBasicMaterial({color}));m.position.y=2.9;b.add(m);b.position.set(x,0,z);scene.add(b);return b;}
const buoys=[];for(const z of [16,-200,-460,-700,-950,-1200,-1450,-1700,-1800]){const ch=channelAt(z);buoys.push(buoy(ch.center-ch.halfWidth-1,z,'#e77e66'),buoy(ch.center+ch.halfWidth+1,z,'#c5e7a4'));}buoys.push(buoy(channelAt(-COURSE_LENGTH).center-25,-COURSE_LENGTH,'#e77e66'),buoy(channelAt(-COURSE_LENGTH).center+25,-COURSE_LENGTH,'#c5e7a4'));
const goalLight=new THREE.Mesh(new THREE.PlaneGeometry(46,2),new THREE.MeshBasicMaterial({color:'#baf198',transparent:true,opacity:.24,side:THREE.DoubleSide,depthWrite:false}));goalLight.rotation.x=-Math.PI/2;goalLight.position.set(channelAt(-COURSE_LENGTH).center,.2,-COURSE_LENGTH);scene.add(goalLight);
const droneModels=[];
function makeDrone(d){const g=new THREE.Group(),shell=mat('#24383f',{metalness:.55,roughness:.4});const body=new THREE.Mesh(new THREE.SphereGeometry(1,20,12),shell);body.scale.set(2,.65,1.1);g.add(body);box(g,0,-.35,0,1.3,.8,1.6,dark);const rotors=[];for(const x of[-2.7,2.7])for(const z of[-1.8,1.8]){const arm=box(g,x/2,0,z/2,Math.hypot(x,z),.16,.18,shell);arm.rotation.y=-Math.atan2(z,x);cylinder(g,x,.2,z,.3,.3,.5,shell,10);const rotor=box(g,x,.5,z,2.8,.035,.18,dark);rotors.push(rotor);const disc=new THREE.Mesh(new THREE.CircleGeometry(1.5,24),new THREE.MeshBasicMaterial({color:'#b6c6c5',transparent:true,opacity:.12,side:THREE.DoubleSide,depthWrite:false}));disc.rotation.x=-Math.PI/2;disc.position.set(x,.52,z);g.add(disc);}const light=new THREE.Mesh(new THREE.SphereGeometry(.24,12,8),new THREE.MeshBasicMaterial({color:'#ff6b50'}));light.position.set(0,-.7,-.85);g.add(light);if(d.pair){box(g,0,.55,0,2.6,.12,.45,orange);const c=document.createElement('canvas');c.width=96;c.height=64;const ct=c.getContext('2d');ct.fillStyle='#ffcc83';ct.font='bold 40px Arial';ct.textAlign='center';ct.fillText('×2',48,46);const label=new THREE.Sprite(new THREE.SpriteMaterial({map:new THREE.CanvasTexture(c),depthTest:false}));label.position.y=2.7;label.scale.set(4.8,3.2,1);g.add(label);}scene.add(g);
const beam=new THREE.Mesh(new THREE.ConeGeometry(d.radius,d.height,48,1,true),new THREE.MeshBasicMaterial({color:'#f0b780',transparent:true,opacity:.105,side:THREE.DoubleSide,depthWrite:false}));scene.add(beam);const footprint=new THREE.Mesh(new THREE.CircleGeometry(d.radius,64),new THREE.MeshBasicMaterial({color:'#e76b44',transparent:true,opacity:.15,side:THREE.DoubleSide,depthWrite:false}));footprint.rotation.x=-Math.PI/2;footprint.position.y=.28;scene.add(footprint);const ring=new THREE.Mesh(new THREE.RingGeometry(d.radius-.12,d.radius+.12,80),new THREE.MeshBasicMaterial({color:'#f5bc8e',transparent:true,opacity:.72,side:THREE.DoubleSide,depthWrite:false}));ring.rotation.x=-Math.PI/2;ring.position.y=.3;scene.add(ring);const sweep=new THREE.Mesh(new THREE.PlaneGeometry(d.radius*2,.28),new THREE.MeshBasicMaterial({color:'#ffd6aa',transparent:true,opacity:.5,side:THREE.DoubleSide,depthWrite:false}));sweep.rotation.x=-Math.PI/2;sweep.position.y=.31;scene.add(sweep);return{g,beam,footprint,ring,sweep,rotors,d,light};}
for(const d of DRONES)droneModels.push(makeDrone(d));
let exteriorModel=null,visualsReady=typeof window==='undefined';const hazardEffects=new HazardEffects(scene),soundscape=new Soundscape(),supportVisuals=createSupportVisuals(THREE,{scene}),shieldVisuals=createShieldVisuals(THREE,{scene});
let run=createRun(),state='intro',previousState='intro',time=0,last=performance.now(),farCamera=false,soundOn=true,toastUntil=0;const keys=new Set(),held=new Set();let joy={throttle:0,steer:0},joyPointer=null,cruiseThrottle=0;const effects=[];function stopMusic(){soundscape.stopMusic();}let lastWake=0,lastWarning=-100,lastAlert=-100,finishShown=false,celebrationAt=-100,celebrationFinishAt=-100,shownHit=0,lastMissileId=0,trumpReactUntil=0,shownDodges=0,shownMissileDodges=0,endQuotePlayed=false,pendingSetbackAt=Infinity,finaleAudioPlaying=false,finaleAudioToken=0,lateNoticeShown=false,interceptSplashed=false,pendingWar=null,shownSupportDispatched=0,shownSupportDelivered=0,shownSupportCollected=0,shownShieldIntercepted=0,lastDropId=null,healedUntil=-100;let scoreEntry=null,scoreRevealed=false,celebrationResults=false;const openingSpeech=new OpeningSpeech(),quoteDirector=new QuoteDirector(),archiveBuffers=new Map(),archiveLoads=new Set();
function beep(freq=550,dur=.2,vol=.1){if(soundOn)soundscape.tone(freq,dur,vol);}
function unlockSound(){const result=soundscape.unlock();result.then(ok=>{if(!ok||typeof window==='undefined')return;for(const clip of [OPENING_QUOTE,...Object.values(ARCHIVE_QUOTES),...(defeatFx?[{id:'bubble',file:BUBBLE_FILE}]:[])]){if(archiveBuffers.has(clip.id)||archiveLoads.has(clip.id))continue;archiveLoads.add(clip.id);fetch('./'+clip.file).then(response=>{if(!response.ok)throw new Error('Archive audio unavailable');return response.arrayBuffer();}).then(data=>soundscape.ctx.decodeAudioData(data)).then(buffer=>archiveBuffers.set(clip.id,buffer)).catch(()=>{}).finally(()=>archiveLoads.delete(clip.id));}});return result;}
// A new voyage reserves one short opening line, without delaying sailing.
function updateOpeningSpeech(){
 if(state!=='playing'||run.state!=='playing'||!soundOn){cancelOpeningSpeech(true);return false;}
 const accepted=openingSpeech.tick(run.time,{
  allowed:state==='playing'&&run.state==='playing'&&soundOn,
  buffer:archiveBuffers.get(OPENING_QUOTE.id),
  play:(buffer,onEnded)=>soundscape.playClip(buffer,onEnded)
 });
 if(accepted){toast(`Trump, archive clip: “${OPENING_QUOTE.text}”`);toastUntil=Math.max(toastUntil,time+OPENING_QUOTE.duration+.3);}
 return accepted;
}
function cancelOpeningSpeech(stop=false){const playing=openingSpeech.playing;openingSpeech.cancel();if(stop&&playing)soundscape.stopVoices();}
function archiveMoment(event){updateOpeningSpeech();if(openingSpeech.busy(run.time))return false;if(event!=='victory'&&(state!=='playing'||run.state!=='playing'))return false;if(event!=='incomingMissile'&&run.missiles.some(m=>!m.resolved))return false;const finale=event==='victory';let token=0;const clip=quoteDirector.choose(event,run.time,candidate=>{if(!soundOn||!archiveBuffers.has(candidate.id))return false;token=finale?finaleAudioToken+1:0;try{return soundscape.playClip(archiveBuffers.get(candidate.id),finale?()=>{if(token!==finaleAudioToken)return;finaleAudioPlaying=false;celebrationFinishAt=Math.max(celebrationAt+10,time+.5);}:null);}catch{return false;}});if(!clip)return false;toast(`${event==='setback'?'Ship hit · ':''}Trump, archive clip: “${clip.text}”`);toastUntil=Math.max(toastUntil,time+clip.duration+.3);if(finale){finaleAudioToken=token;finaleAudioPlaying=true;celebrationFinishAt=Math.max(celebrationAt+10,time+(archiveBuffers.get(clip.id).duration||clip.duration)+.5);}return true;}
function retryFirstWarning(){if(!pendingWar)return;if(state!=='playing'||run.state!=='playing'||!soundOn||run.time>=pendingWar.expiresAt||!run.missiles.some(m=>m.id===pendingWar.missileId&&!m.resolved)){pendingWar=null;return;}if(archiveMoment('incomingMissile'))pendingWar=null;}

function toast(text){trumpReactUntil=time+3;$('toast').textContent=text;$('toast').classList.add('show');toastUntil=time+3;}
function tryIntercept(){if(state!=='playing')return false;const id=selectInterceptTarget(run);if(!fireIntercept(run)){toast(run.interceptsLeft?'No eligible drone in intercept range.':'No intercepts left. Collect a supply crate to reload.');return false;}replayRecorder?.intercept();interceptSplashed=false;beep(1050,.16,.07);toast(`Drone ${id+1} intercepted. ${run.interceptsLeft} remaining.`);updateHUD();return true;}
function tryBoost(){if(!season3?.config.storedBoost||state!=='playing')return false;const reason=Season3.boostBlockReason(run);if(!Season3.activateBoost(run)){toast(reason==='empty'?'No boost stored. Collect a boost crate.':reason==='active'?'Boost already running.':reason==='reverse'?'Sail forward to boost.':'Boost unavailable.');return false;}replayRecorder?.boost();beep(820,.18,.08);toast(`Boost on for 8 seconds. ${run.boostCharges} stored.`);updateHUD();return true;}
const supplyType=kind=>kind==='boost'?(season3?.config.storedBoost?'Boost +1':'Speed ×2'):kind==='health'?'Life +1':kind==='shield'?'Iron Dome ×2':'Intercept +1';
function updateSupportHUD(){
  const destination=run.supportDrop||run.supportPending,boost=Math.max(0,run.boostUntil-run.time);
  const shield=Math.max(0,run.shieldUntil-run.time),shieldActive=shield>0&&run.shieldCharges>0;
  const recent=!!run.lastSupportPickup&&run.time-run.lastSupportPickup.at<2.8;
  const active=state==='playing'||state==='paused'||state==='help';
  const visible=active&&(!!destination||boost>0||shieldActive||recent);
  $('supply-cue').classList.toggle('hidden',!visible);if(!visible)return;
  const kind=destination?.kind||(shieldActive?'shield':boost>0?'boost':run.lastSupportPickup?.kind);
  $('supply-cue').classList.toggle('ammo',kind==='intercept');$('supply-cue').classList.toggle('health',kind==='health');$('supply-cue').classList.toggle('shield',kind==='shield');
  if(destination){
    const dx=destination.x-run.x,dz=destination.z-run.z,distance=Math.round(Math.hypot(dx,dz));
    const angle=Math.atan2(dx,-dz)+run.heading,arrows=['↑','↗','→','↘','↓','↙','←','↖'];
    const direction=arrows[(Math.round(angle/(Math.PI/4))%8+8)%8];
    $('supply-label').textContent=`${direction} Crate ${distance} m`;
    $('supply-status').textContent=run.supportPending?`${supplyType(destination.kind)} · Dropping`:`${supplyType(destination.kind)} · ${Math.ceil(Math.max(0,destination.expiresAt-run.time))}s left`;
  }else if(boost>0){$('supply-label').textContent=season3?.config.storedBoost?'Boost active':'Speed ×2';$('supply-status').textContent=`${Math.ceil(boost)}s remaining`;}
  else if(shieldActive){$('supply-label').textContent='Iron Dome active';$('supply-status').textContent=`${run.shieldCharges}/${SHIELD_CHARGES} shots · ${Math.ceil(shield)}s left`;}
  else{$('supply-label').textContent='Crate collected';$('supply-status').textContent=supplyType(run.lastSupportPickup.kind);}
  $('supply-points').classList.toggle('hidden',!destination&&!recent);
  $('supply-points').textContent=recent?`+${SCORING_RULES.pointsPerSupply} points`:`Collect +${SCORING_RULES.pointsPerSupply} pts`;
  $('shield-status').classList.toggle('hidden',!shieldActive||!destination&&boost<=0);
  $('shield-status').textContent=`Shield ${run.shieldCharges}/${SHIELD_CHARGES} · ${Math.ceil(shield)}s`;
  $('supply-cue').setAttribute('aria-label',[ $('supply-label').textContent,$('supply-status').textContent,destination||recent?$('supply-points').textContent:'',shieldActive?`Automatic missile shield: ${run.shieldCharges} shots, ${Math.ceil(shield)} seconds remaining`:''].filter(Boolean).join('. '));
}
function updateSupportFeedback(){
  if(state!=='playing')return;
  const dispatched=run.supportDispatched>shownSupportDispatched,delivered=run.supportDelivered>shownSupportDelivered,collected=run.supportCollected>shownSupportCollected;
  const intercepted=run.missilesIntercepted-shownShieldIntercepted;
  const expired=lastDropId!==null&&!run.supportDrop&&!run.supportPending&&!collected;
  shownSupportDispatched=run.supportDispatched;shownSupportDelivered=run.supportDelivered;shownSupportCollected=run.supportCollected;shownShieldIntercepted=run.missilesIntercepted;lastDropId=run.supportDrop?.id??null;
  if(collected&&run.lastSupportPickup.kind==='health')healedUntil=time+2;
  // Preserve spoken captions and missile warnings. Point feedback also remains in the edge HUD.
  const canToast=!openingSpeech.busy(run.time)&&run.time>=quoteDirector.activeUntil&&!run.missiles.some(m=>!m.resolved);
  if(intercepted>0){beep(1400,.16,.05);if(canToast)toast(`Iron Dome: ${intercepted===1?'missile intercepted':`${intercepted} missiles intercepted`}. ${run.shieldCharges} ${run.shieldCharges===1?'shot':'shots'} left.`);}
  else if(collected){
    beep(1140,.22,.06);
    const reward=run.lastSupportPickup.kind==='boost'?(season3?.config.storedBoost?`Boost stored (${run.boostCharges}). Tap Boost or press Space.`:'Double speed for 8 seconds.'):run.lastSupportPickup.kind==='health'?'One life restored.':run.lastSupportPickup.kind==='shield'?`Iron Dome: ${SHIELD_CHARGES} automatic shots for ${SHIELD_DURATION} seconds.`:'One extra intercept.';
    if(canToast)toast(`Crate collected! +${SCORING_RULES.pointsPerSupply} points. ${reward}`);
  }
  else if(delivered){beep(620,.12,.04);if(canToast)toast(`Crate in the water. Collect it for +${SCORING_RULES.pointsPerSupply} points.`);}
  else if(dispatched){beep(920,.14,.05);if(canToast)toast('Supply drop ahead. Collect it or keep sailing.');}
  else if(expired&&canToast)toast('The crate drifted away. Catch the next one before it expires.');
}
function format(s){return`${String(Math.floor(s/60)).padStart(2,'0')}:${String(Math.floor(s%60)).padStart(2,'0')}`;}
function clearControls(){keys.clear();held.clear();joy={throttle:0,steer:0};joyPointer=null;setCruise(0);$('stick').style.transform='translate(0px,0px)';for(const b of document.querySelectorAll('[data-control]'))b.classList.remove('held');}
function reset(challenge=null){if(!visualsReady)return;endLens=0;rankedChallenge=challenge;replayRecorder=challenge?new ReplayRecorder():null;rankedNoticeShown=false;rankedResult=null;rankMode(challenge?'Ranked voyage':season3Review?`Practice · S3 ${season3.variant}`:hudReview?`Practice · ${hudProto.hud} HUD`:'Practice only');s3proto?.reset();cancelOpeningSpeech();scoreEntry?.cancel();scoreEntry=null;scoreRevealed=false;setCelebrationView(false);finaleAudioToken++;finaleAudioPlaying=false;soundscape.reset();soundscape.setMuted(!soundOn);unlockSound();stopMusic();hazardEffects.reset();blast?.reset();ordnance?.reset();supportVisuals.reset();shieldVisuals.reset();ocean.reset();captainAnimator.reset();mooringLines.visible=false;run=createRun(challenge?{supportSeed:challenge.seed}:{});run.playerName=saveCaptainName($('captain-name-field').value);$('captain-name-field').value=run.playerName;state='playing';openingSpeech.reset(soundOn,run.time);finishShown=false;celebrationAt=-100;celebrationFinishAt=-100;shownHit=0;lastMissileId=0;shownDodges=0;shownMissileDodges=0;endQuotePlayed=false;pendingSetbackAt=Infinity;pendingWar=null;lateNoticeShown=false;interceptSplashed=false;shownSupportDispatched=0;shownSupportDelivered=0;shownSupportCollected=0;shownShieldIntercepted=0;lastDropId=null;healedUntil=-100;quoteDirector.reset();defeatLine=null;if(defeatFx){defeatFx.reset();quoteDirector.counts.winning=2;if(defeatDemo)defeatDemo.done=false;}clearControls();$('captain-bubble').classList.add('hidden');beep(180,.1,.02);$('result').classList.add('hidden');$('pause').classList.add('hidden');$('overlay').classList.add('hidden');ship.position.set(run.x,0,run.z);ship.rotation.set(0,0,0);{const shot=chaseShot();if(chase)$('camera-toggle').textContent=chase.label;camera.position.set(run.x,shot.up,run.z+shot.back);cameraTarget.set(run.x,shot.aim,run.z-shot.ahead);}toast(challenge?'Ranked voyage. Your nickname and completed result will appear publicly.':season3Review?`Season 3 prototype ${season3.variant} · ${season3.label}. Practice only, nothing is submitted.`:hudReview?'HUD prototype. Practice only, nothing is submitted.':'Practice only: ranking service unavailable. This voyage will not be submitted.');updateHUD();updateOpeningSpeech();}
function input(){return{throttle:resolveThrottle(cruiseThrottle,joy.throttle,keys.has('ArrowUp')||held.has('forward'),keys.has('ArrowDown')||held.has('back')),steer:Math.max(-1,Math.min(1,joy.steer+(keys.has('ArrowRight')||held.has('right')?1:0)-(keys.has('ArrowLeft')||held.has('left')?1:0)))}}
function setCelebrationView(active){
 celebrationResults=active;document.body.classList.toggle('celebrating-score',active);$('again').disabled=active;resize();
}
function showCelebrationResults(){
 if(scoreRevealed)return;
 scoreRevealed=true;setCelebrationView(true);$('result').classList.remove('hidden');
 $('victory-status').textContent=finaleAudioPlaying?'ARCHIVE SPEECH · YOUR VOYAGE SCORE':'DOCKSIDE CELEBRATION · YOUR VOYAGE SCORE';
 scoreEntry=animateLiveEntry({waitForVisibility:false});
}
// Review voyages only (the Skip button exists only there): end the closing speech now and show the scorecard.
// Close framing of both endings, on the modelled captain only (dist/ending-camera.js). Without him the wide shots stay.
const endHead=new THREE.Vector3(),endFeet=new THREE.Vector3(),endPosition=new THREE.Vector3(),endLook=new THREE.Vector3(),calmMotion=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');let endLens=0;
const baseFov=()=>innerWidth<600?64:56;
/** Behind the entry screen (before the first voyage): the same live scene, composed around the title and the form. */
function frameEntry(){
 const figure=sceneAssets?.models?.captain?.figure;if(!figure||!sceneAssets.vessel)return;
 figure.root.getWorldPosition(endFeet);endHead.copy(endFeet);endHead.y+=2.24;
 placeClose(entryFraming(camera.aspect),{head:endHead,feet:endFeet,heading:0,tall:2.24,aspect:camera.aspect,waterAt:seaMotion?.enabled?(x,z)=>seaMotion.waterAt(x,z):null},targetPosition,lookTarget);
}
function frameEnding(dt){
 const figure=sceneAssets?.models?.captain?.figure,lost=state==='lost',weight=lost?(defeatFx?.active&&!calmMotion?.matches?closeWeight(defeatFx.time):0):1;let fov=baseFov();
 if(figure){figure.bones.Head.getWorldPosition(endHead);figure.root.getWorldPosition(endFeet);}
 if(figure&&sceneAssets.vessel&&weight>0){
  const framing=lost?defeatFraming(camera.aspect):victoryFraming(camera.aspect,innerWidth),waterAt=seaMotion?.enabled?(x,z)=>seaMotion.waterAt(x,z):null;
  const water=waterAt?waterAt(endHead.x,endHead.z):0;
  const close=placeClose(framing,{head:endHead,feet:endFeet,heading:run.heading,side:lost?defeatFx.side:1,tall:2.24,aspect:camera.aspect,water,waterAt},endPosition,endLook);
  targetPosition.lerp(endPosition,weight);lookTarget.lerp(endLook,weight);fov+=(close-fov)*weight;
 }
 endLens=endLens||camera.fov;endLens+=(fov-endLens)*(1-Math.exp(-dt*4));if(Math.abs(camera.fov-endLens)>1e-3){camera.fov=endLens;camera.updateProjectionMatrix();}
}
const defeatLook=new THREE.Vector3();
// Review defeat scene: the captain turns to the camera, raises his right arm to the sky and closes his hands. Cosmetic: the holder and arms only.
function poseDefeatCaptain(){const figure=sceneAssets?.models?.captain?.figure,pose=defeatFx.active?captainPose(defeatFx.time):null;
 if(figure?.pose){figure.pose.raise=pose?pose.raise:0;figure.pose.chin=pose&&!calmMotion?.matches?.35:1;figure.pose.fist=pose?pose.fist:state==='won'?Math.min(1,Math.max(0,time-celebrationAt)*4):0;}if(!pose||!captain.parent)return; // the dance keeps both hands closed
 const arm=captainArms[1].rotation;arm.z+=(2.7-arm.z)*pose.raise;arm.x+=(-.15-arm.x)*pose.raise;
 captain.parent.worldToLocal(defeatLook.copy(camera.position));let face=Math.atan2(-(defeatLook.x-captain.position.x),-(defeatLook.z-captain.position.z));
 // Up close, aim from where he is on screen: the wreck drifts on after the voyage has stopped.
 if(endLens&&figure)face=Math.atan2(endHead.x-camera.position.x,endHead.z-camera.position.z)-defeatFx.heading;
 let turn=face-captain.rotation.y;turn=Math.atan2(Math.sin(turn),Math.cos(turn));captain.rotation.y+=turn*pose.turn;}
// The defeat line with its approved underwater ending (defeat-audio.js): the voice goes under on the trailing "and", then the last bubble.
let defeatLine=null;function playDefeatLine(){defeatLine=null;if(!soundOn||!archiveBuffers.has('winning'))return false;soundscape.stopVoices();try{defeatLine=playSubmergedLine(soundscape,archiveBuffers.get('winning'),archiveBuffers.get('bubble')||null);return !!defeatLine;}catch{return false;}}
function skipFinale(){if(state!=='won'||!celebrationResults)return false;endQuotePlayed=true;finaleAudioToken++;finaleAudioPlaying=false;soundscape.stopVoices();celebrationFinishAt=Math.min(celebrationFinishAt,time);revealResults();return true;}
function revealResults(){
 if(celebrationResults){scoreEntry?.finish();setCelebrationView(false);$('result').scrollTop=0;}
 if(scoreRevealed)return;
 scoreRevealed=true;$('again').disabled=false;$('result').classList.remove('hidden');scoreEntry=animateLiveEntry();
}
function finish(){if(finishShown)return;const endSpeed=run.speed;cancelOpeningSpeech(true);finishShown=true;state=run.state;$('result').scrollTop=0;finishRanking();run.speed=0;clearControls();const win=state==='won';$('again').disabled=win;$('result-symbol').textContent=win?'⚓':'◉';$('result-symbol').style.color=win?'#c8ee9b':'#f7a285';$('result-kicker').textContent=win?'MAKE DOCKING GREAT AGAIN':'TREMENDOUSLY INCONVENIENT';$('result-title').textContent=win?'Tremendous docking.':'That was not the plan.';$('result-copy').textContent=win?'Trump: “Perfect docking. Maybe the most perfect docking in the history of docking.”':'Trump: “We had the best water. The problem was everything above it.”';$('result-stats').innerHTML=`<div><strong>${format(run.time)}</strong><small>Voyage time</small></div><div><strong>${run.health}/${MAX_HEALTH}</strong><small>Hull integrity</small></div><div><strong>${run.missilesDodged}</strong><small>Missiles dodged</small></div>`;$('again').firstChild.nodeValue=!win&&hudProto?'Try again ':'Sail again ';
if(!win&&hudProto){const remaining=COURSE_LENGTH-Math.floor(Math.min(COURSE_LENGTH,Math.max(0,Number(run.distance)||0)));$('result-kicker').textContent={missile:'FINAL HIT · MISSILE',mine:'FINAL HIT · MINE',drone:'FINAL HIT · DRONE LOCK'}[run.lastHit]||'MISSION FAILED';$('result-title').textContent='MISSION FAILED';$('result-copy').textContent='So much winning.';$('result-stats').innerHTML=`<div><strong>${format(run.time)}</strong><small>Voyage time</small></div><div><strong>${remaining.toLocaleString('en-US')} m</strong><small>Left to the harbor</small></div><div><strong>${run.missilesDodged}</strong><small>Missiles dodged</small></div>`;}
if(win){celebrationAt=time;celebrationFinishAt=time+10;playVictory();}else if(defeatFx){pendingSetbackAt=Infinity;pendingWar=null;soundscape.stopVoices();$('captain-bubble').classList.add('hidden');const ch=channelAt(run.z),right=Math.cos(run.heading)*(ch.center-run.x)>=0?1:-1;defeatFx.start({x:run.x,z:run.z,heading:run.heading,speed:endSpeed,side:right,cause:run.lastHit});}else{revealResults();beep(110,1,.12);}}
function updateHUD(){$('restart').disabled=state==='won'||state==='lost'||state==='intro';$('health').textContent='● '.repeat(run.health)+'○ '.repeat(MAX_HEALTH-run.health);$('health').setAttribute('aria-label',`Hull integrity ${run.health} of ${MAX_HEALTH}`);$('health').classList.toggle('restored',time<healedUntil);$('health').style.color=run.health===1?'#ff9b79':'#c8ee9b';$('timer').textContent=format(run.time);$('speed').textContent=Math.abs(run.speed*1.94384).toFixed(1);$('heading').textContent=String(Math.round(((-run.heading*180/Math.PI)%360+360)%360)).padStart(3,'0')+'°';$('progress').style.width=(run.distance/COURSE_LENGTH*100)+'%';$('distance').textContent=Math.max(0,Math.round(COURSE_LENGTH+run.z))+' m';$('exposure').style.width=(run.exposure*100)+'%';$('reading').classList.toggle('detected',run.detected);const incoming=run.missiles.find(m=>!m.resolved),nearDock=run.distance>COURSE_LENGTH-85,nearPair=DRONES.some(d=>d.pair&&Math.abs(run.z-d.z)<125),finalPair=run.z<-1420&&run.z>-1730;$('reading').classList.toggle('locked',run.lockStage==='locked');$('reading').classList.toggle('missile',!!incoming);$('reading').classList.toggle('quiet',!incoming&&!run.detected&&run.exposure<=.05&&!nearDock&&!nearPair&&state!=='docking');$('readout').textContent=state==='docking'?'Auto-docking. Securing the lines.':incoming?`${run.missiles.filter(m=>!m.resolved).length>1?'Salvo from both coasts':'Incoming missile'} · ${Math.max(0,incoming.impactAt-run.time).toFixed(1)}s to impact`:run.lockStage==='locked'?'Locked on! The drone is tracking you':run.detected?'Drone spotted you. Leave the beam':nearDock?'Dock on the right: slow to 6 knots and align':run.exposure>.05?'Lock broken. Exposure falling':nearPair?(finalPair?'Drone pair · Double range':'Drone pair ahead'):'No immediate threat';const target=selectInterceptTarget(run),ready=state==='playing'&&target>=0;$('intercept').disabled=!ready;$('intercept').classList.toggle('ready',ready);$('intercept').classList.toggle('spent',run.interceptsLeft===0);$('intercept-label').textContent=run.interceptsLeft?`Intercept ×${run.interceptsLeft}`:'No intercepts';if(target>=0){const p=droneAt(DRONES[target],run.time);$('intercept-target').textContent=`Drone ${target+1} · ${Math.round(Math.hypot(p.x-run.x,p.y-2.4,p.z-run.z))} m${DRONES[target].pair?' ×2':''}`;}else $('intercept-target').textContent=run.interceptsLeft?'No target in range':'Out of ammo';$('intercept').setAttribute('aria-label',run.interceptsLeft?(ready?`Intercept marked drone ${target+1}. ${run.interceptsLeft} remaining. W.`:`${run.interceptsLeft} intercepts available. No target in range.`):'No intercepts remaining');updateSupportHUD();drawRadar();s3proto?.updateHUD(run,state);arcHud?.update(run,state,ready?target:-1);reviewEnd?.update(state);}
function drawRadar(){const ctx=$('radar').getContext('2d'),w=150,h=225,px=x=>40+x*.43,py=z=>211+(z/COURSE_LENGTH)*200;ctx.clearRect(0,0,w,h);ctx.fillStyle='#666c54';ctx.fillRect(0,0,w,h);ctx.fillStyle='#193b43';ctx.beginPath();for(let i=0;i<=60;i++){const z=-COURSE_LENGTH*i/60,ch=channelAt(z);if(!i)ctx.moveTo(px(ch.center-ch.halfWidth),py(z));else ctx.lineTo(px(ch.center-ch.halfWidth),py(z));}for(let i=60;i>=0;i--){const z=-COURSE_LENGTH*i/60,ch=channelAt(z);ctx.lineTo(px(ch.center+ch.halfWidth),py(z));}ctx.closePath();ctx.fill();ctx.fillStyle='#c8ee9b';ctx.fillRect(px(channelAt(-COURSE_LENGTH).center)-7,8,14,4);for(const[id,d]of DRONES.entries()){if(run.intercepted.includes(id))continue;const p=droneAt(d,run.time),x=px(p.scanX),y=py(p.scanZ),ry=Math.max(1.6,p.radius*200/COURSE_LENGTH);ctx.fillStyle=d.pair?'#f5ad656f':'#d8805c66';ctx.beginPath();ctx.ellipse(x,y,p.radius*.43,ry,0,0,Math.PI*2);ctx.fill();if(state==='playing'&&id===selectInterceptTarget(run)){ctx.strokeStyle='#87e6f7';ctx.beginPath();ctx.ellipse(x,y,p.radius*.43+1,ry+1,0,0,Math.PI*2);ctx.stroke();}}for(const m of run.missiles){if(m.intercepted)continue;ctx.strokeStyle='#ff8b6a';ctx.beginPath();ctx.arc(px(m.x),py(m.z),4,0,Math.PI*2);ctx.stroke();}s3proto?.radar(ctx,px,py,run);const supply=run.supportDrop||run.supportPending;if(supply){const sx=px(supply.x),sy=py(supply.z);ctx.fillStyle=supply.kind==='boost'?'#ffe2a2':supply.kind==='health'?'#a9ef91':supply.kind==='shield'?'#cfb7ff':'#93efff';ctx.fillRect(sx-3,sy-3,6,6);ctx.strokeStyle='#09222d';ctx.strokeRect(sx-4,sy-4,8,8);}const x=px(run.x),y=py(run.z);ctx.save();ctx.translate(x,y);ctx.rotate(-run.heading);ctx.fillStyle='#e4ffd1';ctx.beginPath();ctx.moveTo(0,-5);ctx.lineTo(4,4);ctx.lineTo(0,2);ctx.lineTo(-4,4);ctx.fill();ctx.restore();}
$('captain-name-field').value=loadCaptainName();$('captain-name-field').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();if(state==='intro'||state==='help'&&previousState==='intro')$('start').click();}});
$('intercept').onclick=tryIntercept;
$('start').onclick=()=>{if(state==='help'&&previousState==='intro'){requestReset(true);$('start').firstChild.textContent='Start voyage ';return;}if(state==='help'){unlockSound();state=previousState;$('overlay').classList.add('hidden');$('start').firstChild.textContent='Start voyage ';}else requestReset(true);};$('again').onclick=()=>{if(!celebrationResults&&!finaleAudioPlaying&&scoreRevealed)requestReset();};$('restart').onclick=()=>{if(!['intro','won','lost'].includes(state))requestReset();};$('help').onclick=()=>{if(starting||state==='help'||state==='won'||state==='lost')return;previousState=state;state='help';$('captain-name-row').classList.toggle('hidden',previousState!=='intro');$('intro-how').open=true;cancelOpeningSpeech();soundscape.pause();clearControls();$('start').firstChild.textContent='Back to sea ';$('overlay').classList.remove('hidden');};$('audio').onclick=()=>{soundOn=!soundOn;if(!soundOn)cancelOpeningSpeech();soundscape.setMuted(!soundOn);if(soundOn)unlockSound();if(!soundOn){stopMusic();if(state==='won'){endQuotePlayed=true;finaleAudioToken++;finaleAudioPlaying=false;celebrationFinishAt=Math.min(celebrationFinishAt,time+1);}}$('audio').style.color=soundOn?'#c8ee9b':'';$('audio').setAttribute('aria-label',soundOn?'Mute sound':'Unmute sound');$('audio').textContent=soundOn?'♫':'♪';beep();};$('camera-toggle').onclick=()=>{if(chase){chase.next();farCamera=chase.far;}else farCamera=!farCamera;$('camera-toggle').textContent=chase?chase.label:farCamera?'Far camera':'Near camera';resize();};
$('map-toggle').onclick=()=>{const map=$('map-toggle'),expanded=!map.classList.contains('expanded');map.classList.toggle('expanded',expanded);map.setAttribute('aria-expanded',String(expanded));map.setAttribute('aria-label',expanded?'Collapse navigation map':'Expand navigation map');};
for(const b of document.querySelectorAll('[data-control]')){b.addEventListener('pointerdown',e=>{if(state!=='playing'&&!film?.counting)return;e.preventDefault();if(b.dataset.control==='back')setCruise(0);b.setPointerCapture(e.pointerId);held.add(b.dataset.control);b.classList.add('held');});const release=()=>{held.delete(b.dataset.control);b.classList.remove('held');};b.addEventListener('pointerup',release);b.addEventListener('pointercancel',release);b.addEventListener('lostpointercapture',release);}
function setCruise(value){
 cruiseThrottle=value;
 $('cruise-stop').classList.toggle('hidden',!cruiseThrottle);
 $('joystick').setAttribute('data-cruise',cruiseThrottle?'on':'off');
 $('joystick-mode').textContent=cruiseThrottle?`Course held · ${Math.round(cruiseThrottle*100)}%`:'Drag to steer';
}
$('cruise-stop').onclick=()=>{setCruise(0);joy={throttle:0,steer:0};};
// Touch taps on in-play buttons. Chrome makes no click for a tap while another finger is held (a thumb on
// the joystick), so these buttons answer the touch itself and ignore the click that may follow it.
// Intercept fires as the finger lands; the others fire when it lifts inside them, so sliding off cancels.
// Mouse, pen-as-mouse and keyboard keep the ordinary click.
function touchTap(button,action,{onDown=false}={}){
 let pointer=null,touchedAt=-1e9;
 const fire=e=>{touchedAt=performance.now();action(e);};
 button.addEventListener('pointerdown',e=>{if(e.pointerType==='mouse'||button.disabled)return;if(onDown){e.preventDefault();fire(e);}else pointer=e.pointerId;});
 button.addEventListener('pointerup',e=>{if(e.pointerId!==pointer)return;pointer=null;const r=button.getBoundingClientRect();if(!button.disabled&&e.clientX>=r.left&&e.clientX<=r.right&&e.clientY>=r.top&&e.clientY<=r.bottom)fire(e);});
 button.addEventListener('pointercancel',e=>{if(e.pointerId===pointer)pointer=null;});
 button.onclick=e=>{if(e&&e.detail!==0&&performance.now()-touchedAt<600)return;action(e);};
}
touchTap($('intercept'),tryIntercept,{onDown:true});
for(const id of ['map-toggle','camera-toggle','cruise-stop'])touchTap($(id),$(id).onclick);
function setJoy(e){
 const rect=$('joystick').getBoundingClientRect();
 const result=helmDrag(e.clientX-(rect.left+rect.width/2),e.clientY-(rect.top+rect.height/2),Math.max(22,rect.width/2-24));
 joy={steer:result.steer,throttle:result.throttle};
 $('stick').style.transform=`translate(${result.dx}px,${result.dy}px)`;
}
$('joystick').addEventListener('pointerdown',e=>{if(state!=='playing'&&!film?.counting||joyPointer!==null)return;e.preventDefault();joyPointer=e.pointerId;$('joystick').setPointerCapture(e.pointerId);setJoy(e);});
$('joystick').addEventListener('pointermove',e=>{if(e.pointerId===joyPointer)setJoy(e);});
function releaseJoystick(e,commit){
 if(e.pointerId!==joyPointer)return;
 joyPointer=null;
 setCruise(commit?releaseCruise(cruiseThrottle,joy):0);
 joy={throttle:0,steer:0};$('stick').style.transform='translate(0px,0px)';
}
$('joystick').addEventListener('pointerup',e=>releaseJoystick(e,true));
for(const type of ['pointercancel','lostpointercapture'])$('joystick').addEventListener(type,e=>releaseJoystick(e,false));
// Keyboard: physical keys (KeyboardEvent.code), so a Hebrew or other layout keeps the same keys. Arrows sail and steer, W intercepts, Space boosts.
// Each key is tracked on its own, so steering, throttle and equipment combine; a held W or Space acts once per press.
const GAME_KEYS=['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','KeyW','Space'],pressedKeys=new Set();
addEventListener('keydown',e=>{if(film?.key(e))return;if(e.target?.closest?.('input,textarea,[contenteditable="true"]'))return;const c=e.code,shortcut=!e.ctrlKey&&!e.metaKey&&!e.altKey;if(shortcut&&GAME_KEYS.includes(c))e.preventDefault();const fresh=!e.repeat&&!pressedKeys.has(c);if(GAME_KEYS.includes(c))pressedKeys.add(c);if((state==='playing'||film?.counting)&&shortcut){if(c==='ArrowDown')setCruise(0);if(c?.startsWith('Arrow'))keys.add(c);if(c==='KeyW'&&fresh)tryIntercept();if(c==='Space'&&fresh&&season3?.config.storedBoost)tryBoost();}if(e.key==='Escape'&&state==='help'){e.preventDefault();$('start').click();}});
// The keyup of Space would also press a focused button; during a voyage the key belongs to the game.
addEventListener('keyup',e=>{keys.delete(e.code);pressedKeys.delete(e.code);if(GAME_KEYS.includes(e.code)&&(state==='playing'||state==='docking'||film?.counting))e.preventDefault();});addEventListener('blur',()=>pressedKeys.clear());function autoPause(){if(starting)pauseAfterStart=true;if(defeatFx?.running)defeatFx.skip('paused');cancelOpeningSpeech();if(state==='won'){endQuotePlayed=true;finaleAudioToken++;finaleAudioPlaying=false;celebrationFinishAt=Math.min(celebrationFinishAt,time+1);}soundscape.pause();stopMusic();clearControls();if(state==='playing'||state==='docking'){previousState=state;state='paused';$('pause').classList.remove('hidden');}}$('resume').onclick=()=>{if(state==='paused'){unlockSound();state=previousState==='docking'?'docking':'playing';$('pause').classList.add('hidden');clearControls();}};addEventListener('blur',autoPause);document.addEventListener('visibilitychange',()=>{if(document.hidden)autoPause();});addEventListener('focus',()=>{if(film?.active&&!document.hidden){pauseAfterStart=false;unlockSound();}});
function victoryViewport(width,height){
 const portrait=width<700&&height>=width;
 const panelWidth=portrait?width:Math.min(420,width*.44),panelHeight=portrait?Math.min(height*.58,420):height;
 return{portrait,panelWidth,panelHeight,width:portrait?width:width-panelWidth,height:portrait?height-panelHeight:height};
}
function resize(){
 const view=celebrationResults&&!hudProto?victoryViewport(innerWidth,innerHeight):{portrait:false,width:innerWidth,height:innerHeight,panelWidth:0,panelHeight:0};
 document.body.classList.toggle('celebration-portrait',celebrationResults&&view.portrait);
 document.body.style.setProperty('--celebration-panel-width',view.panelWidth+'px');document.body.style.setProperty('--celebration-panel-height',view.panelHeight+'px');
 renderer.setSize(view.width,view.height);camera.aspect=view.width/view.height;camera.fov=baseFov();camera.updateProjectionMatrix();
}addEventListener('resize',resize);resize();
const targetPosition=new THREE.Vector3(),lookTarget=new THREE.Vector3(),axisY=new THREE.Vector3(0,1,0),beamDelta=new THREE.Vector3();
function wakeDrop(){const forward=new THREE.Vector3(-Math.sin(run.heading),0,-Math.cos(run.heading));for(const side of[-1,1]){const foam=new THREE.Mesh(new THREE.RingGeometry(.25,.65,16),new THREE.MeshBasicMaterial({color:'#dae8da',transparent:true,opacity:.35,side:THREE.DoubleSide,depthWrite:false}));foam.rotation.x=-Math.PI/2;foam.position.set(run.x-forward.x*4+Math.cos(run.heading)*side*1.2,.16,run.z-forward.z*4-Math.sin(run.heading)*side*1.2);scene.add(foam);effects.push({mesh:foam,start:time,life:3.3,side,heading:run.heading});}}
// Fictional shore hazards: visible countdown, fixed impact circle, non-homing arc.
let hitShown=true; // false while a missile hit waits for its blast, drawn in the same frame
const missileModels=new Map();
const launcherStart=scene.children.length;
for(const zone of MISSILE_ZONES){const ch=channelAt(zone.z),g=new THREE.Group();box(g,0,1,0,7,2,7,mat('#8b8066'));box(g,0,2.5,0,4,1.3,2.6,dark);const tube=cylinder(g,0,3.5,0,.6,.6,4,mat('#58645a'),12);tube.rotation.z=zone.side*.7;g.position.set(ch.center+zone.side*(ch.halfWidth+17),4,zone.z);scene.add(g);}
const heroScene=installHeroScene(THREE,{comparison:coastline,scene,ocean,captain,harbor,replaced:[...scene.children.slice(launcherStart),buoys.at(-1)],channelAt,courseLength:COURSE_LENGTH,zones:MISSILE_ZONES,quality:comparisonQuality});
// Dynamic sea: part of the public look, or &sea=dynamic on localhost. Cosmetic only.
const seaMotion=installSeaMotion(THREE,{comparison:coastline,hero:heroScene,scene,ocean,ship,camera,buoys,drones:droneModels,missiles:missileModels,effects:hazardEffects,support:supportVisuals,shield:scene.getObjectByName('shield-visuals'),quality:comparisonQuality,viewHeight:()=>renderer.domElement.height});
// Modelled assets: part of the public look, or &assets=new on localhost. Cosmetic only.
const sceneAssets=installSceneAssets(THREE,{comparison:coastline,hero:heroScene,sea:seaMotion,loader:typeof window==='undefined'?null:new GLTFLoader(),renderer,scene,camera,ship,captain,arms:captainArms,drones:droneModels,zones:MISSILE_ZONES,channelAt,harbor,mooring:mooringLines,dock:DOCK,quality:comparisonQuality});
const chase=installChaseCamera(sceneAssets);if(chase)farCamera=chase.far;
const blast=installImpactFeedback(THREE,{assets:sceneAssets,sea:seaMotion,waves:seaGLSL(),scene,ship,camera,effects:hazardEffects,soundscape,quality:comparisonQuality,after:$('entry-rules')||$('start')});
s3proto=installSeason3Prototype(THREE,{scene,document,choice:season3,onBoost:()=>tryBoost(),waterHeight:(x,z)=>visualMode==='B'?ocean.sampleHeight(x,z,time):0});
if(review)installHudSelector(document,hudProto);
arcHud=installArcHud({document,choice:hudProto,storedBoost:!!season3?.config.storedBoost,actions:{intercept:tryIntercept,boost:tryBoost,pause:autoPause}});
reviewEnd=installReviewEnd({document,choice:hudProto,actions:{skip:skipFinale}});
// The defeat cinematic, a presentation layer after the result is final (dist/defeat-cinematic.js).
if(hudProto){defeatFx=createDefeatCinematic(THREE,{scene,ship,document,waterAt:(x,z)=>seaMotion?.enabled?seaMotion.waterAt(x,z):visualMode==='B'?ocean.sampleHeight(x,z,time):0,spray:{emit:d=>{if(seaMotion?.enabled)seaMotion.spray.emit(d);}},mask:{get uFloat(){return heroScene?.uniforms?.uFloat;},get uShip(){return heroScene?.uniforms?.uShip||ocean.uniforms?.uShip;}},play:playDefeatLine,stop:()=>soundscape.stopVoices(),reveal:()=>revealResults(),reducedMotion:globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')});
 // Review shortcut (?defeat=1, or =mine): loses this practice voyage three seconds in, through the game's own damage rules. Never on a ranked voyage.
 const demo=review&&new URLSearchParams(location.search).get('defeat');if(demo)defeatDemo={kind:demo==='mine'?'mine':'drone',done:false};}
// Local review aid only (review voyages, or ?debug=1 on a local host): lets test scripts look at the live run, state and input.
if(review||isLocal(globalThis.location)&&new URLSearchParams(location.search).get('debug')==='1')Object.defineProperty(globalThis,'__snDebug',{value:Object.freeze({get run(){return run;},get state(){return state;},get defeat(){return defeatFx?.state||null;},get audio(){const c=soundscape.ctx;return {ctx:c?.state||'none',voices:soundscape.voices.size,line:defeatLine?+(c.currentTime-defeatLine.startedAt).toFixed(3):null,bubbleLoaded:archiveBuffers.has('bubble'),sea:soundscape.sea?+soundscape.sea.gain.value.toFixed(4):null};},input:()=>input(),
 get view(){const f=sceneAssets?.models?.captain?.figure;if(!f)return null;const h=f.bones.Head.getWorldPosition(new THREE.Vector3()),b=f.root.getWorldPosition(new THREE.Vector3()),w=(p)=>+(p.y-(seaMotion?.enabled?seaMotion.waterAt(p.x,p.z):0)).toFixed(2),n=h.clone().project(camera),m=b.clone().project(camera),k=v=>+v.toFixed(3);
  return{fov:k(camera.fov),distance:k(camera.position.distanceTo(h)),lensAboveSea:w(camera.position),headAboveSea:w(h),head:[k(n.x),k(n.y)],feet:[k(m.x),k(m.y)],fist:k(f.pose.fist),curl:['Left','Right'].map(s=>k(f.bones[s+'HandIndex2'].quaternion.angleTo(f.fingerRest(s+'HandIndex2'))))};}})});
const ordnance=installOrdnance(THREE,{assets:sceneAssets,sea:seaMotion,waves:seaGLSL(),scene,ship,support:supportVisuals,effects:hazardEffects,blast,quality:comparisonQuality});
const film=installIntroFilm(THREE,{assets:sceneAssets,camera,ocean,channelAt,courseLength:COURSE_LENGTH,harbour:[harbor.position.x,harbor.position.z],ship:()=>[run.x,run.z],
 home(){const shot=chaseShot();return{position:[run.x,shot.up,run.z+shot.back],target:[run.x,shot.aim,run.z-shot.ahead],fov:innerWidth<600?64:56};},
 onStage(clock){run.time=clock;},sound(kind,left){if(kind==='count')beep(left===1?620:470,.14,.05);}});
film?.addReplay($('again'),()=>{if(!celebrationResults&&!finaleAudioPlaying&&scoreRevealed)requestReset(true);});
function makeMissile(m){const g=new THREE.Group();cylinder(g,0,0,0,.35,.35,2.7,white,12);const head=new THREE.Mesh(new THREE.ConeGeometry(.36,1,12),orange);head.position.y=1.85;g.add(head);const flame=new THREE.Mesh(new THREE.ConeGeometry(.35,2,12),new THREE.MeshBasicMaterial({color:'#ffb565'}));flame.rotation.z=Math.PI;flame.position.y=-2.1;g.add(flame);scene.add(g);const ring=new THREE.Mesh(new THREE.RingGeometry(m.radius-.2,m.radius+.2,64),new THREE.MeshBasicMaterial({color:'#ff7d58',transparent:true,opacity:.8,side:THREE.DoubleSide,depthWrite:false}));ring.rotation.x=-Math.PI/2;ring.position.set(m.x,.35,m.z);scene.add(ring);const area=new THREE.Mesh(new THREE.CircleGeometry(m.radius,48),new THREE.MeshBasicMaterial({color:'#d45b3e',transparent:true,opacity:.12,side:THREE.DoubleSide,depthWrite:false}));area.rotation.x=-Math.PI/2;area.position.set(m.x,.28,m.z);scene.add(area);const canvas=document.createElement('canvas');canvas.width=128;canvas.height=96;const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;const label=new THREE.Sprite(new THREE.SpriteMaterial({map:texture,depthTest:false}));label.scale.set(7,5.2,1);label.position.set(m.x,4,m.z);scene.add(label);return{g,ring,area,label,canvas,texture,flame};}
function removeMissileVisual(v){for(const o of[v.g,v.ring,v.area,v.label]){scene.remove(o);o.traverse?.(n=>{n.geometry?.dispose();if(n.material&&!Array.isArray(n.material)&&n.material!==white&&n.material!==orange)n.material.dispose();});}v.texture.dispose();}
function updateMissiles(dt){const ids=new Set(run.missiles.map(m=>m.id));for(const[id,v]of missileModels)if(!ids.has(id)){ordnance?.release(v);removeMissileVisual(v);missileModels.delete(id);}for(const m of run.missiles){let v=missileModels.get(m.id);if(!v){v=makeMissile(m);missileModels.set(m.id,v);}if(m.intercepted){v.g.visible=v.ring.visible=v.area.visible=v.label.visible=false;v.impacted=true;if(ordnance?.active)ordnance.fly(m,v,run);continue;}const remaining=m.impactAt-run.time,age=run.time-m.start,p=Math.max(0,Math.min(1,(age-.7)/Math.max(.1,m.impactAt-m.start-.7)));v.g.visible=age>.7&&remaining>0;v.g.position.set(m.fromX+(m.x-m.fromX)*p,5*(1-p)+Math.sin(p*Math.PI)*12,m.fromZ+(m.z-m.fromZ)*p);const velocity=new THREE.Vector3(m.x-m.fromX,-5+Math.cos(p*Math.PI)*Math.PI*12,m.z-m.fromZ);v.g.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),velocity.normalize());if(ordnance?.active)ordnance.fly(m,v,run);else if(v.g.visible)hazardEffects.trail(m.id,v.g.position,dt);v.flame.scale.y=.8+Math.sin(time*40)*.3;v.ring.material.opacity=.5+Math.sin(time*10)*.3;v.area.material.opacity=remaining>0?.13:.26*Math.max(0,1+(remaining/1.7));v.label.visible=remaining>0;if(remaining>0){const ctx=v.canvas.getContext('2d');ctx.clearRect(0,0,128,96);ctx.fillStyle='#ffe1bc';ctx.font='bold 48px Arial';ctx.textAlign='center';ctx.fillText(Math.max(0,remaining).toFixed(1),64,59);v.texture.needsUpdate=true;}else{if(!v.impacted){v.impacted=true;if(blast?.active){const hit=!hitShown&&Math.hypot(run.x-m.x,run.z-m.z)-m.radius<3.2;if(hit)hitShown=true;blast.missile(run,m,hit);}else{hazardEffects.impact({x:m.x,z:m.z,radius:m.radius,hitShip:false});if(Math.hypot(run.x-m.x,run.z-m.z)<55)soundscape.impact();}}v.ring.scale.setScalar(1+(-remaining)*2);v.area.scale.setScalar(1+(-remaining)*1.5);v.ring.material.opacity=Math.max(0,.8+remaining*(blast?.active?2.4:.5));if(blast?.active){v.area.material.opacity*=Math.max(0,1+remaining*2.4);if(run.state==='lost')v.ring.visible=v.area.visible=false;}}}}
function playVictory(){if(soundOn)soundscape.victory();}
const crossCanvas=document.createElement('canvas');crossCanvas.width=128;crossCanvas.height=128;const crossCtx=crossCanvas.getContext('2d');crossCtx.strokeStyle='#93efff';crossCtx.lineWidth=6;crossCtx.beginPath();crossCtx.arc(64,64,35,0,Math.PI*2);crossCtx.stroke();for(const [ax,ay,bx,by]of[[64,9,64,38],[64,90,64,119],[9,64,38,64],[90,64,119,64]]){crossCtx.beginPath();crossCtx.moveTo(ax,ay);crossCtx.lineTo(bx,by);crossCtx.stroke();}const targetMarker=new THREE.Sprite(new THREE.SpriteMaterial({map:new THREE.CanvasTexture(crossCanvas),depthTest:false,transparent:true}));targetMarker.scale.set(9,9,1);targetMarker.visible=false;scene.add(targetMarker);
const counterBeam=new THREE.Mesh(new THREE.CylinderGeometry(.07,.07,1,8),new THREE.MeshBasicMaterial({color:'#9befff'})),counterOrb=new THREE.Mesh(new THREE.SphereGeometry(.4,12,8),new THREE.MeshBasicMaterial({color:'#e7fcff'})),counterFlash=new THREE.Mesh(new THREE.SphereGeometry(1,16,12),new THREE.MeshBasicMaterial({color:'#b9f5ff',transparent:true,opacity:.8,depthWrite:false}));for(const o of[counterBeam,counterOrb,counterFlash]){o.visible=false;scene.add(o);}const interceptFrom=new THREE.Vector3(),interceptTo=new THREE.Vector3(),interceptNow=new THREE.Vector3(),interceptDelta=new THREE.Vector3();
function updateInterceptVisuals(){const id=selectInterceptTarget(run);targetMarker.visible=state==='playing'&&id>=0;if(id>=0){const p=droneAt(DRONES[id],run.time);targetMarker.position.set(p.x,p.y+4.5,p.z);}counterBeam.visible=counterOrb.visible=counterFlash.visible=false;const shot=run.lastIntercept;if(!shot)return;const age=run.time-shot.at;interceptFrom.set(shot.from.x,shot.from.y,shot.from.z);interceptTo.set(shot.target.x,shot.target.y,shot.target.z);if(age>=0&&age<.65){const p=Math.min(1,age/.65);interceptNow.copy(interceptFrom).lerp(interceptTo,p);interceptNow.y+=Math.sin(p*Math.PI)*3;counterOrb.position.copy(interceptNow);counterOrb.visible=true;interceptDelta.copy(interceptNow).sub(interceptFrom);const length=interceptDelta.length();counterBeam.visible=length>.1;counterBeam.position.copy(interceptFrom).addScaledVector(interceptDelta,.5);counterBeam.scale.y=length;counterBeam.quaternion.setFromUnitVectors(axisY,interceptDelta.normalize());}if(age>=.65&&age<1.15){counterFlash.visible=true;counterFlash.position.copy(interceptTo);counterFlash.scale.setScalar(.7+(age-.65)*10);counterFlash.material.opacity=.8*(1-(age-.65)/.5);}if(age>=1.55&&!interceptSplashed){interceptSplashed=true;if(blast?.active)blast.splash(run,shot.target.x,shot.target.z);else hazardEffects.impact({x:shot.target.x,z:shot.target.z,radius:4,hitShip:false});}}
let hudCounter=0;
// The game's own near and far cameras, unless the comparison offers its close one.
function chaseShot(){return chase?chase.framing(camera.aspect):{back:farCamera?43:28,up:farCamera?18:11.5,ahead:27,aim:2};}
function frame(now){requestAnimationFrame(frame);const elapsed=(now-last)/1000,dt=Math.min(elapsed,.05);last=now;film?.update(elapsed);time+=dt;waterUniforms.time.value=time;updateOpeningSpeech();defeatFx?.update(Math.min(elapsed,.25));if(state==='playing'||state==='docking'){const controls=input();if(rankedChallenge&&Date.parse(rankedChallenge.expiresAt)<=Date.now()&&replayRecorder&&!replayRecorder.error){replayRecorder.error='Your ranking ticket expired after a long pause.';}if(defeatDemo&&!defeatDemo.done&&!rankedChallenge&&state==='playing'&&run.time>=3){defeatDemo.done=true;const mine=defeatDemo.kind==='mine'&&run.mines?.find(m=>!m.detonated);run.health=1;run.invulnerable=0;run.shieldUntil=0;if(mine){run.x=mine.x;run.z=mine.z;}else run.exposure=2;}replayRecorder?.frame(controls,dt);if(replayRecorder?.error&&!rankedNoticeShown){rankedNoticeShown=true;rankMode('Practice only');toast(replayRecorder.error+' This result will not be submitted.');}stepRun(run,controls,dt);if(run.state==='docking'&&state!=='docking'){state='docking';clearControls();toast('The captain is docking. Trump: “Exactly where I said.”');}if(!lateNoticeShown&&run.z<-1420){lateNoticeShown=true;toast(run.interceptsLeft?'Final stretch: double-range drone pair. You can intercept one.':'Final stretch: double-range drone pair. No intercepts left.');}if(run.nearBank&&time-lastWarning>5){toast('Close to shore. Steer back into open water.');lastWarning=time;}if(run.detected&&time-lastAlert>.65){lastAlert=time;}if(run.missileId>lastMissileId){lastMissileId=run.missileId;captainAnimator.trigger('incomingMissile',state);if(archiveMoment('incomingMissile'))pendingWar=null;else{if(soundOn&&quoteDirector.counts.war===0)pendingWar={missileId:run.missileId,expiresAt:run.time+3.2};toast('Trump: “Let’s pick the water without the red things.”');}beep(700,.25,.1);}if(run.hits>shownHit){shownHit=run.hits;captainAnimator.trigger('hit',state);pendingSetbackAt=time+.75;if(blast?.active&&run.lastHit==='missile')hitShown=false;else{hazardEffects.shipHit({x:run.x,z:run.z,heading:run.heading});soundscape.impact();blast?.beam(run);}toast(run.lastHit==='mine'?'Mine! Trump: “Who put that there? Not me.”':run.lastHit==='missile'?'Missile hit. Trump: “Just a scratch. A tremendous scratch.”':'Spotted by a drone. Trump: “All part of the plan.”');if(hitShown)beep(90,.6,.12);}if(run.droneDodges>shownDodges){shownDodges=run.droneDodges;captainAnimator.trigger('cleanDodge',state);archiveMoment('droneEscape');}if(run.missilesDodged>shownMissileDodges){shownMissileDodges=run.missilesDodged;captainAnimator.trigger('cleanDodge',state);archiveMoment('missileDodge');}if(run.state==='won'||run.state==='lost')finish();}if(visualMode==='B')ocean.update(dt,time,run,state==='playing'||state==='docking');ship.position.set(run.x,visualMode==='B'?(ocean.sampleHeight(run.x,run.z,time)+.38)*.55+.08:Math.sin(time*1.3)*.17+.08,run.z);const hitAge=run.time-run.lastHitTime,hitShake=hitAge<2.8?Math.exp(-hitAge*1.8):0;ship.rotation.set(Math.sin(time*1.6)*.008+Math.sin(hitAge*16)*hitShake*.035,run.heading,Math.sin(time)*.009+input().steer*Math.min(.035,Math.abs(run.speed)*.004)+Math.sin(hitAge*13)*hitShake*.07);
updateSupportFeedback();if(s3proto){s3proto.update(run,state,time);const mine=s3proto.takeContact(run);if(mine){if(blast?.active)blast.splash(run,mine.x,mine.z,.9);else hazardEffects.impact({x:mine.x,z:mine.z,radius:4,hitShip:false});if(!mine.hurt){soundscape.impact();toast('Mine detonated harmlessly: the hull was still protected.');}}}supportVisuals.update(run,state);shieldVisuals.update(run,state);updateMissiles(dt);retryFirstWarning();if(time>=pendingSetbackAt){pendingSetbackAt=Infinity;if(state==='playing'||state==='lost')archiveMoment('setback');}animateCaptain(dt);if(defeatFx)poseDefeatCaptain();mooringLines.visible=state==='won';if(state==='won'&&!endQuotePlayed&&time-celebrationAt>3.2){endQuotePlayed=true;archiveMoment('victory');showCelebrationResults();}if(state==='won'&&!finaleAudioPlaying&&time>celebrationFinishAt){revealResults();}for(const b of buoys){b.position.y=Math.sin(time*1.3+b.position.z)*.17;b.rotation.z=Math.sin(time+b.position.x)*.025;}
for(const [droneIndex,o] of droneModels.entries()){const p=droneAt(o.d,run.time),isLock=droneIndex===run.activeDrone&&run.detected;o.beam.material.color.set(isLock?'#ff775b':'#f0b780');o.beam.material.opacity=isLock?.19:.105;o.ring.material.color.set(isLock?'#ff8065':'#f5bc8e');o.light.material.color.set(isLock?'#ff3e2f':'#ff6b50');o.light.scale.setScalar(isLock?1+Math.sin(time*15)*.3:1);if(isLock){const lockMix=Math.min(.85,run.exposure);p.scanX=THREE.MathUtils.lerp(p.scanX,run.x,lockMix);p.scanZ=THREE.MathUtils.lerp(p.scanZ,run.z,lockMix);}o.g.position.set(p.x,p.y,p.z);o.g.rotation.z=Math.cos(run.time*Math.PI*2/o.d.period+o.d.phase)*-.06;o.g.rotation.y=Math.sin(run.time*.2+o.d.phase)*.2;for(const rotor of o.rotors)rotor.rotation.y+=dt*35;beamDelta.set(p.x-p.scanX,p.y-.2,p.z-p.scanZ);o.beam.position.set((p.x+p.scanX)/2,p.y/2,(p.z+p.scanZ)/2);o.beam.quaternion.setFromUnitVectors(axisY,beamDelta.clone().normalize());o.beam.scale.y=beamDelta.length()/o.d.height;o.footprint.position.set(p.scanX,.22,p.scanZ);o.ring.position.set(p.scanX,.26,p.scanZ);o.sweep.position.set(p.scanX,.28,p.scanZ);o.sweep.rotation.z=run.time*.5;o.footprint.material.opacity=.13+Math.sin(time*3)*.025;const disabled=run.intercepted.includes(droneIndex),age=disabled?(run.lastIntercept?.id===droneIndex?run.time-run.lastIntercept.at:Infinity):0;o.beam.visible=o.footprint.visible=o.ring.visible=o.sweep.visible=!disabled&&!defeatFx?.active;o.g.visible=!disabled||age<2.5;o.g.rotation.x=disabled&&Number.isFinite(age)?Math.max(0,age-.65)*2:0;if(disabled&&run.lastIntercept?.id===droneIndex){o.g.position.x=run.lastIntercept.target.x;o.g.position.z=run.lastIntercept.target.z;o.g.position.y=Math.max(.3,run.lastIntercept.target.y-Math.max(0,age-.65)*30);o.g.rotation.z+=Math.max(0,age-.65)*1.7;}}updateInterceptVisuals();
if(visualMode==='A'&&Math.abs(run.speed)>1&&time-lastWake>.08){lastWake=time;wakeDrop();}for(let i=effects.length-1;i>=0;i--){const e=effects[i],p=(time-e.start)/e.life;if(p>=1){scene.remove(e.mesh);e.mesh.geometry.dispose();e.mesh.material.dispose();effects.splice(i,1);continue;}e.mesh.scale.setScalar(1+p*5);e.mesh.material.opacity=.34*(1-p);e.mesh.position.x+=Math.cos(e.heading)*e.side*dt*.8;e.mesh.position.z-=Math.sin(e.heading)*e.side*dt*.8;}
blast?.release();seaMotion?.update(dt,run,state);blast?.update(dt,run);ordnance?.update(dt,run,state);sceneAssets?.update(dt,time,run,state);defeatFx?.applyShip();
if(film?.active)film.placeSea();else{
const forwardX=-Math.sin(run.heading),forwardZ=-Math.cos(run.heading),shot=chaseShot();targetPosition.set(run.x-forwardX*shot.back,shot.up,run.z-forwardZ*shot.back);lookTarget.set(run.x+forwardX*shot.ahead,shot.aim,run.z+forwardZ*shot.ahead);if(state==='won'){targetPosition.set(run.x-forwardX*17,8,run.z-forwardZ*17);lookTarget.set(run.x,3.8,run.z+2);}if(state==='lost')defeatFx?.shot(targetPosition,lookTarget,camera.aspect,shot);if(state==='won'||state==='lost')frameEnding(dt);else if(state==='intro'||voyageGeneration<2&&(state==='starting'||state==='help'&&previousState==='intro'))frameEntry();camera.position.lerp(targetPosition,1-Math.exp(-dt*3.2));cameraTarget.lerp(lookTarget,1-Math.exp(-dt*4));camera.lookAt(cameraTarget);seaMotion?.holdCamera();blast?.holdCamera(dt);}
atmosphere.update(camera);coastline?.update(time,camera);heroScene?.update(dt,time,run,state==='playing'||state==='docking');if(visualMode==='B'){sun.position.copy(ocean.sunDirection).multiplyScalar(85).add(ship.position);sun.target.position.copy(ship.position);}hazardEffects.update(dt,time,{shipX:run.x,shipZ:run.z,shipHeading:run.heading,health:blast?.active?2:run.health,camera});const nearestDroneDistance=Math.min(...DRONES.filter((_,id)=>!run.intercepted.includes(id)).map(d=>{const p=droneAt(d,run.time);return Math.hypot(run.x-p.x,run.z-p.z,p.y);}));soundscape.update(dt,{speed:Math.abs(run.speed)/14,nearestDroneDistance,lockLevel:run.exposure,health:run.health/MAX_HEALTH*100,playing:state==='playing'||state==='docking'||state==='cinematic'||!!defeatFx?.running});if(defeatFx?.running)soundscape.smooth(soundscape.engine?.gain,0,.3);if(defeatFx?.running)applyUnderwaterAmbience(soundscape,defeatLine);if(hudCounter++%4===0&&state!=='cinematic')updateHUD();if(time>toastUntil)$('toast').classList.remove('show');renderer.render(scene,camera);}
function setVisualMode(mode){visualMode=mode==='A'?'A':'B';const enhanced=visualMode==='B';sea.visible=!enhanced;ocean.setEnabled(enhanced);ocean.reset();atmosphere.setEnabled(enhanced);scene.background.set(enhanced?'#a6b7bf':'#9cbdc8');scene.fog.color.set(enhanced?'#a6b7bf':'#9cbdc8');scene.fog.density=enhanced?.0018:.0027;hemisphere.intensity=enhanced?1.35:2;hemisphere.color.set(enhanced?'#d5e8f0':0xc7e8e7);hemisphere.groundColor.set(enhanced?'#47535b':0x233330);sun.color.set(enhanced?'#ffe0ad':0xffeac2);sun.intensity=enhanced?3.4:3.2;sun.castShadow=enhanced;if(renderer.shadowMap){renderer.shadowMap.enabled=enhanced;renderer.shadowMap.type=THREE.PCFSoftShadowMap;}renderer.toneMappingExposure=enhanced?1.05:1.15;if(!enhanced){sun.position.set(-80,150,80);sun.target.position.set(0,0,0);}for(const e of effects){scene.remove(e.mesh);e.mesh.geometry.dispose();e.mesh.material.dispose();}effects.length=0;ship.traverse(o=>{if(o.isMesh){o.castShadow=enhanced;o.receiveShadow=enhanced;}});}
// The upgraded sea is now the normal view on every load, independent of old links.
setVisualMode('B');
$('audio').textContent='♫';$('audio').style.color='#c8ee9b';updateHUD();requestAnimationFrame(frame);


function animateCaptain(dt){captainAnimationState.state=state;captainAnimationState.speech=Math.max(0,Math.min(1,trumpReactUntil-time));captainAnimator.update(dt,time,captainAnimationState);}
function attachCaptainModel(model){captainAnimator=installCaptainModel({holder:captain,model,previousAnimator:captainAnimator,arms:captainArms,enhanced:visualMode==='B'});}
async function loadShipAssets(){
  if(typeof window==='undefined')return;
  const startButton=$('start');startButton.disabled=true;startButton.firstChild.textContent='Loading ship and captain… ';
  try{
    const loader=new GLTFLoader();
    const captainLoad=loadOptionalCaptain(loader);
    const [asset,captainAsset]=await Promise.all([loader.loadAsync('./ship-v3.glb'),captainLoad]);
    for(const part of proceduralShipParts)ship.remove(part);
    exteriorModel=asset.scene;exteriorModel.traverse(o=>{if(o.isMesh){o.castShadow=visualMode==='B';o.receiveShadow=visualMode==='B';}});ship.add(exteriorModel);
    let captainLoaded=false;
    if(captainAsset)try{attachCaptainModel(captainAsset.scene);captainLoaded=true;}catch(error){console.warn('Captain rig invalid; using original character.',error);}
    if(!captainLoaded)toast('The new captain did not load. Play with the original character or refresh.');
    if(typeof sceneAssets!=='undefined'&&sceneAssets)await sceneAssets.ready;
    visualsReady=true;startButton.disabled=false;startButton.firstChild.textContent='Start voyage ';
  }catch(error){$('fallback').classList.remove('hidden');$('fallback').querySelector('h2').textContent='The ship did not load';$('fallback').querySelector('p').textContent='The ship model could not load. Try refreshing the page.';console.error('Ship asset failed to load',error);}
}
loadShipAssets();
