import {residual} from "./residual.mjs"
import {readFile,writeFile,mkdtemp,rm,readdir} from "node:fs/promises"
import {spawn,spawnSync} from "node:child_process"
import {once} from "node:events"
import {createInterface} from "node:readline"
import {join,dirname,basename} from "node:path"
import {tmpdir} from "node:os"
import assert from "node:assert/strict"
import {createHash} from "node:crypto"
const plan=JSON.parse(await readFile("plan.json")),setup=plan.sound,hash=b=>createHash("sha256").update(b).digest("hex")
const part=process.argv[2],extra=part==="extra";assert.ok(["first","repeat","extra"].includes(part))
const prior=extra?null:JSON.parse(await readFile("audio-"+part+".json"))
const {rates,seed}=extra?{rates:[-4,-2,1,5],seed:52999}:prior
const dir=await mkdtemp(join(tmpdir(),"pulse52-stereo-")),bin=join(dir,"test.exe"),win=process.env.SystemRoot
const words=["停止","暂停","停"],results=[]
const files=["residual.mjs","separate.mjs","RESIDUAL.zh.md","plan.json","../async-recovery/SpeechCheck.cs"]
const seal=async()=>Object.fromEntries(await Promise.all(files.map(async n=>[n,hash(await readFile(n))])))
const sources=await seal();let p,closed,host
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
  for(const [ri,rate]of rates.entries())for(const [j,word]of setup.words.entries())for(const [vi,vol]of setup.levels.entries()){
    for(const k of extra?["direct","room","aligned","move"]:["overlap"]){
      const near=word?wave(word,rate):null,far=wave("停止",rates[(ri+1+vi)%rates.length])
      const start=1750+vi*150,sideStart=1050+j*56,lag=(3+((ri+vi+j)%2))*(j%2?1:-1)
      const n=Math.max((near?.length??0)/2+start,far.length/2+sideStart)+3900
      const sample=Buffer.alloc(n*4),mono=Buffer.alloc(n*2);let state=seed+ri*781+vi*519+j*137
      const random=()=>((state=(1664525*state+1013904223)>>>0)/2147483648-1)*.00045
      const write=(b,i,v)=>b.writeInt16LE(Math.max(-32768,Math.min(32767,Math.round(v*32768))),i*2)
      for(let i=0;i<n;i++){
        const a=i-sideStart,gain=extra?.51+.03*j:.63,delta=part==="repeat"?.07:extra?.055:0
        const d=k==="aligned"?1:k==="move"&&i>sideStart+3200?-lag:lag
        const left=get(near,i-start)*vol+gain*get(far,a)+random()+(k==="room"?.25*get(far,a-83):0)
        const right=get(near,i-start-(extra?(ri%3)-1:0))*vol*(1-delta)+gain*(1+delta)*get(far,a-d)+random()+(k==="room"?.22*get(far,a-80):0)
        write(sample,i*2,left);write(sample,i*2+1,right);write(mono,i,(left+right)/2)
      }
      const original=prior?.results.find(t=>t.k===k&&t.j===j&&t.vi===vi&&t.rate===rate);if(!extra)assert.equal(hash(sample),original.digest)
      const t=performance.now(),{out,mode,lag:guess,front,side,active}=residual(sample,setup.spacing,setup.span),ms=+(performance.now()-t).toFixed(4)
      const raw=extra?(await submit(mono)).label:original.label
      const heard=mode==="abstain"||mode==="unsupported"?"":(await submit(out)).label
      results.push({k,rate,j,vi,expected:words.includes(word),digest:hash(sample),raw:words.includes(raw),label:raw,mode,guess,front,side,active,ms,heard,kept:words.includes(heard)})
      out.fill(0);sample.fill(0);mono.fill(0)
    }
  }
  p.stdin.end();assert.equal((await closed)[0],0);assert.deepEqual(sources,await seal())
  const result={part,seed,rates,engine,results,sources};await writeFile("sep-"+part+".json",JSON.stringify(result,null,1)+"\n",{flag:"wx"})
  for(const k of new Set(results.map(t=>t.k))){const g=results.filter(t=>t.k===k);console.log(part,k,g.length,...["raw","kept"].flatMap(x=>[g.filter(e=>e.expected&&e[x]).length,g.filter(e=>!e.expected&&e[x]).length]))}
}finally{
  if(p&&p.exitCode===null){p.kill();await closed}await host?.close()
  assert.equal(dirname(dir),tmpdir());assert.match(basename(dir),/^pulse52-stereo-[A-Za-z0-9]{6}$/);await rm(dir,{recursive:true,force:true,maxRetries:3})
}
