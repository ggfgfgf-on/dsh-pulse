"""Draw a replay diagnostic from the first straight and reversal examples at the same cutoff."""
import gzip,json,math
from pathlib import Path
from PIL import Image,ImageDraw,ImageFont

root=Path(__file__).resolve().parent
rows=json.loads(gzip.decompress((root/"batch01.json.gz").read_bytes()))["log"]
canvas=Image.new("RGB",(1140,596),"#f3f6fa")
d=ImageDraw.Draw(canvas)
navy="#162d44";mid="#465c70";orange="#a94411";teal="#00665f"
def text(x,y,s,size,fill=navy,bold=False):
    font=ImageFont.truetype("C:/Windows/Fonts/msyh"+("bd" if bold else "")+".ttc",size)
    d.text((x,y),s,font=font,fill=fill,anchor="lt")

cut=1120;span=80
if __name__=="__main__":
    text(28,24,"同一个 80 ms 预测，为什么折返时会失准？",28,bold=True)
    text(30,74,"圆点是已采到的位置，虚线是预测。只使用 +1120 ms 时已经取完的帧。",17,mid)
    for j,(label,kind) in enumerate([("持续向右","drift"),("中途折返","reverse")]):
        r=next(r for r in rows if r["scenario"]==kind)
        query=next(q for q in r["queries"] if q["atMs"]==cut and q["horizonMs"]==span)
        state=query["state"];obs=state["observed"];future=state["forecast"];comparison=query["verification"]
        assert future["status"]=="estimated" and comparison["status"]=="compared"
        p=round(future["center"][0]*.48,1);a=round(comparison["center"][0]*.48,1);last=round(obs["center"][0]*.48,1)
        top=112+j*227
        d.rounded_rectangle((20,top,1120,top+211),12,fill="white",outline="#dde5ed")
        text(42,top+23,label,21,bold=True)
        text(42,top+67,"后帧匹配误差",16,mid)
        text(42,top+97,"%.2f px"%comparison["errorPx"],26,teal if j==0 else orange,True)
        text(42,top+152,"在 +%.2f ms 核对"%comparison["atMs"],14,mid)
        left=284;right=1068;line=top+108;low=min(p,a,last)-9;high=max(p,a,last)+9
        place=lambda v:round(left+(v-low)*(right-left)/(high-low))
        d.line((left,line,right,line),fill="#b0bfcd",width=2)
        for x in range(math.ceil(low/5)*5,math.floor(high/5)*5+1,5):
            u=place(x);d.line((u,line-5,u,line+5),fill="#b0bfcd",width=1)
        x0,x1,xa=map(place,[last,p,a])
        for pos in range(min(x0,x1),max(x0,x1),12):
            d.line((pos,line-7,min(pos+6,max(x0,x1)),line-7),fill="#e29345",width=3)
        for x,y,color in [(x0,line,navy),(x1,line-7,orange),(xa,line+8,teal)]:
            d.ellipse((x-6,y-6,x+6,y+6),fill=color)
        d.line((x0,line-8,x0,top+43),fill=navy,width=2)
        text(x0-67,top+18,"末次观察 %.1f"%last,16,navy,True)
        d.line((x1,line-16,x1,top+79),fill=orange,width=2)
        text(x1-56,top+54,"预计 %.1f"%p,16,orange,True)
        d.line((xa,line+14,xa,top+144),fill=teal,width=2)
        text(xa-63,top+151,"后帧实测 %.1f"%a,16,teal,True)
        text(278,top+179,"水平位置 x（预览像素）",13,mid)
    text(30,571,"Pulse 09   /   自绘窗口回放。每行单独缩放横轴；误差为二维中心距离，不是现场点击依据。",15,mid)
    dest=root/"motion-review.png"
    with dest.open("xb") as f:canvas.save(f,format="PNG")
