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
pages=load("../reaction-window/tables");assert len(pages)==51
cfg=load("plan");summary=load("summary");groups=load("results");check=load("check-results");main=groups["first"]+groups["second"]
labels=dict(zip(cfg["methods"],cfg["labels"],strict=True));res=["540p","1440p","2160p"]
widths=[30,13,13,13,13,13,13,14,15]
overall=[];by_size=[];outcomes=[];source=[];perf=[];timing=[];sens=[];negative=[];edge=[];ordered=[]
for m,label in labels.items():
    q=summary["methods"][m];t=q["total"];runs=[r for r in main if r["method"]==m]
    overall.append([label,t["n"],t["timely"],t["confirmed"],t["confirmed"]/t["n"],sum(len(r["negative"]) for r in runs),q["unexpected"],q["unknown"],q["rejected"]])
    source.append([label,q["notifications"],t["notified"],q["unexpected"],q["unknown"],q["accepted"],t["confirmed"],q["bad"],q["wrong"]])
    timing.append([label,*t["wait"][:2],*t["delay"][:2],t["receive"][0],t["markedMs"][0],*t["receiptMs"][:2]])
    median=lambda field:statistics.median(r[field][0] for r in runs)
    perf.append([label,q["frames"],q["skipped"],median("cadence"),median("capture"),q["cpu"],q["memory"][0],q["flat"],q["changed"]])
    for size,title in enumerate(res):
        g=summary["sizes"][size][m];s=g["total"]
        by_size.append([title+" · "+label,s["n"],s["timely"],s["late"],s["miss"],s["confirmed"],s["confirmed"]/s["n"],g["unexpected"],g["unknown"]])
    for span,s in zip(cfg["spans"],q["bins"],strict=True):
        outcomes.append([str(span)+" ms · "+label,s["n"],s["timely"],s["late"],s["miss"],s["confirmed"],s["confirmed"]/s["n"],s["actual"][0],s["actual"][1]])
    assert t["early"]==q["duplicate"]==q["foreign"]==0
for i,title in enumerate(["参照变平","纹理反转","缺少绿圆","缺少红方块","绿圆不唯一","参照遮挡一半","参照区外遮挡","红方块不唯一"]):
    counts=[summary["methods"][m]["negatives"][i] for m in labels]
    rows=[n for r in main for n in r["negative"] if r["method"]=="both" and n["mode"]==2+i]
    negative.append([title,len(rows),*counts,counts[0]-counts[3],sum(n["frames"] for n in rows),sum(n["veto"] for n in rows)])
inputs=load("texture")
for i,title in enumerate(["保持原样","亮度统一加 21","小幅噪声","参照区外变化","参照变平","纹理反转","参照遮挡一半","区内窄条覆盖","水平移动 2 像素"]):
    g=[r for r in inputs if r["variant"]==i];ok,flat,changed=[sum(r["result"]==k for r in g) for k in ("ok","flat","changed")]
    sens.append([title,len(g),ok,flat,changed,flat+changed,(flat+changed)/len(g),statistics.median(t["us"] for t in g),"合成图"] )
for r in check:
    title={0:"同帧组合",1:"停止",2:"停用",5:"先后顺序",8:"无参照纹理",9:"区域过小",10:"两目标触边"}[r["variant"]]
    reason={"anchorSize":"区域过小","anchorFlat":"缺少纹理","cancelled":"已撤销","ruleChanged":"已停用","end":"结束"}[r["reason"]]
    count=sum(e["confirmed"] for e in r["details"])
    edge.append([res[r["size"]]+" · "+title,r["frames"],r["notifications"],r["accepted"],count,r.get("unexpected",0),r["unknown"],r["notifications"]-count,reason])
for k,title in enumerate(["先红后绿","红后两者同在","同时首现","逆序出现","超过期限","途中参照变平","途中多绿圆","仅见绿圆"]):
    pos=k in (0,1);rows=[]
    for s in range(3):
        run=next(z for z in check if z["size"]==s and z["variant"]==5)
        rows.append([e for e in run["details" if pos else "negative"] if e["kind"]==k])
    field="notified" if pos else "fired";counts=[sum(e[field] for e in rr) for rr in rows]
    ordered.append([title,"触发" if pos else "静默",sum(len(rr) for rr in rows),*counts,sum(counts),sum(e.get("confirmed",False) for rr in rows for e in rr),sum(counts) if not pos else 0])
pages.append(page("61 组合与干扰","红方块与绿圆同时唯一，参照与画面均有效。每种方式 96 次目标、48 次干扰。未归属的通知不算已确认。",widths,[
 part("同一任务  /  目标是否及时确认，干扰有几次发出了通知",["方式","目标","及时通知","回读确认","确认率","干扰","干扰通知","未归属","应用拒绝"],"siiipiiii",overall,"干扰通知仅计来源可核实的记录。单目标只判断红方块；其他条件不满足导致的额外通知按本次组合任务计。"),
 part("八类干扰  /  各列是发出的通知次数，末两列仅看参照＋同帧",["干扰类型","每路次数","单目标","连续两帧","纹理参照","参照＋同帧","减少次数","可核帧数","参照拒绝帧"],"siiiiiiii",negative,"减少次数为单目标减参照＋同帧。远处单独遮挡时，两目标和参照仍正常，六次均触发；该处需另设条件。"),
 part("尺寸对照  /  取两个批次的合计，未归属通知与缺少对应通知的目标各自计数",["尺寸 / 方式","目标","及时","晚到","无对应","回读确认","确认率","干扰通知","未归属"],"siiiiipii",by_size,"及时、晚到、无对应合计为目标数。通知到达并不能说明应用已接受，完整确认需要后续像素回读。")]))
pages.append(page("62 取帧与核验","耗时以应用提交目标为起点，单位为毫秒。只读测试管道中的应用标记和通知分开核对。",widths,[
 part("按计划时长  /  以实际曝光起止判断是否及时，最后两列为实际曝光时长",["时长 / 方式","目标","及时","晚到","无对应","回读确认","确认率","曝光 P50","曝光 P95"],"siiiiipdd",outcomes,"计划 8 ms 并不保证画面恰好持续 8 ms。8–16 ms 时连续两帧确认明显减少，不能一律多等一帧。"),
 part("来源与结果  /  通知总数分为有效目标、干扰和未归属",["方式","原通知","有效目标","干扰通知","未归属","应用标记","回读确认","坏码帧","状态差异帧"],"siiiiiiii",source,"坏码帧与状态差异是帧计数；应用标记包含四条来源不完整的记录，这四条不参与回读确认。"),
 part("从出现到反馈  /  各阶段按能核实的样本统计",["方式","取帧 P50","取帧 P95","通知 P50","通知 P95","收到 P50","标记 P50","回读 P50","回读 P95"],"sdddddddd",timing,"通知只统计可归属的有效目标，回读只统计完整确认，不能相加分位数。"),
 part("资源与质量  /  每路六窗，CPU 用时为各面板累计毫秒，私有内存为 MiB",["方式","检查帧","跳帧","间隔 P50","读图 P50","CPU 合计","内存 P50","平坦帧","参照变化帧"],"siiddccii",perf,"间隔与读图先按窗取中位数。未启用参照的前两行不进行纹理筛查，末两列为零。")]))
pages.append(page("63 顺序与边界","修订后另测 9 窗；先红后绿以来源帧差计时。纹理另用普通合成像素验证，不并入主测。",widths,[
 part("先后顺序  /  130 ms 内再出现绿圆，按分辨率列出通知次数",["条件","预期","次数","540p","1440p","2160p","通知合计","回读确认","干扰通知"],"ssiiiiiii",ordered,"需先见两者都没有，再见红方块单独出现。已知跳帧、触边、参照异常、多个候选均清空待确认状态。"),
 part("合成纹理  /  9 组各 32 张。计时为 200 次原生检查的每次平均值，再取图间中位数",["变化类型","样本","通过","平坦","纹理变更","拒绝合计","拒绝率","每次 μs","输入"],"siiiiipds",sens,"参照以 24×16 采样网格比较。窄条可能落在采样点之间，微小位移则可能改变大量明暗交界。"),
 part("终版复验  /  两种拒绝无输出，撤销前的通知仍保留",["窗口 / 条件","检查帧","通知","应用标记","回读确认","干扰通知","未归属","未确认","结束原因"],"siiiiiiis",edge,"未确认 = 通知 − 完整回读，含应用拒绝。停止和停用前各有一次通知，未取得回读；撤销后未再通知。")]))
assert len(pages)==54
out=base/"tables.json"
if out.exists():assert load("tables")==pages
else:
    with out.open("x",encoding="utf8") as f:json.dump(pages,f,indent=1,ensure_ascii=False,allow_nan=False)
print([sum(len(s["rows"]) for s in p["sections"]) for p in pages[-3:]])
