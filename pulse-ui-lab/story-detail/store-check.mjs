import {compile,buildDir} from "../../dsh-pulse/authoring/sense/native.js"
import {spawn} from "node:child_process"
import {fileURLToPath} from "node:url"
import {rm} from "node:fs/promises"
import {join} from "node:path"
import {readdir} from "node:fs/promises"
import assert from "node:assert/strict"
const root=await buildDir()
try{
  const net=join(process.env.SystemRoot,"Microsoft.NET"),fx=join(net,"Framework64/v4.0.30319")
  const gac=join(net,"assembly/GAC_MSIL/System.Speech")
  const speech=join(gac,(await readdir(gac)).find(s=>s.startsWith("v4.0_4.")),"System.Speech.dll")
  const sources=["StoreCheck.cs",...["Servo","WarmRead","Vision","Window","RecordPreview","GridPreview","Studio","Storyboard"].map(k=>"../../dsh-pulse/native/"+k+".cs")]
  const exe=await compile(root,"StoreCheck",sources.map(n=>fileURLToPath(new URL(n,import.meta.url))),[speech,
    ...["UIAutomationClient","UIAutomationTypes","WindowsBase"].map(n=>join(fx,"WPF",n+".dll")),
    "System.Web.Extensions.dll","System.Windows.Forms.dll","System.Drawing.dll"])
  const child=spawn(exe,[],{stdio:"inherit",windowsHide:true,timeout:9000})
  assert.equal(await new Promise((res,rej)=>{child.once("error",rej);child.once("close",res)}),0)
}finally{await rm(root,{recursive:true,force:true,maxRetries:4})}
