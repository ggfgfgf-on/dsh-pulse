// Locked CT01 and Loop02. Use the production budget controller and only
// the trained candidate cell, which has a single scalar readout.
import {readFileSync} from "node:fs"
import {createHash} from "node:crypto"
import {Cadence} from "../../servo.js"

const models={ct01:"12776c8d21e598c6549357889c24b950c141c506b5d7a7a8ac6dc76075cc6e5f",loop02:"7cda17c70977b4bc76074b5b695bd5b60f262126fdc31e0581510a61cd086ca0"}
const cache=new Map()
function parameters(name){
  if(!Object.hasOwn(models,name))throw Error("Unknown cadence model")
  if(cache.has(name))return cache.get(name)
  const blob=readFileSync(new URL(name+".json",import.meta.url),"utf8").trimEnd().replaceAll("\r\n","\n")
  if(createHash("sha256").update(blob).digest("hex")!==models[name])throw Error("Unexpected clock checkpoint")
  const p=JSON.parse(blob);cache.set(name,p);return p
}
const sigmoid=x=>1/(1+Math.exp(-x))
function shape(matrix,n,d,name){
  if(!Array.isArray(matrix)||matrix.length!==n||matrix.some(row=>!Array.isArray(row)||row.length!==d||!row.every(Number.isFinite)))throw Error("Invalid parameters: "+name)
}
class TrainableCell{
  constructor(params){
    const dynamic=params.mode==="liquid"
    if(!dynamic && params.mode!=="constant")throw Error("Invalid mode")
    for(const [name,n,d] of [["core",11,8],["bias",1,8],["head",11,1],["offset",1,1],["tau_logit",1,8]])shape(params[name],n,d,name)
    if(dynamic){shape(params.gate,11,8,"gate");shape(params.gatebias,1,8,"gatebias")}
    this.p=params;this.dynamic=dynamic
    this.tau=params.tau_logit[0].map(z=>25+1775*sigmoid(z))
    this.state=new Float64Array(8);this.next=new Float64Array(8)
  }
  reset(){this.state.fill(0);this.next.fill(0)}
  step(m,b,c,dt){
    const h=this.state,p=this.p;let score=p.offset[0][0]+m*p.head[0][0]+b*p.head[1][0]+c*p.head[2][0]
    for(let j=0;j<8;j++){
      let z=p.bias[0][j]+m*p.core[0][j]+b*p.core[1][j]+c*p.core[2][j],rate=2.5
      for(let k=0;k<8;k++)z+=h[k]*p.core[k+3][j]
      if(this.dynamic){
        let gate=p.gatebias[0][j]+m*p.gate[0][j]+b*p.gate[1][j]+c*p.gate[2][j]
        for(let k=0;k<8;k++)gate+=h[k]*p.gate[k+3][j]
        rate=1+3*sigmoid(gate)
      }
      this.next[j]=h[j]-Math.expm1(-dt*rate/this.tau[j])*(Math.tanh(z)-h[j])
      score+=this.next[j]*p.head[j+3][0]
    }
    this.state=this.next;this.next=h;return [sigmoid(score)]
  }
}

export function candidate(name){
  const clock=new Cadence("adaptive")
  clock.cell=new TrainableCell(parameters(name));clock.weights=[1];clock.reset()
  return clock
}

export function candidates(){
  return Object.keys(models).map(name=>{
    let available=true;try{candidate(name)}catch{available=false}
    return {name,available,use:"replay",fallback:"fixed",kind:"liquid"}
  })
}
