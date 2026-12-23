import assert from "node:assert/strict"
import {test} from "node:test"
import {readFileSync} from "node:fs"
import {collectGrid} from "./grid-evidence.js"
import {scoreGrid} from "./grid-score.js"

test("UIA grid reader does not request realization, focus, scrolling or mutations",()=>{
  const code=readFileSync(new URL("../native/GridPreview.cs",import.meta.url),"utf8")
  assert.doesNotMatch(code,/[.](GetItem|Realize|ScrollIntoView|Scroll|SetScrollPercent|SetFocus|Select|SetValue|Invoke|Commit)\s*\((?!kv=>)/)
})

test("unmarked WPF grid: real panel, simulated planner and independent application state",
  {skip:process.platform!=="win32",timeout:50000},async t=>{
    const events=await collectGrid()
    const result=scoreGrid(events)
    assert.deepEqual([result.scenarios,result.previews,result.blocked,result.stopped,result.modelRequests],
      [25,3,21,1,11])
    t.diagnostic(JSON.stringify(result))
    const damaged=(name,edit,expected)=>{
      const copy=structuredClone(events)
      const begin=copy.findIndex(e=>e.kind==="trial" && e.name===name)
      assert.ok(begin>=0)
      const end=copy.findIndex((e,i)=>i>begin && ["trial","complete"].includes(e.kind))
      const sample=copy.slice(begin,end)
      edit(sample,copy)
      assert.throws(()=>scoreGrid(copy),expected,name)
    }
    const obs=(c,p)=>c.find(e=>e.point===p)
    await t.test("wrong column or row and stale preview are rejected",()=>{
      damaged("reply-stable",c=>{obs(c,"read").choices[0].value="wrong"},/wrong row binding/)
      damaged("reply-reverse",c=>{obs(c,"reply").preview="只读候选 · P-20 → Maple"},/wrong preview value/)
      damaged("reply-swap",c=>{obs(c,"reply").stage="identity-preview"},/must pause/)
    })
    await t.test("lost scenario and hidden-duplicate evidence are rejected",()=>{
      damaged("blank",(c,copy)=>copy.splice(copy.indexOf(c[0]),c.length),/wrong scenario coverage/)
      damaged("scroll",c=>{for(const e of c)if(e.realized && e.rows.length===12)e.realized.push(11)},/outside realized/)
    })
    await t.test("inputs, scrolling, data exposure and enablement of approval are rejected",()=>{
      damaged("scroll",c=>c.at(-1).moves++,/input or scroll/)
      damaged("reply-stable",c=>c.at(-1).inputs++,/input or scroll/)
      damaged("reply-stable",c=>{c.find(e=>e.kind==="payload").payload.value="Cedar"},/unexpected model data/)
      damaged("reply-unsafe",c=>{obs(c,"reply").approval=true},/approval or attachment/)
    })
  })
