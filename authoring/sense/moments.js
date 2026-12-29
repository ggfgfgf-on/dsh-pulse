const round=n=>Math.round(n*10)/10
const median=a=>a.slice().sort((x,y)=>x-y)[Math.floor(a.length/2)]

// Relative intervals include sampling granularity and delivery jitter. An
// association is retained as clip evidence only, never as an action trigger.
export class Moments {
  #events=[];#dropped=0;#lastSound=null;#origin
  constructor(start){this.#origin=start}
  clear(){this.#events=[];this.#lastSound=null;this.#dropped=0}
  put(channel,value,at,received,prior){
    const ms=at-this.#origin,delay=Math.max(0,received-at)
    let type,from=prior?prior.at-this.#origin:ms
    if(channel==="audio"){
      if(!value.active||value.peakHz===null)return
      from=ms-value.samples/16
      const prev=this.#lastSound
      if(prev&&from-prev.to<=32&&from>=prev.to-1){
        prev.to=ms;prev.lag=Math.max(delay,prev.lag);prev.tones.push(value.peakHz)
        if(value.pitchHz)prev.pitches.push(value.pitchHz)
        if(value.direction)prev.directions.push(value.direction.degrees)
        return
      }
      type="burst"
    }else{
      if(!prior||ms-from>500)return
      if(channel==="vision"&&value.change?.center)type="motion"
      if(channel==="text"&&prior.value!==value)type="label-change"
      if(channel==="structure"&&(prior.value.stage!==value.stage||prior.value.pending!==value.pending||prior.value.count!==value.count))type="structure-change"
      if(!type)return
    }
    const event={channel,type,from,to:ms,lag:delay}
    if(type==="burst"){
      event.tones=[value.peakHz];event.pitches=value.pitchHz?[value.pitchHz]:[];event.directions=value.direction?[value.direction.degrees]:[]
      this.#lastSound=event
    }
    this.#events.push(event);if(this.#events.length>96){this.#events.shift();this.#dropped++}
  }
  report(origin,complete){
    complete=Boolean(complete)&&this.#dropped===0
    const ordered=this.#events.slice().sort((a,b)=>a.from-b.from||a.to-b.to)
    const sounds=ordered.filter(e=>e.channel==="audio"),rows=[]
    const profiles=[]
    for(const [i,s] of sounds.entries()){
      const hz=median(s.tones),spread=median(s.tones.map(v=>Math.abs(v-hz)))
      const similar=s.tones.filter(v=>Math.abs(v-hz)<Math.max(40,hz*.08)).length/s.tones.length
      const stable=s.tones.length>=4&&spread<Math.max(30,hz*.05)&&similar>=.8
      const prior=sounds[i-1],gap=prior?s.from-prior.to:null
      const repeat=!!prior&&stable&&gap>=35&&gap<=850&&prior.tones.length>=4&&Math.abs(median(prior.tones)-hz)<Math.max(35,hz*.06)
      const character=s.to-s.from<45?"impulse":repeat?"repeated-tone":stable?"steady-tone":s.pitches.length>=3?"varying-voiced":"irregular"
      let acousticGroup=null
      if(complete&&origin==="mic"&&!stable&&s.pitches.length>=3){
        const pitch=median(s.pitches),direction=s.directions.length>=3?median(s.directions):null
        const reliable=s.pitches.filter(p=>Math.abs(p-pitch)<pitch*.18).length>=s.pitches.length*.7
        const matches=profiles.filter(p=>Math.abs(p.pitch-pitch)<=pitch*.18&&
          (p.direction==null||direction==null||Math.abs(direction-p.direction)<20))
        if(reliable&&matches.length===1)acousticGroup=matches[0].group
        if(reliable&&!matches.length&&profiles.length<4){
          acousticGroup=profiles.length+1;profiles.push({pitch,direction,group:acousticGroup})
        }
      }
      const related=[]
      for(const kind of ["vision","structure","text"]){
        const candidates=ordered.filter(e=>e.channel===kind&&e.from-s.to<=250&&s.from-e.to<=250)
        if(!candidates.length)continue
        if(candidates.length!==1){related.push({kind,order:"ambiguous",candidates:candidates.length});continue}
        const e=candidates[0],uncertainty=2+Math.max(s.lag,e.lag)
        const low=e.from-s.to-uncertainty,high=e.to-s.from+uncertainty
        const competing=sounds.some(q=>q!==s&&e.from-q.to<=250&&q.from-e.to<=250)
        const order=!complete?"incomplete":competing?"ambiguous":low>0?"after-sound":high<0?"before-sound":"uncertain"
        related.push({kind,event:e.type,order,offsetRangeMs:[Math.floor(low),Math.ceil(high)]})
      }
      rows.push({dominantHz:complete?hz:null,stableTone:complete&&stable,acousticGroup,startMs:round(s.from),endMs:round(s.to),character:complete?character:"uncertain",related})
    }
    return {origin,historical:true,complete,causal:false,command:false,speakerVerified:false,
      dropped:this.#dropped,omitted:Math.max(0,rows.length-12),bursts:rows.slice(-12)}
  }
}

// Clip-local acoustic grouping. Labels compare a declared pitch/rhythm template;
// neither pitch nor direction identifies a person or a process.
export function soundCues(events,cues){
  if(!events?.complete||events.dropped)return {usable:false,candidates:[],identityVerified:false}
  const candidates=[]
  for(const cue of cues){
    for(let i=0;i+cue.tones.length<=events.bursts.length;i++){
      const sample=events.bursts.slice(i,i+cue.tones.length)
      let mismatch=0,ok=true
      for(const [j,tone] of cue.tones.entries()){
        const hit=sample[j],elapsed=hit.endMs-hit.startMs
        const deviation=Math.abs(hit.dominantHz-tone.hz)/Math.max(45,tone.hz*.07)
        if(!hit.stableTone||deviation>1||elapsed<tone.minMs||elapsed>tone.maxMs){ok=false;break}
        if(j&&hit.startMs-sample[j-1].endMs>cue.gapMs){ok=false;break}
        mismatch+=deviation
      }
      if(ok)candidates.push({label:cue.label,first:i+1,last:i+sample.length,error:round(mismatch/sample.length)})
    }
  }
  for(const c of candidates)c.ambiguous=candidates.some(o=>o!==c&&o.first<=c.last&&o.last>=c.first)
  return {usable:true,candidates:candidates.slice(0,16),omitted:Math.max(0,candidates.length-16),identityVerified:false,
    historical:true,command:false,semanticVerified:false}
}
