from external_data import read_capture
from PIL import Image
groups,n=read_capture("debug-smoke.gz");g=groups[0]
out=Image.new("RGB",(48*3,32*4),(20,20,20))
for lane,row in enumerate(g):
    start=row["onset"];duration=row["duration"];times=[max(0,start-16),min(1007,start+max(1,duration//2)),min(1007,start+duration+24)]
    for col,ms in enumerate(times):
        tick=min(63,max(0,round(ms/16)));im=Image.fromarray(row["rgb"][tick]).resize((48,32),Image.Resampling.NEAREST);out.paste(im,(col*48,lane*32))
out.resize((1152,1024),Image.Resampling.NEAREST).save("debug-smoke.png")
print(n,[r["mechanism"] for r in g],[r["duration"] for r in g])
