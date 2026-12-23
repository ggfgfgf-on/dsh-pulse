// Pulse Reflex 0.4. Offline pursuit and reacquisition only. Node 20+.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const sha=x=>createHash('sha256').update(x).digest('hex');
const modes=['reset','keep2','keep6','age6'], delays=[0,1,2];
const W=320,H=180,N=36,R=7,STEP=16;
function dice(seed){let a=seed>>>0;return n=>{a=(a+0x6d2b79f5)>>>0;let b=Math.imul(a^(a>>>15),a|1);b^=b+Math.imul(b^(b>>>7),b|61);return Math.floor(((b^(b>>>14))>>>0)*n/4294967296)}}
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
function scenario(seed){
  const r=dice(seed),begin=5+r(8),gap=1+r(6),release=begin+gap,end=release+4+r(9);
  const pattern=['steady','reverse','accel','stop'][r(4)],neg=seed%5===0,change=begin+r(gap+3);
  let x=60+r(200),y=35+r(110),vx=(3+r(8))*(r(2)?1:-1),vy=r(11)-5;
  const frames=[];
  for(let k=0;k<N;k++){
    if(k===change&&pattern==='reverse'){vx=-vx;vy=-vy}
    if(k===change&&pattern==='stop'){vx=vy=0}
    if(k>=change&&k<change+4&&pattern==='accel')vx+=Math.sign(vx);
    if(x+vx<10||x+vx>309)vx=-vx;if(y+vy<10||y+vy>169)vy=-vy;
    x+=vx;y+=vy;
    const color=k<begin?1:k>=release&&k<end?(neg?1:2):0;
    frames.push([x,y,color]);
  }
  return {seed,begin,gap,release,end,neg,pattern,change,frames};
}
function render([x,y,c],k){
  const pix=new Uint8Array(W*H);
  function disk(cx,cy,v){for(let j=-R;j<=R;j++){const d=Math.floor(Math.sqrt(R*R-j*j));const i=(cy+j)*W+cx;pix.fill(v,i-d,i+d+1)}}
  disk(20+7*k,35+2*k,3);disk(275-6*k,140-3*k,3);if(c)disk(x,y,c);return pix;
}
function locate(p){
  let x=0,y=0,n=0,tag=0;for(let i=0;i<p.length;i++){if(p[i]===1||p[i]===2){x+=i%W;y+=Math.floor(i/W);tag=p[i];n++}}
  return n?[x/n,y/n,tag]:null;
}
// Observation contains only the delayed indexed pixel plane and its timestamp.
function agent(mode){
  let prev=null;const ttl=mode==='reset'?0:mode==='keep2'?2:6;
  return (pixels,frame,k,px,py)=>{
    const item=locate(pixels);
    if(!item&&prev&&frame-prev.frame>ttl)prev=null;
    if(item){const [x,y,tag]=item;const vx=prev?(x-prev.x)/(frame-prev.frame):0,vy=prev?(y-prev.y)/(frame-prev.frame):0;prev={x,y,tag,vx,vy,frame}}
    if(!prev)return [0,0,0];
    const h=(mode==='age6'?k:frame)+1-prev.frame;
    const dx=clamp(Math.round(prev.x+h*prev.vx)-px,-STEP,STEP),dy=clamp(Math.round(prev.y+h*prev.vy)-py,-STEP,STEP);
    const issue=item?.[2]===2&&Math.hypot(prev.x+h*prev.vx-px-dx,prev.y+h*prev.vy-py-dy)<=R;
    return [dx,dy,+issue];
  };
}
function play(s,pix,mode,d){
  const decide=agent(mode),cmds=[];let x=160,y=90;
  for(let k=0;k<N-1;k++){
    const cmd=k<d?[0,0,0]:decide(pix[k-d],k-d,k,x,y);cmds.push(cmd);
    x=clamp(x+cmd[0],10,309);y=clamp(y+cmd[1],10,169);
    const [u,v,c]=s.frames[k+1];if(cmd[2]&&c===2&&(x-u)**2+(y-v)**2<=R**2)break;
  }
  return cmds;
}
// Replay submitted movements from rest. A command cannot take effect in the frame it reads.
function audit(s,cmds,delay){
  let x=160,y=90,hit=0,late=0,off=0,ticks=null;
  for(const [k,[a,b,fire]] of cmds.entries()){
    assert.ok(!hit&&k<N-1&&Number.isInteger(a)&&Number.isInteger(b)&&Math.max(Math.abs(a),Math.abs(b))<=16&&(fire===0||fire===1));
    if(k<delay)assert.deepEqual([a,b,fire],[0,0,0]);
    x=Math.min(309,Math.max(10,x+a));y=Math.min(169,Math.max(10,y+b));
    if(!fire)continue;assert.equal(s.frames[k-delay][2],2);
    const [u,v,color]=s.frames[k+1];if(color!==2){late++;continue}
    if(Math.hypot(x-u,y-v)>7){off++;continue}
    hit=1;ticks=k+1-s.release;assert.ok(ticks>=delay+1&&ticks<s.end-s.release);
  }
  assert.ok(hit||cmds.length===N-1);assert.ok(!s.neg||!(hit+off+late));
  return {seed:s.seed,kind:s.pattern,gap:s.gap,neg:s.neg,hit,ticks,by50:+(hit&&ticks<=3),late,off};
}
function count(rows){
  const sum=field=>rows.reduce((a,r)=>a+r[field],0),t=rows.filter(r=>r.hit).map(r=>r.ticks).sort((a,b)=>a-b);
  const q=p=>t.length?+(t[Math.ceil(p*t.length)-1]*1000/60).toFixed(2):null;
  return {n:rows.length,positive:rows.filter(r=>!r.neg).length,hits:sum('hit'),by50:sum('by50'),bad:sum('off')+sum('late'),off:sum('off'),late:sum('late'),negTrigger:rows.filter(r=>r.neg&&(r.hit+r.off+r.late)).length,p50:q(.5),p95:q(.95)};
}
function compare(a,b){
  let wins=0,losses=0;const diff=[];for(let i=0;i<a.length;i++){assert.equal(a[i].seed,b[i].seed);if(a[i].neg)continue;const v=a[i].hit-b[i].hit;wins+=+(v>0);losses+=+(v<0);diff.push(v)}
  const r=dice(830358),draws=Array.from({length:3000},()=>{let n=0;for(let j=0;j<diff.length;j++)n+=diff[r(diff.length)];return n}).sort((a,b)=>a-b);
  const pp=n=>+(100*n/diff.length).toFixed(2);return {wins,losses,pp:pp(wins-losses),ci:[pp(draws[74]),pp(draws[2924])]};
}
function check(){
  const s={seed:0,pattern:'stop',neg:false,gap:2,release:6,end:12,frames:Array.from({length:N},(_,i)=>[160,90,i<4?1:i>=6&&i<12?2:0])};
  const pix=s.frames.map(render);assert.deepEqual(locate(pix[0]),[160,90,1]);assert.equal(locate(pix[5]),null);
  for(const d of delays)for(const m of modes){const cmds=play(s,pix,m,d);assert.equal(audit(s,cmds,d).ticks,d+1);assert.throws(()=>audit(s,cmds.slice(0,-1),d))}
  const ttl=agent('keep2');ttl(render([270,90,1],0),0,0,160,90);
  for(let t=1;t<=3;t++)assert.deepEqual(ttl(pix[4],t,t,160,90),[t<=2?16:0,0,0]);
  const neg=agent('keep6');assert.deepEqual(neg(render([200,90,1],0),0,0,160,90),[16,0,0]);assert.equal(neg(pix[4],1,1,176,90)[2],0);
  const bad=Array.from({length:35},()=>[0,0,0]);bad[5]=[0,0,1];assert.throws(()=>audit(s,bad,0));bad[5]=[0,0,0];bad[11]=[0,0,1];assert.equal(audit(s,bad,0).late,1);
}
export function main(dir,verify=false){
  check();const read=name=>readFileSync(join(dir,name),'utf8');const write=(name,text)=>writeFileSync(join(dir,name),text,{flag:'wx'});
  const config={version:'0.4',source:sha(readFileSync(new URL(import.meta.url))),modes,delays,N,W,H,R,STEP,hz:60,start:4600000,n:1500,primary:'keep2_0 vs reset_0',unit:'scenario',clock:'logical'};
  if(!verify){mkdirSync(dir);write('protocol.json',JSON.stringify(config,null,2))}else assert.deepEqual(JSON.parse(read('protocol.json')),config);
  const keys=delays.flatMap(d=>modes.map(m=>m+'_'+d));const data=Object.fromEntries(keys.map(k=>[k,[]]));const trace=[],worlds=[];
  const saved=verify?read('actions.jsonl').trim().split('\n'):null;if(verify)assert.equal(saved.length,config.n);
  for(let i=0;i<config.n;i++){const s=scenario(config.start+i),pix=s.frames.map(render),row={seed:s.seed};worlds.push(s);const file=verify?JSON.parse(saved[i]):null;
    for(const d of delays)for(const m of modes){const key=m+'_'+d;row[key]=play(s,pix,m,d);data[key].push(audit(s,verify?file[key]:row[key],d))}
    if(verify)assert.deepEqual(file,row);trace.push(JSON.stringify(row));
  }
  const a=trace.join('\n')+'\n',w=JSON.stringify(worlds);const summary={actions:sha(a),truth:sha(w),groups:{},diff:{}};
  for(const key of keys){const rows=data[key];const part=fn=>count(rows.filter(r=>!r.neg&&fn(r)));summary.groups[key]={...count(rows),short:part(r=>r.gap<=2),long:part(r=>r.gap>2),byMotion:Object.fromEntries(['steady','reverse','accel','stop'].map(k=>[k,part(r=>r.kind===k)]))}}
  for(const d of delays)for(const [l,r] of [['keep2','reset'],['keep6','keep2'],['age6','keep6']])summary.diff[l+' vs '+r+' @ '+d]=compare(data[l+'_'+d],data[r+'_'+d]);
  assert.deepEqual(data.keep6_0,data.age6_0);
  if(verify){assert.equal(sha(read('actions.jsonl')),summary.actions);assert.equal(sha(read('worlds.json')),summary.truth);assert.deepEqual(JSON.parse(read('summary.json')),summary)}else{write('actions.jsonl',a);write('worlds.json',w);write('summary.json',JSON.stringify(summary,null,2))}
  return summary;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){const [, ,mode,dir]=process.argv;assert.ok(dir&&['run','verify'].includes(mode));console.log(mode,main(dir,mode==='verify').actions)}
