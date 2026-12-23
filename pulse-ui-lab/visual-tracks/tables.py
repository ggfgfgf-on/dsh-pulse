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

import statistics
import sys
sys.path.insert(0,str(base))
from score import total,pct
pages=load("../identity-memory/tables");assert len(pages)==75
runs=load("results");report=load("summary");pairs=load("paired");verify=load("verification");cfg=load("plan")
normal=sorted([r for r in runs if r["group"]=="final"],key=lambda t:(t["index"],t["size"]))
titles=[g["name"] for g in cfg["groups"]]+["四目标并行","多出同色候选","长遮挡","主动停止","画面突变","数量不符","同纹盲区折返"]
strategy=["最近位置","速度预测","速度＋纹理与歧义检查"]
widths=[29,14,14,14,14,14,14,14,15]
def row(label,q):
    assert q["eligible"]==q["correct"]+q["wrong"]+q["offset"]+q["withheld"]
    return [label,q["eligible"],q["correct"],q["correct"]/q["eligible"],q["wrong"],q["withheld"],q["offset"],q["duringMerge"],q["inherited"]]
header=["路径或场景","可评机会","正确","正确覆盖","错接","未给位置","偏离","合并报框","沿用替身"]
overall=[row(label,q) for label,q in zip(strategy,report["totals"],strict=True)]
bygroup=[row(titles[i],data[2]) for i,data in enumerate(report["groups"])]
classes=[];details=[];delivery=[];validation=[];conditions=[];interval=[];cost=[];forecasts=[];confront=[]
for i,values in enumerate(report["groups"]):
    classes.append([titles[i],values[2]["eligible"],*[v["wrong"] for v in values],*[v["withheld"] for v in values],values[2]["replaced"]])
fields={"correct":"正确","wrong":"错接","withheld":"未给位置","duringMerge":"合并报框","inherited":"沿用替身"}
for v in pairs["paired"]:
    a,b=v["left"],v["right"];k=v["field"];name=("预测减最近" if b==1 else "完整减最近" if a==0 else "完整减预测")+" · "+fields[k]
    confront.append([name,report["totals"][a][k],report["totals"][b][k],v["delta"],v["lo"],v["hi"],v["positive"],v["negative"],v["tied"]])
for r in normal:
    z=r["stats"][2];key=titles[r["index"]]+" · "+str(r["w"]);d=r["delivery"]
    details.append([key,r["frames"],r["feedback"],d["accepted"],d["drawn"],z["eligible"],z["correct"],z.get("withheld",0),z.get("inherited",0)])
    cost.append([key,r["delay"][0],r["delay"][1],r["host"][0],d["native"][0],d["paint"][0],d["paint"][1],r["cpu"],r["memory"]])
for tag,name in [("final","终版主测"),("check","新种子复验"),("guard","停止与边界")]:
    v=verify["groups"][tag];delivery.append([name,v["windows"],v["inputs"],v["sent"],v["accepted"],v["rendered"],v["overwritten"],v["noAck"],v["readouts"]])
for j,s in enumerate(report["totals"]):
    validation.append([strategy[j],s["absent"],s["phantom"],s["merge"],s["duringMerge"],report["groups"][5][j]["replaced"],report["groups"][5][j]["inherited"],report["groups"][6][j]["replaced"],report["groups"][6][j]["inherited"]])
for g in pairs["scenes"]:
    if g["group"]=="guard":continue
    y=g["counts"][2];interval.append([("主测" if g["group"]=="final" else "复验")+" · "+titles[g["scene"]],y["eligible"],y["correct"],y["wrong"],y["withheld"],y["inherited"],g["restored"],*[v if v is not None else "—" for v in g["delay"][:2]]])
for r in runs:
    if r["group"]!="guard":continue
    v=r["stats"][2];conclusion={"end":"时限结束","scene":"画面切换","cancelled":"已停止","missing":"拒绝启动"}[r["reason"]]
    conditions.append([titles[r["index"]],r["count"],r["frames"],r["feedback"],r["delivery"]["drawn"],v.get("correct",0),v.get("withheld",0),v.get("phantom",0),conclusion])
loss=[]
for z,title in zip(load("loss-check"),["完整输入","每三帧少一帧","隔帧保留","连续少九帧"],strict=True):
    loss.append([title,z["original"],z["removed"],z["cut"],z["correct"],z["wrong"],z["unknown"],z["gaps"],z["correct"]/z["original"]])
for v in load("forecast")["results"]:
    for i,m in enumerate(v["metrics"]):
        forecasts.append([str(round(v["horizon"]*1000/30))+" ms · "+["原位","匀速","定常储备池","液态储备池"][i],v["train"] if i>1 else "—",m["n"],m["mean"],m["p50"],m["p95"],sum(s[i+2]<s[3] for s in v["windows"]) if i!=1 else "—",9,v["metrics"][1]["mean"]-m["mean"]])
pages.append(page("85 纯视觉轨迹","同帧三路比较。一个目标在一帧占一个位置。只有原对象仍可见、未替换且未重叠时，才计为可评机会。",widths,[
 part("21 窗主测  /  同一组检测、三种关联；替身和合并另计",header,"siipiiiii",overall,"目标错接是分开且可见的原对象之间串号。沿用替身请另看末列；未给位置计入可评分母。"),
 part("完整路径分场景  /  每行三个尺寸",header,"siipiiiii",bygroup,"同纹交叉后没有继续猜测；同纹同位替换若没有可见变化，原编号仍可能被错误沿用。"),
 part("错接和不报位置  /  三条路径依次为最近、预测、完整",["场景","可评","最近错接","预测错接","完整错接","最近未报","预测未报","完整未报","替换机会"],"siiiiiiii",classes,"异纹交叉、反向折返和同纹交叉分别统计，避免用大量简单移动稀释难例。"),
 part("配对差  /  21 个整窗重采样 5000 次，差值为后者减前者",["路径与指标","改前","改后","差值","下界","上界","增加窗","减少窗","相同窗"],"siiiiiiii",confront,"95% 描述区间；同一窗口的相邻帧相关，不是独立试验。错误次数降低和正确次数增加要分开看。")]))
pages.append(page("86 交叉与恢复","独立绘制真值只用于事后判分。重新可见后需两帧核对。候选恢复时间从首个可核实的分离画面提交算到宿主再次反馈。",widths,[
 part("非正常可见期  /  不并入普通目标覆盖率",["策略","缺席","缺席给框","合并","合并给框","异纹替换","误续异纹","同纹替换","误续同纹"],"siiiiiiii",validation,"一次替换会持续很多帧。三次异纹替换和三次同纹替换各自单列。"),
 part("主测和新种子复验  /  恢复中位数和 P95 单位毫秒，未恢复不设为零",["组别与场景","可评","正确","错接","未报","误续替身","恢复目标","恢复 P50","恢复 P95"],"siiiiiicc",interval,"候选恢复只计遮挡或重叠后首次回到正确位置。离线基线没有独立的绘制时间。"),
 part("每窗的处理链  /  场景后的数字为窗口宽度（像素）",["场景 · 宽","检测帧","宿主反馈","面板接收","内存绘制","可评","正确","未报","误续替身"],"siiiiiiii",details,"反馈与接收不同。面板可以丢弃被新帧取代的旧结果。内存绘制不是物理屏幕实显。"),
 part("独立边界  /  每项一窗",["试验","指定数","检测帧","已发送","已绘制","正确","未报","缺席给框","结果"],"siiiiiiis",conditions,"首帧数量不足直接拒绝。长遮挡中不再给缺失目标位置，其余可见目标独立更新。")]))
pages.append(page("87 时延与丢帧","从取帧开始到宿主发送、面板接受和内存叠框分别计时。丢帧与储备池只作离线检查，未替换实时策略。",widths,[
 part("消息对账  /  未被确认与已被更新替换分别统计",["批次","窗口","检测帧","已发送","已接收","已绘制","被取代","无回执","查询次数"],"siiiiiiii",delivery,"一张反馈图可有多个编号；绘制表示测试面板调用叠框画笔完成。"),
 part("丢帧重放  /  仍用完整输入中 5604 个可评机会作分母",["输入","原机会","跳过","停后损失","正确","错接","未报","停止窗","正确覆盖"],"siiiiiiip",loss,"原机会 = 跳过 + 停后损失 + 正确 + 错接 + 未报。长断流后的未知位置不补画。"),
 part("未来位置误差  /  归一化千分距离，越低越好，末列为匀速均值减本行均值",["跨度 · 路径","训练样本","复验样本","平均误差","P50","P95","胜匀速窗","总窗","误差减小"],"siidddiid",forecasts,"独立 9 窗。只计可连续核实片段的坐标，不评价身份，未将学习结果接入实窗。"),
 part("终版每窗成本  /  取帧至反馈、原生接受、内存绘制均为毫秒；CPU 为面板进程合计，工作集是增量",["场景 · 宽","发送 P50","发送 P95","宿主 P50","接收 P50","绘制 P50","绘制 P95","CPU ms","增量 MiB"],"scccccccc",cost,"宿主 P50 是从收到候选至发回结果；面板 CPU 不含宿主或独立画布。")]))
assert len(pages)==78 and all(len(s["rows"]) for p in pages for s in p["sections"])
out=base/"tables.json"
if out.exists():assert load("tables")==pages
else:
    with out.open("x",encoding="utf8") as f:json.dump(pages,f,indent=1,ensure_ascii=False,allow_nan=False)
print([sum(len(s["rows"]) for s in p["sections"]) for p in pages[-3:]])
