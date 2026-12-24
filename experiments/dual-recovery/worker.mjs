// Line protocol only for the isolated experiment. No registered host tool or arbitrary path input.
import assert from "node:assert/strict"
import {basename,dirname,resolve,join} from "node:path"
import {tmpdir} from "node:os"
import {createInterface} from "node:readline"
import {SaveGuard} from "../../authoring/save-guard.js"
import {recoverDocument} from "../../authoring/recover-document.js"
import {FileWitness} from "../../authoring/file-witness.js"

const storage=process.cwd(),folder=dirname(storage)
assert.ok(dirname(folder)===resolve(tmpdir())&&/^pulse-gap-[a-zA-Z0-9_-]+$/.test(basename(folder)))
assert.match(basename(storage),/^dual-[0-9]{1,2}$/)
const serial=Number(basename(storage).slice(5))
const input=createInterface({input:process.stdin,crlfDelay:Infinity})[Symbol.asyncIterator]()
const send=packet=>process.stdout.write(JSON.stringify(packet)+"\n")
async function receive(){
  const line=await input.next();assert.ok(!line.done&&line.value.length<9000);return JSON.parse(line.value)
}
const allowed=new Set(["unrecognized-file","path-replaced","unsealed-save","retired-file","binding-changed",
  "intent-changed","proof-mismatch","already-reserved","wrong-query","expired-ticket"])

async function witness(){
  const db=new FileWitness(folder,{storage})
  let ticket,original
  try{
    while(true){
      const {kind,name,i,response,query}=await receive()
      if(kind==="quit"){send({ok:true});break}
      assert.ok(["xlsx","docx"].some(ext=>["sample","alias","rename"].some(s=>name===s+serial+"."+ext)))
      try{
        switch(kind){
          case "enroll":send(db.enroll(name,{owner:7,revision:1}));break
          case "identify":send(db.identify(name));break
          case "reserve":ticket=db.reserve(name,i);original=i;send({reserved:true});break
          case "seal":{
            assert.equal(response.serial,serial);assert.equal(response.key,original.key)
            assert.equal(response.instance,original.instance);assert.equal(response.before,original.before)
            db.seal(ticket,{...original,state:"applied",observed:response.observed,changes:1,afterRevision:original.revision+1})
            send({sealed:true});break
          }
          case "publish":send({published:db.publish(name,i)});break
          case "resolve":send(db.resolve(name,i,query));break
          case "transfer":db.takeOver(i.binding.instance,i.owner);send({owner:i.owner+1});break
          default:throw Error("unexpected test message")
        }
      }catch(error){if(!allowed.has(error.code))throw error;send({blocked:error.code})}
    }
  }finally{db.close()}
}

async function controller(){
  const guard=new SaveGuard(join(storage,"controller.sqlite"))
  const call=async(kind,value)=>{send({kind,value});return receive()}
  const adapter={read:()=>call("read"),dispatch:i=>call("dispatch",i),resolve:({signal,...q})=>call("resolve",q)}
  try{
    while(true){
      const {kind,job}=await receive()
      if(kind==="quit"){send({ok:true});break}
      assert.ok(["issue","recover","renamed"].includes(kind))
      const result=kind==="recover"?await recoverDocument(guard,job,{
        identify:()=>call("identify"),read:({revision})=>call("read",revision),resolve:adapter.resolve
      }):await guard.run({...job,adapter,approve:i=>call("approve",i)})
      send({kind:"status",result})
    }
  }finally{guard.close()}
}
send({started:process.argv[2],pid:process.pid})
if(process.argv[2]==="witness")await witness()
else if(process.argv[2]==="controller")await controller()
else throw Error("test role required")
await input.return()
