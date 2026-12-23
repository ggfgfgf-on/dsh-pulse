"""Render synthetic timing events only. No screenshot, controls or model required."""
import json
import math
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont


def chart(folder):
    def lines(name):
        return [json.loads(s) for s in (folder/name).read_text().splitlines()]

    logs = lines("trace.jsonl")
    truth = lines("app.jsonl")
    unit = json.loads((folder/"manifest.json").read_text())["meta"]["freq"]/1000
    image = Image.new("RGB", (1560, 1008), "#0E1729")
    g = ImageDraw.Draw(image)
    blue, teal, coral, gray = "#79A6FF", "#3DD5B0", "#FE895E", "#9BAAC0"
    amber, white = "#FFCF75", "#ECF3FF"
    fonts = {n: ImageFont.truetype("msyhbd.ttc" if n>=22 else "msyh.ttc",n) for n in [16,18,20,22,33]}

    def text(x, y, label, size=18, color=white, anchor="la"):
        g.text((x,y),label,font=fonts[size],fill=color,anchor=anchor)

    text(46,26,"Pulse   /   动态画面采集与候选框时序",33)
    text(46,86,"独立绘制时钟  ·  每类取首个配对种子  ·  仅为样例，统计见报告",18,gray)
    for i,(label,color) in enumerate([("画面更新",gray),("取图",blue),("计算或等待",amber),("及时框",teal),("迟到框",coral),("撤销",white)]):
        x=745+i*129
        g.rectangle((x,89,x+12,101),fill=color)
        text(x+19,82,label,16,color)

    def draw(row, y, label):
        samples=row["samples"]
        frames=[e for e in truth if "at" in e and e["trial"]==row["trial"]]
        def pos(t):
            return 239 + round((t-row["armed"])/unit*2)
        def bar(start,end,color):
            g.rectangle((pos(start),y-5,max(pos(start)+1,pos(end)),y+5), fill=color)
        text(54,y-13,label,18)
        g.line((239,y,1455,y),fill="#2B3D57",width=2)
        for f in frames[1:]:
            x=pos(f["at"])
            g.line((x,y-19,x,y+19),fill="#697B98",width=2)
        # Vertical red line marks the app changing to the occluded scene.
        for s in samples:
            bar(s["start"],s["end"],blue)
            bar(s["compute"],s["done"],amber)
            if not s["marker"]:
                continue
            frame=next(f for f in reversed(frames) if f["at"]<=s["published"])
            x,y0,w,h=s["marker"]
            fresh=(math.hypot(x+w/2-frame["x"],y0+h/2-frame["y"])<=3 and
                   max(abs(w-frame["side"]),abs(h-frame["side"]))<=4 and
                   not (row["scene"]=="cover" and frame["i"]>=4))
            x=pos(s["published"])
            g.ellipse((x-5,y-6,x+5,y+5),fill=teal if fresh else coral)
        if row["scene"]=="cover":
            risk=next((f for f in frames if f["i"]>=4),None)
            if risk:
                x=pos(risk["at"])
                g.line((x,y-21,x,y+20),fill=coral,width=3)
        if samples and not samples[-1]["marker"]:
            at=(row["cut"] or {}).get("invalidated") or row["expired"] or samples[-1]["published"]
            x=pos(at)
            g.line((x-6,y-9,x+6,y+9),fill=white,width=3)
            g.line((x-6,y+9,x+6,y-9),fill=white,width=3)
        text(1510,y-12,str(len(samples))+" 帧",16,gray,"ra")

    for ms in range(0,601,100):
        x=239+2*ms
        text(x,132,str(ms)+" ms",16,gray,"ma")
        g.line((x,164,x,948),fill="#1F2B43")
    for i,(scene,title) in enumerate([("flow","持续运动"),("wake","静止后移动"),("cover","遮挡撤框（红线为遮挡开始）")]):
        y=167+204*i
        seed=next(r["seed"] for r in logs if r["scene"]==scene)
        text(46,y,title+"   /   "+str(seed),22)
        for j,(policy,label) in enumerate([("panel","固定 145 ms"),("fast","固定 32 ms"),("adaptive","自适应 32–48 ms")]):
            draw(next(r for r in logs if r["seed"]==seed and r["policy"]==policy), y+61+51*j,label)
    text(46,784,"阻塞中的旧结果   /   自适应策略",22)
    for j,(scene,label) in enumerate([("lag","超时保护"),("stop","独立停止")]):
        draw(next(r for r in logs if r["scene"]==scene and r["policy"]=="adaptive"),847+59*j,label)
    text(46,960,"每行从启动动画开始。圆点按逻辑发布时间的真实位置计分；白叉为逻辑失效时间，非屏幕显示时间。",18,gray)
    image.save(folder/"timeline.png")


if __name__=="__main__":
    chart(Path(sys.argv[1]))
