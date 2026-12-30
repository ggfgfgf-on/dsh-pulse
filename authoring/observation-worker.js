import {parentPort,workerData} from "node:worker_threads"
import {opaquePixels} from "./frame-encoder.js"
import {pairedPublisher} from "./program-shared.js"

// No browser handle, window identity, input method or file is sent here.
const {width,height}=workerData,publish=pairedPublisher(width,height)
let lastPng,lastPixels,prior=0
parentPort.on("message",({data,sequence,at,base})=>{
  if(sequence!==++prior)throw Error("pixel-order")
  const begin=performance.now(),png=Buffer.from(data.buffer,data.byteOffset,data.byteLength)
  // Each notification follows a new acquisition. Equality skips only decoding.
  const same=lastPng?.equals(png)===true
  if(!same){lastPixels=opaquePixels(png,width,height);lastPng=png}
  // Only the immediately preceding successful read can elide publication.
  const reuse=same&&!!lastPixels&&base===sequence-1
  const frame=lastPixels&&!reuse?publish(lastPixels,sequence,at):null
  parentPort.postMessage({frame,sequence,at,same,reuse,decodeMs:performance.now()-begin})
})
parentPort.postMessage({ready:true})
