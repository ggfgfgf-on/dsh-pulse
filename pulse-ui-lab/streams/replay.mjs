import {readFile} from "node:fs/promises"
import {createInterface} from "node:readline"
import {withStreamWorker} from "../../dsh-pulse/authoring/isolate.js"

const model=JSON.parse(await readFile(new URL("model.json",import.meta.url),"utf8"))
const sources=[model.driver.source,model.revision.source]
await withStreamWorker(sources,AbortSignal.timeout(90000),async step=>{
  for await (const line of createInterface({input:process.stdin,crlfDelay:Infinity})){
    const frames=JSON.parse(line)
    let memory=null, last=null, reset=null, steps=0
    for (const observation of frames){
      const meta={seq:steps+1,elapsedMs:steps*55,deltaMs:steps?55:null}
      const active=await step({observation,meta,memory})
      if(active.error)throw Error(active.error)
      last=active.value;memory=last.memory;steps++
      if(last.status!=="running")break
    }
    if (steps) {
      // With all earlier memory cleared, the last input determines the answer.
      reset=(await step({observation:frames[steps-1],meta:{seq:steps,elapsedMs:(steps-1)*55,deltaMs:55},memory:null})).value
    }
    process.stdout.write(JSON.stringify({steps,last,reset})+"\n")
  }
})
