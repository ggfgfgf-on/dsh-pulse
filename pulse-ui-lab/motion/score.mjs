import {execFileSync} from "node:child_process"
import {createHash} from "node:crypto"
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from "node:fs"
import {join,resolve} from "node:path"
import {tmpdir} from "node:os"
import {fileURLToPath} from "node:url"
import assert from "node:assert/strict"
import {grade} from "./grade.mjs"

process.chdir(fileURLToPath(new URL(".",import.meta.url)))
const [mode,dir]=process.argv.slice(2)
assert.ok(["run","verify","replay"].includes(mode)&&dir,"node score.mjs run|verify|replay <folder>")
const file=n=>join(dir,n)
const read=n=>JSON.parse(readFileSync(file(n),"utf8"))
const save=(n,data)=>writeFileSync(file(n),JSON.stringify(data,null,2)+"\n",{flag:"wx"})
const hash=n=>createHash("sha256").update(readFileSync(n)).digest("hex")
const lines=n=>readFileSync(n,"utf8").trim().split(/\r?\n/).map(s=>JSON.parse(s))
const run=(bin,args)=>execFileSync(bin,args,{encoding:"utf8",timeout:220000,windowsHide:true})
const check=JSON.parse(run(process.execPath,["bench.mjs","verify",dir]))
const capture=read("capture.json")
const signature=()=>({capture:hash(file("capture.json")),grade:hash("grade.mjs"),runner:hash("score.mjs")})
const sources=signature()
const trackFile=file("tracks.jsonl")
const analyze=output=>JSON.parse(run("python",["-I","-B","replay.py",dir,output]))
let environment
if(mode==="run"){
  environment=analyze(trackFile)
  assert.deepEqual(signature(),sources)
}else{
  const manifest=read("manifest.json")
  assert.deepEqual(manifest.sources,sources,"scoring inputs changed")
  assert.equal(manifest.tracks,hash(trackFile),"track log changed")
  environment=manifest.environment
}
const results=lines(trackFile)
const summary=grade({app:lines(file("app.jsonl")),clock:lines(file("clock.jsonl")),
  selection:read("selection.json"),results,capture})
assert.equal(summary.captureMismatches.length,check.unmatched)
if(mode==="run"){
  save("summary.json",summary)
  save("manifest.json",{sources,environment,tracks:hash(trackFile)})
}else assert.deepEqual(read("summary.json"),summary,"summary mismatch")
if(mode==="replay"){
  const scratch=mkdtempSync(join(tmpdir(),"pulse-replay-"))
  try{
    const replayPath=resolve(scratch,"recheck.jsonl")
    const runtime=analyze(replayPath)
    const replayed=lines(replayPath)
    assert.equal(replayed.length,results.length)
    for(const [i,r] of results.entries()){
      const other=replayed[i]
      assert.equal(other.revision,r.revision);assert.deepEqual(other.selection,r.selection)
      for(const key of ["fixed","motion"]){
        assert.deepEqual([other[key].status,other[key].box],[r[key].status,r[key].box],`pixel replay at ${i}`)
      }
    }
    console.log("replay verified",runtime)
  }finally{rmSync(scratch,{recursive:true,force:true})}
}
const {failures,byCase,...overview}=summary
console.log(JSON.stringify({...overview,failures:failures.length,
  cases:Object.fromEntries(Object.entries(byCase).map(([k,c])=>[k,[c.fixed.passed,c.motion.passed,c.delta]]))}))
if(overview.arms.motion.passed!==overview.n)process.exitCode=1
