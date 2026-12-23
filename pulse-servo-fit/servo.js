// Observation scheduling only. No reference to a model client, actuator, UIA or window handle.
const clip=(v,a,b)=>Math.max(a,Math.min(b,v))
export const BASE=80, MIN=32, MAX=160, SAFE=125
const TAU=[55,85,120,175,250,370,540,800]
export const MODES=["fixed125","fixed80","adaptive","constant","liquid"]

// A leaky recurrent reservoir. The nonlinear target and rate are held over a sample.
// Input/recurrent weights are fixed. Only the linear readout is fitted.
export class Reservoir {
  constructor(liquid=true){
    this.liquid=liquid;this.state=new Float64Array(8);this.next=new Float64Array(8)
  }
  reset(){this.state.fill(0);this.next.fill(0)}
  step(motion,busy,cost,dt){
    const h=this.state
    for(let i=0;i<h.length;i++){
      const prev=h[(i+7)%8], cross=h[(i+3)%8]
      const drive=(i%2===0?2.6:1.45)*motion + (i%3===0?.85:.12)*busy + (i%3===1?.65:-.15)*cost
      const target=Math.tanh(drive-.32-.17*(i%4)+.24*prev-.13*cross)
      const gate=1/(1+Math.exp(-(4*motion+1.1*busy+.72*prev-.5*cross-1.3)))
      const rate=(this.liquid?1+3*gate:2.5)/TAU[i]
      this.next[i]=h[i]+(-Math.expm1(-dt*rate))*(target-h[i])
    }
    this.state=this.next;this.next=h
    return [1,motion,busy,cost,...this.state]
  }
}

export function inputs(delta,pending,workMs){
  return [clip(delta*8,0,1),pending?1:0,clip(workMs/50,0,1)]
}

// Integral tick debt: one observation every 80ms on average, with up to ~3 samples of credit.
// Costs, late data, resets and clock regressions are handled outside the estimator.
export class Cadence {
  constructor(mode,weights){
    if(!MODES.includes(mode))throw Error("Unknown sampling mode")
    this.mode=mode
    if(mode==="liquid"||mode==="constant"){
      if(!Array.isArray(weights)||weights.length!==12||!weights.every(Number.isFinite))throw Error("Invalid readout")
      this.weights=weights.slice();this.cell=new Reservoir(mode==="liquid")
    }
    this.reset()
  }
  reset(){this.cell?.reset();this.last=null;this.debt=0;this.ema=0;this.score=0}
  observe({ms,delta,pending,workMs}){
    if(!Number.isFinite(ms)||ms<0||!Number.isFinite(delta)||delta<0||delta>1||typeof pending!=="boolean"||
       !Number.isFinite(workMs)||workMs<0||workMs>250||(this.last!==null && ms<=this.last)){
      this.reset();return SAFE
    }
    if(this.last!==null && ms-this.last>500)this.reset()
    const dt=this.last===null?BASE:ms-this.last;this.last=ms
    const floor=clip(Math.ceil(2*workMs),MIN,MAX)
    if(this.mode.startsWith("fixed"))return Math.max(floor,this.mode==="fixed125"?125:BASE)
    const [m,p,c]=inputs(delta,pending,workMs)
    this.debt=clip(this.debt+BASE-dt,-3*BASE,3*BASE)
    if(this.cell){
      const x=this.cell.step(m,p,c,dt)
      this.score=clip(x.reduce((sum,v,i)=>sum+v*this.weights[i],0),0,1)
    }else{
      this.ema+=-Math.expm1(-dt/155)*(m-this.ema)
      this.score=clip(.55*m+.6*this.ema+.45*p,0,1)
    }
    const command=BASE+76*(.32-this.score)+.20*this.debt
    if(!Number.isFinite(command)){this.reset();return SAFE}
    return Math.round(clip(command,floor,MAX))
  }
}

// The only protocol output is a period for the next preview. No data from old generations.
export function clockLink(mode,weights,send){
  const clock=new Cadence(mode,weights);let epoch=-1,sequence=-1,n=0,total=0
  function receive(m){
    if(!Number.isSafeInteger(m.id)||m.id<0||m.id<epoch)return
    if(m.kind==="cut"){epoch=m.id;clock.reset();return}
    if(m.kind!=="observe"||!Number.isSafeInteger(m.seq)||m.seq<0||m.seq<=sequence)return
    if(m.id!==epoch){clock.reset();epoch=m.id}
    sequence=m.seq
    const interval=clock.observe(m);n++;total+=interval
    send({kind:"period",id:epoch,seq:sequence,interval})
  }
  return {receive,describe:()=>`采样策略 ${mode} · 观测 ${n} · 平均请求间隔 ${n?(total/n).toFixed(1):"—"} ms`}
}
