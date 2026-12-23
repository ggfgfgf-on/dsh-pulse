// Stage numbers are local to one rule: prefaces first, then main and optional terminal alternatives.
export function validStage(spec,state,quality,rejectedBy,stage){
  if(!spec)return stage===undefined
  if(!Number.isInteger(stage)||stage<0||stage>spec.samples.length+1+spec.alternatives.length)return false
  if(quality!=="ok")return state==="absent"&&stage===0&&!rejectedBy
  if(!stage)return state==="absent"&&!rejectedBy||state==="ambiguous"
  return !rejectedBy&&state===(stage<=spec.samples.length?"ambiguous":"present")
}

export class StageMemory {
  constructor(spec){
    this.spec=spec;this.total=spec.samples.length;this.last=null;this.reset()
    this.counts={started:0,interrupted:0,expired:0,order:0,occluded:0,resumed:0,hiddenHits:0,primary:0,alternative:0}
    this.outcome="stageWaiting"
  }
  reset(){
    this.armed=false;this.level=0;this.begin=null;this.seen=null;this.final=null;this.clear=null;this.hiding=false;this.hidden=false
    this.openingVerified=this.spec.firstFrames!==2
  }
  cancel(why){
    if(this.begin!==null)this.counts.interrupted++
    if(why==="stageExpired")this.counts.expired++
    if(why==="stageOrder")this.counts.order++
    this.reset();this.outcome=why;return null
  }
  step(state,stamp,stage,blocked,gap){
    if(!Number.isFinite(stamp)||this.last!==null&&stamp<=this.last)return this.cancel("clockReset")
    this.last=stamp;this.outcome="stageWaiting"
    if(blocked||gap||!stage&&state!=="absent")return this.cancel("stageBroken")
    if(this.begin!==null&&stamp-this.begin>this.spec.withinMs){
      this.cancel("stageExpired");if(state==="absent")this.armed=true;return null
    }
    if(state==="absent"){
      if(this.openingVerified&&this.level&&this.final===null&&(!this.hidden||this.hiding)&&stamp-this.seen<=this.spec.hideMs){
        if(!this.hiding)this.counts.occluded++
        this.hiding=true;this.hidden=true;this.outcome="stageHidden";return null
      }
      if(this.level)this.cancel("stageBroken")
      this.armed=true;return null
    }
    if(!this.armed)return null
    if(this.hiding){
      if(stamp-this.seen>this.spec.hideMs)return this.cancel("stageExpired")
      if(stage!==this.level)return this.cancel("stageOrder")
      this.hiding=false;this.counts.resumed++
    }
    if(!this.openingVerified&&this.level===1){
      if(stage!==1)return this.cancel("stageOrder")
      if(stamp-this.begin>=4)this.openingVerified=true
    }
    if(stage<=this.total){
      if(this.final!==null||stage<this.level||stage>this.level+1)return this.cancel("stageOrder")
      if(this.begin===null){this.begin=stamp;this.counts.started++}
      this.level=stage;this.seen=stamp;this.outcome="stageProgress";return null
    }
    if(this.level!==this.total||this.final!==null&&this.final!==stage)return this.cancel("stageOrder")
    this.final=stage;this.clear??=stamp;this.outcome="stageConfirm"
    if(stamp-this.clear<4)return null
    const route=stage===this.total+1?"primary":"alternative"
    this.counts[route]++;if(this.hidden)this.counts.hiddenHits++
    this.reset();this.outcome="fired";return route
  }
  status(){
    if(this.outcome==="stageProgress"&&!this.openingVerified)return "已见第一前奏，等待再核一帧"
    if(this.outcome==="stageProgress")return `前奏 ${this.level}/${this.total}，仍需核对终态`
    if(this.outcome==="stageHidden")return "短暂空白，等待原阶段再现"
    if(this.outcome==="stageConfirm")return "已见终态，等待同一终态的新帧"
    if(this.outcome==="stageOrder")return "阶段不符，等待重新消失"
    if(this.outcome==="stageExpired")return this.armed?"阶段过期，已见消失":"阶段过期，等待重新消失"
    if(this.outcome==="fired")return "顺序与终态已确认，等待消失"
    return this.armed?"等待第一个前奏":"候选已清空，先等图案消失"
  }
  report(){return {...this.counts,level:this.level,hidden:this.hiding}}
}
