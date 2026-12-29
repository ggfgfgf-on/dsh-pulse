import {compile} from "../../bridge.js"
import {promisify} from "node:util"
import {execFile} from "node:child_process"
import assert from "node:assert/strict"
import {mkdir,writeFile} from "node:fs/promises"
const {exe,clear}=await compile("--turn-check")
try{
  const {stdout}=await promisify(execFile)(exe,[],{windowsHide:true,timeout:6000})
  const data=JSON.parse(stdout.trim());assert.equal(data.checkedCount,20);assert.equal(data.windows,32);assert.equal(data.modelCalls+data.authorized,0);console.log(JSON.stringify(data))
  if(process.argv.includes("--record")){
    const dir=new URL("../../results/field-63/",import.meta.url);await mkdir(dir,{recursive:true})
    await writeFile(new URL("turn-order.json",dir),JSON.stringify(data,null,2)+"\n",{flag:"wx"})
  }
}finally{await clear()}
