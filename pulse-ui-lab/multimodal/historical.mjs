// Reconstruct the frozen panel in memory; never overwrite the current native host.
import assert from "node:assert/strict"
import {readFile} from "node:fs/promises"
import {createHash} from "node:crypto"
import {scoreGrid} from "../../dsh-pulse/test/grid-score.js"
const root=new URL("../../dsh-pulse/",import.meta.url)
const old=JSON.parse(await readFile(new URL("before03.json",import.meta.url)))
const prior=JSON.parse(await readFile(new URL("../storyboard/before06.json",import.meta.url)))
const grid=JSON.parse(await readFile(new URL("results/grid-v1.json",root)))
const streams=JSON.parse(await readFile(new URL("../streams/release.json",import.meta.url)))
const hash=data=>createHash("sha256").update(data).digest("hex")
for(const [entry,digest] of Object.entries(grid.sources)){
  const file=new URL("test/"+entry,root)
  assert.ok(file.href.startsWith(root.href))
  const snapshot=entry==="../native/Studio.cs"?old["native/Studio.cs"]:entry==="../bridge.js"?prior["bridge.js"]:null
  const previous=snapshot?snapshot.join("\n")+"\n":await readFile(file)
  assert.equal(hash(previous),digest,entry)
}
assert.equal(hash(JSON.stringify(grid.events)),grid.eventsHash)
assert.deepEqual(scoreGrid(grid.events),grid.summary)
for(const [path,digest] of Object.entries(streams)){
  const text=old[path]?old[path].join("\n"):(await readFile(new URL(path,root),"utf8")).replaceAll("\r\n","\n").replace(/\n$/,"")
  assert.equal(hash(text),digest,path)
}
console.log("Frozen grid source, 25 checks and pre-03 manifest verified")
