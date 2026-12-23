"""Draw the captured controls and measured time allocation. Annotations are offline."""
import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont


def chart(folder):
    src = Path(__file__).resolve().parent
    record=json.loads((src/"icons.json").read_text())[0]
    stats=json.loads((folder/"summary.json").read_text())["all"]
    canvas=Image.new("RGB",(1256,1016),"#101926")
    g=ImageDraw.Draw(canvas)
    ink,muted,green,orange,gray="#EFF6FF","#B1C2D9","#46D4B8","#FF9367","#627595"
    fonts={n:ImageFont.truetype("msyhbd.ttc" if n>=21 else "msyh.ttc",n) for n in (16,17,18,19,21,23,30)}
    def text(x,y,label,n=18,color=ink,anchor="la"):
        g.text((x,y),label,font=fonts[n],fill=color,anchor=anchor)
    text(40,24,"Pulse    /    框内没有变化，目标还唯一吗？",30)
    text(1216,39,"无字视觉实验   02",18,muted,"ra")
    text(40,96,"首次取图",21)
    text(438,96,"确认帧：出现第二个相同图形",21)
    x,y,w,h=record["selection"]
    for n,filename in enumerate(("primary.png","confirmation.png")):
        with Image.open(src/filename) as im:
            tile=im.convert("RGB")
        draw=ImageDraw.Draw(tile)
        for u in ([x,352-x-w] if n else [x]):
            draw.rectangle((u-2,y-2,u+w+1,y+h+1),outline="#EB542F" if n else "#008770",width=2)
        canvas.paste(tile,(40+n*398,144))
    text(836,142,"原框像素差",18,muted)
    text(1214,137,"0%",23,green,"ra")
    text(836,191,"局部复核",18,muted)
    text(1214,190,"仍给出标记",21,orange,"ra")
    text(836,241,"全图复核",18,muted)
    text(1214,240,"本次即暂停",21,green,"ra")
    text(836,296,"两个候选框仅用于说明歧义。",17,muted)
    text(40,370,"离线反例：使用留存自绘图标，仅在确认画面加入同形物。实际输入没有标注框。",17,muted)
    g.line((40,428,1216,428),fill="#36465E")
    text(40,456,"实时窗口   /   应有标记的时间如何分配",23)
    for i,(label,color) in enumerate([("位置正确",green),("位置偏离",orange),("无框",gray)]):
        x0=790+148*i
        g.rectangle((x0,468,x0+13,481),fill=color)
        text(x0+23,460,label,17,muted)
    names=[("local","局部复核"),("global","加全图确认"),("memory","再分离速度更新"),("lease","再加 50 ms 有效期")]
    for i,(name,label) in enumerate(names):
        s=stats[name]
        y0=530+94*i
        text(40,y0+8,label,19)
        left=265
        for v,color in [(s["goodPct"],green),(s["badPct"],orange),(s["emptyPct"],gray)]:
            length=round(9.5*v)
            g.rectangle((left,y0,left+length-1,y0+48),fill=color)
            text(left+length/2,y0+24,f"{v:.1f}%",16,ink if color==gray else "#102030","mm")
            left+=length
        text(266,y0+52,f"全位置覆盖 {s['covered']}/{s['n']}     ·     严格通过 {s['pass']}/{s['n']}     ·     取图 {s['grabs']:,} 次",16,muted)
    g.line((40,920,1216,920),fill="#36465E")
    text(40,946,"固定 32 ms 请求周期，九类场景按种子配对。无框包含首次标记前的等待；风险出现后的旧框另计。",17,muted)
    canvas.save(folder/"comparison.png")


if __name__=="__main__":
    chart(Path(sys.argv[1]))
