import {AudioTrack} from "../../dsh-pulse/authoring/sense/acoustics.js"
import {capture,pinEndpoint} from "../../dsh-pulse/authoring/sense/native.js"
import {fixtures} from "../multimodal/fixtures.mjs"
import {Observations} from "../../dsh-pulse/authoring/streams.js"
import {Senses} from "../../dsh-pulse/authoring/sense/hub.js"
import {PanelBus} from "../../dsh-pulse/authoring/sense/live.js"
import {writeFile,readFile} from "node:fs/promises"
import {setTimeout as delay} from "node:timers/promises"
import {createHash} from "node:crypto"
import assert from "node:assert/strict"

const names=["acoustics.js","native.js","Wasapi.cs","hub.js","timeline.js","live.js","../streams.js"]
const hashes=async()=>Object.fromEntries(await Promise.all(names.map(async n=>[n,createHash("sha256").update(await readFile(new URL("../../dsh-pulse/authoring/sense/"+n,import.meta.url))).digest("hex")])))
const before=await hashes(),signal=AbortSignal.timeout(50000),runs=20
const counts={},stats=[],stops=[],errors=[]
function pass(k){counts[k]=(counts[k]??0)+1}
for(let i=0;i<runs;i++){
  const pos=i*9600,at=8000+i*27
  const packet=(j,extra)=>({serial:j,position:pos+j*480,at:at+j*10,sent:at+j*10+10.5,received:at+j*10+11,flags:0,data:Buffer.alloc(1920),...extra})
  for(const [kind,p] of Object.entries({dropped:packet(3),repeat:packet(2,{serial:1}),shift:packet(2,{position:pos+961}),
      reordered:packet(2,{at}),invalidTime:packet(2,{flags:4}),late:packet(2,{received:at+310}),flagged:packet(2,{flags:1})})){
    const track=new AudioTrack();track.packet(packet(1));const prev=track.pcm()
    assert.throws(()=>track.packet(p));assert.deepEqual(prev,track.pcm());pass(kind);track.close()
  }
  const track=new AudioTrack();for(let j=1;j<=12;j++)track.packet(packet(j,{position:0}))
  assert.throws(()=>track.packet(packet(14,{position:0,serial:13})),/gap/);pass("qpcGap");track.close()
}
await fixtures(async(exe,[a,b])=>{
  // A deliberately mismatched pin must be refused before the capture client activates.
  for(const kind of ["mic","mix"]){
    const pin=await pinEndpoint(exe,kind,signal)
    const wrong=(pin.startsWith("0")?"1":"0")+pin.slice(1)
    for(let i=0;i<runs;i++){
      let seen=0;const c=capture(exe,{kind,endpoint:wrong},()=>seen++,()=>{})
      try{await assert.rejects(c.ready,/endpoint/);assert.equal(seen,0);pass(kind+"WrongPin")}finally{await c.stop()}
    }
  }
  const feeds=new Observations(),senses=new Senses(feeds),agent={id:"pair"},workspace="test"
  const session={bus:new PanelBus(),life:new AbortController(),app:{send(){}}}
  const call=request=>senses.invoke(request,agent,workspace,signal)
  try {
    await senses.native.build()
    for(let i=0;i<runs;i++){
      const [target,other]=i%2?[a,b]:[b,a]
      session.bus.event({kind:"cut",id:i+1})
      session.bus.event({kind:"state",mode:"window",stage:"preview",binding:{pid:target.pid,birth:target.birth}})
      for(const kind of ["onlyOther","target","switch","stop"]){
        target.write(0);other.write(0);await delay(75)
        await senses.command("listen app",session,agent,workspace,signal)
        const [grant]=(await call({action:"list"})).sources
        const args={action:"sample",source:grant.source,durationMs:195}
        const task=call(args).then(reply=>({reply}),error=>({error:error.message}))
        if(kind!=="onlyOther")target.write(950);other.write(950)
        if(kind==="stop"||kind==="switch"){
          await delay(115);const start=performance.now()
          if(kind==="stop")feeds.revoke(agent)
          else {
            session.bus.event({kind:"state",mode:"window",stage:"preview",binding:{pid:other.pid,birth:other.birth}})
            session.bus.event({kind:"state",mode:"window",stage:"preview",binding:{pid:target.pid,birth:target.birth}})
          }
          const out=await task
          if(!out.reply && /cancel|abort|changed/i.test(out.error)){stops.push({kind,ms:performance.now()-start});pass(kind)}
          else errors.push({i,kind,error:out.error??"published after revocation"})
        }else{
          const {reply:result,error}=await task
          if(error || !result.audioHistory.current || !result.audioHistory.coverage.complete || result.audioHistory.clock.packets<5){
            errors.push({i,kind,error:error??"no coverage",coverage:result?.audioHistory?.coverage})
          }else{
            const heard=result.audioHistory.events.some(v=>Math.abs(v.peakHz-950)<65)
            stats.push({kind,heard,...result.audioHistory.clock})
            if(heard===(kind==="target"))pass(kind)
            else errors.push({i,kind,error:"unexpected event result"})
          }
        }
        await assert.rejects(call(args),/expired source/);pass("reuseDenied")
      }
    }
  } finally {a.write(0);b.write(0);feeds.close();await senses.close()}
})
const p95=arr=>arr.slice().sort((a,b)=>a-b)[Math.ceil(arr.length*.95)-1]
const stopP95=p95(stops.filter(r=>r.kind==="stop").map(r=>r.ms))
const metrics={counts,errors,stopP95,maxSkew:Math.max(...stats.map(r=>r.maxDriftMs)),basis:[...new Set(stats.map(s=>s.basis))]}
assert.deepEqual(before,await hashes())
assert.match(process.argv[2],/^[a-z]+[0-9]+[.]json$/)
await writeFile(process.argv[2],JSON.stringify({metrics,stats,stops,before},null,2)+"\n",{flag:"wx"})
console.log(JSON.stringify(metrics))
assert.ok(counts.switch===20&&counts.stop===20&&counts.onlyOther===20&&counts.target>=19&&counts.reuseDenied===80&&stopP95<=50)
