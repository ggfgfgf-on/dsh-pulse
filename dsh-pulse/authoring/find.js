import {spawn} from "node:child_process"
import {z} from "zod"
import {compileSight} from "../visual/compile.js"

const directions={左:"left",右:"right",上:"top",下:"bottom"}
const colors={红:"red",橙:"orange",黄:"yellow",绿:"green",青:"cyan",蓝:"blue",紫:"purple",粉:"pink"}
const shapes={圆:"circle",圆形:"circle",圆点:"circle",方块:"square",正方形:"square",矩形:"rect",长方形:"rect",按钮:"rect",色块:"any",图案:"any"}
const usage="用法：/pulse follow find 蓝色方块、红色圆形，或 /pulse follow find 文字“保存”。可加最左边的、最右边的等方位，最多四项。"
function shape(raw){
  const m=/^([红橙黄绿青蓝紫粉])色?(?:的)?(圆形|圆点|圆|方块|正方形|矩形|长方形|按钮|色块|图案)?$/.exec(raw)
  if(!m)throw Error(usage)
  return {color:colors[m[1]],shape:shapes[m[2]]??"any"}
}
function selector(raw){
  const phrase=/^(?:文字|文本)?(?:“([^”]{1,32})”|"([^"]{1,32})")$/u.exec(raw.trim())
  if(phrase){
    const text=(phrase[1]??phrase[2]).trim()
    if(!text||/[\x00-\x1f]/.test(text))throw Error(usage)
    return {text}
  }
  const q=raw.replace(/\s/g,"")
  const pos=/^最([左右上下])(?:边|侧|面|方)?(?:的)?(.+)$/.exec(q)
  if(pos)return {...shape(pos[2]),extreme:directions[pos[1]]}
  const relative=/^(.+?)([左右上下])(?:边|侧|面|方)的(.+)$/.exec(q)
  if(relative)return {...shape(relative[3]),anchor:shape(relative[1]),side:directions[relative[2]]}
  return shape(q)
}

export function parseFind(raw){
  if(!/^follow (?:find|again)(?: |$)/.test(raw))return null
  if(raw.length>250||/[\r\n]/.test(raw))throw Error(usage)
  const timing=/ seconds=([1-9][0-9]?)$/.exec(raw),seconds=Number(timing?.[1]??12)
  if(seconds<4||seconds>60)throw Error("观察时长须为 4–60 秒。")
  const input=(timing?raw.slice(0,timing.index):raw).trim()
  if(input==="follow again")return {seconds,again:true}
  if(!input.startsWith("follow find "))throw Error(usage)
  const terms=[];let piece="",close=""
  for(const ch of input.slice(12)){
    if(close){piece+=ch;if(ch===close)close=""}
    else if(ch==="“"||ch==='"'){close=ch==="“"?"”":ch;piece+=ch}
    else if("和、,，".includes(ch)){terms.push(selector(piece));piece=""}
    else piece+=ch
  }
  if(close)throw Error(usage)
  terms.push(selector(piece))
  if(terms.length>4||terms.filter(t=>t.text).length>1||new Set(terms.map(q=>JSON.stringify(q))).size!==terms.length)throw Error("请给出一至四个不同的目标，一次最多一个文字短语。")
  return {terms,seconds,again:false}
}

const coord=z.number().int().min(0).max(1000)
const box=z.tuple([coord,coord,coord,coord]).refine(([x,y,r,b])=>x<r&&y<b)
const target=z.strictObject({slot:z.number().int().min(1).max(4),region:box.nullable(),segment:z.number().int().min(0).max(3600),
  state:z.enum(["following","candidate","confirming","missing","ambiguous","expired","different"])})
  .refine(t=>!!t.region===["following","candidate"].includes(t.state)&&(!t.region||t.segment>0)&&(t.state!=="following"||t.segment===1)&&(t.state!=="candidate"||t.segment>=2))
export const findDecision=z.strictObject({status:z.enum(["following","searching","stopped"]),
  reason:z.enum(["match","uncertain","scene","missing","ambiguous","invalid","gap","geometry","different","collision"]),
  targets:z.array(target).max(4),memory:z.string().regex(/^[a-zA-Z0-9+/=]{1,2304}$/).optional()})
  .refine(r=>r.targets.every((t,i)=>t.slot===i+1)&&(r.status==="stopped"?r.targets.length===0:
    r.targets.length>0&&r.targets.some(t=>t.region)===(r.status==="following")))

// Only the explicit quoted phrase uses Windows OCR. The helper sees one preview
// JPEG, never a desktop handle. The tracker must locate the glyphs again on a new frame.
export async function preparePhrase(signal){
  const binary=await compileSight("phrase")
  if(signal.aborted){await binary.clear();signal.throwIfAborted()}
  const p=spawn(binary.exe,[],{windowsHide:true,timeout:6500,signal})
  let reply=""
  const done=Promise.withResolvers()
  p.stderr.resume();p.on("error",()=>{});p.stdin.on("error",()=>p.kill())
  p.stdout.on("data",b=>{reply+=b.toString("ascii");if(reply.length>1024)p.kill()})
  p.once("close",async code=>{
    try{await binary.clear();done.resolve(code===0?JSON.parse(reply):null)}catch{done.resolve(null)}
  })
  return {done:done.promise,read(text,frame){
    p.stdin.end(JSON.stringify({text,jpeg:frame.jpeg})+"\n")
    return done.promise
  }}
}

// A native request is explicit. The ordinary find/again protocol is unchanged.
export function parseFast(raw){
  if(!/^follow fast(?: |$)/.test(raw))return null
  const usage="用法：/pulse follow fast 红色圆形、蓝色方块 [fps=12|30|60|auto]。固定 4–12 秒，自动 4–60 秒。文字、方位和同色多目标请用 /pulse follow find。"
  if(raw.length>250||/[\r\n]/.test(raw))throw Error(usage)
  const parts=raw.slice(11).trim().split(/ +/),values=new Map(),words=[]
  for(const token of parts){
    if(!token.includes("=")){if(values.size)throw Error(usage);words.push(token);continue}
    if(token==="fps=auto"&&!values.has("fps")){values.set("fps","auto");continue}
    const pair=/^(fps|seconds)=([1-9][0-9]?)$/.exec(token)
    if(!pair||values.has(pair[1]))throw Error(usage)
    values.set(pair[1],Number(pair[2]))
  }
  const adaptive=values.get("fps")==="auto"
  const hz=adaptive?60:values.get("fps")??30,seconds=values.get("seconds")??4
  if(![12,30,60].includes(hz)||seconds<4||seconds>(adaptive?60:12)||!words.length)throw Error(usage)
  let terms
  try{terms=parseFind("follow find "+words.join(" ")).terms}catch{throw Error(usage)}
  if(terms.some(q=>q.text||q.anchor||q.extreme)||new Set(terms.map(q=>q.color)).size!==terms.length)throw Error(usage)
  return {terms,seconds,hz,adaptive,again:false}
}
