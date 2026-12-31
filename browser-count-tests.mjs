import assert from 'node:assert/strict';
import {REPLAY_VERSION,BOARD_VERSION} from './dist/season3-replay.js';
const data = new Map();
const storage = {getItem:k=>data.get(k), setItem:(k,v)=>data.set(k,v), removeItem:k=>data.delete(k)};
const env = {localStorage:storage, crypto:globalThis.crypto, addEventListener(){}};
function box() {
  return {checked:false,addEventListener(k,f){this[k]=f;},set(on){this.checked=on;this.change();}};
}
const choice=box();
globalThis.document={getElementById:k=>k==='browser-count'?choice:null};
Object.defineProperty(globalThis,'localStorage',{value:storage,configurable:true});
globalThis.addEventListener=()=>{};
const {installBrowserCount}=await import('./dist/browser-count.js');
const first=box(), id=installBrowserCount(first,env);
assert.equal(id(),null);assert.equal(data.size,0);
first.set(true);
const a=id();assert.match(a,/^[0-9a-f-]{36}$/);
const second=box(), next=installBrowserCount(second,env);
assert.equal(second.checked,true);assert.equal(next(),a);
second.set(false);assert.equal(id(),null);assert.equal(data.size,0);
first.set(true);assert.notEqual(id(),a);
const key=[...data.keys()][0];
data.set(key,JSON.stringify({id:a,until:Date.now()-1}));
assert.equal(id(),null);assert.equal(data.size,0);
data.set(key,'invalid');assert.equal(id(),null);
first.set(true);assert.ok(id());
for(const root of [{...env,navigator:{globalPrivacyControl:true}},{...env,get localStorage(){throw Error('blocked');}}]){
  const blocked=box(),get=installBrowserCount(blocked,root);
  blocked.set(true);assert.equal(get(),null);assert.equal(blocked.checked,false);
}
data.clear();
const {Season3LeaderboardClient}=await import('./dist/season3-leaderboard-client.js');
const requests=[];
const client=new Season3LeaderboardClient({fetcher:async(path,args)=>{
  requests.push([path,args.headers['X-SN-Browser']]);
  return Response.json({id:'ticket',seed:1,token:'test',version:REPLAY_VERSION,boardVersion:BOARD_VERSION,expiresAt:new Date().toISOString()});
}});
assert.ok(await client.begin());
choice.set(true);assert.ok(await client.begin());assert.ok(await client.begin());
await client.board();choice.set(false);assert.ok(await client.begin());
const browser=requests[1][1];assert.ok(browser);
assert.deepEqual(requests.map(x=>x[1]),[undefined,browser,browser,undefined,undefined]);
Object.assign(process.env,{SUPABASE_URL:'https://db.invalid',SUPABASE_SECRET_KEY:'sb_secret_test',LEADERBOARD_RATE_SALT:'x'.repeat(40),SN_SEASON3:'active'});
const rpc=[],jobs=[];
let fail=false, deny=false;
globalThis.fetch=async(url,opts)=>{
  const fn=url.split('/').pop();
  rpc.push([fn,JSON.parse(opts.body)]);
  if(fn==='sn_count_browser'&&fail)throw Error('offline');
  if(fn==='sn_rate')return Response.json(!deny);
  if(fn==='sn_create_run')return Response.json({expires_at:new Date().toISOString()});
  return Response.json(null);
};
const handler=(await import('./netlify/functions/leaderboard.mjs')).default;
async function issue(value,ctx='production',extra={}){
  return handler(new Request('https://game.example/api/runs?season=v22',{method:'POST',headers:{...(value?{'X-SN-Browser':value}:{}),...extra}}),
    {ip:'192.0.2.2',deploy:{context:ctx},waitUntil:p=>jobs.push(p)});
}
const counts=()=>rpc.filter(([name])=>name==='sn_count_browser');
assert.equal((await issue(a,'deploy-preview')).status,503);assert.equal(rpc.length,0);
assert.equal((await issue()).status,201);assert.equal((await issue('bad')).status,201);
assert.equal((await issue(a,'production',{'Sec-GPC':'1'})).status,201);
deny=true;assert.equal((await issue(a)).status,429);deny=false;
assert.equal(counts().length,0);
for(const token of [a,a,browser]){
  const response=await issue(token);
  assert.equal(response.status,201);
  assert.ok(!(await response.text()).includes(token));
}
await Promise.all(jobs);
assert.equal(counts().length,3);
const digest=counts()[0][1].p_browser;
assert.match(digest,/^[a-f0-9]{64}$/);
assert.deepEqual(Object.keys(counts()[0][1]),['p_browser']);
assert.equal(digest,counts()[1][1].p_browser);assert.notEqual(digest,counts()[2][1].p_browser);
assert.ok(!JSON.stringify(rpc).includes(a));
assert.ok(!JSON.stringify(rpc.filter(x=>x[0]!=='sn_count_browser')).includes(digest));
fail=true;assert.equal((await issue(a)).status,201);await Promise.all(jobs);
console.log('PASS: optional browser count, privacy, preview, rate limits, storage and offline fallback');
