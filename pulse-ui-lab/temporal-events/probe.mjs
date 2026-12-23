import {open} from "../authoring/host.mjs"
import {mkdtemp,rm,readFile,writeFile} from "node:fs/promises"
import {join} from "node:path"
import {tmpdir} from "node:os"
import assert from "node:assert/strict"
const root=await mkdtemp(join(tmpdir(),"time-preview-")),signal=AbortSignal.timeout(35000)
let host,opened=0;const report=[]
try{
  host=await open(root,"fixture:preview-42",undefined,{openPanel:async()=>{opened++;throw Error("no preview expected")}})
  const {ctx,agent}=host,call=q=>ctx.tools.get("pulse_rule",agent).execute(q,{agent,signal})
  const check=()=>ctx.tools.get("pulse_follow",agent).execute({},{agent,signal})
  const first=await call({action:"list"});assert.ok(first.guide.includes("dropOne"));assert.equal((await check()).status,"inactive")
  const rand=(n,m)=>(n*17+31*m)%13
  for(const n of [4,12,24,48])for(let variant=0;variant<8;variant++){
    const samples=Array.from({length:n},(_,i)=>({ms:i*80,points:[[Math.min(575,130+i*40+rand(i,variant)),500],[830,500]]}))
    if(variant%2&&n>12)samples[11].points[0]="partial"
    if(variant===3&&n>12)samples[12].gap=true
    const condition=["星与叶持续靠近","星进入区域(460,250,630,750)并停留160毫秒","星与叶持续靠近后，星进入区域(460,250,630,750)并停留300毫秒","星与叶远离"][variant%4]
    const input={action:"eventProbe",names:["星","叶"],condition,frames:samples}
    const ordinary=await call(input),output=await call({...input,stress:"dropOne"}),indices=output.stress
    assert.ok(output.simulation&&!output.actionable);assert.deepEqual(ordinary.ordinals,output.ordinals)
    for(let missing=0;missing<samples.length;missing++){
      const sub=samples.flatMap((v,i)=>i===missing?[]:[i===missing+1?{...v,gap:true}:v])
      const r=await call({...input,frames:sub}),at=r.ordinals.map(v=>sub[v-1].ms),expected=ordinary.ordinals.map(v=>samples[v-1].ms)
      const category=at.length<expected.length?"fewer":at.length>expected.length?"more":at.some((v,i)=>v!==expected[i])?"moved":"unchanged"
      for(const label of ["more","fewer","moved"])assert.equal(indices[label].includes(missing+1),category===label)
    }
    report.push({n,variant,first:ordinary.ordinals,unchanged:indices.unchanged,fewer:indices.fewer,more:indices.more,moved:indices.moved})
  }
  assert.equal((await check()).status,"inactive");assert.equal(opened,0);assert.deepEqual(await call({action:"list"}),first)
  const out={traces:report.length,cases:report.reduce((s,v)=>s+v.n,0),opened,report}
  if(process.argv[2]==="record")await writeFile("probe.json",JSON.stringify(out,null,1)+"\n",{flag:"wx"});else assert.deepEqual(out,JSON.parse(await readFile("probe.json")))
  console.log(out.traces,out.cases,"replayed",opened,"panels")
}finally{await host?.close();await rm(root,{recursive:true,force:true,maxRetries:4})}
