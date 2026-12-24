import {spawn,fork} from "node:child_process"
import {once} from "node:events"
import {createInterface} from "node:readline"
import {fileURLToPath} from "node:url"
import {setTimeout as delay} from "node:timers/promises"
import assert from "node:assert/strict"

export async function withOffice(run){
  const file=fileURLToPath(new URL("./office.py",import.meta.url))
  const proc=spawn("python",["-I","-B",file,"--isolated-office"],{windowsHide:true,stdio:["pipe","pipe","inherit"]})
  const exit=once(proc,"exit");const replies=createInterface({input:proc.stdout,crlfDelay:Infinity})[Symbol.asyncIterator]()
  async function ask(mode,body){
    if(mode)proc.stdin.write(JSON.stringify({mode,body})+"\n")
    const line=await Promise.race([replies.next(),delay(48000,null,{ref:false})])
    assert.ok(line&&!line.done,"Isolated Office unavailable, busy or expired")
    return JSON.parse(line.value)
  }
  try{
    const versions=await ask()
    assert.equal(versions.ready,true)
    return await run(versions,ask)
  }finally{
    proc.stdin.end()
    const end=await Promise.race([exit,delay(59000,null,{ref:false})])
    if(!end){proc.kill();await exit;throw Error("Office test host did not close")}
    assert.equal(end[0],0,"Office test host failed")
  }
}

// Terminate just the newly created controller after the saved file was independently checked, before it receives any response.
export async function cutBeforeWitness(directory,request){
  const child=fork(new URL("./cut.mjs",import.meta.url),[],{cwd:directory,windowsHide:true,execArgv:["--no-warnings"],stdio:["ignore","ignore","inherit","ipc"]})
  const exit=once(child,"exit"),stop=AbortSignal.timeout(35000)
  try{
    const {adapter,approve,...job}=request
    const tx=async payload=>{
      const next=once(child,"message",{signal:stop});child.send(payload);return (await next)[0]
    }
    let event=await tx({job})
    for(let i=0;i<8;i++){
      const {kind,value}=event
      if(kind==="dispatch"){
        await adapter.dispatch(value,{signal:stop})
        assert.ok(child.kill());const [code,signal]=await exit
        assert.ok(signal||code!==0);return {code,signal}
      }
      assert.ok(["read","approve"].includes(kind))
      event=await tx({value:kind==="read"?await adapter.read({signal:stop}):await approve(value,{signal:stop})})
    }
    throw Error("Controller failed to reach the expected step")
  }finally{
    if(child.exitCode===null&&child.signalCode===null)child.kill()
    await exit
  }
}
