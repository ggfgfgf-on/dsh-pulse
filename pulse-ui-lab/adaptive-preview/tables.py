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

pages=load("../fast-preview/tables");assert len(pages)==39
cfg=load("plan");summary=load("summary");data=load("results")["groups"];api=load("capture-api");actions=load("actions");replay=load("replay")
names={"fixed30":"固定 30","fixed60":"固定 60","auto":"自动"};scene=["静止起动","多次启停","短遮挡","持续运动","慢窗","切页","缺失","主动停止","阻塞"]
widths=[28,14,14,14,14,14,14,14,16]
coverage=[];issue=[];shift=[];splits=[];pairs=[];apis=[[],[]];memory=[];timeline=[];guard=[];marks=[]
for group,scope in [("all","全部"),("intermittent","间歇")]:
    for k,label in names.items():
        q=summary[group][k];tag=scope+" · "+label
        coverage.append([tag,q["n"],q["starts"],q["feedback"],q["hz"],q["visible"],q["paused"],q["wrong"],q["cpu"][0]])
        issue.append([tag,q["first"][0],q["first"][2],q["wake"][0],q["wake"][1],q["moves"][0],q["moves"][1],q["lat"][1],q["late"]])
for key in ("first","second"):
    for i in range(4):
        g={v["method"]:v for v in data[key] if v["index"]==i};t=g["auto"];r=g["fixed60"]
        pairs.append([("首批" if key=="first" else "复验")+" · "+scene[i],g["fixed30"]["starts"],r["starts"],t["starts"],1-t["starts"]/r["starts"],
                      *[t["rateCounts"][str(x)] for x in (15,30,60)],t["switches"]])
for record in api["cases"]:
    q=record["summary"];kind={"WGC":"WGC","PrintWindow":"完整内容","ClientOnly":"客户区"}[q["method"]]
    apis[int(q["source"]=="composed")].append([str(q["height"])+"p · "+kind,q["attempts"],q["valid"],q["attempts"]-q["valid"],q["setup"],
        q["draw"][0] if q["draw"] else "—",q["read"][0] if q["read"] else "—",*(q["total"][:2] or ["—","—"])])
for v in data["guard"]:
    why={"end":"到时","scene":"场景变化","missing":"未找到","cancelled":"撤销","gap":"断流","stale":"过期"}[v["reason"]]
    guard.append([scene[v["index"]]+" · "+names[v["method"]],v["starts"],v["feedback"],v["load"],v["wrong"],v["late"],v["elapsed"],why,"符合" if v["passed"] else "复核"])
for v in replay["verify"]:
    guard.append(["终版 · "+scene[v["index"]],v["starts"],v["feedback"],v["load"],v["wrong"],v["late"],"—","撤销" if v["reason"]=="cancelled" else "到时","符合" if v["passed"] else "复核"])
long=data["long"][0]
for t,n,fast,lat in long["segments"]:
    sub=[v for v in long["path"] if t*1000<=v["a"]<(t+6)*1000]
    timeline.append([str(t)+"–"+str(t+6)+" 秒",n,n/6,sum(v["hz"]==15 for v in sub),sum(v["hz"]==30 for v in sub),fast,*lat])
for m in long["memory"]:
    t=m["age"];current=[p for p in long["path"] if p["end"]<=t]
    memory.append(["面板进程",t/1000,m["privateBytes"]/1048576,m["working"]/1048576,m["handles"],m["gc"],m["cpu"],len(current),sum(p["hz"]==60 for p in current)])
labels={"ordinary":"普通标记","moving":"移动后复核","duplicate":"同形副本","changed":"换实例","expired":"已过期","cancelled":"已撤销","recovered":"失联后候选","lost-receipt":"缺记录回执","frozen":"画面冻结","repeat":"重复请求","version":"版本变化","lost-ack":"丢通知"}
for op,label in labels.items():
    rows=[t for t in actions["rows"] if t["op"]==op];assert len(rows)==10
    marks.append([label,len(rows),sum(t["marks"] for t in rows),sum(t["pixels"] for t in rows),sum(t["logged"] for t in rows),
        *[sum(t["state"]==s for t in rows) for s in ("verified","pending","withheld")],sum(t["inputs"] for t in rows)])
marks.append(["合计",*[sum(row[col] for row in marks) for col in range(1,9)]])
pages.append(page("49 自动调速","在已选窗口上按可见变化和取图耗时调整频率。每段 6 秒，共 24 段；间歇组是其中 18 段，不重复计数。",widths,[
 part("取帧与实际反馈  /  每帧最多两个位置。CPU 是每段面板进程用时中位数，单位 ms",["分组 / 方法","观察段","取图次数","反馈帧","反馈 Hz","有位置","暂停数","错框","CPU P50"],"siiiciiic",coverage,
      "每个方法有 8 段，间歇子集各 6 段。节省量按实际启动取图次数计算，不把预算上限当作实际采样数。"),
 part("响应代价  /  起动为从静止开始移动，运动为持续移动中的约 12 像素位移，单位 ms",["分组 / 方法","首回 P50","首回最大","起动 P50","起动 P95","运动 P50","运动 P95","单帧 P95","在途框"],"sccccccci",issue,
      "首回从已预览时发出命令开始。位移等待要求事后新采样且确实读到新画面。运动与起动是两组事件。"),
 part("逐场景对照  /  取图直接比较；右侧三个建议档位仅按已发布状态统计",["场景","固定 30","固定 60","自动取图","节省比","15 档","30 档","60 档","切换数"],"siiipiiii",pairs,
      "百分比相对固定 60 档。持续运动时的节省有限；若重视突然启动后的第一帧，固定 60 档更合适。")]))
header=["客户区 / 接口","尝试","有效","未通过","设置 ms","绘制 P50","读取 P50","总计 P50","总计 P95"]
pages.append(page("50 窗口采集","独立小程序只采自己的窗口，按每次绘制的序号、位置与远端标记核验。WGC 是 Windows Graphics Capture，未替换插件默认接口。",widths,[
 part("普通 GDI 画面  /  2560×1600 显示器，4K 超出可见范围；每组合计划 24 次，不含首帧",header,"siiiccccc",apis[0],
      "连续失败提前结束。4K 下 WGC 预热和两次正式检查均未通过，标为无有效值，不能按零延迟看待。"),
 part("全缓冲合成窗  /  先提交整张像素，再用同一批序号和布局做逐帧核验",header,"siiiccccc",apis[1],
      "总计从重绘返回到收到正确图像，含等待和缩样；读取为调用或 GPU 映射环节，不含绘制。完整内容和客户区分别使用 PrintWindow 的 3 与 1 标志。"),
 part("负载与权限  /  独立实测和终版补测分列",["条件 / 入口","取图次数","反馈帧","限速建议","错框","在途框","结束 ms","原因","结果"],"siiiiicss",guard,
      "窗口变慢仍响应时降速，彻底断流则停止。撤销在第 4 次反馈后触发。结束时间为观察段总时长。")]))
pages.append(page("51 持续与回读","一次 60 秒的自动观察，每 6 秒分段。另有 120 组独立原生测试画布事务，只改程序自己的临时状态。",widths,[
 part("连续运行  /  调度建议次数与真正发出的反馈分开核对；时延单位 ms",["区间","反馈","反馈 Hz","15 档","30 档","60 档","单帧 P50","单帧 P95","最大"],"siciiiccc",timeline,
      "每 6 秒改变运动方式。表中是一个连续进程的一次读数，不等价于十次独立试验。"),
 part("进程观测  /  内存 MiB，CPU 为累计毫秒，仅统计面板",["进程","时刻 秒","私有内存","工作集","句柄数","二代 GC","CPU ms","累计反馈","60 档累计"],"sccciicii",memory,
      "仅记录本次观测，不据此证明长时间运行永无泄漏。首次采样在约 4 秒处。"),
 part("临时画布  /  先识别并重新读取当前像素，再执行一次标记，独立检查图像与回执",["条件","组数","标记","图像变化","已记账","核实","未决","拦截","鼠键输入"],"siiiiiiii",marks,
      "缺图像或回执不重发。旧实例、失效版本、歧义、过期、撤销和再次找到的候选均不得提交。")]))
assert len(pages)==42
out=base/"tables.json"
if out.exists():assert load("tables")==pages
else:
    with out.open("x",encoding="utf-8") as f:json.dump(pages,f,indent=1,ensure_ascii=False,allow_nan=False)
print([sum(len(s["rows"]) for s in p["sections"]) for p in pages[-3:]])
