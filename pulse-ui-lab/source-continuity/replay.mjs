import {SceneRecords} from "../../dsh-pulse-github/authoring/scene-records.js"
import {SceneMemory} from "../../dsh-pulse-github/authoring/visual-scene.js"
import {compileEvent} from "../../dsh-pulse-github/authoring/time-events.js"
import {readFile,writeFile} from "node:fs/promises"
import {randomUUID} from "node:crypto"
import assert from "node:assert/strict"
const read=async name=>JSON.parse(await readFile(name+".json"))
const config=await read("plan"),names=config.vision.slotNames,owner={pid:10,birth:"1",window:"900"},binding={instance:"doc",version:"v1",context:"scene"}
const initial=names.map((name,i)=>({name,key:i?"itemB":"itemA",instance:i?"card2":"card1",container:"canvas",generation:1}))
function grade(group,r){
  let cursor,ended=false;const result=[],paired=group!=="visual",objects=names.map(name=>({name,views:[name]}))
  const rule=compileEvent("star与leaf持续靠近后，star进入区域(460,250,630,750)并停留300毫秒",names)
  const pixel=new SceneMemory(objects,rule),gated=new SceneMemory(objects,rule),life=new AbortController()
  const reader={binding,motionOwner:owner,sceneTargets:initial,lifetime:life.signal,sceneAt(q){
    const f=cursor,{signal,...request}=q
    if(["no-record","transition"].includes(f.issue))return null
    return {...request,binding,owner:f.issue==="foreign"?{...owner,window:"111"}:owner,stamp:f.low,through:f.issue==="aged"?f.stamp-1:f.read,
      revision:f.issue==="rollback"?0:f.revision,complete:true,items:f.ledger}
  }}
  const judge=new SceneRecords(reader,{...owner,origin:0,source:randomUUID(),readerLife:new AbortController()},owner,names,()=>cursor.read)
  let prev=0
  for(const f of r.frames){
    cursor=f;const gap=f.n>prev+1;prev=f.n
    const visible=f.state.every(s=>s.region),raw=pixel.observe(f.state,gap,f.stamp),status=!paired?"visual":ended?"ended":judge.assess(f.state,{ordinal:f.n,acquired:f.stamp,ready:f.ready})
    if(["unavailable","changed"].includes(status))ended=true
    if(paired&&group!=="legacy")assert.ok(status===f.actual||f.actual===null&&ended,r.mode+" "+f.n+" "+status+" versus "+f.actual)
    const accepted=status==="matched"||status==="visual"
    const checked=gated.observe(accepted?f.state:f.state.map(({slot,segment})=>({slot,segment,region:null,view:null,state:"missing"})),gap||!accepted,f.stamp)
    result.push({n:f.n,raw:visible,delivered:accepted&&visible,original:f.original,partial:f.partial,status,
      pure:raw.temporal.snapshot.matched,alert:checked.temporal.snapshot.matched,relations:checked.relations.length})
  }
  return {mode:r.mode,seed:r.seed,frames:result}
}
for(const name of ["legacy","pilot","formal","visual","feedback"]){
  const data=(await read("pixels-"+name)).map(r=>grade(name,r))
  const p="verdicts-"+name;const record=process.argv.includes("record")||name==="feedback"&&process.argv.includes("extend")
  if(record)await writeFile(p+".json",JSON.stringify(data,null,1)+"\n",{flag:"wx"});else assert.deepEqual(data,await read(p))
  const frames=data.flatMap(v=>v.frames);console.log(name,frames.length,"unmatched",frames.filter(v=>!v.original&&v.raw).length,"shown",frames.filter(v=>!v.original&&v.delivered).length,"alerts",frames.filter(v=>v.pure).length,frames.filter(v=>v.alert).length)
}
