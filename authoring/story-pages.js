import {z} from "zod"

const usage="用法：/pulse story wide [seconds=正整数|continuous] [cells=正整数]。连续观察用 /pulse story finish 收尾。长分镜只看画面。"
export function wideOptions(options){
  if(options[0]!=="wide")return null
  const values=new Map()
  for(const s of options.slice(1)){
    const item=/^(seconds|cells)=([1-9][0-9]*)$/.exec(s)
    const open=s==="continuous"
    if(!open&&!item)throw Error(usage)
    const name=open?"seconds":item[1],value=open?0:Number(item[2])
    if(values.has(name)||!Number.isSafeInteger(value))throw Error(usage)
    values.set(name,value)
  }
  const seconds=values.get("seconds")??8,durationMs=seconds*1000
  if(!Number.isSafeInteger(durationMs))throw Error(usage)
  const cellLimit=values.get("cells")??(seconds>12?12*Math.ceil(seconds/8):12)
  return {durationMs,cellLimit,...(seconds===0?{untilFinish:true}:{})}
}

const pos=z.int().positive(),time=z.number().nonnegative().max(Number.MAX_SAFE_INTEGER)
const hint=z.array(z.int().min(0).max(1000)).length(4).refine(([l,t,r,b])=>l<r&&t<b)
const schema=z.object({
  page:pos,offset:z.int().nonnegative(),startMs:time,endMs:time,firstMs:time,lastMs:time,maxGapMs:time,
  width:pos.max(1024),height:pos.max(720),count:pos,reusedFrames:z.int().nonnegative().optional(),candidates:pos.max(240),cellLimit:pos.max(16),
  cells:z.array(z.strictObject({cell:pos,atMs:time,readyMs:time,changeRegion:hint.nullish(),role:z.enum(["change","context"])})).min(1).max(16)
})

// Only metadata is kept in JS. Native pages arrive in order; their cells have
// global numbers, so a later page cannot reinterpret an earlier zoom request.
export class StoryPages {
  pages=[];cells=0;count=0;recordedMs=0;complete=false;finishing=false
  constructor(profile){this.profile=profile}
  static for(profile){
    if(profile&&(profile.untilFinish||profile.durationMs>12000||profile.cellLimit>16))return new StoryPages(profile)
  }
  accept(m){
    if(this.complete)return false
    const {durationMs,cellLimit,untilFinish}=this.profile
    if(m.kind==="story-progress"){
      if(!Number.isFinite(m.atMs)||m.atMs<this.recordedMs||m.atMs>(durationMs||Number.MAX_SAFE_INTEGER))return false
      this.recordedMs=m.atMs;return true
    }
    if(m.kind==="story-complete"){
      if(!this.pages.length||m.pages!==this.pages.length||!Number.isFinite(m.expires))return false
      this.complete=true;return true
    }
    const parsed=schema.safeParse(m);if(!parsed.success)return false
    const p=parsed.data,prev=this.pages.at(-1)
    if(p.page!==this.pages.length+1||p.offset!==this.cells||p.startMs<(prev?.endMs??0)||
       p.firstMs<p.startMs||p.lastMs>p.endMs||p.firstMs>p.lastMs||p.startMs>=p.endMs||
       (prev&&(prev.width!==p.width||prev.height!==p.height||p.firstMs<=prev.lastMs))||
       p.cells.length>p.cellLimit||p.cells.length>p.candidates||p.candidates>p.count||(p.reusedFrames??0)>p.count||
       (!untilFinish&&(p.endMs>durationMs||this.cells+p.cells.length>cellLimit))||
       p.cells.at(-1).atMs!==p.lastMs||!p.cells.every((c,i)=>c.cell===this.cells+i+1&&c.atMs>=p.firstMs&&
         c.atMs<=c.readyMs&&c.readyMs<=(durationMs||Number.MAX_SAFE_INTEGER)&&(!i||c.atMs>p.cells[i-1].atMs)))return false
    this.pages.push(p);this.cells+=p.cells.length;this.count+=p.count;return true
  }
  status(){
    const {durationMs,cellLimit,untilFinish}=this.profile
    return {mode:"wide",state:this.complete?"ready":this.finishing?"finishing":"recording",
      durationMs:durationMs||null,...(untilFinish?{continuous:true,cellsPer8s:cellLimit}:{cellLimit}),
      pages:this.pages.length,cells:this.cells,count:this.count,
      recordedMs:Math.max(this.recordedMs,this.pages.at(-1)?.lastMs??0),
      guide:"Read published pages while recording. Use index for times, sheet with page or atMs, then zoom with its global cell number."}
  }
  find(args){
    if(args.atMs===undefined&&args.cell===undefined)return this.pages[(args.page??1)-1]
    let a=0,b=this.pages.length
    while(a<b){
      const mid=Math.floor((a+b)/2),p=this.pages[mid]
      if(args.cell!==undefined?args.cell>p.offset+p.cells.length:args.atMs>=p.endMs)a=mid+1
      else b=mid
    }
    const page=this.pages[a]
    if(page&&args.atMs!==undefined&&args.atMs<page.startMs)throw Error("该时刻没有采到画面，请查 index 里的时间范围。")
    return page
  }
  index(args){
    const first=args.atMs===undefined?(args.page??1):this.find(args)?.page
    if(!first||first>this.pages.length+1)throw Error("没有这一页，请检查时间范围或录制进度。")
    const pages=this.pages.slice(first-1,first+19).map(p=>({page:p.page,startMs:p.startMs,endMs:p.endMs,
      firstMs:p.firstMs,lastMs:p.lastMs,firstCell:p.offset+1,lastCell:p.offset+p.cells.length,count:p.count,maxGapMs:p.maxGapMs}))
    const nextPage=first+pages.length
    return {...this.status(),entries:pages,...(nextPage<=this.pages.length||!this.complete?{nextPage}:{})}
  }
}
