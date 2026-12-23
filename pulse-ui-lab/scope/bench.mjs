import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {mkdirSync, readFileSync, writeFileSync} from "node:fs";
import {release} from "node:os";
import {gzipSync,gunzipSync} from "node:zlib";
import {plan} from "./cases.mjs";
import {classify} from "./policy.mjs";
import {score} from "./score.mjs";
import {spawnSync} from "node:child_process";
import {mkdtempSync, existsSync, rmdirSync, unlinkSync} from "node:fs";
import {join, resolve} from "node:path";
import {tmpdir} from "node:os";
import {fileURLToPath} from "node:url";

process.chdir(fileURLToPath(new URL(".",import.meta.url)));
const native="../../dsh-pulse/native/Window.cs";
function capture(input) {
  const fx=join(process.env.WINDIR || "C:/Windows","Microsoft.NET/Framework64/v4.0.30319");
  const refs=["System.Windows.Forms","System.Drawing","System.Web.Extensions","WPF/WindowsBase",
              "WPF/UIAutomationClient","WPF/UIAutomationTypes"];
  const scratch=mkdtempSync(join(tmpdir(),"pulse-scope-"));
  const exe=join(scratch,"ScopeLab.exe");
  try {
    const build=spawnSync(join(fx,"csc.exe"),["/nologo","/codepage:65001","/platform:x64","/out:"+exe,
      ...refs.map(s=>"/r:"+join(fx,s+".dll")),resolve(native),resolve("ScopeLab.cs"),resolve("ListReader.cs")],
      {windowsHide:true,encoding:"utf8",timeout:20000});
    if(build.status!==0) throw build.error||Error(build.stdout+build.stderr);
    const run=spawnSync(exe,[],{input,windowsHide:true,encoding:"utf8",timeout:400000,maxBuffer:32*1024*1024});
    if(run.status!==0) throw run.error||Error(run.stderr+run.stdout.slice(-1200));
    return run.stdout;
  } finally {
    if(existsSync(exe))unlinkSync(exe);
    rmdirSync(scratch);
  }
}

function measure(trials){
  const commands=[];
  for(const t of trials) for(const spec of t.steps)
    commands.push(spec ? JSON.stringify(spec) : "check", "read", "check");
  const lines=capture(commands.join("\n")+"\n").trim().split(/\r?\n/).map(s=>JSON.parse(s));
  const {frequency}=lines[0];
  assert.equal(lines.length,commands.length+1);
  let cursor=1;
  return trials.map(t=>{
    const phases=t.steps.map(()=>({before:lines[cursor++], read:lines[cursor++], after:lines[cursor++]}));
    const decisions={};
    for (const arm of t.order) decisions[arm]=classify(t.task,phases.map(p=>p.read.frame),arm);
    return {seed:t.seed,kind:t.kind,order:t.order,frequency,phases,decisions};
  });
}

const sha=data=>createHash("sha256").update(data).digest("hex");
const hashes=()=>Object.fromEntries([native,"ScopeLab.cs","ListReader.cs","bench.mjs","cases.mjs","policy.mjs","score.mjs"]
  .map(file=>[file,sha(readFileSync(file))]));
const [mode,dest]=process.argv.slice(2);
assert.ok((mode==="sample" && !dest) || (["run","verify"].includes(mode) && dest),
  "node bench.mjs sample | run <new directory> | verify <directory>");
const config={seed:35107,repetitions:mode==="sample"?1:30,sources:hashes()};
const trials=plan(config.seed,config.repetitions);
const read=file=>readFileSync(join(dest,file));
const save=(file,bytes)=>writeFileSync(join(dest,file),bytes,{flag:"wx"});
const formatted=o=>JSON.stringify(o,null,2)+"\n";
let records;
if(mode==="verify"){
  const manifest=JSON.parse(read("manifest.json"));
  assert.deepEqual(manifest.config,config,"protocol/source mismatch");
  const bytes=read("events.jsonl.gz");
  assert.equal(sha(bytes),manifest.eventsHash,"event digest mismatch");
  records=gunzipSync(bytes).toString("utf8").trimEnd().split("\n").map(s=>JSON.parse(s));
}else{
  if(mode==="run")mkdirSync(dest);
  records=measure(trials);
  assert.deepEqual(hashes(),config.sources,"source change while measuring");
  if(mode==="run"){
    const bytes=gzipSync(records.map(r=>JSON.stringify(r)).join("\n")+"\n");
    save("events.jsonl.gz",bytes);
    save("manifest.json",formatted({config,eventsHash:sha(bytes),node:process.version,windows:release()}));
  }
}
const summary=score(trials,records);
// Check reproducibility only after the independent application scorer has accepted the evidence.
for(const [i,r] of records.entries()) for(const arm of r.order)
  assert.deepEqual(classify(trials[i].task,r.phases.map(p=>p.read.frame),arm),r.decisions[arm]);
if(mode==="verify")assert.deepEqual(JSON.parse(read("summary.json")),summary,"summary mismatch");
if(mode==="run")save("summary.json",formatted(summary));
console.log(JSON.stringify(summary));
if(summary.roster.failed)process.exitCode=1;
