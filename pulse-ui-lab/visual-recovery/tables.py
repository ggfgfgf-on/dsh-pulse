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
from score import measures,details,aggregate
pages=load("../visual-exemplar/tables");assert len(pages)==57
cfg=load("plan");summary=load("summary");groups=load("results");check=load("check-results");main=groups["first"]+groups["second"]
labels=dict(zip(cfg["methods"],cfg["labels"],strict=True));res=["540p","1440p","2160p"]
widths=[30,13,13,13,13,13,13,15,15]
overall=[];durations=[];by_size=[];source=[];timing=[];cost=[];neg=[];shape=[];verify=[];additional=[];transition=[]
for m,label in labels.items():
    q=summary["methods"][m];t=q["total"];windows=[r for r in main if r["method"]==m]
    overall.append([label,t["n"],t["timely"],t["confirmed"],t["confirmed"]/t["n"],q["short"]["confirmed"],q["longer"]["confirmed"],q["unexpected"],q["unknown"]])
    for d,v in zip(cfg["spans"],q["bins"],strict=True):
        durations.append([str(d)+" ms · "+label,v["n"],v["notified"],v["timely"],v["late"],v["miss"],v["confirmed"],v["confirmed"]/v["n"],v["delay"][0] if v["notified"] else "—"])
    for i,title in enumerate(res):
        a=summary["sizes"][i][m];v=a["total"]
        by_size.append([title+" · "+label,v["n"],v["notified"],v["timely"],v["late"],v["miss"],v["confirmed"],v["confirmed"]/v["n"],v["delay"][0]])
    source.append([label,q["notifications"],t["notified"],q["unexpected"],q["unknown"],q["accepted"],t["confirmed"],q["bad"],q["rejected"]])
    timing.append([label,*t["wait"][:2],*t["delay"][:2],t["receive"][0],t["markedMs"][0],*t["receiptMs"][:2]])
    cost.append([label,q["frames"],statistics.median(r["processing"][0] for r in windows),q["cpu"],q["memory"][0],q["color"],q["edge"],q["interrupted"],q["recovered"]])
    assert t["early"]==q["duplicate"]==q["foreign"]==0
for i,title in enumerate(cfg["negatives"]):
    vals=[summary["methods"][m]["negatives"][i] for m in labels]
    rows=[n for r in main for n in r["negative"] if r["method"]=="recover" and n["mode"]==2+i]
    neg.append([title,len(rows),*vals,vals[0]-vals[3],sum(n["frames"] for n in rows),sum(n["veto"] for n in rows)])
inputs=load("samples")["all"];methods=["plain","color","edge","both"]
for i,label in enumerate(["原样","左右镜像","上下翻转","旋转 90°","局部遮挡","3 px 细线遮挡","统一变暗","低反差","反色","小幅噪声","仅换色调","换成其他图案"]):
    g=[t for t in inputs if t["style"]==i and t["shift"]==0]
    counts=[sum(v["state"]=="present" and v["evidence"]==k for v in g) for k in methods]
    shape.append([label,8,*counts,counts[0]-counts[3],*[sum(v["evidence"]=="both" and v["state"]==s for v in g) for s in ("ambiguous","absent")]])
for r in check:
    title={0:"常规目标",1:"停止",2:"停用",3:"删除参照",4:"首帧缺参照",5:"宽高比变化",10:labels[r["method"]]}[r["variant"]]
    reason={"sampleGeometry":"比例不符","sampleReference":"缺少参照","cancelled":"已撤销","ruleChanged":"已失效","end":"结束"}.get(r["reason"],r["reason"])
    count=sum(e["confirmed"] for e in r["details"])
    if r["variant"]==10:
        v=measures(r["details"])
        transition.append([res[r["size"]]+" · "+title,v["n"],v["notified"],v["timely"],count,v["miss"],r["recovered"],r["unexpected"],r["unknown"]])
    else:additional.append([res[r["size"]]+" · "+title,r["frames"],r["notifications"],r["accepted"],count,r.get("unexpected",0),r["unknown"],r["notifications"]-count,reason])
for n in (7,11,18,38):
    for method in ("review","recover"):
        rows=[e for r in check if r["variant"]==10 and r["method"]==method for e in r["details"] if e["prelude"]==n];v=measures(rows)
        verify.append([str(n)+" ms · "+labels[method],v["n"],sum(e["unclear"]==0 for e in rows),sum(e["unclear"]==1 for e in rows),sum(e["unclear"]>1 for e in rows),v["notified"],v["confirmed"],v["confirmed"]/v["n"],statistics.median(e["partialMs"] for e in rows)])
counterfactual=[[labels[t["method"]],96,t["hits"],96-t["hits"],t["recovered"],48,t["noise"],t["unknown"],t["hits"]/96] for t in load("timing")["replay"]]
head=["曝光 / 规则","目标","可归属","及时","晚到","无对应","完整确认","确认率","通知 P50"]
pages.append(page("67 复查与代价","两批 24 窗，三种尺寸。四路都核对两个参照，比较细节筛选、跨帧等待和疑似恢复的代价。",widths,[
 part("有效目标与干扰  /  各路 96 个目标；短时和长时各 48 个；另有 48 次干扰",["规则","目标","及时","完整确认","确认率","短时确认","长时确认","干扰通知","未归属"],"siiipiiii",overall,"计划 16 和 33 ms 归为短时，66 和 100 ms 为长时。复查与恢复都要求两个清晰来源帧至少相隔 4 ms。"),
 part("按时长核对  /  通知中位数计入能归属原目标的通知，单位毫秒",head,"siiiiiipd",durations,"按实际提交时间判及时。无对应是目标数减可归属通知；晚到仍有对应通知，不算及时。"),
 part("按分辨率核对  /  同一份示范，各尺寸轮换四路策略",["尺寸 / 规则",*head[1:]],"siiiiiipd",by_size,"时间起点为应用提交图案。主测不故意插入残缺首帧，恢复价值另在第 69 页评估。")]))
pages.append(page("68 细节和干扰","比较颜色、边缘、参照与时序。独立应用发回接受或拒绝，再核对后续图像。",widths,[
 part("干扰通知  /  每种干扰每路各六次，末两列为复查＋恢复组帧数",["干扰","每路次数","轮廓","颜色＋边缘","复查","复查＋恢复","减少次数","可核帧数","参照异常帧"],"siiiiiiii",neg,"减少次数为轮廓减复查＋恢复。延后失效和短暂伪目标由测试应用主动绘制，未把首次出现认作有效状态。"),
 part("来源与回执  /  不用被应用接受来补齐无法核实的来源",["规则","通知","有效目标","干扰通知","未归属","应用标记","回读确认","坏码帧","应用拒绝"],"siiiiiiii",source,"通知、应用写入和回读是三种证据。标记可晚于请求，完整确认必须核对发出通知时的原始目标。"),
 part("耗时  /  相对提交时刻，毫秒",["规则","取帧 P50","取帧 P95","通知 P50","通知 P95","接收 P50","标记 P50","回读 P50","回读 P95"],"sdddddddd",timing,"按能核实到该阶段的事件取分位数，不可相加。各路均显式请求 4 ms 最小间隔。"),
 part("成本与拒绝  /  面板 CPU 合计毫秒，私有内存中位 MiB，处理为每帧毫秒",["规则","帧数","处理 P50","CPU 合计","内存 P50","色差拒绝帧","边缘拒绝帧","复查中断","疑似恢复"],"sidcciiii",cost,"同一帧可以两项均不符。处理含测试组包，成本不含自绘应用、GPU 和其他进程。"),
 part("原生合成对照  /  每类 8 种图案，列出判为匹配的数量；最后两列对应颜色＋边缘",["变化","图案数","轮廓","仅颜色","仅边缘","颜色＋边缘","减少数量","不确定","未匹配"],"siiiiiiii",shape,"原位 12 种输入与另外 12 个对角位移，共 768 组。对称图案翻转后可能相同，表中记录匹配，不等同于误报。")]))
pages.append(page("69 疑似恢复","残缺图案后接清晰目标，清晰阶段计划 100 ms。先记录两路实窗，再在相同的输入序列上重放。",widths,[
 part("额外实窗  /  每种策略 3 窗、48 个有效目标，均从重新学习的示范开始",["尺寸 / 规则","目标","可归属","及时","回读确认","无对应","恢复触发","干扰通知","未归属"],"siiiiiiii",transition,"恢复触发是规则计数。只允许一帧疑似，后续两帧必须清晰，两次实窗不能假定取到相同画面。"),
 part("按残缺阶段计划时长  /  末列为实际残缺时长的中位数，单位毫秒",["时长 / 规则","目标","未见疑似","一帧疑似","多帧疑似","通知","回读确认","确认率","实长 P50"],"siiiiiipd",verify,"疑似只统计能核实为残缺阶段的帧，计划出现并不意味着实际采到。多帧疑似不会进入单次恢复。"),
 part("同一批残缺序列重放  /  每路均重放全部六窗，未重新运行应用",["策略","目标","目标触发","无对应","恢复触发","干扰次数","干扰通知","未归属","触发率"],"siiiiiiip",counterfactual,"本表只比较历史帧判断。重放结果不能视为按新策略重新收到应用回执。"),
 part("其他八窗复验  /  重新学习后的常规确认及中断边界",["场景","检查帧","通知","应用标记","完整确认","干扰通知","未归属","未确认","结果"],"siiiiiiis",additional,"停止、停用和删除均需核对已发消息，未回读的标记不计为完成。")]))
assert len(pages)==60
out=base/"tables.json"
if out.exists():assert load("tables")==pages
else:
    with out.open("x",encoding="utf8") as f:json.dump(pages,f,indent=1,ensure_ascii=False,allow_nan=False)
print([sum(len(s["rows"]) for s in p["sections"]) for p in pages[-3:]])
