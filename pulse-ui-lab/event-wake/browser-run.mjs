// Run through the DSH SDK from a clean headless fixture page. No input outside this tab.
const priorPage=await tools.browser_status({})
if(priorPage.open)throw Error("Need a separate unused controlled browser")
const source=async file=>(await tools.read({file_path:file})).lines.map(x=>x.text).join("\n")
const [html,reader]=await Promise.all([source("pulse-ui-lab/event-wake/actions.html"),source("pulse-ui-lab/visual-discovery/canvas-reader.js")])
const opened=await tools.browser_open({mode:"playwright",headless:true});if(opened.url!=="about:blank")throw Error("scope")
const evaluate=async script=>(await tools.browser_evaluate({script})).result
const results=[]
async function exercise(kind,layout){
  const a=await evaluate("window.begin("+JSON.stringify(kind)+","+layout+");return {ticket:window.permitNow(),start:localRead()}")
  const b=await evaluate("window.change();return localRead()")
  const c=await evaluate("await new Promise(r=>setTimeout(r,55));return {ticket:window.permitNow(),read:localRead()}")
  let status="ready",outputs=[]
  if(!c.ticket.permit)status="cancel"
  else if(a.ticket.instance!==c.ticket.instance||a.ticket.revision!==c.ticket.revision)status="replace"
  else if(!b.xy||!c.read.xy)status=c.read.boxes.length?"duplicate":"gone"
  else if(b.xy.some((v,k)=>Math.abs(v-c.read.xy[k])>2))status="unstable"
  else{
    const [x,y]=c.read.xy;const scope=await evaluate("return {age:performance.now(),url:location.href,active:document.title,ticket:window.permitNow()}")
    if(scope.url!=="about:blank"||scope.active!=="Pulse 28 · 临时回执试验"||x<=0||x>=640||y<=0||y>=400)throw Error("out of scope")
    if(scope.age-c.read.at>500||!scope.ticket.permit||scope.ticket.token!==a.ticket.token||scope.ticket.instance!==a.ticket.instance)throw Error("not current")
    const sent=await tools.browser_mouse({action:"click",x,y});if(!sent.ok)throw Error("dispatch")
    status="pending"
    for(const wait of [0,250]){
      const s=await evaluate("await new Promise(r=>setTimeout(r,"+wait+"));return {read:localRead(),record:window.audit()}");outputs.push(s)
      const receipt=s.record.ledger[0]
      if(s.read.green>c.read.green+60&&receipt&&receipt.token===a.ticket.token&&receipt.revision===a.ticket.revision&&receipt.instance===a.ticket.instance){status="verified";break}
    }
  }
  const final=await evaluate("return window.audit()")
  return {layout,kind,status,a,b,c,outputs,final}
}
try{
  await evaluate("document.open();document.write("+JSON.stringify(html)+");document.close()")
  await evaluate(reader+"\nwindow.localRead=()=>readCanvas(document.querySelector('canvas'));return localRead()")
  const snapshot=await tools.browser_snapshot({});if(snapshot.elements.length!==1||snapshot.elements[0].tag!=="canvas")throw Error("fixture")
  for(const layout of [0,1])for(const kind of ["normal","gone","duplicate","moved","replace","cancel","frozen","noAck","lateAck","lateGone"])results.push(await exercise(kind,layout))
  inspect(results.map(r=>[r.kind,r.status,r.final.events.length]))
}finally{await tools.browser_close({})}
