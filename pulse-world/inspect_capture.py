"""Decode only the recorded, self-generated external capture for visual inspection."""
from pathlib import Path
import gzip,struct
from PIL import Image,ImageDraw
f=Path("external.gz");records=[]
with gzip.open(f,"rb") as source:
    def take(fmt):return struct.unpack("<"+fmt,source.read(struct.calcsize("<"+fmt)))
    n=take("i")[0];assert n==32
    for i in range(n):
        group,mode,layout,on,a,b,ch,span,width,yy,xx=take("11i")
        items=[]
        while True:
            tag=take("B")[0]
            if tag==0:break
            if tag==1:take("d")
            elif tag==2:take("d")
            else:
                rel,done,phase,period=take("4d");img=Image.frombytes("RGBA",(96,64),source.read(96*64*4),"raw","BGRA").convert("RGB");items.append((rel,phase,period,img))
        records.append(dict(group=i,layout=layout,blankAt=on,frames=items))
out=Image.new("RGB",(3*384,3*256),(20,20,20));draw=ImageDraw.Draw(out)
for g in range(3):
    scene=records[g]
    print("group",g,"layout",scene["layout"],"mask starts",scene["blankAt"],"frames",len(scene["frames"]))
    duration=[0,80,160,320];times=[scene["blankAt"]-12,scene["blankAt"]+24,scene["blankAt"]+duration[-1]+50]
    for row,when in enumerate(times):
        ss=min(scene["frames"],key=lambda item:abs(item[0]-when))
        crop=ss[3].resize((384,256),Image.Resampling.NEAREST);out.paste(crop,(row*384,g*256))
out.save("window-inspection.png")
assert all(len(record["frames"])>=38 for record in records)
print("saved",out.size,"records",len(records),"; each row pre-mask / near-mask / after longest mask")
