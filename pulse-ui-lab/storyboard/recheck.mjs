import {readFile,writeFile} from "node:fs/promises"
import {gunzipSync} from "node:zlib"
import assert from "node:assert/strict"
const source=JSON.parse(gunzipSync(await readFile("paired01.json.gz")))
const mismatches=JSON.parse(await readFile("blind-score.json"))
for(const [id,cell] of mismatches.mismatches){
  const row=source.log.filter(r=>r.on)[Number(id)-1]
  const raw=Buffer.from(row.zooms[cell-1].image,"base64")
  const file=`verify-${id}-${cell}.jpg`
  if(process.argv[2]==="extract")await writeFile(file,raw,{flag:"wx"})
  else assert.deepEqual(await readFile(file),raw)
}
