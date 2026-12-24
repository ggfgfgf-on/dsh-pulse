import test from "node:test"
import assert from "node:assert/strict"
import {FlowReview} from "../authoring/flow.js"

function sample(){
  let now=20,sequence=0
  const view=(instance,a,b)=>({binding:{instance,version:"v1",context:"fixture"},revision:4,
    rows:[{key:"A",instance:"a1",value:a},{key:"B",instance:"b1",value:b}]})
  const tables={left:view("before","1","2"),right:view("live","1","3"),target:view("report","X","2")}
  const task={scope:"local",owner:7,operation:"op1"}
  const intent={...task,binding:tables.target.binding,key:"B",instance:"b1",revision:4,step:1,attempt:1,before:"2",wanted:"3"}
  const state={tables,intent,advance:n=>{now+=n},approved:0}
  state.frame=()=>({visible:true,complete:true,at:now,sequence:++sequence,table:structuredClone(tables.right)})
  state.ask=()=>true
  state.turn=new FlowReview({...task,tables,now:()=>now,read:()=>state.frame(),
    approve:(...args)=>{state.approved++;return state.ask(...args)}})
  state.review=()=>state.turn.review(intent,{signal:AbortSignal.timeout(1500)})
  return state
}

test("review finds a row after reordering and consumes the exact step only once",async()=>{
  const s=sample();s.ask=()=>{s.tables.right.rows.reverse();return true}
  assert.equal(await s.review(),true);assert.equal(await s.review(),false)
  assert.equal(s.approved,1);assert.equal(s.turn.reason,"intent-changed")
})
test("reject replacement, duplicate or unrelated drift while awaiting confirmation",async()=>{
  for(const corrupt of [t=>t.rows[1].instance="b2",t=>t.rows.push({...t.rows[0]}),t=>t.revision++,
    t=>t.rows[0].value="changed",t=>t.binding.context="other"]){
    const s=sample();s.ask=()=>{corrupt(s.tables.right);return true}
    assert.equal(await s.review(),false);assert.ok(s.turn.signal.aborted)
  }
})
test("a spoken yes cannot approve; explicit stop and a correction win over a late click",async()=>{
  for(const [text,reason] of [["停止！","stopped"],["改成另一份表","replan"],["不确定","ambiguous"]]){
    const s=sample(),click=Promise.withResolvers(),shown=Promise.withResolvers()
    s.ask=()=>{shown.resolve();return click.promise};const job=s.review();await shown.promise
    assert.equal(s.turn.transcript({sequence:1,text:"确认",final:true,at:20}),"observed")
    assert.equal(s.turn.transcript({sequence:2,text,final:true,at:20}),false)
    assert.equal(await job,false);click.resolve(true);assert.equal(await s.review(),false)
    assert.equal(s.turn.reason,reason);assert.equal(s.approved,1)
  }
})
test("stale or invisible samples, late voice and expired reviews never authorize a step",async()=>{
  for(const mutate of [s=>s.turn.observe({...s.frame(),visible:false}),s=>s.turn.observe({...s.frame(),complete:false}),
    s=>{const f=s.frame();s.advance(350);s.turn.observe(f)},s=>{const f=s.frame();s.turn.observe(f);s.turn.observe(f)},
    s=>s.turn.transcript({sequence:1,text:"确认",at:2000,final:true}),s=>s.advance(15000),s=>s.advance(-1)]){
    const s=sample();s.ask=()=>{mutate(s);return true};assert.equal(await s.review(),false)
  }
})
test("modified owner, operation, content, attempt or destination never reaches reviewer",async()=>{
  for(const change of [{owner:8},{scope:"else"},{operation:"dup"},{step:2},{attempt:2},{before:"3"},
    {wanted:"X"},{revision:5},{instance:"r"},{binding:{instance:"other",version:"v1",context:"fixture"}}]){
    const s=sample();Object.assign(s.intent,change);assert.equal(await s.review(),false);assert.equal(s.approved,0)
  }
})
test("two overlapping prompts revoke both and hide adapter errors",async()=>{
  const s=sample(),shown=Promise.withResolvers();s.ask=()=>{shown.resolve();return new Promise(()=>{})}
  const a=s.review();await shown.promise;assert.equal(await s.review(),false);assert.equal(await a,false)
  assert.equal(s.turn.reason,"overlap")
  const b=sample();b.ask=()=>{throw Error("private marker")};assert.equal(await b.review(),false)
  assert.equal(b.turn.reason,"interrupted")
})
test("an approval cannot cover a changed intent or a stale original binding",async()=>{
  const s=sample();s.ask=()=>{s.intent.wanted="different";return true}
  assert.equal(await s.review(),false);assert.equal(s.turn.reason,"intent-changed")
})
