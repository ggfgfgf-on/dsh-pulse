import {readFileSync} from "node:fs"
import {createHash} from "node:crypto"
import assert from "node:assert/strict"
import {train,report} from "../test/train-sensor.js"
import {fitServo,runServo} from "../test/run-servo.js"
import {assess} from "../visual/score.js"

// Deliberately limited to synthetic inputs and numeric fixtures. No host or devices.
const json=n=>JSON.parse(readFileSync(new URL("../"+n,import.meta.url),"utf8"))
const sensor=json("sensor-model.json"),servo=json("servo-model.json")
assert.deepEqual(train(),sensor)
assert.deepEqual(fitServo(),servo)
const canvas=assess(json("results/canvas-v3/events.json"),180)
assert.deepEqual([canvas.first,canvas.moves,canvas.safeStops,canvas.unexpectedMarkers,canvas.notObserved,canvas.failures.length],[180,360,180,0,0,0])
const replay={source:"synthetic",sensor:report(sensor),servo:runServo(servo),canvas:{first:canvas.first,moves:canvas.moves,safeStops:canvas.safeStops}}
const digest=createHash("sha256").update(JSON.stringify(replay)).digest("hex")
const checks={sensor:true,servo:true,canvas:true,streams:4000,series:replay.servo.seriesPerCondition*Object.keys(replay.servo.scenarios).length,digest}
if(process.argv.includes("--json"))console.log(JSON.stringify({checks,replay}))
else {
  console.log("OK: reproduced sensor-model.json and servo-model.json from synthetic data.")
  console.log(`Replay: ${checks.streams} synthetic streams, ${checks.series} timing sequences, ${canvas.safeStops} stops on the lab canvas.`)
  console.log("SHA-256:",digest)
}
