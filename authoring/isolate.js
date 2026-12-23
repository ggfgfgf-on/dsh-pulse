import { Worker } from "node:worker_threads"

export function jsonText(value, maxBytes = 16384) {
  let left = 4096
  function visit(v, depth) {
    if (--left < 0 || depth > 24) throw Error("JSON exceeds depth or item limit")
    if (v === null || typeof v === "string" || typeof v === "boolean" || Number.isFinite(v)) return
    if (!v || typeof v !== "object") throw Error("Expected finite JSON")
    if (Array.isArray(v)) {
      for (const item of v) visit(item, depth + 1)
    } else {
      for (const key of Object.keys(v)) visit(v[key], depth + 1)
    }
  }
  visit(value, 0)
  const text = JSON.stringify(value)
  if (Buffer.byteLength(text) > maxBytes) throw Error(`JSON exceeds ${maxBytes} bytes`)
  return text
}

function spawnWorker(data) {
  const worker = new Worker(new URL("./worker.js", import.meta.url), {
    workerData:data, execArgv:[], env:{}, resourceLimits:{maxOldGenerationSizeMb:48,stackSizeMb:3},
    stdout:true, stderr:true
  })
  worker.stdout.resume()
  worker.stderr.resume()
  return worker
}

function decode(result) {
  if (result.error !== undefined) return result
  const value = JSON.parse(result.text)
  jsonText(value)
  return {value}
}

// Exactly one outstanding exchange. The outer watchdog also covers guest parsing
// and serialization, which need not call QuickJS interrupt hooks frequently.
function exchange(worker, signal, timeout, input) {
  signal.throwIfAborted()
  const {promise,resolve,reject} = Promise.withResolvers()
  const abort = () => reject(Error("Cancelled"))
  const timer = setTimeout(() => reject(Error("Execution timed out")), timeout)
  const failed = () => reject(Error("Isolated worker failed"))
  worker.once("exit", failed)
  worker.once("message", resolve)
  worker.once("error", failed)
  signal.addEventListener("abort", abort, {once:true})
  if (input !== undefined) worker.postMessage(input)
  return promise.finally(() => {
    clearTimeout(timer)
    signal.removeEventListener("abort",abort)
    worker.off("message",resolve)
    worker.off("exit",failed)
    worker.off("error",failed)
  })
}

export async function isolate(sources, inputs, signal) {
  signal.throwIfAborted()
  const worker = spawnWorker({sources, inputs:inputs.map(input => jsonText(input,65536))})
  try {
    return (await exchange(worker,signal,2500)).map(decode)
  } finally {
    await worker.terminate()
  }
}

export async function withStreamWorker(sources, signal, consume) {
  signal.throwIfAborted()
  const worker=spawnWorker({sources,stream:true})
  const broken=new AbortController()
  const stop=AbortSignal.any([signal,broken.signal])
  const fail=()=>broken.abort()
  worker.on("error",fail)
  worker.on("exit",fail)
  try {
    const ready=await exchange(worker,stop,900)
    if (!ready.ready) throw Error("Worker startup failed")
    const step=async(input,index=0)=>{
      const payload=jsonText(input,65536)
      const message=Array.isArray(sources[0])?{index,payload}:payload
      return decode(await exchange(worker,stop,300,message))
    }
    return await consume(step,stop)
  } finally {
    await worker.terminate()
  }
}
