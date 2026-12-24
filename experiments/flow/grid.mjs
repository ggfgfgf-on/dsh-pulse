// Launch a fresh browser on our bundled offline page. No user profile, target URL or CDP port is accepted.
import {spawn} from "node:child_process"
import {once} from "node:events"
import {mkdtemp,rm} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join} from "node:path"
import assert from "node:assert/strict"
import {setTimeout as delay} from "node:timers/promises"

const page=new URL("./queue.html",import.meta.url)
const browserPath=join(process.env["ProgramFiles(x86)"],"Microsoft","Edge","Application","msedge.exe")
function client(ws){
  let call=0
  const jobs=new Map()
  ws.onmessage=({data})=>{
    const {id,result,error}=JSON.parse(data),pair=jobs.get(id)
    if(pair){jobs.delete(id);error?pair.reject(Error("Fixture command refused")):pair.resolve(result)}
  }
  ws.onclose=()=>{for(const pair of jobs.values())pair.reject(Error("Fixture closed"));jobs.clear()}
  return async(method,params={},sessionId)=>{
    const id=++call,pair=Promise.withResolvers();jobs.set(id,pair)
    const timer=setTimeout(()=>pair.reject(Error("Fixture response expired")),5000)
    try{ws.send(JSON.stringify({id,method,params,sessionId}));return await pair.promise}
    finally{clearTimeout(timer);jobs.delete(id)}
  }
}

function inPage(action){
  const grid=document.getElementById("grid"),rows=grid.tBodies[0].rows
  if(action==="reorder"||action==="correct")document.getElementById(action).click()
  if(action==="replace")rows[1].dataset.instance="replacement"
  if(action==="duplicate")rows[1].after(rows[1].cloneNode(true))
  if(action==="hide")rows[1].hidden=true
  if(action==="restore")refresh()
  const visible=Array.from(rows).every(row=>{
    const r=row.getBoundingClientRect(),s=getComputedStyle(row)
    return r.height>0&&r.width>0&&s.visibility==="visible"&&+s.opacity===1&&r.left>=0&&r.top>=0&&
      r.right<=innerWidth&&r.bottom<=innerHeight&&row.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
  })
  return {visible,complete:rows.length===6&&Array.from(rows).every(row=>row.cells.length===3&&row.cells[0].textContent===row.dataset.id),
    table:{binding:{instance:grid.dataset.source,version:grid.dataset.version,context:"local"},revision:Number(grid.dataset.revision),
      rows:Array.from(rows,row=>({key:row.dataset.id,instance:row.dataset.instance,value:row.cells[2].textContent}))}}
}

export async function withGrid(run){
  const profile=await mkdtemp(join(tmpdir(),"pulse-grid-"))
  const edge=spawn(browserPath,["--headless=new","--no-first-run","--no-default-browser-check","--disable-sync",
    "--disable-background-networking","--disable-extensions","--disable-translate","--window-size=1150,840",
    "--user-data-dir="+profile,"--remote-debugging-address=127.0.0.1","--remote-debugging-port=0",page.href],
    {windowsHide:true,stdio:["ignore","ignore","pipe"]})
  const closed=once(edge,"exit").catch(()=>[1])
  let socket,send
  try{
    const opened=Promise.withResolvers();let text=""
    edge.stderr.setEncoding("utf8").on("data",s=>{
      text=(text+s).slice(-4000)
      const url=text.match(/DevTools listening on (ws:[/][/]127[.]0[.]0[.]1:[0-9]+[/]devtools[/]browser[/][a-f0-9-]{36})/i)?.[1]
      if(url)opened.resolve(url)
    })
    const stop=AbortSignal.timeout(12000)
    stop.addEventListener("abort",()=>opened.reject(Error("Isolated Edge did not start")),{once:true})
    closed.then(()=>opened.reject(Error("Browser exited before opening")))
    socket=new WebSocket(await opened.promise);await once(socket,"open",{signal:stop});send=client(socket)
    let target
    while(!target){
      stop.throwIfAborted()
      target=(await send("Target.getTargets")).targetInfos.find(t=>t.type==="page"&&t.url===page.href)
      if(!target)await delay(70)
    }
    const {sessionId}=await send("Target.attachToTarget",{targetId:target.targetId,flatten:true})
    const evaluate=async expression=>{
      const reply=await send("Runtime.evaluate",{expression,returnByValue:true},sessionId)
      assert.ok(!reply.exceptionDetails,"Cannot sample bundled queue")
      return reply.result.value
    }
    while(!await evaluate("document.readyState==='complete'")){stop.throwIfAborted();await delay(45)}
    let sequence=0
    const read=async(action="read")=>{
      assert.ok(["read","reorder","correct","duplicate","replace","hide","restore"].includes(action))
      const at=performance.now(),seq=++sequence
      const expression="location.href==="+JSON.stringify(page.href)+" && ("+inPage.toString()+")("+JSON.stringify(action)+")"
      const current=await evaluate(expression);assert.ok(current?.table,"Fixture origin changed")
      return {...current,at,sequence:seq}
    }
    return await run(read)
  }finally{
    if(send)await send("Browser.close").catch(()=>{})
    socket?.close()
    if(edge.exitCode===null&&edge.signalCode===null){
      const exited=await Promise.race([closed,delay(3000,null,{ref:false})])
      if(!exited){edge.kill();await closed}
    }
    await rm(profile,{recursive:true,force:true,maxRetries:6,retryDelay:250})
  }
}
