import { open } from "./host.mjs"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"

const {renderToolsSdk}=await import(pathToFileURL(resolve(process.env.DSH_INSTALL_DIR,"../../packages/core/tool-registry-ptc/lib/index.js")))
const root=await mkdtemp(join(tmpdir(),"pulse-sdk-check-"))
const host=await open(root)
try {
  const project=({name,description,parameters,output})=>({name,description,parameters,output:output.schema})
  const entries=host.ctx.tools.getAll(host.agent).filter(d=>d.name.startsWith("pulse_")).map(project)
  const old=entries.filter(t=>t.name==="pulse_control").map(d=>({...d,description:"查看、停止或关闭用户从 /pulse 打开的本会话面板。不能开启设备、授权或提交操作。"}))
  const before=renderToolsSdk(old),after=renderToolsSdk(entries)
  if(!after.includes("pulse_skill:")||!after.includes("probe"))throw Error("missing SDK binding")
  console.log(JSON.stringify({before,after}))
} finally {
  await host.close()
  await rm(root,{recursive:true,force:true})
}
