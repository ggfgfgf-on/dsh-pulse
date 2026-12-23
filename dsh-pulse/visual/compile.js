import {execFile} from "node:child_process"
import {promisify} from "node:util"
import {copyFile, mkdtemp, readdir, rm} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {fileURLToPath} from "node:url"

const exec=promisify(execFile)
const root=fileURLToPath(new URL(".",import.meta.url))
export async function compileSight(test=false){
  if(process.platform!=="win32") throw Error("视觉面板需要 Windows")
  const win=process.env.WINDIR || "C:/Windows"
  const fx=join(win,"Microsoft.NET/Framework64/v4.0.30319")
  const refs=["System.Drawing.dll","System.Windows.Forms.dll","System.Web.Extensions.dll",
    join(fx,"System.Runtime.WindowsRuntime.dll"),
    ...["Foundation","Media","Graphics","Storage","Globalization"].map(name=>
      join(win,"System32/WinMetadata/Windows."+name+".winmd"))]
  for(const name of ["System.Runtime","System.Runtime.InteropServices.WindowsRuntime"]){
    const gac=join(win,"Microsoft.NET/assembly/GAC_MSIL",name)
    const version=(await readdir(gac)).find(n=>n.startsWith("v4.0_4.0.0.0__"))
    if(!version)throw Error("缺少 Windows Runtime 引用: "+name)
    refs.push(join(gac,version,name+".dll"))
  }
  const folder=await mkdtemp(join(tmpdir(),"pulse-sight-"))
  const exe=join(folder,"Sight.exe")
  const clear=()=>rm(folder,{recursive:true,force:true,maxRetries:3})
  try {
    await copyFile(join(root,"track.py"),join(folder,"track.py"))
    const files=test==="phrase"?["SightFrame.cs","Phrase.cs"]:["SightFrame.cs","SightWindow.cs","Anchor.cs","Sight.cs"]
    if(test===true)files.push("../test/CanvasCheck.cs")
    await exec(join(fx,"csc.exe"),["/nologo","/utf8output","/codepage:65001","/platform:x64","/optimize+",
      "/out:"+exe,"/main:"+(test==="phrase"?"Phrase":test?"CanvasCheck":"Sight"),...refs.map(ref=>"/r:"+ref),
      ...files.map(f=>join(root,f))],{cwd:folder,windowsHide:true,timeout:15000})
    return {exe,clear}
  } catch(err) {await clear();throw Error(err.stdout || err.message)}
}
