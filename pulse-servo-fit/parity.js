import {TrainableCell} from "./trained.js"
import {readFileSync} from "node:fs"
import assert from "node:assert/strict"
const read=p=>JSON.parse(readFileSync(p,"utf8")); const {x,pred,state}=read("fit/forward.json"), lock=read("fit/locked.json")
let scoreError=0,stateError=0,count=0
for (const p of lock.selected){
  const cell=new TrainableCell(read(p.path).models[p.i])
  for(const [i,rows] of x.entries()){
    cell.reset()
    for(const [j,[m,b,c,dt,reset,y,mask]]of rows.entries()){
      if(!mask)break;if(reset)cell.reset()
      const score=cell.step(m,b,c,dt)[0]
      scoreError=Math.max(scoreError,Math.abs(score-pred[p.i][i][j]))
      cell.state.forEach((v,l)=>{stateError=Math.max(stateError,Math.abs(v-state[p.i][i][j][l]))});count++
    }
  }
}
assert(scoreError<.0001 && stateError<.0001);console.log(JSON.stringify({count,scoreError,stateError}))
