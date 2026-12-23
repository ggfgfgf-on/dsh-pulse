import assert from "node:assert/strict"

// Deliberately independent of the UIA reader. Derive the mapping from fixture data, not UI order.
const query="读表 Number Project 3"
const badQuery="请输入：读表"
const changed="表格身份、编号或核对值变化"
const blocked={
  "no-total":badQuery, "same-column":badQuery, "wrong-total":"已知总行数不符", oversize:badQuery,
  duplicate:"编号重复", blank:"单元格为空", headers:"唯一的列标题", unknown:"唯一的列标题",
  page:"无法排除分页", "page-plain":"已知总行数不符", scroll:"表格可滚动", sideways:"表格可滚动",
  two:"一个可辨认的 DataGrid", "reply-swap":changed, "reply-change":changed,
  "reply-duplicate":"编号重复", "reply-page":"无法排除分页", "reply-scroll":"表格可滚动",
  "reply-newgrid":changed, "reply-expiry":"证据过期", "reply-unsafe":"模型无法确认"
}
const previews=["local-note","reply-stable","reply-reverse"]
const all=[...Object.keys(blocked),...previews,"reply-stop"]
const queryByName={"no-total":"读表 Number Project", "same-column":"读表 Number Number 3",
  "wrong-total":"读表 Number Project 2", oversize:"读表 Number Project 33",
  "local-note":"读表 Number Note 3", page:"读表 Number Project 2",scroll:"读表 Number Project 12"}

function checkApp(events, name) {
  const app=events.filter(e=>e.kind==="app")
  const action=name.replace(/^reply-/,"")
  const mutate=["swap","change","reverse","duplicate","page","scroll","newgrid","headers",
    "blank","unknown","page-plain","sideways","two"].includes(action)
  const cycle=name.startsWith("reply-")
  const ops=["base"]
  if (cycle) ops.push("check")
  if (mutate) ops.push(action)
  if (name==="local-note") ops.push("check")
  ops.push("check")
  assert.deepEqual(app.map(a=>a.op),ops,name+" fixture sequence")
  const base=app[0], end=app.at(-1)
  assert.deepEqual(base.headers,["Note","Number","Project"])
  assert.deepEqual(base.rows.map(r=>[r.Number,r.Project,r.Note]),
    [["P-10","Maple","P-20"],["P-20","Cedar","P-10"],["P-30","Maple","P-20"]])
  for (const [i,e] of app.entries()) {
    assert.deepEqual([e.inputs,e.moves,e.offset,e.horizontal,e.selected],[0,0,0,0,-1],name+" input or scroll")
    if (e.op==="check") {
      const {op,...before}=app[i-1], {op:ignored,...after}=e
      assert.deepEqual(after,before,name+" fixture changed during observation")
    }
  }
  switch(action) {
    case "scroll":
      assert.equal(end.rows.length,12)
      assert.ok(end.realized.includes(1) && !end.realized.includes(11),"duplicate must be outside realized rows")
      assert.equal(end.rows[1].Number,end.rows[11].Number);break
    case "sideways": assert.ok(end.firstWidth>end.viewport);break
    case "page": assert.equal(end.caption,"Page 1 of 2");assert.equal(end.rows.length,2);break
    case "page-plain": assert.equal(end.caption,base.caption);assert.equal(end.rows.length,2);break
    case "headers": assert.equal(end.headers.filter(s=>s==="Number").length,2);break
    case "unknown": assert.ok(!end.headers.includes("Number"));break
    case "two": assert.equal(end.tables,2);break
    case "duplicate": assert.equal(end.rows.filter(r=>r.Number==="P-20").length,2);break
    case "blank": assert.equal(end.rows[1].Number,"");break
    case "newgrid": assert.notEqual(end.tableInstance,base.tableInstance);assert.deepEqual(end.rows,base.rows);break
    case "swap": assert.equal(end.rows[1].Project,"Maple");assert.equal(end.rows[0].Project,"Cedar");break
    case "change": assert.equal(end.rows[1].Number,"P-21");break
    case "reverse": assert.deepEqual(end.rows,[base.rows[1],base.rows[0],base.rows[2]]);break
    default: assert.deepEqual(end.rows,base.rows)
  }
  return {base,end}
}

function checkProtocol(events,name) {
  const of=kind=>events.filter(e=>e.kind===kind)
  const model=name.startsWith("reply-")
  for(const kind of ["ask","payload","release"])assert.equal(of(kind).length,model?1:0,name+" "+kind)
  assert.equal(of("answer").length, model && name!=="reply-stop" ? 1:0)
  if(!model)return
  const {id}=of("ask")[0]
  assert.ok(Number.isSafeInteger(id) && id>0)
  const reference="R"+id, evidence={state:"unique",reference,operation:"cell"}
  const goal="核对所选记录",mode="record-preview"
  assert.deepEqual(of("ask")[0],{kind:"ask",id,mode,text:goal,identityPolicy:"preview-only-unique",identityEvidence:evidence})
  assert.deepEqual(of("payload")[0].payload,{goal,mode,controlEvidence:evidence},"unexpected model data")
  assert.deepEqual(of("release")[0],{kind:"release",id,invalid:name==="reply-unsafe"})
  if(name!=="reply-stop")assert.deepEqual(of("answer")[0].reply,name==="reply-unsafe"?
    {kind:"identity-pause",id}:{kind:"identity-review",id,reference})
}

function checkCase(events) {
  const {name,query:command}=events[0]
  assert.equal(command,queryByName[name]??query)
  const {base,end}=checkApp(events,name)
  checkProtocol(events,name)
  const model=name.startsWith("reply-"), local=name==="local-note"
  const samples=events.filter(e=>e.kind==="observation")
  assert.deepEqual(samples.map(s=>s.point),model?["read","asked","reply"]:local?["read","reply"]:["read"])
  for(const s of samples)assert.deepEqual([s.approval,s.sharing],[false,false],"approval or attachment enabled")
  const read=samples[0], last=samples.at(-1)
  assert.equal(read.selected,-1)
  assert.equal(read.preview,"")
  if(model || local){
    assert.equal(read.stage,"identity-ready")
    const field=local?"Note":"Project"
    assert.deepEqual(read.choices.map(r=>[r.key,r.value]).sort(),
      base.rows.map(r=>[r.Number,r[field]]).sort(),"wrong row binding")
    if(model){
      const asked=samples[1]
      assert.equal(asked.stage,"planning")
      assert.equal(asked.choices[asked.selected]?.key,"P-20")
      assert.equal(asked.preview,"")
      const released=events.findIndex(e=>e.kind==="release")
      const index=events.indexOf(asked)
      assert.ok(index<released && released<events.indexOf(last))
      for(const [i,e] of events.entries())if(e.kind==="app" && !["base","check"].includes(e.op))
        assert.ok(index<i && i<released,"mutation outside simulated model wait")
    }
    if(previews.includes(name)){
      const target=end.rows.filter(r=>r.Number==="P-20")
      assert.equal(target.length,1)
      assert.equal(last.stage,"identity-preview")
      assert.equal(last.preview,"只读候选 · P-20 → "+target[0][field],"wrong preview value")
      assert.equal(last.choices[last.selected]?.key,"P-20")
      return "preview"
    }
  }
  assert.equal(last.preview,"")
  if(name==="reply-stop"){assert.equal(last.stage,"stopped");return "stopped"}
  assert.equal(last.stage,"identity-blocked",name+" must pause")
  assert.ok(last.reason.includes(blocked[name]),name+": "+last.reason)
  assert.deepEqual(last.choices,[])
  return "blocked"
}

export function scoreGrid(events){
  const cases=[]
  for(const e of events){
    if(e.kind==="state"){
      assert.ok(!["review","applying","applied"].includes(e.stage),"action path reached")
      continue
    }
    if(e.kind==="trial")cases.push([])
    if(e.kind!=="complete")cases.at(-1).push(e)
  }
  assert.equal(events.at(-1).kind,"complete")
  assert.deepEqual(cases.map(c=>c[0].name).sort(),all.slice().sort(),"wrong scenario coverage")
  const decisions=Object.fromEntries(cases.map(c=>[c[0].name,checkCase(c)]))
  const count=stage=>Object.values(decisions).filter(d=>d===stage).length
  const scroll=events.find(e=>e.kind==="app" && e.op==="scroll")
  return {scenarios:cases.length,previews:count("preview"),blocked:count("blocked"),stopped:count("stopped"),
    modelRequests:events.filter(e=>e.kind==="ask").length,inputs:scroll.inputs,scrollChanges:scroll.moves,
    virtualRows:scroll.rows.length,realizedRows:scroll.realized.length,decisions}
}
