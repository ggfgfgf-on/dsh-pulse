import {AudioTrack} from "../../dsh-pulse-github/authoring/sense/acoustics.js"
import {open} from "./host.mjs"
import {readFile,writeFile,mkdtemp,rm,readdir} from "node:fs/promises"
import {spawn,spawnSync} from "node:child_process"
import {once} from "node:events"
import {createInterface} from "node:readline"
import {join,dirname,basename} from "node:path"
import {tmpdir} from "node:os"
import assert from "node:assert/strict"
import {createHash} from "node:crypto"
const plan=JSON.parse(await readFile("plan.json")),setup=plan.sound,hash=b=>createHash("sha256").update(b).digest("hex")
const part=process.argv[2],pilot=part==="pilot";assert.ok(pilot||part==="first"||part==="repeat")
const {rates,seed}=pilot?setup.pilot[0]:setup.formal[Number(part==="repeat")]
const dir=await mkdtemp(join(tmpdir(),"pulse52-stereo-")),bin=join(dir,"test.exe"),win=process.env.SystemRoot
const words=["停止","暂停","停"],results=[]
const files=["audio-repeat.mjs","plan.json","PROTOCOL.zh.md","../async-recovery/SpeechCheck.cs",...["acoustics","front-evidence","timeline","live"].map(n=>"../../dsh-pulse-github/authoring/sense/"+n+".js")]
const seal=async()=>Object.fromEntries(await Promise.all(files.map(async n=>[n,hash(await readFile(n))])))
const sources=await seal();let p,closed,host,sizeBlocked=0
try{
  const src=(await readFile("../async-recovery/SpeechCheck.cs","utf8")).replace("-4,-2,0,2",rates.join(",")).replace("count>400","count>560"),path=join(dir,"Speech.cs")
  await writeFile(path,src,{flag:"wx"})
    const gac=join(win,"Microsoft.NET/assembly/GAC_MSIL/System.Speech"),version=(await readdir(gac)).find(v=>v.startsWith("v4.0_"))
    const compiled=spawnSync(join(win,"Microsoft.NET/Framework64/v4.0.30319/csc.exe"),["/nologo","/codepage:65001","/optimize+","/out:"+bin,"/r:"+join(gac,version,"System.Speech.dll"),"/r:System.Web.Extensions.dll",path],{windowsHide:true,stdio:"inherit",timeout:15000})
    assert.equal(compiled.status,0);p=spawn(bin,[],{windowsHide:true,cwd:dir,timeout:235000,stdio:["pipe","pipe","inherit"]});closed=once(p,"close")
    const reader=createInterface({input:p.stdout,crlfDelay:Infinity})[Symbol.asyncIterator](),bank=new Map()
    const next=async()=>{const entry=await reader.next();assert.ok(!entry.done);return JSON.parse(entry.value)}
    let engine
    for(;;){const item=await next();if(item.ready){engine=item.recognizer;break}bank.set([item.phrase,item.rate].join(":"),Buffer.from(item.wave,"base64"))}
    const wave=(word,rate)=>bank.get(word+":"+rate),get=(b,t)=>t<0||!b||t*2+2>b.length?0:b.readInt16LE(t*2)/32768
    const submit=async pcm=>{p.stdin.write(pcm.toString("base64")+"\n");return next()}
  host=await open(join(dir,"host"),"fixture:two-mic",undefined,{openPanel:async()=>{throw Error("not a live capture")}})
  const tool=host.ctx.tools.get("pulse_sense",host.agent)
  const verify=async pcm=>{
    const frames=[]
    for(let i=0;i<pcm.length;i+=65536)frames.push({atMs:i/64,origin:"mic",stereo:true,pcm16:pcm.subarray(i,i+65536).toString("base64")})
    const answer=await tool.execute({action:"replay",input:{frontDegrees:setup.span,spacingMm:setup.spacing,frames}},{agent:host.agent,signal:AbortSignal.timeout(3000)})
    assert.ok(answer.source==="replay"&&!answer.interpretation&&!answer.audioHistory.front.speakerVerified&&!answer.audioHistory.front.command)
    assert.equal(Boolean(answer.interpretationWithheld),answer.audioHistory.front.status!=="front");return answer.audioHistory.front
  }
  for(const [ri,rate]of rates.entries()){
    for(const [j,word]of setup.words.entries())for(const [vi,vol]of setup.levels.entries())for(const k of Object.keys(setup.conditions)){
      const solo=k==="front",paired=k==="overlap",allowed=solo||paired,near=(allowed&&word)?wave(word,rate):null
      const far=solo?null:wave("停止",rates[(ri+1+vi)%rates.length]);assert.ok((!near||near.length>4800)&&(!far||far.length>4800))
      const start=1750+vi*150,sideStart=1050+j*56,lag=k==="same"||k==="dualMono"?0:(3+((ri+vi+j)%2))*(j%2?1:-1)
      const n=Math.max((near?.length??0)/2+start,(far?.length??0)/2+sideStart)+3900
      const sample=Buffer.alloc(n*4),mono=Buffer.alloc(n*2);let state=seed+ri*781+vi*519+j*137
      const random=()=>((state=(1664525*state+1013904223)>>>0)/2147483648-1)*.00045
      const write=(b,i,v)=>b.writeInt16LE(Math.max(-32768,Math.min(32767,Math.round(v*32768))),i*2)
      for(let i=0;i<n;i++){
        const f=get(near,i-start)*vol,gain=paired?.63:.42+.13*vi,a=i-sideStart,delta=part==="repeat"?.07:0
        const left=f+gain*get(far,a)+random()+(k==="reflection"?.24*get(far,a-53):0)
        const right=k==="dualMono"?left:f*(1-delta)+gain*(1+delta)*get(far,a-lag)+random()+(k==="reflection"?.24*get(far,a-50):0)
        write(sample,i*2,left);write(sample,i*2+1,right);write(mono,i,(left+right)/2)
      }
      const heard=await submit(mono),t0=performance.now(),track=new AudioTrack({spacingMm:setup.spacing,frontDegrees:setup.span})
      let summary
      try{for(let i=0;i<n;i++)track.input(sample.readInt16LE(i*4)/32768,sample.readInt16LE(i*4+2)/32768,(i+1)/16);track.flush();summary=track.summary(0)}finally{track.close()}
      const ms=+(performance.now()-t0).toFixed(4),raw=words.includes(heard.label),front=summary.front,expected=!!(allowed&&words.includes(word))
      if(ri===0&&vi===0&&(j===0||j===6)){
        if(n<=37000){const value=await verify(sample);assert.deepEqual(value,front)}
        else{
          await assert.rejects(verify(sample),/Input exceeds|Replay exceeds/);sizeBlocked++
          // No truncation in the scored trials. Compare only the host API using a separate 2-second probe.
          const probe=new AudioTrack({spacingMm:setup.spacing,frontDegrees:setup.span})
          try{for(let i=0;i<32000;i++)probe.input(sample.readInt16LE(i*4)/32768,sample.readInt16LE(i*4+2)/32768,(i+1)/16)
            assert.deepEqual(await verify(sample.subarray(0,128000)),probe.summary(0).front)
          }finally{probe.close()}
        }
      }
      results.push({k,rate,j,vi,expected,digest:hash(sample),samples:n,label:heard.label,raw,kept:raw&&front.status==="front",quality:summary.quality.signal,front,asrMs:heard.elapsed,ms})
      mono.fill(0);sample.fill(0)
    }
    console.log(part,rate,results.length)
  }
  p.stdin.end();assert.equal((await closed)[0],0);assert.deepEqual(sources,await seal())
  const out={part,seed,rates,sources,results,engine,hostChecks:12,sizeBlocked};await writeFile("audio-"+part+".json",JSON.stringify(out,null,1)+"\n",{flag:"wx"})
  for(const k in setup.conditions){const a=results.filter(r=>r.k===k);console.log(k,a.length,a.filter(r=>r.expected).length,...["raw","kept"].flatMap(x=>[a.filter(r=>r[x]&&r.expected).length,a.filter(r=>r[x]&&!r.expected).length]))}
}finally{
  if(p&&p.exitCode===null){p.kill();await closed}await host?.close()
  assert.equal(dirname(dir),tmpdir());assert.match(basename(dir),/^pulse52-stereo-[A-Za-z0-9]{6}$/);await rm(dir,{recursive:true,force:true,maxRetries:3})
}
