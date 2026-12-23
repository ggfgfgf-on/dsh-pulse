import {fixtures} from "./fixtures.mjs"
import {panel,panelBinary} from "./panel.mjs"
import {setTimeout as delay} from "node:timers/promises"
import {writeFile,readFile} from "node:fs/promises"
import {createHash} from "node:crypto"
import assert from "node:assert/strict"
import {Observations} from "../../dsh-pulse/authoring/streams.js"
import {Senses} from "../../dsh-pulse/authoring/sense/hub.js"
const [mode,dest,policy="duplex"]=process.argv.slice(2)
assert.ok(["fixed80","duplex"].includes(policy))
assert.ok(["pilot","run"].includes(mode)&&/^[a-z]+[0-9]+[.]json$/.test(dest))
const samples=mode==="pilot"?1:20,results=[]
const names=["A","B","both","silent-complete","switch","stop"]
const getHashes=async()=>{
  const root=new URL("../../dsh-pulse/",import.meta.url)
  const files=["index.js","servo.js","native/Studio.cs","authoring/streams.js","authoring/tool.js",
    ...["Wasapi.cs","acoustics.js","native.js","timeline.js","live.js","duplex.js","dual1.json","dual1.f32","hub.js","classify.js","audio_model.py","acoustic_profile.py"].map(s=>"authoring/sense/"+s),
    ...["trials.mjs","TestTone.cs","fixtures.mjs","Probe.cs","panel.mjs"].map(s=>"../pulse-ui-lab/multimodal/"+s)]
  return Object.fromEntries(await Promise.all(files.map(async file=>[file,createHash("sha256").update(await readFile(new URL(file,root))).digest("hex")])))
}
const hashes=await getHashes()
let seed=37021
const random=n=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return (seed>>>6)%n}
const plan=Array.from({length:6*samples},(_,i)=>({name:names[i%6],index:Math.floor(i/6)%2,hz:500+50*random(15)}))
for(let i=plan.length-1;i>0;i--){const j=random(i+1);[plan[j],plan[i]]=[plan[i],plan[j]]}
const begun=performance.now()
const panels=await fixtures(async(exe,actors,native,dir)=>{
  const binary=await panelBinary(dir),sessions=[]
  const feeds=new Observations(),sense=new Senses(feeds),agent={id:"test"},workspace="fixture"
  const abort=AbortSignal.timeout(74000)
  try {
    for(const actor of actors)sessions.push(await panel(binary,actor,policy))
    const call=args=>sense.invoke(args,agent,workspace,abort)
    for(const {name,index,hz} of plan){
      const a=actors[index],b=actors[1-index],s=sessions[index]
      const mustCancel=name==="switch"||name==="stop",complete=name==="silent-complete"
      a.write(0);b.write(0);a.write(complete?"light":"dark");b.write("dark")
      await sense.command("listen app view state text",s,agent,workspace,abort)
      const [source]=(await call({action:"list"})).sources
      await delay(55)
      const initial=s.bus.binding
      const start=performance.now()
      const job=call({action:"sample",mode:"window",durationMs:mustCancel?500:280,source:source.source})
        .then(reply=>({reply}),e=>({error:e.message}))
      if(name!=="B"&&!complete)a.write(hz)
      if(name==="B"||name==="both")b.write(hz)
      let stopped=null
      if(mustCancel){
        await delay(128);stopped=performance.now()
        if(name==="switch")s.bus.event({kind:"state",mode:"window",stage:"preview",binding:sessions[1-index].bus.binding})
        else feeds.revoke(agent)
      }
      const {reply,error}=await job,finished=performance.now()
      a.write(0);b.write(0)
      if(name==="switch")s.bus.event({kind:"state",mode:"window",stage:"preview",binding:initial})
      const age=reply?.ages??{},grid=reply?.values.vision?.grid,labels=reply?.values.text
      const observed=reply?.audioHistory?.events??[]
      const heard=observed.some(v=>Math.abs(v.peakHz-hz)<=65)
      const brightness=grid?grid.reduce((a,b)=>a+b,0)/16:null
      const verified=labels==="Finished"&&brightness!==null&&brightness>.62
      const valid=mustCancel?!reply&&/cancel|abort|changed/i.test(error):
        reply?.status==="observed" && heard===(name==="A"||name==="both") && verified===complete &&
        (complete||labels==="Working") && Math.max(...Object.values(age))<=250
      results.push({name,index,hz,heard,verified,brightness,labels,age,status:reply?.status??null,events:observed,
        timing:reply?.timing,elapsed:reply?.elapsedMs,published:reply?.publishedMs,scope:reply?.binding,
        advice:reply?.sampling,epoch:reply?.epoch,sequence:reply?.sequence,source:reply?.source,
        error:error??null,passed:!!valid,stopMs:mustCancel?finished-stopped:null,durationMs:finished-start})
    }
    return sessions.map(s=>({...s.stats,clock:s.clock.describe()}))
  } finally {feeds.close();await sense.close();for(const s of sessions)await s.close()}
})
assert.deepEqual(hashes,await getHashes())
const p95=a=>a.sort((a,b)=>a-b)[Math.ceil(.95*a.length)-1]
const groups=Object.fromEntries(names.map(name=>{const trials=results.filter(t=>t.name===name);return [name,{n:trials.length,pass:trials.filter(r=>r.passed).length,
  stopP95:p95(trials.filter(r=>r.stopMs!==null).map(r=>r.stopMs))??null}]}))
const report={policy,samples:results.length,elapsedMs:performance.now()-begun,groups,panels,hashes,results}
await writeFile(dest,JSON.stringify(report,null,2)+"\n",{flag:"wx"})
console.log({groups,panels,failures:results.filter(r=>!r.passed).slice(0,3)})
