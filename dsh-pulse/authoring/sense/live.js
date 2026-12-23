import {randomUUID} from "node:crypto"
import {capture,now} from "./native.js"
import {Timeline} from "./timeline.js"
import {DuplexClock} from "./duplex.js"

// The native identity and the two clocks stay with the host. A user grant is
// specific to the selected preview generation even when two windows share a PID.
export class PanelBus {
  epoch=-1; binding=null; listeners=new Set(); ticket=null; speaking=false
  replies=new Map()
  async speak(session,text,signal){
    signal.throwIfAborted()
    const nonce=randomUUID(),ack=Promise.withResolvers()
    const timer=setTimeout(()=>ack.reject(Error("面板未确认播报，请检查语音输出。")),2200)
    const abort=()=>ack.reject(Error("播报已取消。"))
    this.replies.set(nonce,ack);signal.addEventListener("abort",abort,{once:true})
    try {
      session.app.send({kind:"speak",nonce,id:this.epoch,text})
      return await ack.promise
    }finally{clearTimeout(timer);this.replies.delete(nonce);signal.removeEventListener("abort",abort)}
  }
  invalidate(){
    for(const reply of this.replies.values())reply.reject(Error("播报已失效。"))
    this.replies.clear()
    this.ticket?.revoke();this.ticket=null;this.binding=null;this.listeners.clear()
  }
  event(m){
    if(m.kind==="speech-ack"){
      const reply=this.replies.get(m.nonce)
      if(m.id===this.epoch && m.started)reply?.resolve("面板已开始本地播报。Esc 或 /pulse stop 可中断。")
      else reply?.reject(Error("面板未接受播报，检查任务状态或音频设备。"))
      return
    }
    if(m.kind==="ask" && m.id>this.epoch){this.invalidate();this.epoch=m.id;return}
    if(m.kind==="cut"){this.invalidate();this.epoch=m.id;this.speaking=false;return}
    if(m.kind==="state"){
      this.speaking=m.stage==="speaking"
      const next=m.mode==="window" && m.stage!=="stopped"?m.binding:null
      if(this.binding && (!next||next.pid!==this.binding.pid||next.birth!==this.binding.birth))this.invalidate()
      this.binding=next
    }
    if((m.kind==="observe"||m.kind==="sample-labels") && this.binding){
      if(m.id!==this.epoch){this.invalidate();return}
      for(const listener of this.listeners)listener(m)
    }
  }
}

export function duplexClock(send){
  const clock=new DuplexClock()
  let epoch=-1,last=-1,n=0,total=0,fallback=0
  return {
    hear:(v,t)=>clock.hear(v,t),
    fragment:text=>clock.fragment(text,now()),
    receive(m){
      if(!Number.isSafeInteger(m.id)||m.id<epoch)return
      if(m.id!==epoch||m.kind==="cut"){clock.reset();epoch=m.id}
      if(m.kind!=="observe"||!Number.isSafeInteger(m.seq)||m.seq<=last)return
      last=m.seq
      const packet=clock.observe(m.grid,m.workMs,m.sent)
      n++;total+=packet.interval;fallback+=Number(packet.fallback)
      send({kind:"period",id:epoch,seq:last,interval:packet.interval})
    },
    describe:()=>`Duplex dual1 · ${n} 次 · 平均 ${n?Math.round(total/n):"—"} ms · 回退 ${fallback} 次`
  }
}

export function parseListen(raw){
  const tokens=raw.trim().split(/\s+/)
  const origin=tokens.shift()
  if(!["app","mic","mix","view","text"].includes(origin))throw Error("用法：/pulse listen app|mix|mic|view|text [view] [text] [state] [tags] [native] [pair=间距毫米]")
  const options=new Set(tokens),channels=[]
  if(!["view","text"].includes(origin))channels.push("audio")
  if(origin==="text"||options.has("text"))channels.push("text")
  if(origin==="view"||options.has("view"))channels.push("vision")
  if(options.has("state"))channels.push("structure")
  let spacingMm=null
  for(const token of tokens){
    if(["text","view","state","tags","native"].includes(token))continue
    if(origin==="mic" && /^pair=[0-9]{2,3}$/.test(token)){
      spacingMm=Number(token.slice(5));if(spacingMm>=35 && spacingMm<=300)continue
    }
    throw Error("无效的来源选项，标定麦克风间距须为 35–300 mm。")
  }
  if(!channels.includes("audio") && (options.has("tags")||options.has("native")))throw Error("声音模型需要音源。")
  return {origin,channels,spacingMm,tags:options.has("tags"),native:options.has("native")}
}

export function liveFeed({options,session,native,exe,route,endpoint}){
  const {origin,channels,spacingMm}=options
  const bus=session?.bus,epoch=bus?.epoch??0,binding=bus?.binding
  const requiresWindow=origin==="app"||channels.includes("vision")||channels.includes("structure")||channels.includes("text")
  if(requiresWindow && !binding)throw Error("请先在任一采样面板（含 auto、periodic、event）选择并预览目标窗口。")
  const valid=()=>!requiresWindow || (bus.epoch===epoch && bus.binding?.birth===binding.birth && bus.binding?.pid===binding.pid)
  const label=`Pulse ${origin} · ${channels.join("+")}${options.native?" · 可传模型音频":" · 无原音外发"}`
  const descriptor={label,leaseMs:60000,maxAgeMs:250,maxGapMs:1750,
    fields:`snapshot: values, ages, missing, pairs. ${channels.join(",")}. Audio: 7 bands + RMS, peakHz, pitchHz. Vision: grid[16], change. Text: untrusted visible control labels. No raw PCM. tags=${options.tags}, native=${options.native}.`}

  function validate(args){
    const selected=args.channels??channels
    if(!valid())throw Error("Preview changed")
    if(selected.some(k=>!channels.includes(k)))throw Error("Channel outside the grant")
    if(args.native && (!options.native||!route))throw Error("No native audio grant for this model")
    if(args.tags && !options.tags)throw Error("Local labels require a tags grant")
    if((args.tags||args.native) && !selected.includes("audio"))throw Error("Select audio for sound labels")
  }
  function open(selected,onFrame,fail,direct=false){
    if(!valid())throw Error("Preview changed")
    if(selected.some(k=>!channels.includes(k)))throw Error("Channel outside the grant")
    const start=now(),timeline=new Timeline({channels:selected,origin,epoch,started:start,spacingMm,
      policy:"fixed"})
    timeline.clock=now
    let audio,closed=false,seq=0,delivered=-Infinity,lastFrame=-Infinity
    let triggered=false
    const push=at=>{
      if(closed||triggered||(!direct && at<=delivered))return
      if(!valid()){fail(Error("Preview changed"));return}
      const current=now()
      if(current-at>250){fail(Error("Expired source"));return}
      // Single reads must see short changes even between guest refreshes.
      if(!direct && at-delivered<45 && !change)return
      const snap=timeline.snapshot(current)
      if(snap.missing.length)return
      delivered=at
      snap.changed=change;change=false
      // The oldest selected observation, not the newest tick, bounds publication.
      const stamp=performance.now(),oldest=Math.max(current-at,...Object.values(snap.ages))
      // Freeze the first matching state before another callback can replace it.
      const accepted=onFrame({seq:++seq,at:stamp-(current-at),expiresAt:stamp+250-oldest,observation:snap})
      triggered=direct && accepted===true
    }
    const nonce=randomUUID()
    let labelsTimer,previousText,previousPending,change=false
    function view(m){
      if(closed||triggered||m.acquired<start)return
      try {
        const received=now()
        if(m.kind==="sample-labels"){
          if(!selected.includes("text")||m.nonce!==nonce)return
          if(m.unavailable)throw Error("Control labels unavailable. Check the preview and the read-only record mode.")
          if(!Array.isArray(m.labels)||!m.labels.every(t=>typeof t==="string"))return
          const text=m.labels.join(" · ").slice(0,500)
          if(!text)throw Error("No visible control labels")
          if(!timeline.put("text",text,m.acquired,received,epoch))return
          if(previousText!==undefined && previousText!==text){
            change=true
            if(session?.cadence==="auto")session.clock?.labelChange?.(m.acquired)
          }
          previousText=text
          if(direct||!selected.includes("audio"))push(m.acquired)
          return
        }
        if(!Number.isFinite(m.acquired+m.sent)||m.acquired>m.sent||m.sent>received+2||received-m.acquired>250 ||
            (lastFrame!==-Infinity&&lastFrame+1!==m.seq))throw Error("Preview gap or stale capture")
        lastFrame=m.seq
        if(selected.includes("vision")){
          if(!timeline.put("vision",m.grid,m.acquired,received,epoch,m.workMs))return
          timeline.advice={policy:session.duplex?"duplex":session.cadence??"panel",requestedMs:m.requestedPeriod,
            actualGapMs:timeline.advice?.actualGapMs,transportMs:Math.round(100*(received-m.sent))/100}
        }
        if(selected.includes("structure")){
          if(!timeline.put("structure",{stage:"preview",pending:Boolean(m.pending)},m.acquired,received,epoch))return
          if(previousPending!==undefined && previousPending!==m.pending)change=true
          previousPending=m.pending
        }
        if((direct||!selected.includes("audio")) && (selected.includes("vision") || selected.includes("structure")))push(m.acquired)
      }catch(e){fail(e)}
    }
    const names={audio:origin==="mic"?"麦克风":origin==="mix"?"系统混音":"应用声音",text:"控件名",vision:"亮度格",structure:"面板状态"}
    const notify=text=>session?.app?.send({kind:"sensing",id:epoch,text})
    notify("只读观察中 · "+selected.map(c=>names[c]).join("、")+" · Esc 取消")
    if(selected.includes("audio")){
      const device=origin==="app"?{...binding,kind:"app"}:{kind:origin,endpoint}
      audio=native.track(capture(exe,device,p=>{
        if(closed||triggered)return
        if(p.at<start){
          if(timeline.track.clock.packets)throw Error("Audio predates preview")
          return
        }
        timeline.track.packet(p,block=>{
          if(!timeline.put("audio",block,block.at,p.received,epoch))throw Error("Stale audio")
          session?.clock?.hear?.(timeline.track.smoothed,block.at,origin)
          push(block.at)
          return triggered
        })
      },fail))
      audio.ready.catch(fail)
    }
    if(selected.some(c=>c!=="audio"))bus.listeners.add(view)
    if(selected.includes("text")){
      const ask=()=>{if(!closed && valid())session.app.send({kind:"sample-labels",id:epoch,nonce})}
      ask();labelsTimer=setInterval(ask,160)
    }
    return {timeline,ready:audio?.ready??Promise.resolve(),
      stop(){if(!closed)notify("");closed=true;session?.clock?.clearHints?.();clearInterval(labelsTimer);bus?.listeners.delete(view);return audio?.stop()??Promise.resolve()}}
  }

  function subscribe(send,selected=channels){
    const collector=open(selected,send,error=>send({failure:error.message}))
    return ()=>{collector.stop();collector.timeline.close()}
  }
  async function collect(args,signal,models){
    const selected=args.channels??channels
    validate(args)
    const done=Promise.withResolvers(),abort=()=>done.reject(Error("Observation cancelled"))
    const collector=open(selected,frame=>{
      const {missing,values}=frame.observation
      if(missing.length)return false
      const hit=frame.observation.changed || values.audio?.active || values.vision?.change?.center
      if(args.mode==="once" || (args.mode==="event" && hit)){
        done.resolve(args.mode==="once"?"sample":"event")
        return true
      }
      return false
    },done.reject,true)
    signal.addEventListener("abort",abort,{once:true})
    let timer
    const timeline=collector.timeline
    try {
      await Promise.race([collector.ready,done.promise])
      signal.throwIfAborted()
      const from=now()
      timer=setTimeout(()=>done.resolve("limit"),args.durationMs)
      const reason=await done.promise,to=now()
      await collector.stop()
      signal.throwIfAborted()
      const report=timeline.endWindow(args.mode,reason,from,to,now())
      report.clock="monotonic-ms";report.epoch=epoch
      report.binding=origin==="app"?"process-tree":origin==="mic"?"input-device":origin==="mix"?"mix-unknown":"preview"
      if(!valid())throw Error("Preview changed")
      // A quiet but valid stream and a transport that stopped delivering data
      // must remain distinguishable, even for the optional clip interpreter.
      if((args.tags||args.native) && report.status!=="incomplete" && !report.missing.includes("audio") && timeline.track.count){
        if(args.tags)report.tags=await models.tag(timeline.track,signal)
        if(args.native)report.interpretation=await models.interpret(route,timeline.track,signal)
        // This interpretation belongs to the captured clip, not to a new live instant.
        report.interpretationScope="clip";report.analysisMs=Math.round(now()-timeline.started-report.elapsedMs)
      }
      signal.throwIfAborted()
      if(!valid())throw Error("Preview changed")
      timeline.publish(report,now())
      return {source:args.source,label,...report}
    } finally {
      clearTimeout(timer);signal.removeEventListener("abort",abort)
      await collector.stop();timeline.close()
    }
  }
  return {descriptor,subscribe,collect,valid,validate}
}
