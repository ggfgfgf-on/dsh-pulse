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
pages=load("../adaptive-review/tables");assert len(pages)==63
cfg=load("plan");choices=load("choices");fit=load("history");report=load("summary");paired=load("paired")["profiles"]
groups=load("results");check=load("check-results");main=groups["first"]+groups["second"]
labels={**cfg["anchorLabels"],"speed":"推荐 16 ms"};res=["540p","1440p","2160p"]
assert list(labels)==list(choices["strategies"])
widths=[29,15,14,14,14,14,14,14,15]
learn=[];folds=[];allocation=[];comparison=[];components=[];arms=[];durations=[];batches=[];source=[];stress=[];controls=[];times=[];cost=[]
for profile,w in cfg["profiles"].items():
    row=fit["profiles"][profile];task=paired[profile];who=task["arm"];best=task["bestFixed"];risk=task["risks"];q=risk[who];fixed=risk[best];a=row["config"];name=w["name"]
    learn.append([name,a["budgetMs"],a["withinMs"],a["maxUncertain"],row["trainCost"],q["total"],fixed["total"],q["total"]-fixed["total"],"达标" if task["passed"] else "未达标"])
    for fold in row["folds"]:
        h=fold["held"];v=fold["config"]
        folds.append([name+" · 留出 "+res[fold["size"]],v["budgetMs"],v["withinMs"],v["maxUncertain"],h["miss"],h["bad"],fold["trainCost"],fold["heldCost"],row["cvCost"]])
    for m,title in labels.items():
        v=risk[m];allocation.append([name+" · "+title,"推荐" if m==who else "对照" if m in cfg["anchors"] else "另一路",*v["parts"],v["first"],sum(v["parts"]),v["second"],v["wins"]])
    for m in cfg["anchors"]:
        v=risk[m];comparison.append([name+" · "+labels[m],labels[who],q["total"],v["total"],v["wins"],q["total"]-v["total"],v["low"],v["high"],"最佳固定" if best==m else "固定"])
    components.append([name,*q["parts"],sum(q["parts"]),row["trainCost"],row["cvCost"],w["miss"],w["false"]])
for k,title in labels.items():
    q=report["methods"][k];a=q["total"];g=[r for r in main if r["method"]==k]
    assert a["early"]==q["duplicate"]==q["foreign"]==0
    arms.append([title,a["n"],a["confirmed"],a["confirmed"]/a["n"],q["bins"][0]["confirmed"],a["confirmed"]-q["bins"][0]["confirmed"],q["unexpected"],q["unknown"],a["delay"][0]])
    def detail(label,data):return [label,data["n"],data["notified"],data["timely"],data["late"],data["miss"],data["confirmed"],data["confirmed"]/data["n"],data["receiptMs"][0] if data["confirmed"] else "—"]
    for ms,b in zip(cfg["spans"],q["bins"],strict=True):durations.append(detail(str(ms)+" ms · "+title,b))
    for key,n in (("first","常规"),("second","混合")):batches.append(detail(n+" · "+title,report["batches"][key][k]["total"]))
    source.append([title,q["notifications"],a["notified"],q["unexpected"],q["unknown"],q["accepted"],a["confirmed"],q["bad"],q["rejected"]])
    times.append([title,*a["wait"][:2],*a["delay"][:2],a["receive"][0],a["markedMs"][0],*a["receiptMs"][:2]])
    cost.append([title,q["frames"],statistics.median(r["processing"][0] for r in g),q["cpu"],q["memory"][0],q["single"] if k not in ("detail","review") else "—",q["reviewed"] if k not in ("detail","review") else "—",q["recovered"],q["skipped"]])
for variant,label in [(10,"常规前奏"),(11,"长前奏")]:
    for k in ("fast","speed","careful"):
        rows=[r for r in check if r["method"]==k and r["variant"]==variant];assert len(rows)==3
        q=aggregate(rows);t=q["total"];stress.append([label+" · "+labels[k],t["n"],t["confirmed"],t["confirmed"]/t["n"],q["multi"],q["limit"],q["unexpected"],q["unknown"],t["receiptMs"][0] if t["confirmed"] else "—"])
for r in check:
    if r["variant"] not in range(1,6):continue
    label={1:"停止",2:"规则停用",3:"删除参照",4:"首帧缺参照",5:"窗口比例变化"}[r["variant"]]
    reason={"sampleGeometry":"比例不符","sampleReference":"缺少参照","cancelled":"已撤销","ruleChanged":"已失效","end":"结束"}.get(r["reason"],r["reason"])
    count=sum(e["confirmed"] for e in r["details"])
    controls.append([label,r["frames"],r["notifications"],r["accepted"],count,r.get("unexpected",0),r["unknown"],r["notifications"]-count,reason])
pages.append(page("73 学习与验证","先用历史数据选择参数，再以 30 个独立新窗口核实。每百计划事件加权代价越低越好。只在同一任务偏好内比较。",widths,[
 part("冻结建议  /  推荐减最佳固定策略，差值为负表示本轮平均代价较低",["任务偏好","预算 ms","期限 ms","疑似上限","拟合代价","新窗代价","最佳固定","差值","胜出条件"],"siiidddds",learn,"必须两批均优于全部固定对照且配对区间上界低于零。均衡与少扰均建议 22 ms，与固定 22 ms 共用实测。"),
 part("三折留出  /  每次排除一个尺寸的全部记录，另两种尺寸选参，最后一列为该偏好的三折平均",["偏好 / 留出尺寸","预算 ms","期限 ms","疑似帧","漏失","坏通知","折内拟合","留出代价","三折均值"],"siiiiiddd",folds,"每折 10 窗训练、5 窗留出。历史投递时刻按宿主收到帧后加 0.35 ms 估计，不能作为新应用确认。"),
 part("独立测试代价  /  组成项已按任务加权并折算至每百事件，最后一列为推荐相对该行的胜出窗口数",["任务 / 方式","关系","漏失项","干扰项","等待项","常规批","两批合计","混合批","胜出 / 6"],"ssddddddi",allocation,"代价 = 漏失项 + 干扰项 + 等待项。单次成功送达的等待按 40 ms 封顶；未归属同时保留对应漏失风险。"),
 part("六对窗口重采样  /  每个差值为推荐减指定固定对照，区间为 5,000 次配对重采样的 2.5% 与 97.5% 分位",["任务 / 对照","推荐","推荐代价","对照代价","胜出窗","差值","下界","上界","对照类型"],"ssddiddds",comparison,"比较共用的同参数实录，差值为 0。不能把共享实录当作第二次独立验证。")]))
header=["分组 / 方式","目标","可归属","及时","晚到","无对应","回读确认","确认率","回读 P50"]
pages.append(page("74 新窗回读","五个不同策略分别运行 6 窗。更换图案和所有种子，第二批还改变背景更新节奏、参照失效时间，并插入残缺阶段。",widths,[
 part("真实确认  /  各路 96 次有效目标、其中 24 个 16 ms，另有 48 次干扰",["策略","目标","完整确认","确认率","16 ms 确认","较长确认","干扰通知","未归属","通知 P50"],"siipiiiid",arms,"16 ms 是计划时长。按实际呈现区间核对通知和应用提交，只有后续像素编号一致才算完整确认。"),
 part("按计划时长  /  以可核实到的后续回读计算 P50，单位毫秒",header,"siiiiiipd",durations,"无对应 = 目标数减可归属目标通知。晚到仍有对应通知，但不算及时。"),
 part("分批对照  /  常规与混合批各有 3 个新种子",header,"siiiiiipd",batches,"相同计划独立绘制，不合并成相同画面。对照组和推荐组有相同的颜色、边缘和双参照条件。"),
 part("通知来源与回读  /  测试标记不输入生产决策",["策略","原通知","有效目标","干扰通知","未归属","应用标记","完整确认","坏码帧","应用拒绝"],"siiiiiiii",source,"原始通知包括目标、干扰和来源不明三类。不能以应用写下的标记补齐不完整的来源证据。")]))
pages.append(page("75 代价与边界","历史回放与新窗实际读回分列。过渡试验、停止与停用不并入训练或主测。",widths,[
 part("推荐方案  /  代价分解与历史估计；不同偏好的绝对值不可直接排名",["任务偏好","漏失项","干扰项","等待项","实际代价","拟合代价","留出代价","漏失权重","干扰权重"],"sddddddii",components,"成功时等待权重为少漏 0.6、均衡 0.5、少扰 0.25。训练候选用既有帧重放，资源成本另测。"),
 part("过渡复验  /  每策略每种前奏三个尺寸，按 48 个有效目标与 24 个干扰分别计数",["过渡 / 方式","目标","完整确认","确认率","连续恢复","超限次数","干扰通知","未归属","回读 P50"],"siipiiiid",stress,"常规前奏为 7–38 ms，长前奏为 50–88 ms。清晰阶段分别为 100 和 66 ms，不应直接推断等待上限的单独作用。"),
 part("失效边界  /  停止后不新增触发",["场景","帧数","通知","应用标记","完整确认","干扰通知","未归属","未确认","结果"],"siiiiiiis",controls,"已发出消息可能在撤销后完成标记。没有后续回读不计为完整确认。"),
 part("主测各阶段  /  从应用完成目标提交起计毫秒",["策略","取帧 P50","取帧 P95","通知 P50","通知 P95","接收 P50","标记 P50","回读 P50","回读 P95"],"sdddddddd",times,"各阶段分母不同，不相加分位数。观察软件实际接收时间用于代价计算。"),
 part("观察成本  /  CPU 为每路 6 个面板的累计毫秒，内存为私有 MiB 中位数",["策略","帧数","处理 P50","CPU 合计","内存 P50","单帧分流","复查分流","疑似恢复","跳帧"],"sidcciiii",cost,"前两路不参与自适应分流。恢复计入复查，CPU 未含用户应用绘图、GPU 和整机能耗。")]))
assert len(pages)==66
out=base/"tables.json"
if out.exists():assert load("tables")==pages
else:
    with out.open("x",encoding="utf8") as f:json.dump(pages,f,indent=1,ensure_ascii=False,allow_nan=False)
print([sum(len(s["rows"]) for s in p["sections"]) for p in pages[-3:]])
