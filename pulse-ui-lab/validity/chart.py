"""Render observed time allocations and one speed-switch trace, with no screen capture."""
import sys
from pathlib import Path

from PIL import Image,ImageDraw,ImageFont

base=Path(__file__).resolve().parent
sys.path.insert(0,str(base))
from assess import load,rows,MS,poses,fits,marker_intervals,ARMS


def render(folder):
    summary=load(folder/"summary.json")
    canvas=Image.new("RGB",(1392,1076),"#101927")
    g=ImageDraw.Draw(canvas)
    white,muted,green,red,gray,amber="#F0F5FC","#ADC0DA","#55D5B8","#FF996E","#647FA3","#FFD077"
    fonts={n:ImageFont.truetype("msyhbd.ttc" if n>=21 else "msyh.ttc",n) for n in (16,17,18,19,21,23,25,31)}
    def text(x,y,s,n=18,color=white,anchor="la"):
        g.text((x,y),s,font=fonts[n],fill=color,anchor=anchor)
    text(42,24,"Pulse    /    旧位置应该保留多久？",31)
    text(1348,39,"WGC 在线窗口    ·    动态有效期 01",19,muted,"ra")
    text(42,90,"目标应被标记的时间分配",23)
    for j,(label,c) in enumerate([("正确位置",green),("偏离位置",red),("没有标记",gray)]):
        x=937+143*j
        g.rectangle((x,102,x+14,116),fill=c)
        text(x+22,94,label,17,muted)
    labels=["75 ms","12 ms","动态"]
    for col,(name,title) in enumerate([("burst","快速移动  ·  16 ms 一步"),("move","普通移动  ·  40 ms 一步")]):
        left=42+col*675
        text(left,157,title,21)
        for j,p in enumerate(ARMS):
            y=210+86*j
            r=summary["scenes"][name][p]
            text(left,y+7,labels[j],18)
            x=left+94
            for k,c in [("goodPct",green),("badPct",red),("emptyPct",gray)]:
                length=round(r[k]*5.31)
                if length>0:g.rectangle((x,y,x+length-1,y+35),fill=c)
                if length>=65:text(x+length/2,y+18,f"{r[k]:.1f}%",16,white if c==gray else "#0f1726","mm")
                x+=length
            text(left+94,y+46,f"正确 {r['goodPct']:.1f}%     偏离 {r['badPct']:.1f}%     无框 {r['emptyPct']:.1f}%",16,muted)
    g.line((42,472,1348,472),fill="#36506B")
    app=rows(folder/"app.jsonl");observations=rows(folder/"observations.jsonl")
    series=[(a,t) for a,t in zip(app,observations) if a["scene"]=="tempo"]
    seed=series[0][0]["seed"]
    paired={t["rule"]:(a,t) for a,t in series if a["seed"]==seed}
    text(42,500,"突然加速再减速   /   同种子三次独立实测",23)
    text(1348,509,"灰线：实际重绘     黄点：新框签发的有效期",17,muted,"ra")
    def x(ms):return 160+round(ms*2.55)
    for ms in range(0,451,50):
        g.line((x(ms),575,x(ms),930),fill="#293950")
        text(x(ms),932,str(ms),16,muted,"ma")
    for lo,hi,label in [(0,120,"40 ms"),(120,280,"16 ms"),(280,456,"40 ms")]:
        text(x((lo+hi)/2),553,label,17,white,"ma")
    for i,rule in enumerate(ARMS):
        a,t=paired[rule]
        start=a["start"]
        def pos(qpc):return x((qpc-start)/MS)
        marks=marker_intervals(t)[0]
        locations=poses(a)
        y=598+i*64
        text(42,y+4,labels[i],18)
        g.rectangle((x(0),y,x(456),y+31),fill=gray)
        for b,e,box in marks:
            for j,f in enumerate(locations):
                left=max(b,f["at"]);right=min(e,locations[j+1]["at"] if j+1<len(locations) else start+456*MS)
                if right>left:
                    g.rectangle((pos(left),y,pos(right),y+31),fill=green if fits(box,f) else red)
        for f in a["draws"]:
            g.line((pos(f["at"]),y-7,pos(f["at"]),y+38),fill="#E3EEFB",width=1)
    def deadline(value):return 914-round(value*1.55)
    for amount in (0,12,40,75):
        text(132,deadline(amount),str(amount),16,muted,"rm")
        g.line((x(0),deadline(amount),x(456),deadline(amount)),fill="#30445C")
    text(40,785,"ms",16,muted)
    a,t=paired["adaptive"];start=a["start"]
    points=[(pos(r["at"]),deadline(r["ttl"])) for r in t["reads"] if r["reason"]=="shown"]
    if len(points)>1:g.line(points,fill=amber,width=2)
    for left,y in points:g.ellipse((left-4,y-4,left+4,y+4),fill=amber)
    text(1348,928,"ms",16,muted,"ra")
    text(42,981,"时间轴以应用启动为零点。有效期从帧到达起算，匹配结束后剩余可用时间更短。",18,muted)
    text(42,1019,f"种子 {seed}    ·    每类每组 {summary['scenes']['move']['adaptive']['n']} 回合    ·    逻辑标记，未执行鼠标或键盘操作",16,muted)
    canvas.save(folder/"comparison.png")
    print(seed,[r["ttl"] for r in t["reads"]])


if __name__=="__main__":render(Path(sys.argv[1]))
