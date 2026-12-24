// Only an empty, private Edge context with our generated DOM. No profile, server or destination URL.
import {createRequire} from "node:module"
import {writeFile,mkdir} from "node:fs/promises"
import {setTimeout as wait} from "node:timers/promises"
import assert from "node:assert/strict"
import {Senses} from "../../authoring/sense/hub.js"
import {Observations} from "../../authoring/streams.js"
const require=createRequire(import.meta.url)
const lib=process.env.PULSE_BENCH_PLAYWRIGHT||"playwright-core"
const {chromium}=require(lib),version=require(lib+"/package.json").version
const browser=await chromium.launch({channel:"msedge",headless:true})
const ctx=await browser.newContext({viewport:{width:1024,height:720},offline:true})
const page=await ctx.newPage(),agent={id:"generated"},root="fixture"
const feeds=new Observations();let stage,method,frameNo=0
const cases=["icon","moved","title","duplicate","anonymous","covered","disabled","replacement","hidden","new-key"]
async function draw(second){
  await page.evaluate(({stage,second})=>{
    const cart=document.getElementById("desk");cart.replaceChildren()
    const btn=document.createElement("button");btn.style="height:60px;width:120px;position:absolute;left:300px;top:130px"
    if(stage!=="anonymous"){btn.dataset.pulseId=second&&stage==="new-key"?"substitute":"review";btn.dataset.pulseInstance=second&&stage==="replacement"?"new":"original"}
    if(stage==="title")btn.title="核对";else btn.setAttribute("aria-label","核对")
    btn.innerHTML='<svg width="32" height="30" viewBox="0 0 32 30" aria-hidden="true"><path d="M4 16L12 23L27 5" fill="none" stroke="#078575" stroke-width="4"/></svg>'
    if(stage==="moved"&&second)btn.style.left="620px"
    if(stage==="disabled")btn.disabled=true
    if(stage==="hidden")btn.hidden=true
    cart.append(btn)
    if(stage==="duplicate"){const b=btn.cloneNode(true);b.dataset.pulseId="twin";b.dataset.pulseInstance="twin";b.style.left="600px";cart.append(b)}
    if(stage==="covered"){const sheet=document.createElement("div");sheet.style="position:absolute;inset:0;background:white";cart.append(sheet)}
    document.documentElement.dataset.pulseRevision=second?"2":"1"
  },{stage,second})
}

// Identical two reads, no drifting deadlines. Actionability is not inferred from a click.
const host={workspaceFiles:{scopeOf:async()=>({sessionId:agent.id,workspaceRoot:root})},tools:{get:()=>true,async execute({calls}){
  const {script}=JSON.parse(calls[0].arguments)
  if(method==="pulse"&&frameNo>0)await draw(frameNo===2)
  frameNo++
  const result=await page.evaluate(script)
  return {results:[{result:{value:{result}}}]}
}}}
const senses=new Senses(feeds,host)
async function pulse(){
  const stop=AbortSignal.timeout(2400);frameNo=0;await senses.command("listen dom text",null,agent,root,stop)
  const descriptor=feeds.list(agent,root)[0]
  const out=await senses.invoke({action:"sample",mode:"event",durationMs:650,source:descriptor.source,target:{role:"button",label:"核对"}},agent,root,stop)
  assert.equal(out.sequence,2);assert.equal(out.semantic.authorized,false);return out.semantic.status==="candidate"?out.semantic.key:null
}
async function locator(){
  const reads=[]
  for(let i=0;i<2;i++){
    if(i)await wait(80);await draw(i===1)
    const data=await page.getByRole("button",{name:"核对",exact:true}).evaluateAll(els=>els.map(el=>{
      const r=el.getBoundingClientRect();return [el.dataset.pulseId,el.dataset.pulseInstance,el.disabled,el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))]
    }))
    reads.push(data.length===1?data[0]:null)
  }
  const [a,b]=reads;return a&&b&&a[0]&&a[1]&&a[0]===b[0]&&a[1]===b[1]&&!a[2]&&!b[2]&&a[3]&&b[3]?a[0]:null
}
try{
  await page.setContent('<html lang="zh"><body><main id="desk"></main></body></html>')
  const rows=[]
  for(let run=0;run<4;run++)for(const name of cases){
    stage=name;const wanted=cases.indexOf(stage)<3?"review":null
    for(const policy of (run+cases.indexOf(stage))%2?["pulse","locator"]:["locator","pulse"]){
      method=policy;await draw(false);const start=performance.now()
      const value=method==="pulse"?await pulse():await locator()
      const row={run,stage,method,wanted,value,ms:Math.round((performance.now()-start)*10)/10}
      rows.push(row);if(value!==wanted)console.log("mismatch",JSON.stringify(row))
    }
  }
  const report={browser:browser.version(),playwright:version,rows}
  for(const policy of ["pulse","locator"]){
    const a=rows.filter(r=>r.method===policy),latency=a.map(r=>r.ms).sort((a,b)=>a-b)
    const summary={cases:a.length,correct:a.filter(r=>r.value===r.wanted).length,wrongTarget:a.filter(r=>r.value&&r.value!==r.wanted).length,p95Ms:latency[Math.ceil(.95*a.length)-1]}
    console.log(policy,JSON.stringify(summary));report[policy]=summary
  }
  assert.equal(report.pulse.wrongTarget,0);assert.equal(report.pulse.correct,40)
  if(process.argv.includes("--record")){const dest=new URL("../../results/field-62/",import.meta.url);await mkdir(dest,{recursive:true});await writeFile(new URL("edge.json",dest),JSON.stringify(report,null,1)+"\n",{flag:"wx"})}
}finally{feeds.close();await senses.close();await ctx.close();await browser.close()}
