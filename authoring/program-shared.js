// One writer per slot. Pass memory to a worker and send only its publication
// descriptor through the source callback. Pixels never become a tool argument.
const header=16
function bytesFor(width,height){
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<20||height<20||width>1280||height>900||
     width*height>1048576)throw Error("shared-geometry")
  return width*height*4
}

export function sharedPixels(width,height){
  const memory=new SharedArrayBuffer(header+bytesFor(width,height))
  new Int32Array(memory,0,4).set([0,width,height,0])
  return memory
}

export function publishPixels(memory,data,sequence,at){
  if(!(memory instanceof SharedArrayBuffer)||memory.byteLength<header||!Number.isSafeInteger(sequence)||sequence<0||
     !Number.isFinite(at)||at<0||at>performance.now())throw Error("shared-frame")
  const state=new Int32Array(memory,0,4),size=bytesFor(state[1],state[2])
  if(!(data instanceof Uint8Array)||data.byteLength!==size||memory.byteLength!==size+header||data.buffer===memory)
    throw Error("shared-geometry")
  const before=Atomics.load(state,0)
  if((before&1)||Atomics.compareExchange(state,0,before,before+1)!==before)throw Error("shared-busy")
  let epoch
  try{new Uint8Array(memory,header,size).set(data)}finally{epoch=(before+2)|0;Atomics.store(state,0,epoch)}
  return {format:"shared-bgrx",memory,epoch,sequence,at}
}

// Single writer, two alternating surfaces, still one pending notification.
// Worker and consumer must use the same monotonic acquisition clock.
export function pairedPublisher(width,height){
  const slots=[sharedPixels(width,height),sharedPixels(width,height)]
  let index=0,seq=-1,stamp=-1
  return (data,sequence,at)=>{
    if(sequence<=seq||at<=stamp||data?.buffer instanceof SharedArrayBuffer)throw Error("shared-order")
    const frame=publishPixels(slots[index],data,sequence,at)
    index^=1;seq=sequence;stamp=at
    return frame
  }
}

export function accessPixels(frame,width,height){
  const {memory,epoch}=frame,size=bytesFor(width,height)
  if(!(memory instanceof SharedArrayBuffer)||memory.byteLength!==size+header||
     !Number.isInteger(epoch)||(epoch&1)||epoch!==(epoch|0)||epoch===0)throw Error("shared-frame")
  const state=new Int32Array(memory,0,4)
  if(state[1]!==width||state[2]!==height)throw Error("shared-geometry")
  return ()=>{
    if(Atomics.load(state,0)!==epoch)return null
    const bytes=Buffer.from(new Uint8Array(memory,header,size))
    return Atomics.load(state,0)===epoch?bytes:null
  }
}
