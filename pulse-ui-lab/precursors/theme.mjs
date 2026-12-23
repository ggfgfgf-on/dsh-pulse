// Independent follow-up: build the existing fixture in a fresh directory. The
// timing scripts and candidate read policy used for the first batches remain frozen.
import {file,hash,prefix,sync} from "./inputs.mjs"
import {locks} from "./guard-collect.mjs"
import {readFile,writeFile,mkdtemp,rm} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {fileURLToPath} from "node:url"
import {gzipSync} from "node:zlib"
import {compile,now} from "../../dsh-pulse/authoring/sense/native.js"
import {createInterface} from "node:readline"
import {spawn} from "node:child_process"
import assert from "node:assert/strict"

export async function themeLock(){
  const result=await locks()
  for(const p of ["THEME.zh.md","theme.mjs","route.mjs"])result[p]=hash(await readFile(file(p)))
  return result
}

export async function tasks(){
  let seed=86142307
  const rng=n=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return (seed>>>5)%n}
  const raw=(await sync("validation")).flatMap(b=>b.rows)
  const cases=Array.from({length:64},(_,i)=>{
    const data={idPair:i,seed:-1-rng(100000000),view:i%2,hint:2*((i>>1)%2),condition:(i>>2)%4,
      jitter:[rng(41)-20,rng(41)-20],shift:[160+rng(49),160+rng(49)],pulses:Array.from({length:2},()=>{
        const v=raw[rng(raw.length)].voice,h=v.findIndex(row=>row[7]>.018)
        return {line:prefix(raw[rng(raw.length)]).value,voice:v.slice(h,h+8)}
      })}
    const first=rng(2)
    return [{...data,flip:first},{...data,flip:1-first}]
  })
  for(let i=63;i>0;i--){const j=rng(i+1);[cases[j],cases[i]]=[cases[i],cases[j]]}
  return cases.flat()
}

export async function fixture(){
  const cs=await readFile(file("../p0/FrameProbe.cs"),"utf8")
  const marker='Emit(new{kind="go",id,start});'
  const replace=(text,old,fresh)=>{assert.equal(text.split(old).length,2);return text.replace(old,fresh)}
  return [
    ["sealed class FrameProbe : Form","sealed partial class FrameProbe : Form"],
    ["int layout,cue,strength;","int layout,cue,strength; bool dark;"],
    ["g.Clear(layout==0?","g.Clear(dark?"],
    ["int val=layout==0?","int val=dark?"],
    ["layout=view;cue=-1;","layout=view%2;dark=(layout==0)!=(view>=2);cue=-1;"],
    [marker,marker+"var streamTask=StartStreams(id,anchors,start);"],
    ["Wait(start+1020);proc.Refresh();","Wait(start+1020);streamTask.Wait();proc.Refresh();"]
  ].reduce((s,[a,b])=>replace(s,a,b),cs)
}

async function run(name){
  assert.match(name,/^[a-z]+[0-9]+$/)
  const locked=await themeLock(),plan=await tasks(),form=await fixture(),logs=[]
  const dir=await mkdtemp(join(tmpdir(),"pulse-theme-"));let child,reader,closed
  try {
    const cs=join(dir,"Board.cs")
    await writeFile(cs,form,{flag:"wx"})
    await writeFile(join(dir,"hints.json"),JSON.stringify(plan.map(({condition,shift,jitter,pulses})=>({condition,shift,jitter,pulses}))),{flag:"wx"})
    const fx=join(process.env.SystemRoot,"Microsoft.NET/Framework64/v4.0.30319/WPF")
    const extra=["Signals.cs",...["Window","Servo","Vision"].map(n=>"../../dsh-pulse/native/"+n+".cs")]
    const exe=await compile(dir,"FrameProbe",[cs,...extra.map(n=>fileURLToPath(file(n)))],
      ["System.Drawing.dll","System.Windows.Forms.dll","System.Web.Extensions.dll",...["WindowsBase","UIAutomationClient","UIAutomationTypes"].map(n=>join(fx,n+".dll"))])
    child=spawn(exe,["precise"],{cwd:dir,windowsHide:true,timeout:199000})
    reader=createInterface({input:child.stdout});child.stderr.resume();child.stdin.on("error",()=>{})
    closed=new Promise((res,rej)=>{child.once("error",rej);child.once("close",res)})
    const next=()=>{const p=plan[logs.length];child.stdin.write(["go",logs.length+1,p.seed,p.view+p.flip*2,p.hint].join(" ")+"\n")}
    let row
    for await(const line of reader){
      const m=JSON.parse(line)
      if(m.kind==="error")throw Error(m.message)
      if(m.kind==="ready"){next();continue}
      if(m.kind==="go"){
        assert.equal(m.id,logs.length+1);row={id:m.id,start:m.start,frames:[],cues:[]};continue
      }
      assert.equal(m.id,row.id)
      if(m.kind==="frame"){
        assert.equal(row.frames.length,m.index)
        const decoded=m.px.map(x=>[82,119,159,201].findIndex(v=>Math.abs(x-v)<=9)+1)
        row.frames.push({...m,decoded,ready:now()-row.start})
      }else if(m.kind==="truth"){
        assert.equal(row.frames.length,61);row.truth=m;logs.push(row)
        if(logs.length%32===0)console.log("paired windows",logs.length)
        if(logs.length===128)child.stdin.end();else next()
      }else row.cues.push({...m,before:row.frames.length,ready:now()-row.start})
    }
    assert.equal(await closed,0);assert.equal(logs.length,128);assert.deepEqual(await themeLock(),locked)
    await writeFile(file(name+".json.gz"),gzipSync(JSON.stringify({locked,generated:hash(form),logs})),{flag:"wx"})
  }finally{
    if(child){if(child.exitCode===null)child.kill();await closed.catch(()=>{})}
    reader?.close();await rm(dir,{recursive:true,force:true,maxRetries:4})
  }
}
if(process.argv[1]===fileURLToPath(import.meta.url))await run(process.argv[2])
