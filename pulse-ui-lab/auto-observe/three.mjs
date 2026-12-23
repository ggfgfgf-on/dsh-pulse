// Extra confirmation experiment. The initial policy has already validated the line shape.
export function guarded(advisor,send){
  let samples=[],generation=null,seq=-1,stamp=null
  return {
    receive(row){
      if(row.kind==="cut"||row.id!==generation||row.seq!==seq+1||row.acquired-stamp>178){samples=[];generation=row.id}
      if(row.kind!=="observe")return advisor.receive(row)
      seq=row.seq;stamp=row.acquired
      const out=advisor.receive(row);if(!out)return
      const a=row.grid.slice().sort((x,y)=>x-y),bg=(a[7]+a[8])/2
      const level=Math.abs(row.grid[9]-bg)
      samples.push([stamp,level]);if(samples.length>12)samples.shift()
      if(out.reason==="lost"||out.reason==="timing"){samples=[]}
      if(out.route==="periodic"){
        const values=samples.map(r=>r[1]),low=Math.min(...values),high=Math.max(...values)
        let last=-Infinity,n=0
        for(const [t,v] of samples)if(v>low+.64*(high-low)&&t-last>out.periodMs*.6){n++;last=t}
        if(n<3){out.interval=Math.min(160,Math.max(80,Math.ceil(2*row.workMs)));out.reason="waiting";out.route="fixed";out.fallback=true}
      }
      send({kind:"period",id:row.id,seq:row.seq,interval:out.interval});return out
    }
  }
}
