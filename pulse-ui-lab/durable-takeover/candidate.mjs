import {readFile,writeFile,copyFile,mkdir} from "node:fs/promises"
import {join,basename,dirname} from "node:path"
import {tmpdir} from "node:os"
import {pathToFileURL} from "node:url"
import assert from "node:assert/strict"
export async function build(root){
  assert.equal(dirname(root),tmpdir());assert.match(basename(root),/^pulse45-clock-[a-zA-Z0-9]{6}$/)
  const src="../../dsh-pulse/";const current=await readFile(src+"bridge.js","utf8")
  const names=Array.from(current.matchAll(/"([A-Za-z]+[.]cs)"/g),m=>m[1]);assert.ok(names.includes("Follow.cs")&&names.includes("Studio.cs"))
  await mkdir(join(root,"native"));await mkdir(join(root,"test"))
  for(const file of names){const text=await readFile(src+"native/"+file,"utf8")
    if(file!=="Follow.cs"){await copyFile(src+"native/"+file,join(root,"native",file));continue}
    const old=["if(follow.even&&follow.samples==1&&time.ElapsedMilliseconds>=fastStart+55){","                nextGrab=time.ElapsedMilliseconds;WakePreview();"].join("\n")
    const fix=["if(follow.even&&follow.samples==1&&fastSlot==1){","                nextGrab=Math.Max(time.ElapsedMilliseconds,fastStart+36);WakePreview();"].join("\n")
    assert.ok(text.includes(old));await writeFile(join(root,"native",file),text.replace(old,fix),{flag:"wx"})
  }
  for(const name of ["EventTrial.cs","WindowCheck.cs"])await copyFile(src+"test/"+name,join(root,"test",name))
  const entry=join(root,"bridge.mjs");await writeFile(entry,current,{flag:"wx"});const b=await import(pathToFileURL(entry).href);return b.compile("--event-trial")
}
