"""Plot measured observations and an actual pair of fixture frames at a version race."""
import gzip
import hashlib
import json
import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image,ImageDraw,ImageFont

base=Path(__file__).resolve().parent
sys.path.insert(0,str(base))
from evaluate import load,rows,require,MS
from score import BYTES


def extract(folder):
    app=rows(folder/"app.jsonl")
    log=rows(folder/"observations.jsonl")
    with gzip.open(folder/"raw.gz","rb") as f:
        for a,t in zip(app,log,strict=True):
            if a["scene"]!="race" or t["policy"]!="fence" or len(t["reads"])<4:
                f.seek(len(t["stream"]["events"])*BYTES,1)
                continue
            r=t["reads"][2];later=t["reads"][3]
            if r["reason"]!="superseded" or later["reason"]!="shown" or later["event"]["seq"]!=r["latest"]:
                f.seek(len(t["stream"]["events"])*BYTES,1)
                continue
            wanted={r["event"]["seq"]:"previous",r["latest"]:"latest"}
            for e in t["stream"]["events"]:
                data=f.read(BYTES)
                if e["seq"] in wanted:
                    require(hashlib.sha256(data).hexdigest()==e["digest"],"pixel mismatch")
                    px=np.frombuffer(data,np.uint8).reshape(208,352,4)
                    require(cv2.imwrite(str(folder/(wanted[e["seq"]]+".png")),px),"PNG write")
            return a,r,later
    raise RuntimeError("no matching race example")


def draw(folder):
    a,r,later=extract(folder)
    report=load(folder/"summary.json")["all"]
    canvas=Image.new("RGB",(1232,922),"#101926")
    g=ImageDraw.Draw(canvas)
    fonts={n:ImageFont.truetype("msyhbd.ttc" if n>=21 else "msyh.ttc",n) for n in (16,17,18,19,21,24,30)}
    white,muted,green,orange,blue="#eff6ff","#adbed5","#49d4b4","#ff996e","#6885ae"
    def text(x,y,label,size=18,color=white,anchor="la"):
        g.text((x,y),label,font=fonts[size],fill=color,anchor=anchor)
    text(40,28,"Pulse   /   新帧到了，旧位置还能发布吗？",30)
    text(1193,42,f"WGC    ·    在线回合 {a['epoch']}",19,muted,"ra")
    for i,(name,event) in enumerate([("previous",r),("latest",later)]):
        left=40+383*i
        with Image.open(folder/(name+".png")) as im:
            tile=im.convert("RGB")
        x,y,w,h=event["box"]
        ImageDraw.Draw(tile).rectangle((x-2,y-2,x+w+1,y+h+1),outline="#fe7946" if not i else "#36e7bb",width=2)
        canvas.paste(tile,(left,135))
        label="旧候选被拦下" if not i else "新位置通过检查"
        text(left,93,f"帧 {event['event']['seq']}     {label}",21,green if i else orange)
    origin=r["sampled"]
    marks=[("开始匹配旧帧",origin),("匹配完成",r["computed"]),("新帧入槽",later["event"]["ready"]),
           ("拒绝旧位置",r["at"]),("发布新位置",later["at"])]
    for i,(label,t) in enumerate(marks):
        color=orange if i==3 else green if i==4 else white
        text(828,106+i*49,label,18,color)
        text(1184,106+i*49,f"+{(t-origin)/MS:.2f} ms",19,color,"ra")
    text(40,367,"此例在匹配后注入 52 ms 等待。画面取自原始帧，标记为事后注释，并非真实点击。",17,muted)
    g.line((40,427,1192,427),fill="#3c506a")
    text(40,457,"实时位置标记   /   按目标应可见时长计算",24)
    for i,(label,clr) in enumerate([("位置正确",green),("位置偏离",orange),("无框",blue)]):
        x=754+151*i
        g.rectangle((x,470,x+14,484),fill=clr)
        text(x+23,462,label,17,muted)
    for j,(key,title) in enumerate([("direct","直接发布"),("fence","核对版本"),("clear","变化先撤框")]):
        row=report[key]
        y=529+j*103
        text(42,y+8,title,19)
        x=222
        for field,color in [("goodPct",green),("badPct",orange),("emptyPct",blue)]:
            value=row[field]
            width=round(9.7*value)
            g.rectangle((x,y,x+width-1,y+48),fill=color)
            text(x+width/2,y+24,f"{value:.1f}%",16,"#101926" if color!=blue else white,"mm")
            x+=width
        text(224,y+54,f"全部必要位置均及时命中：{row['covered']}/{row['n']}    ·    已有新版到达仍发布：{row['oldShown']} 次",16,muted)
    text(40,861,"包含静止、遮挡、阻塞和在途取消。没有新帧时，75 ms 到期后进入未验证状态。",17,muted)
    canvas.save(folder/"overview.png")
    print(json.dumps(dict(epoch=a["epoch"],offsets=[round((t-origin)/MS,4) for _,t in marks],
                          frames=[r["event"]["seq"],r["latest"]],boxes=[r["box"],later["box"]])))


if __name__=="__main__":
    draw(Path(sys.argv[1]))
