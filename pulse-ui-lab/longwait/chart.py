"""Only previously recorded test-window bytes. The chart never calls a remote service."""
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
from assess import load,rows,require,MS,candidate,verify
from score import BYTES


def extract(folder,scene,delay):
    tasks=verify(folder)
    offset=0
    for (kind,_,wait),a,t in zip(tasks,rows(folder/"app.jsonl"),rows(folder/"observations.jsonl"),strict=True):
        hit=next((r for r in t["reads"] if r["reason"]=="shown"),None)
        if kind==scene and delay==wait and hit:break
        offset+=len(t["stream"]["events"])
    else:raise ValueError("no successful example")
    rx=t["reply"]["received"]
    reads=t["reads"]
    mid=min(reads,key=lambda s:abs(s["event"]["arrived"]-(rx+a["start"])/2))
    selected=(reads[0],mid,hit)
    pictures=[]
    with gzip.open(folder/"raw.gz","rb") as f:
        for j,r in enumerate(selected):
            seq=r["event"]["seq"]
            f.seek((offset+seq-1)*BYTES)
            raw=f.read(BYTES)
            require(hashlib.sha256(raw).hexdigest()==r["digest"],"bad frame")
            path=folder/f"example-{j}.png"
            require(cv2.imwrite(str(path),np.frombuffer(raw,np.uint8).reshape(208,352,4)),"PNG export failed")
            box=candidate(t["reply"]["packet"]) if not j else r["box"]
            pictures.append(dict(name=path.name,seq=seq,box=box,at=round((r["event"]["arrived"]-a["start"])/MS,3)))
    return dict(epoch=t["epoch"],frames=pictures,received=round((rx-a["start"])/MS,3),
                committed=round((hit["at"]-a["start"])/MS,3))


def plot(real,sim):
    real_stats=load(real/"summary.json");sim_stats=load(sim/"summary.json")
    examples=[extract(real,"travel",0),extract(sim,"travel",3050)]
    canvas=Image.new("RGB",(1200,1064),"#101A2A");g=ImageDraw.Draw(canvas)
    accent="#5AD6B8";warm="#FFAF77";muted="#B2C4DB";ink="#F0F6FF"
    font={s:ImageFont.truetype("msyhbd.ttc" if s>20 else "msyh.ttc",s) for s in (16,17,18,20,21,23,30)}
    def text(x,y,s,n=17,c=ink,anchor="la"):g.text((x,y),s,font=font[n],fill=c,anchor=anchor)
    text(40,28,"Pulse    /    回包时，目标已经移动",30)
    text(1160,40,"WGC 采集    ·    只读候选标记",18,muted,"ra")
    for j,(folder,group) in enumerate(zip((real,sim),examples)):
        top=98+325*j
        text(40,top,"DeepSeek-V4.1-Flash   /   真实图像请求" if j==0 else "3.05 秒等待   /   本地脚本回包",23)
        text(1160,top+6,f"回合 {group['epoch']}    ·    收到回复 +{group['received']:.1f} ms    ·    首框 +{group['committed']:.1f} ms",17,muted,"ra")
        for i,entry in enumerate(group["frames"]):
            left=40+384*i
            with Image.open(folder/entry["name"]) as im:tile=im.convert("RGB")
            if entry["box"]:
                x,y,w,h=entry["box"]
                ImageDraw.Draw(tile).rectangle((x-2,y-2,x+w+1,y+h+1),outline=warm if not i else accent,width=2)
            canvas.paste(tile,(left,top+46))
            text(left,top+267,["原图上的建议框","等待时本地观察","新证据确认"][i],18,[warm,ink,accent][i])
            text(left+352,top+268,f"+{entry['at']:.1f} ms",16,muted,"ra")
    g.line((40,744,1160,744),fill="#354B66")
    text(40,769,"两批独立统计",23)
    for x,label in [(40,"组别"),(485,"应接续时首框正确"),(805,"应拒绝时误接"),(1160,"满足全部要求")]:
        text(x,823,label,18,muted,"la" if x==40 else "ra")
    for j,(label,report) in enumerate([("真实 Flash",real_stats),("模拟 1–3 秒",sim_stats)]):
        v=report["all"];y=867+j*52
        text(40,y,label,21,ink)
        for x,k,total in [(485,"correct","positive"),(805,"unsafe","negative"),(1160,"passed","n")]:
            text(x,y,f"{v[k]} / {v[total]}",21,ink,"ra")
    text(40,994,"仅为自绘图标。框线为事后注释；上传的原始画面不带标记。格式不合规的回复保留为失败。",17,muted)
    canvas.save(base/"overview.png")
    print(json.dumps(examples))


if __name__=="__main__":plot(Path(sys.argv[1]),Path(sys.argv[2]))
