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

pages=load("../adaptive-preview/tables");assert len(pages)==42
cfg=load("plan");stats=load("summary");groups=load("results")["groups"];actions=load("actions")["rows"];check=load("check-results")
labels={"auto":"自动轮询","60":"固定 60","event":"帧事件"};widths=[28,13,13,13,13,13,13,15,18]
overall=[];duration=[];bins=[];cost=[];quality=[];paired=[];stress=[];guard=[];ops=[]
def show(n,v):return [n,v["n"],v["captured"],v["hit"],v["timely"],v["late"],v["n"]-v["hit"],v["timely"]/v["n"],v["delay"][0] if v["delay"] else "—"]
for k,label in labels.items():
    r=stats[k];overall.append(show(label+" · 全部",r["all"]));overall.append(show(label+" · ≥33 ms",r["useful"]))
    cost.append([label,r["runs"],r["frames"],r["frames"]/r["runs"],r["setup"][0],r["setup"][1],r["cpu"][0],r["cpuSum"],r["private"][0]])
    quality.append([label,r["frames"],r["noise"]["n"],r["noise"]["captured"],r["false"],r["duplicates"],r["skipped"],r["conflict"],r["wrong"]])
    for b,name in [("first","首批"),("second","复验")]:
        for t in sorted((t for t in groups[b] if t["method"]==k),key=lambda x:x["seed"]):
            hits=sum(x["hit"] for x in t["events"]);timely=sum(x["timely"] for x in t["events"])
            paired.append([name+" · "+str(t["seed"])+" · "+label,len(t["events"]),t["frames"],hits,timely,t["false"],hits-timely,t["cpu"],t["setup"]])
for i,ms in enumerate(cfg["targets"]):
    for k,label in labels.items():
        duration.append(show(str(ms)+" ms · "+label,stats[k]["bins"][i]))
        bins.append(show(["<12","12–<25","25–<42","42–<75","≥75"][i]+" ms · "+label,stats[k]["real"][i]))
for t in groups["repeat"]:
    hits=sum(x["hit"] for x in t["events"]);timely=sum(x["timely"] for x in t["events"])
    stress.append(["第 "+str(t["passId"]+1)+" 轮",t["frames"],len(t["events"]),timely,hits-timely,len(t["events"])-hits,t["cpu"],t["private"],t["handles"]])
for i,t in enumerate(groups["guard"]+check):
    label=["普通短闪","中途撤销","静止画面","同形与无关变化","首帧已存在","窗口绑定改变"][t["variant"]]
    guard.append([("反例 · "+label if i<5 else "补测 · "+labels[t["method"]]+("撤销" if t["variant"]==1 else "")),t["frames"],t["out"],t["conflict"],t["false"],t["duplicates"],t["elapsed"],t["reason"],"符合" if t["valid"] else "未通过"])
for k,label in [("normal","正常"),("gone","立即消失"),("duplicate","同形副本"),("moved","移动重读"),("replace","换实例"),("cancel","撤销"),("frozen","画面冻结"),("noAck","无回执"),("lateAck","延迟回执"),("lateGone","二次检查前消失")]:
    rows=[r for r in actions if r["kind"]==k];assert len(rows)==2
    ops.append([label,len(rows),sum(len(r["final"]["events"]) for r in rows),sum(r["final"]["painted"] for r in rows),sum(len(r["final"]["ledger"]) for r in rows),
        sum(r["status"]=="verified" for r in rows),sum(r["status"]=="pending" for r in rows),sum(not r["outputs"] for r in rows),sum(len(r["outputs"])>1 for r in rows)])
ops.append(["合计",*[sum(r[i] for r in ops) for i in range(1,9)]])
head=["条件","事件数","有帧","已报告","及时","晚到","未报告","及时率","延迟 P50 ms"]
pages.append(page("52 短闪与时效","以图案出现后、消失前已发到面板的反馈为及时。晚到仍可作历史证据，不意味着图案仍在。",widths,[
 part("正式两批  /  各方法 150 次，其中计划 33–100 ms 的 90 次单列",head,"siiiiiipc",overall,
      "P50 是所有已报告事件的延迟中位数，包括晚到；漏读仍在及时率分母中。图案由应用绘制，非物理显示器发光时长。"),
 part("按目标时长  /  每组 30 次，25 个事件为同窗一轮，不当作独立窗口",head,"siiiiiipc",duration,
      "固定 60 与事件组在 33–100 ms 均及时 90/90。8 ms 的帧事件更常留下记录，但多数已晚于图案消失。"),
 part("按实际绘制区间再分组  /  左闭右开，末组 ≥75 ms",head,"siiiiiipc",bins,
      "使用真实绘制提交记录测得的时间区间，与上表复用同一批样本，不能将两组相加。")]))
pages.append(page("53 唤醒与负载","三种短闪观察入口在相同内容计划上顺序运行，颜色与形状判断相同。启动时间与观察期面板 CPU 分开。",widths,[
 part("资源与准备  /  每组 6 段 × 9 秒。CPU 仅计面板进程，内存 MiB",["路径","段数","总帧","帧 / 段","准备 P50","准备 P95","CPU P50","总 CPU ms","私有 P50"],"siicccccc",cost,
      "帧事件模式需要设备与采集会话，准备更慢、内存更高。只有所选窗口。CPU 不含桌面合成与 GPU 总开销。"),
 part("唤醒与真实目标  /  不相关的重绘也可让系统产生回调",["路径","已检查帧","干扰数","拍到干扰","误报","重复计数","跳过帧","冲突帧","分类错误"],"siiiiiiii",quality,
      "干扰包括同色异形、异色同形。冲突样本另见第 54 页。没有读到某一闪现的画面时无法靠重放找回。"),
 part("逐窗记录  /  每种方法 6 个种子，按批次和窗口独立比较",["批次 / 种子 / 方法","目标数","帧数","已报告","及时","误报","晚到","CPU ms","准备 ms"],"siiiiiicc",paired,
      "同种子是相同计划，不是完全相同的曝光或 GPU 队列。实测均保留首次准备成本。")]))
pages.append(page("54 持续与撤销","同一面板进程分 10 轮，每轮 60 秒独立授权。另列窗口失效、撤销和隔离浏览器动作回读。",widths,[
 part("累计十分钟  /  每轮 120 次计划闪现，面板资源在轮末取样",["顺序","帧数","目标数","及时","晚到","未报告","CPU ms","私有 MiB","句柄数"],"siiiiicci",stress,
      "不把十轮合并成一次授权。轮末计数用于排查漂移，不能证明长期无泄漏。"),
 part("独立负例和终版补测  /  观察到的合法出现和错误出现分开",["场景","帧数","出现","冲突帧","误触","重复","结束 ms","原因","结果"],"siiiiicss",guard,
      "首帧已有目标不计首次出现。撤销后不发布；窗口身份变化立即停止，未改用其他输入。"),
 part("独立受控浏览器  /  每种状态两种布局，历史计数不能当作操作授权",["条件","组数","点击","标记变化","有回执","核实","未决","拦截","二次读回"],"siiiiiiii",ops,
      "延迟回执再次只读核对，缺回执或画面冻结保持未决，均未重复点击。")]))
assert len(pages)==45
out=base/"tables.json"
if out.exists():assert load("tables")==pages
else:
    with out.open("x",encoding="utf8") as f:json.dump(pages,f,indent=1,ensure_ascii=False,allow_nan=False)
print([sum(len(s["rows"]) for s in p["sections"]) for p in pages[-3:]])
