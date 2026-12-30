import * as zlib from "node:zlib"
import {pngInfo} from "./program-frames.js"

function chunk(type,bytes){
  const part=Buffer.allocUnsafe(bytes.length+12)
  part.writeUInt32BE(bytes.length);part.write(type,4,4,"ascii");bytes.copy(part,8)
  part.writeUInt32BE(zlib.crc32(part.subarray(4,-4)),part.length-4)
  return part
}

// PNG prediction uses the original row, including pixels left of the
// requested area. Decode those dependencies before copying any sub-row.
function rows(data,a,bgrx=false){
  const channels=data[25]===2?3:4,stride=channels*a.fullWidth+1
  const parts=[],metadata=[]
  for(let at=8;at<data.length;){
    const end=at+8+data.readUInt32BE(at),type=data.toString("ascii",at+4,at+8)
    if(zlib.crc32(data.subarray(at+4,end))!==data.readUInt32BE(end))throw Error("PNG checksum")
    if(type==="IDAT")parts.push(data.subarray(at+8,end))
    else if(type!=="IHDR"&&type!=="IEND"){
      if(parts.length)throw Error("PNG metadata order")
      metadata.push(data.subarray(at,end+4))
    }
    at=end+4
  }
  const expected=stride*a.fullHeight
  const input=parts.length===1?parts[0]:Buffer.concat(parts)
  const {buffer:raw,engine}=zlib.inflateSync(input,{maxOutputLength:expected,info:true})
  if(raw.length!==expected||engine.bytesWritten!==input.length)throw Error("PNG data length")
  const row=channels*a.width+1,out=Buffer.alloc(bgrx?a.width*a.height*4:row*a.height),left=channels*a.x
  for(let y=0;y<a.fullHeight;y++){
    const pos=y*stride,filter=raw[pos]
    if(filter>4)throw Error("PNG row filter")
    if(y>=a.y+a.height)continue
    const end=pos+left+row
    if(filter)for(let i=pos+1;i<end;i++){
      const l=i>pos+channels?raw[i-channels]:0,u=y?raw[i-stride]:0
      if(filter===1)raw[i]+=l
      else if(filter===2)raw[i]+=u
      else if(filter===3)raw[i]+=(l+u)>>1
      else{
        const d=y&&i>pos+channels?raw[i-stride-channels]:0
        const dl=Math.abs(u-d),du=Math.abs(l-d),dd=Math.abs(l+u-2*d)
        raw[i]+=dl<=du&&dl<=dd?l:du<=dd?u:d
      }
    }
    if(y<a.y)continue
    if(!bgrx)raw.copy(out,(y-a.y)*row+1,pos+left+1,end)
    else {
      let j=(y-a.y)*a.width*4
      for(let i=pos+left+1;i<end;i+=channels,j+=4){
        if(channels===4&&raw[i+3]!==255)return null
        out[j]=raw[i+2];out[j+1]=raw[i+1];out[j+2]=raw[i];out[j+3]=255
      }
    }
  }
  return {out,metadata}
}

export function opaquePixels(data,width,height){
  const size=pngInfo(data)
  if(size.width!==width||size.height!==height||width>1280||height>900||width*height>1048576)throw Error("pixel-size")
  return rows(data,{fullWidth:width,fullHeight:height,x:0,y:0,width,height},true)?.out??null
}

function crop(data,a){
  const {out,metadata}=rows(data,a)
  const head=Buffer.from(data.subarray(16,29));head.writeUInt32BE(a.width);head.writeUInt32BE(a.height,4)
  return Buffer.concat([data.subarray(0,8),chunk("IHDR",head),...metadata,
    chunk("IDAT",zlib.deflateSync(out,{level:1})),data.subarray(-12)])
}

// One encoder per external grant. It has no page, file or input capability.
// Every call requires fresh bytes, even when the image did not change.
export function frameEncoder({feedArea,sourceCropped=false}={}){
  const area=feedArea===undefined?undefined:Object.freeze({...feedArea})
  if(typeof sourceCropped!=="boolean"||sourceCropped&&!area)throw Error("Missing frame area")
  if(area){
    const {x,y,width,height,fullWidth,fullHeight}=area
    if(![x,y,width,height,fullWidth,fullHeight].every(Number.isSafeInteger)||x<0||y<0||width<20||height<20||
       fullWidth>1280||fullHeight>900||x+width>fullWidth||y+height>fullHeight)throw Error("Invalid frame area")
    if(!sourceCropped&&typeof zlib.crc32!=="function")throw Error("Use source cropping or Node.js 22.2+")
  }
  let previous,packet,closed=false,frames=0,reused=0,sourceBytes=0,encodedBytes=0
  return {
    encode(bytes){
      if(closed||!Buffer.isBuffer(bytes)||bytes.length>4194304)throw Error("Expected fresh PNG buffer")
      if(previous?.equals(bytes))reused++
      else{
        const {width,height}=pngInfo(bytes)
        if(area&&(width!==(sourceCropped?area.width:area.fullWidth)||height!==(sourceCropped?area.height:area.fullHeight)))throw Error("Source size changed")
        const image=area&&!sourceCropped?crop(bytes,area):bytes
        if(image.length>4194304)throw Error("PNG exceeds frame budget")
        packet=Object.freeze({png:image.toString("base64"),...(area?{feedArea:area}:{})})
        previous=Buffer.from(bytes)
      }
      frames++;sourceBytes+=bytes.length;encodedBytes+=packet.png.length
      return packet
    },
    stats(){return {frames,reused,sourceBytes,encodedBytes}},
    close(){closed=true;previous=packet=undefined}
  }
}

// Bind one encoder to the current viewport. Never carry a prior packet or
// offset across a request to return to full size or shift the crop.
export function adaptiveEncoder({width,height,sourceCropped=false}){
  if(![width,height].every(Number.isSafeInteger)||width<20||width>1280||height<20||height>900||
     typeof sourceCropped!=="boolean")throw Error("Invalid original viewport")
  let encoder,key,closed=false
  return {
    encode(bytes,feedArea){
      if(closed||!Buffer.isBuffer(bytes))throw Error("Expected fresh PNG buffer")
      const a=feedArea
      if(a!==undefined&&(a?.fullWidth!==width||a?.fullHeight!==height))throw Error("Source size changed")
      const geometry=a&&sourceCropped?a:{width,height}
      // Check geometry even on a byte-identical packet. frameEncoder validates
      // the entire PNG on cache misses, including the first frame of a crop.
      if(bytes.length<24||bytes.readUInt32BE(16)!==geometry.width||bytes.readUInt32BE(20)!==geometry.height)throw Error("Source size changed")
      if(!encoder||!!a!==!!key||a?.x!==key?.x||a?.y!==key?.y||a?.width!==key?.width||a?.height!==key?.height){
        const next=frameEncoder({feedArea:a,sourceCropped:!!a&&sourceCropped})
        encoder?.close();encoder=next;key=a?{...a}:undefined
      }
      return encoder.encode(bytes)
    },
    close(){closed=true;encoder?.close()}
  }
}

// Same-frame luminance, never a proposal to act. Partitions cover every pixel
// once, including the uneven right and bottom cells of an odd-sized image.
export function imageGrid(data,width,height){
  if(!Buffer.isBuffer(data))throw Error("Expected PNG buffer")
  const pixels=opaquePixels(data,width,height)
  if(!pixels)throw Error("Grid requires an opaque PNG")
  const sums=new Float64Array(16),counts=new Uint32Array(16)
  for(let y=0;y<height;y++){
    const row=Math.floor(y*4/height)*4
    for(let x=0,i=y*width*4;x<width;x++,i+=4){
      const k=row+Math.floor(x*4/width)
      sums[k]+=54*pixels[i+2]+183*pixels[i+1]+19*pixels[i];counts[k]++
    }
  }
  return Array.from(sums,(v,i)=>Math.round(v*1e5/(counts[i]*256*255))/1e5)
}
