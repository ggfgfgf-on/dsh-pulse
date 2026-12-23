import assert from "node:assert/strict"
import {readFile,writeFile} from "node:fs/promises"
import {replayRule} from "../../dsh-pulse/authoring/reaction.js"
const examples=[
  ["正常先后",["00","10","00","01","01","00"]],
  ["同帧首现",["00","11","11","11","00"]],
  ["先后并存",["00","10","11","11","00"]],
  ["逆序",["00","01","11","10","00"]],
  ["已知跳帧",["00","10","00!","01","01","00"]],
  ["参照丢失",["00","10","00x","01","01","00"]],
  ["超时后重来",["00","10","00","00","00","00","01","00","10","01","01"]],
  ["第二目标冲突",["00","10","1?","11","00","10","11"]],
  ["主目标触边",["00","10","b0","11","00","10","01"]],
  ["持续显示",["00","10","11","11","11","11","11"]]
]
const states={"0":"absent","1":"present","?":"ambiguous",b:"boundary"}
const samples=examples.map(([title,series])=>{
  const frames=series.map(([a,b,k],i)=>({ms:32*i,state:states[a],other:states[b],quality:k==="x"?"flat":"ok",gap:k==="!"}))
  const runs=[]
  for(const mode of ["both","then"])for(const confirmFrames of [1,2])for(const withinMs of (mode==="both"?[null]:[40,90,130])){
    const pair={mode,target:"绿色圆形",...(withinMs?{withinMs}:{})}
    const result=replayRule({target:"红色方块",pair,anchor:[540,620,940,900],confirmFrames},frames)
    runs.push({mode,withinMs,confirmFrames,...result})
  }
  return {title,frames,runs}
})
assert.deepEqual(samples[0].runs.map(r=>r.triggers),[0,0,0,1,1,0,0,1])
assert.ok(samples[1].runs.filter(r=>r.mode==="then").every(r=>!r.triggers))
assert.ok(samples[4].runs.concat(samples[5].runs).every(r=>!r.triggers))
if(process.argv[2]==="record")await writeFile("examples.json",JSON.stringify(samples,null,1),{flag:"wx"})
else assert.deepEqual(JSON.parse(await readFile("examples.json")),samples)
console.log(samples.length,"sequences",samples.reduce((n,r)=>n+r.runs.length,0),"synthetic replays")
