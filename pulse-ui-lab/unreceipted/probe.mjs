import {open} from "../authoring/host.mjs"
import {mkdtemp,rm,readFile,writeFile} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join,dirname,basename} from "node:path"
import {randomUUID} from "node:crypto"
import assert from "node:assert/strict"
const dir=await mkdtemp(join(tmpdir(),"pulse47-probe-"))
const ctx={workspace:"lab",session:"sessionA",subject:"note",frame:"read1",revision:1}
const s={context:ctx,kind:"set",before:"old",wanted:"Ready",application:"Ready",file:"Ready",binding:"same",others:"same",dispatch:"uncertain",signal:"run"}
const adopt={...ctx,choice:"adopt",observed:"Ready"},stop={...adopt,choice:"stop"}
const matrix=[
  ["current","ambiguous",{}],["adopt","adopted",{decision:adopt}],["stop","declined",{decision:stop}],
  ["changed","drift",{file:"New",application:"New",decision:adopt}],["old","unchanged",{file:"old",application:"old"}],
  ["expired","expired",{context:{...ctx,session:"sessionB"},decision:adopt}],["view","expired",{context:{...ctx,frame:"read2"},decision:adopt}],
  ["count","irreversible",{kind:"increment",before:"10",wanted:"11",application:"11",file:"11",decision:{...adopt,observed:"11"}}],
  ["countReturned","irreversible",{kind:"increment",before:"10",wanted:"11",application:"11",file:"11",dispatch:"returned"}],
  ["disagree","disagreement",{file:"old"}],["declineConflict","disagreement",{file:"old",decision:stop}],
  ["missing","missing",{file:null}],["binding","binding",{binding:"duplicate"}],["foreign","other_fields",{others:"changed"}],
  ["retarget","changed_goal",{signal:"change"}],["hold","stopped",{signal:"stop"}],["before","arrived",{dispatch:"none"}],
  ["present","preexisting",{dispatch:"none",before:"Ready"}],["normal","returned",{dispatch:"returned"}],
  ["confirm","fresh_required",{dispatch:"none",application:"old",file:"old"}]
]
let host;try{
  host=await open(dir,"fixture:ordinary",randomUUID(),{openPanel:async()=>{throw Error("not needed")}})
  const tool=host.ctx.tools.get("pulse_rule",host.agent),call=args=>tool.execute(args,{agent:host.agent,signal:AbortSignal.timeout(3000)})
  assert.ok((await call({action:"list"})).guide.includes("outcomeProbe"));const calls={}
  for(const [id,why,diff] of matrix){
    const sample={...s,...diff},output=await call({action:"outcomeProbe",sample});assert.equal(output.reason,why,id)
    assert.equal(output.canAdopt,id==="current");assert.ok(output.simulation&&!output.canResend&&!output.actionable&&output.attribution==="unproven")
    calls[id]={sample,output}
  }
  assert.match(calls.declineConflict.output.notice,/拒绝/);const report={environment:"isolated",calls}
  if(process.argv[2]==="record")await writeFile("probe.json",JSON.stringify(report,null,1)+"\n",{flag:"wx"});else assert.deepEqual(report,JSON.parse(await readFile("probe.json")))
  console.log("isolated",matrix.length,"read-only outcomes")
}finally{await host?.close();assert.equal(dirname(dir),tmpdir());assert.match(basename(dir),/^pulse47-probe-[a-zA-Z0-9]{6}$/);await rm(dir,{recursive:true,force:true,maxRetries:3})}
