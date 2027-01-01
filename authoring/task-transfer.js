import {randomUUID} from "node:crypto"
import {z} from "zod"
import {locate} from "./task-world.js"
import {signature,relationKey} from "./task-learning.js"

const id=z.string().regex(/^[a-f0-9]{32}$/)
export const mapping=z.array(z.strictObject({ref:id,from:id.optional()})).min(2).max(48)
const toTarget=x=>({slot:x.slot,role:x.op,label:x.label,...(x.group?{group:x.group}:{}),ref:x.ref})
const fresh=p=>p.updated<=Date.now()&&Date.now()-p.updated<30*86400000

// A recipe remembers roles, topology and guards, never previously supplied data.
export function transfers(board,scene){
  if(!board.recalled||board.version||board.proposal||scene.kind!=="desktop"||scene.canvas||scene.hold||scene.changes?.block||!board.fresh)return {}
  const entries=(board.patterns??[]).filter(p=>fresh(p)&&p.sequence.every(r=>r.op&&r.slot!==undefined))
  if(!entries.length)return {}
  const recipes=entries.map(p=>({recipe:randomUUID(),entry:p}))
  board.fresh.recipes=recipes
  return {recipes:recipes.map(({recipe,entry})=>({recipe,read:board.reads,requiresBinding:true,
    roles:entry.sequence.map((s,i)=>({step:i+1,role:s.op,window:s.slot+1,do:s.state,
      ...(s.fromSlot!==undefined?{sourceWindow:s.fromSlot+1,sourceRole:"fill"}:{}),
      after:s.after?.map(k=>k+1),when:s.guards?.map(k=>k+1),rounds:s.rounds}))}))}
}

// Match relative windows as a whole: a locally unique choice can still conflict
// with a different required window. Remove each chosen edge to test uniqueness.
function uniqueWindows(options){
  const assign=(omit,skip)=>{
    const taken=new Map()
    function place(window,seen){
      for(const slot of options.get(window)){
        if(window===omit&&slot===skip||seen.has(slot))continue
        seen.add(slot)
        if(!taken.has(slot)||place(taken.get(slot),seen)){taken.set(slot,window);return true}
      }
      return false
    }
    for(const window of options.keys())if(!place(window,new Set()))return null
    return new Map([...taken].map(([slot,w])=>[w,slot]))
  }
  const binding=assign()
  if(!binding)return {reason:"windows-incompatible"}
  for(const [w,slot] of binding)if(assign(w,slot))return {reason:"ambiguous-windows"}
  return {binding}
}

function suggestBindings(board,entry,scene,validate){
  if(!fresh(entry))throw Error("原经验已到期。")
  const options=new Map(),exact=new Map(),layout=new Map()
  function add(dict,key,x){if(!dict.has(key))dict.set(key,[]);dict.get(key).push(x)}
  for(const x of scene.items){
    if(x.op==="read")continue
    add(exact,signature(board,x),x);add(layout,relationKey(board,x),x)
  }
  function match(window,key,alternative){
    const found=exact.get(key),choices=found??(alternative?layout.get(alternative):null)??[]
    const slots=new Set(choices.filter(x=>x.enabled&&x.stable&&x.state!=="unavailable").map(x=>x.slot))
    if(options.has(window))for(const s of slots)if(!options.get(window).has(s))slots.delete(s)
    options.set(window,slots)
    return {window,choices,basis:!key?"manual":found?"same-label-and-group":alternative?"similar-layout":"source-missing"}
  }
  const groups=entry.sequence.map(r=>({target:match(r.slot,r.key,r.layout),
    ...(r.state==="copy"?{source:match(r.fromSlot,r.fromKey,r.fromLayout)}:{})}))
  const {reason,binding}=uniqueWindows(options)
  function report({window,choices,basis}){
    const slot=binding?.get(window),pool=slot?choices.filter(x=>x.slot===slot):choices
    const item=pool.length===1&&pool[0].stable&&pool[0].enabled&&pool[0].state!=="unavailable"?pool[0]:null
    return {basis,window:window+1,count:pool.length,...(item&&slot?{key:item.key,ref:item.ref,slot}:{}),
      ...(!item||!slot?{candidates:pool.slice(0,4).map(x=>x.key)}:{})}
  }
  const matches=groups.map((g,i)=>({step:i+1,target:report(g.target),...(g.source?{source:report(g.source)}:{})}))
  const base={matches,authorized:false,dispatched:false,requiresBinding:true,next:"adapt"}
  if(reason||matches.some(m=>!m.target.ref||m.source&&!m.source.ref))
    return {...base,reason:reason??"missing-or-ambiguous",hint:"未唯一匹配整组。请使用本次的新引用逐项指定，不依据相似度自动改绑。"}
  const links=matches.map(m=>({ref:m.target.ref,...(m.source?{from:m.source.ref}:{})}))
  try{validate(remap(entry,links,scene))}catch{return {...base,reason:"incompatible-conditions",hint:"角色、目标状态或转填方向不适用，请重新规划。",next:"observe"}}
  return {...base,layoutOnly:matches.some(m=>[m.target,m.source].some(r=>r?.basis==="similar-layout")),bindings:links,hint:"这是对应关系建议。请核对每个字段和转填方向，再用原 recipe 加 bindings 预览。"}
}

function remap(entry,links,scene){
  if(!entry||!fresh(entry)||entry.sequence.length!==links.length)throw Error("请逐项提供当前现场的目标，不能迁移部分步骤。")
  const slots=new Map(),used=new Set(),families=new Set(),sources=new Set(),steps=[]
  function bind(ref,slot,op){
    const rows=scene.items.filter(v=>v.ref===ref),x=rows.length===1?rows[0]:null
    if(!x?.stable||!x.enabled||x.state==="unavailable"||x.op!==op||slot===undefined)throw Error("现场编号不可用或控件类型不相符。")
    if(slots.has(slot)?slots.get(slot)!==x.slot:[...slots.values()].includes(x.slot))throw Error("原有窗口关系不能合并或拆开。")
    const {ref:ignored,...spec}=toTarget(x)
    if(locate(scene,spec).item?.ref!==x.ref)throw Error("同一窗口内目标重名或身份不唯一。")
    slots.set(slot,x.slot);return x
  }
  for(const [i,r] of entry.sequence.entries()){
    const {ref,from}=links[i],item=bind(ref,r.slot,r.op),target=toTarget(item),state=r.state
    const permitted={toggle:["on","off"],branch:["expand","collapse"],item:["select"],radio:["select"],tab:["select"],fill:["copy"]}
    if(!permitted[r.op]?.includes(state)||used.has(ref)||sources.has(ref)||item.state===state||
      state==="select"&&(!item.family||families.has(item.family)))throw Error("目标重复、已满足或发生选项冲突，请重新规划。")
    if(item.family)families.add(item.family);used.add(ref)
    const s={id:"mapped_"+(i+1),do:state,target}
    if(state==="copy"){
      const source=bind(from,r.fromSlot,"fill")
      if(!from||used.has(from))throw Error("转填的来源不能在本组被改写。")
      sources.add(from);s.from=toTarget(source)
    }else{
      if(from)throw Error("只有转填操作需要本次的新来源。")
      s.expect={target,state};if(r.rounds>1)s.settle=r.rounds
    }
    if(r.after?.length)s.after=r.after.map(k=>{if(!steps[k])throw Error("历史依赖顺序无效。");return steps[k].id})
    if(r.guards?.length)s.when=r.guards.map(k=>{if(!steps[k]?.expect)throw Error("历史前置条件无法复读。");return steps[k].expect})
    steps.push(s)
  }
  return steps
}

// Bind the preview to the observed role, group and family as well as the
// opaque reference. Never capture field content in reusable lessons.
function transferPins(board,scene,links){
  const index=new Map(scene.items.map(x=>[x.ref,x]))
  return links.flatMap(link=>[link.ref,link.from].filter(Boolean).map(ref=>{
    const x=index.get(ref)
    return [ref,x.slot,x.family??null,signature(board,x),x.op==="fill"?null:x.state]
  }))
}

export function adapt(board,scene,args,prior,validate){
  const now=performance.now()
  if(board.version||board.proposal||board.waiting()||board.changePaused||board.channel||!board.recalled||scene.kind!=="desktop"||scene.canvas||
    scene.hold||scene.changes?.block||!prior||prior.lease!==scene.binding||prior.stamp!==scene.stamp||prior.epoch!==board.epoch||
    prior.read+1!==board.reads||now>=prior.until)throw Error("现场或经验已变。请重新 observe，使用这次共享的映射。")
  const seed=args.changeId?board.mappingPreview:null
  if(args.changeId&&(!seed||seed.id!==args.changeId||seed.read!==prior.read||seed.lease!==scene.binding||seed.epoch!==board.epoch||now>=seed.until))
    throw Error("迁移预览已失效。请重新观察并逐项选择。")
  const entry=seed?.entry??prior.recipes?.find(r=>r.recipe===args.recipe)?.entry
  if(!board.patterns?.includes(entry))throw Error("找不到原经验。请重新选择。")
  if(!seed&&!args.bindings){
    const advice=suggestBindings(board,entry,scene,validate)
    board.mappingPreview=null;board.fresh={...prior,read:board.reads}
    return {...advice,recipe:args.recipe,read:board.reads}
  }
  const links=seed?.links??args.bindings,steps=validate(remap(entry,links,scene))
  const pins=transferPins(board,scene,links)
  if(!seed){
    const id=randomUUID(),until=Math.min(now+60000,prior.until,board.until)
    board.mappingPreview={id,entry,pins,links:structuredClone(links),steps:structuredClone(steps),read:board.reads,lease:scene.binding,epoch:board.epoch,until}
    board.fresh={...prior,read:board.reads,recipes:undefined,until}
    return {changeId:id,steps,expiresMs:Math.floor(until-now),next:"adapt",authorized:false,dispatched:false,
      hint:"这是新任务草稿。核对新对象、转填方向和条件，再用 adapt 加 changeId 采纳。"}
  }
  if(JSON.stringify(pins)!==JSON.stringify(seed.pins)||JSON.stringify(steps)!==JSON.stringify(seed.steps))throw Error("映射变化，未采纳。")
  board.mappingPreview=null;board.plan(steps,false)
  for(const n of board.nodes.values()){n.boundLease=scene.binding;n.rebound=true;n.transferred=true}
  return {...board.status(),next:"observe",changed:true,authorized:false,dispatched:false}
}
