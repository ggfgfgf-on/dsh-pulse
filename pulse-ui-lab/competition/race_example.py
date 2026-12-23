"""Show a measured capture straddling an occlusion. Only saved fixture pixels are used."""
import gzip
import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scheduling"))
from live import image, revision


def render(folder):
    def read(name):
        return [json.loads(s) for s in (folder/name).read_text().splitlines()]
    meta=json.loads((folder/"manifest.json").read_text())["meta"]
    unit=meta["freq"]/1000
    events=read("app.jsonl")
    records=read("trace.jsonl")
    hazards={f["trial"]:f["at"] for f in events if f.get("kind")=="cover" and f["i"]==4}
    for t in records:
        if t["policy"]!="memory" or t["trial"] not in hazards:
            continue
        at=hazards[t["trial"]]
        j=next((i for i,s in enumerate(t["samples"]) if s["marker"] and s["published"]>at),None)
        if j is not None:
            break
    else:
        raise ValueError("no late sample in this batch")
    offset=sum(len(s["captures"]) for r in records[:t["trial"]] for s in r["samples"])
    offset+=sum(len(s["captures"]) for s in t["samples"][:j+1])-1
    publish,withdraw=t["samples"][j:j+2]
    tick=lambda value:(value-at)/unit
    confirm=publish["captures"][-1]
    later=withdraw["captures"][0]
    stop=next(iter(withdraw["clears"]),withdraw["published"])
    side=352*208*4
    with gzip.open(folder/"raw.gz","rb") as raw:
        raw.seek(offset*side)
        blobs=[raw.read(side),raw.read(side)]
    for blob,c in zip(blobs,[confirm,later]):
        if revision(blob)!=c["revision"]:
            raise ValueError("invalid image reference")
    chart=Image.new("RGB",(1092,552),"#101926")
    draw=ImageDraw.Draw(chart)
    fonts={n:ImageFont.truetype("msyhbd.ttc" if n>20 else "msyh.ttc",n) for n in (16,18,20,22,26)}
    def label(x,y,text,size=18,color="#eaf3fc"):
        draw.text((x,y),text,font=fonts[size],fill=color)
    label(32,22,"一次遮挡，为什么还会发出旧框？",26)
    label(800,30,"真实采集    /    回合 "+str(t["trial"]),18,"#9fb3ce")
    for i,blob in enumerate(blobs):
        left=32+379*i
        tile=Image.fromarray(image(blob)[:,:,::-1])
        if i==0:
            x,y,w,h=publish["marker"]
            ImageDraw.Draw(tile).rectangle((x,y,x+w-1,y+h-1),outline="#f47c46",width=2)
        chart.paste(tile,(left,110))
        label(left,72,["确认帧：仍是遮挡前的像素","下一次取图：遮挡已可见"][i],18)
    facts=[("确认开始",tick(confirm["start"])),("应用重绘",0.0),("确认结束",tick(confirm["end"])),
           ("旧框发布",tick(publish["published"])),("撤框",tick(stop))]
    for i,(name,value) in enumerate(facts):
        c=["#9fb3ce","#eaf3fc","#9fb3ce","#ff996c","#5ce0c1"][i]
        label(800,94+45*i,name,18,c)
        label(927,94+45*i,f"{value:+.2f} ms",18,c)
    def pos(v):return 185+int(35*v)
    y=416
    draw.line((44,y,1048,y),fill="#415B77",width=3)
    left=pos(tick(confirm["start"]));right=pos(tick(confirm["end"]))
    draw.rectangle((left,y-7,right,y+7),fill="#83a9ed")
    draw.line((185,y-29,185,y+29),fill="white",width=3)
    label(145,350,"遮挡出现",18)
    x0=pos(tick(publish["published"]));x1=pos(tick(stop))
    draw.rectangle((x0,y-7,x1,y+7),fill="#f47c46")
    label(x0+34,368,f"旧框发布后又保留了 {(stop-publish['published'])/unit:.2f} ms",20,"#ffab79")
    label(42,449,"确认取图",16,"#83a9ed")
    label(x1-44,449,"已撤销",16,"#5ce0c1")
    label(32,504,"以测试窗口重绘完成为零点。橙框为事后标注；撤销指逻辑状态更新，未测物理屏幕显示时刻。",16,"#a7bad4")
    chart.save(folder/"race.png")
    print(json.dumps({"trial":t["trial"],"sample":j,"offsetsMs":[v for _,v in facts]}))


if __name__=="__main__":
    render(Path(sys.argv[1]))
