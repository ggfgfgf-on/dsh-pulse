// Only the dedicated flash runner invokes this file. One no-retry request per self-drawn JPEG.
import {createHash} from "node:crypto"
import {createInterface} from "node:readline"
import {createRequire} from "node:module"
import {join} from "node:path"
import {makeSightPlanner} from "../../dsh-pulse/visual/host.js"

const model="deepseek-flash"
const endpoint="https://api.deepseek.com/anthropic/v1/messages"
const cleanup=[]
async function officialKey(){
  if(process.env.DEEPSEEK_API_KEY)return process.env.DEEPSEEK_API_KEY
  const req=createRequire(join(process.env.DSH_INSTALL_DIR,"package.json"))
  const {Context,Service}=req("@deepseek-ai/cordis")
  const {LocalCredentialProvider}=req("@deepseek-ai/dsh-credentials-local")
  const provider=new LocalCredentialProvider(new Context(),{watch:false})
  for await(const dispose of provider[Service.init]())cleanup.push(dispose)
  return (await provider.resolve("DEEPSEEK_API_KEY"))?.value
}

async function run(){
  const key=await officialKey()
  if(!key)throw Error("provider unavailable")
  let response, digest, result, jpeg
  const services={
    attachments:{async saveImage({data,mediaType}){
      if(mediaType!=="image/jpeg" || data.length>120000)throw Error("bad fixture")
      digest=createHash("sha256").update(data).digest("hex")
      jpeg=data.toString("base64")
      return {attachmentId:"fixture"}
    }},
    llm:{async *stream({system,messages,signal}){
      const text=messages[0].content[0].text
      const body={model,system,thinking:{type:"disabled"},max_tokens:48,stream:false,
        messages:[{role:"user",content:[{type:"text",text},{type:"image",source:{type:"base64",media_type:"image/jpeg",data:jpeg}}]}]}
      const res=await fetch(endpoint,{method:"POST",redirect:"error",signal,
        headers:{"x-api-key":key,"anthropic-version":"2023-06-01","content-type":"application/json"},
        body:JSON.stringify(body)})
      result.http=res.status
      if(!res.ok)throw Error("provider error")
      const output=await res.json()
      result.model=String(output.model).slice(0,70)
      result.input=output.usage?.input_tokens;result.output=output.usage?.output_tokens
      if(output.stop_reason!=="end_turn" || !Array.isArray(output.content))throw Error("unfinished")
      const chunks=output.content.filter(b=>b.type==="text")
      if(chunks.length!==1 || output.content.some(b=>b.type==="tool_use"))throw Error("unexpected content")
      const line=chunks[0].text
      result.valid=/^(pause|box [0-9]{1,3} [0-9]{1,3} [0-9]{1,3} [0-9]{1,3})$/.test(line.trim())
      if(result.valid)result.line=line.trim()
      yield {type:"text-delta",index:0,text:line}
      yield {type:"finish",reason:{kind:"stop"}}
    }}
  }
  const planner=makeSightPlanner({get:k=>services[k]},{id:"fixture",model:{current:()=>({model,provider:"deepseek-official"})}},
    msg=>{response=msg},10000)
  process.stdout.write("ready\n")
  let count=0
  for await(const line of createInterface({input:process.stdin,crlfDelay:Infinity})){
    if(++count>12)throw Error("request cap")
    const request=JSON.parse(line)
    digest=jpeg=response=null;result={requested:model,http:0,valid:false}
    await planner.receive(request)
    process.stdout.write(JSON.stringify({digest,response,result})+"\n")
  }
  planner.cancel()
}
try{await run()}catch{process.stderr.write("Flash adapter unavailable\n");process.exitCode=1}
finally{for(const dispose of cleanup.reverse())await dispose()}
