import {readFile,writeFile} from "node:fs/promises"
import {gunzipSync} from "node:zlib"
import assert from "node:assert/strict"
const source=JSON.parse(gunzipSync(await readFile("paired01.json.gz")))
const rows=source.log.filter(r=>r.on)
const ids=[2,5,9,12]
for(const id of ids){
  const sheet=rows[id-1].sheet
  const path=`view${id}.png`
  if(process.argv[2]==="extract")await writeFile(path,Buffer.from(sheet.image,"base64"),{flag:"wx"})
  else assert.equal((await readFile(path)).toString("base64"),sheet.image)
}
