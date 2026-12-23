// Pulse Reflex | offline moving-target microbenchmark. Node 20+, no packages.
import {performance} from 'node:perf_hooks';
import {createHash} from 'node:crypto';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {platform,arch,cpus} from 'node:os';
import {setTimeout as sleep} from 'node:timers/promises';
import assert from 'node:assert/strict';

const W=320,H=180,T=20,dt=1000/60,limit=16,R=7;
const now=()=>performance.now();
const hash=data=>createHash('sha256').update(data).digest('hex');
function rng(seed){
  let state=seed>>>0;
  return n=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return Math.floor(n*state/4294967296)};
}
function scene(seed){
  const draw=rng(seed), start=2+draw(4), len=[4,8,12][draw(3)];
  const kind=['clear','turn','cover','hidden','decoy'][seed%5];
  const x=90+draw(141),y=42+draw(97),vx=(draw(2)?1:-1)*(3+draw(8)),vy=draw(9)-4;
  const bend=1+draw(len-1),phase=draw(127), frames=[];
  const bounce=(v,size)=>size-Math.abs(((v%(2*size))+2*size)%(2*size)-size);
  for(let k=0;k<T;k++){
    const i=k-start, j=kind==='turn'&&i>bend?2*bend-i:i;
    const active=kind!=='decoy'&&i>=0&&i<len;
    const hidden=kind==='hidden'||(kind==='cover'&&i>=1&&i<=2);
    frames.push({k,active,visible:active&&!hidden,x:12+bounce(x+vx*j,295),y:12+bounce(y+vy*j,155),
      decoys:[[12+bounce(phase+7*k,295),30+k*4],[280-k*9,24+bounce(phase+5*k,130)]]});
  }
  return {seed,kind,start,len,frames};
}
// Indexed pixels: 0 background, 1 cursor arms, 2 target, 3 and 4 decoys, 5 hit receipt.
function render(frame,px,py,hit){
  const a=new Uint8Array(W*H);
  function disc(x,y,r,c){for(let j=-r;j<=r;j++){const w=Math.floor(Math.sqrt(r*r-j*j));a.fill(c,(y+j)*W+x-w,(y+j)*W+x+w+1)}}
  frame.decoys.forEach(([x,y],i)=>disc(x,y,R,i+3));
  if(frame.visible&&!hit)disc(frame.x,frame.y,R,2);
  for(const s of [-10,-9,9,10]){a[py*W+px+s]=1;a[(py+s)*W+px]=1}
  if(hit)a[0]=5;
  return a;
}
function centroid(a,c){
  let x=0,y=0,n=0;
  for(let i=a.indexOf(c);i>=0;i=a.indexOf(c,i+1)){x+=i%W;y+=Math.floor(i/W);n++}
  return n?[Math.round(x/n),Math.round(y/n)]:null;
}
const bound=(x,a,b)=>Math.max(a,Math.min(x,b));
// No frame object, world coordinates, seed or future input supplied to the policy.
function controller(predict){
  let last=null;
  return (pixels,tick)=>{
    const target=centroid(pixels,2), cursor=centroid(pixels,1);
    if(!target){last=null;return {dx:0,dy:0,fire:false}}
    const [x,y]=target; let tx=x,ty=y;
    if(predict&&last){tx+=Math.round((x-last.x)/(tick-last.tick));ty+=Math.round((y-last.y)/(tick-last.tick))}
    last={x,y,tick};
    const dx=bound(tx-cursor[0],-limit,limit),dy=bound(ty-cursor[1],-limit,limit);
    return {dx,dy,fire:Math.hypot(tx-cursor[0]-dx,ty-cursor[1]-dy)<=R};
  };
}
function apply(f,px,py,done,cmd){
  if(!cmd)return {px,py,result:'idle'};
  px=bound(px+cmd.dx,10,W-11);py=bound(py+cmd.dy,10,H-11);
  let result='move';
  if(cmd.fire)result=done?'duplicate':!f.active?'expired':!f.visible?'occluded':Math.hypot(px-f.x,py-f.y)<=R?'hit':'offTarget';
  return {px,py,result};
}
async function trial(s,hz,predict,paced,policy=controller(predict)){
  const rows=[];let px=160,py=90,cmd=null,done=false;const base=now();
  for(const frame of s.frames){
    const k=frame.k;
    if(paced){const wait=base+k*dt-now();if(wait>0)await sleep(wait)}
    const tickMs=now()-base;
    const ack=apply(frame,px,py,done,cmd);px=ack.px;py=ack.py;
    const ackMs=now()-base;done ||= ack.result==='hit';
    const pixels=render(frame,px,py,done);const readyMs=now()-base;
    const observed=k%(60/hz)===0&&k<T-1;
    cmd=observed?policy(pixels,k):null;const sentMs=observed?now()-base:null;
    rows.push({k,tickMs,ackMs,readyMs,observed,sentMs,px,py,result:ack.result,cmd,feedback:pixels[0]===5});
  }
  return {seed:s.seed,kind:s.kind,hz,predict,rows};
}
function pct(arr,q){if(!arr.length)return null;const a=[...arr].sort((x,y)=>x-y);return +a[Math.ceil(a.length*q)-1].toFixed(4)}
function dist(a){return {n:a.length,p50:pct(a,.5),p95:pct(a,.95),p99:pct(a,.99)}}
function score(trials,worlds,paced){
  const sim=[],cpu=[],wall=[],dispatch=[],feedback=[],slip=[];let visible=0,events=0,hits=0,seen=0,by50=0,neg=0,falseNeg=0;
  const invalid={expired:0,offTarget:0,occluded:0,duplicate:0};
  for(const {seed,rows} of trials){
    const s=worlds.get(seed),first=s.frames.findIndex(f=>f.visible);
    if(s.kind!=='decoy')events++;else{neg++;if(rows.some(r=>r.cmd?.fire))falseNeg++}
    if(first>=0)visible++;
    if(rows.some(r=>r.observed&&s.frames[r.k].visible&&!r.feedback))seen++;
    for(const r of rows){
      if(r.observed)cpu.push(r.sentMs-r.readyMs);
      if(paced)slip.push(r.tickMs-r.k*dt);
      if(Object.hasOwn(invalid,r.result))invalid[r.result]++;
      if(r.result!=='hit')continue;
      hits++;const delta=(r.k-first)*dt;sim.push(delta);if(r.k-first<=3)by50++;
      if(paced){wall.push(r.ackMs-rows[first].readyMs);dispatch.push(r.ackMs-rows[r.k-1].sentMs);feedback.push(r.readyMs-rows[first].readyMs)}
    }
  }
  const bad=Object.values(invalid).reduce((a,b)=>a+b,0);
  return {trials:trials.length,events,visible,hidden:events-visible,seen,hits,miss:events-hits,visibleMiss:visible-hits,by50,neg,falseNeg,invalid,shots:hits+bad,simFirstVisibleToAckMs:dist(sim),policyWallMs:dist(cpu),
    ...(paced?{wallFirstReadyToAckMs:dist(wall),wallSendToAckMs:dist(dispatch),wallFirstReadyToFeedbackMs:dist(feedback),wallTickDriftMs:dist(slip)}:{})};
}
async function tests(){
  const f={active:true,visible:true,x:53,y:99,decoys:[[40,20],[52,98]]};
  assert.deepEqual(centroid(render(f,43,99,false),2),[53,99]);
  const fire={dx:0,dy:0,fire:true};
  assert.equal(apply(f,60,99,false,fire).result,'hit');assert.equal(apply(f,61,99,false,fire).result,'offTarget');
  assert.equal(apply({...f,visible:false},53,99,false,fire).result,'occluded');
  assert.equal(apply({...f,active:false},53,99,false,fire).result,'expired');
  const ss=[0,3,4].map(seed=>({...scene(seed),frames:Array.from({length:T},(_,k)=>({...f,k,x:160,y:90,active:seed!==4&&k>=2&&k<6,visible:seed===0&&k>=2&&k<6}))}));
  const t=await Promise.all(ss.map(s=>trial(s,60,false,false)));const m=score(t,new Map(ss.map(s=>[s.seed,s])),false);
  assert.deepEqual([m.events,m.visible,m.hits,m.miss,m.neg,m.falseNeg,m.simFirstVisibleToAckMs.p50],[2,1,1,1,1,0,16.6667]);
  assert.equal(t[0].rows[2].result,'move');assert.equal(t[0].rows[3].feedback,true);
  assert.deepEqual(scene(401),scene(401));
}
export async function run(dir,count=300,paced=false,start=70101){
  assert.ok(Number.isSafeInteger(count)&&count>=5&&count%5===0&&Number.isSafeInteger(start)&&start>=0);
  await tests();const out=resolve(dir);await mkdir(out,{recursive:false});
  const seedRng=rng(start),worlds=new Map();
  for(let i=0;i<count;i++){let seed;do{seed=seedRng(800000000)*5+i%5}while(worlds.has(seed));worlds.set(seed,scene(seed))}
  const groups={};const schedule=[15,30,60].flatMap(hz=>[false,true].map(predict=>({hz,predict})));
  const manifest={protocol:'reflex-0.1',count,start,paced,node:process.version,os:platform(),arch:arch(),cpu:cpus()[0]?.model,source:hash(await readFile(new URL(import.meta.url))),schedule,W,H,T,limit,R,dt};
  const truth=JSON.stringify([...worlds.values()]);manifest.truthHash=hash(truth);
  await writeFile(resolve(out,'manifest.json'),JSON.stringify(manifest,null,2));await writeFile(resolve(out,'truth.json'),truth);
  for(let i=0;i<4;i++)await trial(scene(i),60,true,false);
  for(const s of worlds.values()){
    const order=schedule.slice();for(let j=order.length-1;j>0;j--){const l=seedRng(j+1);[order[l],order[j]]=[order[j],order[l]]}
    for(const {hz,predict} of order){const id=(predict?'predict':'react')+hz;(groups[id]??=[]).push(await trial(s,hz,predict,paced))}
  }
  const summary={};for(const id of Object.keys(groups).sort()){const trials=groups[id];summary[id]=score(trials,worlds,paced);
    await writeFile(resolve(out,id+'.jsonl'),trials.map(t=>JSON.stringify(t)).join('\n')+'\n');}
  await writeFile(resolve(out,'summary.json'),JSON.stringify(summary,null,2));return summary;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  const [, ,dir,count,mode='fast',start]=process.argv;assert.ok(dir&&['fast','paced'].includes(mode),'node arena.mjs OUTPUT [300] [fast|paced] [70101]');
  console.log(JSON.stringify(await run(dir,Number(count??300),mode==='paced',Number(start??70101)),null,2));
}
