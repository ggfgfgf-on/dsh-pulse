import {open} from "../authoring/host.mjs"
import {mkdtemp,rm,readFile,writeFile} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join} from "node:path"
import assert from "node:assert/strict"
import {now} from "../../dsh-pulse/authoring/sense/native.js"

const root=await mkdtemp(join(tmpdir(),"pulse24-host-"))
const state={}
const fake=async(mode,push,signal)=>{
  state.mode=mode;state.push=push;state.sent=[]
  const done=Promise.withResolvers();state.done=done
  signal.addEventListener("abort",()=>done.resolve(0),{once:true})
  return {send:m=>state.sent.push(m),finished:done.promise}
}
const host=await open(root,"experimental:clocks","pulse24-test",{openPanel:fake})
const {ctx,agent}=host,signal=AbortSignal.timeout(25000)
const command=async rawInput=>ctx.commands.find(agent,"pulse").handler({rawInput,agent,signal})
const sense=args=>ctx.tools.get("pulse_sense",agent).execute(args,{agent,signal})
const pcm=Buffer.alloc(16000);for(let i=0;i<8000;i++)pcm.writeInt16LE(Math.round(3500*Math.sin(i*Math.PI/24)),2*i)
const clip={atMs:0,origin:"app",pcm16:pcm.toString("base64")}
const evidence={}
try{
  const follow=async args=>ctx.tools.get("pulse_follow",agent).execute(args,{agent,signal})
  evidence.initial=await follow({});assert.equal(evidence.initial.status,"inactive")
  for(const args of [{action:"start"},{seconds:60},{uia:true},{image:"test"}])await assert.rejects(follow(args))
  const missing=await command("follow visual");assert.equal(missing.kind,"error");evidence.missing=missing.text
  const opened=await command("uniform precise");assert.equal(opened.kind,"success");assert.match(opened.text,/拖框.*follow visual/);evidence.help=opened.text
  const noRegion=await command("follow visual");assert.equal(noRegion.kind,"error");evidence.empty=noRegion.text
  for(const invalid of ["follow visual 0,0,10,10 seconds=61","follow uia 1,2,3,4 seconds=30","follow visual 0,0,1001,1000","follow visual uia 1,2,3,4","follow visual 10,10,30,40 seconds=0"]){
    const r=await command(invalid);assert.equal(r.kind,"error")
  }
  await state.push({kind:"cut",id:1});await state.push({kind:"state",stage:"preview",mode:"window",binding:{pid:17,birth:"123"}})
  await state.push({kind:"follow-selection",id:1,region:[120,250,320,450]})
  await state.push({kind:"cut",id:2});await state.push({kind:"state",stage:"preview",mode:"window",binding:{pid:17,birth:"123"}})
  assert.equal((await command("follow visual")).kind,"error");assert.equal(state.sent.filter(m=>m.kind==="follow-start").length,0)
  const stop=await command("stop");assert.equal(stop.kind,"success");assert.equal((await follow({})).status,"inactive")
  evidence.cleared=true;evidence.rejectedModelStart=true;evidence.invalidCases=5
  await command("close");await state.done.promise
  const file=process.argv[3]??"host.json";assert.ok(["host.json","host-final.json"].includes(file))
  if(process.argv[2]==="record")await writeFile(file,JSON.stringify(evidence,null,2),{flag:"wx"})
  else assert.deepEqual(JSON.parse(await readFile(file)),evidence)
  console.log(evidence.help,evidence.empty)
}finally{pcm.fill(0);await host.close();await rm(root,{recursive:true,force:true,maxRetries:3})}
