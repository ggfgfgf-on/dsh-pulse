import {readFile,writeFile} from "node:fs/promises"
import {createHash} from "node:crypto"
import assert from "node:assert/strict"
const here=n=>new URL(n,import.meta.url)
const read=async n=>JSON.parse(await readFile(here(n)))
const hash=data=>createHash("sha256").update(data).digest("hex")
const old=await read("../network-recovery/release.json"),snapshot=await read("previous.json")
assert.equal(old.version,46);assert.equal(hash(await readFile(here("../network-recovery/release.json"))),(await read("plan.json")).source)
const files={},previous={},evidence={},added=["authoring/outcome-preview.js","test/outcome-preview.test.js"]
for(const name of [...Object.keys(old.files),...added]){
  files[name]=hash(await readFile(here("../../dsh-pulse/"+name)))
  if(old.files[name]&&old.files[name]!==files[name]){
    assert.ok(snapshot[name],name);previous[name]=hash(snapshot[name].join("\n")+"\n");assert.equal(previous[name],old.files[name])
  }
}
const inputs=[
  "AUDIO.zh.md",
  "FixedViews.cs",
  "OfficeWorker.cs",
  "PROTOCOL.zh.md",
  "README.zh.md",
  "VISUAL.zh.md",
  "audit.py",
  "build-view.py",
  "cold.py",
  "compatibility.py",
  "contrast-0.json",
  "contrast-1.json",
  "contrast-plan.json",
  "contrast.mjs",
  "evidence.json",
  "formal-audit.json",
  "formal-capture.json",
  "formal-lock.json",
  "formal-records.json.gz",
  "graph.mjs",
  "graphs.json",
  "graphs.py",
  "host.mjs",
  "layout.json",
  "layout.mjs",
  "motor-tests.json",
  "office_io.py",
  "pilot-audit.json",
  "pilot-capture.json",
  "pilot-lock.json",
  "pilot-records.json.gz",
  "plan.json",
  "preview.mjs",
  "previous.json",
  "probe.json",
  "probe.mjs",
  "proof.py",
  "release.mjs",
  "rollback.json",
  "tables.json",
  "tables.py",
  "tables.template.html",
  "terms.json",
  "tests.json",
  "track.mjs",
  "trial.py",
  "visual.json",
]
for(const n of inputs)evidence[n]=hash(await readFile(here(n)))
const release={version:47,files,previous,added,evidence,regression:await read("tests.json")}
if(process.argv[2]==="record")await writeFile(here("release.json"),JSON.stringify(release,null,2)+"\n",{flag:"wx"})
else assert.deepEqual(await read("release.json"),release)
console.log(Object.keys(files).length,"plugin entries",Object.keys(previous).length,"prior hashes",Object.keys(evidence).length,"evidence files")
