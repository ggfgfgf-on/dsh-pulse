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
pages=load("../stage-memory/full-tables");assert len(pages)==72
cfg=load("plan");names=cfg["names"];groups=cfg["groups"];summary=load("verified-summary");data=load("verified-results");check=load("check-results");pairs=load("paired");traces=load("counterfactual");coverage=load("coverage")
widths=[30,14,14,14,14,14,15,15,15]
overview=[];batches=[];evidence=[];compare=[];control=[];noise=[];times=[];cost=[];reason=[];stops=[];stress=[];audit=[];moves=[]
for m,title in names.items():
    q=summary["methods"][m];t=q["total"];assert t["n"]==144 and not q["duplicate"] and not q["foreign"]
    overview.append([title,144,t["confirmed"],t["confirmed"]/144,144-t["confirmed"],q["eligible"]["confirmed"],q["missing"]["confirmed"],q["unexpected"],q["unknown"]])
    a=q["association"];evidence.append([title,q["notifications"],t["notified"],q["unexpected"],q["unknown"],q["accepted"],t["confirmed"],q["rejected"],t["late"]])
    times.append([title,*t["wait"][:2],*t["delay"][:2],t["receive"][0],t["markedMs"][0],*t["receiptMs"][:2]])
    windows=[r for g in groups for r in data[g] if r["method"]==m]
    cost.append([title,q["frames"],q["skipped"],statistics.median(r["processing"][0] for r in windows),q["cpu"],q["memory"][0],q["hiddenHits"],a["moved"],a["jumps"]])
    for group,label in groups.items():
        b=summary["batches"][group][m];v=b["total"];h=b["eligible"];a=b["association"]
        batches.append([label+" · "+title,v["n"],v["confirmed"],v["confirmed"]/v["n"],h["confirmed"],h["confirmed"]/h["n"],b["missing"]["confirmed"],b["unexpected"],b["unknown"]])
        moves.append([label+" · "+title, *[sum(x["confirmed"] for x in r["details"]) for r in sorted(data[group],key=lambda q:q["size"]) if r["method"]==m],b["resumed"],b["hiddenHits"],b["skipped"],a["moved"],a["jumps"]])
        if m=="record":reason.append([label,a["bound"],a["changed"],a["ambiguous"],a["unknown"],a["corroborated"],v["confirmed"],v["n"]-v["confirmed"],b["unexpected"]])
for i,label in enumerate(cfg["negatives"]):
    fixed,motion,record=[summary["methods"][m]["negatives"][i] for m in cfg["methods"]]
    noise.append([label,9,fixed,motion,record,record-motion,record/9,motion/9,fixed/9])
for q in pairs["pairs"].values():
    for j,key in enumerate(["目标确认","有记录组","缺记录组","干扰通知","单项换实例","四类替换","来源不明"]):
        compare.append([("位移减同位" if q["new"]=="motion" else "实例减位移")+" · "+key,q["before"][j],q["after"][j],q["delta"][j],q["low"][j],q["high"][j],*[v[j] for v in q["bySize"]]])
for item in traces["main"]:
    control.append([str(item["seed"])+" · "+groups[item["group"]],item["raw"],item["checked"],item["checked"]-item["raw"],item["visualNoise"],item["recordNoise"],item["recordNoise"]-item["visualNoise"],item["extraNoise"],item["unknown"]])
for key,name in [("initial","早期 · 仅作诊断"),("final","终版 · 当前框与全时段")]:
    q=coverage[key];audit.append([name,q["requests"],q["shortIntervals"],q["after1500"],q["notifications"],q["shortFinal"],q["notifications"]-q["shortFinal"],q["movedBoxes"],"不采信" if key=="initial" else "终版"])
for v,title in [(10,"长空白"),(11,"记录滞后"),(12,"错误复用")]:
    for m in ("motion","record"):
        rows=[r for r in check if r["variant"]==v and r["method"]==m];assert len(rows)==3
        q=aggregate(rows);t=q["total"];stress.append([title+" · "+names[m],48,t["confirmed"],t["confirmed"]/48,q["unexpected"],q["negatives"][0],q["missing"]["confirmed"],q["unknown"],q["association"]["unknown"]])
for v,title in [(1,"用户停止"),(2,"停用规则"),(3,"删除前奏"),(6,"注销读源"),(4,"缺少参照"),(5,"窗口比例错误")]:
    r=next(r for r in data["guard"] if r["variant"]==v)
    stops.append([title,r["frames"],r["notifications"],r["accepted"],sum(t["confirmed"] for t in r["details"]),r["unknown"],int(r["refused"]),r["notifications"]-sum(t["confirmed"] for t in r["details"]),"拒绝" if r["refused"] else "已停止"])
pages.append(page("82 对象关联","三种路径分别重开。外观连续不证明身份；记录核对要求同一窗口和来源、记录键、容器、实例与代际保持一致。",widths,[
 part("实际回读  /  每路 144 个目标；126 个计划有记录，18 个刻意缺记录；另有 72 次干扰",["策略","目标","完整确认","确认率","未确认","有记录组","缺记录组","干扰通知","未归属"],"siipiiiii",overview,"有记录组按应用是否提供区分，不排除采样异常。缺记录时不发实例提示，未确认仍进入总分母。"),
 part("分批对照  /  各有 48 个目标、其中 42 个有记录，6 个缺记录；每批另有 24 次干扰",["任务 / 路径","目标","确认","确认率","有记录确认","有记录率","缺记录确认","干扰通知","未归属"],"siipipiii",batches,"后两批的目标走相同位移序列，遮挡批多一次局部空白。视觉两路不访问独立来源。"),
 part("按尺寸  /  前三列是每个尺寸 16 个目标的确认数，事件计数来自各自窗口",["批次 / 规则","540p","1440p","2160p","恢复候选","恢复触发","跳帧","移动帧","位移中断"],"siiiiiiii",moves,"移动帧、跳帧及恢复均不是额外目标。上版同位规则不报告逐帧位移。"),
 part("配对差  /  以九对窗口为单位重采样 5000 次，差值为后一条策略减前一条，单位为事件数",["差值项目","改前","改后","差值","下界","上界","540p 差","1440p 差","2160p 差"],"siiiddiii",compare,"四类替换包括实例、容器、换出再换回与缺记录替换。确认差为正意味着覆盖增加，干扰差为负意味着错误通知减少。")]))
pages.append(page("83 替换与未知","记录不一致、缺少记录、多个重叠候选均放弃当前关联。沉默可能是没有证据或跳帧，不能据此声称识别到替换。",widths,[
 part("独立真值  /  八类干扰每类每路九次，按原始通知统计",["干扰类型","每路次数","同位","位移","核对实例","实例减位移","实例误报率","位移误报率","同位误报率"],"siiiiippp",noise,"记录路依赖适配器对变更的完整披露。应用拒绝了某次通知，也仍算误报。"),
 part("记录路径内部  /  只计阶段中的读取结果；记录不一致不等于已证实业务替换",["任务","开始核对","不一致","多候选","未知","佐证提示","像素确认","未确认","干扰通知"],"siiiiiiii",reason,"要求整个采样区间都有同一实例证据，首次不完整时中断。仅保留本次观察中的状态。"),
 part("独立来源与应用回执  /  三路各 9 窗",["路径","原通知","有效目标","干扰","未归属","应用标记","完整确认","应用拒绝","晚到"],"siiiiiiii",evidence,"只有原始目标、同一终态、在显示区间提交的应用标记和后续像素都一致才记为完整确认。"),
 part("各阶段耗时  /  自终态提交起，毫秒",["路径","取帧 P50","取帧 P95","通知 P50","通知 P95","收到 P50","标记 P50","回读 P50","回读 P95"],"sdddddddd",times,"各阶段分母不相同。每条路径按实际通知计时，不能据此推断配对事件逐个变快。"),
 part("观察进程成本  /  CPU 合计毫秒，内存为私有 MiB 中位数",["路径","帧数","跳帧","处理 P50","CPU 合计","内存 P50","恢复触发","移动帧","位移中断"],"siidcciii",cost,"限于观察面板，不含应用绘制、宿主同步读取和 GPU。")]))
pages.append(page("84 同帧与边界","同一原始来源关闭实例证据，比较是否会多发提示。回放不产生标记，错误复用试验故意让适配器无法区分替换。",widths,[
 part("相同记录路输入的估计触发  /  每窗 16 个目标、8 次干扰；只计触发",["种子 / 任务","仅位移目标","核对目标","目标增减","仅位移干扰","核对干扰","干扰增减","新增干扰","未归属"],"siiiiiiii",control,"新增干扰按对象编号差集计。如果核对时点改变，不能据此补记真实应用回执。"),
 part("时钟审查  /  早期批不计入终版。完整末帧数仅核时间覆盖，不代表整条链均满足要求",["版本","读取","未覆盖","1.5 秒后","通知","末帧不全","完整末帧","移动框读数","使用"],"siiiiiiis",audit,"终版要求覆盖来源和采集时钟的整个区间。早期固定框没有记录位置移动，不能和终版合并。"),
 part("例外压力测试  /  每行 48 个目标，另有 24 次干扰",["压力 / 路径","目标","确认","确认率","干扰通知","换实例误报","缺记录确认","未归属","未知中断"],"siipiiiii",stress,"错误复用表示适配器在发生替换时未更新任何标识。它揭示来源自身的限制。"),
 part("授权边界  /  一项一窗。未确认包含停止后无法继续读回的在途消息",["场景","帧数","通知","应用标记","完整确认","未归属","拒绝启动","未确认","状态"],"siiiiiiis",stops,"先发出的通知可能在撤销后才提交。用户停止、停用、删除前奏和注销来源后不再新增消息。")]))
assert len(pages)==75
out=base/"tables.json"
if out.exists():assert load("tables")==pages
else:
    with out.open("x",encoding="utf8") as f:json.dump(pages,f,indent=1,ensure_ascii=False,allow_nan=False)
print([sum(len(s["rows"]) for s in p["sections"]) for p in pages[-3:]])
