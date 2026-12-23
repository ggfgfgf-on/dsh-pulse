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
pages=load("../visual-recovery/tables");assert len(pages)==60
cfg=load("plan");summary=load("summary");groups=load("results");check=load("check-results");main=groups["first"]+groups["second"]
labels=dict(zip(cfg["methods"],cfg["labels"],strict=True));res=["540p","1440p","2160p"]
widths=[30,13,13,13,13,13,13,15,15]
overall=[];durations=[];by_size=[];source=[];timing=[];cost=[];neg=[];shape=[];verify=[];additional=[];transition=[]
for m,label in labels.items():
    q=summary["methods"][m];t=q["total"];windows=[r for r in main if r["method"]==m]
    overall.append([label,t["n"],t["confirmed"],t["confirmed"]/t["n"],q["bins"][0]["confirmed"],t["confirmed"]-q["bins"][0]["confirmed"],q["unexpected"],q["unknown"],t["delay"][0]])
    for d,v in zip(cfg["spans"],q["bins"],strict=True):
        durations.append([str(d)+" ms · "+label,v["n"],v["notified"],v["timely"],v["late"],v["miss"],v["confirmed"],v["confirmed"]/v["n"],v["delay"][0] if v["notified"] else "—"])
    for i,title in enumerate(res):
        a=summary["sizes"][i][m];v=a["total"]
        by_size.append([title+" · "+label,v["n"],v["notified"],v["timely"],v["late"],v["miss"],v["confirmed"],v["confirmed"]/v["n"],v["delay"][0]])
    source.append([label,q["notifications"],t["notified"],q["unexpected"],q["unknown"],q["accepted"],t["confirmed"],q["bad"],q["rejected"]])
    timing.append([label,*t["wait"][:2],*t["delay"][:2],t["receive"][0],t["markedMs"][0],*t["receiptMs"][:2]])
    cost.append([label,q["frames"],statistics.median(r["processing"][0] for r in windows),q["cpu"],q["memory"][0],q["single"] if m in cfg["budgets"] else "—",q["reviewed"] if m in cfg["budgets"] else "—",q["interrupted"],q["skipped"]])
    assert t["early"]==q["duplicate"]==q["foreign"]==0
for i,title in enumerate(cfg["negatives"]):
    vals=[summary["methods"][m]["negatives"][i] for m in labels]
    rows=[n for r in main for n in r["negative"] if r["method"]=="fast" and n["mode"]==2+i]
    neg.append([title,len(rows),*vals,vals[0]-vals[3],sum(n["route"]=="direct" for n in rows),sum(n["fired"] and n["route"]!="direct" for n in rows)])
data=load("timing");sweep=[];limits=[];stress=[]
for t in data["sweep"]:
    sweep.append([str(t["budgetMs"])+" ms",192,t["valid"],192-t["valid"],t["short"],t["direct"],t["waited"],t["noise"],t["unknown"]])
for r in check:
    k=r["variant"];v=measures(r["details"]);label=res[r["size"]]+" · "+labels[r["method"]]
    if k in (10,11):
        (transition if k==10 else stress).append([label,v["n"],v["notified"],v["confirmed"],v["miss"],r["recovered"],r["multi"],r["limit"],r["unexpected"]])
    else:
        title={0:"常规目标",1:"停止",2:"停用",3:"删除参照",4:"首帧缺参照",5:"宽高比变化"}[k]
        reason={"sampleGeometry":"比例不符","sampleReference":"缺少参照","cancelled":"已撤销","ruleChanged":"已失效","end":"结束"}.get(r["reason"],r["reason"])
        count=sum(e["confirmed"] for e in r["details"])
        additional.append([res[r["size"]]+" · "+title,r["frames"],r["notifications"],r["accepted"],count,r.get("unexpected",0),r["unknown"],r["notifications"]-count,reason])
for n in (7,11,18,38):
    for method in ("review","fast"):
        rows=[e for r in check if r["variant"]==10 and r["method"]==method for e in r["details"] if e["prelude"]==n];v=measures(rows)
        verify.append([str(n)+" ms · "+labels[method],v["n"],sum(e["unclear"]==0 for e in rows),sum(e["unclear"]==1 for e in rows),sum(e["unclear"]>1 for e in rows),v["notified"],v["confirmed"],v["confirmed"]/v["n"],statistics.median(e["partialMs"] for e in rows)])
for t,old in zip(data["limits"],load("retro")["totals"],strict=True):
    limits.append([str(t["maxUncertain"])+" 帧",48,t["valid"],t["multi"],t["noise"],t["unknown"],96,old["hits"],old["other"]])
head=["曝光 / 规则","目标","可归属","及时","晚到","无对应","完整确认","确认率","通知 P50"]
pages.append(page("70 等待预算","四路均使用颜色、边缘和两处参照，区别在于是否等新帧。预算是对等候成本的偏好，不能保证实际通知时限。",widths,[
 part("真实应用回读  /  每路 96 个有效目标和 48 次干扰；16 ms 组 24 个，较长组 72 个",["规则","目标","完整确认","确认率","16 ms 确认","较长确认","干扰通知","未归属","通知 P50"],"siipiiiid",overall,"计划时长分组，按实际提交至消失区间判断及时。未归属不计成功。14、22 ms 两档使用同一决策逻辑。"),
 part("按时长  /  通知中位数只计可核实目标，毫秒",head,"siiiiiipd",durations,"有对应通知不代表目标仍在，应用标记需另经后续像素核实。无对应为目标数减有通知的目标数。"),
 part("按分辨率  /  同一示范，各路重新开窗",["尺寸 / 规则",*head[1:]],"siiiiiipd",by_size,"同种子对应同一绘制计划，不是相同的像素时间序列。两批与补测不能直接合并。")]))
pages.append(page("71 分流与干扰","同序列重放只统计规则触发。实际应用确认、延迟和 CPU 使用来自各自的独立运行。",widths,[
 part("干扰通知  /  每类每路六次，最右两列按 14 ms 的实际通知分流",["干扰类型","每路次数","立即提示","固定复查","14 ms","22 ms","立即减 22","14 单帧","14 复查"],"siiiiiiii",neg,"局部画面不变时不能排除远处的遮挡。单帧和复查列只统计能核实出处的干扰。"),
 part("触发来源  /  不以标记代替原图案证据",["规则","通知","有效目标","干扰通知","未归属","应用标记","回读确认","坏码帧","应用拒绝"],"siiiiiiii",source,"原通知分为目标、干扰及未归属。坏码按帧数计，应用标记与完整确认分列。"),
 part("时延  /  相对目标提交时刻，毫秒",["规则","取帧 P50","取帧 P95","通知 P50","通知 P95","收到 P50","标记 P50","回读 P50","回读 P95"],"sdddddddd",timing,"分母不同，不相加分位数。总表第 70 页另列未取得完整确认的样本。"),
 part("实际开销  /  CPU 为六窗累计毫秒，私有内存为 MiB；单帧、复查包括干扰与未归属通知",["规则","帧数","处理 P50","CPU 合计","内存 P50","自适应单帧","自适应复查","复查中断","跳帧"],"sidcciiii",cost,"处理包含原生匹配与测试组包。前两路不走自适应分流。CPU 不含独立应用绘制与 GPU。"),
 part("同一批源帧重放  /  两档自适应的 12 窗，192 个目标、其中 48 个为 16 ms，另有 96 次干扰",["软预算","目标","目标触发","无对应","短时触发","单帧提示","复查提示","干扰触发","未归属"],"siiiiiiii",sweep,"只改变预算，其余条件相同。重放结果可比较取舍，不能取代真实应用回读。")]))
head2=["尺寸 / 规则","目标","可归属","完整确认","无对应","恢复触发","连续恢复","超限次数","干扰通知"]
pages.append(page("72 连续恢复","有疑似时始终等待两帧清晰。第一个候选开始计时，不能通过连续疑似延长恢复期限。",widths,[
 part("常规过渡  /  残缺图案后显示约 100 ms 的清晰目标",head2,"siiiiiiii",transition,"固定复查最多容忍一次疑似，新版最多四次且要核实局部连续性。两组应用均为独立实测。"),
 part("按计划残缺时长  /  末列为实际过渡时长中位数，毫秒",["时长 / 规则","目标","未见疑似","一帧疑似","多帧疑似","可归属","回读确认","确认率","实长 P50"],"siiiiiipd",verify,"按可核实的残缺画面统计。时限从首个实际候选开始，无法保证捕获全部过渡帧。"),
 part("长过渡压力  /  计划残缺 50、62、75、88 ms，再接清晰图案",head2,"siiiiiiii",stress,"超过四帧或 72 ms 后不补发，需重新见到明确缺席。"),
 part("疑似上限回放  /  本轮采用 3 窗 48 次；第 33 版为 6 窗 96 次，缺少原生等级，仅估时序上限",["容忍疑似","本次目标","本次触发","连续恢复","本次干扰","未归属","上版目标","上版触发","上版干扰"],"siiiiiiii",limits,"上版将无明确拒绝的疑似都视为可连续且不走单帧。两组分母和信息不同，不相减。"),
 part("其余八窗  /  常规复验、几何与授权失效",["场景","检查帧","通知","应用标记","回读确认","干扰通知","未归属","未确认","结果"],"siiiiiiis",additional,"未确认 = 已发通知减完整确认，包含拒绝。撤销之前已经发出的消息可能在撤销后才完成标记。")]))
assert len(pages)==63
out=base/"tables.json"
if out.exists():assert load("tables")==pages
else:
    with out.open("x",encoding="utf8") as f:json.dump(pages,f,indent=1,ensure_ascii=False,allow_nan=False)
print([sum(len(s["rows"]) for s in p["sections"]) for p in pages[-3:]])
