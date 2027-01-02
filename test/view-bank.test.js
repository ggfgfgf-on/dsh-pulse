import {strict as assert} from "node:assert"
import {now} from "../authoring/sense/native.js"
import test from "node:test"
import {RuleBook,splitRules} from "../authoring/rules.js"
import {Patterns,sampleTables,viewSpec,savedPattern} from "../authoring/patterns.js"
import {LiveFollow,followTool} from "../authoring/live-follow.js"

function store(){const t=new Map();t.put=(k,v)=>t.set(k,v);return t}
const grid={box:[138,396,262,604],aspect:16667,shade:"fb73".repeat(256),chroma:Array(32).fill(0)}
function setup(){
  const old=store(),detail=store(),views=store(),patterns=new Patterns(sampleTables(old,detail,views))
  const book=new RuleBook(splitRules(store(),store()),patterns)
  const learn=(name,patch=grid,check=()=>{})=>book.patternCommand("A","learn "+name,async()=>({patch,current:()=>{}}),check)
  const drop=key=>book.patternCommand("A","forget "+key,()=>{},()=>{})
  return {old,detail,views,book,learn,drop}
}

test("auto reuses only a proven group in its own workspace, with revocation and a fresh run of observations",async()=>{
  const {book,learn,drop}=setup(),a=await learn("face"),b=await learn("lean",{...grid,shade:"fedc".repeat(256)})
  const group=await book.pin("A",`follow views ${b},${a}`)
  group.matched();group.matched();group.matched(false);group.matched();group.matched()
  assert.equal((await book.pin("A","follow auto")).groups.length,0)
  group.matched();group.release()
  const pin=await book.pin("A","follow auto seconds=30")
  assert.equal(pin.groups.length,1);assert.equal(pin.groups[0].length,2)
  assert.equal((await book.pin("B","follow auto")).groups.length,0)
  await drop(a);assert.ok(pin.signal.aborted);pin.release()
  assert.equal((await book.pin("A","follow auto")).groups.length,0)
  await assert.rejects(book.pin("A",`follow auto views=${a}`));await book.close()
})

test("appearance history is separate from old samples and only opaque keys are listed",async()=>{
  const {book,old,detail,views,learn}=setup(),key=await learn("badge")
  const list=await book.call("A",{action:"list"});assert.deepEqual(list.views,[key]);assert.deepEqual(list.patterns,[])
  assert.equal(views.size,1);assert.equal(old.size+detail.size,0);assert.ok(!JSON.stringify(list).includes(grid.shade))
  assert.deepEqual((await book.call("B",{action:"list"})).views,[]);await assert.rejects(book.pin("B","follow views "+key))
  await assert.rejects(book.call("A",{action:"draft",id:"watch",base:"new",rule:{target:"示范图案",pattern:{sample:key}}}))
  assert.equal(savedPattern.safeParse({key,patch:grid}).success,false);await book.close()
})

test("leases expire on deletion of any referenced appearance and same-name re-selection gets a fresh key",async()=>{
  const {learn,drop,book}=setup(),a=await learn("front"),b=await learn("side",{...grid,shade:"fedc".repeat(256)})
  const q=await book.pin("A",`follow views ${a},${b} seconds=8`),other=await book.pin("A","follow views "+a)
  assert.equal(q.views.length,2);assert.equal(q.seconds,8);assert.equal(q.root,"A")
  q.views[0].chroma[1]=17;assert.equal(other.views[0].chroma[1],0);await drop(b)
  assert.ok(q.signal.aborted);assert.ok(!other.signal.aborted);q.release();const next=await learn("side");assert.notEqual(next,b)
  await assert.rejects(book.pin("A","follow views "+b));await book.close();assert.ok(other.signal.aborted);other.release()
})

test("no accidental legacy sample reuse, arbitrary payloads, duplicates or implied source names",async()=>{
  const {learn,book}=setup(),a=await learn("front"),b=await learn("again"),p=await learn("old",{bits:"5a".repeat(32),box:grid.box,aspect:grid.aspect})
  for(const text of [p,`${a},${a}`,`${a},${b}`,`${a} api x`,`${a} seconds=13`,"front",a+",",`${a} seconds=3`])await assert.rejects(book.pin("A","follow views "+text))
  for(const patch of [{...grid,shade:"bad"},{...grid,chroma:[0]},{...grid,box:[1,1,1,2]},{...grid,jpeg:"unexpected"}])assert.equal(viewSpec.safeParse(patch).success,false)
  await assert.rejects(book.call("A",{action:"learn",patch:grid}));await assert.rejects(book.call("A",{action:"start",views:[a]}));await book.close()
})

test("a cut during storage removes the incomplete view and cannot reopen a stale selection",async()=>{
  const {learn,views,book}=setup();let n=0;await assert.rejects(learn("badge",grid,()=>{if(++n===3)throw Error("scope")}));assert.equal(views.size,0);await book.close()
})

test("a view command requires a precise bound preview; model lookup cannot supply samples",async t=>{
  const agent={id:"workspace"},out=[],life=new AbortController(),bus={epoch:4,binding:{pid:8,birth:"12"}}
  const session={agent,life,bus,app:{send:m=>out.push(m)},cadence:"fixed80",precise:false}
  const live=session.follow=new LiveFollow({},session),tool=followTool(a=>a===agent?session:null)
  const {learn,book}=setup(),id=await learn("tag"),raw="follow views "+id,pin=await book.pin("A",raw)
  t.after(async()=>{pin.release();await live.close();await book.close()})
  await assert.rejects(live.arm(raw,life.signal,pin),/uniform precise/);session.precise=true;bus.binding=null
  await assert.rejects(live.arm(raw,life.signal,pin),/预览/);assert.equal(out.length,0)
  await assert.rejects(tool.execute({views:[id]},{agent,signal:life.signal}));assert.deepEqual(await tool.execute({},{agent,signal:life.signal}),{status:"inactive",actionable:false,identityVerified:false})
})

test("a downgraded client creating a same-name outline cannot strand either version",async()=>{
  for(const oldFirst of [false,true]){
    const {views,old,learn,book,drop}=setup(),view=await learn("badge"),id=[...views.keys()][0],other="badge@abcd012345678900"
    old.set(id,{key:other,patch:{bits:"5a".repeat(32),aspect:grid.aspect,box:grid.box}})
    const lease=await book.pin("A","follow views "+view);await assert.rejects(learn("badge"))
    await drop(oldFirst?other:view);assert.equal(oldFirst?old.size:views.size,0);assert.equal(lease.signal.aborted,!oldFirst)
    await drop(oldFirst?view:other);assert.equal(views.size+old.size,0);assert.equal(lease.signal.aborted,true);lease.release();await book.close()
  }
})

test("dropping a busy frame marks the next processed image as a break",()=>{
  const log=[],agent={id:"slot"},session={agent,bus:{epoch:2,binding:{pid:1,birth:"A"}},life:new AbortController()}
  const live=new LiveFollow({},session)
  const t=live.current={id:2,source:"v",pid:1,birth:"A",visual:true,viewCount:2,duration:5000,received:0,limit:60,last:-1,skipped:0,child:{stdin:{write:x=>log.push(JSON.parse(x))}}}
  const base=now()-34;t.origin=base
  for(let i=1;i<=3;i++){
    const at=base+i*10;t.newest=at;if(i===3)t.pending=null
    live.event({kind:"follow-frame",id:2,source:"v",ordinal:i,acquired:at,ready:at,sent:at,width:250,height:150,box:null,jpeg:"/9j/",state:"visual"})
  }
  assert.equal(t.skipped,1);assert.equal(log.length,2);assert.equal(log[0].gap,undefined);assert.equal(log[1].gap,true)
})
