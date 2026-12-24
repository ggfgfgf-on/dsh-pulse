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
      apply:scope=>pulse.installPulse(scope,options.openPanel,options.modelOptions)}:pulse)
    const agent={id:sessionId}
    const def=ctx.tools.get("pulse_skill",agent)
    if (!def) throw Error("pulse_skill failed to register")
    return {
      agent,ctx,plugin,def,
      async sense(argumentsObject){
        const response=await testkit.executeModelToolFixture(ctx,{agent,callId:randomUUID(),name:"pulse_sense",arguments:argumentsObject,signal:AbortSignal.timeout(6000)})
        if(response.isError)throw Error("pulse_sense rejected the fixture")
        return response.value
      },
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
