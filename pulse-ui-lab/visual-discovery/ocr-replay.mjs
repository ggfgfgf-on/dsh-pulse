import {readFile,writeFile,mkdir,mkdtemp,rm} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {createHash} from "node:crypto"
import {gunzipSync} from "node:zlib"
import {pathToFileURL} from "node:url"
import assert from "node:assert/strict"
import {preparePhrase,parseFind} from "../../dsh-pulse/authoring/find.js"
const load=async name=>JSON.parse(await readFile(name))
const hash=b=>createHash("sha256").update(b).digest("hex")
const original=await load("capture-version.json"),manifest=await load("live-lock.json")
const root=await mkdtemp(join(tmpdir(),"pulse25-ocr-"))
const results=[]
try{
  for(const f of ["visual/SightFrame.cs","visual/Phrase.cs","visual/compile.js","visual/track.py"]){
    const key="../../dsh-pulse/"+f,target=join(root,f);await mkdir(join(root,"visual"),{recursive:true})
    const text=original[key]?Buffer.from(original[key].join("\n")+"\n"):await readFile(key)
    if(manifest[key])assert.equal(hash(text),manifest[key]);await writeFile(target,text,{flag:"wx"})
  }
  const {compileSight}=await import(pathToFileURL(join(root,"visual/compile.js")))
  const {spawn}=await import("node:child_process")
  const old=await compileSight("phrase")
  try{
    for(const label of ["first","second","final"])for(const index of [8,9]){
      const key=label+"-"+index+".run.gz",raw=await readFile(key),d=JSON.parse(gunzipSync(raw)),r=d.record[0],query=parseFind("follow find "+d.phrase).terms[0].text
      const frame=r.frames[0],record=await new Promise((resolve,reject)=>{
        const p=spawn(old.exe,[],{timeout:5000,windowsHide:true});let reply="";p.stdout.on("data",s=>reply+=s);p.stderr.resume()
        p.once("error",reject);p.once("close",code=>code?reject(Error("OCR "+code)):resolve(JSON.parse(reply)));p.stdin.end(JSON.stringify({text:query,jpeg:frame.jpeg})+"\n")
      })
      const helper=await preparePhrase(AbortSignal.timeout(6000)),now=await helper.read(query,frame)
      results.push({file:key,digest:hash(raw),record,now,used:label==="final"?now:record})
    }
  }finally{await old.clear()}
}finally{await rm(root,{recursive:true,force:true,maxRetries:3})}
console.log(results.map(r=>[r.file,r.record.length,r.now.length]))
if(process.argv[2]==="record")await writeFile("ocr.json",JSON.stringify(results,null,2),{flag:"wx"})
else assert.deepEqual(results,await load("ocr.json"))
