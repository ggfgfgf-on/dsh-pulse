"""Generate the three current workbook tabs and preserve the previous result panels."""
import json
from pathlib import Path
base=Path(__file__).resolve().parent
def load(name):return json.loads((base/(name+".json")).read_bytes())
def part(title,header,formats,rows,note):
    assert len(header)==len(formats) and all(len(row)==len(header) for row in rows)
    return dict(title=title,header=header,formats=formats,rows=rows,note=note,highlight=-1)
def page(name,description,widths,sections):
    assert all(len(x["header"])==len(widths) for x in sections)
    return dict(name=name,description=description,widths=widths,sections=sections)

import sys,statistics,math
sys.path.insert(0,str(base))
from project import save,stats
pages=load("../causal-reads/tables");assert len(pages)==114
p=load("plan");a=load("audio-audit");v=load("vision-audit");t=load("terms");c=load("timing");pipe=load("pipe")
groups=[];reasons=[];clocks=[]
for k,label in p["vision"]["trials"].items():
    g=v["scenes"][k];s=g["counts"];u=[r for r in c["formal"]["rows"] if r["mode"]==k];n=s["count"]
    groups.append([label,g["n"],n,s["pure"],s["both"],s["pure"]-s["both"],s["mismatch"],s["wrong"],s["alarms"]])
    reasons.append([label,n,*[s.get(z,0) for z in ("matched","missing","ambiguous","stale","changed","unavailable")],g["exits"].get("association",0)])
    paint=[x for row in u for x in row["paint"]];stop=[r["stop"] for r in u if r["stop"]!=None]
    clocks.append([label,g["n"],len(paint),*stats(paint),len(stop),*[x if x!=None else "—" for x in stats(stop)[:2]]])
pages.append(page("124 同窗记录","十二种条件各四窗。每份实际采集的画面分别核对外观和记录。实例变化时结束观察，不补造停止后的画面。",[32,12,13,14,14,14,14,14,15],[
 part("同一画面的纯外观与同窗核对  /  双框须同时有效",["情形","窗口数","已采帧","外观双框","核对双框","少报双框","原误续帧","新误续帧","实际提醒"],"siiiiiiii",groups,"另四窗纯视觉完整运行，在同貌替换后续报 144 帧、提醒 4 次。与提前结束的窗口时长不同，不作逐帧差值。"),
 part("每次核对唯一归类  /  来源不同不等于应用注销；末列按窗口统计",["情形","总帧","记录匹配","信息不足","歧义","已过期","实例变化","来源失效","来源中断窗"],"siiiiiiii",reasons,"四个注销重注册窗口在第 12 次反馈后由来源通知结束，另四个错窗样本由当前帧判定失效。"),
 part("画框和中断时钟  /  毫秒，绘制含空框",["情形","窗口数","绘制数","绘制 P50","绘制 P95","最大绘制","变更数","结束 P50","结束 P95"],"siicccicc",clocks,"结束时钟从首次绘制替换到宿主终止判定，非物理刷新。重注册、信息不足不计入替换时钟。")]))
counts=[];phases=[];transport=[]
for group,title in (("first","初测"),("repeat","复验"),("both","合并")):
    for k,r in a["audio"][group].items():
        raw,kept,s=r["raw"],r["kept"],r["states"];label=title+" · "+t["audio"][k]
        counts.append([label,r["n"],raw["hit"]+raw["miss"],raw["hit"],kept["hit"],kept["miss"],raw["negative"]+raw["falseStop"],raw["falseStop"],kept["falseStop"]])
        if group=="both":phases.append([t["audio"][k],r["n"],*[s.get(j,0) for j in ("front","off-axis","mixed","duplicated","insufficient","uncertain")],r["ms"][1]])
for ident,name in t["app"].items():
    old,new=[next(r for r in pipe if r["route"]==ident and r["filtered"]==v) for v in [False,True]];transport.append([name,old["calls"],new["calls"],old["calls"]-new["calls"],t["fields"].get(new.get("front"),"时钟中断"),old.get("packets","—"),new.get("packets","—"),"无","无"])
pages.append(page("125 方向与旁声","同一混音对比听到停止词与同时要求前向线索；未连接人体声纹、麦克风或真实命令。",[32,12,13,13,15,14,14,13,14],[
 part("离线口令  /  对指定目标意图计分，命中和误停独立统计",["批次与声场","输入","应停","原命中","前向命中","前向漏停","不应停","原误停","前向误停"],"siiiiiiii",counts,"负例含刻意插入的侧向停止词，不能解释为实际用户误停率。整段方向限制没有用于真实停止。"),
 part("方向判定  /  两批合并，末列为音频轨迹统计 P95，毫秒",["声场","总数","前向","侧向","方向冲突","双路复制","证据不足","不确定","计算 P95"],"siiiiiiic",phases,"左右时差不能确认真人身份。前后或相同方向的不同发声者仍可能相符。"),
 part("模拟原始 PCM 管道  /  解释器是无网络的计数器",["模拟输入","原调用","筛选调用","少调用","前向结果","原包数","筛选包数","实际发送","执行命令"],"siiisiiss",transport,"48 kHz 数据经原管道解码，不读取任何声音设备。包序中断时两条路径都拒绝。")]))
compare=[];algo=[];metrics=[]
for key,title in [("both","已有叠声"),("extra","追加组")]:
    for k,vv in a["sep"][key].items():
        if key=="both" and k=="all":continue
        name=title+" · "+t["audio"][k];r,q=vv["raw"],vv["kept"];s=vv["states"]
        compare.append([name,vv["n"],r["hit"]+r["miss"],r["hit"],q["hit"],q["miss"],r["negative"]+r["falseStop"],r["falseStop"],q["falseStop"]])
        algo.append([name,vv["n"],vv["unique"],*[s.get(z,0) for z in ("residual","plain","abstain","unsupported")],*vv["ms"][:2]])
        metrics.append([name,q["hit"]-r["hit"],r["falseStop"]-q["falseStop"],r["hit"]/(r["hit"]+r["miss"]),q["hit"]/(q["hit"]+q["miss"]),r["falseStop"]/(r["falseStop"]+r["negative"]),q["falseStop"]/(q["falseStop"]+q["negative"]),"离线","E859"])
pages.append(page("126 叠声复验","研究候选仅供离线试验。已有混音逐字节配对，追加组换了语速、方向、反射与噪声。",[34,13,13,14,14,14,14,14,14],[
 part("按整条音频计分  /  放弃的正例也计入漏停",["组别","总数","应停","原命中","相减命中","相减漏停","不应停","原误停","相减误停"],"siiiiiiii",compare,"已有叠声属于已看到的输入，与追加的 224 条不相加。总数相同不意味着每个声场都没有损失。"),
 part("使用的信号路径  /  时间为整段相减计算毫秒，不含语音识别",["组别","输入数","不同混音","相减","保留原音","放弃","不适用","P50","P95"],"siiiiiicc",algo,"左右声道缺少足够的方向区分时可能放弃，也可能保留原音。没有引入身份凭据。"),
 part("收益与损失  /  命中差按新减原，少误停按原减新",["组别","命中差","少误停","原召回","相减召回","原误停率","相减误停率","用途","证据"],"siippppss",metrics,"在混合声中漏检仍有代价；不改变语音停止与 Esc 行为，不代替现场测试。")]))
assert len(pages)==117 and pages[:114]==load("../causal-reads/tables");save("tables",pages);print([sum(len(s["rows"]) for s in q["sections"]) for q in pages[-3:]])
