import {readFile,writeFile} from "node:fs/promises"
import {gunzipSync} from "node:zlib"
import assert from "node:assert/strict"
const [run,tag]=process.argv.slice(2)
assert.match(run,/^[a-z]+[0-9]+$/);assert.match(tag,/^[a-z]+[0-9]+$/)
const data=JSON.parse(gunzipSync(await readFile(run+".json.gz")))
const row=data.log.find(r=>r.on),sheet=row.sheet
await writeFile(tag+".png",Buffer.from(sheet.image,"base64"),{flag:"wx"})
const idx=sheet.cells.findIndex(c=>c.role==="change")
const zoom=row.zooms[Math.max(0,idx)]
await writeFile(tag+"-cell.jpg",Buffer.from(zoom.image,"base64"),{flag:"wx"})
console.log(JSON.stringify({cells:sheet.cells,cell:zoom.cells[0],width:sheet.widthOut,height:sheet.heightOut,widthZoom:zoom.widthOut,heightZoom:zoom.heightOut,cache:sheet.count,gap:sheet.maxGapMs}))
