// Research-only spatial residual. Input: two interleaved PCM channels and calibrated spacing.
// No waveform, transcript or lag of either isolated source is supplied.
export function residual(data,spacing,halfAngle){
  const n=data.length/4,maxLag=Math.ceil(spacing*16/343),inCone=Math.floor(spacing*16/343*Math.sin(halfAngle*Math.PI/180))
  const l=new Float64Array(n),r=new Float64Array(n),out=Buffer.alloc(n*2),bins=new Map()
  for(let t=0;t<n;t++){l[t]=data.readInt16LE(t*4)/32768;r[t]=data.readInt16LE(t*4+2)/32768}
  let front=0,active=0,side=0,copied=0
  for(let i=0;i+256<=n;i+=256){
    let diff=0,power=0
    for(let t=i;t<i+256;t++){power+=l[t]**2+r[t]**2;diff+=(l[t]-r[t])**2}
    if(power<.006)continue;active++
    if(diff<1e-9){copied++;continue}
    let best=-1,lag=null,gain=0,other=-1
    for(let k=-maxLag;k<=maxLag;k++){
      let xx=1e-10,xy=0,yy=1e-10
      for(let t=i+1+maxLag;t<i+256-maxLag;t++){const x=l[t]-l[t-1],y=r[t+k]-r[t+k-1];xx+=x*x;yy+=y*y;xy+=x*y}
      const score=xy/Math.sqrt(xx*yy)
      if(score>best){other=best;best=score;lag=k;gain=xy/xx}else other=Math.max(other,score)
    }
    if(best<.68||best-other<.05)continue
    if(Math.abs(lag)<=inCone){front++;continue}
    side++;if(!bins.has(lag))bins.set(lag,[]);bins.get(lag).push(gain)
  }
  const peak=[...bins.entries()].sort((a,b)=>b[1].length-a[1].length)[0]
  const resolve=front>=3&&peak&&peak[1].length>=3&&peak[1].length>=.65*side
  const lag=resolve?peak[0]:0,gg=resolve?peak[1].sort((a,b)=>a-b):[],gain=resolve?Math.min(1.35,Math.max(.70,gg[Math.floor(gg.length/2)])):1
  const mode=active<4||copied*2>=active?"unsupported":resolve?"residual":front>=4&&front>=active*.5&&side<=1?"plain":"abstain"
  for(let t=0;t<n;t++){
    const y=mode==="residual"?r[t]-gain*(l[t-lag]??0):mode==="plain"?(l[t]+r[t])/2:0
    out.writeInt16LE(Math.max(-32768,Math.min(32767,Math.round(32768*y))),t*2)
  }
  l.fill(0);r.fill(0);return {out,mode,lag,front,side,active}
}
