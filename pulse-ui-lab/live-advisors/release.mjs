import {readFile,writeFile} from "node:fs/promises"
import {createHash} from "node:crypto"
import assert from "node:assert/strict"
const local=filename=>new URL(filename,import.meta.url)
const read=async name=>JSON.parse(await readFile(local(name)))
const hash=data=>createHash("sha256").update(data).digest("hex")
const old=await read("../skill-chains/release.json"),prev=await read("previous.json")
const files={},previous={},evidence={}
const added=["test/AdvisorCheck.cs","test/advisors.test.js",
  ...["advisors.js","periodic.js","clock-model.json","clock.f32","voice_hint.py","temporal.py","voice-head.npz"].map(p=>"authoring/sense/"+p)]
for(const path of [...Object.keys(old.files),...added]){
  const current=hash(await readFile(local("../../dsh-pulse/"+path)));files[path]=current
  if(old.files[path] && old.files[path]!==current){
    assert.ok(prev[path],path);previous[path]=hash(prev[path].join("\n")+"\n");assert.equal(previous[path],old.files[path])
  }
}
for(const file of ["PROTOCOL.zh.md","README.zh.md","audio-inputs.py","build-view.py","compatibility.py","compute.json","compute.mjs","cross-check.json","cross-check.py","decision-check.mjs","dev-features.npz","dev-timing.f32.gz","dev-truth.json.gz","event-lock.json","event-score.py","event.mjs","export-voice.py","first-decisions.json","first-events.json","first-panel.json","first-panel.json.gz","first-timing.f32.gz","first-truth.json.gz","fresh-features.npz","fresh-voice.json","host-final.json","host.json","host.mjs","legacy.json","live-score.py","panel-lock.json","panel-wording.json","pilot-panel.json.gz","plan.json","previous.json","real.mjs","recheck.py","release.mjs","replayed.json","retained-features.npz","retained-voice.json","second-decisions.json","second-events.json","second-panel.json","second-panel.json.gz","second-timing.f32.gz","second-truth.json.gz","tables.json","tables.py","tables.template.html","temporal.py","timing.py","voice-grid.json","voice-lock.json","voice-weights.npz","voice.py"]){
  evidence[file]=hash(await readFile(local(file)))
}
const regression=await read("tests.json")
const result={version:18,files,previous,added,evidence,regression}
if(process.argv[2]==="record")await writeFile(local("release.json"),JSON.stringify(result,null,2)+"\n",{flag:"wx"})
else assert.deepEqual(result,await read("release.json"))
console.log(Object.keys(files).length,"plugin files;",Object.keys(previous).length,"changed;",added.length,"new;",Object.keys(evidence).length,"evidence files")
