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

pages=load("../candidate-review/tables");assert len(pages)==12
for historic in pages[-3:]:historic["description"]="第 17 版记录。"+historic["description"]
arms={"fixed80":"固定 80 ms","duplex":"单速 Dual1","event":"事件双速","periodic":"周期预测"}
primary=[];cap=[];evidence=[];effects=[];timing=[];pairs=[];sound=[];differences=[]
for split,tag in [("first","首批"),("second","复验")]:
    live=load(split+"-panel");sim=load(split+"-events")
    for arm,desc in arms.items():
        for style,bucket in [("native",primary),("equalPrefix",cap)]:
            value=live[style]["arms"][arm];n=value["events"];timely=value["timely"]
            assert value["miss"]+value["ok"]==n and value["invalid"]==0
            bucket.append([tag+" · "+desc,value["reads"],n,timely,timely/n,value["ok"],value["miss"],value["cost"],value["p95"]])
        proof=live["evidence"][arm];assert proof["over"]==proof["missing"]==0
        evidence.append([tag+" · "+desc,proof["frames"],proof["accepted"],*proof["endMs"],*proof["pacingErrorMs"],proof["over"],proof["missing"]])
    for k,d in live["native"]["comparisons"].items():
        a,b=k.split("-");ci=d["timelyPP"];assert d["gain"]-d["loss"]==live["native"]["arms"][a]["timely"]-live["native"]["arms"][b]["timely"]
        effects.append([tag+" · "+("周期" if a=="periodic" else "事件")+" / "+("固定" if b=="fixed80" else "单速"),d["gain"],d["loss"],d["gain"]-d["loss"],ci["delta"],*ci["ci95"],d["cost"]["delta"],live["native"]["arms"][a]["invalid"]])
    for key,name in [("dual1","单速"),("dual2","普通双速"),(sim["key"],"事件双速")]:
        arm=sim["arms"][key];timing.append([tag+" · "+name,arm["n"],arm["miss"],arm["cost"],arm["ratio"],*arm["by"]])
    for key,name in [("dual1","单速"),("dual2","普通双速")]:
        d=sim["contrasts"][key]
        pairs.append([tag+" · 事件 / "+name,d["win"],d["loss"],d["net"],d["delta"],*d["ci95"],d["sharedLag"],d["both"]])
    for source,method in [("retained","旧五类"),("fresh","新两类")]:
        # Sound has two capture conditions, not a repeated split of the same recording.
        audio=load(source+"-voice");condition="clean" if split=="first" else "noise"
        prefix=method+("原声" if condition=="clean" else "加噪");n=audio["distribution"][3];m=audio["distribution"][4]
        for k,model in [("v17","17 版"),("pooled","聚合"),("level","分帧统计"),("temporal","含时序")]:
            row=audio[condition][k];sound.append([prefix+" · "+model,n,row["voice"],row["voice"]/n,row["precision"],m,row["unknownFP"],row["unknownFP"]/m,row["correct"]])
        z=audio[condition]["temporal"];d=z["vs17"];e=z["vsLevel"]
        differences.append([prefix,d["gain"],d["loss"],d["net"],*d["ci"],e["gain"],e["loss"],z.get("rescued","—")])

common=["批次 / 策略","读数","目标数","≤50 ms","及时率","有效期内","漏检","代价 ms","命中 P95"]
pages.append(page("22 实时采样","同一任务各跑四次。每次只抓所选帧，按测试窗实际发光到读数发布计时。两批各 12 组，命中限于当前有效期。",[26,12,12,13,14,14,13,15,15],[
    part("实际运行   /   每批 12 组，每组 2.26 秒，允许同样的取帧额度",common,"siiipiicc",primary,
        "及时率 = 在有效期内且用时不超过 50 ms 的命中数 ÷ 目标数。代价包含漏检罚 300 ms；P95 只统计命中。"),
    part("实际运行   /   每次比较都是前项减后项，区间为整组配对的 95% 区间",
        ["批次 / 候选与对照","补回","反向丢失","净增","差值 pp","下界 pp","上界 pp","代价差 ms","误读"],"siiicccci",effects,
        "pp 为百分点。第一批周期对固定的下界刚好为零。实际帧数不同，不能用等帧结果代替主结果。"),
    part("等帧诊断   /   只保留同组四条路径最少的读数个数，分母仍用全部事件",common,"siiipiicc",cap,
        "裁掉的是末尾观测，可能损失尾部事件。这里不重新安排取样时刻，也没有降低实际抓图开销。")]))
cpu=load("compute");bench=[]
for k,desc in enumerate(["单速 Dual1","普通双速 Dual2","事件双速"]):
    p=cpu["summary"][k];n=len(cpu["trace"]);nsteps=12*n
    assert p["updates"]==sum(r[3+k] for r in cpu["trace"])
    bench.append([desc,n,nsteps,p["updates"],p["updates"]/nsteps,p["p50"],p["p95"],p["ratioToDual1"],1-p["ratioToDual1"]])
pages.append(page("23 事件双速","可选事件时钟只在新线索足够强时提前刷新慢分支。仿真按相同取帧预算，CPU 按完全相同的输入计时，真实调用另列。",[27,13,13,13,14,14,14,14,14],[
    part("新时序   /   每批 512 条，每条 13 读。四类代价等权平均，单位 ms",
        ["批次 / 策略","事件数","漏检","代价","慢更新率","有前兆","有噪","无提示","错位"],"siicpcccc",timing,
        "第二批加入提示迟到及更大处理开销。慢更新率是次数比，不等于节省的墙钟时间。"),
    part("事件双速减对照   /   负的代价差更好；两批均未通过稳定替换门槛",
        ["批次 / 候选与对照","补回","反向丢失","净增","代价差","下界","上界","共中时差","共同命中"],"siiicccci",pairs,
        "时间单位 ms。共同命中数与反向丢失、补回分别计数，组配对区间包含零时保留对照。"),
    part("同一输入的 JS 耗时   /   每段 12 次推理，先求每段的每步均值，再取分位数",
        ["策略","段数","步数","慢更新","更新占比","P50 ms","P95 ms","单速耗时比","较单速节省"],"siiipddpp",bench,
        "耗时比取每段与单速之比的中位数。含分支选择，不含取帧、设备唤醒或主模型时间。"),
    part("真实面板   /   测试编译记录建议接收数，正式面板只报告建议数",
        ["批次 / 策略","总帧","已接收","发布 P50","发布 P95","偏差 P50","偏差 P95","超额帧","缺标"],"siiccccii",evidence,
        "总帧含停止前的尾帧。发布从抓图开始计；偏差取实际相邻起点间隔与建议值之差的绝对值，单位 ms。")]))
pages.append(page("24 语音补检","使用已有录音的离线评估。语音和未知分母分别列出，未知误报指被判为任一已知类别。新两类数据不能替代五类验收。",[29,12,12,13,13,12,13,15,14],[
    part("旧五类 197 条与新两类 128 条   /   原声和 12 dB 叠噪共用相同录音",
        ["分组 / 方法","语音数","命中","召回率","精确率","未知数","误报","未知误报率","总正确"],"siippiipi",sound,
        "仅在第 17 版拒答后考虑补检。总正确数包括正确拒答。插件中的可选提示不覆盖现用的声音标签。"),
    part("含时序方案   /   补回、丢失和区间按全部片段判对数计算",
        ["组别","补回","丢失","净增","下界","上界","比统计补回","比统计丢失","旧四法漏救"],"siiiiiiii",differences,
        "前五列数值相对 17 版。最后一列为挽回旧四法均漏的语音数；新两类未跑旧四法，以 — 标明。")]))
assert len(pages)==15
path=base/"tables.json"
if path.exists():assert load("tables")==pages
else:
    with path.open("x",encoding="utf-8") as f:json.dump(pages,f,ensure_ascii=False,indent=1,allow_nan=False)
print([(page["name"],sum(len(s["rows"]) for s in page["sections"])) for page in pages[-3:]])
