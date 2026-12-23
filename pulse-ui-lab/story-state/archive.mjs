import {readFile,writeFile} from "node:fs/promises"
import {gunzipSync} from "node:zlib"
import {describeAt,distancePx} from "../../dsh-pulse/authoring/story-state.js"
import assert from "node:assert/strict"
const archive=JSON.parse(gunzipSync(await readFile("archived-poses.json.gz")))
const results={assumedDelayMs:16,clips:0,checks:0,interrupted:0,emitted:0,verifiable:0,hold:0,error:0}
for(const row of archive){
  // Keep the nominal lag even for faster-than-nominal consecutive captures.
  const frames=row.trace.boxes.map((region,i)=>({sample:i+1,region,atMs:row.times[i],readyMs:row.times[i]+16,
    center:[(region[0]+region[2])/2,(region[1]+region[3])/2]}))
  const missing=row.times[frames.length]
  const h={rows:frames,width:480,height:270,trimmed:false,interruption:missing===undefined?null:
    {reason:row.trace.reason,atMs:missing,readyMs:missing+16}}
  results.clips++
  for(let at=320;at<=1760;at+=80){
    const known=describeAt(h,at,80)
    const prefix={...h,rows:h.rows.filter(r=>r.readyMs<=at),interruption:h.interruption?.readyMs<=at?h.interruption:null}
    assert.deepEqual(known,describeAt(prefix,at,80));results.checks++
    if(h.interruption && h.interruption.readyMs<=at){
      assert.equal(known.status,"interrupted");assert.ok(!known.forecast);results.interrupted++;continue
    }
    if(known.forecast?.status!=="estimated")continue
    results.emitted++
    const actual=h.rows.find(r=>r.atMs>=at+80)
    if(!actual || actual.atMs>at+104)continue
    results.verifiable++
    results.hold+=distancePx(h,actual.center,known.observed.center)
    results.error+=distancePx(h,actual.center,known.forecast.center)
  }
}
for(const key of ["error","hold"])results[key]=+(results[key]/results.verifiable).toFixed(3)
if(process.argv[2]==="record")await writeFile("archived-score.json",JSON.stringify(results,null,2)+"\n",{flag:"wx"})
else assert.deepEqual(results,JSON.parse(await readFile("archived-score.json")))
console.log(JSON.stringify(results))
