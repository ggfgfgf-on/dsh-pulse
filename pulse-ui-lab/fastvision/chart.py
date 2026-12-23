"""Draw measured positions and realized availability. Only synthetic fixture pixels."""
import gzip
import hashlib
import sys
import json
from pathlib import Path

import cv2
import numpy as np
from PIL import Image,ImageDraw,ImageFont

base=Path(__file__).resolve().parent
sys.path.insert(0,str(base))
from methods import MS
from score import load,rows,require,BYTES


def example(folder):
    trace=rows(folder/"observations.jsonl")
    app=rows(folder/"app.jsonl")
    count=0
    for t,a in zip(trace,app,strict=True):
        if t["method"]=="split" and a["scene"]=="burst":
            picks=[s for s in t["reads"] if s["reason"]=="shown"]
            if len(picks)>12:break
        count+=len(t["stream"]["events"])
    else:raise ValueError("missing usable sample")
    selected=[picks[i] for i in (0,len(picks)//2,len(picks)-1)]
    with gzip.open(folder/"raw.gz","rb") as raw:
        for j,s in enumerate(selected):
            raw.seek((count+s["event"]["seq"]-1)*BYTES)
            data=raw.read(BYTES)
            require(hashlib.sha256(data).hexdigest()==s["digest"],"wrong image")
            pixels=np.frombuffer(data,np.uint8).reshape(208,352,4)
            require(cv2.imwrite(str(folder/f"frame-{j}.png"),pixels),"write failed")
    return t["epoch"],selected


def chart(folder):
    epoch,samples=example(folder)
    scores=load(folder/"summary.json")["scenes"]["burst"]
    canvas=Image.new("RGB",(1176,908),"#0e1828")
    g=ImageDraw.Draw(canvas)
    fonts={n:ImageFont.truetype("msyhbd.ttc" if n>=21 else "msyh.ttc",n) for n in (16,17,18,20,21,23,30)}
    green,orange,blue,muted="#50d7b5","#ff9d76","#6684a9","#adbed4"
    def text(x,y,label,size=18,color="#eff5ff",anchor="la"):
        g.text((x,y),label,font=fonts[size],fill=color,anchor=anchor)
    text(38,22,"Pulse    /    16 ms 重绘下的高负载定位",30)
    text(1138,34,f"自绘窗口  ·  回合 {epoch}  ·  实际提交帧",18,muted,"ra")
    for j,s in enumerate(samples):
        left=36+j*376
        text(left,86,f"帧 {s['event']['seq']}",21)
        text(left+352,90,f"匹配 {(s['computed']-s['started'])/10000:.2f} ms",17,muted,"ra")
        with Image.open(folder/f"frame-{j}.png") as im:tile=im.convert("RGB")
        x,y,w,h=s["box"]
        ImageDraw.Draw(tile).rectangle((x-2,y-2,x+w+1,y+h+1),outline="#fc8a56",width=2)
        canvas.paste(tile,(left,126))
    text(36,352,"橙框是该帧的实测位置，事后标注。应用独立重绘，提交时画面可能已变化。",17,muted)
    g.line((36,399,1140,399),fill="#364963")
    text(36,425,"三组策略   /   应有框的时间如何分配",23)
    for j,(label,color) in enumerate([("位置正确",green),("位置偏离",orange),("无框",blue)]):
        x=736+140*j
        g.rectangle((x,434,x+14,448),fill=color)
        text(x+22,426,label,17,muted)
    for j,(k,name) in enumerate([("full2x","双倍全图"),("native","原尺寸全图"),("split","局部＋全图否决")]):
        s=scores[k]
        y=492+110*j
        text(36,y+9,name,20)
        x=218
        for key,color in [("goodPct",green),("badPct",orange),("emptyPct",blue)]:
            v=s[key]
            length=round(9.2*v)
            if length>0:g.rectangle((x,y,x+length-1,y+44),fill=color)
            if length>=80:text(x+length/2,y+22,f"{v:.1f}%",17,"#101926" if color!=blue else "#fffaff","mm")
            x+=length
        text(218,y+57,f"及时命中 {s['by50']}/{s['needed']}     ·     匹配 P95 {s['matched']['p95']:.2f} ms     ·     有过标记 {s['anyShown']}/{s['n']} 回合",17,muted)
    g.line((36,820,1140,820),fill="#364963")
    text(36,846,"每个策略使用相同的版本保护。双倍是放大后的算法输入，原生客户区为 352 × 208。",17,muted)
    canvas.save(folder/"overview.png")
    print(json.dumps(dict(epoch=epoch,boxes=[s["box"] for s in samples],frames=[s["event"]["seq"] for s in samples])))


if __name__=="__main__":chart(Path(sys.argv[1]))
