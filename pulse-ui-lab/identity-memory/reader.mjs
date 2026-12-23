import {readFileSync} from "node:fs"
import {join} from "node:path"
import {now} from "../../dsh-pulse/authoring/sense/native.js"

// The driver sees the published roster only, never the drawing log or expected answers.
export function roster(root,owner,variant,log){
  const binding={instance:"fixture",version:"1",context:"board"}
  const ids=new Map(),alias=v=>{if(!ids.has(v))ids.set(v,ids.size+1);return ids.get(v)}
  return {name:"roster",association:true,open:async({signal:watch})=>({binding,motionOwner:owner,read(){throw Error("not a generic reader")},
    associationAt({source,origin,stamp,signal}){
      watch.throwIfAborted();signal.throwIfAborted()
      const through=now()-(variant===11?100:0)
      const snapshot=JSON.parse(readFileSync(join(root,"record.json"),"utf8"))
      log.push({at:stamp,start:snapshot.stamp,through,revision:snapshot.revision,complete:snapshot.complete,
        views:snapshot.items.map(q=>[alias(q.key),alias(q.instance),alias(q.container),q.generation,q.box])})
      return {...snapshot,owner,binding,source,origin,through}
    }
  })}
}
