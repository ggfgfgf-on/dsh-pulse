import {open} from "../authoring/host.mjs"
import {readFile,writeFile,mkdtemp,rm} from "node:fs/promises"
import {tmpdir} from "node:os"
import {spawnSync} from "node:child_process"
import {join,basename,dirname} from "node:path"
import {fileURLToPath} from "node:url"
import {gunzipSync} from "node:zlib"
import {createHash} from "node:crypto"
import assert from "node:assert/strict"
const here=fileURLToPath(import.meta.url),raw=await readFile("office-records.json.gz"),meta=JSON.parse(await readFile("office-capture.json"))
const digest=b=>createHash("sha256").update(b).digest("hex");assert.equal(digest(raw),meta.sha)
const samples=JSON.parse(gunzipSync(raw)),driver="office-table",skill="pair-status"
const original=["Key","Instance","Project","Note","Label","Receipt"],alias=["Record","Version","Work","Comment","Tag","Stamp"]
const normalize=(input,names)=>{
  const tables=[]
  for(const [i,data]of input.grids.entries()){
    if(!Array.isArray(data)||data.length!==6)return null
    const columns=data[0].map(k=>names[k]);if(columns.length!==6||!columns.every(Number.isInteger)||new Set(columns).size!==6)return null
    const rows=data.slice(1);if(rows.some(r=>r.length!==6))return null
    const at=key=>columns.indexOf(key),keys=rows.map(r=>r[at(0)])
    if(new Set(keys).size!==rows.length||!keys.includes(input.key))return null
    const row=rows[keys.indexOf(input.key)];if(row[at(1)]!==input.instances[i])return null
    tables.push(row[at(3+i)]===input.values[i])
  }
  return tables.length===2?tables:null
}
const encode=labels=>Object.fromEntries(labels.flatMap(row=>row.map((k,i)=>[k,i])))
const source=(cols)=>"x=>("+normalize.toString()+")(x,"+JSON.stringify(encode(cols))+")"
const classifier="x=>x===null?null:x[0]&&x[1]?\"both\":x[0]?\"first\":x[1]?\"second\":\"neither\""
function convert(r){return {key:r.key,instances:[0,1].map(i=>`I${i}-${r.seed}-${r.key[1]}`),values:[0,1].map(i=>`OK-${r.seed}-${i}`),grids:structuredClone([r.after.excel,r.after.word])}}
const demo=convert(JSON.parse(gunzipSync(await readFile("app-pilot-records.json.gz"))).find(r=>r.case==="normal")),changed=structuredClone(demo)
for(const grid of changed.grids)grid[0]=grid[0].map(k=>alias[original.indexOf(k)])
const example=(input,value,name="standard")=>({input,expected:value,name})
async function invoke(host,id,op,rest={}){
  const v=await host.call({action:"read",id});return host.call({action:op,id,base:v.tag,rev:v.active,...rest})
}
async function stage(host,id,rev,examples,code,pin){
  const kind=id===driver?"driver":"skill",base=rev===1?"new":(await host.call({action:"read",id})).tag
  const d=await host.call({action:"draft",kind,id,base,description:id===driver?"normalize two observed tables":"report value presence without claiming completion",source:code,examples,...(pin?{driver:{id:driver,rev:pin}}:{})})
  assert.equal(d.head,rev);const t=await host.call({action:"test",id,rev,base:d.tag});assert.equal(t.lastCheck.failed,null)
  const a=await host.call({action:"activate",id,rev,base:t.tag});assert.equal(a.active,rev)
}
async function phase(host,mode){
  const run=input=>invoke(host,skill,"run",{input}).then(r=>r.value)
  if(mode==="first"){
    assert.equal((await host.call({action:"list"})).total,0)
    await stage(host,driver,1,[example(demo,[true,true])],source([original]))
    await stage(host,skill,1,[example(demo,"both")],classifier,1)
    assert.equal(await run(demo),"both");assert.equal(await run(changed),null)
    await stage(host,driver,2,[example(changed,[true,true],"renamed")],source([original,alias]))
    assert.equal((await host.call({action:"read",id:skill})).runnable,false)
    await assert.rejects(run(changed),/Driver is inactive or changed/)
    await stage(host,skill,2,[example(changed,"both","renamed")],classifier,2)
    assert.equal(await run(changed),"both");console.log("driver replacement blocked until skill was rebound");return
  }
  if(mode==="isolated"){assert.equal((await host.call({action:"list"})).total,0);return}
  const loaded=await host.call({action:"read",id:skill});assert.equal(loaded.version.source,classifier);assert.equal(loaded.active,2)
  const results=[]
  for(const r of samples){
    const input=convert(r),value=await run(input),expected=["duplicate","replaced","wrongSource"].includes(r.case)?null:
      r.status==="done"?"both":["stopBetween","receiptMissing"].includes(r.case)?"first":"neither"
    assert.equal(value,expected,r.case);results.push([r.case,r.seed,value])
  }
  const store={}
  for(const [i,r]of samples.filter(r=>r.case==="normal").entries())for(let k=0;k<8;k++){
    const input=convert(r)
    for(const grid of input.grids){const shift=(k+i+1)%6;for(const row of grid)row.push(...row.splice(0,shift));grid.splice(1,0,grid.pop());grid[0]=grid[0].map((n,v)=>(v+k)%2?alias[original.indexOf(n)]:n)}
    if(k%4===1)input.instances[1]="different"
    if(k%4===2)input.grids[0][0][1]=input.grids[0][0][0]
    if(k%4===3)input.values[1]="other"
    const value=await run(input);assert.equal(value,["both",null,null,"first"][k%4],`${i}/${k}`);store[String(value)]=(store[String(value)]??0)+1
  }
  for(const rev of [1,2]){
    await invoke(host,driver,"rollback",{rev});await invoke(host,skill,"rollback",{rev});assert.equal(await run(demo),"both");assert.equal(await run(changed),rev===1?null:"both")
  }
  const summary={matched:results.length,blocked:results.filter(r=>r[2]===null).length,counts:store,dependency:true,reopened:true,rollback:true,results}
  if(mode==="record")await writeFile("reuse.json",JSON.stringify(summary,null,1)+"\n",{flag:"wx"});else assert.deepEqual(summary,JSON.parse(await readFile("reuse.json")))
  console.log(summary.matched,summary.blocked,store)
}
const stageName=process.argv[2]
if(["first","record","verify","isolated"].includes(stageName)&&process.argv[3]){
  const root=process.argv[3];assert.equal(dirname(root),tmpdir());assert.match(basename(root),/^pulse43-skill-[a-zA-Z0-9]{6}$/)
  const host=await open(root,stageName==="isolated"?"fixture:other":"fixture:dual-office");try{await phase(host,stageName)}finally{await host.close()}
}else{
  const root=await mkdtemp(join(tmpdir(),"pulse43-skill-"));try{
    for(const value of ["first","isolated",stageName==="record"?"record":"verify"]){
      const r=spawnSync(process.execPath,[here,value,root],{timeout:55000,windowsHide:true,stdio:"inherit"});if(r.error)throw r.error;assert.equal(r.status,0,value)
    }
  }finally{assert.equal(dirname(root),tmpdir());assert.ok(basename(root).startsWith("pulse43-skill-"));await rm(root,{recursive:true,force:true,maxRetries:3})}
}
