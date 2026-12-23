// A budget is a preference, not a deadline. Never promote a pending review to a single-frame notice.
export class ReviewBudget {
  constructor(spec){
    this.spec=spec;this.lastStamp=null;this.intervals=[];this.reset()
    this.immediate=0;this.delayed=0;this.restored=0;this.multi=0;this.aborted=0;this.expired=0;this.old=0;this.limitHits=0
    this.lastDecision=null;this.outcome="waiting"
  }
  reset(){
    this.absentAt=null;this.clean=0;this.first=null;this.clear=null;this.uncertain=0
  }
  cancel(outcome){
    if(this.first!==null)this.aborted++
    this.reset();this.outcome=outcome;return null
  }
  updateClock(stamp,broken){
    const elapsed=this.lastStamp===null?null:stamp-this.lastStamp
    this.lastStamp=stamp
    if(broken||elapsed===null||elapsed<4||elapsed>30)this.intervals=[]
    else{this.intervals.push(elapsed);if(this.intervals.length>5)this.intervals.shift()}
  }
  forecast(){
    if(this.intervals.length!==5)return null
    const mid=this.intervals.slice().sort((a,b)=>a-b)[2]
    return this.intervals.filter(x=>Math.abs(x-mid)<=4.5).length>=4?mid:null
  }
  step(state,stamp,age,cost,grade,blocked,gap){
    const {budgetMs,withinMs,maxUncertain}=this.spec
    const spacing=this.forecast(),last=this.lastStamp
    this.outcome="waiting";this.decision=null
    if(!Number.isFinite(stamp)||last!==null&&stamp<=last){
      this.intervals=[];return this.cancel("clockReset")
    }
    this.updateClock(stamp,blocked||gap)
    if(gap||blocked){this.cancel("interrupted");if(blocked||state!=="absent")return null}
    if(state==="absent"){
      if(this.first!==null)this.cancel("interrupted")
      this.clean=this.absentAt!==null&&stamp-this.absentAt<=24?this.clean+1:1
      this.absentAt=stamp;if(this.outcome==="interrupted")this.outcome="rearmed";return null
    }
    if(this.absentAt===null)return null
    if(this.first===null&&stamp-this.absentAt>withinMs){this.old++;return this.cancel("oldBaseline")}
    if(this.first!==null&&stamp-this.first>withinMs){this.expired++;return this.cancel("reviewTimeout")}
    if(state==="ambiguous"){
      if(this.clear!==null||grade!=="partial")return this.cancel("interrupted")
      if(this.uncertain>=maxUncertain){this.limitHits++;return this.cancel("uncertainLimit")}
      this.first??=stamp;this.uncertain++;this.outcome="tentative";return null
    }
    if(state!=="present")return this.cancel("interrupted")
    if(this.clear===null){
      const strong=grade==="strong"&&this.clean>=2&&stamp-this.absentAt<=24
      const reason=this.uncertain?"recover":!strong?"evidence":spacing===null?"cadence":
        age>=budgetMs||cost>=budgetMs?"spent":cost+spacing>budgetMs?"direct":"room"
      this.decision=this.lastDecision={reason,spacingMs:spacing,nativeMs:cost,ageMs:age}
      if(reason==="direct"){this.reset();return "direct"}
      this.first??=stamp;this.clear=stamp;this.outcome="reviewing";return null
    }
    if(stamp-this.clear<4){this.outcome="reviewing";return null}
    const route=this.uncertain>1?"multi":this.uncertain?"recovered":"review"
    this.reset();return route
  }
  record(route){
    if(route==="direct")this.immediate++
    else{this.delayed++;if(route!=="review")this.restored++;if(route==="multi")this.multi++}
  }
  report(){
    return {single:this.immediate,reviewed:this.delayed,recovered:this.restored,multiRecovered:this.multi,
      interrupted:this.aborted,reviewTimeouts:this.expired,oldBaselines:this.old,limitHits:this.limitHits,budgetMs:this.spec.budgetMs,
      lastDecision:this.lastDecision&&{reason:this.lastDecision.reason,spacingMs:this.lastDecision.spacingMs===null?null:Math.round(this.lastDecision.spacingMs*100)/100,
        nativeMs:Math.round(this.lastDecision.nativeMs*100)/100,ageMs:Math.round(this.lastDecision.ageMs*100)/100}}
  }
}
