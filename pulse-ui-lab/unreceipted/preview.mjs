// Serve one finalized, standalone report for loopback-only browser verification, then close.
import {createServer} from "node:http"
import {createReadStream} from "node:fs"
import {stat} from "node:fs/promises"
import {randomUUID} from "node:crypto"
import {once} from "node:events"
import {pipeline} from "node:stream/promises"
const file=new URL("../../pulse-hybrid/Pulse_重点表速览_47.html",import.meta.url),source=await stat(file),route="/"+randomUUID()+"/preview.html"
if(!source.isFile())throw Error("No report")
let busy=false
const server=createServer(async(req,res)=>{
  if(req.method!=="GET"||req.url!==route||busy){res.writeHead(404).end();return}
  busy=true;res.writeHead(200,{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","Content-Length":source.size,"Connection":"close"})
  try{await pipeline(createReadStream(file),res);console.log("Served",source.size)}catch{process.exitCode=1}finally{server.close()}
})
server.listen(0,"127.0.0.1");await once(server,"listening");console.log("http://127.0.0.1:"+server.address().port+route)
const timer=setTimeout(()=>{server.close();server.closeAllConnections()},160000);timer.unref();await once(server,"close");clearTimeout(timer)
