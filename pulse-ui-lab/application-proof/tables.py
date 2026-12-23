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
from timing import save,pct
pages=load("../temporal-events/tables");assert len(pages)==87
from audit_office import pct as pctl
data=load("office-audit");stats=load("summary");paired=load("paired");terms=load("terms");usage=load("resources");skills=load("reuse")
caselist=terms["cases"];groups=terms["groups"];methods=terms["paths"];n=load("tests")["pass"];totals=load("proof")["counts"]
summary=[];trials=[];objects=[];fault=[];resources=[];time=[];at=[];diff=[];units=[];extras=[]
for k,(title,category,note) in caselist.items():
    r=data["cases"][k];details=[x for x in data["details"] if x["case"]==k]
    trials.append([title,category,r["runs"],r["done"],r["appOpens"],r["saves"],r["appOpens"]-r["saves"],*r["duration"][:2]])
    assert all(an["status"]==r["expected"] for an in details)
    if k in ("stopBefore","stopStaged","stopBetween","retarget","restartBefore","restartAfter","restartSecond","receiptMissing","lostAck","afterFirst","bystander","saveFailed"):
        fault.append([title,r["runs"],sum(t["restart"] for t in details),sum("denied_restart" in t["phases"] for t in details),sum("reconciled" in t["phases"] for t in details),sum("unknown" in t["phases"] or "unproven" in t["phases"] for t in details),r["saves"],r["done"],category])
for k,label in (("excel","Excel · 备注"),("word","Word · 标签")):
    a=data["byApp"][k];objects.append([label,a["staged"],a["saved"],a["staged"]-a["saved"],a["saved"]*34,*a["saveMs"][:2],*a["reopenMs"][:2]])
    r=usage["totals"][k];resources.append([label,usage["count"],*r["cpu"],*r["rss"],"25 ms"])
for seed in load("plan")["office"]["seeds"]:
    s=[v for v in data["details"] if v["seed"]==seed];t=sum(v["published"] for v in s);good=sum(v["status"]=="done" for v in s);held=sum(v["status"] in ("uncertain","unverified") for v in s)
    summary.append([str(seed),len(s),good,len(s)-good-held,held,t,t*34,sum(v["positionRisk"] for v in s),sum(v["restart"] for v in s)])
pages.append(page("97 双应用核验","独立的 Excel、Word 16.0，仅合成副本。每次发布允许修改一个业务字段和一个凭据字段；其他 34 个字段逐一核对。",[30,12,12,12,13,13,13,14,14],[
 part("真实应用保存和重开  /  保存耗时从打开候选开始，重开耗时包含保存、关闭和再次读取",["应用及目标","暂存","已发布","未发布","旁路核对","保存 P50","保存 P95","重开 P50","重开 P95"],"siiiicccc",objects,"单位毫秒。暂存一次不表示目标文件已改变；保留保存后停止、锁冲突与旁路拦截。"),
 part("21 类 × 6 个输入  /  按实际结果报告，不把正确停止或未决计为完成",["场景","预期","数目","完成","重开副本","发布","未发布","任务 P50","任务 P95"],"ssiiiiicc",trials,"任务含控制器启动和独立核对；不含事前生成文件、Office 冷启动或人工时间。每种仅六例，P95 为该组最大值。"),
 part("按独立输入汇总  /  行号风险仅在跨应用均发布时计算",["种子","任务","完成","拦截","未决","发布","旁路核对","行号不同","进程退出"],"siiiiiiii",summary,"两个文件的显示行号可能不同，不能把第一个文件中的行号直接用于第二个。旁路按每次已发布的 34 格计。")]))
branches=[["驱动改版后旧绑定",1,0,1,0,"已拦截","否","是","是"],["重开后核对应用记录",skills["matched"],skills["matched"]-skills["blocked"],skills["blocked"],0,"已重绑","否","是","是"],["附加布局与冲突",sum(skills["counts"].values()),skills["counts"]["both"]+skills["counts"]["first"],skills["counts"]["null"],0,"已复用","否","是","是"]]
pages.append(page("98 停止与恢复","响应丢失和独立回执缺失分开判断。即使显示值已经正确，缺少可靠结果时仍不得重发或进入下一步。",[29,12,12,12,12,12,12,12,14],[
 part("执行分支  /  退出为独立控制器硬退出，应用保留独立结果",["情形","任务","硬退出","旧许可拒绝","恢复核实","结果未决","发布","完成","判定"],"siiiiiiis",fault,"执行前退出与回执缺失均为未决。改口后只对新的目标执行。已发布的第一步不会因停止而回滚。"),
 part("独立宿主只读技能  /  两份表格按业务键查找，不参与写入",["阶段","样本","有读数","无读数","错答","驱动","写权限","隔离宿主","可回退"],"siiiissss",branches,"首行是驱动更新后旧绑定被拒的专项。记录读数只描述字段是否相符，不作为执行凭据。"),
 part("额外资源测量  /  另开 12 个任务，真实应用进程计数，不叠加进正式批次",["应用","任务","CPU P50","CPU P95","CPU 最大","RSS P50","RSS P95","RSS 最大","采样间隔"],"siccccccs",resources,"CPU 为进程耗用毫秒，RSS 为任务内采样工作集高点，单位 MiB。不是系统整体能耗或瞬时内存峰值。")]))
for g in ("timing","cold","aligned","confirm","delivery"):
    for a,m in stats[g].items():
        label=groups[g]+" · "+methods[a];time.append([label,m["runs"],m["under100"],m["under100"]/m["runs"],*m["first"][:2],*m["inclusive"][:2],m["warmup"][0] if a=="ready" else "—"])
        at.append([label,m["inputs"],m["accepted"],m["interruptions"],m["events"],m["tp"],m["miss"],m["errors"],m["due"][1]])
        units.append([label,*m["gaps"][:2],m["gaps"][3],*m["panel"][:2],m["paint"][1],m["cpu"][0],m["mem"][0]])
for g in ("aligned","confirm","delivery"):
    for metric,title in (("first","命令至接收"),("total","含准备至接收"),("maxGap","最长帧距"),("alert","满足至提醒")):
        d=paired[g][metric];diff.append([groups[g]+" · "+title,d["n"],d["faster"],d["faster"]/d["n"],d["mean"],d["median"],*d["ci"],"支持缩短" if d["ci"][1]<0 else "未确认"])
pages.append(page("99 观察时钟","匀帧是显式选项。每窗 4 秒、相同总帧预算。命令开始和预热开始分开计时，观察结果不代表任何业务动作。",[34,11,12,12,12,13,13,13,13],[
 part("首次两个完整候选  /  从命令及从预热开始，分别算到真实面板接受，时间为毫秒",["批次 · 路径","窗口","≤100 ms","占比","命令 P50","命令 P95","含准备 P50","含准备 P95","预热 P50"],"siipccccc",time,"两批合计只含主测和复验。未预热时两组计时几乎重合；不能把提前准备时间当作零。"),
 part("画布真值及独立接收  /  间隔超过 120 ms 时不能把空白时间当作连续停留",["批次 · 路径","输入帧","接受帧","长间隔","应提醒","正确","漏报","误报","提醒 P95"],"siiiiiiic",at,"提醒时延从画布真正满足停留条件到面板接受。处于程序外的物理显示、用户反应及动作执行均不在内。"),
 part("帧距、内存绘制与资源  /  CPU 和工作集仅测原生面板，不含 Python 识别进程",["批次 · 路径","间隔 P50","间隔 P95","最大间距","帧龄 P50","帧龄 P95","首绘 P95","CPU P50","增量 MiB"],"scccccccc",units,"帧龄从采集算起，首绘为命令到第一个双对象画笔回执。资源值为各窗中位，包含空框。"),
 part("按窗口成对比较  /  预热匀帧减原节奏；重采样 5,000 次，负值表示变快",["批次 · 指标","窗口对","变快","变快占比","均差 ms","中位差","95%下界","95%上界","结论"],"siipccccs",diff,"提醒时间按每个完整命中的窗口先求均值。两批中同任务的多种大小不能视为未见应用。")]))
assert pages[:87]==load("../temporal-events/tables") and len(pages)==90;save("tables",pages);print([sum(len(s["rows"]) for s in p["sections"]) for p in pages[-3:]])
