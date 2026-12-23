// Test host for a DSH source checkout. No profile plugin or user session is opened.
import { createRequire } from "node:module"
import { resolve, join } from "node:path"
import { pathToFileURL } from "node:url"
import { randomUUID } from "node:crypto"
import assert from "node:assert/strict"
import {tmpdir} from "node:os"
import {basename,dirname} from "node:path"
import {readFile} from "node:fs/promises"
const root48=process.cwd();assert.equal(dirname(root48),tmpdir());assert.match(basename(root48),/^pulse49-host-[A-Za-z0-9_-]+$/)
const pulse=await import(pathToFileURL(join(root48,"index.js")))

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

const manifest=JSON.parse(await readFile("package.json"));assert.equal(pulse.name,"pulse-local-loop");assert.equal(manifest.version,"0.3.0-personal.1")
assert.match(await readFile("cordis.patch.yml","utf8"),/name: dsh-pulse/)
const archive=JSON.parse(await readFile(new URL("../unreceipted/probe.json",import.meta.url)))
const session=randomUUID();const host=await open(join(root48,"trial"),"fixture:zip",session,{openPanel:async()=>{throw Error("panel not requested")}})
try {
  const call=async args=>{const x=await testkit.executeModelToolFixture(host.ctx,{agent:host.agent,callId:randomUUID(),name:"pulse_rule",arguments:args,signal:AbortSignal.timeout(4000)});assert.ok(!x.isError, x.error?.message);return x.value}
  const guide=await call({action:"list"});assert.ok(guide.guide.includes("outcomeProbe"))
  for(const t of Object.values(archive.calls))assert.deepEqual(await call({action:"outcomeProbe",sample:t.sample}),t.output)
  const names=["pulse_skill","pulse_chain","pulse_sense","pulse_rule"];for(const k of names)assert.ok(host.ctx.tools.get(k,host.agent))
  console.log(JSON.stringify({calls:Object.keys(archive.calls).length,version:manifest.version,registered:names,mounted:true,profile:false}))
}finally{await host.close()}
