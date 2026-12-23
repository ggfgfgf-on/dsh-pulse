import assert from "node:assert/strict"
import {readFileSync,writeFileSync,existsSync} from "node:fs"
import {execFileSync} from "node:child_process"
import {join} from "node:path"
import {createHash} from "node:crypto"

// Post-hoc diagnostic only. Does suppressing duplicate publications fix stale markers?
// Candidate filtering sees only consecutive observation digests. App data is for scoring.
function suppress(samples){
  return samples.filter((s,i)=>!s.marker || !i || !samples[i-1].marker || s.revision!==samples[i-1].revision)
}
function exposure(samples,row,frames,unit){
  const risk=["decoy","cover","cross"].includes(row.scene)
  const out={published:0,stale:0,conflict:0,shown:0}
  for(const [i,s] of samples.entries()){
    if(!s.marker)continue
    out.published++
    const [x,y,w,h]=s.marker
    const until=Math.min(samples[i+1]?.published??row.closed,row.cut?.invalidated??row.closed,row.expired??row.closed)
    for(const [k,f] of frames.entries()){
      const begin=Math.max(f.at,s.published),end=Math.min(until,frames[k+1]?.at??row.closed)
      if(end<=begin)continue
      out.shown+=(end-begin)/unit
      const bad=(risk && f.i>=4) || Math.hypot(x+w/2-f.x,y+h/2-f.y)>3 || Math.max(Math.abs(w-f.side),Math.abs(h-f.side))>4
      if(bad){
        out.conflict+=(end-begin)/unit
        if(begin===s.published)out.stale++
      }
    }
  }
  return out
}

const dir=process.argv[2]
if(!dir)throw Error("node duplicate.mjs <run-directory>")
const read=f=>readFileSync(join(dir,f),"utf8")
const rows=f=>read(f).trim().split(/\r?\n/).map(s=>JSON.parse(s))
const sha=file=>createHash("sha256").update(readFileSync(file)).digest("hex")
execFileSync(process.execPath,["score.mjs","verify",dir],{windowsHide:true,timeout:20000})
const summary=JSON.parse(read("summary.json"))
const frames=Array.from({length:summary.meta.trials},()=>[])
for(const e of rows("app.jsonl"))if(e.at)frames[e.trial].push(e)
const result={sha:sha("duplicate.mjs"),summary:sha(join(dir,"summary.json")),policies:{}}
for(const r of rows("trace.jsonl")){
  const group=result.policies[r.policy]??={}
  for(const [name,samples] of [["original",r.samples],["unique",suppress(r.samples)]]){
    const v=exposure(samples,r,frames[r.trial],summary.meta.freq/1000)
    const total=group[name]??={}
    for(const k in v)total[k]=(total[k]||0)+v[k]
  }
}
for(const [key,pair] of Object.entries(result.policies)){
  for(const v of Object.values(pair)){
    v.shown=+v.shown.toFixed(3);v.conflict=+v.conflict.toFixed(3)
    v.conflictPct=+(100*v.conflict/v.shown).toFixed(3)
  }
  assert.equal(pair.original.conflict,summary.all[key].conflictMs)
  assert.equal(pair.original.published,summary.all[key].publish)
}
const path=join(dir,"duplicate.json")
if(existsSync(path))assert.deepEqual(JSON.parse(read("duplicate.json")),result)
else writeFileSync(path,JSON.stringify(result,null,2)+"\n",{flag:"wx"})
console.log(JSON.stringify(result.policies))
