// Re-evaluate the installed scheduler using only information in the frozen Sync records.
import {readFile,writeFile} from "node:fs/promises"
import assert from "node:assert/strict"
import {arms,Policy} from "./policy.mjs"
import {file,prefix,sync,fingerprints} from "./inputs.mjs"

const series=await sync("test"),paths=[],skipped=[]
function evaluate(batch,lane,which){
  const row=batch.rows[lane],whole=prefix(row)
  const name=which==="stream"?"VAT":which
  const policy=new Policy(name,63,8)
  const events=row.voice.map((payload,i)=>({kind:"sound",payload,ready:16*(1+row.offset+i)}))
  if(which==="stream"){
    for(const [ready,payload] of row.chunks)events.push({kind:"text",payload,ready})
  }else events.push({kind:"text",payload:whole.value,ready:whole.at})
  events.sort((a,b)=>a.ready-b.ready)
  let fi=-1,cue=0,first=null
  const reads=[]
  while(policy.index<13){
    const at=policy.due*16
    while(cue<events.length && events[cue].ready<=at)policy.cue(events[cue++])
    while(fi+1<batch.frames.length && batch.frames[fi+1][1]<=at)fi++
    const [capture,available,packed]=fi>=0?batch.frames[fi]:[-1,-1,null]
    const data=packed?Buffer.from(packed,"base64").subarray(lane*17,(lane+1)*17):Buffer.alloc(17,31)
    const light=fi<0?Array(16).fill(.12):Array.from(data.subarray(0,16),n=>n/255)
    const pixels=light.flatMap(v=>Array(3).fill(Math.round(v*255)))
    const action=policy.decide({pixels,light,workMs:available-capture},at)
    // The source detection label is read for scoring only, after the policy call.
    const hit=fi>=0 && data[16]===1 && capture>=row.B && at<(row.E??1024)
    if(hit && first===null)first=at-row.B
    reads.push({tick:action.due,frame:fi,adjusted:action.adjusted})
  }
  assert.equal(reads.at(-1).tick,63)
  return {first,reads}
}
for(const batch of series)for(const [lane,row] of batch.rows.entries()){
  const id={group:batch.group,lane,mode:row.mode}
  if(!(row.B>0 && row.B<=1008)){skipped.push(id);continue}
  const outputs=Object.fromEntries([...arms,"stream"].map(which=>[which,evaluate(batch,lane,which)]))
  paths.push({...id,outputs})
}
assert.equal(series.length,25);assert.equal(paths.length+skipped.length,100)
const record={hashes:await fingerprints(),skipped,paths}
if(process.argv[2]==="record")await writeFile(file("sync.json"),JSON.stringify(record)+"\n",{flag:"wx"})
else assert.deepEqual(JSON.parse(await readFile(file("sync.json"))),record)
console.log(JSON.stringify({n:paths.length,skipped,hit:Object.fromEntries([...arms,"stream"].map(a=>[a,paths.filter(r=>r.outputs[a].first!==null).length]))}))
