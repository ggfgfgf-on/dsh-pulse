import {open} from "../authoring/host.mjs"
import {readFile,writeFile,mkdtemp,rm} from "node:fs/promises"
import {tmpdir} from "node:os"
import {spawnSync} from "node:child_process"
import {join,basename,dirname} from "node:path"
import {fileURLToPath} from "node:url"
import {gunzipSync} from "node:zlib"
import {createHash} from "node:crypto"
import assert from "node:assert/strict"
const here=fileURLToPath(import.meta.url),raw=await readFile("formal-records.json.gz"),meta=JSON.parse(await readFile("formal-capture.json"))
const digest=b=>createHash("sha256").update(b).digest("hex");assert.equal(digest(raw),meta.sha)
const samples=JSON.parse(gunzipSync(raw)),driver="table-adapter",skill="field-status"
const original=["Key","Instance","Project","Note","Label","Receipt"],alias=["Record","Version","Work","Comment","Tag","Stamp"]
function basic(x){return x.grids.every(t=>Array.isArray(t))?x:null}
function project(x){
  if(!x||!Array.isArray(x.grids)||x.grids.length!==2)return null
  const normalized=[]
  for(const source of x.grids){
    if(Array.isArray(source)){normalized.push(source);continue}
    if(!source||!Array.isArray(source.sections)||source.sections.length!==2)return null
    const [a,b]=source.sections
    if(!Array.isArray(a.header)||!Array.isArray(b.header)||a.header.length!==6||b.header.length!==6||a.header.some((k,j)=>k!==b.header[j]))return null
    if(!Array.isArray(a.rows)||!Array.isArray(b.rows)||a.offset!==0||b.offset!==a.rows.length||b.rows.length+a.rows.length!==5||source.count!==5)return null
    normalized.push([a.header,...a.rows,...b.rows])
  }
  return {grids:normalized,instances:x.instances,key:x.key,values:x.values}
}
function classify(x,names){
  if(!x||!x.grids||x.grids.length!==2)return null
  const seen=[]
  for(const [i,grid]of x.grids.entries()){
    if(!Array.isArray(grid)||grid.length!==6||!grid.every(a=>Array.isArray(a)&&a.length===6))return null
    const labels=grid[0].map(k=>names[k]);if(!labels.every(Number.isInteger)||new Set(labels).size!==6)return null
    const at=n=>labels.indexOf(n),keys=grid.slice(1).map(t=>t[at(0)])
    if(new Set(keys).size!==5||!keys.includes(x.key))return null
    const row=grid[keys.indexOf(x.key)+1];if(row[at(1)]!==x.instances[i])return null
    if(i===0)seen[0]=row[at(3)]===x.values[0]
    seen[i===0?2:1]=row[at(4)]===x.values[i===0?2:1]
  }
  return seen.map(t=>t?"1":"0").join("")
}
const map=Object.fromEntries([original,alias].flatMap(h=>h.map((k,i)=>[k,i]))),classifier="x=>("+classify.toString()+")(x,"+JSON.stringify(map)+")"
const source=f=>"x=>("+f.toString()+")(x)"
function make(r,split=0){
  const epoch=r.case==="changeQueue"?2:1,grids=structuredClone([r.after.excel,r.after.word])
  for(const [i,grid]of grids.entries()){
    const rotate=(r.seed+i*2+3)%6;for(const row of grid)row.push(...row.splice(0,rotate))
    if(split){const cut=1+(r.seed+i+split)%4;grids[i]={count:5,sections:[{offset:0,header:grid[0],rows:grid.slice(1,cut+1)},{offset:cut,header:grid[0].slice(),rows:grid.slice(cut+1)}]}}
  }
  return {key:r.key,instances:[0,1].map(k=>`I${k}-${r.seed}-${r.key.slice(1)}`),values:[1,2,3].map(i=>`OK-${r.seed}-${epoch}-${i}`),grids}
}
const demoRow=JSON.parse(gunzipSync(await readFile("pilot-records.json.gz"))).find(r=>r.case==="normal"),demo=make(demoRow),changed=make(demoRow,1)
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
    await stage(host,driver,1,[example(demo,demo)],source(basic))
    await stage(host,skill,1,[example(demo,"111")],classifier,1)
    assert.equal(await run(demo),"111");assert.equal(await run(changed),null)
    await stage(host,driver,2,[example(changed,demo,"nested")],source(project))
    await assert.rejects(run(changed),/Driver is inactive or changed/)
    await stage(host,skill,2,[example(changed,"111","nested")],classifier,2)
    assert.equal(await run(changed),"111");return
  }
  if(mode==="isolated"){assert.equal((await host.call({action:"list"})).total,0);return}
  const loaded=await host.call({action:"read",id:skill});assert.equal(loaded.version.source,classifier);assert.equal(loaded.active,2)
  const rows=[],kinds=["correct","duplicate","version","offset","header","count","missing","changedValue"]
  for(const r of samples){
    const expected=["conflict","replacement"].includes(r.case)?null:r.status==="completed"?"111":r.case==="staleAfter"?"110":r.published.length===1&&r.case!=="drift"?"100":"000"
    const input=make(r,1);const got=await run(input);assert.equal(got,expected,`${r.case}/${r.seed}`)
    rows.push([r.case,r.seed,got])
  }
  const extra=[]
  for(const r of samples.filter(s=>s.case==="normal"||s.case==="branch"))for(const [i,kind] of kinds.entries()){
    const input=make(r,i+1),grid=input.grids[i%2],[a,b]=grid.sections;
    if(i===1){const at=a.header.indexOf(a.header.includes("Key")?"Key":"Record");b.rows.at(-1)[at]=a.rows[0][at]}
    if(i===2)input.instances[1]="new-instance"
    if(i===3)b.offset+=1
    if(i===4)b.header[0]=b.header[1]
    if(i===5)grid.count+=1
    if(i===6)b.rows.pop()
    if(i===7)input.values[2]="other"
    const v=await run(input);assert.equal(v,i===0?"111":i===7?"110":null,kind);extra.push([r.seed,kind,v])
  }
  for(const rev of [1,2]){await invoke(host,driver,"rollback",{rev});await invoke(host,skill,"rollback",{rev});assert.equal(await run(demo),"111");assert.equal(await run(changed),rev===1?null:"111")}
  const summary={rows,extra,blocked:rows.filter(r=>r[2]===null).length,invalid:extra.filter(r=>r[2]===null).length,rollback:true,rebound:true,isolated:true}
  console.log(rows.length,extra.length,summary.blocked,summary.invalid)
  if(mode==="record")await writeFile("layout.json",JSON.stringify(summary,null,1)+"\n",{flag:"wx"});else assert.deepEqual(summary,JSON.parse(await readFile("layout.json")))
}
const stageName=process.argv[2]
if(["first","record","verify","isolated"].includes(stageName)&&process.argv[3]){
  const root=process.argv[3];assert.equal(dirname(root),tmpdir());assert.match(basename(root),/^pulse44-skill-[a-zA-Z0-9]{6}$/)
  const host=await open(root,stageName==="isolated"?"fixture:other":"fixture:receipt-read");try{await phase(host,stageName)}finally{await host.close()}
}else{
  const root=await mkdtemp(join(tmpdir(),"pulse44-skill-"));try{
    for(const value of ["first","isolated",stageName==="record"?"record":"verify"]){
      const r=spawnSync(process.execPath,[here,value,root],{timeout:55000,windowsHide:true,stdio:"inherit"});if(r.error)throw r.error;assert.equal(r.status,0,value)
    }
  }finally{assert.equal(dirname(root),tmpdir());assert.ok(basename(root).startsWith("pulse44-skill-"));await rm(root,{recursive:true,force:true,maxRetries:3})}
}
