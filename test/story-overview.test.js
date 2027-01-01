import {execFile} from "node:child_process"
import {promisify} from "node:util"
import {compile} from "../bridge.js"
import {test} from "node:test"
import assert from "node:assert/strict"

test("Windows: wide history preserves sparse transients and bounds its frame pool and sheet",
  {skip:process.platform!=="win32",timeout:32000},async()=>{
    const {exe,clear}=await compile("--overview-check")
    try{
      const r=await promisify(execFile)(exe,[],{windowsHide:true,timeout:22000})
      const proof=JSON.parse(r.stdout);assert.equal(proof.ok,true)
      assert.ok(proof.events>=4 && proof.candidates<=240)
      assert.equal(proof.adaptive,9)
      assert.equal(proof.pixelCases,320)
    }finally{await clear()}
  })
