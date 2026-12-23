"""Optional plot of the actual matched capture and queue timestamps. Requires Pillow."""
import json
import sys
from pathlib import Path

from PIL import Image,ImageDraw,ImageFont


def draw(base,wake):
    baseline=json.loads((base/"summary.json").read_text())["modes"]
    event=json.loads((wake/"summary.json").read_text())["groups"]
    trials=[json.loads(s) for s in (base/"wgc"/"app.jsonl").read_text().splitlines()]
    tapes=[json.loads(s) for s in (base/"wgc"/"events.jsonl").read_text().splitlines()]
    index=next(i for i,t in enumerate(trials) if t["scene"]=="block")
    app,tape=trials[index],tapes[index]
    canvas=Image.new("RGB",(1250,990),"#111c2d")
    g=ImageDraw.Draw(canvas)
    fonts={n:ImageFont.truetype("msyhbd.ttc" if n>=22 else "msyh.ttc",n) for n in [16,17,18,20,22,25,31]}
    white,gray,green,blue,orange="#f2f5fa","#acbed8","#4cd6b0","#83afff","#ffaf72"
    def text(x,y,s,n=18,color=white,anchor="la"):
        g.text((x,y),s,font=fonts[n],fill=color,anchor=anchor)
    text(46,26,"Pulse   /   从窗口重绘到拿到正确画面",31)
    text(46,83,"同一批运动参数，独立实采。每次变化须在下一次变化前拿到对应像素。",18,gray)
    text(1198,33,"WINDOW CLOCK    01",20,green,"ra")
    groups=[("PrintWindow 轮询",baseline["pw/pw"],gray),
            ("WGC 轮询",baseline["wgc/wgc"],orange),
            ("WGC 事件唤醒",event,green)]
    for col,(scene,title) in enumerate([("dynamic","四类动态变化"),("burst","高速运动 · 16 ms 重绘")]):
        left=46+600*col
        text(left,143,title,22)
        for row,(name,counts,colour) in enumerate(groups):
            v=counts[scene]; y=202+78*row
            ratio=v["hit"]/v["opportunities"]
            text(left,y,name,18)
            text(left+550,y,f"{v['hit']:,} / {v['opportunities']:,}    {100*ratio:.1f}%",18,colour,"ra")
            g.rounded_rectangle((left,y+35,left+550,y+50),5,fill="#2b3e55")
            g.rounded_rectangle((left,y+35,left+round(550*ratio),y+50),5,fill=colour)
    text(46,451,"四类动态变化包括普通移动、高速移动、暂停消费和遮挡；分母包含主动暂停时的变化。",17,gray)
    g.line((46,503,1202,503),fill="#40536e")
    text(46,527,"消费者暂停了 144 ms，恢复时应该拿哪一帧？",25)
    text(1198,532,"WGC 轮询    /    回合 "+str(app["epoch"]),18,gray,"ra")
    def x(t):return 218+round((t-app["start"])/10000*2.12)
    left,right=x(app["start"]+1200000),x(app["start"]+2640000)
    g.rectangle((left,614,right,852),fill="#30334a")
    text((left+right)//2,575,"暂停取帧",18,orange,"ma")
    for y,label in [(656,"窗口已重绘"),(733,"入槽版本"),(810,"消费版本")]:
        text(46,y,label,18,white,"lm");g.line((218,y,1186,y),fill="#455d7b",width=2)
    byhash={f["digest"]:f["index"] for f in app["draws"]}
    reads=[r for r in tape["readers"]["wgc"] if r.get("valid")]
    delivered={r["event"]["seq"] for r in reads}
    for f in app["draws"]:
        text(x(f["at"]),656,str(f["index"]),18,white,"mm")
    for e in tape["stream"]["events"]:
        px=x(e["ready"]);colour=green if e["seq"] in delivered else orange
        g.ellipse((px-15,718,px+15,748),fill=colour)
        text(px,733,str(byhash.get(e["digest"],"?")),16,"#101a2a","mm")
    for r in reads:
        px=x(r["sampled"]);g.line((x(r["event"]["ready"]),750,px,793),fill="#637f9c",width=2)
        g.ellipse((px-15,795,px+15,825),fill=blue)
        text(px,810,str(byhash.get(r["digest"],"?")),16,"#101a2a","mm")
    for ms in range(0,451,50):
        text(x(app["start"]+ms*10000),864,f"{ms} ms",16,gray,"ma")
    text(46,932,"数字是应用图像版本。橙色是尚未被读取就被覆盖的帧，蓝色是实际消费的帧。",18,gray)
    canvas.save(wake/"comparison.png")


if __name__=="__main__":
    draw(Path(sys.argv[1]),Path(sys.argv[2]))
