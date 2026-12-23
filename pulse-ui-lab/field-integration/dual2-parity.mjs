import {readFile} from "node:fs/promises"
import assert from "node:assert/strict"
import {Dual2} from "../../dsh-pulse/authoring/sense/duplex.js"
const rows=JSON.parse(await readFile(new URL("dual2-reference.json",import.meta.url),"utf8"))
let maxError=0, decisions=0
for(let i=0;i<4;i++){
  const net=new Dual2()
  for(const row of rows){
    const result=net.forward(row.x[i])
    const actual=[...result.q,...result.future,result.risk],expected=[...row.q[i],...row.future[i],row.risk[i]]
    maxError=Math.max(maxError,...actual.map((v,j)=>Math.abs(expected[j]-v)))
    assert.equal(result.gap,row.gap[i]);decisions++
  }
}
assert.ok(maxError<.0001 && decisions===48)
console.log(JSON.stringify({decisions,maxError}))
