import gzip,struct,json,numpy as np
from PIL import Image
MS=np.arange(64)*16
records=[]
with gzip.open("external.gz","rb") as f:
 def get(fmt):
  size=struct.calcsize("<"+fmt);data=f.read(size);assert len(data)==size;return struct.unpack("<"+fmt,data)
 count=get("i")[0]
 for gid in range(count):
  header=get("13i");_,mode,style,onset,pa,pb,change,pulse,phaseMilli,l0,l1,l2,l3=header;durations=[0,l1,l2,l3]
  frames=[];cues=[]
  while True:
   tag=get("B")[0]
   if tag==0:break
   if tag in (1,2):cues.append((tag,get("d")[0]))
   else:
    assert tag==3;start,done,phase,period=get("4d");raw=f.read(96*64*4);pix=np.asarray(Image.frombytes("RGBA",(96,64),raw,"raw","BGRA").convert("RGB"));frames.append((start,done,pix,phase,period))
  ends=np.array([x[1] for x in frames]);imgs=[x[2] for x in frames]
  lanes=[]
  for lane in range(4):
   row=lane//2*32;col=lane%2*48;startframes=[];lights=[]
   for start,done,img,phase,period in frames:
    rgb=img[row:row+32,col:col+48];center=rgb[19,24].astype(int);lit=(center[1]>135 and center[1]-center[0]>48);startframes.append(start);lights.append(bool(lit))
   masks=[]
   for tick in range(64):
    t=16*tick;j=np.searchsorted(ends,t,side="right")-1;vis=False
    if j>=0:vis=lights[j] and startframes[j]>=onset and t<startframes[j]+1041
    masks.append(vis)
   laneevents=[];startT=None
   for event,value in cues:
    if event==1:startT=value
    elif event==2 and startT is not None:laneevents.append((startT,value));startT=None
   if startT is not None:laneevents.append((startT,1040.0))
   eventOut=[]
   for s,e in laneevents:
    vis=np.zeros(64,bool)
    for tick in range(64):
     t=16*tick;j=np.searchsorted(ends,t,side="right")-1
     if j>=0:vis[tick]=lights[j] and startframes[j]>=s and t<e
    eventOut.append((s,e,vis))
   lanes.append(dict(onset=onset,mode=mode,style=style,kind=["clear","stripe","blackout","dropout"][lane],duration=durations[lane],events=eventOut))
  records.append(lanes)
 if f.read(1):raise AssertionError("trailing raw bytes")
saved=json.load(open("external_events.json",encoding="utf8"));errors=[];eventCount=0
for g,lanes in enumerate(records):
 for k,row in enumerate(lanes):
  target=saved[g*4+k]["events"];
  if len(target)!=len(row["events"]):print("COUNT",g,k,len(target),len(row["events"]),"last",row["events"][-1][:2] if row["events"] else None,"saved",target[-1]["startMs"] if target else None);continue
  for j,(a,b) in enumerate(zip(target,row["events"])):
   if a["startMs"]!=b[0] or a["endMs"]!=b[1] or not np.array_equal(a["visible"],b[2]):errors.append((g,k,j,a["startMs"],b[0],np.flatnonzero(np.asarray(a["visible"])!=b[2])[:8].tolist()))
   eventCount+=1
print("groups",len(records),"frames",sum(len(x[0]["events"]) for x in records),"events",eventCount,"mismatch",len(errors),errors[:8])
