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
from common import save,load,loadraw,cfg,quant
pages=load("../application-proof/tables");assert len(pages)==90
study=load("formal-audit");x=load("integrity");terms=load("terms");com=load("projection");inside=load("inside");reports=load("summary");labels=terms["status"]
cases=[];cuts=[];applications=[];follow=[];attempts=[];interrupt=[];stages=[];costs=[];voice=[];timing=[];routes=[]
for k,(title,expected,n) in cfg["cases"].items():
    v=study["cases"][k];assert v["steps"]==n*v["n"]
    cases.append([title,labels[expected],v["n"],v["attempts"],v["steps"],v["confirmed"],v["afterStop"],v["late"],v["duration"][0]])
    if v["crashes"] or v["rejected"] or v["timeout"] or k in ("retry","stopAccepted","staleAfter","wrongReceipt","branch"):attempts.append([title,v["n"],v["crashes"],v["rejected"],v["timeout"],v["skipped"],v["steps"],v["completed"],labels[expected]])
    if any(w["case"]==k for w in x["stops"]):
        affected=[w for w in x["stops"] if w["case"]==k];p=[v["publish"] for v in affected if v["publish"]!=None];r=[v["receipt"] for v in affected if v["receipt"]!=None]
        cuts.append([title,len(affected),len(p),len(r),len(r)-len(p),*[t if t!=None else "—" for t in quant(p)[:2]],quant(r)[0] or "—",labels[expected]])
for app in ("excel","word"):
    z=x["apps"][app];applications.append([app.capitalize(),z["staged"],z["published"],z["staged"]-z["published"],z["unchanged"],*z["save"][:2],*z["total"][:2]])
for seed in cfg["seeds"]:
    rows=[r for r in study["rows"] if r["seed"]==seed];stages.append([str(seed),len(rows),*[sum(r["status"]==k for r in rows) for k in ("completed","stopped","rejected","review","uncertain")],sum(r["steps"] for r in rows),sum(r["confirmed"] for r in rows)])
pages.append(page("100 在途与改口","受理后的一步可能晚于停止才生效。区分后续动作是否发出、目标何时改变、独立凭据何时收到。",[36,12,12,12,12,12,12,14,14],[
 part("正式批次  /  144 个受控任务，每个输入均实际重建最终表格值",["输入种子","任务","完成","停止","拒绝","复核","未决","已落盘","核准"],"siiiiiiii",stages,"受控情形中 60 个应完成，其余应停止、拒绝或等待核实；不把这些处理当作办公任务完成率。"),
 part("任务分类  /  受理边界、控制器重启及核对结果，时长为任务中位毫秒",["场景","预期","任务","入队","目标落盘","凭据相符","停后落盘","停后回执","用时 ms"],"ssiiiiiic",cases,"停后统计包含改口和旧代次的最后一步，只要已由执行方接受，就可能继续生效。"),
 part("按实际应用  /  暂存含打开、写入和关闭；重开时间含首次保存",["应用","暂存重开","发布","未发布","旁路字段","保存 P50","保存 P95","重开 P50","重开 P95"],"siiiicccc",applications,"每次发布只改 1 个业务字段和 1 个凭据字段；旁路核对覆盖其他 34 格。不包含格式和应用元数据。"),
 part("停止后的时间  /  只计旧操作；改口时新目标的提交不列作旧效果",["场景","窗口","停后落盘","停后回执","仅回执迟到","落盘 P50","落盘 P95","回执 P50","判定"],"siiiicccs",cuts,"从停止记录算起，按处理事件顺序区分。应用侧 P95 取最近秩；六个样本的 P95 为最大值。")]))
for key,name in terms["inside"].items():
    for app in ("excel","word"):
        rows=[v for v in inside if v["case"]==key and v["app"]==app];times=[]
        for r in rows:
            t={e["stage"]:e["at"] for e in r["trace"]};times.append(t["staged"]-t["inside_app"])
        n=sum(r["published"] for r in rows);interrupt.append([name,app.capitalize(),len(rows),sum(r["reopened"] for r in rows),n,len(rows)-n,quant(times)[0],quant(times)[2],labels[rows[0]["status"]]])
for key,title in terms["receipts"].items():
    rows=[r for r in com["results"] if r["result"]==key];count=len(rows);review=sum(v["review"] for v in rows);late=sum(v["late"] for v in rows)
    follow.append([title,count,count/com["calls"],late,review,count-late,"只读","无","否"])
pages.append(page("101 独立对账","首步后按第二份文件的旧值决定写入、跳过或交还。回执关联须核实操作号、实例、代次、步骤、尝试、内容与实际读回。",[35,13,12,12,13,13,12,12,16],[
 part("多步与故障  /  退出指独立控制器退出；重送拒绝按重复保护检查的场次计",["场景","任务","退出","重送拒绝","超时","跳步","落盘","完成","预期"],"siiiiiiis",attempts,"明确拒绝且目标未变时才能另行授权再试一次。仅等待超时不构成重试理由。"),
 part("额外 24 个应用内中断  /  在已经修改内存单元格、尚未调用保存时触发",["约定","应用","任务","重开","发布","未发布","暂存 P50","暂存最大","判定"],"ssiiiiccs",interrupt,"这是独立的单步补测。时延包含屏障、停止或重新启动开销，不能作为 Office 本体处理速度。"),
 part("主模型回执试跑  /  264 条合成事件投影，在独立宿主校验",["输入结论","条数","占比","停后提交","需复核","非停后提交","入口","真实授权","可重发"],"sipiiisss",follow,"输入相符也不是业务完成证明。因试验只向探针传入有限事件，文件锁失败没有提交凭据时只显示在途。")]))
for batch,title in (("main","主测"),("repeat","复验"),("both","合计")):
    for mode,name in (("even","冷启动"),("ready","提前预热")):
        t=reports[batch][mode];timing.append([title+" · "+name,t["runs"],t["under100"],t["under100"]/t["runs"],*t["first"][:2],*t["inclusive"][:2],t["interruptions"]])
        costs.append([title+" · "+name,t["inputs"],t["accepted"],t["events"],t["tp"],t["errors"],t["miss"],*t["due"][:2]])
    for k,t in reports[batch]["deltas"].items():
        field={"first":"命令后","inclusive":"含准备","alert":"条件后"}[k];routes.append([title+" · "+field,t["n"],t["faster"],t["faster"]/t["n"],t["mean"],*t["ci"],t["n"]-t["faster"],"支持缩短" if t["ci"][1]<0 else "未确认"])
for key,title in (("speech","原参考"),("voice-check","校准组"),("drift","破坏组")):
    q=load(key)
    for name,z in q["summary"].items():
        voice.append([title+" · "+terms["speech"][name],24,z["tp"],z["miss"],60,z["fp"],z["echoFalse"],z["otherFalse"],z["labels"]])
pages.append(page("102 首响与插话","视觉计时在同一组内比较冷启与预热。离线中文识别器只输入合成语音，没有使用麦克风或触发真实工作流。",[35,12,12,13,13,13,13,14,14],[
 part("首次完整候选  /  保留预热成本，两路径均为匀帧 12 档，单位毫秒",["批次","窗口","≤100 ms","比例","命令 P50","命令 P95","含准备 P50","含准备 P95","长间隔"],"siipcccci",timing,"中位时延不含用户等待。长间隔按已接受帧的来源间距超过 120 ms 统计。"),
 part("条件至面板  /  按真正满足时间条件后的独立原生接收计算",["批次","输入","接受","应报","命中","错报","漏报","P50 ms","P95 ms"],"siiiiiicc",costs,"这是视觉观察与提醒，不含办公写入、物理显示或在线模型调用。"),
 part("配对均差  /  预热减冷启，窗口重采样 5,000 次，不以均值取代覆盖率",["批次 · 时钟","配对窗","更快","更快比例","均差 ms","区间下界","区间上界","其余","结论"],"siipcccis",routes,"区间上界小于零才记为支持缩短。条件后只在两路均完整命中的有事件窗口比较。"),
 part("中文语音离线对照  /  同一合成发音人，每路 24 个停止、48 个非停止、12 个纯播放反例",["输入 · 方法","应停","命中","漏停","不应停","误停","纯回声误停","其他误停","原词正确"],"siiiiiiii",voice,"原词正确共 72 个词。校准依赖前 512 ms 只有播报端。插话提前或路径变化时误停仍在，未启用实时命令。")]))
assert len(pages)==93 and pages[:90]==load("../application-proof/tables");save("tables",pages);print([sum(len(x["rows"]) for x in v["sections"]) for v in pages[-3:]])
