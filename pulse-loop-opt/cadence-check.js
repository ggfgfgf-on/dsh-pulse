// Post hoc diagnostic only. No modification of the predeclared scores or selected policies.
import {readFileSync,writeFileSync} from "node:fs"
import {loadWindows,replay} from "./window.js"
import {learnedClock} from "./trained.js"
import assert from "node:assert/strict"
const load=p=>JSON.parse(readFileSync(p,"utf8")), cfg=load("plan.json"), lock=load("run/locked.json"), main=load("run/results.json")
const ws=loadWindows(cfg.window), seeds=lock.choices.filter(r=>r.mode==="liquid").map(r=>load(r.path).models[r.i])
const clock=()=>{let due=null;return {observe({ms,workMs}){
 const start=ms-workMs; if(due===null)due=start
 do{due+=80}while(due<=start)
 return Math.min(160,Math.max(32,2*workMs,due-start))
}}}
const avg=a=>a.reduce((s,v)=>s+v,0)/a.length;const rnd=x=>+x.toFixed(4)
const cost=(g,p)=>avg(g.map(x=>x[p].reduce((s,v)=>s+v,0)).map(v=>v*g.length))/g.reduce((s,x)=>s+x.n,0)
const by=cfg.window.types.map((name,i)=>{
  const clips=ws.filter(w=>w.id%3===i).map(w=>{
    const base=replay(w,clock()),cn=seeds.map(s=>replay(w,learnedClock(s)))
    return {n:base.all.length,regular:base.all,trained:base.all.map((_,j)=>avg(cn.map(c=>c.all[j]))),frames:base.counts,lframes:avg(cn.map(c=>c.counts)),missed:base.all.length-base.delays.length}
  })
  const reg=cost(clips,"regular"),net=cost(clips,"trained");assert(Math.abs(net-main.windows.scenes[i].agg["post-liquid"].loss)<.0002)
  return {name,reg,net,hz:avg(clips.map(c=>c.frames))/6,lHz:avg(clips.map(c=>c.lframes))/6,missed:clips.reduce((s,c)=>s+c.missed,0),clips}
})
let s=261833;const pick=n=>Math.floor((s=Math.imul(s,1664525)+1013904223>>>0)/4294967296*n)
const draws=Array.from({length:2000},()=>avg(by.map(({clips})=>{const a=clips.map(()=>clips[pick(clips.length)]);return cost(a,"trained")-cost(a,"regular")}))).sort((a,b)=>a-b)
const result={postHoc:true,method:"fixed wall-clock 80 ms cadence with 32ms minimum and 2x measured cost floor",meanFixed:rnd(avg(by.map(x=>x.reg))),meanLiquid:rnd(avg(by.map(x=>x.net))),hzFixed:rnd(avg(by.map(x=>x.hz))),hzLiquid:rnd(avg(by.map(x=>x.lHz))),delta:rnd(avg(by.map(x=>x.net-x.reg))),ci:[rnd(draws[50]),rnd(draws[1950])],scenes:by.map(({clips,...a})=>a)}
console.log(JSON.stringify(result));writeFileSync("run/diagnostic.json",JSON.stringify(result,null,2))
