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
from score import read,pct
pages=read("../visual-tracks/tables");assert len(pages)==78
cfg=read("plan");report=read("summary");pairs=read("paired");check=read("verification");device=read("compute");encoder=read("encoder")
widths=[30,14,14,14,14,14,14,14,16]
names=["原视觉跟随","固定外观","旋缩单视图","旋缩双视图","双视图＋临时校准"]
counts=[];change=[];extra=[];noise=[];diff=[];cost=[];returns=[];delivery=[];guards=[];backends=[];features=[]
for label,q in zip(names,report["main"]["counts"],strict=True):
    counts.append([label,q["eligible"],q["correct"],q["correct"]/q["eligible"],q["missing"],q["offset"],q["twin"],q["phantom"],q["impostor"]])
for group,head in [("main","主测"),("check","复验")]:
    batch=report[group]
    for code,scene in batch["scenes"].items():
        i=int(code);v=scene["counts"];a=scene["after"];label=head+" · "+cfg["scenes"][i]
        change.append([label,v[4]["eligible"],*[s["correct"] for s in v],v[4]["missing"],v[4]["correct"]/v[4]["eligible"]])
        if i in (1,2,3):extra.append([label,a[4]["eligible"],*[s["correct"] for s in a],a[4]["missing"],a[4]["correct"]/a[4]["eligible"]])
        if i in (3,4,5,6):
            dec={3:("empty","phantom"),4:("competition","twin"),5:("replaced","impostor"),6:("replaced","impostor")}[i]
            n=v[4][dec[0]];noise.append([label,n,*[q[dec[1]] for q in v],n-v[4][dec[1]],v[4][dec[1]]/n])
for p in pairs["pairs"]:
    title={(0,4):"完整减原跟随",(1,2):"旋缩减固定",(2,3):"双减单视图",(3,4):"校准减双视图"}[p["a"],p["b"]]
    item={"correct":"正确","missing":"未报","twin":"竞争给框","impostor":"误续替身"}[p["field"]]
    diff.append([title+" · "+item,p["before"],p["after"],p["delta"],p["low"],p["high"],p["up"],p["down"],21-p["up"]-p["down"]])
for group,head in [("main","主测"),("check","独立复验"),("guard","停止与失效")]:
    scene=report[group];delivery.append([head,scene["windows"],scene["frames"],scene["sent"],scene["received"],scene["drawn"],scene["skipped"],scene["updates"],scene["invalid"]])
    for w in sorted(read(group+"-scores"),key=lambda v:(v["index"],v["size"])):
        i=w["index"];label=cfg["scenes"][i]+" · "+str(cfg["sizes"][w["size"]][0])
        if group=="main":cost.append([label,w["sent"],w["drawn"],*pct([e["delay"] for e in w["rows"]])[:2],*[pct([e["render"] for e in w["rows"] if e["render"] is not None])[k] for k in (0,1)],w["cpu"],w["memory"]])
        if i==3:
            row=next(q for q in check["returns"] if q["seed"]==w["seed"]);q=w["after"][4]
            returns.append([head+" · "+str(w["seed"]),row["gap"],q["eligible"],w["after"][0]["correct"],w["after"][2]["correct"],q["correct"],q["missing"],row["relative"],row["fromPaint"]])
        if group=="guard":
            why={"cancelled":"已停止","ruleChanged":"样本失效","scene":"场景中断","timeout":"超期停止"}[w["reason"]]
            guards.append([label,w["frames"],w["sent"],w["received"],w["taken"],w["drawn"],w["counts"][4]["empty"],w["counts"][4]["phantom"],why])
for t in device["trials"]:backends.append([t["mode"].upper(),t["frames"],t["timed"],t["first"],*t["warm"],t["proposals"],t["warm"][0]/device["trials"][0]["warm"][0]])
for key,label in [("view1","正面视图"),("view2","备选视图"),("background","背景"),("similar","相似替身"),("same","同貌替身")]:
    t=encoder["scores"][key];n=t["n"];features.append([label,n,t["texture"],t["learned"],t["learned"]-t["texture"],t["texture"]/n,t["learned"]/n,n-t["texture"],n-t["learned"]])
pages.append(page("88 外观重找","单个复杂图案，可明确保存多个视角。可评机会只计原目标单独可见，空白、双候选和替换另计。",widths,[
 part("主测 21 窗  /  相同输入四路重放与一路实际反馈",["路径","可评机会","正确定位","覆盖率","未给位置","偏离","竞争给框","空白给框","误续替身"],"siipiiiii",counts,"临时校准不改写原示范。本轮与未校准的双视图同分。完全同貌替换不能靠这条路径判断。"),
 part("每组 3 窗  /  五种方法正确定位数，末两列只看完整路径",["场景","可评","原跟随","固定","单视图","双视图","加校准","未报","覆盖率"],"siiiiiiip",change,"复验改变背景和角度。双候选或替身时没有唯一原目标，不计入分母。"),
 part("只看目标发生变化后的时段  /  旋缩为偏离基准超过 10% 或 10°，第二视图与异位重现另列",["场景","可评","原跟随","固定","单视图","双视图","加校准","未报","覆盖率"],"siiiiiiip",extra,"失联后第一次清楚命中还要等复核，该帧仍记为未报。"),
 part("按 21 个整体窗口配对重采样 5000 次  /  次数差及 95% 描述区间",["项目","旧方法","新方法","差值","下界","上界","增加窗","减少窗","持平窗"],"siiiddiii",diff,"低频条件的区间可能跨零。错误给框减少为好，正确定位增加为好。")]))
pages.append(page("89 多视图复盘","长遮挡后只能报告重新出现的外观候选。旧编号遇到无缝同貌替换仍可能沿用；独立真值不输入跟随器。",widths,[
 part("非正常时段  /  每路给框次数，末两列是完整路径的静默与错误给框比例",["场景","帧数","原跟随","固定","单视图","双视图","加校准","静默","给框率"],"siiiiiiip",noise,"长遮挡行只统计目标缺席时段。竞争只要给框就计错。静默无法证明已经认出替换。"),
 part("遮挡后异位重现  /  空白和两个恢复起点单位均为毫秒",["批次 · 种子","空白持续","重现可评","原跟随","单视图","加校准","未报","首个采样起","画布重现起"],"sciiiiicc",returns,"第一种从首次由实际采样读到的重现画面提交起算；第二种从画布最早重新绘制起算。终点都是宿主首次返回正确候选。"),
 part("主测每窗  /  取帧至宿主发送及内存画笔，单位毫秒；末列为面板工作集增量",["场景 · 宽度","反馈帧","给框帧","反馈 P50","反馈 P95","画笔 P50","画笔 P95","CPU ms","增量 MiB"],"siicccccc",cost,"面板 CPU 合计不含 Python 识别进程、宿主和自绘应用。画笔只计有框且确实完成内存绘制的样本。")]))
pages.append(page("90 代价与边界","对照相同小图模板在 CPU 和同步 OpenCL 路径上的搜索耗时，区分已知区域分类和整窗重找。",widths,[
 part("主测、复验和停止组分别核算",["批次","窗口","检测","宿主发送","面板接受","内存给框","未发回","临时校准","未归属"],"siiiiiiii",delivery,"没有框时也会发送状态。未发回包含超期、突变或结束时正在处理的帧。"),
 part("主动停止与观察边界  /  每种一窗",["场景 · 宽度","检测帧","发送","接受","给框","已画框","空白","空白误报","结果"],"siiiiiiis",guards,"主动停止和删除视图均在第 4 条反馈后触发。两种情况均无新增位置。"),
 part("相同图像的粗候选搜索  /  首次请求、P50、P95 和最大值均为毫秒",["路径","源帧","热测次数","首次","热 P50","热 P95","最大","入选候选","相对 CPU"],"siicccccc",backends,"OpenCL 每个模板均同步回读。60 帧中 59 帧的粗候选中心集合相同；不代表最终定位、全流程速度或屏幕实显。"),
 part("已知裁剪区分类  /  替身行统计正确拒绝数，其他行统计正确分类数",["类别","样本","亮度正确","线性正确","差值","亮度比例","线性比例","亮度错误","线性错误"],"siiiippii",features,"使用离线绘制范围校正角度，学习方法只作独立诊断。不能把分类得分充当实时重找率。")]))
assert len(pages)==81 and all(len(s["rows"]) for p in pages for s in p["sections"])
out=base/"tables.json"
if out.exists():assert read("tables")==pages
else:
    with out.open("x",encoding="utf8") as f:json.dump(pages,f,indent=1,ensure_ascii=False,allow_nan=False)
assert read("tables")==pages
checks=read("confirmation");rows=[]
for w in checks["windows"]:
    i,seed,hits,total,competition,twin,wrong,replaced,why=w
    rows.append([cfg["scenes"][i]+" · "+str(seed),total,hits,hits/total,competition,twin,replaced,wrong,{"end":"时限结束","cancelled":"已停止","ruleChanged":"示范已删","timeout":"重找超期"}[why]])
pages[-1]["sections"].append(part("修订后的 11 窗  /  先核对位置竞争，跳帧重置待确认和连续校准，单列新结果",["场景 · 种子","可评","正确","覆盖率","竞争帧","竞争给框","替换帧","误续","结果"],"siipiiiis",rows,"独立对照，不回填主测。判断时序与原 2,025 条反馈重放一致；同貌替换依然无法辨别。"))
out=base/"full-tables.json"
if out.exists():assert read("full-tables")==pages
else:
    with out.open("x",encoding="utf8") as f:json.dump(pages,f,indent=1,ensure_ascii=False,allow_nan=False)
print([sum(len(s["rows"]) for s in p["sections"]) for p in pages[-3:]])
