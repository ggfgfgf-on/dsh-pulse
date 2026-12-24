import {execFileSync} from "node:child_process"
import {mkdtempSync,rmSync,mkdirSync,copyFileSync,renameSync,existsSync,readFileSync} from "node:fs"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {fileURLToPath} from "node:url"
import assert from "node:assert/strict"

// Stage a source bundle and a same-machine upgrade without touching any installed profile.
const root=fileURLToPath(new URL("../",import.meta.url)),npm=process.env.npm_execpath
if(!npm)throw Error("Use npm run verify:package from a checkout with the preview.11 tag")
const work=mkdtempSync(join(tmpdir(),"pulse-upgrade-"))
const current=join(work,"current"),candidate=join(work,"candidate"),backup=join(work,"previous")
const options={stdio:"inherit",timeout:120000,windowsHide:true}
const run=(cwd,exe,args,opts={})=>execFileSync(exe,args,{...options,cwd,...opts})
const install=dir=>run(dir,process.execPath,[npm,"ci","--offline","--no-audit","--no-fund","--ignore-scripts"])
const load=dir=>run(dir,process.execPath,["--input-type=module","-e",
  'import {installPulse} from "./index.js"; if(typeof installPulse!=="function") throw Error("Plugin entry missing")'])
try{
  mkdirSync(current);mkdirSync(candidate)
  const old=join(work,"preview11.tar")
  run(root,"git",["archive","-o",old,"v0.3.0-preview.11"])
  run(current,"tar",["-xf",old])
  assert.equal(JSON.parse(readFileSync(join(current,"package.json"),"utf8")).version,"0.3.0-preview.11")
  install(current);load(current)
  const [pkg]=JSON.parse(run(root,process.execPath,[npm,"pack","--silent","--json","--offline","--ignore-scripts","--pack-destination",work],
    {stdio:"pipe",encoding:"utf8"}))
  assert.ok(/^dsh-pulse-[0-9A-Za-z.-]+[.]tgz$/.test(pkg.filename))
  run(candidate,"tar",["-xf",join(work,pkg.filename),"--strip-components=1"])
  copyFileSync(join(root,"package-lock.json"),join(candidate,"package-lock.json"))
  assert.equal(pkg.version,"0.3.0-preview.12")
  install(candidate);load(candidate)
  for(const f of ["authoring/sense/predict-clock.js","test/FieldCheck.cs","experiments/office/Fixture.cs",
    "authoring/runtime/automatic.py","authoring/runtime/modes.js","experiments/auto-sampler/windows.mjs","experiments/auto-sampler/audit.py","native/SheetReview.cs","native/Delivery.cs","native/DeliveryForm.cs","authoring/delivery-session.js","test/DeliveryCheck.cs","native/TurnGate.cs","native/ReceiptHistory.cs","authoring/field.js","authoring/business.js"])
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
  console.log(JSON.stringify({from:"0.3.0-preview.11",to:pkg.version,files:pkg.entryCount,cleanInstall:true,stagedUpgrade:true,sourceRollback:true,hostProfileChanged:false}))
}finally{
  rmSync(work,{recursive:true,force:true,maxRetries:6,retryDelay:200})
}
