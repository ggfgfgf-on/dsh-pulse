import assert from "node:assert/strict"
import {readFile,writeFile} from "node:fs/promises"
import {gunzipSync} from "node:zlib"
const [name,stage]=process.argv.slice(2)
assert.match(name,/^[a-z]+[0-9]+$/);assert.ok(["sheet","zoom","crop","score"].includes(stage))
const data=JSON.parse(gunzipSync(await readFile(name+".json.gz")))
const pick=["aligned","late","early","other"].map(key=>data.log.find(r=>r.kind===key))
async function asset(file,payload){
  const bytes=Buffer.from(payload.png,"base64")
  if(stage==="score")assert.deepEqual(await readFile(file),bytes)
  else await writeFile(file,bytes,{flag:"wx"})
}
const expected=[]
for(const [i,r] of pick.entries()){
  const label=`${name}-${r.kind}`
  if(stage==="sheet" || stage==="score"){
    if(i>1||stage==="score")await asset(label+".png",r.sheet)
    if(stage==="sheet")continue
  }
  for(const [j,[a,b]] of [[300,750],[1100,1650]].entries()){
    const cell=r.sheet.cells.find(c=>c.atMs>=a && c.atMs<=b)
    assert.ok(cell);const zoom=r.zooms[cell.cell-1]
    if(stage==="zoom"||stage==="score")await asset(`${label}-${j+1}.jpg`,zoom)
    if(stage==="crop"||stage==="score"){
      const region=r.crops.find(c=>c.cells[0].cell===cell.cell && c.region[1]===(j===0?220:540))
      await asset(`${label}-${j+1}.png`,region)
    }
    if(stage==="score")expected.push(String(r.events.find(e=>e.index===j).token))
  }
}
if(stage==="score"){
  const results={expected}
  for(const level of ["sheet","zoom","crop"]){
    const guesses=JSON.parse(await readFile(`read-${level}.json`));assert.equal(guesses.length,expected.length)
    results[level]={guesses,correct:guesses.filter((s,i)=>s===expected[i]).length,
      unknown:guesses.filter(x=>x==="?").length,wrong:guesses.filter((s,i)=>s!=="?" && s!==expected[i]).length}
  }
  console.log(JSON.stringify(results))
  if(process.argv[4]==="record")await writeFile(name+"-read.json",JSON.stringify(results,null,2)+"\n",{flag:"wx"})
  else assert.deepEqual(JSON.parse(await readFile(name+"-read.json")),results)
}
