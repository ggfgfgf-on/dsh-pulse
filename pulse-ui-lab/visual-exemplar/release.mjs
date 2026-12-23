import {readFile,writeFile} from "node:fs/promises"
import {createHash} from "node:crypto"
import assert from "node:assert/strict"
const here=n=>new URL(n,import.meta.url)
const read=async n=>JSON.parse(await readFile(here(n)))
const hash=data=>createHash("sha256").update(data).digest("hex")
const old=await read("../frame-integrity/release.json"),snapshot=await read("previous.json")
const files={},previous={},evidence={},added=["authoring/patterns.js","native/Exemplar.cs","test/ExampleTrial.cs","test/patterns.test.js"]
for(const name of [...Object.keys(old.files),...added]){
  files[name]=hash(await readFile(here("../../dsh-pulse/"+name)))
  if(old.files[name]&&old.files[name]!==files[name]){
    assert.ok(snapshot[name],name);previous[name]=hash(snapshot[name].join("\n")+"\n");assert.equal(previous[name],old.files[name])
  }
}
const inputs=[
  "CHECK.zh.md",
  "PROTOCOL.zh.md",
  "README.zh.md",
  "Samples.cs",
  "build-view.py",
  "capture-version.json",
  "capture.mjs",
  "check-0-two-0.run.gz",
  "check-0-two-1.run.gz",
  "check-0-two-2.run.gz",
  "check-0-two-3.run.gz",
  "check-0-two-4.run.gz",
  "check-0-two-5.run.gz",
  "check-0-two-6.run.gz",
  "check-1-two-0.run.gz",
  "check-2-two-0.run.gz",
  "check-capture.json",
  "check-lock.json",
  "check-results.json",
  "check-training.json",
  "compatibility.py",
  "confirm.mjs",
  "first-0-fixed-0.run.gz",
  "first-0-one-0.run.gz",
  "first-0-shift-0.run.gz",
  "first-0-two-0.run.gz",
  "first-1-fixed-0.run.gz",
  "first-1-one-0.run.gz",
  "first-1-shift-0.run.gz",
  "first-1-two-0.run.gz",
  "first-2-fixed-0.run.gz",
  "first-2-one-0.run.gz",
  "first-2-shift-0.run.gz",
  "first-2-two-0.run.gz",
  "first-capture.json",
  "first-training.json",
  "guard-0-two-1.run.gz",
  "guard-0-two-2.run.gz",
  "guard-0-two-3.run.gz",
  "guard-0-two-4.run.gz",
  "guard-0-two-5.run.gz",
  "guard-0-two-6.run.gz",
  "guard-capture.json",
  "guard-training.json",
  "host.json",
  "host.mjs",
  "legacy.json",
  "live-lock.json",
  "paired.json",
  "paired.py",
  "pilot-0-fixed-0.run.gz",
  "pilot-0-two-0.run.gz",
  "pilot-2-two-0.run.gz",
  "pilot-capture.json",
  "pilot-training.json",
  "plan.json",
  "previous.json",
  "recheck.py",
  "release.mjs",
  "replay.json",
  "results.json",
  "samples.json",
  "samples.py",
  "score.py",
  "second-0-fixed-0.run.gz",
  "second-0-one-0.run.gz",
  "second-0-shift-0.run.gz",
  "second-0-two-0.run.gz",
  "second-1-fixed-0.run.gz",
  "second-1-one-0.run.gz",
  "second-1-shift-0.run.gz",
  "second-1-two-0.run.gz",
  "second-2-fixed-0.run.gz",
  "second-2-one-0.run.gz",
  "second-2-shift-0.run.gz",
  "second-2-two-0.run.gz",
  "second-capture.json",
  "second-training.json",
  "sensitivity.json",
  "sensitivity.mjs",
  "summary.json",
  "tables.json",
  "tables.py",
  "tables.template.html",
  "tests.json",
  "witness.json",
  "witness.py",
]
for(const n of inputs)evidence[n]=hash(await readFile(here(n)))
const release={version:32,files,previous,added,evidence,regression:await read("tests.json")}
if(process.argv[2]==="record")await writeFile(here("release.json"),JSON.stringify(release,null,2)+"\n",{flag:"wx"})
else assert.deepEqual(await read("release.json"),release)
console.log(Object.keys(files).length,"plugin entries",Object.keys(previous).length,"prior hashes",Object.keys(evidence).length,"evidence files")
