// This worker hosts QuickJS/Wasm. No Node object, host callback or module loader is
// installed in the guest. Only one serialized input enters a fresh runtime.
import { parentPort, workerData } from "node:worker_threads"
import { newQuickJSWASMModuleFromVariant } from "quickjs-emscripten-core"
import release from "@jitl/quickjs-wasmfile-release-sync"

const engine = await newQuickJSWASMModuleFromVariant(release)
const invoke = [
  "(() => {",
  "  const parse = JSON.parse, stringify = JSON.stringify, proto = Object.getPrototypeOf;",
  "  const finite = Number.isFinite, array = Array.isArray, plain = Object.prototype;",
  "  delete globalThis.Date; delete Math.random;",
  "  return (fn, text) => {",
  "    if (typeof fn !== 'function') throw Error('Expected a function expression');",
  "    return stringify(fn(parse(text)), (key, v) => {",
  "      if (v === null || typeof v === 'boolean' || typeof v === 'string') return v;",
  "      if (typeof v === 'number' && finite(v)) return v;",
  "      if (typeof v === 'object' && (array(v) || proto(v) === plain || proto(v) === null)) return v;",
  "      throw Error('Return synchronous finite JSON only');",
  "    });",
  "  };",
  "})()"
].join("\n")

function run(source, input) {
  const runtime = engine.newRuntime()
  runtime.setMemoryLimit(8 * 1024 * 1024)
  runtime.setMaxStackSize(256 * 1024)
  const end = performance.now() + 80
  runtime.setInterruptHandler(() => performance.now() >= end)
  const ctx = runtime.newContext()
  const handles = []
  function keep(handle) { handles.push(handle); return handle }
  function value(result) { return keep(ctx.unwrapResult(result)) }
  try {
    const call = value(ctx.evalCode(invoke, "pulse.js", { type: "global" }))
    const fn = value(ctx.evalCode("'use strict'; (" + source + "\n)", "skill.js", { type: "global" }))
    const result = value(ctx.callFunction(call, ctx.undefined, fn, keep(ctx.newString(input))))
    if (ctx.typeof(result) !== "string") throw Error("Missing JSON result")
    const text = ctx.getString(result)
    if (Buffer.byteLength(text) > 16384) throw Error("Output exceeds 16 KiB")
    return text
  } finally {
    for (const handle of handles.reverse()) handle.dispose()
    ctx.dispose()
    runtime.dispose()
  }
}

// The expected results and case labels never enter this worker.
function execute(input) {
  let step = 0, text = input
  try {
    let pipeline=workerData.sources
    if(Array.isArray(pipeline[0])){
      // The host chooses the pipeline, not the output of any guest function.
      pipeline=pipeline[input.index];text=input.payload
    }
    for (const source of pipeline) {
      step++
      text = run(source, text)
    }
    return {text}
  } catch (err) {
    const error = typeof err?.message === "string" ? err.message.slice(0, 240) : "Guest execution failed"
    return {step,error}
  }
}

if (workerData.stream) {
  // Keep the Wasm module warm, never the guest global environment.
  parentPort.on("message", input => parentPort.postMessage(execute(input)))
  parentPort.postMessage({ready:true})
} else {
  const results = []
  for (const input of workerData.inputs) {
    const row = execute(input)
    results.push(row)
    if (row.error !== undefined) break
  }
  parentPort.postMessage(results)
}
