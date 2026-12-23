import assert from 'node:assert/strict';
import {readFileSync as read} from 'node:fs';
import {createHash} from 'node:crypto';
const h=x=>createHash('sha256').update(x).digest('hex');
function audit(dir){
 const load=name=>read(dir+'/'+name,'utf8');
 const m=JSON.parse(load('manifest.json')),s=JSON.parse(load('summary.json')),truth=load('truth.json');
 assert.equal(h(read(new URL('./arena.mjs',import.meta.url))),m.source);assert.equal(h(truth),m.truthHash);
 const worlds=JSON.parse(truth);assert.equal(worlds.length,m.count);assert.equal(new Set(worlds.map(x=>x.seed)).size,m.count);
 const records=[];
 for(const key of ['react15','react30','react60','predict15','predict30','predict60']){
  const rows=load(key+'.jsonl').trim().split('\n').map(x=>JSON.parse(x));assert.equal(rows.length,m.count);
  let hits=0,visible=0,events=0,shots=0,by50=0,neg=0,falseNeg=0;const delays=[],wall=[];
  for(const [j,t] of rows.entries()){
   const w=worlds[j];assert.equal(w.seed,t.seed);assert.equal(t.rows.length,20);assert.equal((t.predict?'predict':'react')+t.hz,key);
   const first=w.frames.findIndex(f=>f.visible);if(first>=0)visible++;if(w.frames.some(f=>f.active))events++;else{neg++;if(t.rows.some(r=>r.cmd?.fire))falseNeg++}
   let x=160,y=90,done=false,prev=0;
   for(const [i,r] of t.rows.entries()){
    const f=w.frames[i],cmd=t.rows[i-1]?.cmd;assert.equal(i,r.k);assert.equal(r.observed,i*t.hz%60===0&&i<19);assert.equal(Boolean(r.cmd),r.observed);
    assert.ok(prev<=r.tickMs&&r.tickMs<=r.ackMs&&r.ackMs<=r.readyMs&&(!r.observed||r.readyMs<=r.sentMs));prev=r.sentMs??r.readyMs;
    if(cmd){assert.ok(Math.max(Math.abs(cmd.dx),Math.abs(cmd.dy))<=16);x=Math.min(309,Math.max(10,x+cmd.dx));y=Math.min(169,Math.max(10,y+cmd.dy))}
    assert.deepEqual([x,y],[r.px,r.py]);
    const hit=!!cmd?.fire&&!done&&f.visible&&((x-f.x)**2+(y-f.y)**2<=49);
    if(cmd?.fire)shots++;assert.equal(hit,r.result==='hit');
    if(hit){done=true;hits++;if(i-first<=3)by50++;delays.push((i-first)*1000/60);wall.push(r.ackMs-t.rows[first].readyMs)}
    assert.equal(done,r.feedback);records.push([key,w.seed,i,r.cmd,r.result]);
   }
  }
  const a=s[key];for(const [k,v] of Object.entries({hits,visible,events,shots,by50,neg,falseNeg,miss:events-hits}))assert.equal(v,a[k],key+' '+k);
  for(const [list,metric] of [[delays,a.simFirstVisibleToAckMs],[wall,a.wallFirstReadyToAckMs]])if(metric){list.sort((a,b)=>a-b);for(const p of [50,95,99])assert.equal(list.length?+list[Math.ceil(p*list.length/100)-1].toFixed(4):null,metric['p'+p])}
 }
 console.log(dir,records.length,'frames checked');return h(JSON.stringify(records));
}
const dirs=process.argv.slice(2);assert.ok(dirs.length);const digests=dirs.map(audit);assert.equal(new Set(digests).size,1);console.log('PASS',digests[0]);
