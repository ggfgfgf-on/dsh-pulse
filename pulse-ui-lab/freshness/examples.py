"""Show the first successful refresh and aggregate timing. Only synthetic fixture pixels."""
import gzip
import json
import sys
from pathlib import Path

import cv2
from PIL import Image, ImageDraw, ImageFont

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scheduling"))
from live import image, revision


def select(folder, freq):
    # Exclude the fault probes and competing-target cases from the positive example.
    with gzip.open(folder/"raw.gz", "rb") as source, (folder/"trace.jsonl").open() as rows:
        for line in rows:
            row=json.loads(line)
            for j,s in enumerate(row["samples"]):
                pics=[]
                for cap in s["captures"]:
                    raw=source.read(352*208*4)
                    if revision(raw)!=cap["revision"]:
                        raise ValueError("unmatched image")
                    pics.append(raw)
                if (row["policy"]=="refresh" and row["scene"]=="flow" and s["marker"] and
                        len(s["attempts"])==2 and s["attempts"][0]["stable"] is False and
                        s["attempts"][1]["stable"] is True):
                    labels=[]
                    for i,raw in enumerate(pics):
                        pixels=image(raw)
                        if not cv2.imwrite(str(folder/f"sample-{i}.png"),pixels):
                            raise OSError("PNG write failed")
                        labels.append(round((s["captures"][i]["end"]-s["issued"])*1000/freq,2))
                    return row["trial"],j,labels,s
    raise ValueError("no successful retry in the flow clip")


def render(folder):
    report=json.loads((folder/"summary.json").read_text(encoding="utf8"))
    index,cycle,elapsed,s=select(folder,report["meta"]["freq"])
    canvas=Image.new("RGB",(1176,824),"#0f1829")
    draw=ImageDraw.Draw(canvas)
    fonts={n: ImageFont.truetype("msyhbd.ttc" if n>=22 else "msyh.ttc",n) for n in [16,17,18,20,22,30]}
    white,gray="#f2f5fc","#aebdd6"
    green,orange,slate="#43d9b9","#ff925f","#627898"
    def label(x,y,txt,size=18,color=white,anchor="la"):
        draw.text((x,y),txt,font=fonts[size],fill=color,anchor=anchor)
    label(36,24,"Pulse   /   发布前再次确认目标",30)
    label(1140,34,f"持续平移   ·   回合 {index}   /   第 {cycle+1} 次请求",18,gray,"ra")
    for i,title in enumerate(["① 初定位","② 原位置已变化，重定位","③ 新位置通过复核"]):
        left=36+376*i
        label(left,91,title,20)
        label(left+352,95,f"+{elapsed[i]:.2f} ms",16,gray,"ra")
        with Image.open(folder/f"sample-{i}.png") as picture:
            canvas.paste(picture,(left,132))
        def mark(b,color):
            x,y,w,h=b
            draw.rectangle((left+x,132+y,left+x+w-1,132+y+h-1),outline=color,width=2)
        if i<2: mark(s["attempts"][0]["box"],orange)
        if i>0: mark(s["attempts"][1]["box"],"#00b69d")
    label(36,362,"橙框为首次匹配位置，绿框为重定位结果。框为事后标注，时间相对本次请求发起。",17,gray)
    draw.line((36,410,1140,410),fill="#405270")
    label(36,431,"目标应被标记的时间里，框在哪里？",22)
    for i,(text,color) in enumerate([("位置正确",green),("位置偏离",orange),("没有框",slate)]):
        x=744+138*i
        draw.rectangle((x,441,x+13,454),fill=color)
        label(x+22,433,text,17,gray)
    for j,(policy,title) in enumerate([("direct","直接发布"),("verify","局部复核"),("refresh","先撤框再定位")]):
        row=report["all"][policy]
        y=495+78*j
        label(36,y+9,title,20)
        x=220
        for value,colour in [(row["goodPct"],green),(row["badPct"],orange),(row["emptyPct"],slate)]:
            width=round(9.2*value)
            draw.rectangle((x,y,x+width-1,y+46),fill=colour)
            label(x+width/2,y+22,f"{value:.1f}%",16,white if colour==slate else "#0b1726","mm")
            x+=width
    label(36,744,"每组 "+str(report["all"]["direct"]["n"])+" 回合   ·   固定 32 ms   ·   独立应用时钟；风险出现和停止失效之后的残留另计。",17,gray)
    canvas.save(folder/"comparison.png")
    print(json.dumps(dict(trial=index,cycle=cycle,elapsed=elapsed,original=s["attempts"][0]["box"],
                          replacement=s["marker"])))


if __name__=="__main__":
    render(Path(sys.argv[1]))
