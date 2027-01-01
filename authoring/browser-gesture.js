// One ordered input channel per Page. Finishing a run is not proof that the
// driver drained. A fresh binding must respect the same in-flight commands.
const channels=new WeakMap()
export function driverBusy(page){return channels.has(page)}
export const releaseGraceMs=120

export async function deliverGesture(page,valid,active,{key,x,y,gesture,hold,expires,finishBy,feedback}){
  if(driverBusy(page))throw Error("driver-busy")
  const channel={pending:0,closed:false,unsafe:false}
  channels.set(page,channel)
  const delivery={phase:"move",release:"not-needed"}
  const now=()=>performance.now()
  function drain(){
    if(channel.closed&&!channel.pending&&!channel.unsafe)channels.delete(page)
  }
  // Late driver completions only drain the fence. Never continue a timed-out
  // operation, retry a press, or interpret its late resolution as a receipt.
  function command(method,until,send){
    const release=method==="up"
    if(!release){valid();active.throwIfAborted();if(now()>=until)throw Error("driver-timeout")}
    const result=Promise.withResolvers()
    let timer,finished=false
    function settle(error){
      if(finished)return
      finished=true;clearTimeout(timer);active.removeEventListener("abort",interrupt)
      if(error)result.reject(Error(error));else result.resolve()
    }
    function arm(ms){
      clearTimeout(timer);timer=setTimeout(()=>settle("driver-timeout"),Math.max(1,Math.ceil(ms)))
    }
    function interrupt(){
      if(release)arm(Math.min(releaseGraceMs,until-now()))
      else settle("interrupted")
    }
    arm(until-now())
    if(active.aborted)interrupt();else active.addEventListener("abort",interrupt,{once:true})
    channel.pending++
    function complete(ok){
      channel.pending--
      // A failed release cannot be disproved by reviewing the business result.
      if(!ok&&release)channel.unsafe=true
      drain();settle(!ok?"driver-error":now()>until?"driver-timeout":null)
    }
    try{Promise.resolve(send()).then(()=>complete(true),()=>complete(false))}
    catch{complete(false)}
    return result.promise
  }
  try{
    await command("move",Math.min(expires,finishBy,now()+800),()=>{if(gesture==="move")feedback?.commit();return page.mouse.move(x,y)})
    valid()
    if(now()>=expires)throw Error("stale")
    if(gesture==="tap"){
      if(hold&&now()+hold>=finishBy)return {key,applied:false,reason:"hold-budget",delivery}
      delivery.phase="down"
      try{
        await command("down",Math.min(finishBy-hold,now()+800),()=>{
          delivery.release="required";return page.mouse.down()
        })
        valid()
        if(hold){
          delivery.phase="hold"
          if(now()+hold>=finishBy)throw Error("driver-timeout")
          await new Promise((resolve,reject)=>{
            const timer=setTimeout(done,hold)
            const watch=hold>40?setInterval(()=>{
              try{valid()}catch(e){clean();reject(e)}
            },40):null
            function clean(){clearTimeout(timer);clearInterval(watch);active.removeEventListener("abort",done)}
            function done(){clean();resolve()}
            if(active.aborted)done();else active.addEventListener("abort",done,{once:true})
          })
          valid()
        }
        delivery.phase="up"
      }finally{
        if(delivery.release==="required"){
          // Send once on the same ordered connection even when down never replied.
          delivery.release="unconfirmed"
          await command("up",Math.min(finishBy,now()+800),()=>{if(delivery.phase==="up")feedback?.commit();return page.mouse.up()})
          delivery.release="confirmed"
        }
      }
    }
    valid();return {key,applied:true,delivery:{...delivery,phase:"delivered"}}
  }catch(e){
    const reason=["driver-timeout","hold-budget"].includes(e?.message)?e.message:"input-uncertain"
    return {key,applied:false,reason,delivery}
  }finally{channel.closed=true;drain()}
}
