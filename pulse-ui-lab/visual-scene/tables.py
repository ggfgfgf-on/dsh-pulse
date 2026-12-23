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
from score import read,pct,cfg,aggregate
pages=read("../appearance-bank/full-tables");assert len(pages)==81
plan=read("final-plan");paired=read("paired");audit=read("verification");device=read("compute")
sources={g:read(g+"-results") for g in ("final","extra","main","check","guard")}
names={"final":"终版","extra":"终版边界","main":"初测","check":"变化复验","guard":"早期边界"}
widths=[28,14,14,14,14,14,14,15,15]
overall=[];scene=[];problems=[];measure=[];contrasts=[];faults=[];timing=[];other=[];margin=[];clock=[];backends=[];texture=[];cases=[]
for group,runs in sources.items():
    tag=names[group];batch=aggregate(runs);v=batch["counts"][2]
    measure.append([tag,batch["windows"],batch["frames"],batch["feedback"],batch["accepted"],batch["rendered"],batch["readouts"],batch["updates"],batch["invalid"]])
    clock.append([tag,*batch["delay"][:2],batch["accept"][0],*batch["render"][:2],batch["cpu"],batch["memory"][0],batch["feedback"]/batch["frames"]])
    if group in ("main","check","final"):
        texture.append([tag,v["covered"],v["partialHints"],v["partialHints"]/v["covered"],v["falseHints"],v["partialBoxes"],v["absent"],v["phantom"],v["multiBoxes"]])
    if group=="final":
        for m,label in enumerate(cfg["names"]):
            q=batch["counts"][m];overall.append([label,q["eligible"],q["correct"],q["correct"]/q["eligible"],q["missed"],q["wrong"]+q["wrongView"],q["duplicated"],q["unsupported"],q["inherited"]])
        for code,title in enumerate(cfg["scenes"][:7]):
            q=aggregate([r for r in runs if r["index"]==code]);s=q["counts"][2]
            scene.append([title,s["eligible"],s["correct"],s["correct"]/s["eligible"],s["missed"],s["partialHints"],s["multi"],s["shared"],s["inherited"]])
            cases.append([title,s["relationOps"],s["relationCorrect"],s["relationMissing"],s["relationWrong"],s["unsupported"],s["inheritedRelations"],q["updates"],s["relationCorrect"]/s["relationOps"] if s["relationOps"] else "—"])
        for run in sorted(runs,key=lambda v:(v["index"],v["size"])):
            s=run["counts"][2];idx=run["index"];label=cfg["scenes"][idx]+" · "+str(cfg["sizes"][run["size"]][0])
            timing.append([label,run["feedback"],s["eligible"],s["correct"],s["missed"],s["relationCorrect"],s["relationOps"],run["counts"][0]["duplicated"],s["duplicated"]])
            if idx in (2,5):margin.append([label,s["covered"],s["partialHints"],s["absent"],s["phantom"],s["correct"],s["missed"],run["recovery"],run["seed"]])
    if group=="extra":
        for r in sorted(runs,key=lambda e:e["index"]):
            s=r["counts"][2];ending={"end":"时限结束","scene":"场景终止","ruleChanged":"依赖删除","cancelled":"用户停止"}[r["reason"]]
            other.append([cfg["scenes"][r["index"]],r["feedback"],s["eligible"],s["correct"],s["relationOps"],s["relationCorrect"],s["relationWrong"],r["updates"],ending])
    problems.append([tag,v["relationOps"],v["relationCorrect"],v["relationMissing"],v["relationWrong"],v["unsupported"],v["inheritedRelations"],batch["updates"],v["relationCorrect"]/v["relationOps"]])
metric={"correct":"正确位置","missed":"未报位置","duplicated":"重复占用","unsupported":"无依据关系","relationCorrect":"正确关系","partialHints":"局部线索","inherited":"误续替身"}
for t in paired["pairs"]:
    contrasts.append([("分配减独立" if t["a"]==0 else "局部减分配")+" · "+metric[t["key"]],t["before"],t["after"],t["delta"],t["low"],t["high"],t["up"],t["down"],21-t["up"]-t["down"]])
for t in device["rows"]:
    backend={"cpu":"CPU","sync":"逐模板同步","batch":"合批回读"}[t["mode"]]
    backends.append([str(t["views"])+" 视图 · "+backend,t["templates"],t["runs"],t["first"],*t["warm"],t["agree"],t["frames"]])
for q in audit["faults"]:
    item=next(v for v in sources[q["group"]] if v["seed"]==q["seed"] and v["index"]==q["index"]);frame=next(f for f in item["rows"] if f["n"]==q["n"])
    a,b=q["actual"],q["expected"];kind=next(k for k in a if a[k]!=b[k]);values={"above":"上方","below":"下方","aligned":"对齐",True:"靠近",False:"不靠近","left":"左方","right":"右方"}
    faults.append([names[q["group"]]+" · "+cfg["scenes"][q["index"]],q["seed"],q["n"],a["a"],a["b"],values[b[kind]],values[a[kind]],frame["ms"],frame["delay"]])
pages.append(page("91 多对象分配","按名称分组；同一对象的外观用逗号相连。一次机会是一个对象在一张画面里的观测。不可辨别的争用、遮挡和替身单列。",widths,[
 part("终版主测  /  同一组画面，分别比较单独搜索、冲突撤框和局部线索",["路径","可评机会","正确位置","覆盖率","未报","错误位置","重复占用","无依据关系","误续替身"],"siipiiiii",overall,"重复占用按同一帧的一对目标计。无依据关系不包含同貌替换后继承的关系。前两条为离线对照，完整路径为实时。"),
 part("按场景  /  各三个独立窗口，每个对象每帧单独计数",["场景","可评","正确","覆盖率","未报","仅见局部","两处候选","争用机会","替身误续"],"siipiiiii",scene,"争用机会包括两个高度相似对象无法独立区分的时段；没有把第三个对象纳入争用。局部线索没有可用坐标。"),
 part("局部遮挡验证  /  早期 3×3 与终版 4×4 分块分开列示",["批次","局部遮挡","检出线索","线索率","误报线索","遮挡给框","完全消失","缺席给框","双处给框"],"siipiiiii",texture,"一次遮挡持续多帧。初测变化复验未能检出局部线索，终版换种子并分别从右、左、下遮挡。"),
 part("整窗配对差  /  21 个终版窗口重采样 5000 次，下上界为 95% 描述区间",["差值项目","之前","之后","差值","下界","上界","增加窗","减少窗","相同窗"],"siiiddiii",contrasts,"只有三个窗口直接涉及同位争用。区间覆盖零时不能推断普遍收益。")]))
header=["批次或场景","可评对象对","关系正确","未给关系","关系误判","无依据","替身关系","外观转换","关系覆盖"]
pages.append(page("92 场景关系","只有两个目标都在同一张画面里重新核实时才给关系。位置、状态、左右、上下、接近和包含全部正确才算该对正确。",widths,[
 part("终版按场景核对  /  先计原对象证据，再单列同貌替身关系",header,"siiiiiiip",cases,"两个目标争同一处时没有可评关系。替身关系指向已被更换的原对象，不能据其几何相符断定身份。"),
 part("各批次单独核算  /  以同一反馈帧内可辨别的原对象对为分母",header,"siiiiiiip",problems,"方向按中心差 35‰ 判断，靠近按边界距离 130‰ 判断。包含由外接矩形判断。"),
 part("全部关系误判  /  同一张图的真实与实测阈值分类",["场景","种子","帧号","对象甲","对象乙","画布真值","实测结论","相对 ms","反馈 ms"],"siiiisscc",faults,"画布位置是离线真值，不传给算法。误判另列，不能通过删除临界帧提高成绩。"),
 part("终版每窗  /  两条竞争路径对照，末列为完整路径的重复占用数",["任务 · 宽度","反馈","可评位置","正确位置","未报","正确关系","可评关系","独立重复","终版重复"],"siiiiiiii",timing,"窗口按帧独立配对。五个预试不进入本表。")]))
pages.append(page("93 状态与代价","单独核对现场反馈、局部线索、恢复时间、停止与计算后端。绘制只核实内存叠框函数已完成。",widths,[
 part("每批输入与原生回执  /  反馈可以不含任何位置",["批次","窗口","检测帧","反馈帧","原生接受","内存绘制","状态查询","外观转换","帧号无效"],"siiiiiiii",measure,"时间起点为采集，终点为对应的发送或画笔回执。帧被替代时撤掉旧位置和旧关系。"),
 part("主测遮挡与恢复  /  从采到的首个完整重现画面提交算至发出正确位置，单位毫秒",["场景 · 宽度","遮挡","局部线索","完全消失","缺席给框","正确位置","未报位置","恢复 ms","种子"],"siiiiiici",margin,"局部线索只保留外观证据。重现要再次匹配，未报期间不返回旧位置。"),
 part("终版边界  /  主动停止或删除示范后不再新增反馈",["场景","反馈帧","可评位置","位置正确","可评关系","关系正确","误判","状态转换","结果"],"siiiiiiis",other,"四对象最多同时六对关系。异位重现不计连续外观变化，过期对象不拖累其他目标。"),
 part("反馈时延与资源  /  全部反馈计时，CPU 为原生面板进程累计，不含宿主与识别进程",["批次","发出 P50","发出 P95","接受 P50","绘制 P50","绘制 P95","CPU ms","增量 MiB","反馈率"],"scccccccp",clock,"反馈率为发出反馈帧数除以检测帧数，不能代替定位覆盖率。"),
 part("相同小图的粗搜索峰值  /  时间为毫秒，先准备模板，再比较同步和合批得分回读",["路径","模板数","热测次数","第一次","热 P50","热 P95","最大","同峰值帧","总帧"],"siiccccii",backends,"合批把各得分图拼接后一次回读。候选峰值可能因数值精度出现差别，不代表整条路径已等价。")]))
assert len(pages)==84 and all(len(s["rows"]) for p in pages for s in p["sections"])
path=base/"tables.json"
if path.exists():assert read("tables")==pages
else:
    with path.open("x",encoding="utf8") as f:json.dump(pages,f,indent=1,ensure_ascii=False,allow_nan=False)
print([sum(len(s["rows"]) for s in p["sections"]) for p in pages[-3:]])
