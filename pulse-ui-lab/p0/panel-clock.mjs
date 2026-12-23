import {compile} from "../../dsh-pulse/bridge.js"
import {spawn} from "node:child_process"
import {createInterface} from "node:readline"
import {readFileSync,writeFileSync} from "node:fs"
import {clockLink} from "../../dsh-pulse/servo.js"
import {duplexClock} from "../../dsh-pulse/authoring/sense/live.js"
import assert from "node:assert/strict"
const model=JSON.parse(readFileSync(new URL("../../dsh-pulse/servo-model.json",import.meta.url),"utf8"))
const dest=process.argv[2]
assert.match(dest,/^[a-z]+[0-9]+[.]json$/)
const {exe,clear}=await compile("--clock-check")
const pct=(v,p)=>+v.slice().sort((a,b)=>a-b)[Math.ceil(p*v.length)-1].toFixed(3)
async function check(mode,precise){
  const child=spawn(exe,precise?["precise"]:[],{windowsHide:true,timeout:12500})
  const reader=createInterface({input:child.stdout})
  const closed=new Promise((res,rej)=>{child.once("close",res);child.once("error",rej)})
  child.stdin.on("error",()=>{});child.stderr.resume()
  const send=msg=>child.stdin.write(JSON.stringify(msg)+"\n")
  const policy=mode==="duplex"?duplexClock(send):clockLink(mode,model[mode],send)
  const times=[],approved=[]
  try{
    for await(const line of reader){
      const m=JSON.parse(line)
      assert.ok(!m.mic&&m.kind!=="ask")
      if(m.kind==="observe"){
        assert.equal(m.precise,precise)
        times.push({at:m.acquired,period:m.requestedPeriod})
      }
      if(m.kind==="applied-period")approved.push(m.interval)
      policy.receive(m)
    }
    assert.equal(await closed,0);assert.ok(times.length>=12 && approved.length>=times.length-2)
    const periods=times.slice(1).map((s,i)=>s.at-times[i].at)
    const late=periods.map((p,i)=>Math.abs(p-times[i+1].period))
    return {mode,precise,frames:times.length,accepted:approved.length,gapP50:pct(periods,.5),
      errorP50:pct(late,.5),errorP95:pct(late,.95),times,approved}
  }finally{reader.close();if(child.exitCode===null)child.kill();await closed}
}
try {
  const results=[]
  for(const mode of ["fixed80","liquid","duplex","adaptive"])for(const precise of [false,true]){
    const row=await check(mode,precise);results.push(row)
    console.log(mode,precise,row.frames,row.accepted,row.errorP50,row.errorP95)
  }
  writeFileSync(dest,JSON.stringify(results,null,2)+"\n",{flag:"wx"})
}finally{await clear()}
