import {EchoReducer} from "../../dsh-pulse/authoring/sense/echo.js"
import {subtractPrefix} from "../async-recovery/prefix.mjs"
import {track} from "./track.mjs"
import {readFile,writeFile,mkdtemp,rm,readdir} from "node:fs/promises"
import {spawn,spawnSync} from "node:child_process"
import {once} from "node:events"
import {createInterface} from "node:readline"
import {join,dirname,basename} from "node:path"
import {tmpdir} from "node:os"
import assert from "node:assert/strict"
import {createHash} from "node:crypto"
const setup=JSON.parse(await readFile("sound-plan.json")),hash=b=>createHash("sha256").update(b).digest("hex")
const index=Number(process.argv[2]);assert.ok(index===0||index===1);const {rates,reference,seed}=setup.waves[index],label="audio-"+index
const supported=["停止","暂停","停"],record=process.argv[3]==="record",file=label+".json"
const files=["audio.mjs","track.mjs","sound-plan.json","../async-recovery/SpeechCheck.cs","../async-recovery/prefix.mjs","../../dsh-pulse/authoring/sense/echo.js"]
const sources=Object.fromEntries(await Promise.all(files.map(async f=>[f,hash(await readFile(f))])))
async function measure(){
  const dir=await mkdtemp(join(tmpdir(),"pulse45-audio-")),bin=join(dir,"test.exe"),win=process.env.SystemRoot
  let p,closed;const results=[]
  try{
    const text=await readFile("../async-recovery/SpeechCheck.cs","utf8"),path=join(dir,"Speech.cs")
    await writeFile(path,text.replace("-4,-2,0,2",rates.join(",")).replace(setup.waves[0].reference,reference).replace("count>400","count>700"),{flag:"wx"})
    const gac=join(win,"Microsoft.NET/assembly/GAC_MSIL/System.Speech"),version=(await readdir(gac)).find(v=>v.startsWith("v4.0_"))
    const compiled=spawnSync(join(win,"Microsoft.NET/Framework64/v4.0.30319/csc.exe"),["/nologo","/codepage:65001","/optimize+","/out:"+bin,"/r:"+join(gac,version,"System.Speech.dll"),"/r:System.Web.Extensions.dll",path],{windowsHide:true,stdio:"inherit",timeout:15000})
    assert.equal(compiled.status,0);p=spawn(bin,[],{windowsHide:true,cwd:dir,timeout:165000,stdio:["pipe","pipe","inherit"]});closed=once(p,"close")
    const reader=createInterface({input:p.stdout,crlfDelay:Infinity})[Symbol.asyncIterator](),bank=new Map()
    const next=async()=>{const entry=await reader.next();assert.ok(!entry.done);return JSON.parse(entry.value)}
    let engine
    for(;;){const item=await next();if(item.ready){engine=item.recognizer;break}bank.set([item.phrase,item.rate].join(":"),Buffer.from(item.wave,"base64"))}
    const wave=(word,rate)=>bank.get(word+":"+rate),get=(b,t)=>t<0||!b||t*2+2>b.length?0:b.readInt16LE(t*2)/32768
    const submit=async pcm=>{p.stdin.write(pcm.toString("base64")+"\n");return next()}
    for(const [ri,rate] of rates.entries()){
      for(const [j,word]of [...setup.words,null].entries())for(const [vi,volume] of setup.volumes.entries())for(const variant of Object.keys(setup.conditions)){
        const near=word?wave(word,rate):null,ref=wave(word?reference:supported[ri%2],word?rates[3-ri]:rate)
        const advance=variant==="early"||variant==="both",moved=variant==="move"||variant==="both",start=(advance?1280:10880)+vi*160
        const d0=14+ri*19+vi*8+index*5,count=Math.max((near?.length??0)/2+start,ref.length/2+300)+6000
        const mix=Buffer.alloc(count*2),raw=Buffer.alloc(count*2),engine=new EchoReducer()
        let xseed=seed*17+ri*83+j*53+vi*43;const noise=()=>{xseed=(Math.imul(xseed,1664525)+1013904223)>>>0;return (xseed/2147483648-1)*.0007}
        const put=(b,i,x)=>b.writeInt16LE(Math.max(-32768,Math.min(32767,Math.round(x*32768))),i*2)
        for(let i=0;i<count;i++){
          const lag=d0+(moved&&i>8250+index*240?54+8*index:0),f=get(near,i-start)*volume+get(ref,i-lag)*.53+get(ref,i-lag-45-ri)*.14+get(ref,i-lag-91)*.08+noise()
          put(mix,i,f);put(raw,i,engine.step(get(mix,i),get(ref,i)))
        }
        engine.close();const fixed=subtractPrefix(mix,ref),dynamic=track(mix,ref),outputs={}
        for(const [name,pcm,active]of [["prior",fixed.pcm,fixed.available],["block",dynamic.pcm,dynamic.active],["adaptive",raw,true]]){
          const res=await submit(pcm);outputs[name]={heard:res.label,stop:active&&supported.includes(res.label),usable:active,hash:hash(pcm)}
        }
        results.push({variant,rate,word,volume,expected:supported.includes(word),changes:dynamic.changes,hash:hash(mix),outputs})
      }
      console.log(index,rate,results.length)
    }
    p.stdin.end();assert.equal((await closed)[0],0);return {index,sources,engine,results}
  }finally{
    if(p&&p.exitCode===null){p.kill();await closed}
    assert.equal(dirname(dir),tmpdir());assert.ok(basename(dir).startsWith("pulse45-audio-"));await rm(dir,{recursive:true,force:true,maxRetries:4})
  }
}
const out=record?await measure():JSON.parse(await readFile(file));assert.deepEqual(out.sources,sources);assert.equal(out.results.length,224)
function stats(rows){const by={};for(const k of Object.keys(setup.paths)){
  const d=by[k]={tp:0,miss:0,fp:0,tn:0,echo:0,labels:0}
  for(const event of rows){const a=event.outputs[k];assert.equal(a.stop,a.usable&&supported.includes(a.heard));d[event.expected?(a.stop?"tp":"miss"):(a.stop?"fp":"tn")]++;if(a.stop&&!event.word)d.echo++;if(event.word===a.heard)d.labels++}
}return by}
const summary=Object.fromEntries(Object.keys(setup.conditions).map(k=>[k,stats(out.results.filter(v=>v.variant===k))]));summary.all=stats(out.results)
if(record)await writeFile(file,JSON.stringify({...out,summary},null,1)+"\n",{flag:"wx"});else assert.deepEqual(out.summary,summary)
console.log(summary.all)
