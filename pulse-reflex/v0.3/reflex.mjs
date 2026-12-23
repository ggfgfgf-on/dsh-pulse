// Pulse Reflex 0.3: self-contained, no network or desktop control. Node >=20.
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const sha=x=>createHash('sha256').update(x).digest('hex');
const rates=[60], modes=['lead','memory'], kinds=['clear','turn','cover','hidden','decoy'];
const arms=rates.flatMap(o=>rates.flatMap(c=>modes.map(m=>({o,c,m,id:`${m}-${o}-${c}`}))));
const clip=(x,a,b)=>Math.max(a,Math.min(x,b));
function random(seed){let s=seed>>>0;return n=>{s=(s+0x6D2B79F5)>>>0;let z=Math.imul(s^(s>>>15),s|1);z^=z+Math.imul(z^(z>>>7),z|61);return Math.floor(((z^(z>>>14))>>>0)*n/4294967296)}}
function world(seed){
  const r=random(seed),kind=kinds[seed%5],start=2+r(4),len=[4,8,12][r(3)],turn=1+r(len-1);
  const x0=90+r(141),y0=42+r(97),vx=(r(2)?1:-1)*(3+r(8)),vy=r(9)-4,phase=r(127);
  const bounce=(v,n)=>n-Math.abs(((v%(2*n))+2*n)%(2*n)-n);
  const frames=Array.from({length:20},(_,k)=>{
    const i=k-start,j=kind==='turn'&&i>turn?2*turn-i:i,active=kind!=='decoy'&&i>=0&&i<len;
    return {x:12+bounce(x0+j*vx,295),y:12+bounce(y0+j*vy,155),active,visible:active&&kind!=='hidden'&&!(kind==='cover'&&(i===1||i===2)),a:12+bounce(phase+7*k,295),b:24+bounce(phase+5*k,130)};
  });
  return {seed,kind,start,len,obsPhase:r(4),ctlPhase:r(4),frames};
}
// The camera is a background layer without a cursor. Position comes from own actuator feedback.
function render(f,k){
  const img=new Uint8Array(320*180);
  function disc(x,y,c){for(let j=-7;j<=7;j++){const w=Math.floor(Math.sqrt(49-j*j));const i=(y+j)*320+x;img.fill(c,i-w,i+w+1)}}
  disc(f.a,30+4*k,3);disc(280-9*k,f.b,4);if(f.visible)disc(f.x,f.y,2);return img;
}
function detect(img){
  let x=0,y=0,n=0;for(let i=img.indexOf(2);i>=0;i=img.indexOf(2,i+1)){x+=i%320;y+=Math.floor(i/320);n++}
  return n?[x/n,y/n]:null;
}
function agent(mode){
  let last=null;
  return {see(img,k){const p=detect(img);if(!p){if(mode!=='memory'||!last||k-last.k>2)last=null;return}
    const [x,y]=p,vx=last?(x-last.x)/(k-last.k):0,vy=last?(y-last.y)/(k-last.k):0;last={x,y,vx,vy,k};},
    decide(k,x,y){if(!last)return [x,y,0];
      const h=mode==='react'?0:k+1-last.k;
      const tx=clip(Math.round(last.x+h*last.vx),10,309),ty=clip(Math.round(last.y+h*last.vy),10,169);
      const canReach=Math.hypot(Math.max(0,Math.abs(tx-x)-16),Math.max(0,Math.abs(ty-y)-16))<=7;
      const fire=canReach&&(mode!=='memory'||last.k===k);return [tx,ty,+fire];}
  };
}
const due=(k,hz,phase)=>(k-phase)%(60/hz)===0;
function advance(x,t){return x+clip(t-x,-16,16)}
function play(w,pixels,arm){
  const policy=agent(arm.m),actions=[];let x=160,y=90,tx=x,ty=y,hit=false,fire=0;
  for(let k=0;k<20;k++){
    x=advance(x,tx);y=advance(y,ty);const f=w.frames[k];
    if(fire&&f.visible&&(x-f.x)**2+(y-f.y)**2<=49)hit=true;
    if(hit||k===19)break;
    fire=0;if(due(k,arm.o,w.obsPhase))policy.see(pixels[k],k);
    if(due(k,arm.c,w.ctlPhase)){[tx,ty,fire]=policy.decide(k,x,y);actions.push([k,tx,ty,fire])}
  }
  return actions;
}
// Independent replay: reconstruct every position from actions, enforce update grid, classify shots at arrival.
function replay(w,a,actions){
  let x=160,y=90,u=x,v=y,index=0,fire=0,seen=0,hit=0,ticks=-1,expired=0,covered=0,wrong=0,observations=0;
  const first=w.frames.findIndex(f=>f.visible);
  for(let k=0;k<20;k++){
    x=Math.max(x-16,Math.min(x+16,u));y=Math.max(y-16,Math.min(y+16,v));const f=w.frames[k];
    if(fire){if(!f.active)expired++;else if(!f.visible)covered++;else if(Math.hypot(x-f.x,y-f.y)>7)wrong++;else{hit=1;ticks=k-first;assert.ok(ticks>=1&&seen);break}}
    if(k===19)break;fire=0;
    if(k%(60/a.o)===w.obsPhase%(60/a.o)){observations++;if(f.visible)seen=1}
    if(k%(60/a.c)===w.ctlPhase%(60/a.c)){
      const cmd=actions[index++];assert.equal(cmd.length,4);assert.equal(cmd[0],k);[,u,v,fire]=cmd;
      assert.ok(Number.isInteger(u)&&u>=10&&u<=309&&Number.isInteger(v)&&v>=10&&v<=169&&[0,1].includes(fire));
      if(fire&&a.m==='memory')assert.equal(k%(60/a.o),w.obsPhase%(60/a.o));
    }
  }
  assert.equal(index,actions.length);return {seed:w.seed,kind:w.kind,visible:+(first>=0),seen,hit,ticks,by50:+(hit&&ticks<=3),expired,covered,wrong,bad:expired+covered+wrong,observations,commands:index};
}
function aggregate(rows){
  const sum=key=>rows.reduce((s,t)=>s+t[key],0),times=rows.filter(t=>t.hit).map(t=>t.ticks).sort((a,b)=>a-b);
  const q=p=>times.length?+(times[Math.ceil(times.length*p)-1]*1000/60).toFixed(2):null;
  const bad=sum('bad'),hits=sum('hit'),vis=sum('visible'),negative=rows.filter(r=>r.kind==='decoy').length;
  return {n:rows.length,events:rows.length-negative,visible:vis,seen:sum('seen'),hits,visibleMiss:vis-hits,by50:sum('by50'),shots:hits+bad,bad,expired:sum('expired'),covered:sum('covered'),wrong:sum('wrong'),negative,negativeWithShot:rows.filter(r=>r.kind==='decoy'&&r.bad).length,p50:q(.5),p95:q(.95),p99:q(.99),observations:sum('observations'),commands:sum('commands')};
}
function paired(A,B){
  const rng=random(63791),d=[];let wins=0,losses=0;
  for(let i=0;i<A.length;i++){assert.equal(A[i].seed,B[i].seed);if(!A[i].visible)continue;const v=A[i].hit-B[i].hit;d.push(v);wins+=+(v>0);losses+=+(v<0)}
  const reps=Array.from({length:3000},()=>{let s=0;for(let j=0;j<d.length;j++)s+=d[rng(d.length)];return s}).sort((a,b)=>a-b);
  const pp=x=>+(100*x/d.length).toFixed(2);return {wins,losses,pp:pp(wins-losses),ci:[pp(reps[74]),pp(reps[2924])]};
}
function checks(){
  assert.deepEqual(detect(render({x:55,y:90,a:55,b:30,visible:true},0)),[55,90]);
  const w=world(10000);w.obsPhase=w.ctlPhase=0;w.frames.forEach((f,k)=>Object.assign(f,{x:208,y:90,active:k>=1,visible:k>=1}));
  const a={o:60,c:15,m:'lead'},imgs=w.frames.map(render);const trace=play(w,imgs,a);
  assert.deepEqual(trace.slice(0,3),[[0,160,90,0],[4,208,90,0],[8,208,90,1]]);assert.equal(replay(w,a,trace).ticks,8);
  assert.throws(()=>replay(w,a,trace.slice(1)));
  const blind=play(w,imgs.map(()=>new Uint8Array(320*180)),a);assert.equal(replay(w,a,blind).hit,0);
  const mem=agent('memory');mem.see(imgs[1],1);mem.see(imgs[0],2);assert.deepEqual(mem.decide(2,208,90),[208,90,0]);mem.see(imgs[0],3);mem.see(imgs[3],4);assert.equal(mem.decide(4,208,90)[2],1);
  assert.equal(advance(160,305),176);assert.equal(advance(160,150),150);
}
export async function run(folder,verify=false){
  checks();const out=resolve(folder),read=name=>readFile(join(out,name),'utf8'),write=(name,text)=>writeFile(join(out,name),text,{flag:'wx'});
  const source=sha(await readFile(new URL(import.meta.url)));
  const protocol={source,version:'0.3',hz:60,steps:20,maxAxisStep:16,radius:7,seedStart:3300000,count:1200,rates,modes,primary:['memory-60-60','lead-60-60'],clock:'simulation',phase:'independent modulo 4',trigger:'single pulse on next tick',motion:'hold destination between commands'};
  const worlds=Array.from({length:protocol.count},(_,j)=>world(protocol.seedStart+j));const raw=JSON.stringify(worlds);protocol.truth=sha(raw);
  if(!verify){await mkdir(out);await write('protocol.json',JSON.stringify(protocol,null,2));await write('worlds.json',raw)}
  else{assert.deepEqual(JSON.parse(await read('protocol.json')),protocol);assert.equal(sha(await read('worlds.json')),protocol.truth)}
  const data=Object.fromEntries(arms.map(a=>[a.id,[]])),logs=[];const saved=verify?(await read('actions.jsonl')).trim().split('\n'):null;
  if(verify)assert.equal(saved.length,worlds.length);
  for(const [i,w] of worlds.entries()){
    const images=w.frames.map(render),trace={seed:w.seed};const stored=verify?JSON.parse(saved[i]):null;
    for(const a of arms){const cmds=play(w,images,a);trace[a.id]=cmds;data[a.id].push(replay(w,a,verify?stored[a.id]:cmds))}
    if(verify)assert.deepEqual(stored,trace);logs.push(JSON.stringify(trace));
  }
  const text=logs.join('\n')+'\n';const summary={trace:sha(text),cells:{},comparisons:{}};
  for(const a of arms){const rows=data[a.id];summary.cells[a.id]={...aggregate(rows),parts:Object.fromEntries(kinds.map(k=>[k,aggregate(rows.filter(r=>r.kind===k))]))}}
  for(const [x,y] of [protocol.primary])summary.comparisons[x+' vs '+y]=paired(data[x],data[y]);

  if(verify){assert.deepEqual(JSON.parse(await read('summary.json')),summary)}else{await write('actions.jsonl',text);await write('summary.json',JSON.stringify(summary,null,2))}
  return summary;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  const [, ,mode,folder]=process.argv;assert.ok(['run','verify'].includes(mode)&&folder,'node reflex.mjs run|verify DIRECTORY');
  const r=await run(folder,mode==='verify');console.log(mode,r.trace,r.comparisons);
}
