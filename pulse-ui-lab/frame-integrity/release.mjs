import {readFile,writeFile} from "node:fs/promises"
import {createHash} from "node:crypto"
import assert from "node:assert/strict"
const here=n=>new URL(n,import.meta.url)
const read=async n=>JSON.parse(await readFile(here(n)))
const hash=data=>createHash("sha256").update(data).digest("hex")
const old=await read("../reaction-window/release.json"),snapshot=await read("previous.json")
const files={},previous={},evidence={},added=["native/TextureGuard.cs","test/IntegrityTrial.cs","test/compound.test.js"]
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
  "TextureSamples.cs",
  "baseline.json",
  "baseline.py",
  "build-view.py",
  "capture-version.json",
  "capture.mjs",
  "check-0-anchor-8.run.gz",
  "check-0-anchor-9.run.gz",
  "check-0-both-1.run.gz",
  "check-0-both-10.run.gz",
  "check-0-both-2.run.gz",
  "check-0-then-5.run.gz",
  "check-1-then-5.run.gz",
  "check-2-both-0.run.gz",
  "check-2-then-5.run.gz",
  "check-capture.json",
  "check-lock.json",
  "check-results.json",
  "compatibility.py",
  "confirm.mjs",
  "examples.json",
  "examples.mjs",
  "first-0-anchor-0.run.gz",
  "first-0-both-0.run.gz",
  "first-0-double-0.run.gz",
  "first-0-single-0.run.gz",
  "first-1-anchor-0.run.gz",
  "first-1-both-0.run.gz",
  "first-1-double-0.run.gz",
  "first-1-single-0.run.gz",
  "first-2-anchor-0.run.gz",
  "first-2-both-0.run.gz",
  "first-2-double-0.run.gz",
  "first-2-single-0.run.gz",
  "first-capture.json",
  "guard-0-anchor-8.run.gz",
  "guard-0-anchor-9.run.gz",
  "guard-0-both-1.run.gz",
  "guard-0-both-2.run.gz",
  "guard-0-then-5.run.gz",
  "guard-1-then-5.run.gz",
  "guard-2-then-5.run.gz",
  "guard-capture.json",
  "host.json",
  "host.mjs",
  "legacy.json",
  "live-lock.json",
  "paired.json",
  "paired.py",
  "pilot-0-anchor-8.run.gz",
  "pilot-0-both-0.run.gz",
  "pilot-0-then-5.run.gz",
  "pilot-2-both-0.run.gz",
  "pilot-capture.json",
  "plan.json",
  "previous.json",
  "recheck.py",
  "release.mjs",
  "replay.json",
  "results.json",
  "score.py",
  "second-0-anchor-0.run.gz",
  "second-0-both-0.run.gz",
  "second-0-double-0.run.gz",
  "second-0-single-0.run.gz",
  "second-1-anchor-0.run.gz",
  "second-1-both-0.run.gz",
  "second-1-double-0.run.gz",
  "second-1-single-0.run.gz",
  "second-2-anchor-0.run.gz",
  "second-2-both-0.run.gz",
  "second-2-double-0.run.gz",
  "second-2-single-0.run.gz",
  "second-capture.json",
  "summary.json",
  "tables.json",
  "tables.py",
  "tables.template.html",
  "tests.json",
  "texture.json",
  "texture.py",
]
for(const n of inputs)evidence[n]=hash(await readFile(here(n)))
const release={version:31,files,previous,added,evidence,regression:await read("tests.json")}
if(process.argv[2]==="record")await writeFile(here("release.json"),JSON.stringify(release,null,2)+"\n",{flag:"wx"})
else assert.deepEqual(await read("release.json"),release)
console.log(Object.keys(files).length,"plugin entries",Object.keys(previous).length,"prior hashes",Object.keys(evidence).length,"evidence files")
