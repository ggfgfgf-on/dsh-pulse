import {readFileSync} from "node:fs"

const {name,version,engines}=JSON.parse(readFileSync(new URL("../package.json",import.meta.url),"utf8"))

// Resolve relative to the loaded plugin, never the requesting workspace or its node_modules.
export function sdkInfo(){
  return {name,version,node:engines.node,specifier:name+"/sdk",moduleUrl:new URL("./sdk.js",import.meta.url).href,
    runtime:"external-node",authorized:false,dispatched:false,
    skill:"pulse-continuous",session:"taskSession",capabilities:["windowSession","runStage","verifiedTap","localChoice","anticipate","frameDelta","summarizeStages"],
    usage:"同机 Node 进程按 moduleUrl 导入 SDK；launchEdge 使用隔离页，pageSource 绑定操作范围。受信本地集成直接用 windowSession({hwnd,pid,width,height,signal,check,approve,limit}) 绑定 Windows 窗口，无需自建桥；页面用 taskSession({source,signal})，按决策点调用 runStage({name,effects,steps})，status().efficiency 查批间时间。已有 browserRunner 可直接调用 runJS({source,signal,name,limit,effects,steps})，limit 等于步骤数。每步 locate 用当前图定位、confirm 用新图回读，未就绪返回 null 或 false；可指定 idleMs 和 progress 里程碑。无新证据时停下交接，不要为截图逐次重启或固定等待。已有自定义控制器仍用 step。此查询不执行、不授权。",
    guideUrl:new URL("../GUIDE.zh.md",import.meta.url).href}
}
