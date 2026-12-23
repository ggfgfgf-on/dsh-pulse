import {spawn} from "node:child_process"
import {createInterface} from "node:readline"
import {fileURLToPath} from "node:url"
import {Native,compile,sourceFile,buildDir} from "../../dsh-pulse/authoring/sense/native.js"
import {rm} from "node:fs/promises"

export async function fixtures(run){
  const native=new Native(),dir=await buildDir(),actors=[]
  try {
    const exe=await compile(dir,"TestTone",[sourceFile("Wasapi.cs"),fileURLToPath(new URL("TestTone.cs",import.meta.url))],["System.Windows.Forms.dll","System.Drawing.dll"])
    const capture=await native.build()
    for(let i=0;i<2;i++){
      const child=spawn(exe,[],{windowsHide:true,timeout:83000})
      const closed=Promise.withResolvers(),ready=Promise.withResolvers()
      const lines=createInterface({input:child.stdout})
      const actor={pid:child.pid,write:hz=>child.stdin.write(hz+"\n"),stop:()=>{child.stdin.end("-1\n");return closed.promise}}
      actors.push(actor)
      child.on("error",ready.reject);child.stderr.resume();child.stdin.on("error",()=>{})
      child.on("close",code=>{lines.close();closed.resolve();ready.reject(Error("Audio fixture stopped: "+code))})
      const hwnd=Promise.withResolvers()
      lines.once("line",s=>{ready.resolve(s);lines.once("line",hwnd.resolve)})
      actor.write(0)
      actor.birth=await ready.promise
      actor.hwnd=await Promise.race([hwnd.promise,closed.promise])
      if(!actor.hwnd)throw Error("Native test window not available")
    }
    return await run(capture,actors,native,dir)
  }finally{
    await Promise.all(actors.map(a=>a.stop()));await native.close()
    await rm(dir,{recursive:true,force:true,maxRetries:4})
  }
}
