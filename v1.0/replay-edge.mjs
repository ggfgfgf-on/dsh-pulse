// Pulse Research v1.0 | optional local lab, separate from the offline verifier.
import assert from "node:assert/strict"
import {readFileSync,realpathSync} from "node:fs"
import {join} from "node:path"
import {pathToFileURL} from "node:url"
import {setTimeout as wait} from "node:timers/promises"

if (process.argv.length !== 3) throw Error("Usage: node replay-edge.mjs PATH_TO_0.3.4_PACKAGE")
const root = realpathSync(process.argv[2])
const manifest = JSON.parse(readFileSync(join(root,"package.json"),"utf8"))
assert.equal(manifest.name,"dsh-pulse"); assert.equal(manifest.version,"0.3.4")
const sdk = await import(pathToFileURL(join(root,"authoring","sdk.js")).href)
const signal = AbortSignal.timeout(45000)
const viewport = {width:420,height:260}
const env = await sdk.launchEdge({signal,viewport,headless:true})
const data = []
try {
  for (const mode of ["dispatch","receiver","executor"]) for (const latency of [0,155,245]) {
    const page = await env.page.context().newPage(), runner = sdk.browserRunner()
    let source
    try {
      await page.setContent("<button style=width:380px;height:230px>Pulse local fixture</button>")
      let notify
      await page.exposeFunction("pulseReceive", (phase,atMs) => notify?.(phase,atMs))
      await page.evaluate(() => {
        globalThis.received=[]
        for (const kind of ["pointerdown","pointerup","click"]) addEventListener(kind, event => {
          if (!event.isTrusted) return
          const t=performance.now(); received.push([kind,t])
          if (kind !== "click") pulseReceive(kind === "pointerdown" ? "down" : "up",t)
        })
      })
      const down=page.mouse.down.bind(page.mouse), up=page.mouse.up.bind(page.mouse)
      let wire=Promise.resolve()
      page.mouse.down=() => wire=wire.then(async()=>{if(latency)await wait(latency);await down()})
      page.mouse.up=() => wire=wire.then(up)
      const observer={toleranceMs:35,observe({key,signal},emit){
        notify=(phase,atMs)=>emit({key,phase,atMs})
        signal.addEventListener("abort",()=>{notify=undefined},{once:true})
      }}
      const executor={toleranceMs:45,async execute({key,hold,signal,startBy,finishBy}){
        await wait(latency)
        if(signal.aborted||performance.now()>=startBy||performance.now()+hold>=finishBy)return {key,sent:false}
        await down()
        try{ await wait(hold,undefined,{signal}) }finally{ await up() }
        const [pressedAtMs,releasedAtMs]=await page.evaluate(()=>received.slice(0,2).map(v=>v[1]))
        return {key,pressedAtMs,releasedAtMs,released:true}
      }}
      source=sdk.pageSource(page,{signal,clip:{x:0,y:0,...viewport},limit:1,gestures:["tap"],fastPng:true,
        holdTiming:mode==="executor"?executor:mode==="receiver"?observer:undefined,
        check:()=>page.url()==="about:blank",
        approve:p=>p.limit===1&&p.stages[0].effects[0].hold===200&&p.holdTiming.level===mode})
      const r=await runner.runJS({source,signal,name:"local timing",requireHoldTiming:mode!=="dispatch",
        limit:1,ms:1700,tick:16,maxAgeMs:250,effects:[{action:"tap",region:[0,0,1000,1000],hold:200}],
        step:async({previous})=>previous ? (await page.evaluate(()=>received.some(v=>v[0]==="click"))?{ack:true,done:true}:null) : {action:"tap",x:106,y:77,hold:200}})
      const events=await page.evaluate(()=>received.map(([name,t])=>[name,Math.round(t-received[0][1])]))
      const row={mode,delayMs:latency,requestedMs:200,events,reason:r.reason,attempted:r.attempted,seen:r.seen,
        pending:r.pending,timing:r.tail[0]?.delivery?.timing,businessConfirmed:r.businessConfirmed}
      data.push(row);console.log(JSON.stringify(row))
    } finally { source?.close(); await runner.close(); await page.close() }
  }
} finally { await env.close() }
// Do not assert machine-specific timings. Reject an unsupported success claim.
for (const row of data) {
  assert.equal(row.businessConfirmed,false); assert.ok(row.attempted<=1)
  if (row.reason==="complete" && row.mode!=="dispatch") {
    assert.equal(row.timing.status,"verified")
    assert.deepEqual(row.events.map(v=>v[0]),["pointerdown","pointerup","click"])
    assert.ok(Math.abs(row.events[1][1]-row.timing.actualMs)<2)
  }
  if(row.reason==="not-sent")assert.equal(row.events.length,0)
}
if (!data.some(r=>r.timing?.status==="verified")) throw Error("No receiver timing evidence")
