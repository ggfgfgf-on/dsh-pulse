// CPU implementation of the two study/refine.py Hier clocks. A kernel is shared,
// but temporal state, skipped deltas and slow-path outputs belong to one stream.
import {readFileSync} from "node:fs"
import {createHash} from "node:crypto"

const sigmoid=x=>1/(1+Math.exp(-x)),silu=x=>x*sigmoid(x)
const plus=x=>Math.max(x,0)+Math.log1p(Math.exp(-Math.abs(x)))
const clip=x=>Math.max(-1,Math.min(x,1))
const zeros=n=>new Float32Array(n)
const kernels=new Map()
function kernel(name){
  if(kernels.has(name))return kernels.get(name)
  if(name!=="dual1"&&name!=="dual2")throw Error("Unknown Duplex weights")
  const file=readFileSync(new URL(name+".f32",import.meta.url))
  const meta=JSON.parse(readFileSync(new URL(name+".json",import.meta.url),"utf8"))
  if(meta.name!==name || file.length!==79208*4 || createHash("sha256").update(file).digest("hex")!==meta.sha256)throw Error("Invalid Duplex weights")
  const tensor=new Float32Array(file.buffer,file.byteOffset,file.length/4),shared={}
  for(const [id,[offset,n,d=1]] of Object.entries(meta.tensors))shared[id]=tensor.subarray(offset,offset+n*d)
  function linear(name,x){
    const w=shared[name+".weight"],b=shared[name+".bias"],y=zeros(w.length/x.length)
    let k=0
    for(let i=0;i<y.length;i++){
      let s=b?.[i]??0
      for(let j=0;j<x.length;j++)s+=x[j]*w[k++]
      y[i]=s
    }
    return y
  }
  function norm(name,x){
    const mu=x.reduce((s,v)=>s+v,0)/x.length
    const den=Math.sqrt(1e-5+x.reduce((s,v)=>s+(v-mu)**2,0)/x.length)
    const w=shared[name+".weight"],b=shared[name+".bias"]
    return x.map((v,i)=>(v-mu)/den*w[i]+b[i])
  }
  function mix(x){
    const a=zeros(64)
    for(const [i,start,end] of [[0,0,10],[1,10,26],[2,26,34],[3,34,44]]){
      const m=`enc.${i}.map.`
      a.set(linear(m+"2",linear(m+"0",x.slice(start,end)).map(silu)),16*i)
    }
    return norm("mix.2",linear("mix.0",a).map(silu))
  }
  function memory(u,dt,state){
    const qkv=linear("memory.qkv",u),g=linear("memory.gates",u),y=zeros(64)
    for(let h=0;h<8;h++){
      const base=h*8,s=h*64,decay=Math.exp(-plus(g[h])*dt*10),beta=sigmoid(g[h+8])
      const q=qkv.subarray(base,base+8),k=qkv.subarray(64+base,72+base)
      for(const vec of [q,k]){
        const d=Math.max(1e-12,Math.hypot(...vec))
        for(let i=0;i<8;i++)vec[i]/=d
      }
      for(let i=0;i<64;i++)state[s+i]*=decay
      for(let j=0;j<8;j++){
        let diff=qkv[128+base+j]
        for(let i=0;i<8;i++)diff-=k[i]*state[s+i*8+j]
        for(let i=0;i<8;i++){
          const a=s+i*8+j
          state[a]+=k[i]*diff*beta
          y[base+j]+=q[i]*state[a]
        }
      }
    }
    return linear("memory.out",y)
  }
  const result={linear,norm,mix,memory};kernels.set(name,result);return result
}
export function clockCatalog(){
  return ["dual1","dual2"].map((name,index)=>{
    let available=true;try{kernel(name)}catch{available=false}
    return {name,available,period:index+1,parameters:79208,use:index?"replay":"panel+replay",fallback:"fixed"}
  })
}
class Dual {
  constructor(period){this.ops=kernel("dual"+period);this.period=period;this.reset()}
  reset(){
    this.h=zeros(64);this.m=zeros(512);this.held=null;this.carry=0;this.step=0
  }
  forward(x,force=false){
    const {linear,norm,mix,memory}=this.ops
    if(x.length!==44 || !x.every(Number.isFinite))throw Error("Invalid Duplex observation")
    const dt=Math.max(.001,Math.min(.16,.16*x[34])),u=mix(x)
    const hx=linear("local.x",u),hh=linear("local.h",this.h)
    const gate=hx.map((v,i)=>v+hh[i])
    this.h=this.h.map((_,i)=>{
      const a=sigmoid(gate[i+192]-dt*10*plus(gate[i+128]))
      return a*Math.tanh(gate[i])+(1-a)*Math.tanh(gate[i+64])
    })
    const update=this.step++%this.period===0 || force
    if(update){this.latent=memory(u,dt+this.carry,this.m);this.carry=0}
    else this.carry+=dt
    const z=norm("norm",linear("merge",[...this.h,...this.latent]).map((v,i)=>v+u[i]))
    if(update){
      const slow=linear("slow.0",z).map(silu)
      this.held={cross:linear("cross",slow),future:linear("future",slow).map(sigmoid),risk:linear("risk",slow)[0]}
    }
    const {cross,future,risk}=this.held
    const v=linear("value",linear("fast.0",z).map((t,i)=>silu(t)+.35*cross[i]))
    const remaining=Math.max(1,Math.round((1-x[39])*12)),tick=Math.round(x[38]*63)
    const energy=Math.min(1,future.reduce((s,f,i)=>s+Math.abs(f-x[10+i]),0)/2)
    const prior=(1-x[38])*63/remaining+1-4*energy
    const q=v.map((v,i)=>.55*(prior-i-2)**2+2*Math.tanh(v))
    let gap=0,best=Infinity
    for(let g=2;g<=8;g++){
      const left=63-tick-g
      if(left<(remaining-1)*2 || left>(remaining-1)*8)continue
      if(q[g-2]<best){best=q[g-2];gap=g}
    }
    return {q,future:future.slice(),risk,gap}
  }
}

export class Dual1 extends Dual {constructor(){super(1)}}
export class Dual2 extends Dual {constructor(){super(2)}}

// Refresh only the slow branch; the caller still gets one ordinary gap.
// At most three extra updates per 12 decisions, using present evidence only.
export class EventDual extends Dual {
  constructor(threshold){
    super(2)
    if(!Number.isFinite(threshold)||threshold<=0||threshold>1)throw Error("Invalid event threshold")
    this.threshold=threshold
  }
  reset(){super.reset();this.previous=null;this.extra=0;this.updates=0}
  forward(x){
    if(x.length!==44||!x.every(Number.isFinite))throw Error("Invalid event observation")
    const prior=this.previous
    const visual=Math.max(x[36],x[37])
    const audio=prior?Math.max(0,...Array.from(x.slice(26,34),(v,i)=>v-prior[i+26])):0
    const text=prior?Math.max(0,x[0]-prior[0]):0
    const boost=!!prior && this.step%2===1 && this.extra<3 && Math.max(visual,audio,text)>=this.threshold
    const result=super.forward(x,boost)
    this.previous=Float32Array.from(x);this.extra+=Number(boost)
    this.updates+=Number(boost||this.step%2===1)
    return {...result,boost,updates:this.updates}
  }
}


// Actual panel timings may differ from a 64-tick training tape. Re-anchor instead
// of continuing an infeasible budget, and leave the native work/credit limits intact.
export class DuplexClock {
  constructor(period=1){this.net=period===2?new Dual2():new Dual1();this.reset()}
  reset(){this.net.reset();this.step=0;this.last=null;this.audio=zeros(8);this.token=zeros(10);this.audioAt=this.tokenAt=null}
  hear(vector,at){this.audio=vector;this.audioAt=at}
  fragment(piece,at){
    const t=piece.trimStart(),pause=this.tokenAt===null?16:at-this.tokenAt
    this.token=[1,Math.min(1,piece.length/4),Math.min(1,piece.length/20),Math.min(1,pause/128),
      Number(t.includes(" ")),Number(t.includes("\n")),...["press","scroll","say","refresh"].map(k=>Number(t.startsWith(k)))]
    this.tokenAt=at
  }
  observe(grid,workMs,at){
    if(!Array.isArray(grid)||grid.length!==16||!grid.every(x=>x>=0&&x<=1&&Number.isFinite(x))||
       !Number.isFinite(at+workMs)||workMs<0||workMs>125||(this.last!==null&&at<=this.last)){this.reset();return {interval:125,fallback:true}}
    let tick=this.step?Math.round((at-this.start)/16):0
    if(this.step>=12 || 63-tick<(12-this.step)*2 || 63-tick>(12-this.step)*8 || (this.last!==null&&at-this.last>300)){
      this.net.reset();this.step=0;tick=0
    }
    if(!this.step)this.start=at
    const dt=this.step?at-this.last:80,progress=tick/63,j=this.step/12
    const diff=grid.map((n,i)=>this.step?Math.abs(n-this.previous[i]):0)
    const history=[dt/160,workMs/40,diff.reduce((a,b)=>a+b,0)/2,Math.max(...diff),progress,j,4*(progress-j),+!this.step,dt/80,1]
    const fade=(v,ts,k)=>ts===null||ts>at?zeros(v.length):v.map(n=>n*k**Math.floor((at-ts)/16))
    const x=[...fade(this.token,this.tokenAt,.74),...grid,...fade(this.audio,this.audioAt,.55),...history.map(clip)]
    const result=this.net.forward(x)
    this.previous=grid.slice();this.last=at;this.step++
    return {interval:Math.min(160,Math.max(Math.ceil(2*workMs),result.gap?result.gap*16:125)),
      forecast:Array.from(result.future),riskHint:sigmoid(result.risk),fallback:!result.gap}
  }
}
