import {inspectTools} from "../authoring/tool-catalog.js"
const report=inspectTools()
console.log(JSON.stringify(report))
if(!report.ok)process.exitCode=1
