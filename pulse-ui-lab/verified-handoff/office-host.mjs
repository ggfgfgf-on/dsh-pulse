import {hostAt} from "./host.mjs"
import {createInterface} from "node:readline"
import {tmpdir} from "node:os"
import {basename,dirname,join} from "node:path"
import {realpathSync} from "node:fs"
import assert from "node:assert/strict"
const cwd=realpathSync(process.cwd());assert.equal(dirname(cwd),realpathSync(tmpdir()));assert.match(basename(cwd),/^pulse47-app-[A-Za-z0-9_-]+$/)
const host=await hostAt(join(cwd,"verify-office")),input=createInterface({input:process.stdin,crlfDelay:Infinity})[Symbol.asyncIterator]()
const send=x=>process.stdout.write(JSON.stringify(x)+"\n")
const recv=async()=>{const r=await input.next();assert.ok(!r.done);return JSON.parse(r.value)}
send({ready:true})
try{for(;;){
 const q=await recv();if(q.action==="close")break
 const {binding,intent}=q;let queries=0
 const ask=async kind=>{assert.ok(++queries<=3);send({request:kind});return recv()}
 const drop=host.ctx.get("pulseObservations").registerReader({name:"office",verification:true,open:async()=>({
   binding,verification:{...intent,clock:"local"},async read(){return {binding,...await ask("app")}},
   async resolveOperation({challenge}){return {...intent,binding,challenge,...await ask("file")}}
 })})
 try{const result=await host.command("verify api office");send({result,queries})}finally{drop()}
}}finally{await host.close();process.stdin.destroy()}
