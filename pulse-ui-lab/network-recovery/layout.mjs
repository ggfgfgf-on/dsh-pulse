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
const digest=b=>createHash("sha256").update(b).digest("hex");assert.equal(digest(raw),meta.hash)
const samples=JSON.parse(gunzipSync(raw)),driver="warehouse-columns",skill="read-inventory"
const fields=["id","lot","available","reserved","batch","checked","approved","boxed","staged","shipped"]
const names=["档","箱","签","余","存","流","检","批","预","出"].map(s=>"新列"+s),labels=Object.fromEntries(fields.map((k,i)=>[k,i]))
const schema=[6,7,2,9,5,4,1,8,0,3];const alt=fields.map((_,i)=>names[schema.indexOf(i)])
const spec=rows=>({id:3,instance:rows[3].lot,count:rows.length,segments:[{start:0,fields,rows:rows.map(r=>fields.map(k=>r[k]))}]})
function parse(x,index){
  if(!x||!Number.isInteger(x.count)||x.count>30||x.count<1||!Array.isArray(x.segments)||!x.segments.length||x.segments.length>8)return null
  const positions=new Set(),ids=new Set(),lots=new Set();let chosen=null
  for(const b of x.segments){
    if(!Number.isInteger(b.start)||b.start<0||!Array.isArray(b.rows)||!b.rows.length||!Array.isArray(b.fields)||b.fields.length!==10)return null
    const map=b.fields.map(k=>index[k]);if(!map.every(Number.isInteger)||new Set(map).size!==10)return null
    for(const [i,data]of b.rows.entries()){
      const offset=b.start+i;if(offset>=x.count||positions.has(offset)||!Array.isArray(data)||data.length!==10)return null
      positions.add(offset);const row=map.map((_,k)=>data[map.indexOf(k)])
      if(!Number.isInteger(row[0])||typeof row[1]!=="string"||ids.has(row[0])||lots.has(row[1])||row.slice(2).some(v=>!Number.isInteger(v)||v<0))return null
      ids.add(row[0]);lots.add(row[1]);if(row[0]===x.id&&row[1]===x.instance)chosen=row
    }
  }
  return positions.size===x.count?chosen:null
}
const code=map=>"x=>("+parse.toString()+")(x,"+JSON.stringify(map)+")"
const classifier="x=>x===null?null:x.slice(2)"
function layout(rows,seed){
  const x=spec(rows);let rng=seed;const mix=a=>{for(let n=a.length;n>1;n--){const i=(rng=(Math.imul(rng,1664525)+1013904223)>>>0)%n;[a[i],a[n-1]]=[a[n-1],a[i]]}return a}
  const order=mix(rows.slice()),n=1+seed%3;x.segments=[]
  for(let start=0;start<order.length;start+=n){const p=mix(fields.map((_,i)=>i));x.segments.push({start,fields:p.map(i=>(seed+i+start)%3?alt[i]:fields[i]),rows:order.slice(start,start+n).map(t=>p.map(i=>t[fields[i]]))})}
  mix(x.segments);return x
}
// Unlabelled field values are revealed only when a development snapshot is selected.
const pilot=JSON.parse(gunzipSync(await readFile("pilot-records.json.gz"))).find(v=>v.kind==="plain")
const demo=spec(pilot.files.items),target=demo.segments[0].rows[3],renamed=structuredClone(demo)
renamed.segments[0]={start:0,fields:names,rows:demo.segments[0].rows.map(r=>schema.map(c=>r[c]))}
const available=pilot.trace.filter(t=>t.type==="query").map(t=>({step:t.prefix,old:[3,pilot.files.items[3].lot,...t.actual]}))
function infer(pool,chooseBest=true){
  const selected=[],remaining=pool.slice(),gaps=[],aliases=names.map(()=>fields.map((_,i)=>i))
  function uncertainty(){return aliases.reduce((sum,set)=>sum+set.length-1,0)}
  while(remaining.length&&uncertainty()>0){
    const score=t=>aliases.reduce((s,allowed)=>s+allowed.reduce((v,j)=>v+allowed.filter(k=>k!==j&&t.old[j]!==t.old[k]).length,0),0)
    const idx=selected.length===0?remaining.length-1:chooseBest?remaining.reduce((best,t,i)=>score(t)>score(remaining[best])?i:best,0):0
    const [t]=remaining.splice(idx,1);if(!score(t)&&chooseBest)break
    const revealed=schema.map(i=>t.old[i]);selected.push(t.step)
    for(const [j,set] of aliases.entries())aliases[j]=set.filter(i=>t.old[i]===revealed[j])
    if(aliases.some(s=>s.length===0))return {ok:false,selected,gaps}
    gaps.push(uncertainty())
  }
  if(aliases.some(v=>v.length!==1)||new Set(aliases.flat()).size!==fields.length)return {ok:false,selected,gaps}
  return {ok:true,selected,gaps,table:{...labels,...Object.fromEntries(aliases.map((v,i)=>[names[i],v[0]]))}}
}
const active=infer(available),sequential=infer(available,false),incomplete=infer(available.filter(v=>![5,6].includes(v.step)))
assert.ok(active.ok&&sequential.ok&&!incomplete.ok);assert.deepEqual(active.table,sequential.table)
const example=(input,value,name="standard")=>({input,expected:value,name})
async function invoke(host,id,op,rest={}){
  const v=await host.call({action:"read",id});return host.call({action:op,id,base:v.tag,rev:v.active,...rest})
}
async function stage(host,id,rev,examples,code,pin){
  const kind=id===driver?"driver":"skill",base=rev===1?"new":(await host.call({action:"read",id})).tag
  const d=await host.call({action:"draft",kind,id,base,description:id===driver?"reassemble inventory pages":"return the eight inventory counters or abstain",source:code,examples,...(pin?{driver:{id:driver,rev:pin}}:{})})
  assert.equal(d.head,rev);const t=await host.call({action:"test",id,rev,base:d.tag});assert.equal(t.lastCheck.failed,null)
  const a=await host.call({action:"activate",id,rev,base:t.tag});assert.equal(a.active,rev)
}
async function phase(host,mode){
  const run=input=>invoke(host,skill,"run",{input}).then(r=>r.value)
  if(mode==="isolated"){assert.equal((await host.call({action:"list"})).total,0);return}
  if(mode==="first"){
    assert.equal((await host.call({action:"list"})).total,0);await stage(host,driver,1,[example(demo,target)],code(labels))
    await stage(host,skill,1,[example(demo,target.slice(2))],classifier,1)
    const old=await run(renamed);assert.equal(old,null);assert.equal(infer(available.slice(-1)).ok,false)
    const learned=active.table;assert.equal(Object.keys(learned).length,20)
    const rewired=code(learned);const staged=await host.call({action:"probe",source:rewired,input:renamed});assert.deepEqual(staged.value,target)
    await stage(host,driver,2,[example(renamed,target,"newLabels")],rewired);await assert.rejects(run(renamed),/Driver is inactive or changed/)
    await stage(host,skill,2,[example(renamed,target.slice(2),"newLabels")],classifier,2);assert.deepEqual(await run(renamed),target.slice(2));return
  }
  const current=await host.call({action:"read",id:driver});assert.equal(current.active,2);assert.equal(current.version.source,code(active.table))
  const rows=[],extra=[];for(const [i,v]of samples.entries()){
    const input=layout(v.files.items,v.seed+i),expected=JSON.parse(v.files.task[0].plan);input.instance=expected.instance
    const answer=await run(input),actual=v.files.items[3];assert.deepEqual(answer,actual.lot===input.instance?fields.slice(2).map(k=>actual[k]):null)
    rows.push({seed:v.seed,kind:v.kind,pages:input.segments.length,value:answer})
  }
  for(const [i,v]of samples.filter(t=>["commitLost","branch","lastLost"].includes(t.kind)).entries()){
    for(const fault of ["onePage","manyPages","unknown","hole","overlap","duplicate","wrongLot","column","nonNumber","rowLength"]){
      const x=fault==="onePage"?spec(v.files.items):layout(v.files.items,46670+i),b=x.segments[0],slot=n=>b.fields.findIndex(k=>k===fields[n]||k===alt[n])
      if(fault==="unknown")b.fields[0]="unknown";if(fault==="hole")x.count++;if(fault==="overlap")x.segments[1].start=b.start
      if(fault==="duplicate"){const q=x.segments[1];b.rows[0][slot(0)]=q.rows[0][q.fields.findIndex(k=>k===fields[0]||k===alt[0])]}
      if(fault==="wrongLot")x.instance="changed";if(fault==="column")b.fields[2]=b.fields[1]
      if(fault==="nonNumber")b.rows[0][slot(3)]="?";if(fault==="rowLength")b.rows[0].pop()
      const answer=await run(x);assert.deepEqual(answer,["onePage","manyPages"].includes(fault)?fields.slice(2).map(k=>v.files.items[3][k]):null,fault)
      extra.push([i,fault,answer!==null])
    }
  }
  for(const rev of [1,2]){await invoke(host,driver,"rollback",{rev});await invoke(host,skill,"rollback",{rev});assert.deepEqual(await run(renamed),rev===1?null:target.slice(2))}
  const out={rows,extra,seen:rows.length,blocked:rows.filter(t=>t.value===null).length,rejected:extra.filter(t=>!t[2]).length,active,sequential,incomplete,fields:10,rollback:true,reopened:true}
  if(mode==="record")await writeFile("layout.json",JSON.stringify(out,null,1)+"\n",{flag:"wx"});else assert.deepEqual(out,JSON.parse(await readFile("layout.json")))
  console.log(out.seen,out.blocked,out.extra.length,out.rejected)
}
const stageName=process.argv[2]
if(["first","record","verify","isolated"].includes(stageName)&&process.argv[3]){
  const root=process.argv[3];assert.equal(dirname(root),tmpdir());assert.match(basename(root),/^pulse46-skill-[a-zA-Z0-9]{6}$/)
  const host=await open(root,stageName==="isolated"?"fixture:other":"fixture:net-query");try{await phase(host,stageName)}finally{await host.close()}
}else{
  const root=await mkdtemp(join(tmpdir(),"pulse46-skill-"));try{
    for(const value of ["first","isolated",stageName==="record"?"record":"verify"]){
      const r=spawnSync(process.execPath,[here,value,root],{timeout:55000,windowsHide:true,stdio:"inherit"});if(r.error)throw r.error;assert.equal(r.status,0,value)
    }
  }finally{assert.equal(dirname(root),tmpdir());assert.ok(basename(root).startsWith("pulse46-skill-"));await rm(root,{recursive:true,force:true,maxRetries:3})}
}
