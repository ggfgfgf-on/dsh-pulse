import {FrontEvidence} from "./front-evidence.js"

// One causal 16 ms bin at 16 kHz. Duplex uses 7 log spectral means and RMS.
const N=256, rate=16000, edges=[70,250,500,900,1600,2600,4100,8000]
const hann=Float64Array.from({length:N},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/(N-1)))
const round=x=>Math.round(x*1000)/1000
const rms=a=>Math.sqrt(a.reduce((s,x)=>s+x*x,0)/a.length)
function fft(samples){
  const re=new Float64Array(N),im=new Float64Array(N)
  for(let i=0,j=0;i<N;i++){
    re[j]=samples[i]*hann[i]
    let bit=N>>1;while(j&bit){j^=bit;bit>>=1}j^=bit
  }
  for(let size=2;size<=N;size*=2){
    const half=size/2
    for(let k=0;k<half;k++){
      const c=Math.cos(-2*Math.PI*k/size),s=Math.sin(-2*Math.PI*k/size)
      for(let j=k;j<N;j+=size){
        const q=j+half, a=re[q]*c-im[q]*s, b=re[q]*s+im[q]*c
        re[q]=re[j]-a;im[q]=im[j]-b;re[j]+=a;im[j]+=b
      }
    }
  }
  return Array.from({length:N/2+1},(_,k)=>Math.hypot(re[k],im[k]))
}

export function features(samples){
  if(samples.length!==N)throw Error("Expected 256 mono samples")
  const fftBins=fft(samples),level=rms(samples)
  const bands=[]
  for(let i=0;i<7;i++){
    const start=Math.ceil(edges[i]*N/rate),end=Math.ceil(edges[i+1]*N/rate)
    let sum=0
    for(let k=start;k<end;k++)sum+=fftBins[k]
    bands.push(Math.min(1,Math.log1p(sum/(end-start))/3))
  }
  const peak=fftBins.indexOf(Math.max(...fftBins))
  const power=fftBins.reduce((sum,x)=>sum+x*x,0)
  const concentration=fftBins.slice(Math.max(0,peak-1),peak+2).reduce((s,v)=>s+v*v,0)/(power+1e-15)
  return {vector:[...bands,Math.min(1,level*6)],level,peakHz:peak*rate/N,concentration}
}

// Calibrated, ordered microphone pair only. Reject ambiguous periodic matches.
export function bearing(left,right,spacingMm,hz=rate){
  if(!right || left.length!==right.length || !Number.isFinite(spacingMm) || spacingMm<35 || spacingMm>300) return null
  if(Math.min(rms(left),rms(right))<.001)return null
  const max=spacingMm*hz/343000, limit=Math.floor(max),points=[]
  for(let shift=-limit;shift<=limit;shift++){
    let dot=0,a=0,b=0
    for(let i=limit;i<left.length-limit;i++){
      const l=left[i],r=right[i+shift];dot+=l*r;a+=l*l;b+=r*r
    }
    points.push({shift,score:dot/Math.sqrt(a*b+1e-18)})
  }
  points.sort((a,b)=>b.score-a.score)
  const best=points[0]
  if(best.score<.65 || best.score-points[1].score<.08)return null
  return {degrees:best.shift===0?0:round(-Math.asin(best.shift/max)*180/Math.PI),correlation:round(best.score)}
}

function pitchHz(history){
  let best=.68,guess=0
  for(let k=40;k<=210;k++){
    let corr=0,l=0,r=0
    for(let i=k;i<history.length;i++){const a=history[i],b=history[i-k];l+=a*a;r+=b*b;corr+=a*b}
    const score=corr/Math.sqrt(l*r+1e-16)
    if(score>best+.002){best=score;guess=rate/k}
  }
  return guess?round(guess):null
}

// Low-pass FIR before 48 -> 16 kHz decimation. Preserve L/R for optional spatial cues.
const taps=Float64Array.from({length:31},(_,i)=>{
  const k=i-15;return (k?Math.sin(.30*Math.PI*k)/(Math.PI*k):.30)*(.54-.46*Math.cos(2*Math.PI*i/30))
})
const gain=taps.reduce((a,b)=>a+b,0)
// Device position is constant zero on some Windows process-loopback drivers.
// In that mode use both IPC sequence and the original QPC sample clock. Never
// manufacture a fresh timestamp from the time a delayed packet reached Node.
export class AudioClock {
  constructor(){this.packets=0;this.frames=0;this.worstSkew=0;this.worstTransit=0}
  check({at,sent,received,flags,serial,position,data}){
    const n=data.length/4
    if(!Number.isInteger(n)||n<=0||n>4800||!Number.isSafeInteger(serial)||serial<1||
       !Number.isSafeInteger(position)||position<0||!Number.isInteger(flags)||flags<0||flags>7||
       !Number.isFinite(at+sent+received)||at<=0)throw Error("Malformed audio clock")
    if(flags&4)throw Error("WASAPI reported an uncertain timestamp")
    if(sent>received+2 || at+n/48>sent+2)throw Error("Future audio timestamp")
    if(received-at>250)throw Error("Stale audio packet")
    if(!this.packets){
      this.start=at;this.mode=position?"device":"pending"
    }else{
      if(serial!==this.serial+1 || (flags&1))throw Error("Audio packet discontinuity")
      if(at<=this.at || sent<this.sent || received<this.received)throw Error("Audio clock regressed")
      if(this.mode==="pending")this.mode=position?"device":"qpc-only"
      if(this.mode==="device"?position!==this.nextPosition:position!==0)throw Error("Audio position discontinuity")
      const skew=Math.abs(at-this.start-this.frames/48)
      if(skew>5 || Math.abs(at-this.nextTime)>4)throw Error("Audio sample clock drift or gap")
      this.worstSkew=Math.max(this.worstSkew,skew)
    }
    this.packets++;this.frames+=n;this.serial=serial;this.at=at;this.sent=sent;this.received=received
    this.nextPosition=position+n;this.nextTime=at+n/48
    this.worstTransit=Math.max(this.worstTransit,received-sent)
  }
  summary(){
    return {basis:this.mode??"no-data",packets:this.packets,frames:this.frames,
      maxDriftMs:round(this.worstSkew),maxTransitMs:round(this.worstTransit)}
  }
}

export class AudioTrack {
  constructor({spacingMm=null,thresholdDb=-62,frontDegrees=null}={}){
    this.clock=new AudioClock()
    this.front=frontDegrees==null?null:new FrontEvidence(spacingMm,frontDegrees)
    this.spacingMm=spacingMm;this.threshold=10**(thresholdDb/20)
    this.history=new Float32Array(768);this.raw=new Int16Array(48000)
    this.left=new Float32Array(N);this.right=new Float32Array(N);this.mono=new Float32Array(N)
    this.firL=new Float32Array(31);this.firR=new Float32Array(31)
    this.count=0;this.cursor=0;this.phase=0;this.blocks=0;this.active=false;this.quiet=0;this.events=[]
    this.pitch=[];this.smoothed=Array(8).fill(0);this.latest=null
    this.clipped=0;this.energy=0;this.bearings=[];this.validPairs=0;this.fullBlocks=0
  }
  packet(packet,emit){
    this.clock.check(packet)
    const {data,at}=packet,n=data.length/4
    for(let i=0;i<n;i++){
      const p=this.phase++%31
      this.firL[p]=data.readInt16LE(i*4)/32768;this.firR[p]=data.readInt16LE(i*4+2)/32768
      if(this.phase%3)continue
      let l=0,r=0
      for(let j=0;j<31;j++){const ix=(p+31-j)%31;l+=this.firL[ix]*taps[j];r+=this.firR[ix]*taps[j]}
      if(this.input(l/gain,r/gain,at+(i+1)/48,emit)===true)break
    }
  }
  input(left,right,at,emit){
    const k=this.cursor++,x=(left+right)/2
    this.left[k]=left;this.right[k]=right;this.mono[k]=x
    this.energy+=x*x;if(Math.max(Math.abs(left),Math.abs(right))>=.999)this.clipped++
    this.raw[this.count++%this.raw.length]=Math.max(-32768,Math.min(32767,Math.round(x*32768)))
    this.lastInput=at
    if(this.cursor===N)return this.analyse(at,N,emit)
  }
  flush(emit){
    if(!this.cursor)return
    // Zero padding is confined to spectral analysis. Neither padded samples
    // nor a future time are added to the raw clip or the acoustic event.
    const valid=this.cursor
    this.mono.fill(0,valid);this.left.fill(0,valid);this.right.fill(0,valid)
    return this.analyse(this.lastInput,valid,emit)
  }
  analyse(at,valid,emit){
    this.cursor=0;this.blocks++
    const f=features(this.mono)
    if(valid<N){f.level*=Math.sqrt(N/valid);f.vector[7]=Math.min(1,f.level*6)}
    const db=round(20*Math.log10(Math.max(f.level,1e-6)))
    this.smoothed=f.vector.map((v,i)=>.55*this.smoothed[i]+.45*v)
    this.history.copyWithin(0,N);this.history.set(this.mono,2*N)
    const voiced=f.level>=this.threshold && f.peakHz>=62.5
    const pitch=valid===N && voiced && this.blocks%3===0?pitchHz(this.history):null
    if(pitch)this.pitch.push(pitch)
    if(voiced){
      this.quiet=0
      if(!this.active){
        this.active=true;this.events.push({start:at-valid/16,end:at,peakDb:db,peakHz:f.peakHz,tonal:f.concentration>.78})
      }
      const e=this.events.at(-1);e.end=at
      if(db>e.peakDb){e.peakDb=db;e.peakHz=f.peakHz;e.tonal=f.concentration>.78}
    }else if(++this.quiet>=3)this.active=false
    this.latest={at,db,active:this.active,peakHz:voiced?f.peakHz:null,
      samples:valid,spectrum:f.vector,pitchHz:valid===N?pitch:null,
      direction:valid===N?bearing(this.left,this.right,this.spacingMm):null}
    if(valid===N){this.fullBlocks++;this.front?.observe(this.left,this.right)}
    if(this.latest.direction){this.validPairs++;this.bearings.push(this.latest.direction.degrees)}
    return emit?.(this.latest)
  }
  coverage(from,to){
    if(!this.clock.packets)return {complete:false,reason:"no-packets"}
    const leadingMs=Math.max(0,this.clock.start-from),trailingMs=Math.max(0,to-this.lastInput)
    return {complete:leadingMs<=25 && trailingMs<=25 && this.cursor===0,
      leadingMs:round(leadingMs),trailingMs:round(trailingMs),pendingSamples:this.cursor,
      analysedMs:round((this.count-this.cursor)/16),edgeToleranceMs:25}
  }
  summary(origin){
    const events=this.events.map(e=>({startMs:round(e.start-origin),endMs:round(e.end-origin),
      peakDb:e.peakDb,peakHz:e.peakHz,shape:e.end-e.start<45?"impulse":e.tonal?"tonal":"broadband"}))
    const pitch=this.pitch,sorted=[...this.bearings].sort((a,b)=>a-b)
    const mid=sorted[Math.floor(sorted.length/2)],stable=sorted.filter(v=>Math.abs(v-mid)<=12).length
    const meanDb=20*Math.log10(Math.max(1e-6,Math.sqrt(this.energy/Math.max(1,this.count))))
    const quality=!this.count?"missing":this.clipped/this.count>=.005?"clipped":meanDb< -55?"weak":"usable"
    const direction=this.spacingMm?{valid:this.validPairs,total:this.fullBlocks,
      degrees:quality==="usable" && sorted.length>=3 && stable>=.75*sorted.length && this.validPairs>=.25*this.fullBlocks?mid:null}:null
    return {...(this.clock.packets?{clock:this.clock.summary()}:{}),
      quality:{signal:quality,levelDb:round(meanDb),clippedSamples:this.clipped,retainedSamples:Math.min(this.count,this.raw.length),
        overwrittenSamples:Math.max(0,this.count-this.raw.length)},direction,
      ...(this.front?{front:this.front.report(quality)}:{}),
      blocks:this.blocks,events:events.slice(-24),eventCount:events.length,
      prosody:{voicedBins:pitch.length,pitchMedianHz:pitch.length?pitch.slice().sort((a,b)=>a-b)[Math.floor(pitch.length/2)]:null,
        pitchRangeHz:pitch.length?[Math.min(...pitch),Math.max(...pitch)]:null,
        pitchChangeHz:pitch.length>1?round(pitch.at(-1)-pitch[0]):null,
        pausesMs:events.slice(1).map((e,i)=>round(e.startMs-events[i].endMs)).slice(-16),
        burstsPerSecond:this.blocks?round(events.length*62.5/this.blocks):0}}
  }
  pcm(){
    const n=Math.min(this.raw.length,this.count),out=Buffer.alloc(n*2)
    for(let i=0;i<n;i++)out.writeInt16LE(this.raw[(this.count-n+i)%this.raw.length],i*2)
    return out
  }
  close(){
    for(const buf of [this.raw,this.mono,this.left,this.right,this.firL,this.firR,this.history])buf.fill(0)
    this.front?.reset()
    this.events.length=this.pitch.length=this.bearings.length=this.count=this.clipped=this.validPairs=this.fullBlocks=0
    this.latest=null;this.energy=0;this.smoothed.fill(0)
  }
}
