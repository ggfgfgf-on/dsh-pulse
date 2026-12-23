import {readFile,writeFile} from "node:fs/promises"
import {createHash} from "node:crypto"
import assert from "node:assert/strict"
const local=n=>new URL(n,import.meta.url)
const hash=data=>createHash("sha256").update(data).digest("hex")
const load=async n=>JSON.parse(await readFile(local(n)))
const old=await load("../field-integration/release.json"),snapshot=await load("before16.json")
const files={},previous={}
for(const filename of [...Object.keys(old.files),"authoring/chains.js","authoring/chain-run.js","test/chains.test.js",
    "servo.js","planner.js","sensor.js","servo-model.json","sensor-model.json","visual/host.js","visual/compile.js","README.md"]){
  const data=await readFile(local("../../dsh-pulse/"+filename));files[filename]=hash(data)
  if(!old.files[filename]||old.files[filename]===files[filename])continue
  assert.ok(snapshot[filename],filename)
  previous[filename]=hash(snapshot[filename].join("\n")+"\n");assert.equal(previous[filename],old.files[filename],filename)
}
const evidence={}
for(const file of ["PROTOCOL.zh.md","quickstart.mjs","support.mjs","paired.mjs","paired.json","practice.mjs","practice.json",
    "edge.mjs","edge.json","edge-discovered.json","compatibility.py","compatibility.json","before16.json"]){
  evidence[file]=hash(await readFile(local(file)))
}
const result={version:16,files,previous,evidence}
if(process.argv[2]==="record")await writeFile(local("release.json"),JSON.stringify(result,null,2)+"\n",{flag:"wx"})
else assert.deepEqual(result,await load("release.json"))
console.log(Object.keys(files).length,"files",Object.keys(previous).length,"prior hashes",Object.keys(evidence).length,"evidence files")
