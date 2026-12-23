// Bounded block replay: re-estimate the reference path once per block from this block.
// No labels, clean signal, known delays or reference-only prefix enter the estimate.
export function track(mixed,reference,B=1024){
  const pcm=Buffer.alloc(mixed.length),read=b=>Float64Array.from({length:b.length/2},(_,i)=>b.readInt16LE(i*2)/32768)
  const x=read(reference),y=read(mixed),history=[],max=1023;let changes=0,activity=0,peak=0
  for(let left=0;left<y.length;left+=B){
    const end=Math.min(y.length,left+B),a=left,b=Math.min(end,x.length+max),taps=[],gain=[],e=y.slice(left,end)
    let ref=0;for(let i=Math.max(0,a-max);i<b;i++){const q=x[i]??0;ref+=q*q}
    if(ref>.005)for(let n=0;n<3;n++){
      let best=0,lag=-1
      for(let k=0;k<=max;k++){
        if(taps.includes(k))continue
        let cross=0,power=1e-10
        for(let t=a+Math.ceil(Math.max(0,k-a)/3)*3;t<b;t+=3){const signal=x[t-k]??0;cross+=e[t-left]*signal;power+=signal*signal}
        const score=cross*cross/power;if(power>.003&&score>best){best=score;lag=k}
      }
      if(lag<0||best<.00008)break
      taps.push(lag);gain.push(0)
      for(let rep=0;rep<5;rep++)for(let j=0;j<taps.length;j++){
        const k=taps[j];let xy=0,xx=1e-8
        for(let t=a;t<b;t++){const signal=x[t-k]??0;xy+=e[t-left]*signal;xx+=signal**2}
        if(xx<.003)continue
        const step=Math.max(-1,Math.min(1,gain[j]+xy/xx))-gain[j];gain[j]+=step
        for(let t=left;t<end;t++)e[t-left]-=step*(x[t-k]??0)
      }
    }
    if(taps.length){if(history.length&&Math.abs(history.at(-1)-taps[0])>=12)changes++;history.push(taps[0])}
    let energy=0
    for(let i=0;i<e.length;i++){
      const z=Math.min(1,Math.max(-1,e[i]));energy+=z*z;pcm.writeInt16LE(Math.max(-32768,Math.min(32767,Math.round(32768*z))),2*(left+i))
      if(i%256===255){activity=energy/256>.00007?activity+1:0;energy=0;peak=Math.max(peak,activity)}
    }
  }
  return {pcm,active:peak>=3,changes,window:B/16}
}
