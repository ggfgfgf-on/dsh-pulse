import {readFile,writeFile} from "node:fs/promises"
import {createHash} from "node:crypto"
import assert from "node:assert/strict"
const root=n=>new URL(n,import.meta.url)
const read=async file=>JSON.parse(await readFile(root(file)))
const hash=blob=>createHash("sha256").update(blob).digest("hex")
const old=await read("../live-advisors/release.json"),prior=await read("previous.json")
const added=["authoring/sense/auto-clock.js","authoring/sense/aligned.js","authoring/sense/activity.py","authoring/sense/edges.py","authoring/sense/activity-policy.json","test/AdaptiveCheck.cs","test/auto-clock.test.js"]
const files={},previous={},evidence={}
for(const file of [...Object.keys(old.files),...added]){
  files[file]=hash(await readFile(root("../../dsh-pulse/"+file)))
  if(old.files[file]&&files[file]!==old.files[file]){
    assert.ok(prior[file],file);previous[file]=hash(prior[file].join("\n")+"\n");assert.equal(previous[file],old.files[file])
  }
}
const inputs=[
  "ALIGNMENT.zh.md",
  "PROTECTION.zh.md",
  "PROTOCOL.zh.md",
  "README.zh.md",
  "align-lock.json",
  "align-review.py",
  "align-score.py",
  "align.mjs",
  "alignment.json",
  "audio-fetch.py",
  "build-view.py",
  "capture-version.json",
  "compatibility.py",
  "cross-check.json",
  "cross-check.py",
  "decision-check.mjs",
  "dev-local.json.gz",
  "first-align-score.json",
  "first-align.json",
  "first-guard.json",
  "first-guard.json.gz",
  "first-hints-score.json",
  "first-hints.json",
  "first-panel.json",
  "first-panel.json.gz",
  "fresh-local.json.gz",
  "fresh-voice.json",
  "guard-lock.json",
  "guard-score.py",
  "hints-lock.json",
  "hints-score.py",
  "hints.mjs",
  "host-final.json",
  "host.json",
  "host.mjs",
  "legacy.json",
  "live-score.py",
  "new-local.json.gz",
  "new-voice.json",
  "onsets.json",
  "onsets.py",
  "panel-lock.json",
  "pilot-clock.js",
  "pilot-panel.json.gz",
  "plan.json",
  "previous.json",
  "protected.mjs",
  "protection.json",
  "real.mjs",
  "recheck.py",
  "release.mjs",
  "replayed.json",
  "second-align-score.json",
  "second-align.json",
  "second-guard.json",
  "second-guard.json.gz",
  "second-hints-score.json",
  "second-hints.json",
  "second-panel.json",
  "second-panel.json.gz",
  "tables.json",
  "tables.py",
  "tables.template.html",
  "tests.json",
  "three.mjs",
  "voice-grid.json",
  "voice-host.json",
  "voice-lock.json",
  "voice-proof.mjs",
  "voice-score.py",
]
for(const file of inputs)evidence[file]=hash(await readFile(root(file)))
const report={version:19,files,previous,added,evidence,regression:await read("tests.json")}
if(process.argv[2]==="record")await writeFile(root("release.json"),JSON.stringify(report,null,2)+"\n",{flag:"wx"})
else assert.deepEqual(report,await read("release.json"))
console.log(Object.keys(files).length,"plugin files;",Object.keys(previous).length,"changed;",added.length,"new;",Object.keys(evidence).length,"evidence files")
