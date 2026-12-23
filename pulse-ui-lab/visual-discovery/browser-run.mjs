// Execute in the DSH run_code SDK, with a fresh controlled about:blank page.
// The page is a local fixture with no links, requests or form controls.
const root="pulse-ui-lab/visual-discovery/"
const source=async file=>(await tools.read({file_path:root+file})).lines.map(l=>l.text).join("\n")
const status=await tools.browser_status({});if(status.open)throw Error("Need an unused controlled browser")
const page=await tools.browser_open({mode:"playwright",headless:true});if(page.url!=="about:blank")throw Error("Unexpected browser scope")
const trialOut={rows:[]}
const viewCode=async script=>{const v=await tools.browser_evaluate({script});if(v.truncated)throw Error('truncated');return v.result}
const visualStep25=async(kind,layout)=>{const pre=await viewCode('window.begin('+JSON.stringify(kind)+','+layout+');return {observation:localRead(),ticket:window.ticket()}');
  const changed=await viewCode('window.advance();return {observation:localRead(),ticket:window.ticket()}');
  const actions=[],evidence=[pre.observation,changed.observation];let state=null;
  const receipt=async()=>viewCode('return window.evidence()');
  const ttl=kind==='stale'?0:1100;let v=changed.observation;for(const [step,op]of ['click','keydown','wheel'].entries()){const guard=await viewCode('return {now:performance.now(),ticket:window.ticket(),focused:document.activeElement===document.querySelector("canvas")}');
  if(kind==='cancelled'){state='cancelled';break}if(guard.now-v.at>=ttl){state='stale';break}if(guard.ticket.record!==pre.ticket.record){state='changed';break}if(guard.ticket.revision!==changed.ticket.revision){state='stale';break}if(!v.xy){state=v.boxes.length?'duplicate':'missing';break}if(step&&!guard.focused){state='focus';break}const [x,y]=v.xy;
  if(x<=0||x>=640||y<=0||y>=400)throw Error('outside canvas');
  const sent=await (op==='keydown'?tools.browser_press_key({key:'Enter'}):tools.browser_mouse({action:op,x,y,...(op==='wheel'?{deltaY:205}:{})}));
  if(!sent.ok)throw Error(op);actions.push({op,elapsed:+(guard.now-v.at).toFixed(2)});
  const after=await viewCode('await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));const observation=localRead();return {observation,check:window.evidence()}');evidence.push(after.observation);
  const ack=after.check.ledger.at(-1);
  if(!ack||ack.type!==op||ack.step!==step+1||ack.record!==pre.ticket.record||ack.revision!==guard.ticket.revision){state='unacknowledged';break}if(after.observation.green-v.green<30){state='frozen';break}v=after.observation}const out=await receipt(),row={layout,kind,state:state??'verified',actions,evidence,app:out};trialOut.rows.push(row);return [kind,row.state,actions.length,out.events.every(e=>e[1]&&e[2]&&e[3]),out.ledger.length,evidence.map(e=>e.green)]}
try{
 const markup=await source("inputs.html"),reader=await source("canvas-reader.js")
 const active=await viewCode("document.open();document.write("+JSON.stringify(markup)+");document.close();return [document.title,document.querySelector('canvas').childElementCount,devicePixelRatio]")
 if(active[0]!=="Pulse 25 · 隔离输入回读"||active[1]!==0||active[2]!==1)throw Error("Unexpected fixture")
 await viewCode(reader+"\nwindow.localRead=()=>readCanvas(document.querySelector('canvas'));return localRead()")
 for(const layout of [0,1])for(const name of JSON.parse(await source("plan.json")).browser)await visualStep25(name,layout)
 inspect(trialOut.rows.map(r=>[r.kind,r.state,r.actions.length,r.app.events]))
}finally{await tools.browser_close({})}
