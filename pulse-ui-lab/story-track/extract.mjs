import {readFile,writeFile} from "node:fs/promises"
import {gunzipSync} from "node:zlib"
import assert from "node:assert/strict"
const [run,action]=process.argv.slice(2)
assert.match(run,/^[a-z]+[0-9]+$/);assert.ok(["save","verify"].includes(action))
const data=JSON.parse(gunzipSync(await readFile(run+".json.gz")))
for(const key of ["move","cross","occlusion","blink"]){
  const row=data.log.find(r=>r.scenario===key)
  const file=run+"-"+key+".png"
  const bytes=Buffer.from(row.image,"base64")
  if(action==="save")await writeFile(file,bytes,{flag:"wx"})
  else assert.deepEqual(await readFile(file),bytes)
  console.log(key,row.track.state,row.track.reason,row.track.untilMs,row.track.breakAtMs)
}
