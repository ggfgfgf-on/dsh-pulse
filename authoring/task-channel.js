import {taskCap} from "./task-capacity.js"
import {signalIssue} from "./task-input.js"
import {randomUUID} from "node:crypto"
import {desktopScene} from "./task-world.js"
import {canvasIssue} from "./task-canvas.js"

const sceneMessages={
  "desktop-readonly":"全部屏幕仅供按需查看。要操作请结束共享，改选窗口并核对程序。",
  "look-scope":"请确认已为原窗口另授补看；如余量已用完，可在顶部「续时 / 加量」追加图片。",
  signal:"请核对面板中的区域、标记、动作和声音条件，再修订后提议。",
  choice:"分支配置未通过本机核对。检查蓝框数、主标记和各分支目标，重新观察后修订。",
  track:"悬停限单一标记，需连续重找。请重开窗口 A 的画面共享，只标出一个目标。",
  "window-blocked":"原窗口已被阻塞。请检查从属窗口或弹窗。",
  "unstable-read":"两次读取不一致，请等界面稳定后重读。",
  "scene-changed":"重读时现场已改变，未提交旧提议。",
  "discovery-scope":"请选「控件及新窗口标题」共享。",
  "scene-expired":"本次现场已过期或取消，请在原处重新共享。",
  "lease-short":"共享仍有效，但剩余时间不足以执行整组。请缩短计划或续时。",
  "panel-busy":"面板仍在使用。请先处理预演、草稿或上次操作。",
  "read-budget":"本次共享读取已用完。在原面板点「续时 / 加量」追加读取。",
  "text-limit":"可见文字超过每窗 128 项。请缩小范围再共享，或在现场推理勾选「仅控件和状态」。",
  "read-interrupted":"原现场读取中断，请检查窗口是否仍可用。"
}

// A lease permits reading selected windows. Each proposal still belongs to one
// reviewed native plan. A timeout or disconnect is not evidence of non-dispatch.
export class SceneChannel {
  #serial=0;#allocation=null;#pictureGrant=false
  get allocation(){return this.available?this.#allocation:null}
  #timeline=false;#analysis=null;#discovery=false;#system=false;#transfer=false;#windowA=null; #windows=null; #lookSlots="";
  #send; #lease; #closing; #canvas=false; #looks=0; #reads=0; #pending; #offer; #until=0; #editRequest=null
  constructor(send){this.#send=send}
  get available(){return !!this.#lease&&performance.now()<this.#until}
  get lookSlots(){return this.looks?this.#lookSlots:""}
  get looks(){return this.available&&!this.#canvas?this.#looks:0}
  get remainingReads(){return this.available?this.#reads:0}
  get remaining(){return this.available?Math.floor(this.#until-performance.now()):0}
  get link(){return this.available?this.#lease:null}
  get windowA(){return this.available?this.#windowA:null}
  get windows(){return this.available?this.#windows:null}
  get advisor(){return this.available&&!this.canvas?this.#analysis:null}
  get discovery(){return this.available&&!this.canvas&&this.#discovery}
  get timeline(){return this.canvas&&this.#timeline&&!this.#system}
  get system(){return this.canvas&&this.#system}
  get transfer(){return this.system&&this.#transfer}
  get canvas(){return this.available&&this.#canvas}
  #desktop=false;#views=null;#wakes=0;#voice=false;#images=0;#events=[];#sequence=0
  get group(){return this.canvas&&this.#views!==null}
  get desktop(){return this.group&&this.#desktop}
  view(slot="A"){return this.views().find(v=>v.slot===slot)}
  views(){
    if(!this.canvas||this.timeline||this.system||!this.windowA)return []
    return this.#views??[{slot:"A",title:"窗口 A",tag:this.windowA}]
  }
  get directory(){return {...(this.desktop?{source:"desktop",readOnly:true}:{}),views:this.views().map(({slot,title})=>({slot,title})),images:this.canvas?this.#images:0,
    voice:this.group&&this.#voice,wakes:this.group?this.#wakes:0,untrusted:true}}
  spendWake(){if(!this.group||!this.#wakes)return false;this.#wakes--;return true}
  note(type,fields={}){
    if(!this.available)return
    if(this.#events.length>=20)this.#events.shift()
    this.#events.push({seq:++this.#sequence,type,...fields})
  }
  events(after=0){return {cursor:this.#sequence,omitted:Math.max(0,this.#sequence-this.#events.length-after),events:this.#events.filter(e=>e.seq>after)}}
  get programActive(){return !!this.#offer?.program}
  runProgram(fields,signal,notify){
    if(!this.canvas||this.system||this.timeline||!this.windowA)throw Error("请通过 connect 请求程序窗口组，或使用普通画面 A。")
    return this.#request({canvasAction:"program",...fields},signal,notify)
  }
  current(lease,id,preflight=false){
    if(this.link!==lease||!this.#offer||this.#offer.cancelled||this.#offer.id!==id)return false
    if(!preflight)this.#offer.checked=true
    return true
  }
  record(data){this.#send({kind:"flow-scene-store",journal:JSON.stringify(data)})}
  adviceBudget(primary,count){
    const grant=this.advisor
    if(!grant)return
    this.#send({kind:"flow-scene-budget",lease:this.link,id:randomUUID(),serial:this.#serial,remaining:grant.remaining,
      mode:!grant.reviewer?"single":grant.reviewer===primary?.model&&(!grant.reviewProvider||grant.reviewProvider===primary?.provider)?
        "duplicate":grant.selective&&count!==2?"selective":"dual"})
  }
  receive(msg){
    if(msg.kind==="flow-scene-open"){
      this.close()
      if(!/^[0-9a-f]{32}$/.test(msg.lease))return
      const opaque=v=>typeof v==="string"&&/^[0-9a-f]{32}$/.test(v)?v:null
      if(!msg.canvas&&msg.advice===true&&typeof msg.reviewer==="string"&&/^[A-Za-z0-9_.:/-]{0,120}$/.test(msg.reviewer)&&
        (msg.reviewProvider===undefined||typeof msg.reviewProvider==="string"&&/^[A-Za-z0-9_.-]{0,64}$/.test(msg.reviewProvider)))
        this.#analysis={reviewer:msg.reviewer,reviewProvider:msg.reviewProvider??"",selective:!!msg.reviewer&&msg.selective===true,episodes:msg.episodes===true,followThrough:msg.followThrough===true,talk:msg.talk===true,remaining:6,life:new AbortController()}
      this.#timeline=msg.timeline===true;this.#discovery=msg.discover===true;this.#system=msg.system===true;this.#transfer=msg.transfer===true
      this.#windowA=opaque(msg.handoff);this.#windows=opaque(msg.groupTag)
      if(msg.desktop!==undefined&&typeof msg.desktop!=="boolean")return
      if(msg.desktop&&(!Array.isArray(msg.views)||msg.views.length!==1||msg.voice||msg.transfer))return
      if(msg.views!==undefined){
        const views=msg.views
        if(!msg.canvas||this.#system||this.#timeline||!Array.isArray(views)||views.length<1||views.length>6||
           !views.every((v,i)=>v?.slot==="ABCDEF"[i]&&opaque(v.tag)&&typeof v.title==="string"&&v.title.length>0&&v.title.length<=120)||
           new Set(views.map(v=>v.tag)).size!==views.length||views[0].tag!==this.#windowA)return
        this.#desktop=msg.desktop===true;this.#views=views;this.#wakes=msg.wake?3:0;this.#voice=msg.voice===true
      }
      this.#images=this.#views?24:8
      const multi=msg.looks===6&&typeof msg.lookSlots==="string"&&/^[A-Z]{2,26}$/.test(msg.lookSlots)&&new Set(msg.lookSlots).size===msg.lookSlots.length
      this.#looks=msg.canvas===true?0:multi?6:msg.looks===3?3:0
      this.#lookSlots=multi?msg.lookSlots:"A"
      this.#pictureGrant=this.#looks>0;this.#serial=0;this.#allocation={}
      this.#reads=48;this.#canvas=msg.canvas===true;this.#lease=msg.lease;this.#until=performance.now()+(this.#views?600000:180000);this.note("granted");return
    }
    if(!this.#lease||msg.lease!==this.#lease)return
    if(msg.kind==="flow-scene-spent"){
      const {reads,looks,serial}=msg
      if(serial!==this.#serial||!Number.isSafeInteger(reads)||reads<0||reads>this.#reads||
         !Number.isSafeInteger(looks)||looks<0||looks>this.#looks)return
      this.#reads=reads;this.#looks=looks;return
    }
    if(msg.kind==="flow-scene-extend"){
      const {serial,minutes,reads,images,calls,id,canvasLeft}=msg
      const reply=accepted=>this.#send({kind:"flow-scene-extended",lease:this.#lease,id,serial,accepted,minutes,
        reads:this.#reads,images:this.#canvas?canvasLeft+images:this.#looks,calls:this.#analysis?.remaining??0})
      if(!this.available||this.#closing||this.#pending||this.#offer||serial!==this.#serial+1||
        ![minutes,reads,images,calls,canvasLeft].every(n=>Number.isSafeInteger(n)&&n>=0)||minutes>60||
        reads+this.#reads>taskCap.grantReads||images+(this.#canvas?canvasLeft:this.#looks)>64||
        calls+(this.#analysis?.remaining??0)>60||calls&&!this.#analysis||images&&!this.#canvas&&!this.#pictureGrant){
        reply(false);return
      }
      this.#serial=serial
      this.#until=Math.min(this.#until+minutes*60000,performance.now()+3600000)
      this.#reads+=reads
      if(reads)this.#allocation={}
      if(!this.#canvas)this.#looks+=images;else this.#images=canvasLeft+images
      if(this.#analysis)this.#analysis.remaining+=calls
      reply(true);return
    }
    if(msg.kind==="flow-scene-ending"&&(this.#offer?.group||this.#offer?.program)&&this.#offer.id===msg.id){
      // Revoke immediately. Allow only the in-flight receipt to arrive.
      this.#until=0;this.#offer.cancelled=true
      if(!this.#closing){
        this.#closing=setTimeout(()=>this.close(),5000);this.#closing.unref?.()
      }
      return
    }
    if(msg.kind==="flow-scene-close"){this.close();return}
    if(msg.kind==="flow-scene-program"&&this.#offer?.program&&this.#offer.id===msg.id){
      const {status,report}=msg
      if(!["running","progress","cancelled","unsent","finished"].includes(status))return
      if(status==="running")this.#offer.started=true
      if(status==="progress"&&!this.#offer.started)return
      const notify=this.#offer.notify
      if(status!=="running"&&status!=="progress")this.#offer=null
      notify(status,msg.id,report);if(this.#closing&&!this.#offer)this.close();return
    }
    if(msg.kind==="flow-scene-progress"&&!this.programActive&&this.#offer?.id===msg.id){
      const {status}=msg
      if(status==="part-read"&&!this.#offer.group)return
      if(!["part-read","waiting-signal","visual-change","started","driving","unsent","cancelled","matched","same","sent","unknown"].includes(status))return
      if(status==="driving"&&!this.#offer.started)return
      if(status==="started")this.#offer.started=true
      const timing=msg.timing
      const stats=timing&&[timing.frames,timing.waitMs,timing.lagMs].every(n=>Number.isSafeInteger(n)&&n>=-1&&n<=60000)?
        {frames:timing.frames,waitMs:timing.waitMs,lagMs:timing.lagMs,phase:status,...(["until","limit","timeout","stalled","cycle","interrupted","precondition","unclear","gate","stage","running","complete"].includes(timing.stoppedBy)?{stoppedBy:timing.stoppedBy}:{}),...(signalIssue(msg.issue)?{issue:msg.issue}:{}),
          ...Object.fromEntries(["audioBlocks","zones","hitMask","moves","joinDeltaMs","stage","heldMs","corrections","elapsedMs","advanceCount","settledCount","stageMs","activeStep","feedbackFrames","pressMs","branch"].filter(k=>Number.isInteger(timing[k])&&timing[k]>=0&&timing[k]<=60000).map(k=>[k,timing[k]]))}:undefined
      const group=msg.group
      const receipt=group&&Number.isInteger(group.completed)&&group.completed>=0&&group.completed<=taskCap.batch&&
        typeof group.same==="boolean"&&(typeof group.attempt==="string"||status==="unsent"&&group.attempt===null)?{completed:group.completed,same:group.same,attempt:group.attempt}:undefined
      this.#offer.notify(status,undefined,stats,receipt)
      if(status!=="part-read"&&status!=="started"&&status!=="driving"&&status!=="waiting-signal")this.#offer=null
      return
    }
    const call=this.#pending
    if(msg.kind!=="flow-scene-reply"||!call||call.id!==msg.id)return
    if(msg.status!=="ok"){
      if(this.#offer?.id===call.id){this.#offer.notify(this.#offer.cancelled?"cancelled":"unsent");this.#offer=null}
      const known=Object.hasOwn(sceneMessages,msg.reason)
      const programIssue=/^program-[a-z-]{1,32}$/.test(msg.reason)?msg.reason:null
      const error=Error(programIssue?"本机程序校验失败："+programIssue+"。请查 pulse_program guide 修订。":known?sceneMessages[msg.reason]:msg.reason?canvasIssue(msg.reason):"面板未接收请求，请先核对原操作。")
      if(known)error.sceneIssue=msg.reason
      call.finish(error);return
    }
    if(!this.available){this.close();return}
    try{
      const value=call.picture?msg.picture:call.read?desktopScene(msg.scene,this.#lease):true
      if(call.read&&call.picture&&this.canvas){
        if(Number.isInteger(value?.remaining))this.#images=Math.min(this.#images,Math.max(0,value.remaining))
        else if(["frame","trace","comparison"].includes(call.action))this.#images=Math.max(0,this.#images-1)
      }
      if(call.read&&!call.picture){value.request=call.id;this.#reads=Math.min(this.#reads,value.remainingReads)}
      call.finish(null,value)
    }catch(error){call.finish(error)}
  }
  close(){
    clearTimeout(this.#closing);this.#closing=null
    if(this.#analysis)this.#analysis.conversation=null
    this.#analysis?.life.abort();this.#analysis=null
    this.#timeline=false;this.#discovery=false;this.#system=false;this.#transfer=false;this.#windowA=null;this.#windows=null
    this.#desktop=false;this.#views=null;this.#wakes=0;this.#voice=false;this.#images=0;this.#events=[];this.#sequence=0
    this.#lease=null;this.#until=0;this.#editRequest=null;this.#looks=0
    this.#pending?.finish(Error("本次共享已结束。"))
    if(this.#offer){this.#offer.notify(this.#offer.started||this.#offer.checked?"unknown":"cancelled");this.#offer=null}
  }
  withdraw(){
    if(!this.#offer)return
    this.#offer.cancelled=true
    this.#send({kind:"flow-scene-cancel",lease:this.#lease,id:this.#offer.id})
  }
  #request(fields,signal,notify){
    signal.throwIfAborted()
    if(!this.available||this.#pending||this.#offer)throw Error("请先在 /pulse flow 开放「共享现场」，或处理面板中的待核对项。")
    if(this.desktop&&(notify||fields.canvasAction!=="program-frame"||fields.view!=="A"||fields.tag!==this.windowA))
      throw Error(sceneMessages["desktop-readonly"])
    const id=randomUUID(),lease=this.#lease,read=!notify
    if(read&&this.#reads<=0)throw Error("现场读取次数已用完，可在原面板点「续时 / 加量」或重新共享。")
    if(notify)notify("bound",id)
    return new Promise((resolve,reject)=>{
      const finish=(error,result)=>{
        if(this.#pending?.id!==id)return
        this.#pending=null;clearTimeout(timer);signal.removeEventListener("abort",abort)
        if(error)reject(error);else resolve(result)
      }
      const abort=()=>{
        finish(Error("请求取消或超时，请检查面板，不要重复派发。"))
        if(this.#offer?.id===id){this.#offer.cancelled=true;this.#offer.notify(this.#offer.started||this.#offer.checked?"unknown":"cancelled");this.#offer=null}
        this.#send({kind:"flow-scene-cancel",lease,id})
      }
      const timer=setTimeout(abort,4700)
      this.#pending={id,read,finish,action:fields.canvasAction,picture:!!fields.canvasAction};if(notify)this.#offer={id,notify,program:fields.canvasAction==="program",group:Array.isArray(fields.batch)}
      signal.addEventListener("abort",abort,{once:true})
      try{this.#send({kind:read?"flow-scene-read":"flow-scene-propose",lease,id,...fields})}
      catch(error){finish(error);this.close()}
    })
  }
  report(scene,proof,manual=false,route=false,readBack=false,reviewId=null,receipt=null){
    if(!this.available||this.#canvas||scene?.binding!==this.#lease||!scene.request||this.#pending||this.#offer)return
    const failed=proof?.verdict==="rejected"
    const reason=scene.changes?.block?.reason
    const result=receipt?receipt:failed?(proof.conflict?"conflict":"rejected"):
      ["failure-state","unexpected-alert"].includes(reason)?"new-warning":reason==="app-busy"?"working":
      reason==="unexpected-feedback"?"new-feedback":proof?.scope==="settle"?"settling":manual?"review":route==="backtrack"?"route-return":route==="compare"?"route-compare":
      route?"route":proof?.verdict??(readBack?"read-back":null)
    if(result&&result!=="clear"){
      let editNote
      if(result==="outcome-preview"&&proof.preview){
        const p=proof.preview
        editNote="新条件 "+p.after.length+" 项，移除或替换 "+p.dropped.length+" 项；停用 "+p.retired.length+
          " 个旧编号，保留 "+(p.archived.length+p.preserved.length)+" 项记录。"+
          (p.rejectChanged?"停止条件有变，请核对。":"")
      }
      if(result==="step-preview"&&proof.preview){
        const {steps,removed,affected,preservedHistory}=proof.preview
        const first=steps.find(row=>row.forStep)??steps[0]
        const reissued=steps.filter(row=>row.op==="reissue")
        const what=first?.op==="compensate"?"恢复 "+first.forStep+" 的控件状态，不撤销业务结果":reissued.length?"重编明确未发的 "+reissued.length+" 项："+reissued[0].forStep+" → "+reissued[0].id+
          (reissued.length>1?" 等，全部映射见会话":""):
          first?first.id+(first.forStep?" → "+first.forStep:""):"移除 "+removed[0]
        editNote=what+"；影响后续 "+affected.length+" 项"+(affected.length?"（"+affected.slice(0,2).join("、")+(affected.length>2?"等":"")+"）":"")+
          "；保留历史 "+preservedHistory.length+" 项。"
      }
      if(result==="stage-preview"&&proof.preview){
        const p=proof.preview
        const where=p.mode==="append"?"末尾续接":p.mode==="insert"?"插在 "+p.anchor+" 之前":"从 "+p.anchor+" 起替换至末尾"
        const transfer=p.actions.find(a=>a.from)
        const direction=transfer?"；转填 "+(transfer.from.slot??"?")+" → "+transfer.slot:""
        const why=p.scout?(p.scout.kind==="scout-return"?"返回已核对入口；":"为目标 "+p.scout.number+" 探路；")+(p.scout.crossWindow?"在 "+p.scout.slot+" 导航，目标在 "+p.scout.goalWindow+"；":""):p.auto?.kind==="restore-state"?"恢复目标 "+p.auto.goals[0]+"；":p.auto?.kind==="restore-stage"?
          "恢复 "+p.auto.fromStage+" 的前置状态；":p.auto?"窗口 "+p.auto.windows.join("、")+"；":""
        editNote=why+where+(p.choice?"；选中 "+p.choice.selected:"")+"；拟加 "+p.stages.length+" 段、移除 "+p.removedSteps.length+
          " 步、替换 "+p.removedChecks.length+" 处阶段验收，保留已核对 "+p.preservedHistory.length+" 项"+direction+"。"
      }
      if(["goal-preview","step-preview","stage-preview","outcome-preview","edit-paused","edit-reobserve","share-budget","task-budget"].includes(result))this.#editRequest=scene.request
      else if(["goal-edited","step-edited","stage-edited","outcome-edited"].includes(result))this.#editRequest=null
      this.#send({kind:"flow-scene-report",lease:this.#lease,id:scene.request,result,reviewId,editNote,stageCheck:proof?.stage,
        scope:proof?.scope,planVerdict:proof?.planVerdict,ready:proof?.ready,next:proof?.next,watchNote:proof?.watchNote})
    }
  }
  discardEdit(){
    const id=this.#editRequest;this.#editRequest=null
    if(id&&this.available&&!this.#canvas&&!this.#offer&&!this.#pending)
      this.#send({kind:"flow-scene-report",lease:this.#lease,id,result:"edit-discarded"})
  }
  read(signal){return this.#request({},signal)}
  picture(fields,signal){
    if(fields.canvasAction==="look"||fields.canvasAction==="crosscheck"){
      if(!this.looks)throw Error(sceneMessages["look-scope"])
      if(!this.lookSlots.includes(fields.view??"A"))throw Error(sceneMessages["look-scope"])
    }
    return this.#request(fields,signal)
  }
  propose(scene,line,signal,notify,context){
    if(scene.kind!=="desktop"||scene.binding!==this.#lease)throw Error("共享已变化。")
    return this.#request({line,stamp:scene.stamp,...context},signal,notify)
  }
}
