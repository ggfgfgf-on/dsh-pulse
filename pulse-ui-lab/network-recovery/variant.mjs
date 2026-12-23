import {join,dirname,basename} from "node:path"
import {tmpdir} from "node:os"
import {mkdir,readFile,writeFile,copyFile,cp} from "node:fs/promises"
import {pathToFileURL} from "node:url"
import assert from "node:assert/strict"
export async function prepare(root){
  assert.equal(dirname(root),tmpdir());assert.match(basename(root),/^pulse46-clock-[a-zA-Z0-9]{6}$/)
  const folder=join(root,"variant"),src="../../dsh-pulse";await mkdir(folder)
  const code=await readFile("../authoring/host.mjs","utf8");const hostFile=join(root,"lean-host.mjs")
  await writeFile(hostFile,code.replace("../../dsh-pulse/index.js","./variant/index.js"),{flag:"wx"})
  const prev=JSON.parse(await readFile("../durable-takeover/release.json"))
  const inputs=[...Object.keys(prev.files),"authoring/network-preview.js"]
  for(const name of inputs){
    if(!/^[A-Za-z0-9_./-]+$/.test(name)||name.includes("..")||name.startsWith("/")||name.startsWith("test/")||name.startsWith("native/"))continue
    const dest=join(folder,name),from=join(src,name);await mkdir(dirname(dest),{recursive:true})
    if(name==="authoring/live-follow.js"){
      const source=await readFile(from,"utf8"),find='["-I","-B","-u",t.scene?sceneScript:views?viewScript:terms?finder:script]'
        const change='t.scene?["-I","-B","-u","-S",sceneScript]:["-I","-B","-u",views?viewScript:terms?finder:script]'
      assert.ok(source.includes(find));await writeFile(dest,source.replace(find,change),{flag:"wx"})
    }else if(name==="visual/scene_bank.py"){
      const source=await readFile(from,"utf8");assert.ok(source.includes("import numpy as np"))
      const include="import os\nsys.path.append(os.path.join(sys.prefix,'Lib','site-packages'))\nimport numpy as np"
      await writeFile(dest,source.replace("import numpy as np",include),{flag:"wx"})
    }else await copyFile(from,dest)
  }
  await cp(join(src,"node_modules/zod"),join(root,"node_modules/zod"),{recursive:true,dereference:true})
  return (await import(pathToFileURL(hostFile).href)).open
}
