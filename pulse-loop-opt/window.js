import {readFileSync} from "node:fs"
import {gunzipSync} from "node:zlib"
import assert from "node:assert/strict"

export function loadWindows(protocol){
  const text=gunzipSync(readFileSync("data/own-window.csv.gz")).toString("utf8").replace(/^\uFEFF/,"")
  const windows=[];let tr
  for(const line of text.trimEnd().split(/\r?\n/)){
    const [kind,a,b,c,d]=line.split(",")
    if(kind==="T"){assert.equal(+a,windows.length);tr={id:+a,events:[],frames:[]};windows.push(tr)}
    else if(kind==="B"){assert.equal(+a,tr.events.length);tr.events.push({at:+b,kind:+c===1?"signal":"decoy",id:+a})}
    else if(kind==="E"){tr.events[+a].until=+b}
    else if(kind==="F"){
      const thumb=Buffer.from(d,"base64");assert.equal(thumb.length,64*36)
      assert(+a>(tr.frames.at(-1)?.ms??-1)&&+b>=1)
      tr.frames.push({ms:+a,workMs:+b,det:+c,thumb})
    }else throw Error(kind)
  }
  assert.equal(windows.length,protocol.count)
  for(const w of windows){assert(w.frames.length>=90);assert.equal(w.events.length,7);assert(w.events.every(x=>x.until>x.at))}
  return windows
}

// Compare non-consecutive samples of the same generated surface. No cue metadata in the policy.
export function replay(tr,clock){
  let next=0,credit=3,refill=0,last=null,counts=0,work=0;const observations=[]
  for(const f of tr.frames){
    if(f.ms<next)continue
    credit=Math.min(3,credit+(f.ms-refill)/80);refill=f.ms;if(credit<.999999)continue;credit--
    counts++;work+=f.workMs;let diff=0
    if(last)for(let j=0;j<f.thumb.length;j++)if(Math.abs(last.thumb[j]-f.thumb[j])>21)diff++
    const now=f.ms+f.workMs,period=clock.observe({ms:now,delta:diff/f.thumb.length,pending:false,workMs:f.workMs})
    next=Math.max(now+1,f.ms+period);last=f
    if(f.det===1)observations.push({ms:f.ms,now})
  }
  // Match measured green states to the tagged interval after completing the roll-out.
  const delays=[],all=[];let decoyAlarms=0,decoys=0,late=0
  for(const e of tr.events){
    const first=observations.find(x=>x.ms>=e.at && x.ms<e.until)
    if(e.kind==="decoy"){decoys++;if(first)decoyAlarms++;continue}
    if(!first||first.now>=e.until){if(first)late++;all.push(300)}
    else{delays.push(first.now-e.at);all.push(first.now-e.at)}
  }
  return {delays,all,work,counts,decoyAlarms,decoys,late}
}
