import {spawn} from "node:child_process"
import {mkdtemp,rm} from "node:fs/promises"
import {join,resolve,isAbsolute} from "node:path"
import {fileURLToPath} from "node:url"
import {tmpdir} from "node:os"
import {inspectPack,packPath} from "./pack.mjs"
import {policies,validDecision,isAuto} from "./modes.js"

const error=code=>Object.assign(Error("Pulse sampler is unavailable"),{code})
const codes=new Set(["engine","dependencies","resources","gpu-unavailable","integrity","numeric","invalid"])
function environment(device){
  const allow=/^(PATH|PATHEXT|SYSTEMROOT|WINDIR|PROGRAMFILES.*|SYSTEMDRIVE|TEMP|TMP|USERPROFILE|LOCALAPPDATA|APPDATA|CUDA_PATH|COMSPEC|NUMBER_OF_PROCESSORS|PROCESSOR_ARCHITECTURE)$/i
  const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>allow.test(k)))
  if(device==="cpu")env.CUDA_VISIBLE_DEVICES="-1"
  return {...env,OMP_NUM_THREADS:"1",MKL_NUM_THREADS:"1",OPENBLAS_NUM_THREADS:"1",TORCH_FORCE_WEIGHTS_ONLY_LOAD:"1"}
}
const resources=m=>Number.isFinite(m.rss)&&m.rss>0&&m.rss<=1536&&Number.isFinite(m.gpu)&&m.gpu>=0&&m.gpu<=256

// One child, one active policy, one outstanding frame. Only status and intervals can come back.
export async function launchInference(route,{device="cpu",pack=packPath,signal,python=process.env.PULSE_MODEL_PYTHON||"python",startupMs=25000}={}){
  if(!Object.hasOwn(policies,route)||!["cpu","cuda"].includes(device))throw error("unavailable")
  if(python!=="python"&&!isAbsolute(python))throw error("dependencies")
  const valid=await inspectPack(pack);if(valid!=="ready")throw error(valid)
  if(signal?.aborted)throw error("cancelled")
  const stage=await mkdtemp(join(tmpdir(),"pulse-runtime-")),start=performance.now()
  let child
  const clear=()=>rm(stage,{recursive:true,force:true,maxRetries:6,retryDelay:150})
  try{
    child=spawn(python,["-I","-B","-u",fileURLToPath(new URL("worker.py",import.meta.url)),resolve(pack),route,device],
      {env:environment(device),cwd:stage,windowsHide:true,stdio:["pipe","pipe","ignore"]})
  }catch{await clear();throw error("dependencies")}
  let buffer="",seq=0,loading=true,closed=false,pending,failed,readyAt,limits
  const ready=Promise.withResolvers(),exited=Promise.withResolvers()
  const fail=code=>{
    if(closed)return
    closed=true;failed=code;clearTimeout(timer);ready.reject(error(code))
    if(pending){pending.reject(error(code));pending=null}
    if(child.exitCode===null&&child.signalCode===null)child.kill()
  }
  const cancel=()=>fail("cancelled"),timer=setTimeout(()=>fail("startup"),startupMs)
  child.once("error",()=>fail("dependencies"));child.stdin.on("error",()=>fail("engine"))
  child.once("close",()=>{
    signal?.removeEventListener("abort",cancel);fail("engine");clear().then(()=>exited.resolve(true),()=>exited.resolve(false))
  })
  signal?.addEventListener("abort",cancel,{once:true});if(signal?.aborted)cancel()
  function accept(response){
    if(closed)return
    if(response?.type==="failed")return fail(codes.has(response.reason)?response.reason:"engine")
    if(!response||!resources(response))return fail("resources")
    limits={rss:response.rss,gpu:response.gpu}
    if(loading){
      if(response.type!=="ready"||response.route!==route||response.device!==device)return fail("protocol")
      loading=false;readyAt=performance.now();clearTimeout(timer);ready.resolve();return
    }
    const {interval,reason,depth,ms}=response
    if(!pending||response.type!=="result"||response.id!==seq||!Number.isInteger(interval)||interval<32||interval>128||interval%16||
      !["ok","weak"].includes(reason)||!Number.isInteger(depth)||depth<0||depth>12||!validDecision(route,response)||!Number.isFinite(ms)||ms<0)return fail("protocol")
    const p=pending;pending=null
    p.resolve({interval,reason,depth,ms,...limits,...(isAuto(route)?{choice:response.choice,basis:response.basis}:{})})
  }
  child.stdout.setEncoding("utf8");child.stdout.on("data",chunk=>{
    if(closed)return
    buffer+=chunk;if(buffer.length>4096)return fail("protocol")
    const lines=buffer.split("\n");buffer=lines.pop()
    for(const line of lines){try{accept(JSON.parse(line))}catch{fail("protocol")}}
  })
  try{await ready.promise}catch(e){await exited.promise;throw e}
  return {route,device,startupMs:Math.round(readyAt-start),finished:exited.promise,
    get usage(){return {...limits}},
    get closed(){return closed},
    infer({at,work,grid,rgb}){
      if(closed||pending)return Promise.reject(error(closed?failed:"busy"))
      if(!Number.isFinite(at)||at<0||!Number.isFinite(work)||work<0||work>40)return Promise.reject(error("invalid"))
      const pixels=policies[route].input==="rgb"
      if(pixels?typeof rgb!=="string"||rgb.length!==6144||!/^[a-zA-Z0-9+/]+$/.test(rgb):
        !Array.isArray(grid)||grid.length!==16||!grid.every(n=>Number.isFinite(n)&&n>=0&&n<=1))return Promise.reject(error("invalid"))
      const opened=Promise.withResolvers();pending=opened
      child.stdin.write(JSON.stringify({id:++seq,at,work,...(pixels?{rgb}:{grid})})+"\n")
      return opened.promise
    },
    reset(){if(!closed)child.stdin.write('{"reset":true}\n')},
    close(){cancel();return exited.promise}
  }
}
