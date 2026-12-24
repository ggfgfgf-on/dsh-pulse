// Replay screenshots of a private Edge job queue. Models receive selected frames only.
import {createRequire} from "node:module"
import {createHash} from "node:crypto"
import {resolve} from "node:path"
import {mkdir,writeFile} from "node:fs/promises"
import assert from "node:assert/strict"
import {launchInference} from "../../authoring/runtime/process.js"
const require=createRequire(import.meta.url),lib=process.env.PULSE_BENCH_PLAYWRIGHT||"playwright-core"
const {chromium}=require(lib),pack=resolve(process.argv[2])
const browser=await chromium.launch({channel:"msedge",headless:true})
const scenes=[],version=browser.version()
try{
  const page=await browser.newPage({viewport:{width:384,height:256},offline:true})
  await page.setContent('<style>body{background:#e9f1f2;font:16px Arial;margin:18px}header{font-weight:bold}progress{width:100%;height:23px}div{display:flex;justify-content:space-between;padding:9px;margin:4px;background:white}b{min-width:116px;text-align:center}</style><header>Work queue</header><progress max="100"></progress>'+[1,2,3,4].map(k=>`<div>Order ${k}<b>Pending</b></div>`).join(""))
  for(let i=0;i<8;i++){
    const events=Array.from({length:4},(_,j)=>{const a=5+14*j+((7*i+3*j)%9);return [a,a+2+(i+j)%4]})
    const frames=[],hash=createHash("sha256")
    for(let t=0;t<64;t++){
      const active=events.some(([a,b])=>a<=t&&t<b)
      await page.evaluate(({i,t,active})=>{
        document.querySelector("progress").value=(t*(i%2?9:6)+7*i)%100
        document.querySelectorAll("b").forEach((node,j)=>{
          const lit=i%4===j&&active;node.style.background=lit?"#087256":"#dee7e9";node.style.color=lit?"white":"#344d58";node.textContent=lit?"Ready":"Pending"
        })
      },{i,t,active})
      const png=await page.screenshot({type:"png",timeout:3000});hash.update(png)
      const bytes=await page.evaluate(async b=>{
        const img=await createImageBitmap(new Blob([Uint8Array.from(atob(b),c=>c.charCodeAt(0))],{type:"image/png"}))
        const c=new OffscreenCanvas(48,32).getContext("2d");c.drawImage(img,0,0,48,32);img.close()
        return Array.from(c.getImageData(0,0,48,32).data).filter((_,j)=>j%4!==3)
      },png.toString("base64"))
      const grid=Array(16).fill(0)
      for(let n=0;n<bytes.length;n+=3)grid[Math.floor(n/1152)*4+Math.floor((n%144)/36)]+=(bytes[n]*.299+bytes[n+1]*.587+bytes[n+2]*.114)/(96*255)
      frames.push({rgb:Buffer.from(bytes).toString("base64"),grid:grid.map(x=>Math.min(1,x))})
    }
    scenes.push({events,frames,id:i,sha256:hash.digest("hex")})
  }
}finally{await browser.close()}
const out={browser:version,scenes:scenes.map(({frames,...s})=>s),policies:{}}
for(const p of ["fixed","sync","value","filter","auto","auto-rgb"]){
  const model=p==="fixed"?null:await launchInference(p,{pack,device:"cpu"})
  try{
    let hits=0;const paths=[]
    for(const {frames,events} of scenes){
      model?.reset();const path=[0]
      for(let j=0;j<12;j++){
        const t=path.at(-1),next=(j+1)*5.25
        if(!model){path.push(Math.round(next)===next+.5&&Math.floor(next)%2===0?Math.floor(next):Math.round(next));continue}
        const frame=frames[t],pixels=["filter","auto-rgb"].includes(p)
        const decision=await model.infer({at:t*16,work:4,...(pixels?{rgb:frame.rgb}:{grid:frame.grid})})
        const want=decision.reason==="ok"?decision.interval/16:5
        path.push(Math.max(t+2,63-8*(11-j),Math.min(t+want,t+8,63-2*(11-j))))
      }
      assert.equal(path.length,13);assert.equal(path.at(-1),63);paths.push(path)
      hits+=events.filter(([a,b])=>path.some(t=>a<=t&&t<b)).length
    }
    out.policies[p]={hits,events:32,reads:104,paths};console.log(p,hits,32)
  }finally{if(model)await model.close()}
}
if(process.argv.includes("--record")){const d=new URL("../../results/field-62/",import.meta.url);await mkdir(d,{recursive:true});await writeFile(new URL("page.json",d),JSON.stringify(out,null,1)+"\n",{flag:"wx"})}
