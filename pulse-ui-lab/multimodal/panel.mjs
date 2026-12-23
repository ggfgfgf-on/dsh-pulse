import {spawn} from "node:child_process"
import {createInterface} from "node:readline"
import {join} from "node:path"
import {readdir} from "node:fs/promises"
import {fileURLToPath} from "node:url"
import {compile,sourceFile,now} from "../../dsh-pulse/authoring/sense/native.js"
import {PanelBus,duplexClock} from "../../dsh-pulse/authoring/sense/live.js"
import {clockLink} from "../../dsh-pulse/servo.js"

export async function panelBinary(dir){
  const net=join(process.env.SystemRoot,"Microsoft.NET"),fx=join(net,"Framework64/v4.0.30319")
  const speech=join(net,"assembly/GAC_MSIL/System.Speech")
  const dll=join(speech,(await readdir(speech)).find(x=>x.startsWith("v4.0_4.")),"System.Speech.dll")
  return compile(dir,"Probe",[...(["Servo","WarmRead","Vision","Window","RecordPreview","GridPreview","Studio"]
      .map(s=>sourceFile("../../native/"+s+".cs"))),sourceFile("../../test/WindowCheck.cs"),fileURLToPath(new URL("Probe.cs",import.meta.url))],
    [dll,...["UIAutomationClient","UIAutomationTypes","WindowsBase"].map(n=>join(fx,"WPF",n+".dll")),
      "System.Web.Extensions.dll","System.Windows.Forms.dll","System.Drawing.dll"])
}

export async function panel(exe,actor,policy="duplex"){
  const child=spawn(exe,[String(actor.pid),actor.birth,actor.hwnd],{windowsHide:true,timeout:80000})
  const ready=Promise.withResolvers(),closed=Promise.withResolvers()
  const lines=createInterface({input:child.stdout}),bus=new PanelBus()
  const send=m=>{if(child.stdin.writable)child.stdin.write(JSON.stringify(m)+"\n")}
  const clock=policy==="fixed80"?clockLink("fixed80",null,send):duplexClock(send),stats={frames:0,labels:0,maxTransit:0}
  child.stderr.resume();child.stdin.on("error",()=>{});child.on("error",ready.reject)
  child.once("close",code=>{closed.resolve();ready.reject(Error("Panel exited: "+code));lines.close();bus.invalidate()})
  lines.on("line",line=>{
    const m=JSON.parse(line)
    if(m.kind==="observe"){
      stats.frames++;stats.maxTransit=Math.max(stats.maxTransit,now()-m.sent)
      if(bus.binding?.pid===actor.pid)ready.resolve()
    }
    if(m.kind==="sample-labels")stats.labels++
    bus.event(m);clock.receive(m)
  })
  const deadline=setTimeout(()=>ready.reject(Error("No preview")),4500)
  try {await ready.promise} catch(e){child.kill();await closed.promise;throw e}finally{clearTimeout(deadline)}
  return {bus,clock,duplex:policy==="duplex",cadence:policy,app:{send},stats,life:new AbortController(),
    async close(){bus.invalidate();child.stdin.end();const timer=setTimeout(()=>child.kill(),2000);await closed.promise;clearTimeout(timer)}}
}
