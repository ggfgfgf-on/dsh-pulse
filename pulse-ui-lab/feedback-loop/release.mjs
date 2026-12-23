import {readFile,writeFile} from "node:fs/promises"
import {createHash} from "node:crypto"
import assert from "node:assert/strict"
const here=n=>new URL(n,import.meta.url)
const read=async n=>JSON.parse(await readFile(here(n)))
const hash=x=>createHash("sha256").update(x).digest("hex")
const old=await read("../auto-observe/release.json"),snap=await read("previous.json")
const files={},evidence={},previous={},added=["test/DiscoveryCheck.cs","test/discovery.test.js","authoring/sense/discovery.js","authoring/sense/enhance.py","authoring/sense/enhance-policy.json"]
for(const file of [...Object.keys(old.files),...added]){
  files[file]=hash(await readFile(here("../../dsh-pulse/"+file)))
  if(old.files[file]&&old.files[file]!==files[file]){
    assert.ok(snap[file],file);previous[file]=hash(snap[file].join("\n")+"\n");assert.equal(previous[file],old.files[file])
  }
}
const inputs=[
  "MOVE.zh.md",
  "PROTOCOL.zh.md",
  "README.zh.md",
  "TRANSFER.zh.md",
  "adaptive-lock.json",
  "adaptive-score.py",
  "adaptive.mjs",
  "audio-fetch.py",
  "build-view.py",
  "capture-version.json",
  "compatibility.py",
  "cross-check.json",
  "cross-check.py",
  "decision-check.mjs",
  "dev-local.json.gz",
  "dev-search.json",
  "first-ablation.json",
  "first-adaptive.json.gz",
  "first-handoff.json",
  "first-move.json.gz",
  "first-panel.json",
  "first-panel.json.gz",
  "first-transfer.json",
  "first-transfer.json.gz",
  "host-final.json",
  "host-ui.json",
  "host.json",
  "host.mjs",
  "legacy-before-status.json",
  "legacy.json",
  "live-score.py",
  "move-lock.json",
  "move-score.py",
  "move.mjs",
  "new-local.json.gz",
  "noise.py",
  "onsets.json",
  "onsets.py",
  "panel-lock.json",
  "pilot-panel.json.gz",
  "plan.json",
  "previous.json",
  "real.mjs",
  "recheck.py",
  "recovery.mjs",
  "release.mjs",
  "replayed.json",
  "second-ablation.json",
  "second-adaptive.json.gz",
  "second-handoff.json",
  "second-move.json.gz",
  "second-panel.json",
  "second-panel.json.gz",
  "second-transfer.json",
  "second-transfer.json.gz",
  "tables.json",
  "tables.py",
  "tables.template.html",
  "tests.json",
  "transfer-lock.json",
  "transfer-score.py",
  "transfer.mjs",
  "voice-host.json",
  "voice-lock.json",
  "voice-proof.mjs",
  "voice-results.json",
  "voice.py",
]
for(const n of inputs)evidence[n]=hash(await readFile(here(n)))
const data={version:20,files,previous,added,evidence,regression:await read("tests.json")}
if(process.argv[2]==="record")await writeFile(here("release.json"),JSON.stringify(data,null,2)+"\n",{flag:"wx"})
else assert.deepEqual(data,await read("release.json"))
console.log(Object.keys(files).length,"plugin files",Object.keys(previous).length,"prior files",inputs.length,"evidence")
