import {driverBusy} from "./browser-gesture.js"

// A pause gates the next decision. It cannot suspend a pressed button, an
// outstanding receipt, the source lease or the pre-approved clock.
export function actionWindow(signal){
  let phase="review",paused,epoch=0
  return {
    enter(next){phase=next},
    status(){return {phase:signal.aborted?"stopping":phase,pauseRequested:!!paused}},
    get epoch(){return epoch},
    get paused(){return !!paused},
    pause(){
      if(paused||signal.aborted)return false
      paused=Promise.withResolvers();epoch++;return true
    },
    resume(){
      if(!paused||signal.aborted)return false
      paused.resolve();paused=null;return true
    },
    async ready(live){
      while(paused){
        live.throwIfAborted();phase="paused"
        const wake=paused.resolve
        live.addEventListener("abort",wake,{once:true})
        try{await paused.promise}finally{live.removeEventListener("abort",wake)}
        live.throwIfAborted()
      }
    }
  }
}

// Raw Host ports can outlive their grant. Treat the original provider, not
// its session wrapper or attempt ID, as the owner of an unresolved delivery.
export const sourcePages=new WeakMap()
const sending=new WeakSet(),reviews=new WeakMap()
function ownerOf(port){
  const source=port.provider??port
  return sourcePages.get(source)??source
}
export function pendingReview(port){return reviews.has(ownerOf(port))}
export function lockReview(port,id){
  const owner=ownerOf(port),ids=reviews.get(owner)??new Set()
  ids.add(id);reviews.set(owner,ids)
}
export function unlockReview(port,id){
  const owner=ownerOf(port),ids=reviews.get(owner)
  if(!ids?.delete(id))return false
  if(!ids.size)reviews.delete(owner)
  return true
}
export function sendingInput(port){
  const owner=ownerOf(port)
  return sending.has(owner)||driverBusy(owner)
}
// Timed-out native reads keep their owner fenced until the original promise
// settles. Neither stopping the caller nor opening a new binding drains it.
const reading=new WeakSet()
export function readBusy(port){return reading.has(ownerOf(port))}
export function canReview(port){
  const source=port.provider??port,page=sourcePages.get(source)
  if(!sendingInput(port))return true
  try{return page?.isClosed()===true}catch{return false}
}
export async function readOnce(port,acquire){
  const owner=ownerOf(port)
  if(reading.has(owner))throw Error("capture-busy")
  reading.add(owner)
  try{return await acquire()}finally{reading.delete(owner)}
}

export async function sendInput(port,command,signal){
  const owner=ownerOf(port)
  if(reviews.has(owner)||sendingInput(port)||readBusy(port))throw Error("driver-busy")
  sending.add(owner)
  try{return await port.input(command,signal)}finally{sending.delete(owner)}
}
