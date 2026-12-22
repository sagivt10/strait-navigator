import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';

// The check server is a local tool: localhost only, no leaderboard, shipped files untouched.
const out=await fs.mkdtemp(path.join(os.tmpdir(),'device-check-')),port=20000+process.pid%20000;
const child=spawn(process.execPath,['tools/device-check/server.mjs',String(port),out],{stdio:['ignore','pipe','inherit']});
const ask=(url,{method='GET',host=`localhost:${port}`,body}={})=>new Promise((resolve,reject)=>{const req=http.request({host:'127.0.0.1',port,path:url,method,headers:{host}},res=>{let text='';res.on('data',d=>text+=d);res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,text}));});req.on('error',reject);req.end(body);});
try{
  await new Promise((resolve,reject)=>{child.stdout.once('data',resolve);child.once('exit',()=>reject(new Error('server did not start')));});
  for(const [url,method] of [['/api/leaderboard','GET'],['/api/runs','POST']])assert.equal((await ask(url,{method,body:'{}'})).status,503,url);
  assert.equal((await ask('/',{host:'192.168.1.5'})).status,403);
  assert.notEqual((await ask('/%2e%2e/package.json')).status,200);assert.notEqual((await ask('/..%2fpackage.json')).status,200);
  assert.equal((await ask('/check')).headers.location,'/check?coast=cinematic&sea=dynamic&assets=new');assert.equal((await ask('/check?minutes=5')).headers.location,'/check?minutes=5&coast=cinematic&sea=dynamic&assets=new');
  const game=await fs.readFile('dist/game.js','utf8');
  assert.equal((await ask('/game.js?v=21')).text,game,'normal play is served byte for byte');
  assert.match((await ask('/check?coast=cinematic&sea=dynamic&assets=new')).text,/game\.js\?check=1/,'the page still has the script tag the check relies on');
  assert((await ask('/game.js?check=1')).text.includes(game));
  assert.equal((await ask('/report',{method:'POST',body:'{"rows":[]}'})).status,200);assert.equal((await fs.readdir(out)).length,1);
  console.log('PASS: device check is localhost-only, refuses /api, stays inside dist and leaves normal play unchanged.');
}finally{child.kill();await fs.rm(out,{recursive:true,force:true});}
