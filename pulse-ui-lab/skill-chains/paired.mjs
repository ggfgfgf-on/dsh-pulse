import {hostAt,withTemp,adopt,action,twoSkills,steps,target,stage} from "./support.mjs"
import assert from "node:assert/strict"
import {readFile,writeFile} from "node:fs/promises"

// Oracle: only the first three scenarios have the requested complete sequence.
const types=["normal","reordered","delayed","replaced","duplicate","wrong-first","wrong-source","regression","truncated","late","unresolved","refused"]
function frames(type,n){
  const one=stage("loading",1),two=stage("ready",2),item={...target,key:"neighbor",state:"ready",instance:"different"}
  const a=one.observation.values.structure,b=two.observation.values.structure
  const f=[one,two];two.atMs=40+n*2
  if(type==="reordered"){a.items.push(item);b.items.unshift(item)}
  if(type==="delayed"){f.splice(1,0,stage("pending",2));two.atMs=135+n*4;b.revision=3}
  if(type==="replaced")b.items[0].instance="substitute"
  if(type==="duplicate")b.items.push({...b.items[0]})
  if(type==="wrong-first")a.items[0].state="closed"
  if(type==="wrong-source")b.sourceId="other"
  if(type==="regression")b.revision=0
  if(type==="truncated")b.truncated=true
  if(type==="late")two.readyMs=610
  if(type==="unresolved"){b.items[0].state="pending";f.push(stage("pending",3),stage("pending",4))}
  if(type==="refused")b.items[0].state="refused"
  return f
}
async function separate(host,models,frames){
  let calls=0,guard=0,prior=-1,which=0,due=0,seq=0,memory={previous:null}
  for(const frame of frames){
    if(frame.atMs<due)continue
    const at=frame.readyMs??frame.atMs;if(at>=600||guard++===4)break
    const s=frame.observation.values.structure,found=s.items.filter(x=>x.key===target.key)
    if(s.sourceId!==frames[0].observation.values.structure.sourceId || s.version!=="v1" || s.truncated ||
       s.revision<prior || found.length!==1||found[0].instance!==target.instance||found[0].role!==target.role)break
    prior=s.revision;calls++
    const result=await host.call(action(models[which],"run",{input:{observation:{...found[0],revision:prior},memory,
      meta:{step:which+1,seq:++seq,elapsedMs:at,checksLeft:4-guard,remainingMs:600-at}}}))
    if(result.value.status==="again"){memory=result.value.memory;due=at+result.value.afterMs;continue}
    if(result.value.status!=="done"||result.value.value!==steps[which].expect||found[0].state!==steps[which].expect)break
    memory={previous:found[0].state};seq=0;due=at+20
    if(++which===2)return {pass:true,calls}
  }
  return {pass:false,calls}
}
const out={types,perGroup:10,attempts:0,fullReads:0,terminalOnly:{correct:0,wrong:0},separate:{correct:0,wrong:0,calls:0},
  chain:{correct:0,wrong:0,calls:0,handoffs:0,checks:0,reasons:{}},pairs:[]}
await withTemp(async dir=>{
  const host=await hostAt(dir)
  try{
    const models=await twoSkills(host),scene="b".repeat(64)
    const chain=await adopt(host.chain,{action:"draft",id:"visit",base:"new",steps,description:"follow a stable id",scene})
    for(let n=0;n<out.perGroup;n++)for(const type of types){
      const good=types.indexOf(type)<3
      const source=frames(type,n),end=source.at(-1)
      const terminal=(end.readyMs??end.atMs)<600 && end.observation.values.structure.items.some(x=>x.key===target.key&&x.state==="ready")
      const split=await separate(host,models,source)
      const result=await host.chain(action(chain,"review",{stream:{initial:target,frames:source,limit:4,durationMs:600}}))
      const passed=result.status==="done"
      assert.equal(result.verified,false);assert.equal(result.mode,"replay");assert.equal(result.practice,undefined)
      if(!passed)assert.equal(result.value,null)
      if(result.value)assert.deepEqual(result.value,{...target,state:"ready",revision:type==="delayed"?3:2})
      out.attempts++;out.fullReads+=Number(good);out.separate.calls+=split.calls;out.chain.calls++;out.chain.checks+=result.checks
      out.chain.reasons[result.reason]=(out.chain.reasons[result.reason]??0)+1;out.chain.handoffs+=Number(!passed)
      for(const [key,ok] of [["terminalOnly",terminal],["separate",split.pass],["chain",passed]]){
        out[key].correct+=Number(ok===good);out[key].wrong+=Number(!good&&ok)
      }
      out.pairs.push([n,type,good,terminal,split.pass,passed,split.calls,result.checks,result.reason])
    }
    assert.equal((await host.chain({action:"read",id:chain.id})).version.stats,null)
  }finally{await host.close()}
})
if(process.argv[2]==="record")await writeFile("paired.json",JSON.stringify(out,null,2),{flag:"wx"})
else assert.deepEqual(JSON.parse(await readFile("paired.json")),out)
console.log({...out,pairs:out.pairs.length})
assert.equal(out.chain.correct,out.attempts);assert.equal(out.separate.correct,out.attempts)
