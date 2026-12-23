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


import sys
sys.path.insert(0,str(base))
from score import read,save,cfg
pages=load("../visual-scene/tables");assert len(pages)==84
names={"verification":"交付主测","challenge":"变化验证","extra":"修订边界","final":"修订主测","repeat":"修订复验","main":"初版主测","check":"初版复验","guard":"初版边界"}
stats=read("summary");delivery=read("delivery");models=read("clocks");sensitivity=read("sensitivity");info=read("comparison")
vision=read("vision-shift");probe=read("probe");stress=read("jitter")["summary"];pred=read("final-forecast");lost=read("one-drop");paired=read("paired")
event=[];comparison=[];task=[];latencies=[];jitter=[];drops=[];shifts=[];predict=[];resource=[];traces=[]
for tag,label in names.items():
    r=stats[tag];a=r["live"]
    event.append([label,r["windows"],r["opportunities"],a["tp"],a["miss"],a["early"],a["duplicate"],a["false"],r["alerts"]])
    resource.append([label,r["frames"],r["feedback"],r["received"],r["drawn"],r["reads"],r["post"][0],r["panel"][1],r["memory"][0]])
    if tag not in ("verification","challenge"):continue
    for i,policy in enumerate(cfg["policies"]):
        v=r["policies"][policy];comparison.append([label+" · "+cfg["labels"][i],r["opportunities"],v["tp"],v["miss"],v["early"],v["false"],v["duplicate"],v["alerts"],v["errors"]])
    for k,t in r["scenes"].items():
        task.append([label+" · "+cfg["sceneNames"][int(k)],t["opportunities"],t["live"]["tp"],t["live"]["miss"],t["live"]["errors"],t["events"].get("pause",0),t["events"].get("interval",0),t["due"][0] or "—",t["due"][3] or "—"])
    for q in paired[tag]:
        if q["metric"]=="miss":continue
        policy=cfg["labels"][cfg["policies"].index(q["other"])];metric=q["metric"]
        shifts.append([label+" · "+policy,"正确" if metric=="tp" else "错报",r["policies"][q["other"]][metric],r["policies"]["bounded"][metric],q["delta"],*q["ci"],q["up"],q["down"]])
    for k,v in lost[tag]["summary"].items():
        text={"all":"合计","before":"入区前半秒","dwell":"进入至满足","after":"满足后至退出","other":"其余"}[k]
        drops.append([label+" · "+text,v["cases"],v["opportunities"],v["correct"],v["miss"],v["errors"],v["affected"],v["cases"]-v["affected"],v["affected"]/v["cases"]])
for tag,label in [("post","采集至发出"),("panel","采集至面板接受"),("firstComplete","命令至首次双对象"),("due","满足至面板提醒")]:
    n=2148 if tag in ("post","panel") else 45 if tag=="firstComplete" else 27
    latencies.append([label,n,*delivery[tag],*[delivery["within"+str(k)] if tag=="due" else "—" for k in (100,200,500)]])
for key in ("gap","double","reverse","late"):
    t=stress[key];jitter.append([{"gap":"每八帧缺一帧","double":"重复一帧","reverse":"相邻帧逆序","late":"首次超时停止"}[key],216,96,t["tp"],t["miss"],t["errors"],t["refused"],t["dropped"],t["tp"]/96])
for r in read("audit")["failures"]:
    a=r["live"];b=r["bounded"];traces.append([names[r["group"]]+" · "+cfg["sceneNames"][r["index"]],r["seed"],r["opportunities"],a["tp"],a["miss"],a["errors"],b["tp"],b["miss"],b["errors"]])
pages.append(page("94 时间条件","先靠近，再进入区域并停留 300 毫秒。按独立画布上的可提醒时间段计分。早报和漏报可以同时发生。",[35,11,11,11,11,11,11,13,13],[
 part("各批实窗  /  交付版 45 窗，之前 101 窗分列，5 个预试不计",["批次","窗口","应提醒","正确","漏报","提前","重复","其他误报","总提醒"],"siiiiiiii",event,"事件窗口内首次提醒算正确。同一事件若只发生过提前提示，则另记漏报。替身错误保留在原批次。"),
 part("同一批画面  /  分别去掉顺序、停留和短时保留，现场仅运行完整条件",["批次 · 判断","应提醒","正确","漏报","提前","其他误报","重复","总提醒","错误合计"],"siiiiiiii",comparison,"第一路出现就报，第二路核对顺序但不等待，第三路失联即清空。各方法按同帧原始发出时刻判分。"),
 part("按情形核实  /  最后两列从实际满足条件算至面板接受提醒，单位毫秒",["任务","应提醒","正确","漏报","错报","暂停","重计时","中位 ms","最大 ms"],"siiiiiicc",task,"暂停时长不计入有效停留；超过 120 ms 的帧距触发保守重计。无目标事件时不计算延迟。"),
 part("整窗重采样  /  完整条件减对照，共 5,000 次，列出 95% 描述区间",["批次 · 对照","项目","对照值","完整值","差值","下界","上界","增加窗","减少窗"],"ssiiiccii",shifts,"双向列出收益与损失。三种尺寸仍是相同场景族，不能等同于独立业务应用。")]))
pages.append(page("95 事件复盘","查看真实条件成立、来源时刻和实际面板回执。时延不等于点击、网络模型或业务保存时间。",[36,11,12,12,12,12,12,13,13],[
 part("交付版时间口径  /  毫秒；响应的分母按帧、按窗或按事件，不能相互替代",["起止点","样本","P50","P95","P99","最大","≤100 ms","≤200 ms","≤500 ms"],"sicccciii",latencies,"首次双对象为两个完整候选首度同时出现并获面板接收。首个无框反馈不算首个有效目标。"),
 part("早期失败原件  /  保留真实运行结果，后面三列为交付版在同输入上的离线重放",["场景","种子","应报","现场正确","现场漏报","现场错报","重放正确","重放漏报","重放错报"],"siiiiiiii",traces,"同貌替身仍误报。跟踪换段后没有独立连续证据，不能靠后续帧补成已看见。"),
 part("N24  /  每次只移除一帧，保留其余观察的原时刻；变化前后按同一事件判分",["批次 · 删除位置","变体数","事件机会","正确","漏报","错报","出现漏报","无漏报","受影响率"],"siiiiiiip",drops,"2,148 个相关变体来自 45 个窗口。受影响率按发生漏报的变体数除以当行变体数，不按所有提醒机会。"),
 part("N24  /  每组 27 个窗口 × 八个注入起点，迟到 160 ms 由宿主过期路径终止",["注入方式","变体数","应报","正确","漏报","错报","拒收","移除","正确率"],"siiiiiiip",jitter,"前 3 类按固定八帧间隔施加扰动。重复和逆序不允许回写历史，拒收不等于完整任务通过。"),
 part("输入与回执  /  发出及接受自采集时刻算起，内存为面板工作集增量中位数",["批次","检测帧","反馈帧","接受帧","绘制帧","查询","发出 P50","面板 P95","增量 MiB"],"siiiiiccc",resource,"内存叠框回执包含没有完整位置的反馈，不等于屏幕呈现次数。查询是独立宿主的只读工具调用。")]))
clocks=[];expt=[];layout=[];inventory=[]
for k in ("fixed","ewma","dual2","ltc64","cfc64","gdn64","gru64","lstm64","transformer64"):
    a,b=(models[g]["rows"][k] for g in ("normal","late"));clocks.append([k,a["seeds"],a["score"],a["lost"],b["score"],b["lost"],b["ewma"]["delta"],*b["ewma"]["ci"]])
for k,r in sensitivity.items():
    vals=r["costs"];expt.append([k+" · "+r["candidate"],r["groups"],r["events"],*[v["delta"] for v in vals],*vals[1]["ci"],"通过" if r["robust"] else "保留实验"])
for label,s in [("可用前兆",vision["coupled"]),("无关进度",vision["decoupled"])]:
    for key,row in s["timings"].items():
        layout.append([label+" · "+key,s["groups"],s["events"],row["cost"],row["miss"],row["diff"],*row["ci"],row["miss"]/s["events"]])
for r in pred["results"]:
    for name,m in zip(["发生比例","停留规则","定常储备池","液态储备池"],r["metrics"],strict=True):
        predict.append([str(r["h"])+" ms · "+name,r["train"],r["test"],r["positives"],m["tp"],m["fn"],m["fp"],m["tn"],m["brier"]])
for k,row in info["inventory"].items():
    size=sum(row.values());n=row.get("已实测",0);b=row.get("已接入",0);inventory.append([{"B":"B 交付能力","N":"N 模型算法","A":"A 声音","M":"M 多模态"}[k],size,n,b,row.get("部分实现",0),row.get("仅实验",0),row.get("受条件限制",0),n/size,(n+b)/size])
pages.append(page("96 实验与愿景","交付能力按 B 表计。模型代价包含漏检罚值，不能当成真实动作延迟；所有研究路线按当前可验证范围判断。",[33,12,12,12,12,12,12,13,14],[
 part("四个视角  /  两列覆盖率只计算已实测、已实测加已接入，不代表总体完成度",["统计维度","总数","实测","接入","部分","实验","受限","实测占比","含接入"],"siiiiiipp",inventory,"不同视角有重叠。原 11 项仅实验中 N24 已接入合成轨迹逐帧漏采试跑，调整为部分实现。其余 10 项仍在实验。"),
 part("N09–11  /  两批各 256 条新时序，13 次等预算读数；后面三列为迟到批减 EWMA",["时钟","权重数","通常代价","漏检","迟到代价","漏检","差值","下界","上界"],"siccccccc",clocks,"每个权重单独打分，同一时序不扩增分母。常规与迟到共 819 个信号。低代价更好。"),
 part("旧实验七路敏感性  /  漏检分别计 100、300、600 ms，区间为中档罚值的整组重采样",["候选减原基线","组数","事件数","100 ms","300 ms","600 ms","下界","上界","复核"],"siicccccs",expt,"三档差值区间和逐组留出都小于零且漏检不增加才过筛。比较对象见同页复盘和报告；并非默认启用。"),
 part("N16  /  保留相同的事件与画面布局，只替换提示进度；每组均与均匀读取比较",["前兆 · 方法","组数","事件数","代价","漏检","差值","下界","上界","漏检率"],"siicccccp",layout,"两种布局共享同一底层事件。使用匹配的进度信号时有效，替换成独立进度后优势消失。"),
 part("未来事件预报  /  在主测拟合读出，变化窗验证，阈值 0.5，Brier 越小越好",["时距 · 对照","训练帧","验证帧","正例","命中","漏报","误报","正确静默","Brier"],"siiiiiiid",predict,"预报按帧判断，不合并为提醒次数；液态与定常仅拟合线性读出，不参与在线报警。")]))
assert len(pages)==87 and pages[:84]==load("../visual-scene/tables");save("tables",pages);print(len(pages),[sum(len(v["rows"]) for v in p["sections"]) for p in pages[-3:]])
