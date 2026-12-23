// Disposable read-only replay service. Only fixture control messages can switch scenarios.
import {DatabaseSync} from "node:sqlite"
import {createServer} from "node:http"
import {once} from "node:events"
import {realpathSync} from "node:fs"
import {tmpdir} from "node:os"
import {basename,dirname,join} from "node:path"
import {setTimeout as wait} from "node:timers/promises"
import assert from "node:assert/strict"
const root=realpathSync(process.cwd());assert.equal(dirname(root),realpathSync(tmpdir()));assert.match(basename(root),/^pulse-51-[a-zA-Z0-9]{6}$/)
const state=new DatabaseSync(join(root,"fixture.sqlite"),{readOnly:true}),ledger=new DatabaseSync(join(root,"fixture.sqlite"),{readOnly:true})
const streamId="boot"+process.argv[2];let seq=0,first=null,count=0
const now=()=>Number(process.hrtime.bigint())/1e6
const server=createServer(async(req,res)=>{
  try{
    if(req.method!=="GET"||!["/snapshot","/journal"].includes(req.url)||++count>5000){res.writeHead(404).end();return}
    const q=req.headers["x-probe"],route=req.url.slice(1),control=state.prepare("SELECT * FROM setup").get(),k=control.scenario
    assert.ok(typeof q==="string"&&q.length<=40)
    const local=route==="snapshot",stage=Number(req.headers["x-stage"]),id=String(req.headers["x-turn"])
    if(stage===1){first=null;if(k==="reused"&&id==="2")seq=0}
    if(k==="lost"&&!local){req.socket.destroy();return}
    if(k==="jitter")await wait([0,3,6,2][stage])
    if(k==="late"&&!local)await wait(120)
    const observed=(local?state:ledger).prepare(local?"SELECT * FROM current":"SELECT * FROM receipt WHERE operation=?")
    let row=local?observed.get():observed.get(control.operation)
    const base=k==="shift"?1_000_000_000:control.seed*13
    const jump=stage>1?(k==="jump"?2000:k==="back"?-2000:0):0
    const at=now()+base+jump
    let sampleMs=at-(k==="staleSample"&&stage===1?60:0);seq+=k==="gap"?7:1
    let sequence=seq,challenge=q
    if(stage===1)first={row,challenge:q,sequence:seq}
    if(stage===2&&k==="duplicate")sequence=first.sequence
    if(stage===2&&k==="outOfOrder")sequence=first.sequence-1
    if(stage===3&&(k==="cached"||k==="mask")){
      row=first.row
      if(k==="cached")challenge=first.challenge;else sequence=first.sequence
    }
    const echo=k==="oldProof"&&stage===2?"12345678-1234-4abc-8def-123456789abc":challenge
    const reading={row,sequence,streamId,challenge,echo,sampleMs,remoteMs:now()+base+jump}
    res.writeHead(200,{"Content-Type":"application/json","Cache-Control":"no-store"});res.end(JSON.stringify(reading))
  }catch{res.writeHead(500).end()}
})
server.listen(0,"127.0.0.1");await once(server,"listening");process.send({port:server.address().port,streamId})
const done=()=>{server.close();server.closeAllConnections()}
process.once("disconnect",done);process.once("message",m=>{if(m==="end")done()})
await once(server,"close");state.close();ledger.close();if(process.connected)process.disconnect()
