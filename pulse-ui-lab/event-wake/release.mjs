import {readFile,writeFile} from "node:fs/promises"
import {createHash} from "node:crypto"
import assert from "node:assert/strict"
const here=n=>new URL(n,import.meta.url)
const read=async n=>JSON.parse(await readFile(here(n)))
const hash=data=>createHash("sha256").update(data).digest("hex")
const old=await read("../adaptive-preview/release.json"),snapshot=await read("previous.json")
const files={},previous={},evidence={},added=["native/FlashCamera.cs","native/FlashRun.cs","authoring/flash.js","test/FlashTrial.cs","test/flash.test.js"]
for(const name of [...Object.keys(old.files),...added]){
  files[name]=hash(await readFile(here("../../dsh-pulse/"+name)))
  if(old.files[name]&&old.files[name]!==files[name]){
    assert.ok(snapshot[name],name);previous[name]=hash(snapshot[name].join("\n")+"\n");assert.equal(previous[name],old.files[name])
  }
}
const inputs=[
  "ACTION.zh.md",
  "PROTOCOL.zh.md",
  "README.zh.md",
  "actions.html",
  "actions.json",
  "browser-run.mjs",
  "build-view.py",
  "capture-version.json",
  "capture.mjs",
  "check-0-60.run.gz",
  "check-0-auto.run.gz",
  "check-0-event.run.gz",
  "check-1-event.run.gz",
  "check-capture.json",
  "check-lock.json",
  "check-results.json",
  "compatibility.py",
  "first-0-60.run.gz",
  "first-0-auto.run.gz",
  "first-0-event.run.gz",
  "first-1-60.run.gz",
  "first-1-auto.run.gz",
  "first-1-event.run.gz",
  "first-2-60.run.gz",
  "first-2-auto.run.gz",
  "first-2-event.run.gz",
  "first-capture.json",
  "guard-1-event.run.gz",
  "guard-2-event.run.gz",
  "guard-3-event.run.gz",
  "guard-4-event.run.gz",
  "guard-5-event.run.gz",
  "guard-capture.json",
  "host.json",
  "host.mjs",
  "legacy.json",
  "live-lock.json",
  "paired.json",
  "paired.py",
  "pilot-0-60.run.gz",
  "pilot-0-auto.run.gz",
  "pilot-0-event.run.gz",
  "pilot-capture.json",
  "pilot-version.json",
  "pilotRepeat-0-event.run.gz",
  "pilotRepeat-capture.json",
  "plan.json",
  "previous.json",
  "race.json",
  "race.mjs",
  "recheck.py",
  "release.mjs",
  "repeat-0-event.run.gz",
  "repeat-capture.json",
  "replay.json",
  "results.json",
  "score.py",
  "second-0-60.run.gz",
  "second-0-auto.run.gz",
  "second-0-event.run.gz",
  "second-1-60.run.gz",
  "second-1-auto.run.gz",
  "second-1-event.run.gz",
  "second-2-60.run.gz",
  "second-2-auto.run.gz",
  "second-2-event.run.gz",
  "second-capture.json",
  "smoke.mjs",
  "summary.json",
  "tables.json",
  "tables.py",
  "tables.template.html",
  "tests.json",
]
for(const n of inputs)evidence[n]=hash(await readFile(here(n)))
const release={version:28,files,previous,added,evidence,regression:await read("tests.json")}
if(process.argv[2]==="record")await writeFile(here("release.json"),JSON.stringify(release,null,2)+"\n",{flag:"wx"})
else assert.deepEqual(await read("release.json"),release)
console.log(Object.keys(files).length,"plugin entries",Object.keys(previous).length,"prior hashes",Object.keys(evidence).length,"evidence files")
