// Run the real single-frame decoder against in-memory, local-only service doubles.
import {createInterface} from "node:readline"
import {createHash} from "node:crypto"
import {setTimeout as delay} from "node:timers/promises"
import {makeSightPlanner} from "../../dsh-pulse/visual/host.js"

let fixture, response, digest
const services={
  attachments:{async saveImage({data,mediaType}){
    if(mediaType!=="image/jpeg" || data.length<4)throw Error("bad fixture")
    digest=createHash("sha256").update(data).digest("hex")
    return {attachmentId:"offline"}
  }},
  llm:{async *stream({messages,signal}){
    if(messages.length!==1 || messages[0].content.length!==2)throw Error("unexpected request")
    const {line,ms}=fixture
    if(ms)await delay(ms,undefined,{signal})
    yield {type:"text-delta",index:0,text:line.slice(0,4)}
    yield {type:"text-delta",index:0,text:line.slice(4)}
    yield {type:"finish",reason:{kind:"stop"}}
  }}
}
const local={id:"local",model:{current:()=>({provider:"fixture",model:"script"})}}
const planner=makeSightPlanner({get:k=>services[k]},local,v=>{response=v})
process.stdout.write("ready\n")
for await(const line of createInterface({input:process.stdin,crlfDelay:Infinity})){
  const request=JSON.parse(line)
  fixture=request.fixture;response=digest=null
  await planner.receive(request.sight)
  process.stdout.write(JSON.stringify({response,digest})+"\n")
}
planner.cancel()
