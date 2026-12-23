import {EchoReducer} from "../../dsh-pulse/authoring/sense/echo.js"
import {subtractPrefix} from "./prefix.mjs"
import {readFile,writeFile,mkdtemp,rm,readdir} from "node:fs/promises"
import {spawn,spawnSync} from "node:child_process"
import {once} from "node:events"
import {createInterface} from "node:readline"
import {join,dirname,basename} from "node:path"
import {tmpdir} from "node:os"
import assert from "node:assert/strict"
import {createHash} from "node:crypto"
const config=JSON.parse(await readFile("voice-plan.json")),hash=b=>createHash("sha256").update(b).digest("hex")
const targets=["停止","暂停","停"],store=process.argv[2]==="record",reference="正在处理上一项，请在结束后查看结果。"
const files=["drift.mjs","SpeechCheck.cs","voice-plan.json","prefix.mjs","../../dsh-pulse/authoring/sense/echo.js","../../dsh-pulse/native/Studio.cs"]
const sources=Object.fromEntries(await Promise.all(files.map(async f=>[f,hash(await readFile(f))])))
async function measure(){
  const dir=await mkdtemp(join(tmpdir(),"pulse44-audio-")),bin=join(dir,"test.exe"),win=process.env.SystemRoot
  let p,closed;const results=[]
  try{
    const gac=join(win,"Microsoft.NET/assembly/GAC_MSIL/System.Speech"),version=(await readdir(gac)).find(v=>v.startsWith("v4.0_"))
    const compiled=spawnSync(join(win,"Microsoft.NET/Framework64/v4.0.30319/csc.exe"),["/nologo","/codepage:65001","/optimize+","/out:"+bin,"/r:"+join(gac,version,"System.Speech.dll"),"/r:System.Web.Extensions.dll","SpeechCheck.cs"],{windowsHide:true,stdio:"inherit",timeout:15000})
    assert.equal(compiled.status,0);p=spawn(bin,[],{windowsHide:true,cwd:dir,timeout:145000,stdio:["pipe","pipe","inherit"]});closed=once(p,"close")
    const reader=createInterface({input:p.stdout,crlfDelay:Infinity})[Symbol.asyncIterator](),bank=new Map()
    const next=async()=>{const entry=await reader.next();assert.ok(!entry.done);return JSON.parse(entry.value)}
    let engine
    for(;;){const item=await next();if(item.ready){engine=item.recognizer;break}bank.set([item.phrase,item.rate].join(":"),Buffer.from(item.wave,"base64"))}
    const wave=(word,rate)=>bank.get(word+":"+rate),get=(b,t)=>t<0||!b||t*2+2>b.length?0:b.readInt16LE(t*2)/32768
    const submit=async pcm=>{p.stdin.write(pcm.toString("base64")+"\n");return next()}
    assert.equal(bank.size,28)
    for(const [ri,rate] of config.rates.entries()){
      for(const [j,phrase] of [...config.words,null].entries())for(const [gi,gain]of config.gain.entries()){
        const dry=phrase?wave(phrase,rate):null,ref=phrase?wave(reference,config.rates[3-ri]):wave(targets[ri%2],rate)
        const start=[1100,7200,10800][gi],delay=17+gi*57+ri*3,frames=Math.max(dry?.length/2+start||0,ref.length/2+delay)+6000
        const clean=Buffer.alloc(frames*2),mix=Buffer.alloc(frames*2),filtered=Buffer.alloc(frames*2),echo=new EchoReducer()
        let xseed=ri*83+j*53+gi*43+91;const noiseSample=()=>{xseed=(Math.imul(xseed,1664525)+1013904223)>>>0;return (xseed/2147483648-1)*.0007}
        const put=(b,i,x)=>b.writeInt16LE(Math.max(-32768,Math.min(32767,Math.round(32768*x))),2*i)
        for(let i=0;i<frames;i++){
          const d=delay+(i>8250&&gi===2?64:0),x=get(dry,i-start)*gain,noise=get(ref,i-d)*.53+get(ref,i-d-47-gi)*.14+get(ref,i-d-89)*.08+noiseSample(),heard=Math.max(-1,Math.min(1,x+noise))
          put(clean,i,x);put(mix,i,heard);put(filtered,i,echo.step(heard,get(ref,i)))
        }
        const features=echo.summary();echo.close();assert.equal(features.command,false)
        const calibrated=subtractPrefix(mix,ref)
        const outputs={};for(const [tag,pcm]of [["clean",clean],["mixed",mix],["reduced",filtered],["prefix",calibrated.pcm]]){
          const r=await submit(pcm),valid=tag!=="prefix"||calibrated.available;outputs[tag]={heard:r.label,usable:valid,stop:valid&&targets.includes(r.label),ms:+r.elapsed.toFixed(3),confidence:+r.confidence.toFixed(5),digest:hash(pcm)}
        }
        results.push({variant:["early","overlap","moved"][gi],rate,gain,delay,phrase,prefixReady:calibrated.available,taps:calibrated.count,expected:targets.includes(phrase),features,outputs})
      }
      console.log("rate",rate,results.length)
    }
    p.stdin.end();assert.equal((await closed)[0],0);return {sources,engine,results}
  }finally{
    if(p&&p.exitCode===null){p.kill();await closed}
    assert.equal(dirname(dir),tmpdir());assert.ok(basename(dir).startsWith("pulse44-audio-"));await rm(dir,{recursive:true,force:true,maxRetries:4})
  }
}
const out=store?await measure():JSON.parse(await readFile("drift.json"));assert.deepEqual(out.sources,sources)
assert.equal(out.results.length,84);const summary={}
for(const key of ["clean","mixed","reduced","prefix"]){
  const r={tp:0,fp:0,miss:0,tn:0,echoFalse:0,otherFalse:0,labels:0}
  for(const event of out.results){const result=event.outputs[key];assert.equal(result.stop,result.usable&&targets.includes(result.heard));assert.equal(event.features.command,false)
    if(event.expected){if(result.stop)r.tp++;else r.miss++}else if(result.stop){r.fp++;if(!event.phrase)r.echoFalse++;else r.otherFalse++}else r.tn++
    if(event.phrase===result.heard)r.labels++
  }
  assert.equal(r.tp+r.miss,24);assert.equal(r.tn+r.fp,60);summary[key]=r
}
if(store)await writeFile("drift.json",JSON.stringify({...out,summary},null,1)+"\n",{flag:"wx"});else assert.deepEqual(out.summary,summary)
console.log(summary)
