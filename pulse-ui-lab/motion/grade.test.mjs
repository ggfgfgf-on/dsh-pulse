import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {grade} from "./grade.mjs"

const read=file=>readFileSync(new URL(`motion01/${file}`,import.meta.url),"utf8")
const rows=file=>read(file).trim().split(/\r?\n/).map(line=>JSON.parse(line))
const data={app:rows("app.jsonl"),clock:rows("clock.jsonl"),results:rows("tracks.jsonl"),
  selection:JSON.parse(read("selection.json")),capture:JSON.parse(read("capture.json"))}
const original=grade(data)
const frame=(kind,i)=>data.app.findIndex(a=>a.kind===kind && a.i===i)

function changed(table,i,mutate){
  const items=[...data[table]]
  items[i]=structuredClone(items[i]);mutate(items[i])
  return grade({...data,[table]:items})
}

test("all independent tracks in the denominator, including paused suffixes",()=>{
  assert.deepEqual(original,JSON.parse(read("summary.json")))
  for(const s of Object.values(original.arms)){
    assert.equal(s.active+s.waiting,2250)
    assert.equal(s.visible+s.holds+s.risk,2250)
    assert.equal(s.firstRisk,90)
    assert.equal(s.reselected,120)
  }
  assert.throws(()=>grade({...data,app:data.app.slice(1)}),/coverage/)
  assert.throws(()=>changed("clock",0,c=>c.start=c.end+1),/clock order/)
  assert.throws(()=>changed("results",0,r=>r.revision="old"),/different input/)
  assert.throws(()=>changed("app",0,a=>a.inputs=1),/unexpected input/)
  assert.throws(()=>changed("app",0,a=>a.children=1),/unexpected input/)
  assert.throws(()=>changed("selection",0,s=>s[9]=[1,2,30,40]),/extra selection/)
})

test("stale capture, wrong box or false re-lock cannot score as correct",()=>{
  const k=frame("flow",1)
  const stale=changed("app",k,a=>a.revision="previous")
  assert.ok(stale.captureMismatches.includes(k))
  assert.equal(stale.n,150)
  const wrong=changed("results",k,r=>r.motion={...r.motion,status:"match",box:[0,0,20,20]})
  assert.ok(wrong.failures.some(f=>f.k===k && f.arm==="motion" && f.error==="wrongBox"))
  assert.throws(()=>changed("results",frame("cross",9),r=>{
    r.motion.status="match";r.motion.box=[50,60,40,40]
  }),/implicit resume/)
  assert.throws(()=>changed("results",frame("cover",5),r=>r.motion.box=[20,30,40,40]),/stale marker/)
})

test("a box on the lone distant twin is a wrong-object hit, not a successful recovery",()=>{
  const k=frame("impostor",5), rows=structuredClone(data.results)
  for(let i=k;i<k+4;i++){
    const a=data.app[i]
    rows[i].motion={...rows[i].motion,status:"match",box:[a.twinX-20,a.twinY-20,40,40]}
  }
  rows[k+4].motion={...rows[k+4].motion,status:"lost",box:null}
  const damaged=grade({...data,results:rows})
  assert.ok(damaged.arms.motion.wrongObject>=4)
  assert.ok(damaged.failures.some(f=>f.k===k && f.error==="riskBox"))
})
