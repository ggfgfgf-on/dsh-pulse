// Test host for a DSH source checkout. No profile plugin or user session is opened.
import { createRequire } from "node:module"
import { resolve, join } from "node:path"
import { pathToFileURL } from "node:url"
import { randomUUID } from "node:crypto"
const pulse=await import(pathToFileURL(resolve(process.cwd(),"index.js")))

const cli = process.env.DSH_INSTALL_DIR
const packages = resolve(cli, "../../packages")
const req = createRequire(join(cli, "package.json"))
const {Context} = req("@deepseek-ai/cordis")
const load = part => import(pathToFileURL(join(packages,part,"lib/index.js")))
const [persisted,projection,prompt,tools,native,commands,storage,json,domain,testkit] = await Promise.all([
  "session/session-data-persisted", "session/session-projection", "core/system-prompt", "core/tools",
  "core/tool-registry-native", "interaction/commands", "storage/storage", "storage/storage-json",
  "storage/storage-domain", "test-support/tool-testkit"
].map(load))

export async function open(root, workspaceRoot="fixture:read-only", sessionId=randomUUID(), options={}) {
  const ctx = new Context()
  try {
    for (const mod of [persisted,projection,prompt,tools]) await ctx.plugin(mod.default)
    ctx.tools.setRoot(new native.NativeToolRegistry())
    await ctx.plugin(commands.CommandRuntime)
    await ctx.plugin(storage.default)
    await ctx.plugin(json,{root})
    await ctx.plugin(domain,{backend:"json",routes:{}})
    // Only workspace attribution is stubbed; no fixture code or oracle enters the plugin.
    ctx.provide("workspaceFiles", {async scopeOf(id) {return {sessionId:id,workspaceRoot}}})
    if(options.images)await ctx.plugin((await load("attachment/attachment-local")).default,{dshHome:root})
    const plugin=await ctx.plugin(options.openPanel?{name:pulse.name,inject:pulse.inject,
      apply:scope=>pulse.installPulse(scope,options.openPanel)}:pulse)
    const agent={id:sessionId}
    const def=ctx.tools.get("pulse_skill",agent)
    if (!def) throw Error("pulse_skill failed to register")
    return {
      agent,ctx,plugin,def,
      async call(args,signal=new AbortController().signal) {
        const response=await testkit.executeModelToolFixture(ctx,{agent,callId:randomUUID(),name:def.name,arguments:args,signal})
        if (response.isError) throw Error(response.error?.message ?? JSON.stringify(response).slice(0,500))
        return response.value
      },
      close:()=>ctx.fiber.dispose()
    }
  } catch(error) {
    await ctx.fiber.dispose()
    throw error
  }
}

export async function hostAt(dir,workspace="fixture:verify",session=randomUUID()){
  const host=await open(dir,workspace,session),{ctx,agent}=host
  const tool=async(name,args,signal=AbortSignal.timeout(10000))=>{
    const calls=[{type:"tool-call",id:randomUUID(),name,arguments:JSON.stringify(args)}]
    const row=(await ctx.tools.execute({agent,signal,calls})).results[0].result
    if(row.isError)throw Error(row.error?.message??"tool rejected")
    return row.value
  }
  const command=rawInput=>ctx.commands.find(agent,"pulse").handler({agent,rawInput,signal:AbortSignal.timeout(5000)})
  return {...host,tool,command}
}
