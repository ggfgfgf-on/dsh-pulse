import {createServer,request} from "node:http"
import {once} from "node:events"
import assert from "node:assert/strict"
const local="127.0.0.1"
export async function endpoint(route){
  const server=createServer({headersTimeout:3000,requestTimeout:4000},async(req,res)=>{
    if(req.socket.remoteAddress!==local||req.url!=="/inventory"||req.method!=="POST"){res.writeHead(404).end();return}
    try{
      const data=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>32768)throw Error("limit");data.push(chunk)}
      if(!req.complete)return res.destroy()
      const answer=await route(JSON.parse(Buffer.concat(data).toString("utf8")),res)
      if(answer==null||res.destroyed)return
      const body=Buffer.from(JSON.stringify(answer));res.writeHead(200,{"Content-Type":"application/json","Content-Length":body.length,"Connection":"close"});res.end(body)
    }catch{if(!res.destroyed)res.writeHead(400).end()}
  })
  server.on("clientError",(_,socket)=>socket.destroy());server.listen(0,local);await once(server,"listening")
  return {port:server.address().port,async close(){const done=once(server,"close");server.close();server.closeAllConnections();await done}}
}
export function exchange(port,message,mode="normal"){
  assert.ok(Number.isInteger(port)&&port>0&&port<=65535)
  const body=Buffer.from(JSON.stringify(message));assert.ok(body.length<32768)
  return new Promise(resolve=>{
    let settled=false
    function end(result){if(settled)return;settled=true;clearTimeout(timer);resolve(result)}
    const req=request({host:local,port,path:"/inventory",agent:false,method:"POST",headers:{"Content-Type":"application/json","Content-Length":body.length,"Connection":"close"}},res=>{
      const chunks=[];let count=0
      res.on("aborted",()=>end({error:"truncated"}));res.on("error",()=>end({error:"truncated"}))
      res.on("data",chunk=>{count+=chunk.length;if(count>65536)return res.destroy();chunks.push(chunk)})
      res.on("end",()=>{
        if(!res.complete||Number(res.headers["content-length"])!==count||res.statusCode!==200)return end({error:"truncated"})
        try{end({value:JSON.parse(Buffer.concat(chunks).toString("utf8"))})}catch{end({error:"truncated"})}
      })
    })
    const timer=setTimeout(()=>{end({error:"timeout"});req.destroy()},mode==="deadline"?120:3000)
    req.on("error",()=>end({error:"closed"}))
    if(mode==="half"){req.on("socket",socket=>socket.once("connect",()=>{req.write(body.subarray(0,Math.floor(body.length/2)),()=>req.destroy())}));return}
    req.end(body)
  })
}

// The only upstream is the isolated inventory child. Failure choices stay outside the business protocol.
export async function gateway(port){
  let upstream=port,fault=null,delayed=null,old=null,previous=null,lastDelivery=null;const log=[]
  const send=async(message,mode)=>{const rx=await exchange(upstream,message,mode);return rx}
  const proxy=await endpoint(async(message,res)=>{
    const m=fault??"normal";fault=null;const note={kind:message.op,mode:m,request:message.request,step:message.packet?.step??0,fence:message.fence??0};log.push(note)
    if(m==="down"||m==="drop"){res.destroy();return}
    if(m==="hold"){assert.ok(!delayed);delayed=message;res.destroy();return}
    if(m==="past"||m==="lagged"){const cached=previous??old;assert.ok(cached);note.reply="cache";note.version=cached.version;return m==="past"?cached:{...cached,request:message.request}}
    if(message.op==="deliver")lastDelivery=message
    const rx=await send(message,m==="half"?"half":"normal")
    if(rx.error){note.upstream=rx.error;res.destroy();return}
    note.reply=rx.value.status;note.version=rx.value.version
    if(message.op==="read"){previous=old;old=rx.value}
    if(m==="cut"){res.destroy();return}
    if(m==="partial"){
      const all=Buffer.from(JSON.stringify(rx.value));res.writeHead(200,{"Content-Length":all.length,"Content-Type":"application/json"})
      res.write(all.subarray(0,Math.max(1,all.length>>1)),()=>res.destroy());return
    }
    if(m==="timeout"){await new Promise(done=>{const t=setTimeout(done,220);res.once("close",()=>{clearTimeout(t);done()})});return rx.value}
    return rx.value
  })
  return {port:proxy.port,log,arm(mode){assert.ok(!fault);fault=mode},setPort(v){upstream=v},async release(){
    assert.ok(delayed);const v=delayed;delayed=null;const rx=await send(v,"normal");assert.ok(rx.value)
    log.push({kind:v.op,step:v.packet.step,mode:"late",request:v.request,fence:v.fence,reply:rx.value.status,version:rx.value.version});return rx.value.status
  },async replay(){
    const v=lastDelivery;assert.ok(v);const answer=await send(v,"normal");assert.ok(answer.value)
    log.push({kind:"deliver",step:v.packet.step,mode:"duplicate",fence:v.fence,request:v.request,reply:answer.value.status,version:answer.value.version});return answer.value.status
  },async close(){await proxy.close()}}
}
