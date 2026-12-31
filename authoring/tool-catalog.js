import {inspectParameters} from "./tool-schema.js"
import {screenTools} from "./screen/host.js"
import {controlTool,ruleTool} from "./panel-tools.js"
import {flowTool} from "./workbench.js"
import {storyTool} from "./story.js"
import {followTool} from "./live-follow.js"
import {senseTool} from "./sense/hub.js"
import {chainTool,skillTool} from "./tool.js"
import {programTool} from "./program.js"
import {taskTool} from "./task-board.js"

// Use the production factories, without opening a workspace, grant or panel.
export function toolParameters(desktop=true){
  const unavailable=()=>{throw Error("metadata only")}
  const factories=[controlTool,ruleTool,flowTool,storyTool,followTool,senseTool,chainTool,skillTool,programTool,taskTool]
  const definitions=factories.map(make=>make(unavailable))
  if(desktop)definitions.push(...screenTools(unavailable))
  return definitions.map(({name,parameters})=>({name,parameters}))
}

export function inspectTools(desktop=true){
  const tools=toolParameters(desktop).map(inspectParameters)
  const names=new Set(tools.map(t=>t.name))
  return {ok:names.size===tools.length&&tools.every(t=>t.ok),tools,
    bytes:tools.reduce((n,r)=>n+r.bytes,0),issues:tools.flatMap(r=>r.issues),
    scope:"local-parameters",onlineVerified:false}
}
