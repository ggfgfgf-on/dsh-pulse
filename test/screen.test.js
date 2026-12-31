import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {Config,mountScreen,parseCombo,screenTools,windows} from "../authoring/screen/host.js"
import {inspectTools} from "../authoring/tool-catalog.js"

function fixture(t,{mode="off",external=false,app,backend}={}){
  const cleanup=[],tools=new Map(),commands=new Map(),sent=[]
  const settings={configure(def){assert.equal(def.auto,false);return ()=>{}}}
  const reg=m=>({get:n=>m.get(n),register(item){assert(!m.has(item.name));m.set(item.name,item);return ()=>m.delete(item.name)}})
  const config=Config({screenMode:mode}),entry={options:{id:"pulse-local-loop"}}
  const state={saved:{screenMode:mode},edits:0}
  const editor={entries(){return app?[{options:{name:app}}]:[]},async edit(target,change){
    assert.equal(target,entry);state.saved=change(state.saved);state.edits++
    config.screenMode[Symbol.for("cosmokit.volatile.write")](state.saved.screenMode)
  }}
  const ctx={fiber:{entry},get:k=>k==="configEditor"?editor:undefined,settings,
    tools:reg(tools),commands:reg(commands),effect:f=>cleanup.push(f()),inject:(_,fn)=>fn(ctx)}
  if(external)tools.set("desktop_screen",external)
  const provider=mountScreen(ctx,config,backend??(async(action,args)=>{
    sent.push([action,args]);return action==="desktop_screen"?"example.png":action==="desktop_status"?"1600x900":"sent"
  }))
  const close=()=>{while(cleanup.length)cleanup.pop()()}
  t.after(close)
  return {tools,commands,provider,config,sent,state,close,
    call:(key,args={})=>tools.get(key).execute(args,{signal:AbortSignal.timeout(4500)}),
    cmd:rawInput=>commands.get("dsh-screen").handler({rawInput,signal:AbortSignal.timeout(4500)})}
}

test("desktop access is off by default and only a user command or Settings changes it",async t=>{
  const f=fixture(t);assert.equal(f.provider,"builtin");assert.equal(Config({}).screenMode.get(),"off")
  assert.equal(f.tools.size,5);assert.equal(f.sent.length,0)
  await assert.rejects(f.call("desktop_screen"),/off/)
  await assert.rejects(f.call("desktop_status",{screenMode:"full"}),/无效/)
  assert.equal((await f.cmd("invalid")).kind,"error");assert.equal(f.state.edits,0)
  assert.equal((await f.cmd("share")).kind,"success");assert.equal(f.state.saved.screenMode,"share")
  assert.equal(await f.call("desktop_screen",{window:"窗口 A"}),"example.png")
  await assert.rejects(f.call("desktop_mouse",{x:103,y:227}),/control/)
  await assert.rejects(f.call("desktop_type",{text:"中文"}),/control/)
  await f.cmd("control");await f.call("desktop_mouse",{x:0,y:99,scroll:-120,click:"left"})
  await f.call("desktop_type",{text:"中文 & literal $()",window:"目标"})
  await assert.rejects(f.call("desktop_key",{combo:"^s"}),/full/)
  await f.cmd("full");await f.call("desktop_key",{combo:"^s"})
  assert.deepEqual(f.sent.at(-1),["desktop_key",{chords:[[17,83]]}])
  assert.equal(Config(f.state.saved).screenMode.get(),"full")
  await f.cmd("off");await assert.rejects(f.call("desktop_key",{combo:"^s"}),/off/)
  const before=f.sent.length;await assert.rejects(f.call("desktop_screen",{window:"  "}),/无效/);assert.equal(f.sent.length,before)
  f.close();assert.equal(f.commands.size+f.tools.size,0)
})

test("the standalone extension retains its tools and mode, including when ordered after Pulse",t=>{
  const provider={name:"desktop_screen"},x=fixture(t,{external:provider})
  assert.equal(x.provider,"external");assert.equal(x.commands.size,0);assert.equal(x.tools.get("desktop_screen"),provider)
  x.close();assert.equal(x.tools.size,1)
  const y=fixture(t,{app:"@deepseek-ai/dsh-mdl-screen"});assert.equal(y.provider,"external");assert.equal(y.tools.size,0)
})

test("closing the extension or lowering the access level cancels outstanding requests",async t=>{
  for(const off of [false,true]){
    const done=Promise.withResolvers(),f=fixture(t,{mode:"full",backend:async()=>done.promise})
    const pending=f.call("desktop_screen");if(off)f.close();else f.config.screenMode[Symbol.for("cosmokit.volatile.write")]("off")
    done.resolve("late.png");await assert.rejects(pending,/abort/i)
  }
})

test("invalid or incomplete combinations never send a prefix",async t=>{
  const f=fixture(t,{mode:"full"})
  assert.deepEqual(parseCombo("%{F4} Alt+Tab ^+s #e {ENTER}"),[[18,115],[18,9],[17,16,83],[91,69],[13]])
  for(const combo of ["^", "{BAD}","#e {garbage}","Ctrl+Ctrl+A","Alt+Wrong","\n"])await assert.rejects(f.call("desktop_key",{combo}))
  assert.equal(f.sent.length,0)
  assert.throws(()=>Config({screenMode:"unsafe"}))
})

test("screen module and client ship together in the same plugin",()=>{
  const pkg=JSON.parse(readFileSync(new URL("../package.json",import.meta.url)))
  assert.equal(pkg.dsh.client.platform,"web");assert.ok(pkg.dsh.client.inject.includes("@deepseek-ai/dsh-client-ui-settings"))
  assert.equal(inspectTools(true).tools.length-inspectTools(false).tools.length,screenTools(()=>{}).length)
  assert(inspectTools(true).ok)
})

test("the packaged Windows helper reads geometry without a screenshot or any input",{skip:process.platform!=="win32"},async()=>{
  const result=await windows("desktop_status",{},AbortSignal.timeout(14000))
  assert.match(result,/^[1-9]\d*x[1-9]\d* /)
})
