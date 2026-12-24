import assert from "node:assert/strict"
import {PredictClock} from "../authoring/sense/predict-clock.js"

// The holdout has different periods, widths, phases and variable timer wakeup delay.
const holdout=process.argv.includes("--holdout")

function run(predict,phase,period,width,steps){
  const clock=new PredictClock(),end=period*steps
  let at=0,reads=0,guided=0
  const hits=new Set()
  while(at<end){
    const cycle=Math.floor((at+phase)/period),active=(at+phase)%period<width
    if(active&&cycle>0&&cycle<steps)hits.add(cycle)
    const row=Array(16).fill(.1);if(active)row[7]=.9
    const cost=holdout?3+(reads*19+phase)%31:4
    const advice=predict?clock.observe(row,cost,at,at+cost):{interval:80}
    if(advice.route==="forecast")guided++
    at+=advice.interval+(holdout?(reads*7+phase)%9:0);reads++
    assert.ok(at>=reads*80&&advice.interval>=32&&advice.interval<=160)
  }
  return {reads,guided,hits:hits.size}
}

const scores=[]
const periods=holdout?[221,293,367,512,739]:[192,240,289,320,400,463,640]
for(const period of periods)for(const width of holdout?[35,68,96]:[32,75,105]){
  const result={period,width,fixed:0,candidate:0,fixedReads:0,candidateReads:0,guided:0}
  for(let seed=0;seed<16;seed++){
    const phase=(seed*29+(holdout?17:0))%period
    const a=run(false,phase,period,width,120),b=run(true,phase,period,width,120)
    result.fixed+=a.hits;result.candidate+=b.hits;result.fixedReads+=a.reads;result.candidateReads+=b.reads;result.guided+=b.guided
    assert.ok(b.reads<=Math.ceil(120*period/80))
  }
  scores.push(result)
}
const sum=k=>scores.reduce((s,r)=>s+r[k],0)
console.log(JSON.stringify({mode:"synthetic-grid",holdout,pairs:scores.length*16,events:scores.length*16*119,
  fixed:sum("fixed"),candidate:sum("candidate"),fixedReads:sum("fixedReads"),candidateReads:sum("candidateReads"),
  guided:sum("guided"),lossCases:scores.filter(x=>x.candidate<x.fixed).map(x=>[x.period,x.width,x.candidate-x.fixed]),
  ...(process.argv.includes("--all")?{scores}:{})}))
