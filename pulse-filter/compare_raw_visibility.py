import gzip,struct,json,numpy as np
from PIL import Image
MS=np.arange(64)*16

def raw_capture(path,layout=None):
    batches=[]
    with gzip.open(path,"rb") as src:
        def get(fmt):
            n=struct.calcsize("<"+fmt);b=src.read(n);assert len(b)==n;return struct.unpack("<"+fmt,b)
        groups=get("i")[0]
        for gid in range(groups):
            head=get("13i");_,mode,style,maskStart,pa,pb,change,pulse,phase0,l0,l1,l2,l3=head
            duration=[0,l1,l2,l3];frames=[];events=[]
            while True:
                tag=get("B")[0]
                if tag==0:break
                if tag==1:events.append([get("d")[0],1040.])
                elif tag==2:events[-1][1]=get("d")[0]
                else:
                    assert tag==3;start,done,phase,period=get("4d");buf=src.read(96*64*4);assert len(buf)==96*64*4
                    # OpenCV/Win32 Format32bppArgb is BGRA; convert to display RGB.
                    pix=np.asarray(Image.frombytes("RGBA",(96,64),buf,"raw","BGRA").convert("RGB"));frames.append((start,done,pix,phase,period))
            endtime=np.asarray([f[1] for f in frames]);assert np.all(np.diff(endtime)>0)
            views=[]
            for lane in range(4):
                row=lane//2*32;col=lane%2*48;hits=[]
                for tm in MS:
                    ix=np.searchsorted(endtime,tm,side="right")-1
                    if ix<0:hits.append(False);continue
                    start,done,pix,_,_=frames[ix];x=col+24;y=row+19;rr,gg,bb=map(int,pix[y,x])
                    hits.append((gg>135 and gg-rr>48) and (start>=maskStart or tm<maskStart))
                eventsOut=[]
                for start,end in events:
                    if start>1008:continue
                    vis=[]
                    for tick,tm in enumerate(MS):
                        ix=np.searchsorted(endtime,tm,side="right")-1
                        if ix<0:vis.append(False);continue
                        frameStart,_,pix,_,_=frames[ix];y=row+19;x=col+24;rr,gg,bb=map(int,pix[y,x])
                        detected=gg>135 and gg-rr>48
                        unavailable=(lane==3 or lane==2) and maskStart<=tm<maskStart+duration[lane]
                        vis.append(bool(detected and frameStart>=start and tm<end and not unavailable))
                    eventsOut.append((start,end,np.asarray(vis,bool)))
                views.append(dict(group=gid,mode=mode,style=style,lane=lane,kind=["clear","stripe","blackout","dropout"][lane],duration=duration[lane],events=eventsOut,frames=frames))
            # Matched cue timestamps must remain aligned across lanes; indicator loss is localized.
            for ix in range(4):
                assert [(a,b) for a,b,_ in views[ix]["events"]]==[(a,b) for a,b,_ in views[0]["events"]]
            batches.append(views)
    return batches


saved=json.load(open("external_events.json",encoding="utf-8"));groups=raw_capture("external.gz");summary=[]
for g,lanes in enumerate(groups):
 for lane,row in enumerate(lanes):
  wanted=saved[g*4+lane]["events"];actual=row["events"]
  if len(wanted)!=len(actual):summary.append((g,lane,"length",len(wanted),len(actual)));continue
  for j,(w,a) in enumerate(zip(wanted,actual)):
   ww=np.asarray(w["visible"],bool);aa=a[2]
   if w["startMs"]!=a[0] or w["endMs"]!=a[1] or not np.array_equal(ww,aa):summary.append((g,lane,j,round(w["startMs"],2),round(a[0],2),np.flatnonzero(ww!=aa)[:10].tolist(),int(ww.sum()),int(aa.sum())))
print("external raw vs feature visibility",len(summary),summary[:35])
