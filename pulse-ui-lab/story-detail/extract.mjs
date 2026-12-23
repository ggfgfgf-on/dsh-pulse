import {readFile,writeFile} from "node:fs/promises"
import {gunzipSync} from "node:zlib"
import assert from "node:assert/strict"
const [run,stage]=process.argv.slice(2)
assert.match(run,/^[a-z]+[0-9]+$/);assert.ok(["sheet","crop","verify"].includes(stage))
const data=JSON.parse(gunzipSync(await readFile(run+".json.gz")))
const boards=data.log.filter(r=>r.kind==="aligned"||r.kind==="late").slice(0,2)
async function output(file,img){
  const bytes=Buffer.from(img.png,"base64")
  if(stage==="verify")assert.deepEqual(await readFile(file),bytes)
  else await writeFile(file,bytes,{flag:"wx"})
}
for(const r of boards){
  const label=run+"-"+r.kind
  if(stage!=="crop")await output(label+".png",r.sheet)
  console.log(r.kind,JSON.stringify({size:r.sheet.size,cells:r.sheet.cells,detail:r.sheet.detail,audio:r.sheet.audio}))
  if(stage==="sheet")continue
  for(const [idx,[from,to]] of [[300,750],[1100,1650]].entries()){
    const cell=r.sheet.cells.find(c=>c.atMs>=from && c.atMs<=to)
    assert.ok(cell)
    const c=r.crops.find(c=>c.cells[0].cell===cell.cell && c.region[1]===(idx===0?220:540))
    assert.ok(c);await output(`${label}-${idx+1}.png`,c)
    console.log("detail",idx+1,"cell",cell.cell,c.pixelBox,c.size)
  }
}
