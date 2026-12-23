import {track} from "../network-recovery/track.mjs"
import {track as wider} from "./track.mjs"
import {readFile,writeFile,mkdtemp,rm,readdir} from "node:fs/promises"
import {spawn,spawnSync} from "node:child_process"
import {once} from "node:events"
import {createInterface} from "node:readline"
import {join,dirname,basename} from "node:path"
import {tmpdir} from "node:os"
import assert from "node:assert/strict"
import {createHash} from "node:crypto"
const setup=JSON.parse(await readFile("contrast-plan.json")),hash=b=>createHash("sha256").update(b).digest("hex")
const index=Number(process.argv[2]);assert.ok(index===0||index===1);const {rates,reference,seed}=setup.waves[index],label="contrast-"+index
const supported=["停止","暂停","停"],record=process.argv[3]==="record",file=label+".json"
const files=["contrast.mjs","track.mjs","contrast-plan.json","../async-recovery/SpeechCheck.cs","AUDIO.zh.md","../network-recovery/track.mjs","../network-recovery/contrast-0.json"]
const sources=Object.fromEntries(await Promise.all(files.map(async f=>[f,hash(await readFile(f))])))
async function measure(){
  const dir=await mkdtemp(join(tmpdir(),"pulse47-audio-")),bin=join(dir,"test.exe"),win=process.env.SystemRoot
  let p,closed;const results=[]
  try{
    const text=(await readFile("../async-recovery/SpeechCheck.cs","utf8")).replaceAll("\r",""),path=join(dir,"Speech.cs")
    const english=['var en=voice.GetInstalledVoices().First(v=>v.Enabled&&v.VoiceInfo.Culture.Name=="en-US");voice.SelectVoice(en.VoiceInfo.Name);',
      'foreach(var rate in new[]{'+rates.join(",")+'}) Emit(new{phrase="english",rate,wave=Convert.ToBase64String(Synth(voice,"Could you check this entry and look at the next page?",rate))});'].join("\n")
    const source=text.replace("-4,-2,0,2",rates.join(",")).replace("正在处理上一项，请在结束后查看结果。",reference).replace("count>400","count>900").replace("        }\n        using(var reader=Reader())",english+"\n        }\n        using(var reader=Reader())")
    assert.ok(source.includes("en-US"));await writeFile(path,source,{flag:"wx"})
    const gac=join(win,"Microsoft.NET/assembly/GAC_MSIL/System.Speech"),version=(await readdir(gac)).find(v=>v.startsWith("v4.0_"))
    const compiled=spawnSync(join(win,"Microsoft.NET/Framework64/v4.0.30319/csc.exe"),["/nologo","/codepage:65001","/optimize+","/out:"+bin,"/r:"+join(gac,version,"System.Speech.dll"),"/r:System.Web.Extensions.dll",path],{windowsHide:true,stdio:"inherit",timeout:15000})
    assert.equal(compiled.status,0);p=spawn(bin,[],{windowsHide:true,cwd:dir,timeout:390000,stdio:["pipe","pipe","inherit"]});closed=once(p,"close")
    const reader=createInterface({input:p.stdout,crlfDelay:Infinity})[Symbol.asyncIterator](),bank=new Map()
    const next=async()=>{const entry=await reader.next();assert.ok(!entry.done);return JSON.parse(entry.value)}
    let engine
    for(;;){const item=await next();if(item.ready){engine=item.recognizer;break}bank.set([item.phrase,item.rate].join(":"),Buffer.from(item.wave,"base64"))}
    const wave=(word,rate)=>bank.get(word+":"+rate),get=(b,t)=>t<0||!b||t*2+2>b.length?0:b.readInt16LE(t*2)/32768
    const submit=async pcm=>{p.stdin.write(pcm.toString("base64")+"\n");return next()}
    for(const [ri,rate] of rates.entries()){
      for(const [j,word]of [...setup.words,null].entries())for(const [vi,volume] of setup.volumes.entries())for(const variant of Object.keys(setup.conditions)){
        const near=word?wave(word,rate):null,ref=wave(word?reference:supported[ri%2],word?rates[3-ri]:rate)
        const start=2048+vi*160,background=wave(variant==="bilingual"?"english":variant==="competing"?"停止":"连续下翻",rates[(ri+2)%4])
        assert.ok(ref&&background&&(!word||near))
        const d0=14+ri*19+vi*8+index*5,count=Math.max((near?.length??0)/2+start,ref.length/2+300)+6000
        const mix=Buffer.alloc(count*2)
        let xseed=seed*17+ri*83+j*53+vi*43;const noise=()=>{xseed=(Math.imul(xseed,1664525)+1013904223)>>>0;return (xseed/2147483648-1)*.0007}
        const put=(b,i,x)=>b.writeInt16LE(Math.max(-32768,Math.min(32767,Math.round(x*32768))),i*2)
        for(let i=0;i<count;i++){
          const lag=d0+(variant==="long"?290:variant==="drifting"?(Math.floor(i/1472)%5)*25:0),f=get(near,i-start)*volume+get(ref,i-lag)*.53+get(ref,i-lag-45-ri)*.14+get(ref,i-lag-91)*.08+noise()*8+(variant==="competing"?get(background,i-1150)*.68:["sideSpeech","bilingual"].includes(variant)?get(background,i-900)*.36:0)
          put(mix,i,f)
        }
        const outputs={},paths=Object.keys(setup.paths),rotate=results.length%3
        for(let j=0;j<3;j++){
          const k=(rotate+j)%3,name=paths[k],samples=setup.thresholds.frames[k],clock=performance.now()
          const {pcm,active,window,changes}=(name==="base"?track:wider)(mix,ref,samples),ms=+(performance.now()-clock).toFixed(4)
          const res=await submit(pcm);outputs[name]={heard:res.label,stop:active&&supported.includes(res.label),usable:active,ms,asr:res.elapsed,changes,window,hash:hash(pcm)}
        }
        results.push({variant,rate,word,volume,expected:supported.includes(word),hash:hash(mix),outputs})
      }
      console.log(index,rate,results.length)
    }
    p.stdin.end();assert.equal((await closed)[0],0);return {index,sources,engine,results}
  }finally{
    if(p&&p.exitCode===null){p.kill();await closed}
    assert.equal(dirname(dir),tmpdir());assert.ok(basename(dir).startsWith("pulse47-audio-"));await rm(dir,{recursive:true,force:true,maxRetries:4})
  }
}
const out=record?await measure():JSON.parse(await readFile(file));assert.deepEqual(out.sources,sources);assert.equal(out.results.length,280)
function stats(rows){const by={};for(const k of Object.keys(setup.paths)){
  const d=by[k]={tp:0,miss:0,fp:0,tn:0,echo:0,labels:0}
  for(const event of rows){const a=event.outputs[k];assert.equal(a.stop,a.usable&&supported.includes(a.heard));d[event.expected?(a.stop?"tp":"miss"):(a.stop?"fp":"tn")]++;if(a.stop&&!event.word)d.echo++;if(event.word===a.heard)d.labels++}
}return by}
const summary=Object.fromEntries(Object.keys(setup.conditions).map(k=>[k,stats(out.results.filter(v=>v.variant===k))]));summary.all=stats(out.results)
if(index===0){const prior=JSON.parse(await readFile("../network-recovery/contrast-0.json"));let n=0
  for(const a of out.results){if(["bilingual","competing"].includes(a.variant))continue
    const b=prior.results[n++];assert.equal(a.hash,b.hash);assert.equal(a.outputs.base.hash,b.outputs.short64.hash)
  }assert.equal(n,168)
}
if(record)await writeFile(file,JSON.stringify({...out,summary},null,1)+"\n",{flag:"wx"});else assert.deepEqual(out.summary,summary)
console.log(summary.all)
