import {createInterface} from "node:readline"
import {inspectOutcome} from "../../dsh-pulse/authoring/outcome-preview.js"
import assert from "node:assert/strict"

const reader=createInterface({input:process.stdin,crlfDelay:Infinity});const send=o=>process.stdout.write(JSON.stringify(o)+"\n")
let offer=null
send({ready:true,pid:process.pid})
for await(const text of reader){
 const q=JSON.parse(text);if(q.action==="close")break
 const ctx={workspace:"lab",session:q.session,subject:q.id,frame:"read1",revision:q.revision??1}
 const sample={context:ctx,kind:"set",before:"Draft",wanted:"Ready",application:q.observed,file:q.file,others:"same",binding:"same",dispatch:"uncertain",signal:q.signal}
 const result=inspectOutcome({action:"outcomeProbe",sample});assert.ok(!result.actionable&&!result.canResend&&result.attribution==="unproven")
 if(q.action==="review"){
   offer=result.canAdopt&&q.settled?{...ctx,observed:q.observed,version:q.revision}:null
   send({status:result.result,reason:result.reason,canOffer:!!offer,canResend:false});continue
 }
 assert.equal(q.action,"choice");const previous=offer;offer=null;let status="expired",ifValueOnly=false
 if(previous&&previous.session===q.session&&previous.subject===q.id){
   if(q.choice==="stop")status="stopped"
   else if(q.observed!==previous.observed||q.file!==q.observed||q.signal!=="run")status="conflict"
   else{
     ifValueOnly=true
     if(q.revision==null||previous.version==null)status="unversioned"
     else if(q.revision!==previous.version)status="stale"
     else {const {version,...d}=previous;const v=inspectOutcome({action:"outcomeProbe",sample:{...sample,decision:{...d,choice:"adopt"}}});status=v.result;assert.equal(status,"adopted")} 
   }
 }
 send({status,ifValueOnly,actionable:false,canResend:false})
}
