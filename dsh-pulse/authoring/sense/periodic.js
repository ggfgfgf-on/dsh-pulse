// The frozen Pulse 17 periodic readout. The input adapter below converts the
// panel luminance convention and tracks capture time, not predicted arrival time.
import {readFileSync} from "node:fs"
import {createHash} from "node:crypto"
const local=n=>new URL(n,import.meta.url)
const bounded=(x,a,b)=>Math.min(b,Math.max(a,x))
const sigmoid=x=>1/(1+Math.exp(-x)),swish=x=>x*sigmoid(x)
const clip=x=>bounded(x,-1,1)
const fraction=x=>x-Math.floor(x)
let bank
function weights(seed){
  if(!bank){
    const raw=readFileSync(local("clock.f32")),cfg=JSON.parse(readFileSync(local("clock-model.json")))
    if(raw.length!==4*cfg.size||createHash("sha256").update(raw).digest("hex")!==cfg.sha256)throw Error("Unexpected clock parameters")
    const all=new Float32Array(raw.buffer,raw.byteOffset,cfg.size)
    bank=new Map(Object.entries(cfg.seeds).map(([key,shapes])=>[Number(key),Object.fromEntries(
      Object.entries(shapes).map(([k,[i,n]])=>[k,all.subarray(i,i+n)]))]))
  }
  if(!bank.has(seed))throw Error("Unknown checkpoint")
  return bank.get(seed)
}
function linear(w,name,x){
  const kernel=w[name+".weight"],bias=w[name+".bias"],y=new Float32Array(kernel.length/x.length)
  for(let i=0,p=0;i<y.length;i++){
    let s=bias?.[i]??0
    for(let j=0;j<x.length;j++)s+=kernel[p++]*x[j]
    y[i]=s
  }
  return y
}
function norm(w,name,x){
  const avg=x.reduce((a,b)=>a+b,0)/x.length
  const den=Math.sqrt(1e-5+x.reduce((s,v)=>s+(v-avg)**2,0)/x.length)
  return x.map((v,i)=>(v-avg)/den*w[name+".weight"][i]+w[name+".bias"][i])
}
function next(due,remaining,lag){
  const t=(due+lag)/16,k=Math.floor(t+.5)
  return t>8.5?bounded((t+remaining)/3,3,7):t<1.5?2:k>=2&&k<=8?k:remaining
}
const dark=(.299*25+.587*32+.114*43)/255
const blue=(.299*70+.587*130+.114*180)/255
const trainDark=100/765,contrast=(94/255)/(blue-dark)
const filled=(blue-dark)*24/36
const detail=(reason,workMs)=>({policy:"periodic",interval:bounded(Math.max(80,Math.ceil(2*workMs)),32,160),fallback:true,reason})

// Accept only the calibrated dark surround and a monotone left-filled bar.
// Static headers and intermittent changes must not enable the predictor.
function phaseOf(grid){
  if(!Array.isArray(grid)||grid.length!==16||!grid.every(v=>Number.isFinite(v)&&v>=0&&v<=1))return null
  if([4,7,8,11,12,13,14,15].some(i=>Math.abs(grid[i]-dark)>.042))return null
  const top=grid.slice(0,4).map(v=>(v-dark)/filled)
  if(top.some((v,i)=>v<-.12||v>1.15||(i&&v>top[i-1]+.10)))return null
  if(top.filter(v=>v>.14&&v<.86).length>1)return null
  return bounded(top.reduce((s,v)=>s+v,0)/(4*248/256),0,1)
}

export class PeriodicClock {
  #w;#state;#step;#prev;#phase;#frequency;#captured;#origin;#count;#wrapped;#previousPhase;#observed
  constructor(){this.#w=weights(17);this.reset()}
  reset(){
    this.#state=new Float32Array(48);this.#step=0;this.#prev=null;this.#phase=0;this.#frequency=1/180
    this.#captured=null;this.#count=0;this.#wrapped=false;this.#previousPhase=null;this.#observed=null
  }
  #forecast(input){
    const w=this.#w,u=norm(w,"enc.2",linear(w,"enc.0",input).map(swish))
    const hx=linear(w,"cell.x",u),hh=linear(w,"cell.h",this.#state)
    const dt=.16*bounded(input[23],.001,1)
    this.#state=this.#state.map((h,i)=>{
      const tau=.025+.85*sigmoid(w["cell.tau"][i])
      const alpha=-Math.expm1(-(1+3*sigmoid(hx[i+48]+hh[i+48]))*dt/tau)
      return h+alpha*(Math.tanh(hx[i]+hh[i])-h)
    })
    const layer=norm(w,"norm",u.map((v,i)=>v+this.#state[i]))
    const q=linear(w,"forecast.2",linear(w,"forecast.0",layer).map(swish))
    const max=Math.max(...q),p=q.map(v=>Math.exp(v-max)),half=p.reduce((x,y)=>x+y,0)/2
    let sum=0;for(let i=0;i<17;i++){sum+=p[i];if(sum>=half)return i+1}
    return 17
  }
  observe(grid,workMs,at,ready=at){
    const old=this.#observed,elapsed=old===null?0:at-old
    if(!Number.isFinite(at+ready+workMs)||workMs<0||workMs>80||ready<at||ready-at>80||
       (old!==null&&(elapsed<=0||elapsed>175))){this.reset();return detail("timing",0)}
    const pc=phaseOf(grid)
    if(pc===null){this.reset();return detail("layout",workMs)}
    if(old!==null){
      const turn=fraction(pc-this.#previousPhase)
      const fits=v=>v>=elapsed/270-.095&&v<=elapsed/112+.095
      if((turn<.018||turn>.982)&&elapsed<105 || !(fits(turn)||fits(turn+1))){
        this.reset();return detail("phase",workMs)
      }
      if(pc<this.#previousPhase-.12)this.#wrapped=true
      this.#count++
    }
    this.#previousPhase=pc;this.#observed=at
    const stamp=at,dt=this.#captured===null?1:Math.max(1,at-this.#captured)
    const valid=this.#captured!==null,prediction=this.#phase+dt*this.#frequency
    const shift=valid?fraction(pc-prediction+.5)-.5:0
    this.#phase=valid?fraction(prediction+.9*shift):pc
    this.#frequency=bounded(this.#frequency+.48*shift/Math.max(dt,24),1/270,1/112)
    this.#captured=stamp
    if(!this.#step)this.#origin=stamp
    let tick=Math.round((stamp-this.#origin)/16)
    if(this.#step>=12||63-tick<(12-this.#step)*2||63-tick>(12-this.#step)*8){
      this.#step=0;this.#origin=stamp;tick=0;this.#state.fill(0);this.#prev=null
    }
    const j=this.#step,ageMs=ready-at
    const gray=Float32Array.from(grid,v=>bounded(trainDark+(v-dark)*contrast,0,1))
    // Native periods are measured from capture start, not from JS receipt.
    const due=(1-this.#phase)/this.#frequency
    const delta=this.#prev?gray.reduce((s,v,i)=>s+Math.abs(v-this.#prev[i]),0)/2:0
    const phi=2*Math.PI*pc,rem=(63-tick)/(12-j)
    const input=Float32Array.from([...gray,pc,Math.sin(phi),Math.cos(phi),+((gray[9]+gray[10])/2>.355),
      clip(this.#frequency*180-1),2*shift,bounded(ageMs/32,0,1),Math.min(dt/160,1),+valid,due/270,
      ((1-pc)*180-Math.max(ageMs,0))/200,clip(workMs/40),clip(delta),clip(4*(tick/63-j/12)),tick/63,j/12])
    const median=this.#forecast(input),left=11-j
    const pick=x=>bounded(Math.ceil(x-.5),Math.max(2,63-tick-8*left),Math.min(8,63-tick-2*left))
    const raw=pick(j?next(due,rem,14):rem),target=pick(next(median*16,rem,12))
    const gap=raw+Number(j>0&&target>raw)
    this.#prev=gray;this.#step++
    if(this.#count<3||!this.#wrapped){
      if(this.#count>=6)this.reset()
      return detail("acquiring",workMs)
    }
    if(gap*16<=ageMs)return detail("late",workMs)
    return {policy:"periodic",interval:bounded(Math.max(gap*16,Math.ceil(workMs*2)),32,160),
      adjusted:gap!==raw,fallback:false,reason:"locked"}
  }
}
