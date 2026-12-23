// Causal, offline calibration. The fixture starts with reference playback only.
// Select at most three echo delays on that prefix and freeze before any decision.
export function subtractPrefix(mix,reference){
  const read=(b,i)=>i<0||2*i+1>=b.length?0:b.readInt16LE(i*2)/32768
  const prefix=8192,n=mix.length/2,idx=[],residual=new Float64Array(prefix),taps=[]
  for(let t=0;t<prefix;t++)residual[t]=read(mix,t)
  for(let k=0;k<3;k++){
    let best=0,index=-1
    for(let d=0;d<=255;d++){
      if(idx.includes(d))continue
      let dot=0,power=1e-9;for(let t=256;t<prefix;t+=2){const x=read(reference,t-d);dot+=residual[t]*x;power+=x*x}
      if(power<.004)continue;const score=dot*dot/power;if(score>best){best=score;index=d}
    }
    if(index<0||best<.0002)break
    idx.push(index);taps.push(0)
    for(let iteration=0;iteration<8;iteration++)for(let i=0;i<idx.length;i++){
      const lag=idx[i];let dot=0,power=1e-9;for(let t=256;t<prefix;t++){const x=read(reference,t-lag);dot+=residual[t]*x;power+=x*x}
      const update=dot/power;taps[i]+=update;for(let t=0;t<prefix;t++)residual[t]-=update*read(reference,t-lag)
    }
  }
  const pcm=Buffer.alloc(mix.length);let hits=0,hold=0,energy=0
  for(let t=prefix;t<n;t++){
    let sample=read(mix,t);for(let i=0;i<idx.length;i++)sample-=taps[i]*read(reference,t-idx[i])
    energy+=sample*sample;if(t%256===255){hold=energy/256>0.00007?hold+1:0;hits=Math.max(hits,hold);energy=0}
    pcm.writeInt16LE(Math.max(-32768,Math.min(32767,Math.round(32768*sample))),2*t)
  }
  return {pcm,available:idx.length>0&&hits>=3,count:taps.length,delays:idx}
}
