import {readFile,writeFile} from "node:fs/promises"
import {createHash} from "node:crypto"
import assert from "node:assert/strict"
import {belief} from "./belief.mjs"
import {binding} from "./binding.mjs"

const load=async n=>JSON.parse(await readFile(n+".json"))
const sha=async n=>createHash("sha256").update(await readFile(n+".json")).digest("hex")
const groups=[],model=await load("model"),build=process.argv[2]==="build"
async function artifact(name,data){
  if(build)await writeFile(name,data,{flag:"wx"})
  else assert.equal(await readFile(name,"utf8"),data)
}
const pairs=[["late","lost"],["pending","silent"],["normal","denied"],["slow","waiting"]]
const summary={verified:0,not_applied:0,uncertain:0}
for(const name of ["first","second"]){
  const res=await load(name+"-results"),inputs=await load(name+"-inputs"),truth=await load(name+"-labels"),scores=await load(name+"-score")
  assert.equal(scores.results,await sha(name+"-results"));assert.equal(scores.truth,await sha(name+"-labels"));assert.equal(scores.inputs,await sha(name+"-inputs"))
  const batch=[]
  for(const [g,rows] of res.runs.entries()){
    const list=truth.records[g]
    const packed=pairs.map(pair=>pair.map(label=>{
      const j=list.findIndex(s=>s.case===label),row=rows[j],f=list[j],obs=inputs.groups[g][j]
      assert.equal(row.request,binding(name,g,j).request)
      if(row.status==="unresolved")summary[f.ledger]++
      return [j+1,obs.map(o=>o.symbol),row.history.map(s=>s.p),row.reported??null,f.ledger,f.when,f.arrival]
    }))
    assert.equal(new Set(packed.flat().map(p=>p[0])).size,8)
    assert.deepEqual(packed[0][0][2].slice(0,3),packed[0][1][2].slice(0,3))
    batch.push(packed)
    if(name==="first" && g===4){
      for(const label of ["late","lost"]){
        const i=list.findIndex(t=>t.case===label),frames=inputs.groups[g][i].map(observation=>({atMs:observation.at,observation}))
        const params={action:"review",source:belief.toString(),stream:{initial:{...binding(name,g,i),model},limit:4,durationMs:500,frames}}
        await artifact(label+".json",JSON.stringify(params,null,2)+"\n")
      }
    }
  }
  groups.push(batch)
}
assert.deepEqual(summary,{verified:334,not_applied:96,uncertain:96})
const template=await readFile("view.template.html","utf8")
const text="[\n"+groups.map(b=>"[\n"+b.map(g=>JSON.stringify(g)).join(",\n")+"\n]").join(",\n")+"\n]"
await artifact("replay.html",template.replace("/* OBSERVATIONS */null",text))
console.log("Verified",groups.flat(3).length,"request histories",summary)
