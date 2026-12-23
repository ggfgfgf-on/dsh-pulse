import {writeFile,readFile,mkdtemp,rm} from "node:fs/promises"
import {createInterface} from "node:readline"
import {gzipSync} from "node:zlib"
import {spawn} from "node:child_process"
import {fileURLToPath} from "node:url"
import {tmpdir} from "node:os"
import {join} from "node:path"
import assert from "node:assert/strict"
import {compile, now} from "../../dsh-pulse/authoring/sense/native.js"
import {file,hash,sync,prefix,fingerprints} from "./inputs.mjs"

export async function guardPlan(){
  const raw=(await sync("test")).flatMap(b=>b.rows)
  let seed=62971391
  const rnd=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return (seed>>>4)%n}
  const plan=Array.from({length:128},(_,i)=>({
    seed:-1-rnd(100000000),view:i%2,hint:((i>>1)%2)*2,condition:(i>>2)%4,
    jitter:[rnd(41)-20,rnd(41)-20],shift:[160+rnd(49),160+rnd(49)],
    pulses:Array.from({length:2},()=>{
      const text=prefix(raw[rnd(raw.length)]).value,v=raw[rnd(raw.length)].voice
      const head=v.findIndex(row=>row[7]>.018);assert.ok(head>=0)
      return {line:text,voice:v.slice(head,head+8)}
    })
  }))
  for(let i=plan.length-1;i>0;i--){const j=rnd(i+1);[plan[i],plan[j]]=[plan[j],plan[i]]}
  return plan
}

export async function locks(){
  const current=await fingerprints()
  for(const name of ["guard-collect.mjs","GUARD.zh.md","guest.json","score.py","guard.mjs",
    "../../dsh-pulse/authoring/isolate.js","../../dsh-pulse/authoring/worker.js"]){
    current[name]=hash(await readFile(file(name)))
  }
  return current
}

async function run(name){
  assert.match(name,/^[a-z]+[0-9]+$/)
  const locked=await locks(),plan=await guardPlan(),logs=[]
  const dir=await mkdtemp(join(tmpdir(),"pulse-reserve-"));let child,closed,reader
  try{
    const original=await readFile(file("../p0/FrameProbe.cs"),"utf8")
    const marker='Emit(new{kind="go",id,start});'
    assert.equal(original.split(marker).length,2)
    const temp=join(dir,"Board.cs")
    const form=original.replace("sealed class FrameProbe : Form","sealed partial class FrameProbe : Form")
      .replace(marker,marker+"var streamTask=StartStreams(id,anchors,start);")
      .replace("Wait(start+1020);proc.Refresh();","Wait(start+1020);streamTask.Wait();proc.Refresh();")
    await writeFile(temp,form,{flag:"wx"})
    await writeFile(join(dir,"hints.json"),JSON.stringify(plan.map(({condition,shift,jitter,pulses})=>({condition,shift,jitter,pulses}))),{flag:"wx"})
    const fx=join(process.env.SystemRoot,"Microsoft.NET/Framework64/v4.0.30319/WPF")
    const extra=["Signals.cs",...["Window","Servo","Vision"].map(n=>"../../dsh-pulse/native/"+n+".cs")]
    const exe=await compile(dir,"FrameProbe",[temp,...extra.map(n=>fileURLToPath(file(n)))],
      ["System.Drawing.dll","System.Windows.Forms.dll","System.Web.Extensions.dll",...["WindowsBase","UIAutomationClient","UIAutomationTypes"].map(n=>join(fx,n+".dll"))])
    child=spawn(exe,["precise"],{cwd:dir,windowsHide:true,timeout:199000})
    reader=createInterface({input:child.stdout});child.stderr.resume();child.stdin.on("error",()=>{})
    closed=new Promise((res,rej)=>{child.once("error",rej);child.once("close",res)})
    const next=()=>{const p=plan[logs.length];child.stdin.write(["go",logs.length+1,p.seed,p.view,p.hint].join(" ")+"\n")}
    let row
    for await (const line of reader){
      const m=JSON.parse(line)
      if(m.kind==="error")throw Error(m.message)
      if(m.kind==="ready"){next();continue}
      if(m.kind==="go"){
        const {seed,view,hint,condition}=plan[logs.length]
        assert.equal(m.id,logs.length+1)
        row={id:m.id,start:m.start,seed,view,hint,condition,frames:[],cues:[]};continue
      }
      assert.equal(row.id,m.id)
      if(m.kind==="frame"){
        assert.equal(m.index,row.frames.length)
        const decoded=m.px.map(v=>[82,119,159,201].findIndex(k=>Math.abs(k-v)<=9)+1)
        row.frames.push({...m,decoded,ready:now()-row.start})
      }else if(m.kind==="truth"){
        assert.equal(row.frames.length,61);row.truth=m;logs.push(row)
        if(logs.length%32===0)console.log("guard rounds",logs.length)
        if(logs.length===128)child.stdin.end();else next()
      }else{
        assert.ok(["text","sound"].includes(m.kind))
        row.cues.push({...m,before:row.frames.length,ready:now()-row.start})
      }
    }
    assert.equal(await closed,0);assert.equal(logs.length,128);assert.deepEqual(await locks(),locked)
    await writeFile(file(name+".json.gz"),gzipSync(JSON.stringify({locked,logs,generated:hash(form)})),{flag:"wx"})
  }finally{
    if(child){if(child.exitCode===null)child.kill();await closed.catch(()=>{})}
    reader?.close();await rm(dir,{recursive:true,force:true,maxRetries:4})
  }
}
if(process.argv[1]===fileURLToPath(import.meta.url))await run(process.argv[2])
