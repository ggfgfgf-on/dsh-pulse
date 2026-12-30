import {inspectParameters} from "./tool-schema.js"
import {controlTool,ruleTool} from "./panel-tools.js"
import {flowTool} from "./workbench.js"
import {storyTool} from "./story.js"
import {followTool} from "./live-follow.js"
import {senseTool} from "./sense/hub.js"
import {chainTool,skillTool} from "./tool.js"
import {programTool} from "./program.js"
import {taskTool} from "./task-board.js"

// Use the production factories, without opening a workspace, grant or panel.
export function toolParameters(){
  const unavailable=()=>{throw Error("metadata only")}
  const factories=[controlTool,ruleTool,flowTool,storyTool,followTool,senseTool,chainTool,skillTool,programTool,taskTool]
  return factories.map(make=>{
    const {name,parameters}=make(unavailable)
    return {name,parameters}
  })
}

export function inspectTools(){
  const tools=toolParameters().map(inspectParameters)
  const names=new Set(tools.map(t=>t.name))
  return {ok:names.size===tools.length&&tools.every(t=>t.ok),tools,
    bytes:tools.reduce((n,r)=>n+r.bytes,0),issues:tools.flatMap(r=>r.issues),
    scope:"local-parameters",onlineVerified:false}
}
