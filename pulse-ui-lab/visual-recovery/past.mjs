import {readFile,writeFile} from "node:fs/promises"
import {gunzipSync} from "node:zlib"
import {createHash} from "node:crypto"
import assert from "node:assert/strict"
import {LocalReaction} from "../../dsh-pulse/authoring/reaction.js"
const path="../visual-exemplar/",read=async n=>JSON.parse(await readFile(path+n+".json"))
const logs=await read("witness"),cases=[]
for(const item of logs.events){
  const name=item.name+".run.gz",rec=(await read(name.split("-")[0]+"-capture")).find(v=>v.file===name)
  const b=await readFile(path+name);assert.equal(createHash("sha256").update(b).digest("hex"),rec.hash)
  const {run:r}=JSON.parse(gunzipSync(b)),tested=[]
  for(const mode of ["original","review","recover"]){
    const rule=structuredClone(r.rule);if(mode!=="original")rule.pattern.review={withinMs:52,recover:mode==="recover"}
    const g=new LocalReaction(rule),ordinals=[],near=[];let skip=0
    for(const e of r.events.slice(0,r.final.frames)){
      const trigger=g.step(e.state,e.acquired-r.origin,e.received-Math.min(e.acquired,e.stamp),undefined,e.quality,e.skip!==skip,e.stamp-r.origin);skip=e.skip
      if(trigger)ordinals.push(e.ordinal)
      if(item.rows.some(v=>v.ordinal===e.ordinal))near.push({ordinal:e.ordinal,state:e.state,quality:e.quality,ms:+(e.stamp-r.origin-item.plan.start).toFixed(4),trigger,outcome:g.outcome})
    }
    if(mode==="original")assert.deepEqual(ordinals,r.notices.map(v=>v.ordinal))
    tested.push({mode,ordinals:near.filter(q=>q.trigger).map(q=>q.ordinal),rows:near})
  }
  cases.push({file:name,token:item.token,tested})
}
const previous=JSON.parse(await readFile("old-replay.json"))
const events=rows=>rows.map(r=>({...r,tested:r.tested.map(t=>({...t,rows:t.rows.map(({outcome,...frame})=>frame)}))}))
assert.deepEqual(events(cases),events(previous))
if(process.argv[2]==="record")await writeFile("old-replay-final.json",JSON.stringify(cases,null,1),{flag:"wx"});else assert.deepEqual(cases,JSON.parse(await readFile("old-replay-final.json")))
for(const r of cases)console.log(r.file,r.tested.map(t=>t.ordinals))
