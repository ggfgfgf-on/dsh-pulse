import {spawn,execFile} from "node:child_process"
import {mkdtemp,rm} from "node:fs/promises"
import {join} from "node:path"
import {tmpdir} from "node:os"
import {fileURLToPath} from "node:url"
import {promisify} from "node:util"
import {createInterface} from "node:readline"

export const now = () => Number(process.hrtime.bigint()) / 1e6
export const buildDir = () => mkdtemp(join(tmpdir(),"pulse-sense-"))
export const sourceFile = name => fileURLToPath(new URL(name,import.meta.url))
export async function compile(dir,name,files,refs=[]) {
  if(process.platform!=="win32")throw Error("Live audio requires Windows")
  const fx=join(process.env.SystemRoot??"C:/Windows","Microsoft.NET/Framework64/v4.0.30319")
  const exe=join(dir,name+".exe")
  const args=["/nologo","/platform:x64","/optimize+","/codepage:65001","/out:"+exe,"/main:"+name,
    ...refs.map(r=>"/r:"+r),...files]
  try {await promisify(execFile)(join(fx,"csc.exe"),args,{cwd:dir,timeout:12000,windowsHide:true})}
  catch(err){throw Error(err.stdout || "Windows audio compiler unavailable")}
  return exe
}

// Resolve only the endpoint ID. This operation never activates an audio client.
export async function pinEndpoint(exe,kind,signal){
  if(!["mic","mix"].includes(kind))throw Error("Endpoint type required")
  let token
  try{
    const result=await promisify(execFile)(exe,["pin",kind],{windowsHide:true,signal,timeout:2500})
    token=result.stdout.trim()
  }catch{throw Error("无法确认默认音频设备，请检查后重试。")}
  if(!/^[A-F0-9]{64}$/.test(token))throw Error("Invalid endpoint response")
  return token
}

export function capture(exe,source,receive,failed) {
  if (!["mic","app","mix"].includes(source.kind)) throw Error("Invalid audio source")
  const args=[source.kind]
  if(source.kind==="app"){
    if(!Number.isSafeInteger(source.pid)||source.pid<1||!/^[0-9]{16,20}$/.test(source.birth))throw Error("Select a running application first")
    args.push(String(source.pid),source.birth)
  }else{
    if(!/^[A-F0-9]{64}$/.test(source.endpoint))throw Error("Missing endpoint binding")
    args.push(source.endpoint)
  }
  const child=spawn(exe,args,{windowsHide:true,timeout:13500})
  const ready=Promise.withResolvers(),closed=Promise.withResolvers()
  const lines=createInterface({input:child.stdout,crlfDelay:Infinity})
  let stopping=false,opened=false
  function stop(){
    if(!stopping){stopping=true;clearTimeout(timer);child.stdin.end("stop\n");child.kill()}
    return closed.promise
  }
  function fail(error){
    if(stopping)return
    stop();ready.reject(error);failed(error)
  }
  const timer=setTimeout(()=>fail(Error("Audio source startup timed out")),3400)
  child.once("error",()=>fail(Error("Audio capture unavailable")))
  child.stdin.on("error",()=>{});child.stderr.resume()
  child.once("close",()=>{
    clearTimeout(timer);lines.close();closed.resolve()
    if(!stopping)fail(Error("Audio source lost"))
    if(!opened)ready.reject(Error("Capture cancelled"))
  })
  lines.on("line",line=>{
    if(stopping)return
    try {
      const [type,t,s,f,serial,position,b64,extra]=line.split(" ")
      if(type==="error" && t.endsWith("-endpoint"))throw Error("Audio endpoint changed or unavailable. 请重新确认默认设备，再用 /pulse listen 授权。")
      if(type==="error") throw Error(`Audio ${source.kind} unavailable: ${t} ${s}`)
      const received=now()
      if(type==="ready"){
        if(opened||!Number.isFinite(Number(t))||Math.abs(received-Number(t)/10000)>750)throw Error("Incompatible capture clock")
        clearTimeout(timer);opened=true;ready.resolve();return
      }
      if(!opened || type!=="pcm" || !b64 || extra!==undefined || b64.length>26000) throw Error("Invalid audio packet")
      const data=Buffer.from(b64,"base64")
      try {receive({at:Number(t)/10000,sent:Number(s)/10000,received,flags:Number(f),serial:Number(serial),position:Number(position),data})}
      finally{data.fill(0)}
    }catch(err){fail(err)}
  })
  return {ready:ready.promise,stop,closed:closed.promise}
}

export class Native {
  #dir
  #binaries=new Map()
  #jobs=new Set()
  #closed=false
  build(name="PulseCapture",file="Wasapi.cs",refs=[]) {
    if(this.#closed)throw Error("Audio host closed")
    this.#dir??=buildDir()
    if(!this.#binaries.has(name))this.#binaries.set(name,this.#dir.then(d=>compile(d,name,[sourceFile(file)],refs))
      .catch(e=>{this.#binaries.delete(name);throw e}))
    return this.#binaries.get(name)
  }
  track(job){
    if(this.#closed){job.stop();throw Error("Audio host closed")}
    this.#jobs.add(job);job.closed.then(()=>this.#jobs.delete(job));return job
  }
  async close(){
    this.#closed=true
    await Promise.allSettled([...this.#binaries.values(),...Array.from(this.#jobs,j=>j.stop())])
    if(this.#dir)await rm(await this.#dir,{recursive:true,force:true,maxRetries:5,retryDelay:100})
  }
}
