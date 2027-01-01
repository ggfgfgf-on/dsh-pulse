import {taskCap} from "./task-capacity.js"
import {createHash} from "node:crypto"
import {z} from "zod"
import {effectRows,freshEffects} from "./task-dynamics.js"

const count=z.number().int().min(0).max(255)
const entry=z.strictObject({key:z.string().regex(/^[0-9a-f]{64}$/),found:count,empty:count,
  onward:count,updated:z.number().int().positive().safe()})
const pattern=z.strictObject({updated:entry.shape.updated,sequence:z.array(z.strictObject({key:entry.shape.key,
  op:z.enum(["toggle","branch","tab","radio","item","fill"]).optional(),fromSlot:z.number().int().min(0).max(25).optional(),
  fromKey:entry.shape.key.optional(),fromLayout:entry.shape.key.optional(),layout:entry.shape.key.optional(),slot:z.number().int().min(0).max(25).optional(),
  after:z.array(z.number().int().min(0).max(47)).max(16).optional(),guards:z.array(z.number().int().min(0).max(47)).max(6).optional(),
  state:z.enum(["on","off","expand","collapse","select","copy"]),rounds:z.number().int().min(1).max(3)})).min(2).max(48)})
const data=z.strictObject({format:z.literal(1),effects:effectRows,rows:z.array(entry).max(taskCap.memory),patterns:z.array(pattern).max(taskCap.drafts).default([])})
const fold=s=>(s??"").normalize("NFKC").trim().toLowerCase().replace(/\s+/gu," ")
const age=30*86400000
const stamp=(board,path,target)=>createHash("sha256").update(JSON.stringify(["pulse/route/1",board.workspace,
  path.slot===target.slot,path.op??path.role,fold(path.group),fold(path.label),fold(target.role),fold(target.label),fold(target.group)])).digest("hex")
function recent(rows){
  const now=Date.now()
  return [...rows].filter(e=>e.updated<=now&&now-e.updated<=age).sort((a,b)=>b.updated-a.updated).slice(0,taskCap.memory)
}

// Only called after a confirmed navigation and its matching postcondition.
// A failure to find the target is weak negative evidence, never a veto.
export function learnRoute(board,path,target,effect){
  const kind=({"target-visible":"found","no-new-entrance":"empty",revisited:"empty","new-entrances":"onward"})[effect]
  if(!kind||!target?.slot||!path?.slot||!path.label||!target.label)return
  const key=stamp(board,path,target),now=Date.now(),old=board.lessons?.get(key)
  const row=old&&now>=old.updated&&now-old.updated<=age?{...old}:{key,found:0,empty:0,onward:0}
  const before=estimate(board,path,target)
  row[kind]=Math.min(255,row[kind]+1);row.updated=now
  const rows=recent([row,...[...board.lessons?.values()??[]].filter(x=>x.key!==key)])
  board.lessons=new Map(rows.map(e=>[e.key,e]))
  board.lastPrediction={read:board.reads,expected:before?.likely??"unknown",observed:kind,
    corrected:!!before&&before.likely!==kind,windows:[path.slot,target.slot],historical:true,causal:false}
}
export function estimate(board,path,target){
  if(!board.lessons?.size||!path?.slot||!target?.slot)return null
  const row=board.lessons.get(stamp(board,path,target))
  if(!row||!recent([row]).length)return null
  const {found,empty,onward}=row,total=found+empty+onward
  const ranked=Object.entries({found,empty,onward}).sort((a,b)=>b[1]-a[1])
  const likely=ranked[0][1]>ranked[1][1]?ranked[0][0]:"mixed"
  return {found,empty,onward,total,likely,conflicted:!!(found&&empty),historical:true,causal:false}
}
export function lessonSummary(board){
  const rows=recent(board.lessons?.values()??[])
  const drafts=recent(board.patterns??[]).length
  const effects=freshEffects(board).length
  return rows.length||drafts||effects?{navigationMemory:{effects,patterns:rows.length,drafts,contradictions:rows.filter(r=>r.found&&r.empty).length,
    loaded:!!board.recalled,latest:board.lastPrediction,historical:true,authorizes:false}}:{}
}
export function exportLessons(board){
  const rows=recent(board.lessons?.values()??[])
  const patterns=recent(board.patterns??[])
  const effects=freshEffects(board)
  const newest={rows,patterns,effects},kept={format:1,rows:[],patterns:[],effects:[]}
  // Reserve one entry of each kind first. Fit whole records into the local store, newest first.
  const pool=Object.entries(newest).flatMap(([kind,records])=>records.map((entry,i)=>({kind,entry,first:i===0})))
    .sort((a,b)=>Number(b.first)-Number(a.first)||b.entry.updated-a.entry.updated)
  let bytes=Buffer.byteLength(JSON.stringify(kept)),count=0
  for(const {kind,entry} of pool){
    const size=Buffer.byteLength(JSON.stringify(entry))+Number(kept[kind].length>0)
    if(bytes+size>taskCap.memoryBytes||count>=taskCap.memory)continue
    kept[kind].push(entry);bytes+=size;count++
  }
  return {count,drafts:kept.patterns.length,effects:kept.effects.length,omitted:pool.length-count,payload:JSON.stringify(data.parse(kept))}
}
export function importLessons(board,payload){
  const raw=data.parse(JSON.parse(payload)),rows=recent(raw.rows)
  const patterns=recent(raw.patterns)
  const effects=recent(raw.effects)
  if(!rows.length&&!patterns.length&&!effects.length||new Set(effects.map(e=>e.key)).size!==effects.length||new Set(rows.map(r=>r.key)).size!==rows.length||rows.some(r=>r.found+r.empty+r.onward===0))return {issue:"empty-memory"}
  // Replace, never sum re-imported counters or preserve grants.
  board.outcomeMemory=new Map(effects.map(e=>[e.key,e]));board.patterns=patterns;board.lessons=new Map(rows.map(r=>[r.key,r]));board.recalled=true;board.lastPrediction=null
  board.routes=[];board.fresh=null;board.epoch++
  return {count:rows.length+patterns.length+effects.length}
}

// Learn only fully checked state or copy operations. There are no partial recipes,
// inferred writes, saved selectors, user-entered values or reusable permissions.
export const signature=(board,x)=>createHash("sha256").update(JSON.stringify(["pulse/pattern/1",board.workspace,
  x.op,fold(x.role),fold(x.group),fold(x.label)])).digest("hex")
export const relationKey=(board,x)=>createHash("sha256").update(JSON.stringify(["pulse/layout/1",board.workspace,x.op,
  fold(x.role),fold(x.label).replace(/[\s_—.:：-]/gu,"")])).digest("hex")
const eligible=x=>x.stable&&x.enabled&&(
  x.op==="toggle"&&["on","off"].includes(x.state)||x.op==="branch"&&["expand","collapse"].includes(x.state)||
  ["radio","tab","item"].includes(x.op)&&["select","unselected"].includes(x.state))
function collectPattern(board,scene){
  const nodes=[...board.nodes.values()]
  if(board.learnedAt===board.version||board.objective||board.generated||board.archive.length||board.restored||
    nodes.length<2||nodes.length>48||board.hasRetired()||board.waiting())return
  const sequence=[],refs=new Set(),sources=new Set(),index=new Map(),slots=new Map()
  for(const [i,n] of nodes.entries()){
    const s=n.step,id=n.pins.get("target"),copy=s.do==="copy"
    if(!["matched","postcondition"].includes(n.status)||!n.attempt||n.proposedScope!==scene.binding||n.rejected||
      n.attempts!==1||s.searchWindows?.length||s.via?.length||n.exploration||n.amendment||n.correction||n.reissued||n.omitted||
      s.stage||s.reject?.length||s.also?.length||(!copy&&!["on","off","expand","collapse","select"].includes(s.do))||
      (copy?!!s.expect:s.expect?.state!==s.do||n.pins.get("expect:0")!==id))return
    const x=scene.items.find(item=>item.ref===id)
    if(!x||refs.has(id)||!x.stable||!x.enabled||sources.has(id)||(!copy&&(!eligible(x)||x.state!==s.do)))return
    const key=signature(board,x),after=(s.after??[]).map(k=>index.get(k))
    if(sequence.some(a=>a.key===key)||after.some(k=>k===undefined)||after.length>16)return
    const guards=(s.when??[]).map((g,j)=>nodes.slice(0,i).findIndex(p=>p.step.do===g.state&&p.pins.get("target")===n.pins.get("when:"+j)))
    if(guards.some(k=>k<0))return
    refs.add(id);index.set(s.id,i);if(!slots.has(x.slot))slots.set(x.slot,slots.size)
    let fromSlot,fromKey,fromLayout
    if(copy){
      const y=scene.items.find(item=>item.ref===n.pins.get("from"))
      if(x.op!=="fill"||!y?.stable||!y.enabled||y.op!=="fill"||refs.has(y.ref))return
      fromKey=signature(board,y);fromLayout=relationKey(board,y);sources.add(y.ref);if(!slots.has(y.slot))slots.set(y.slot,slots.size);fromSlot=slots.get(y.slot)
    }
    sequence.push({key,layout:relationKey(board,x),op:x.op,slot:slots.get(x.slot),...(copy?{fromSlot,fromKey,fromLayout}:{}),state:s.do,rounds:s.settle??1,after,guards})
  }
  storeSequence(board,sequence)
}
function storeSequence(board,sequence){
  const prior=recent(board.patterns??[]).filter(p=>JSON.stringify(p.sequence)!==JSON.stringify(sequence))
  board.patterns=[{sequence,updated:Date.now()},...prior].slice(0,taskCap.drafts);board.learnedAt=board.version
}
// Collapse only barriers that restate the exact successful final facts.
// Preserve the observed order and recheck every earlier barrier before reuse.
export function learnAudited(board,scene,report){
  const o=board.objective,items=[...board.nodes.values()]
  if(!o?.links||o.binding!==scene.binding||board.learnedAt===board.version||board.generated||board.restored||
     !report.stable||!report.historicalSteps||report.moreParts||board.archive.length||o.reject.length||o.manual.size||
     board.pairedAudit?.version===board.version&&board.pairedAudit?.review||o.repaired.size||board.hasRetired()||
     scene.hold||scene.changes?.block||board.waiting()||board.changePaused||board.channel)return false
  const steps=items.filter(n=>n.step.id!==n.step.stage)
  if(steps.length<2||steps.length>48||steps.length!==o.goals.length)return false
  const sequence=[],slots=new Map(),known=new Map(),completed=[],used=new Set()
  let stage=null,members=[]
  for(const n of items){
    const s=n.step
    if(!s.stage||n.boundLease!==scene.binding||n.redacted||s.reject?.length||s.also?.length||s.guardCount||n.omitted||
       n.rejected||n.reissued||n.correction||n.exploration||n.amendment||s.via?.length||s.searchWindows?.length)return false
    if(s.id===s.stage){
      const conditions=[{target:s.target,state:s.state},...s.when??[]]
      if(n.status!=="observed"||stage!==s.id||conditions.length!==members.length||n.attempt)return false
      const seen=new Set()
      for(const [j,c] of conditions.entries()){
        const k=known.get(n.pins.get("expect:"+j))
        if(!members.includes(k)||seen.has(k)||sequence[k].state!==c.state)return false
        seen.add(k)
      }
      completed.push(...members);members=[];stage=null;continue
    }
    if(stage&&stage!==s.stage||n.status!=="postcondition"||!n.attempt||n.proposedScope!==scene.binding||n.attempts!==1||
       !["on","off","select","expand","collapse"].includes(s.do)||s.expect?.state!==s.do)return false
    stage=s.stage
    const id=n.pins.get("target"),x=scene.items.find(v=>v.ref===id)
    const hit=board.lastObjective?.results?.find(r=>r.ok&&r.ref===id&&r.expected===s.do)
    if(!hit||!x||!eligible(x)||known.has(id)||x.state!==s.do||n.pins.get("expect:0")!==id)return false
    const guards=new Set(completed)
    for(const [j,c] of (s.when??[]).entries()){
      const k=known.get(n.pins.get("when:"+j));if(k===undefined||sequence[k].state!==c.state)return false
      guards.add(k)
    }
    for(const number of o.links[hit.number-1]){
      const k=known.get(board.lastObjective.results[number-1]?.ref);if(k===undefined||!guards.has(k))return false
    }
    const i=sequence.length,key=signature(board,x)
    if(used.has(key)||guards.size>6)return false
    if(!slots.has(x.slot))slots.set(x.slot,slots.size)
    used.add(key);known.set(id,i);members.push(i)
    sequence.push({key,layout:relationKey(board,x),slot:slots.get(x.slot),op:x.op,state:s.do,rounds:Math.max(2,s.settle??1),
      after:i?[i-1]:[],guards:[...guards].sort((a,b)=>a-b)})
  }
  if(stage||completed.length!==steps.length||!pattern.safeParse({sequence,updated:Date.now()}).success)return false
  storeSequence(board,sequence);board.metrics.auditedPatterns++;return true
}

export function patternAdvice(board,scene){
  if(scene.kind!=="desktop"||scene.canvas||scene.hold||scene.changes?.block||board.stopReason||board.changePaused||board.channel)return {}
  if(board.version){collectPattern(board,scene);return {}}
  if(!board.recalled||!board.patterns?.length)return {}
  const current=new Map(),related=new Map()
  for(const x of scene.items){
    if(!["toggle","branch","tab","radio","item"].includes(x.op))continue
    const key=signature(board,x),relation=relationKey(board,x)
    current.set(key,current.has(key)?null:x)
    related.set(relation,related.has(relation)?null:x)
  }
  const drafts=[],changedLayout=[],conflicts=new Set(),seen=new Map()
  for(const {sequence} of recent(board.patterns)){
    if(sequence.some(r=>r.state==="copy"))continue
    const steps=[],windows=new Map(),matched=new Set(),families=new Set();let changed=false
    for(const [i,record] of sequence.entries()){
      let x=current.get(record.key)
      if(!current.has(record.key)&&record.layout){x=related.get(record.layout);changed=true}
      if(!x||!eligible(x)||x.state===record.state||matched.has(x.ref))break
      if(record.state==="select"&&(!x.family||families.has(x.family)))break
      if(record.slot!==undefined){
        if(windows.has(record.slot)?windows.get(record.slot)!==x.slot:[...windows.values()].includes(x.slot))break
        windows.set(record.slot,x.slot)
      }
      matched.add(x.ref);if(x.family)families.add(x.family)
      const target={slot:x.slot,role:x.op,label:x.label,...(x.group?{group:x.group}:{}),ref:x.ref}
      const prior=i?[i-1]:[],deps=record.after??prior,guards=record.guards??prior
      if([...deps,...guards].some(n=>n>=i))break
      steps.push({id:"adapt_"+(i+1),do:record.state,target,expect:{target,state:record.state},
        ...(deps.length?{after:deps.map(n=>steps[n].id)}:{}),...(guards.length?{when:guards.map(n=>steps[n].expect)}:{}),
        ...(record.rounds>1?{settle:record.rounds}:{})})
    }
    if(steps.length!==sequence.length)continue
    if(changed){changedLayout.push({candidates:steps.map(s=>s.target),requiresRemap:true});continue}
    for(const step of steps){
      const previous=seen.get(step.target.ref)
      if(previous&&previous!==step.do)conflicts.add(step.target.ref)
      seen.set(step.target.ref,step.do)
    }
    drafts.push({action:"plan",steps})
  }
  if(!drafts.length&&!changedLayout.length)return {}
  return {learnedDrafts:{drafts:drafts.filter(d=>!d.steps.some(s=>conflicts.has(s.target.ref))),changedLayout,
    conflicts:[...conflicts],untrusted:true,dispatched:false,authorized:false,
    hint:"仅供核对。分组或布局变化只给出候选；重名、冲突或缺失不复用。确认符合当前意图才可重新 plan。"}}
}
export function filterLessons(payload,section){
  const dataSet=data.parse(JSON.parse(payload))
  const rows=section==="routes"?[]:recent(dataSet.rows),patterns=section==="drafts"?[]:recent(dataSet.patterns)
  const effects=section==="effects"?[]:recent(dataSet.effects)
  return {count:rows.length+patterns.length+effects.length,payload:JSON.stringify({format:1,rows,patterns,effects})}
}
