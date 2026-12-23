import {readFile,writeFile} from "node:fs/promises"
import {gunzipSync} from "node:zlib"
import {createHash} from "node:crypto"
import assert from "node:assert/strict"
import {compareCells,AppearanceReview} from "../../dsh-pulse/authoring/appearance.js"
const read=async file=>JSON.parse(await readFile(file))
const output={matched:0,frames:0,missed:0,stopped:0,retained:0,comparisons:0,detailChecks:0,maximum:0,examples:[]}
const digest=b=>createHash("sha256").update(b).digest("hex")
function crop(raw,cell){
  const buf=Buffer.from(raw,"base64")
  try{return buf.subarray((cell-1)*1728,cell*1728).toString("base64")}finally{buf.fill(0)}
}
for(const name of ["first","second"]){
  const items=await read(name+"-visual.json")
  for(const item of items){
    const raw=await readFile(item.file);assert.equal(digest(raw),item.hash)
    const run=JSON.parse(gunzipSync(raw));const {truth,frames}=run
    const detail=frames.filter(r=>r.texture).length*27648;assert.ok(detail<=125*27648)
    output.maximum=Math.max(output.maximum,detail);output.frames+=frames.length;output.retained+=detail
    for(const key of ["manual","discovered"]){
      const expected=run[key];if(!expected){output.missed++;continue}
      const batch=async begin=>frames.slice(begin-1,begin+7)
      const result=await compareCells({...item,cells:[]},{cell:expected.initialCell,atMs:expected.fromMs??0},batch,AbortSignal.timeout(5000))
      for(const k of ["matched","state","reason","lastCell","fromMs","untilMs","breakMs","moves","detailChecks"])assert.equal(result[k],expected[k],k)
      output.comparisons++;if(key==="manual")output.detailChecks+=result.detailChecks
    }
    const at=frames.findIndex(r=>r.atMs>=truth.trigger+30),frame=frames[at],first=frames[0]
    assert.ok(at>0&&frame.atMs<truth.again)
    const point=run.discovered??run.manual
    const cut=frames.find(f=>f.atMs===point.breakMs)
    output.matched++;if(point.state==="interrupted")output.stopped++
    output.examples.push({split:name,seed:run.seed,style:run.style,first:truth.first,other:truth.last,trigger:+truth.trigger.toFixed(2),
      before:crop(first.texture,truth.first),same:crop(frame.texture,truth.first),second:crop(frame.texture,truth.last),
      observed:frame.atMs,breakReady:cut?.readyMs??null,coarse:run.coarse.reason,detail:point.reason,
      start:point.fromMs,until:point.untilMs,stop:point.breakMs,stopped:point.state==="interrupted",last:point.lastCell,moves:point.moves})
  }
}
const trial=JSON.parse(gunzipSync(await readFile("first-0.frames.gz")))
const test=trial.frames[0].texture,cell=trial.truth.first
const blind=new AppearanceReview(cell);blind.push(test,0,3);blind.push(test,16,18)
assert.equal(blind.result().state,"consistent");output.indistinguishable="same-pixels-not-identity";blind.drop()
const file="evidence.json"
if(process.argv[2]==="record")await writeFile(file,JSON.stringify(output,null,1),{flag:"wx"})
else assert.deepEqual(await read(file),output)
const {examples,...summary}=output;console.log(summary)
