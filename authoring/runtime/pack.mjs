import {createHash,randomUUID} from "node:crypto"
import {readFileSync} from "node:fs"
import {lstat,mkdir,readFile,rename,unlink,writeFile} from "node:fs/promises"
import {fileURLToPath} from "node:url"
import {join,resolve} from "node:path"

export const catalog=JSON.parse(readFileSync(new URL("./catalog.json",import.meta.url),"utf8"))
export const modelStore=fileURLToPath(new URL("../../.pulse-models/",import.meta.url))
export const packPath=join(modelStore,catalog.name)
const sha=b=>createHash("sha256").update(b).digest("hex")
export async function inspectPack(path=packPath){
  try{
    const stat=await lstat(path)
    if(!stat.isFile()||stat.isSymbolicLink()||stat.size!==catalog.bytes)return "integrity"
    return sha(await readFile(path))===catalog.sha256?"ready":"integrity"
  }catch(e){return e.code==="ENOENT"?"missing":"unreadable"}
}

// The catalog is the allow-list. Never extract caller-supplied files or overwrite an unrecognized version.
export async function manage(action,input,store=modelStore){
  const target=join(store,catalog.name),previous=join(store,catalog.name+".previous")
  if(action==="status")return {version:catalog.version,state:await inspectPack(target),previous:await inspectPack(previous)}
  if(!["install","off","rollback"].includes(action))throw Error("action")
  await mkdir(store,{recursive:true})
  if((await lstat(store)).isSymbolicLink())throw Error("store")
  const lock=join(store,".lock"),tmp=join(store,randomUUID()+".tmp")
  await writeFile(lock,"",{flag:"wx"})
  try{
    const state=await inspectPack(target),backup=await inspectPack(previous)
    if(action==="install"){
      if(!input||await inspectPack(input)!=="ready")throw Error("integrity")
      if(state==="ready")return "ready"
      if(state!=="missing")throw Error("occupied")
      const data=await readFile(input);if(sha(data)!==catalog.sha256)throw Error("integrity")
      await writeFile(tmp,data,{flag:"wx",flush:true});await rename(tmp,target)
    }else if(action==="off"){
      if(state!=="ready"||!["missing","ready"].includes(backup))throw Error("no-current")
      if(backup==="ready")await unlink(target);else await rename(target,previous)
    }else{
      if(backup!=="ready"||state!=="missing")throw Error("no-previous")
      await rename(previous,target)
    }
    return await inspectPack(target)
  }finally{await unlink(tmp).catch(()=>{});await unlink(lock)}
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [action,input]=process.argv.slice(2)
  try{
    if(process.argv.length!==(action==="install"?4:3))throw Error("usage")
    const outcome=await manage(action,input);console.log(JSON.stringify(outcome))
  }catch{
    console.error("模型包未变更或不可用。用法：node authoring/runtime/pack.mjs status | install <配套 ZIP> | off | rollback。请核对版本、校验值和目录权限。")
    process.exitCode=1
  }
}
