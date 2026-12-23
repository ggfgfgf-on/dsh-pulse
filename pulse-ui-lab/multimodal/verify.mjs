import assert from "node:assert/strict"
import {createHash} from "node:crypto"
import {readFile} from "node:fs/promises"
const file=process.argv[2]??"live01.json"
assert.match(file,/^[a-z]+[0-9]+[.]json$/)
const data=JSON.parse(await readFile(new URL(file,import.meta.url)))
const root=new URL("../../dsh-pulse/",import.meta.url)
const baseline=["live01.json","duplex01.json","fixed01.json"].includes(file)
const archived=baseline?JSON.parse(await readFile(new URL("../p0/before04.json",import.meta.url))):{}
const previous={...archived,...(file==="live01.json"?JSON.parse(await readFile(new URL("source-live01.json",import.meta.url))):{})}
for(const [path,expected] of Object.entries(data.hashes)){
  assert.match(path,new RegExp("^(?:index[.]js|servo[.]js|native/Studio[.]cs|authoring/[a-zA-Z0-9/._-]+|[.][.]/pulse-ui-lab/multimodal/[A-Za-z0-9.]+)$"))
  assert.ok(!path.slice(3).includes(".."))
  const bytes=previous[path]?previous[path].join("\n")+"\n":await readFile(new URL(path,root))
  assert.equal(createHash("sha256").update(bytes).digest("hex"),expected,path)
}
const names=["A","B","both","silent-complete","switch","stop"]
assert.equal(data.samples,120);assert.equal(data.results.length,120)
let seed=37021
const draw=n=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return (seed>>>6)%n}
const plan=Array.from({length:120},(_,i)=>[names[i%6],Math.floor(i/6)%2,500+50*draw(15)])
for(let i=119;i>0;i--){const j=draw(i+1);[plan[i],plan[j]]=[plan[j],plan[i]]}
const unique=new Set(),latencies=[],age=[],stop=[],bill={}
const quantile=(a,f)=>a.slice().sort((x,y)=>x-y)[Math.ceil(a.length*f)-1]
for(const [i,row] of data.results.entries()){
  assert.deepEqual([row.name,row.index,row.hz],plan[i])
  const code=row.name,ev=row.events
  const heard=ev.some(e=>Math.abs(e.peakHz-row.hz)<=65)
  const complete=row.labels==="Finished" && row.brightness>.62
  assert.equal(row.heard,heard);assert.equal(row.verified,complete)
  let valid=false
  if(code==="stop"||code==="switch"){
    valid=!row.status && !row.source && !heard && !complete && /cancel|abort|changed/i.test(row.error)
    assert.ok(row.stopMs>=0);if(code==="stop")stop.push(row.stopMs)
  }else{
    if(row.status){
      assert.ok(row.source && !unique.has(row.source));unique.add(row.source)
      assert.equal(row.scope,"process-tree")
      assert.ok(row.published+.51>=row.elapsed && row.elapsed<=row.durationMs+1)
      let seq=-1
      for(const t of row.timing){
        assert.ok(t.seq>seq && t.receivedMs>=t.atMs-2 && t.processedMs>=t.receivedMs-.01)
        seq=t.seq;latencies.push(t.delayMs)
      }
      assert.equal(seq,row.sequence);age.push(row.age.audio)
    }
    valid=row.status==="observed" && heard===(code==="A"||code==="both") && complete===(code==="silent-complete") &&
      (complete||row.labels==="Working") && Object.values(row.age).length===4 && Object.values(row.age).every(ms=>ms>=0 && ms<=250)
  }
  assert.equal(valid,row.passed)
  bill[code]??={correct:0,total:0};bill[code].correct+=Number(valid);bill[code].total++
}
for(const name of names){assert.equal(bill[name].total,20);assert.equal(bill[name].correct,data.groups[name].pass)}
assert.ok(quantile(stop,.95)<=50)
console.log(JSON.stringify({bill,observations:unique.size,stopP95:quantile(stop,.95),sampledDelayP95:quantile(latencies,.95),audioAgeP95:quantile(age,.95)}))
