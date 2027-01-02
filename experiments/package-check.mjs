import {execFileSync} from "node:child_process"
import {mkdtempSync,rmSync,mkdirSync,copyFileSync,renameSync,existsSync,readFileSync} from "node:fs"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {fileURLToPath} from "node:url"
import assert from "node:assert/strict"

// Stage a source bundle and a same-machine upgrade without touching any installed profile.
const root=fileURLToPath(new URL("../",import.meta.url)),npm=process.env.npm_execpath
if(!npm)throw Error("Use npm run verify:package from a checkout with the preview.12 tag")
const work=mkdtempSync(join(tmpdir(),"pulse-upgrade-"))
const current=join(work,"current"),candidate=join(work,"candidate"),backup=join(work,"previous")
const options={stdio:"inherit",timeout:120000,windowsHide:true}
const run=(cwd,exe,args,opts={})=>execFileSync(exe,args,{...options,cwd,...opts})
const install=dir=>run(dir,process.execPath,[npm,"ci","--offline","--no-audit","--no-fund","--ignore-scripts"])
const load=dir=>run(dir,process.execPath,["--input-type=module","-e",
  'import {installPulse} from "./index.js"; if(typeof installPulse!=="function") throw Error("Plugin entry missing")'])
try{
  mkdirSync(current);mkdirSync(candidate)
  const old=join(work,"preview12.tar")
  run(root,"git",["archive","-o",old,"v0.3.0-preview.12"])
  run(current,"tar",["-xf",old])
  assert.equal(JSON.parse(readFileSync(join(current,"package.json"),"utf8")).version,"0.3.0-preview.12")
  install(current);load(current)
  const [pkg]=JSON.parse(run(root,process.execPath,[npm,"pack","--silent","--json","--offline","--ignore-scripts","--pack-destination",work],
    {stdio:"pipe",encoding:"utf8"}))
  assert.ok(/^dsh-pulse-[0-9A-Za-z.-]+[.]tgz$/.test(pkg.filename))
  run(candidate,"tar",["-xf",join(work,pkg.filename),"--strip-components=1"])
  copyFileSync(join(root,"package-lock.json"),join(candidate,"package-lock.json"))
  const expected=JSON.parse(readFileSync(join(root,"package.json"),"utf8")).version
  assert.match(expected,/^0[.][3456789][.](?:0|[1-9][0-9]{0,6})(?:-(?:preview|beta|rc)[.][1-9][0-9]{0,6})?$/)
  assert.equal(pkg.version,expected)
  assert.equal(JSON.parse(readFileSync(join(candidate,"package.json"),"utf8")).version,expected)
  assert.ok(pkg.files.every(f=>!/^experiments\/(?:road-replay|table-transfer)\//.test(f.path)))
  install(candidate);load(candidate)
  for(const f of ["authoring/program-frames.js","authoring/program-analysis.js","native/ProgramFrames.cs","native/ProgramMetrics.cs","native/ProgramOverview.cs","LICENSE","COMMERCIAL.md",
    "authoring/screen/client.js","authoring/screen/host.js","authoring/screen/desktop.ps1",
    "native/DesktopView.cs","authoring/dependencies.js","authoring/sdk.js","authoring/sdk-info.js","authoring/browser-controller.js","experiments/sdk-smoke.mjs",
    "authoring/sense/predict-clock.js","test/FieldCheck.cs","experiments/office/Fixture.cs",
    "authoring/runtime/automatic.py","authoring/runtime/modes.js","experiments/auto-sampler/windows.mjs","experiments/auto-sampler/audit.py","native/SheetReview.cs","native/Delivery.cs","native/DeliveryForm.cs","authoring/delivery-session.js","test/DeliveryCheck.cs","native/TurnGate.cs","native/ReceiptHistory.cs","authoring/field.js","authoring/business.js","authoring/sense/clock-probe.js","authoring/sense/plan-live.js","visual/scene_bank.py","authoring/runtime/worker.py","experiments/field/host-clock.mjs","experiments/field/scene-duration.mjs","experiments/field/audit-63.py","experiments/field/worker-cost.py","experiments/field/host-soak.mjs","test/clock-probe.test.js"])
    assert.ok(existsSync(join(candidate,f)),"missing packaged file: "+f)
  assert.ok(pkg.files.every(f=>!/[.](pt|npz|gguf|wav|db|xlsx|docx)$/i.test(f.path)))
  renameSync(current,backup);renameSync(candidate,current)
  try{
    load(current)
    run(current,process.execPath,[npm,"test"])
    run(current,process.execPath,["experiments/batch-clocks.mjs"])
  }finally{
    renameSync(current,candidate);renameSync(backup,current)
    load(current)
  }
  console.log(JSON.stringify({from:"0.3.0-preview.12",to:pkg.version,files:pkg.entryCount,cleanInstall:true,stagedUpgrade:true,sourceRollback:true,hostProfileChanged:false}))
}finally{
  rmSync(work,{recursive:true,force:true,maxRetries:6,retryDelay:200})
}
