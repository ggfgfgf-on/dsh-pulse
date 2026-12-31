import {readFileSync} from "node:fs"

const {name,version,engines}=JSON.parse(readFileSync(new URL("../package.json",import.meta.url),"utf8"))

// Resolve relative to the loaded plugin, never the requesting workspace or its node_modules.
export function sdkInfo(){
  return {name,version,node:engines.node,specifier:name+"/sdk",moduleUrl:new URL("./sdk.js",import.meta.url).href,
    runtime:"external-node",authorized:false,dispatched:false,
    usage:"在同机 Node 进程用 await import(moduleUrl)。launchEdge 新建隔离页（需本机 Edge），或由集成方提供页面。pageSource 绑定限额和审批；browserRunner().runJS 接收本地 step 函数。此查询不运行脚本、不授予窗口或页面。",
    guideUrl:new URL("../GUIDE.zh.md",import.meta.url).href}
}
