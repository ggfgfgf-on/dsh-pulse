// Pulse Reflex 0.5. Offline pursuit and reacquisition only. Node 20+.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const sha=x=>createHash('sha256').update(x).digest('hex');
const modes=['reset','keep2','keep6','cut2'];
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

function stream(seed){
 const rand=dice(seed^0x531ae),arr=[];
 for(let t=0;t<N-1;t++){const q=rand(100);arr.push(q<8?-1:q<20&&t?arr[t-1]:Math.max(-1,t-rand(5)))}return arr;
}
function play(s,img,m,tape){
 const ttl=m==='reset'?0:m==='keep2'?2:6;let x=160,y=90,last=-1,prev=null;const log=[];
 for(const [k,f] of tape.entries()){
   const fresh=f>last;let p=null;
   if(fresh){last=f;p=locate(img[f]);if(prev&&f-prev.f>ttl+1)prev=null;
     if(p){const [u,v]=p;prev={u,v,f,vx:prev?(u-prev.u)/(f-prev.f):0,vy:prev?(v-prev.v)/(f-prev.f):0}}
     else if(prev&&f-prev.f>ttl)prev=null;
   }
   let dx=0,dy=0,fire=0;
   if(prev&&k-prev.f<=ttl+4){const h=k+1-prev.f,tx=prev.u+prev.vx*h,ty=prev.v+prev.vy*h;
     dx=clamp(Math.round(tx)-x,-16,16);dy=clamp(Math.round(ty)-y,-16,16);
     fire=+(p?.[2]===2&&(m!=='cut2'||k-f<=2)&&Math.hypot(tx-x-dx,ty-y-dy)<=7);}
   log.push([dx,dy,fire]);x=clamp(x+dx,10,309);y=clamp(y+dy,10,169);const [a,b,c]=s.frames[k+1];if(fire&&c===2&&(a-x)**2+(b-y)**2<=49)break;
 }return log;
}
function audit(s,cmds,tape){
  let x=160,y=90,hit=0,late=0,off=0,ticks=null;
  for(const [k,[a,b,fire]] of cmds.entries()){
    assert.ok(!hit&&k<N-1&&Number.isInteger(a)&&Number.isInteger(b)&&Math.max(Math.abs(a),Math.abs(b))<=16&&(fire===0||fire===1));
    
    x=Math.min(309,Math.max(10,x+a));y=Math.min(169,Math.max(10,y+b));
    if(!fire)continue;assert.ok(tape[k]>Math.max(-1,...tape.slice(0,k)));assert.equal(s.frames[tape[k]][2],2);
    const [u,v,color]=s.frames[k+1];if(color!==2){late++;continue}
    if(Math.hypot(x-u,y-v)>7){off++;continue}
    hit=1;ticks=k+1-s.release;assert.ok(ticks>=k-tape[k]+1&&ticks<s.end-s.release);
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

const data=Object.fromEntries(modes.map(m=>[m,[]])),logs=[];const stats={lost:0,repeat:0,old:0,fresh:0};
for(let seed=5500000;seed<5501500;seed++){
 const s=scenario(seed),img=s.frames.map(render),tape=stream(seed),row={seed,tape};let high=-1;
 for(const f of tape){stats[f<0?'lost':f===high?'repeat':f<high?'old':'fresh']++;high=Math.max(f,high)}
 for(const m of modes){const cmds=play(s,img,m,tape);row[m]=cmds;data[m].push(audit(s,cmds,tape));if(m==='cut2')cmds.forEach((c,k)=>assert.ok(!c[2]||k-tape[k]<=2))}
 logs.push(JSON.stringify(row));
}
const text=logs.join('\n')+'\n',result={stats,hash:sha(text),source:sha(readFileSync(new URL(import.meta.url))),groups:Object.fromEntries(modes.map(m=>[m,count(data[m])])),primary:compare(data.keep2,data.reset),long:compare(data.keep6,data.keep2),cut:compare(data.cut2,data.keep6)};
if(process.argv[2]==='verify'){assert.equal(sha(readFileSync('trace.jsonl')),result.hash);assert.deepEqual(JSON.parse(readFileSync('jitter.json')),result)}else{writeFileSync('trace.jsonl',text,{flag:'wx'});writeFileSync('jitter.json',JSON.stringify(result,null,2),{flag:'wx'})}
console.log(result.hash)
