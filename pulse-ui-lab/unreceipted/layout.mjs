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
const samples=JSON.parse(gunzipSync(raw)),driver="document-columns",skill="inspect-copy"
const plan=JSON.parse(await readFile("plan.json")),fields=plan.columns,alt=plan.aliases,cn=["记录号","对象版本","归组","说明栏","核对签","累计数"]
const labels=Object.fromEntries(fields.map((v,i)=>[v,i])),both=[...alt,...cn],alias=Object.fromEntries(alt.map((v,i)=>[v,i]))
function canon(grid){
  const indexes=grid[0].map(x=>labels[x]??alias[x]);assert.equal(new Set(indexes).size,6)
  return grid.slice(1).map(row=>fields.map((_,i)=>row[indexes.indexOf(i)]))
}
function parse(x,index){
  if(!x||x.count!==5||!Array.isArray(x.segments)||!x.segments.length||x.segments.length>5)return null
  const ids=new Set(),objects=new Set(),slots=new Set();let chosen=null
  for(const s of x.segments){
    if(!Number.isInteger(s.start)||s.start<0||!Array.isArray(s.data)||!s.data.length||!Array.isArray(s.head)||s.head.length!==6)return null
    const map=s.head.map(k=>typeof k==="string"?index[k]:null);if(!map.every(Number.isInteger)||new Set(map).size!==6)return null
    for(const [j,r] of s.data.entries()){
      const n=s.start+j;if(n>=x.count||slots.has(n)||!Array.isArray(r)||r.length!==6)return null
      const row=map.map((_,i)=>r[map.indexOf(i)]);if(row.some(t=>typeof t!=="string"||!t||t.length>40)||ids.has(row[0])||objects.has(row[1]))return null
      if(!["Normal","Review"].includes(row[2])||!/^Q[0-9]+$/.test(row[5]))return null
      ids.add(row[0]);objects.add(row[1]);slots.add(n);if(row[0]===x.id&&row[1]===x.instance)chosen=row
    }
  }
  return slots.size===x.count?chosen:null
}
const code=map=>"x=>("+parse.toString()+")(x,"+JSON.stringify(map)+")",classifier="x=>x===null?null:x.slice(2)"
const pilot=JSON.parse(gunzipSync(await readFile("pilot-records.json.gz"))),record=k=>pilot.find(t=>t.case===k)
const dev=record("normal"),initial=canon(dev.initial.excel),target=initial.find(r=>r[0]===dev.key)
const demo={id:target[0],instance:target[1],count:5,segments:[{start:0,head:fields,data:initial}]}
const rename=(rows,seq,names)=>({start:0,head:seq.map(i=>names[i]),data:rows.map(r=>seq.map(i=>r[i]))})
const renamed={...demo,segments:[rename(initial,[1,5,3,0,2,4],cn)]}
// Learn only which columns changed in a selected pair. New headers stay opaque until that selection.
const keys=["lost","accept","untouched","reverted","foreign","twin","changed","duplicate","conditional","counter","joined"]
const pool=keys.map(k=>{const rows=canon(record(k).final.excel);return {k,changed:fields.map((_,i)=>rows.some((r,j)=>r[i]!==initial[j][i]))}})
function reveal(t){return [[5,1,0,4,3,2],[3,1,4,0,2,5]].flatMap((perm,j)=>perm.map(i=>[(j?cn:alt)[i],t.changed[i]]))}
function infer(available,active){
  const left=available.slice(),sets={},selected=[],gaps=[];for(const n of both)sets[n]=fields.map((_,j)=>j)
  const score=t=>Object.values(sets).reduce((s,a)=>s+a.filter(i=>t.changed[i]).length*a.filter(i=>!t.changed[i]).length,0)
  while(left.length&&Object.values(sets).some(a=>a.length!==1)){
    const t=active?left.reduce((b,r)=>score(r)>score(b)?r:b):left[0];if(active&&!score(t))break
    left.splice(left.indexOf(t),1);selected.push(t.k);for(const [name,bit]of reveal(t))sets[name]=sets[name].filter(i=>t.changed[i]===bit)
    gaps.push(Object.values(sets).reduce((s,a)=>s+a.length-1,0))
  }
  const ok=Object.values(sets).every(a=>a.length===1)&&[alt,cn].every(names=>new Set(names.map(n=>sets[n][0])).size===6)
  return {ok,selected,gaps,table:ok?{...labels,...Object.fromEntries(both.map(n=>[n,sets[n][0]]))}:null}
}
const active=infer(pool,true),sequential=infer(pool,false),incomplete=infer(pool.filter(t=>!["changed","duplicate"].includes(t.k)),true)
assert.ok(active.ok&&sequential.ok&&!incomplete.ok);assert.deepEqual(active.table,sequential.table);assert.ok(active.selected.length<sequential.selected.length)
function layout(grid,key,instance,seed){
  let state=seed;function shuffle(a){for(let n=a.length;n>1;n--){const k=(state=(Math.imul(state,1664525)+1013904223)>>>0)%n;[a[k],a[n-1]]=[a[n-1],a[k]]}return a}
  const rows=shuffle(canon(grid)),segments=[],width=1+seed%5
  for(let n=0;n<5;n+=width){const h=fields.map((_,i)=>[fields,alt,cn][(n+i+seed)%3][i]);segments.push({...rename(rows.slice(n,n+width),shuffle([0,1,2,3,4,5]),h),start:n})}
  return {id:key,instance,count:5,segments:shuffle(segments)}
}
const example=(input,value,name="standard")=>({input,expected:value,name})
async function invoke(host,id,op,rest={}){
  const v=await host.call({action:"read",id});return host.call({action:op,id,base:v.tag,rev:v.active,...rest})
}
async function stage(host,id,rev,examples,code,pin){
  const kind=id===driver?"driver":"skill",base=rev===1?"new":(await host.call({action:"read",id})).tag
  const d=await host.call({action:"draft",kind,id,base,description:id===driver?"read one uniquely bound record from all table sections":"read four literal fields or return null",source:code,examples,...(pin?{driver:{id:driver,rev:pin}}:{})})
  assert.equal(d.head,rev);const t=await host.call({action:"test",id,rev,base:d.tag});assert.equal(t.lastCheck.failed,null)
  const a=await host.call({action:"activate",id,rev,base:t.tag});assert.equal(a.active,rev)
}
async function phase(host,mode){
  const run=input=>invoke(host,skill,"run",{input}).then(r=>r.value)
  if(mode==="isolated"){assert.equal((await host.call({action:"list"})).total,0);return}
  if(mode==="first"){
    assert.equal((await host.call({action:"list"})).total,0);await stage(host,driver,1,[example(demo,target)],code(labels))
    await stage(host,skill,1,[example(demo,target.slice(2))],classifier,1)
    const old=await run(renamed);assert.equal(old,null);assert.equal(infer(pool.slice(-1),true).ok,false)
    const learned=active.table;assert.equal(Object.keys(learned).length,18)
    const rewired=code(learned);const staged=await host.call({action:"probe",source:rewired,input:renamed});assert.deepEqual(staged.value,target)
    await stage(host,driver,2,[example(renamed,target,"newLabels")],rewired);await assert.rejects(run(renamed),/Driver is inactive or changed/)
    await stage(host,skill,2,[example(renamed,target.slice(2),"newLabels")],classifier,2);assert.deepEqual(await run(renamed),target.slice(2));return
  }
  const current=await host.call({action:"read",id:driver});assert.equal(current.active,2);assert.equal(current.version.source,code(active.table))
  const rows=[],extra=[]
  for(const [i,v]of samples.entries())for(const [j,app]of ["excel","word"].entries()){
    const instance=canon(v.initial[app]).find(r=>r[0]===v.key)[1],grid=v.final[app],wanted=canon(grid).filter(r=>r[0]===v.key)
    const expected=wanted.length===1&&wanted[0][1]===instance?wanted[0].slice(2):null
    const x=layout(grid,v.key,instance,47013+2*i+j),answer=await run(x);assert.deepEqual(answer,expected)
    rows.push({seed:v.seed,case:v.case,app,pages:x.segments.length,value:answer})
    if(v.case!=="normal")continue
    for(const fault of ["original","renamed","hole","overlap","unknown","duplicate","sameColumn","sameItem","wrongItem","type","lostField","badCount"]){
      const test=layout(grid,v.key,instance,47000),[b,c]=test.segments,spot=(p,i)=>p.head.findIndex(h=>active.table[h]===i)
      if(fault==="original")test.segments=[{start:0,head:grid[0],data:grid.slice(1)}]
      if(fault==="renamed")test.segments=[rename(canon(grid),[2,1,5,3,4,0],cn)]
      if(fault==="hole")test.segments.pop();if(fault==="overlap")c.start=b.start
      if(fault==="unknown")b.head[0]="unknown";if(fault==="sameColumn")b.head[0]=b.head[1]
      if(fault==="duplicate"||fault==="sameItem"){const z=Number(fault==="sameItem");b.data[0][spot(b,z)]=c.data[0][spot(c,z)]}
      if(fault==="wrongItem")test.instance="Different";if(fault==="type")b.data[0][spot(b,3)]=4
      if(fault==="lostField")b.data[0].pop();if(fault==="badCount")b.data[0][spot(b,5)]="fifteen"
      const result=await run(test);assert.deepEqual(result,["original","renamed"].includes(fault)?expected:null,fault)
      extra.push([v.seed,app,fault,!!result])
    }
  }
  for(const rev of [1,2]){await invoke(host,driver,"rollback",{rev});await invoke(host,skill,"rollback",{rev});assert.deepEqual(await run(renamed),rev===1?null:target.slice(2))}
  const out={rows,extra,seen:rows.length,blocked:rows.filter(t=>t.value===null).length,rejected:extra.filter(t=>!t[3]).length,active,sequential,incomplete,fields:6,rollback:true,reopened:true}
  if(mode==="record")await writeFile("layout.json",JSON.stringify(out,null,1)+"\n",{flag:"wx"});else assert.deepEqual(out,JSON.parse(await readFile("layout.json")))
  console.log(out.seen,out.blocked,out.extra.length,out.rejected)
}
const stageName=process.argv[2]
if(["first","record","verify","isolated"].includes(stageName)&&process.argv[3]){
  const root=process.argv[3];assert.equal(dirname(root),tmpdir());assert.match(basename(root),/^pulse47-skill-[a-zA-Z0-9]{6}$/)
  const host=await open(root,stageName==="isolated"?"fixture:other":"fixture:ordinary-copies");try{await phase(host,stageName)}finally{await host.close()}
}else{
  const root=await mkdtemp(join(tmpdir(),"pulse47-skill-"));try{
    for(const value of ["first","isolated",stageName==="record"?"record":"verify"]){
      const r=spawnSync(process.execPath,[here,value,root],{timeout:55000,windowsHide:true,stdio:"inherit"});if(r.error)throw r.error;assert.equal(r.status,0,value)
    }
  }finally{assert.equal(dirname(root),tmpdir());assert.ok(basename(root).startsWith("pulse47-skill-"));await rm(root,{recursive:true,force:true,maxRetries:3})}
}
