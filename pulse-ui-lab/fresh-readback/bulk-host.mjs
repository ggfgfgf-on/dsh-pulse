import {hostAt} from "./host.mjs"
import {createInterface} from "node:readline"
import {tmpdir} from "node:os"
import {basename,dirname,join} from "node:path"
import {realpathSync} from "node:fs"
import assert from "node:assert/strict"
const cwd=realpathSync(process.cwd());assert.equal(dirname(cwd),realpathSync(tmpdir()));assert.match(basename(cwd),/^pulse51-app-[A-Za-z0-9_-]+$/)
const host=await hostAt(join(cwd,"verify-office")),input=createInterface({input:process.stdin,crlfDelay:Infinity})[Symbol.asyncIterator]()
const send=x=>process.stdout.write(JSON.stringify(x)+"\n")
const recv=async()=>{const r=await input.next();assert.ok(!r.done);return JSON.parse(r.value)}
send({ready:true})
try{for(;;){
 const q=await recv();if(q.action==="close")break
 const {binding,intent,path}=q;let queries=0,cleanup=Promise.resolve()
 const ask=async kind=>{assert.ok(++queries<=5);send({request:kind});return recv()}
 const read=async()=>({binding,...await ask("app")})
 const adapter={binding,verification:{...intent,clock:"local"},read,
   async resolveOperation({challenge}){return {...intent,binding,challenge,...await ask("file")}}
 }
 if(path==="window"||path==="bulk")adapter.openReadWindow=async()=>{
   const result=await ask("begin");assert.ok(result.opened)
   return {read,close(){cleanup=ask("end");return cleanup.then(v=>({binding,...v}))}}
 }
 const drop=host.ctx.get("pulseObservations").registerReader({name:"office",verification:true,open:async()=>adapter})
 try{const result=await host.command("verify api office");await cleanup;send({result,queries})}finally{drop()}
}}finally{await host.close();process.stdin.destroy()}
