// All matching uses a frozen anchor. A missing sample or competing candidate
// ends the chain; later similarities must be evaluated as a separate selection.
const width=48,height=36,area=width*height
function reduce(tile){
  const v=new Float32Array(48)
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)v[Math.floor(y/6)*8+Math.floor(x/6)]+=tile[y*width+x]/36
  return v
}
function normalized(x){
  let avg=0,energy=0
  for(const v of x)avg+=v
  avg/=x.length
  const values=Float32Array.from(x,v=>v-avg)
  for(const v of values)energy+=v*v
  if(energy<100*x.length)return null
  const scale=1/Math.sqrt(energy)
  return values.map(v=>v*scale)
}
function similarity(a,b){
  if(!a||!b)return -1
  let s=0;for(let i=0;i<a.length;i++)s+=a[i]*b[i]
  return Math.min(1,s)
}
export class AppearanceReview {
  constructor(focus,fine=true){
    if(!Number.isInteger(focus)||focus<1||focus>16)throw Error("Expected a focus cell")
    this.focus=focus;this.fine=fine;this.path=[];this.inspections=0;this.moves=0
  }
  drop(){this.anchor?.fill(0);this.low?.fill(0);this.anchor=this.low=null}
  reject(reason,t){this.reason=reason;this.breakMs=t;this.drop()}
  push(frame,t,ready){
    if(this.reason)return
    if(!Number.isFinite(t+ready)||t<0||t>ready||ready>2000||this.path.length>=125||t<=(this.path.at(-1)?.atMs??-1))throw Error("Invalid sample order")
    if(ready-t>90||this.path.length&&t-this.path.at(-1).atMs>90)return this.reject("gap",t)
    if(frame===null)return this.reject("missing-detail",t)
    if(typeof frame!=="string"||frame.length!==area*16*4/3)throw Error("Unexpected local sample size")
    const data=Buffer.from(frame,"base64")
    try{
      if(data.length!==16*area||data.toString("base64")!==frame)throw Error("Invalid local samples")
      const tile=id=>data.subarray((id-1)*area,id*area)
      if(!this.anchor){
        this.anchor=normalized(tile(this.focus));this.low=normalized(reduce(tile(this.focus)))
        if(!this.anchor||!this.low)return this.reject("flat",t)
      }
      const matches=[]
      for(let i=1;i<=16;i++){
        const block=tile(i),score=similarity(this.low,normalized(reduce(block)))
        if(score<.81)continue
        if(this.fine)this.inspections++
        const value=this.fine?similarity(this.anchor,normalized(block)):score
        if(value>=.94)matches.push(i)
      }
      if(matches.length!==1)return this.reject(matches.length?"ambiguous":"appearance",t)
      const cell=matches[0],old=this.path.at(-1)?.cell
      if(!old&&cell!==this.focus)return this.reject("seed",t)
      if(old&&cell!==old)this.moves++
      this.path.push({cell,atMs:t,readyMs:ready})
    }finally{data.fill(0)}
  }
  result(){
    const n=this.path.length,last=this.path.at(-1)
    return {state:this.reason?"interrupted":n<2?"unresolved":"consistent",reason:this.reason??(n<2?"short":"end"),
      matched:n,fromMs:this.path[0]?.atMs??null,untilMs:last?.atMs??null,breakMs:this.breakMs??null,
      lastCell:this.reason||n<2?null:last.cell,moves:this.moves,detailChecks:this.inspections}
  }
}

export async function compareCells(info,origin,batch,signal){
  const match=new AppearanceReview(origin.cell);let sample=1,prior=-1
  try{
    while(sample<=info.count&&!match.reason){
      signal.throwIfAborted();const group=await batch(sample,signal);signal.throwIfAborted()
      if(!Array.isArray(group)||!group.length||group.length>8||sample+group.length>info.count+1)throw Error("Invalid local sequence")
      for(const row of group){
        const {atMs,readyMs,texture}=row
        if(!Number.isFinite(atMs)||!Number.isFinite(readyMs)||atMs<=prior||atMs<0||atMs>readyMs||readyMs>2000)throw Error("Invalid time")
        const view=info.cells.find(v=>v.sample===sample)
        if(view&&(view.atMs!==atMs||view.readyMs!==readyMs))throw Error("History changed")
        prior=atMs;sample++
        if(atMs<origin.atMs)continue
        if(!match.path.length&&atMs-origin.atMs>90)match.reject("gap",atMs)
        else match.push(texture,atMs,readyMs)
        if(match.reason)break
      }
    }
    if(!match.reason&&(prior!==info.lastMs||info.trimmed||info.lastMs<1900))match.reject("incomplete",prior)
    return match.result()
  }finally{match.drop()}
}
