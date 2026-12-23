"""Illustrate actual WGC frames. Draw overlays only on a separate explanatory image."""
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
from assess import load,rows,require,source_box,MODES,MS
from score import BYTES


def frames(d):
    traces=rows(d/"observations.jsonl");apps=rows(d/"app.jsonl")
    counter=0;examples={}
    with gzip.open(d/"raw.gz","rb") as tape:
        for t,a in zip(traces,apps,strict=True):
            scene=a["scene"]
            if scene in ("walk","flash-twin") and scene not in examples and t["mode"]=="chain":
                events=t["stream"]["events"]
                first=next((r for r in t["reads"] if r["role"]==2 and r["reason"]=="shown"),None)
                if len(events)>=6 and ((scene=="walk" and first) or (scene=="flash-twin" and t["closed"]=="ambiguous")):
                    final=first["event"]["seq"] if first else next((e["seq"] for e in events if e["arrived"]>=t["reply"]["received"]),None)
                    if final is not None:
                        indexes=(1,3,final)
                        example=[]
                        for j,seq in enumerate(indexes):
                            event=events[seq-1]
                            tape.seek((counter+seq-1)*BYTES)
                            data=tape.read(BYTES)
                            require(hashlib.sha256(data).hexdigest()==event["digest"],"wrong example frame")
                            px=np.frombuffer(data,np.uint8).reshape(208,352,4)
                            path=d/f"{scene}-{j}.png"
                            require(cv2.imwrite(str(path),px),"PNG export")
                            box=source_box(t["reply"]["packet"]) if j==0 else first["box"] if j==2 and first else None
                            example.append(dict(path=path.name,seq=seq,box=box,at=round((event["arrived"]-a["start"])/MS,2)))
                        examples[scene]=dict(epoch=t["epoch"],images=example,rx=round((t["reply"]["received"]-a["start"])/MS,2))
            counter+=len(t["stream"]["events"])
            if len(examples)==2:break
    return examples


def chart(d):
    evidence=frames(d)
    data=load(d/"summary.json")
    canvas=Image.new("RGB",(1200,1078),"#0F1827")
    g=ImageDraw.Draw(canvas)
    ink,subtle,mint,orange="#EEF6FF","#ABBDD3","#5AD8B8","#FF9E72"
    fonts={n:ImageFont.truetype("msyhbd.ttc" if n>=21 else "msyh.ttc",n) for n in (16,17,18,19,21,23,28,30)}
    def label(x,y,t,n=18,c=ink,anchor="la"):
        g.text((x,y),t,font=fonts[n],fill=c,anchor=anchor)
    label(40,26,"Pulse   /   首框回复前，窗口发生了什么？",30)
    label(1160,38,"自绘窗口  ·  本地模拟回包",18,subtle,"ra")
    for j,(case,head) in enumerate([("walk","目标连续移动"),("flash-twin","相同图形短暂出现又消失")]):
        top=96+j*327
        group=evidence[case]
        label(40,top,head,23)
        label(1160,top+5,f"回合 {group['epoch']}    ·    回复 +{group['rx']:.1f} ms",17,subtle,"ra")
        for i,e in enumerate(group["images"]):
            left=40+i*384
            with Image.open(d/e["path"]) as im:tile=im.convert("RGB")
            if e["box"]:
                x,y,w,h=e["box"]
                ImageDraw.Draw(tile).rectangle((x-2,y-2,x+w+1,y+h+1),outline=orange if i==0 else mint,width=2)
            canvas.paste(tile,(left,top+48))
            title=["原图 · 建议框","等待期间", "新位置通过" if not j else "首尾相同，仍暂停"][i]
            label(left,top+268,title,19,orange if not i or (j and i==2) else mint if i==2 else ink)
            label(left+351,top+270,f"+{e['at']:.1f} ms",16,subtle,"ra")
    g.line((40,748,1160,748),fill="#33475F")
    label(40,770,"同一批场景   /   严格验收",23)
    for i,k in enumerate(("策略","应接续时首框正确","应拒绝时错误接续","全部条件通过")):
        label([40,490,860,1158][i],819,k,18,subtle,"ra" if i else "la")
    for i,(k,title) in enumerate(zip(MODES,("整图不变","首尾复核","连续复核"))):
        y=862+i*47
        r=data["all"][k]
        label(40,y,title,21,mint if i==2 else ink)
        label(490,y,f"{r['correct']} / {r['positive']}",21,ink,"ra")
        neg=data["negative"][k]
        label(860,y,f"{neg['unsafeTrials']} / {neg['n']}",21,orange if neg["unsafeTrials"] else ink,"ra")
        label(1158,y,f"{r['passed']} / {r['n']}",21,mint if i==2 else ink,"ra")
    label(40,1021,"框线为事后标注。最后一张图为回复后采到的画面；若等待中已失去连续性，交接会提前停止。",16,subtle)
    canvas.save(d/"overview.png")
    print(json.dumps(evidence))


if __name__=="__main__":chart(Path(sys.argv[1]))
