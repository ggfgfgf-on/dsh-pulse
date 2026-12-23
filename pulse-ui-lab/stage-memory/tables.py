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
pages=load("../context-policy/tables");assert len(pages)==69
full=load("full-timing")
cfg=load("plan");summary=load("summary");results=load("results");checks=load("check-results")+load("final-results");paired=load("paired")["comparisons"];timing=load("timing");old=load("audit36")
labels=cfg["labels"];groups=cfg["phases"];main=[r for k in groups for r in results[k]];assert len(main)==36
widths=[30,14,14,14,14,14,14,14,15]
compare=[];by=[];arms=[];pre=[];noise=[];sources=[];timings=[];cost=[];extra=[];sweep=[];boundary=[];history=[]
for g,name in groups.items():
    pair=paired[g];a=pair["before"];b=pair["after"];n=sum(t[0] for t in a);k=sum(t[0] for t in b)
    compare.append([name,n,k,k-n,(k-n)/48,pair["low"]/100,pair["high"]/100,sum(t[2] for t in b)-sum(t[2] for t in a),"满足" if pair["passed"] else "不满足"])
    for m,title in labels.items():
        q=summary["batches"][g][m];t=q["total"];assert t["n"]==48
        by.append([name+" · "+title,48,t["confirmed"],t["confirmed"]/48,q["terminal"][0]["confirmed"],q["terminal"][1]["confirmed"],q["hiddenHits"],q["unexpected"],q["unknown"]])
    for size in range(3):
        rows=[next(r for r in results[g] if r["method"]==m and r["size"]==size) for m in labels]
        pre.append([name+" · "+["540p","1440p","2160p"][size],16,*[sum(e["confirmed"] for e in r["details"]) for r in rows],rows[-1]["resumed"],rows[-1]["hiddenHits"],rows[-1]["unexpected"]])
for m,title in labels.items():
    q=summary["methods"][m];t=q["total"];g=[r for r in main if r["method"]==m];assert not (q["duplicate"] or t["early"] or q["foreign"])
    arms.append([title,144,t["confirmed"],t["confirmed"]/144,144-t["confirmed"],q["unexpected"],q["negatives"][-1],q["unknown"],q["preTriggers"]])
    sources.append([title,q["notifications"],t["notified"],q["unexpected"],q["unknown"],t["timely"],q["accepted"],t["confirmed"],q["rejected"]])
    timings.append([title,*[v if v is not None else "—" for v in [*t["wait"][:2],*t["delay"][:2],t["receive"][0],t["markedMs"][0],*t["receiptMs"][:2]]]])
    cost.append([title,q["frames"],statistics.median(r["processing"][0] for r in g),q["cpu"],q["memory"][0],q["skipped"],q["order"],q["expired"],q["hiddenHits"]])
for i,title in enumerate(cfg["negatives"]):
    values=[summary["methods"][m]["negatives"][i] for m in labels]
    rows=[n for r in main for n in r["negative"] if r["method"]=="memory" and n["mode"]==i+2]
    noise.append([title,len(rows),*values,sum(n["veto"] for n in rows),sum(n["reply"]=="rejected" for n in rows),sum(n["fired"] for n in rows)/len(rows)])
for t in timing["summary"]:
    sweep.append([groups[t["group"]],t["withinMs"],t["hideMs"],48,t["targets"],t["noise"],t["unknown"],t["resumed"],t["hiddenHits"]])
for variant,title in [(10,"只见终态"),(11,"复验双终态"),(12,"空白后越级"),(13,"修正后短遮挡")]:
    for m in (["memory"] if variant==12 else ["variants","memory"] if variant==13 else ["legacy","memory"]):
        g=[r for r in checks if r["method"]==m and r["variant"]==variant];assert len(g)==3
        q=aggregate(g);t=q["total"];extra.append([title+" · "+labels[m],t["n"],t["confirmed"],t["confirmed"]/t["n"],t["miss"],t["late"],q["unexpected"],q["unknown"],q["preTriggers"]])
for v,title in [(10,"双核 · 只见终态"),(11,"双核 · 双终态"),(13,"双核 · 短遮挡")]:
    q=aggregate([r for r in load("strong-results") if r["variant"]==v]);t=q["total"]
    extra.append([title,t["n"],t["confirmed"],t["confirmed"]/t["n"],t["miss"],t["late"],q["unexpected"],q["unknown"],q["preTriggers"]])
strict=[]
for group,v,title in [("first",0,"主测 · 长前奏"),("second",0,"主测 · 双终态"),("covered",0,"主测 · 遮挡"),("check",10,"复验 · 只见终态"),("check",11,"复验 · 双终态"),("check",12,"复验 · 过长空白"),("final",13,"位置修正 · 遮挡")]:
    group_rows=[t for t in full["windows"] if t["method"]=="memory" and t["group"]==group and t["variant"]==v];assert len(group_rows)==3
    def number(idx,key):return sum(len(t["cases"][idx][key]) for t in group_rows)
    a,b=number(3,"hits"),number(4,"hits");f,g=number(3,"noise"),number(4,"noise");strict.append([title,48,a,b,b-a,f,g,g-f,number(4,"unknown")])
for v,label in [(1,"用户停止"),(2,"停用版本"),(3,"删除前奏"),(4,"缺参照"),(5,"窗口比例不符")]:
    rs=[r for r in results["guard"]+checks if r["variant"]==v];assert len(rs)==2
    boundary.append([label,len(rs),*[sum(r[key] for r in rs) for key in ("frames","notifications","accepted","unknown","refused")],sum(e["confirmed"] for r in rs for e in r["details"]),"停止" if v<4 else "拒绝"])
for k,name in [("single","未等到第二张清晰帧"),("gap","已知跳帧"),("unattributed","附近有来源不明触发")]:
    rows=[t for t in old["misses"] if t["type"]==k];history.append([name,len(rows),*[sum(t["span"]==n for t in rows) for n in cfg["spans"]],*[sum(t["size"]==i for t in rows) for i in range(3)]])
pages.append(page("79 阶段记忆","每个任务必须从第一前奏按序完成，最多三张前奏与三种终态。仅比较同类任务；完整规则使用 170 ms 期限、48 ms 空白上限。",widths,[
 part("逐项对照  /  首批加顺序，次批加备选终态，第三批加短遮挡；每行每路 48 个目标",["场景","改前确认","改后确认","净增加","确认率差","区间下界","区间上界","干扰增减","预设条件"],"siiipppis",compare,"须三个尺寸均严格改善、配对区间下界为正且除同貌替换外干扰不增加。同貌替换仍计入干扰增减。仅三个尺寸，不作跨设备外推。"),
 part("分批实测  /  每行 3 窗，共 48 个有效目标和 24 次干扰；主和备选为已回读数",["场景 / 规则","目标","完整确认","确认率","主终态","备选","恢复触发","干扰通知","未归属"],"siipiiiii",by,"恢复触发是路径计数，不另加到确认数。第一批只有主终态；之后两批各半。"),
 part("按输出尺寸  /  每种规则每行 16 个目标。右三列仅指完整阶段规则",["场景 / 尺寸","目标","上版 16","顺序","双终态","短遮挡","恢复候选","恢复触发","干扰通知"],"siiiiiiii",pre,"只有恢复到同一前奏，才允许继续。开头缺失、跳帧或换序均可中断。"),
 part("合计  /  三批共 144 个目标和 72 次干扰，逐路独立开窗",["规则","目标","完整确认","确认率","未确认","干扰通知","其中同貌","未归属","前奏触发"],"siipiiiii",arms,"同位同貌的替换不能用这三处外观区分。显示不同形状的替换另测。上版不要求按序，不能直接比较普通提醒的适用面。")]))
pages.append(page("80 阶段与干扰","每路每种干扰出现九次。终态清晰也可能是另一业务对象；仅统计测试程序的独立标记与回读。",widths,[
 part("八类反例  /  分列四路实际通知数。最后三列为完整规则",["干扰","每路次数","上版","顺序","双终态","短遮挡","参照异常帧","应用拒绝","误报率"],"siiiiiiip",noise,"包含同位同貌的业务替换。此时即便应用拒绝，通知仍计误报。"),
 part("通知核对  /  原始目标、应用标记、后续像素共同成立才算完整确认",["策略","通知","目标通知","干扰通知","未归属","及时通知","应用标记","像素确认","应用拒绝"],"siiiiiiii",sources,"无有效原始来源，不能用回执补记成功。"),
 part("阶段时延  /  从终态完成绘制开始，单位毫秒，分位数不可相加",["策略","取帧 P50","取帧 P95","通知 P50","通知 P95","收到 P50","标记 P50","回读 P50","回读 P95"],"sdddddddd",timings,"仅统计到达相应阶段的记录，不含前奏时长。上版的时延仅来自有通知的子集。"),
 part("每路 9 窗实际成本  /  面板进程 CPU 累计毫秒，私有内存 MiB 中位数",["策略","帧数","处理 P50","CPU 合计","内存 P50","跳帧","顺序拒绝","期限拒绝","恢复触发"],"sidcciiii",cost,"CPU 不含应用自身绘图和 GPU。阶段拒绝为规则计数，含干扰事件。"),
 part("上版无通知复查  /  只核实已有的 38 个清晰目标，不用新示范补造过去的判断",["类型","目标数","16 ms","33 ms","66 ms","100 ms","540p","1440p","2160p"],"siiiiiiii",history,"来源不明是时间邻近的线索，不代表两者一定对应。旧记录不能推断新阶段规则的真实回执。")]))
pages.append(page("81 遮挡与边界","同帧回放比较两个时限与是否允许一段空白。独立复验 20 窗、修正位置 6 窗、首段双核 9 窗，结果不回填主测。",widths,[
 part("固定完整规则取得的原生序列  /  每组 48 个有效目标，另有 24 次干扰",["负载","期限 ms","空白 ms","目标","目标触发","干扰触发","未归属","恢复候选","恢复触发"],"siiiiiiii",sweep,"重放只改变主机的期限与空白逻辑，不能重新识别像素或生成新的应用回执。"),
 part("独立实窗  /  只给终态、完整复验和 70 ms 空白后直接给终态",["对照","目标","确认","确认率","无对应","晚到","干扰通知","未归属","前奏触发"],"siipiiiii",extra,"必须看到前奏的任务不能替代只关心终态的短提示。每行三窗、24 次干扰。另列位置修正、首段双核的独立新种子。"),
 part("同帧加严开头  /  仅完整规则输入，每行 48 个目标与 24 次干扰。双核表示第一前奏也需两帧",["场景","目标","单核触发","双核触发","目标增减","单核干扰","双核干扰","干扰增减","双核未归属"],"siiiiiiii",strict,"同一来源只改变第一前奏所需清晰帧数。均为离线触发，不能代替独立应用回读。"),
 part("两轮授权边界  /  取消前已发出的消息可能稍后处理",["检查","窗口","帧数","通知","标记","未归属","拒绝启动","完整确认","状态"],"siiiiiiis",boundary,"停止后不新增通知。删除前奏会使引用旧编号的规则失效。")]))
assert len(pages)==72
out=base/"full-tables.json"
if out.exists():assert load("full-tables")==pages
else:
    with out.open("x",encoding="utf8") as f:json.dump(pages,f,indent=1,ensure_ascii=False,allow_nan=False)
print([sum(len(s["rows"]) for s in p["sections"]) for p in pages[-3:]])
