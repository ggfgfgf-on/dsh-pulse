import {liveFeed,parseListen} from "../../dsh-pulse-github/authoring/sense/live.js"
import {buildDir,compile} from "../../dsh-pulse-github/authoring/sense/native.js"
import {fileURLToPath} from "node:url"
import {rm,writeFile} from "node:fs/promises"
import assert from "node:assert/strict"
import {basename,dirname,resolve} from "node:path"
import {tmpdir} from "node:os"
const root=await buildDir();const result=[]
try{
  const exe=await compile(root,"PairLab",[fileURLToPath(new URL("./PairLab.cs",import.meta.url))])
  for(const route of ["A","B","C","D","E","F"])for(const filtered of [false,true]){
    let calls=0,child;const native={track(p){child=p;return p}},endpoint=route.repeat(64)
    const options=parseListen("mic pair=100 native"+(filtered?" front=20":""));const source=liveFeed({options,native,exe,endpoint,route:{demo:true}})
    const args={source:"synthetic",mode:"window",durationMs:235,native:true},models={interpret:async(_,track)=>{assert.ok(track.count>2400);calls++;return {role:"evidence",text:"fixture"}}}
    try{
      const out=await source.collect(args,AbortSignal.timeout(3000),models)
      assert.ok(!JSON.stringify(out).includes(endpoint));assert.equal(out.binding,"input-device");assert.ok(out.audioHistory.coverage.complete)
      result.push({route,filtered,calls,packets:out.audioHistory.clock.packets,front:out.audioHistory.front?.status??null,withheld:out.interpretationWithheld??null})
      assert.ok(route!=="F"&&calls===Number(!filtered||route==="A"),JSON.stringify(result.at(-1)))
    }catch(err){
      if(route!=="F")throw err;assert.match(err.message,/discontinuity/);assert.equal(calls,0);result.push({route,filtered,calls,gap:true})
    }finally{await child?.stop();await child?.closed}
  }
  console.log(result.map(t=>[t.route,t.filtered,t.calls,t.front,t.gap]))
  await writeFile("pipe-release.json",JSON.stringify(result,null,1)+"\n",{flag:"wx"})
}finally{assert.equal(dirname(root),resolve(tmpdir()));assert.match(basename(root),/^pulse-sense-[A-Za-z0-9]{6}$/);await rm(root,{recursive:true,force:true,maxRetries:3})}
