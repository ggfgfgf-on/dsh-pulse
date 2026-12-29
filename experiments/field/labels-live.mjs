// Only an empty, private Edge context with our generated DOM. No profile, server or destination URL.
import {createRequire} from "node:module"
import {writeFile,mkdir} from "node:fs/promises"
import assert from "node:assert/strict"
import {Senses} from "../../authoring/sense/hub.js"
import {Observations} from "../../authoring/streams.js"
const require=createRequire(import.meta.url)
const lib=process.env.PULSE_BENCH_PLAYWRIGHT||"playwright-core"
const {chromium}=require(lib),version=require(lib+"/package.json").version
const browser=await chromium.launch({channel:"msedge",headless:true})
const ctx=await browser.newContext({viewport:{width:1024,height:720},offline:true})
const page=await ctx.newPage(),agent={id:"generated"},root="fixture"
const feeds=new Observations()
// Fixed label sets on generated controls only. The two observations never write or click.
const cases=[
  ["nested-zh","核对","<span>核<strong>对</strong></span>"],
  ["ja-svg","確認",'<span><svg width="28" height="28"><title>確認</title><circle cx="12" cy="12" r="10"/></svg></span>'],
  ["ko-icon","확인",'<span><svg width="32" height="32" aria-label="확인"><rect width="24" height="24"/></svg></span>'],
  ["ar-rtl","مراجعة",'<b dir="rtl">مراجعة</b>'],
  ["fr-nfc","Réviser","<span>RÉVISER</span>"],
  ["full-width","check now","<span>ＣＨＥＣＫ</span>　<strong>Ｎｏｗ</strong>"],
  ["img-alt","Validar",'<span><img alt="Validar" width="80" height="34"></span>'],
  ["emoji","保存 💾","<span>保存 💾</span>"],
  ["hidden-sibling","Prüfen",'<b>Prüfen</b><span hidden>FILTER_ME</span><span style="opacity:0">FILTER_ME</span>'],
  ["private-sibling","Vérifier",'<b>Vérifier</b><span data-pulse-private>FILTER_ME</span>'],
  ["moved","ตรวจสอบ","<span>ตรวจสอบ</span>"],
  ["duplicate","核对","核对","ambiguous"],
  ["duplicate-pinned","Review","Ｒｅｖｉｅｗ","ambiguous"],
  ["private","核对",'<span data-pulse-private>FILTER_ME</span>',"missing"],
  ["hidden","核对",'<span aria-hidden="true">FILTER_ME</span>',"missing"],
  ["hidden-icon","核对",'<span style="display:none"><svg aria-label="FILTER_ME"></svg></span>',"missing"],
  ["private-title","核对",'<svg width="25" height="25"><title data-pulse-private>FILTER_ME</title></svg>',"missing"],
  ["editable","核对",'<span contenteditable>FILTER_ME</span>',"missing"],
  ["input","核对",'<input value="FILTER_ME" aria-label="FILTER_ME">',"missing"],
  ["external-id","核对","核对","missing"],
  ["conflicting-icons","核对",'<svg width="24" height="24" aria-label="核对"></svg><svg width="24" height="24" aria-label="撤销"></svg>',"missing"],
  ["partial-left","核对","核对","missing"],
  ["partial-top","核对","核对","missing"],
  ["covered-later","核对","核对","missing"],
  ["offscreen","核对","核对","missing"],
  ["no-key","核对","核对","unstable"],
  ["no-instance","核对","核对","unstable"],
  ["new-key","核对","核对","replaced"],
  ["replaced","核对","核对","replaced"],
  ["busy","核对","核对","state"],
  ["disabled-parent","核对","核对","state"],
  ["truncated","核对","核对","incomplete"],
  ["renamed","核对","核对","missing"],
  ["revision","核对","核对","changing-snapshot"]
]
const example=(run,layout)=>({run,layout,action:"review",prior:{role:"button",key:"sample",instance:"x",revision:1,state:"visible"},
  after:{role:"button",key:"sample",instance:"x",revision:2,state:"checked"},ticket:run,observer:"example",outcome:"applied"})
const input={goal:"checked",training:[example("x1","list"),example("x2","table")],holdout:[example("h3","card")]}
let which,reads,textAllowed
async function draw(second){
  await page.evaluate(({name,body,second})=>{
    const desk=document.getElementById("desk");desk.replaceChildren()
    desk.removeAttribute("aria-disabled");desk.removeAttribute("aria-busy")
    const el=document.createElement("button")
    el.style="height:80px;width:240px;position:absolute;left:260px;top:120px"
    el.innerHTML=body;desk.append(el)
    if(name!=="no-key")el.dataset.pulseId=name==="new-key"&&second?"other":"review"
    if(name!=="no-instance")el.dataset.pulseInstance=name==="replaced"&&second?"v2":"v1"
    if(name==="moved"&&second)el.style.left="570px"
    if(name==="renamed"&&second)el.textContent="撤销"
    if(name==="offscreen")el.style.left="-15px"
    if(name==="external-id")el.setAttribute("aria-labelledby","private")
    if(name==="busy"){desk.setAttribute("aria-busy","true");el.dataset.pulseState="visible"}
    if(name==="disabled-parent")desk.setAttribute("aria-disabled","true")
    if(name.startsWith("duplicate")){
      const twin=el.cloneNode(true);twin.dataset.pulseId="twin";twin.dataset.pulseInstance="v2";twin.style.left="580px"
      if(name==="duplicate-pinned")twin.textContent="review";desk.append(twin)
    }
    if(name.startsWith("partial-")||(name==="covered-later"&&second)){
      const cover=document.createElement("div")
      cover.style="position:absolute;left:260px;top:120px;background:white;"+(name==="partial-top"?"width:240px;height:20px":"width:48px;height:80px")
      desk.append(cover)
      if(!el.contains(document.elementFromPoint(380,160)))throw Error("center must remain visible")
    }
    if(name==="truncated")for(let i=0;i<34;i++){
      const b=document.createElement("button");b.textContent="more";desk.append(b)
    }
    document.documentElement.dataset.pulseRevision=second&&name==="revision"?"3":"2"
  },{name:which[0],body:which[2],second})
}
const host={workspaceFiles:{scopeOf:async()=>({sessionId:agent.id,workspaceRoot:root})},tools:{get:()=>true,async execute({calls}){
  assert.equal(calls.length,1);assert.equal(calls[0].name,"browser_evaluate")
  const {script}=JSON.parse(calls[0].arguments)
  if(reads>0)await draw(reads===2)
  const result=await page.evaluate(script);reads++
  assert.doesNotMatch(JSON.stringify(result),/FILTER_ME/)
  if(!textAllowed)for(const item of result.items??[])assert.ok(!Object.hasOwn(item,"label"))
  return {results:[{result:{value:{result}}}]}
}}}
const senses=new Senses(feeds,host)
async function grant(withText){
  reads=0;textAllowed=withText;const stop=AbortSignal.timeout(2800)
  await senses.command(withText?"listen dom text":"listen dom",null,agent,root,stop)
  const source=feeds.list(agent,root)[0].source;assert.equal(reads,1)
  return {source,stop}
}
try{
  await page.setContent('<main id="desk"></main><span hidden data-pulse-private id="private">FILTER_ME</span>')
  which=cases[0];const plain=await grant(false)
  const record=await senses.invoke({action:"sample",mode:"once",durationMs:250,source:plain.source},agent,root,plain.stop)
  assert.equal(record.values.text,undefined);assert.equal(record.values.structure.items.length,1)
  const rows=[]
  for(const scenario of cases){
    which=scenario;const [name,label,,wanted="candidate"]=which
    const {source,stop}=await grant(true),target={role:"button",label}
    if(name==="duplicate-pinned")Object.assign(target,{key:"review",instance:"v1"})
    const r=await senses.invoke({action:"planLive",source,target,input},agent,root,stop)
    const actual=r.status==="candidate"?r.status:r.reason
    assert.equal(actual,wanted,name);assert.equal(r.authorized,false);assert.equal(r.verified,false)
    assert.equal(r.requiresFreshReview,true);assert.equal(feeds.list(agent,root).length,0)
    assert.equal(r.steps.length,wanted==="candidate"?1:0);assert.ok(!Object.hasOwn(r,"box"))
    if(wanted==="candidate"){assert.equal(reads,3);assert.equal(r.steps[0].action,"review")}
    rows.push({name,wanted,actual,reads:reads-1,authorized:r.authorized})
  }
  const summary={scenarios:rows.length,candidates:rows.filter(x=>x.actual==="candidate").length,reads:rows.reduce((a,x)=>a+x.reads,0),
    mismatches:rows.filter(x=>x.wanted!==x.actual).length,privateTextReturned:false,structureOnlyLabelReturned:false,actions:0}
  const report={browser:browser.version(),playwright:version,mode:"offline generated controls, pulse_sense planLive",summary,rows}
  console.log(JSON.stringify(summary))
  if(process.argv.includes("--record")){
    const dir=new URL("../../results/field-63/",import.meta.url);await mkdir(dir,{recursive:true})
    await writeFile(new URL("labels-live.json",dir),JSON.stringify(report,null,2)+"\n",{flag:"wx"})
  }
}finally{feeds.close();await senses.close();await ctx.close();await browser.close()}
