import {randomUUID} from "node:crypto"
import {deflateRawSync,inflateRawSync} from "node:zlib"

// Exact BGRX deltas for a caller-owned handoff. No network, files or capture here.
// Regions are 32px aligned. A large edit is cheaper as a full image than many patches.
function dimensions(width,height){
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||
     width>1280||height>900||width*height>1048576)throw Error("Invalid delta dimensions")
  return width*height*4
}
function changed(a,b,width,height){
  if(a.equals(b))return null
  const stride=width*4
  let left=width,top=height,right=0,bottom=0
  for(let y=0;y<height;y++){
    const start=y*stride
    if(a.subarray(start,start+stride).equals(b.subarray(start,start+stride)))continue
    top=Math.min(top,y);bottom=y+1
    for(let x=0;x<width;x+=32){
      const end=Math.min(width,x+32),i=start+x*4,j=start+end*4
      if(!a.subarray(i,j).equals(b.subarray(i,j))){left=Math.min(left,x);right=Math.max(right,end)}
    }
  }
  return bottom?[left,top,right-left,bottom-top]:null
}

export function frameDelta(){
  let prior=null,serial=0,stream=randomUUID()
  function clear(){prior=null;serial=0;stream=randomUUID()}
  function encode({pixels,width,height},{keyframe=false}={}){
    const size=dimensions(width,height)
    if(!(pixels instanceof Uint8Array)||pixels.byteLength!==size)throw Error("Expected BGRX pixels")
    const bytes=Buffer.from(pixels)
    const rect=prior&&!keyframe&&prior.width===width&&prior.height===height?
      changed(bytes,prior.bytes,width,height):[0,0,width,height]
    let type="same",region=null,data=""
    if(rect){
      const [x,y,w,h]=rect
      let payload=bytes
      if(w*h*4>=size*.7)type="full"
      else{
        type="patch";region=rect;payload=Buffer.alloc(w*h*4)
        for(let row=0;row<h;row++){
          const i=((row+y)*width+x)*4
          bytes.copy(payload,row*w*4,i,i+w*4)
        }
      }
      data=deflateRawSync(payload,{level:1}).toString("base64")
    }
    const base=type==="full"?null:serial
    prior={bytes,width,height}
    return {stream,serial:++serial,base,type,width,height,region,data}
  }
  return {encode,clear}
}

// Pass the last result to the next call. A missed packet requires an explicit full resync.
export function applyFrameDelta(previous,packet){
  const {stream,serial,base,type,width,height,region,data}=packet
  const size=dimensions(width,height)
  if(typeof stream!=="string"||!/^[0-9a-f-]{36}$/.test(stream)||!Number.isSafeInteger(serial)||serial<1||
     typeof data!=="string"||data.length>5700000||!["same","full","patch"].includes(type))throw Error("Invalid delta")
  if(type==="full"){
    if(base!==null||region!==null||previous?.stream===stream&&serial<=previous.serial)throw Error("Stale keyframe")
  }else if(previous?.stream!==stream||previous.serial!==base||serial!==base+1||previous.width!==width||
           previous.height!==height||!Buffer.isBuffer(previous.pixels)||previous.pixels.length!==size){
    throw Error("Delta base missing; request a full frame")
  }
  const pixels=type==="full"?Buffer.alloc(size):Buffer.from(previous.pixels)
  if(type==="same"){
    if(data.length||region!==null)throw Error("Invalid unchanged frame")
  }else{
    const box=type==="full"?[0,0,width,height]:region
    if(!Array.isArray(box)||box.length!==4||!box.every(Number.isInteger))throw Error("Invalid patch")
    const [x,y,w,h]=box
    if(x<0||y<0||w<1||h<1||x+w>width||y+h>height)throw Error("Invalid patch bounds")
    const bytes=inflateRawSync(Buffer.from(data,"base64"),{maxOutputLength:w*h*4})
    if(bytes.length!==w*h*4)throw Error("Truncated delta")
    for(let row=0;row<h;row++)bytes.copy(pixels,((y+row)*width+x)*4,row*w*4,(row+1)*w*4)
  }
  return {stream,serial,width,height,pixels}
}
