import {readFileSync, writeFileSync, mkdirSync} from "node:fs"
import {createHash} from "node:crypto"
import {fileURLToPath} from "node:url"
import {resolve} from "node:path"
import {Cadence,inputs} from "./servo.js"
import {tape,difference} from "./test/run-servo.js"
export const config=JSON.parse(readFileSync(new URL("./plan.json",import.meta.url),"utf8"))
export const base=JSON.parse(readFileSync(new URL("./servo-model.json",import.meta.url),"utf8"))
export function rand(seed){return ()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)}
export function* data(split,i){
  const [first,count]=config.splits[split]
  for(let j=0;j<count;j++){
    const seed=first+i*config.byScenarioStride+j
    yield {seed,tr:tape(seed,config.scenarios[i])}
  }
}

// Sampling times are generated causally, with no access to future state or the event list.
export function trajectory(tr,seed){
  const rnd=rand(seed^0x3cc365a1),mode=["fixed80","adaptive","liquid","random"][seed%4]
  const clock=mode==="random"?null:new Cadence(mode,base[mode])
  let last=null,next=0,credit=3,refill=0,period=125,t=0;const row=[]
  for(let k=0;k<tr.frames.length-7;k++){
    const f=tr.frames[k];if(f.ms<next)continue
    credit=Math.min(3,credit+(f.ms-refill)/80);refill=f.ms;if(credit<.999999)continue;credit--
    if(f.lost){next=f.ms+Math.max(period,f.workMs+1);continue}
    const ms=f.ms+f.workMs,delta=difference(last,f),dt=last?ms-t:80
    if(dt<=0)throw Error("non-monotone")
    const reset=(!last||dt>500)?1:0
    period=clock?clock.observe({ms,delta,pending:f.pending,workMs:f.workMs}):32+Math.floor(129*rnd())
    next=Math.max(ms+1,f.ms+period);last=f;t=ms
    const y=Math.min(1,6*difference(f,tr.frames[k+7]))
    row.push([...inputs(delta,f.pending,f.workMs),reset?80:dt,reset,y])
  }
  return row
}

function prepare(split){
  const rows=[],counts=[]
  for(let i=0;i<config.scenarios.length;i++){
    let n=0;for(const {tr,seed} of data(split,i)){const row=trajectory(tr,seed);rows.push(row);n+=row.length} counts.push(n)
  }
  const length=Math.max(...rows.map(r=>r.length)),width=7
  const raw=new Float32Array(rows.length*length*width)
  rows.forEach((row,i)=>row.forEach((v,j)=>raw.set([...v,1],(i*length+j)*width)))
  const sha256=createHash("sha256").update(raw).digest("hex")
  writeFileSync(`data/${split}.bin`,raw)
  return {shape:[rows.length,length,width],observations:counts.reduce((a,b)=>a+b),counts,sha256}
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])){
  mkdirSync("data",{recursive:true})
  const stats={train:prepare("train"),val:prepare("val")}
  writeFileSync("data/stats.json",JSON.stringify(stats,null,2));console.log(JSON.stringify(stats))
}
