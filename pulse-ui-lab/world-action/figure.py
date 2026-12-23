"""Use the first ordinary and first refused snapshots, not best-performing examples."""
import base64,gzip,io,json,sys
from pathlib import Path
from PIL import Image,ImageDraw,ImageFont

root=Path(__file__).resolve().parent
log=json.loads(gzip.decompress((root/"hold.json.gz").read_bytes()))["rows"]
scores=json.loads((root/"hold-score.json").read_bytes())
img=Image.new("RGB",(1160,710),"#eff4f8");d=ImageDraw.Draw(img)
navy="#142c42";muted="#536a7c";teal="#006d66";rust="#a23c22";rule="#dce6ef"
fonts={}
def text(x,y,s,sz=16,c=navy,bold=False,anchor="lt"):
    key=(sz,bold)
    if key not in fonts:fonts[key]=ImageFont.truetype("C:/Windows/Fonts/msyh"+("bd" if bold else "")+".ttc",sz)
    d.text((x,y),s,font=fonts[key],fill=c,anchor=anchor)

def strip(raw):
    # A lossless horizontal crop of the recorded client area, enlarged 2x.
    frame=Image.open(io.BytesIO(base64.b64decode(raw))).convert("RGB")
    return frame.crop((106,93,266,127)).resize((320,68),Image.Resampling.NEAREST)

d.rectangle((0,0,1160,96),fill=navy)
for j,(name,title,sub) in enumerate([("ok","操作生效","四个分支从同一位置出发，结果分开。"),("reject","应用拒绝请求","界面原先看起来正常，但三个请求均被拒绝。")]):
    x=20+566*j;color=teal if not j else rust
    row=scores["examples"][name];r=log[row["row"]]
    assert r["audit"]["fault"]==name and row["row"]==next(i for i,s in enumerate(log) if s["audit"]["fault"]==name)
    d.rounded_rectangle((x,117,x+552,649),radius=14,fill="white",outline=rule)
    text(x+20,139,title,23,color,True);text(x+20,178,sub,16,muted)
    text(x+20,216,"起点 x = %.0f px     向右约 %.0f px/s"%(row["x"],row["v"]),16,navy,True)
    text(x+20,257,"候选动作",14,muted);text(x+190,257,"实采局部与预测标记",14,muted)
    text(x+492,257,"预计 / 实测",14,muted,False,"mt")
    for k,(a,label) in enumerate([("coast","滑行"),("brake","立即制动"),("wait100","等 100 ms"),("reverse","立即反向")]):
        yy=289+k*84
        p=next(v for v in r["paths"] if v["action"]==a)
        assert p["readings"][-1]["t"]==300
        block=strip(p["readings"][-1]["png"]);img.paste(block,(x+116,yy))
        text(x+18,yy+16 if k==2 else yy+25,label,15,navy,True)
        if k==2:text(x+18,yy+39,"再制动",14,muted)
        xp=x+116+round(2*(row["prediction"][k]-106))
        d.polygon(((xp-6,yy+2),(xp+6,yy+2),(xp,yy+10)),fill="#ffe6a3")
        d.polygon(((xp-6,yy+65),(xp+6,yy+65),(xp,yy+57)),fill="#ffe6a3")
        d.line((xp,yy+11,xp,yy+56),fill="#fff2c8",width=1)
        text(x+492,yy+11,"%.1f"%row["prediction"][k],17,muted,False,"mt")
        text(x+492,yy+38,str(row["truth"][k]),18,color,True,"mt")
    text(x+19,625,"同一列共享初态，横向裁剪范围 106–266 px。",13,muted)

text(28,20,"从同一快照出发，300 毫秒后有什么不同？",29,"white",True)
text(30,65,"浅黄线为模型预测位置，青色方框为窗口实际图像。两列为不同的留出快照。",16,"#c8deeb")
text(24,674,"Pulse 10   /   N18      自绘应用逻辑时间，位置按原图像素计。应用是否接受请求，必须另外核对。",16,muted)
path=root/"branches.png"
if "--record" in sys.argv:
    with path.open("xb") as stream:img.save(stream,"PNG")
else:assert Image.open(path).convert("RGB").tobytes()==img.tobytes()
