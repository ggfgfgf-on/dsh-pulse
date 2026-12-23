import {readFile,writeFile,access} from "node:fs/promises"
import {createHash} from "node:crypto"
import assert from "node:assert/strict"
const plan=JSON.parse(await readFile("plan.json"))
const prev=JSON.parse(await readFile("../world-simple/plan.json"))
const seeds=spec=>Object.keys(spec.seed).flatMap(k=>Array.from({length:spec.groups[k]},(_,i)=>spec.seed[k]+i*spec.stride))
const all=[...seeds(plan),...seeds(prev)]
assert.equal(all.length,new Set(all).size)
const list=["plan.json","PROTOCOL.zh.md","PRECHECK.zh.md","ReviewBoard.cs","collect.mjs","decode.py",
  "prefix.mjs","policy.mjs","run.mjs","score.py","seal.mjs","../world-simple/model.json","../authoring/host.mjs",
  ...["index.js","authoring/library.js","authoring/tool.js","authoring/review.js","authoring/streams.js",
    "authoring/sense/native.js","authoring/story-state.js","authoring/isolate.js","authoring/worker.js",
    "native/Window.cs",...["story_track","motion","track","freshness","competition","pacing"].map(n=>"visual/"+n+".py")]
    .map(s=>"../../dsh-pulse/"+s)]
const files=Object.fromEntries(await Promise.all(list.map(async p=>[p,createHash("sha256").update(await readFile(p)).digest("hex")])))
assert.equal(JSON.parse(await readFile("../world-simple/model.json")).lagMs,plan.lagMs)
if(process.argv[2]==="seal"){
  for(const p of ["first.json.gz","second.json.gz"])await assert.rejects(access(p),e=>e.code==="ENOENT")
  await writeFile("seal.json",JSON.stringify({files},null,2)+"\n",{flag:"wx"})
}else assert.deepEqual(JSON.parse(await readFile("seal.json")),{files})
console.log("sealed files",list.length,"disjoint group seeds",all.length)
