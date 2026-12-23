import {readFile,writeFile} from "node:fs/promises"
import {createHash} from "node:crypto"
import assert from "node:assert/strict"
import {suggest} from "../../dsh-pulse/authoring/sense/history.js"
import {chooseHorizon} from "../continuous-evidence/horizon.mjs"
import {blend} from "./blend.mjs"
const config=JSON.parse(await readFile("plan.json")).memory
const opts=config.discounts.flatMap(discount=>[8,16,24].map(margin=>({discount,margin})))
const files=["plan.json","PROTOCOL.zh.md","../continuous-evidence/horizon.mjs","blend.mjs","memory.mjs","memory-score.py","../../dsh-pulse/authoring/sense/history.js"]
const stamp=async()=>Object.fromEntries(await Promise.all(files.map(async k=>[k,createHash("sha256").update(await readFile(k)).digest("hex")])))
function sample(tag,settings){
  let seed=config.seeds[tag]
  function u(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
  const rows=[]
  for(let g=0;g<config.groups;g++){
    const style=["steady","switch","run","random"][g%4],direction=u()<.5?-1:1,speed=8+Math.floor(u()*15)
    const win={policy:"discover",delta:[],timely:[]},record=[]
    const challenge=tag==="second"||tag==="dev"&&g%8>=4
    for(let i=0;i<config.rounds;i++){
      const last=(win.delta.at(-1)??0)<0,prior=suggest(win).suggested==="discover",dynamic=chooseHorizon(win,[2,8,32])
      const best=blend(win,settings.discount,settings.margin)
      const d=direction*(style==="steady"?1:style==="switch"?(i<40?1:-1):style==="run"?(Math.floor(i/speed)%2?-1:1):u()<.5?-1:1)
      const base=38+Math.round(52*u()),noise=Math.round((u()+u()-1)*(challenge?78:58))
      const f=u()<(challenge ? .12 : .06)?300:base
      const m=u()<(challenge ? .12 : .06)-.021*d?300:Math.max(7,base+noise-20*d)
      record.push([f,m,last,prior,dynamic?.suggested??null,best?.suggested??null,best?.mode??null])
      win.delta.push(m-f);win.timely.push(+(m<=50)-Number(f<=50))
      if(win.delta.length>32){win.delta.shift();win.timely.shift()}
    }
    rows.push({g,style,record})
  }
  return rows
}
for(const tag of process.argv.slice(2)){
  if(tag==="dev"){
    const choices=opts.map(windows=>{const rows=sample(tag,windows);return {windows,cost:rows.flatMap(v=>v.record).reduce((s,r)=>s+(r[5]==="discover"?r[1]:r[0]),0)/(config.groups*config.rounds)}})
    choices.sort((a,b)=>a.cost-b.cost);console.log(choices)
    await writeFile("memory-lock.json",JSON.stringify({choices,files:await stamp()},null,2),{flag:"wx"});continue
  }
  const locked=JSON.parse(await readFile("memory-lock.json"));assert.deepEqual(locked.files,await stamp());assert.ok(["first","second"].includes(tag))
  const rows=sample(tag,locked.choices[0].windows),path=tag+"-memory.json"
  try{assert.deepEqual(JSON.parse(await readFile(path)),rows)}catch(e){if(e.code!=="ENOENT")throw e;await writeFile(path,JSON.stringify(rows),{flag:"wx"})}
}
