// Offline evaluator only: truth is never supplied to the controller.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const read=n=>readFileSync(join(process.argv[2]||'run',n),'utf8');
const worlds=JSON.parse(read('worlds.json')),actions=read('actions.jsonl').trim().split('\n').map(x=>JSON.parse(x));
const tally={};
for(const [i,w] of worlds.entries()){
 const k0=w.frames.findIndex(f=>f.visible);if(k0<0)continue;
 const t=tally[w.kind]??={visible:0,reachable:0,hit:0,reachable50:0,hit50:0,avoidableMiss:0};t.visible++;
 const log=actions[i]['lead-60-60'];assert.equal(w.seed,actions[i].seed);
 let x=160,y=90,can=false,got=false,can50=false,got50=false;
 for(let k=1;k<20;k++){
  const f=w.frames[k],cmd=log[k-1];
  if(cmd){const [tick,u,v,fire]=cmd;assert.equal(tick,k-1);if(tick<k0)assert.deepEqual([u,v,fire],[160,90,0]);
   x+=Math.sign(u-x)*Math.min(16,Math.abs(u-x));y+=Math.sign(v-y)*Math.min(16,Math.abs(v-y));
   if(fire&&f.visible&&Math.hypot(x-f.x,y-f.y)<=7){got=true;got50=k-k0<=3}}
  if(!f.visible||k<=k0)continue;
  const span=16*(k-k0);const d=Math.hypot(Math.max(0,Math.abs(f.x-160)-span),Math.max(0,Math.abs(f.y-90)-span));
  if(d<=7){can=true;if(k-k0<=3)can50=true}
 }
 assert.ok(!got||can);assert.ok(!got50||can50);t.reachable+=can;t.hit+=got;t.reachable50+=can50;t.hit50+=got50;t.avoidableMiss+=can&&!got;
}
const s=JSON.parse(read('summary.json')).cells['lead-60-60'].parts;for(const [k,v] of Object.entries(tally)){assert.equal(v.hit,s[k].hits);assert.equal(v.hit50,s[k].by50)}
console.log(JSON.stringify(tally,null,2));
