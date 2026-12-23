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
pages=load("../frame-integrity/tables");assert len(pages)==54
cfg=load("plan");summary=load("summary");groups=load("results");check=load("check-results");main=groups["first"]+groups["second"]
labels=dict(zip(cfg["methods"],cfg["labels"],strict=True));res=["540p","1440p","2160p"]
widths=[29,13,13,13,13,13,13,15,15]
overall=[];moves=[];by_size=[];neg=[];source=[];timing=[];cpu=[];edge=[];shifts=[];style=[]
for m,label in labels.items():
    q=summary["methods"][m];t=q["total"];runs=[r for r in main if r["method"]==m]
    overall.append([label,t["n"],t["timely"],t["confirmed"],t["confirmed"]/t["n"],q["moved"]["n"],q["moved"]["confirmed"],q["unexpected"],q["unknown"]])
    for d,v in zip(cfg["shifts"],q["shifts"],strict=True):
        moves.append([str(d)+" px · "+label,v["n"],v["notified"],v["timely"],v["late"],v["miss"],v["confirmed"],v["confirmed"]/v["n"],v["delay"][0] if v["notified"] else "—"])
    for i,title in enumerate(res):
        a=summary["sizes"][i][m];v=a["total"]
        by_size.append([title+" · "+label,v["n"],v["notified"],v["timely"],v["late"],v["miss"],v["confirmed"],v["confirmed"]/v["n"],v["delay"][0]])
    source.append([label,q["notifications"],t["notified"],q["unexpected"],q["unknown"],q["accepted"],t["confirmed"],q["bad"],q["rejected"]])
    timing.append([label,*t["wait"][:2],*t["delay"][:2],t["receive"][0],t["markedMs"][0],*t["receiptMs"][:2]])
    median=lambda field:statistics.median(r[field][0] for r in runs)
    cpu.append([label,q["frames"],median("cadence"),median("capture"),median("processing"),q["cpu"],q["memory"][0],q["ambiguous"],q["changed"]])
    assert t["early"]==q["duplicate"]==q["foreign"]==0
for i,title in enumerate(cfg["negatives"]):
    vals=[summary["methods"][m]["negatives"][i] for m in labels]
    rows=[n for r in main for n in r["negative"] if r["method"]=="two" and n["mode"]==2+i]
    neg.append([title,len(rows),*vals,vals[1]-vals[3],sum(n["frames"] for n in rows),sum(n["veto"] for n in rows)])
for r in check:
    title={0:"双参照",1:"停止",2:"停用",3:"删除参照",4:"首帧缺参照",5:"宽高比变化",6:"降亮度＋参照移位"}[r["variant"]]
    reason={"sampleGeometry":"比例不符","sampleReference":"缺少参照","cancelled":"已撤销","ruleChanged":"已失效","end":"结束"}.get(r["reason"],r["reason"])
    count=sum(e["confirmed"] for e in r["details"])
    edge.append([res[r["size"]]+" · "+title,r["frames"],r["notifications"],r["accepted"],count,r.get("unexpected",0),r["unknown"],r["notifications"]-count,reason])
inputs=load("samples")["all"]
for target,names,field,where in [(shifts,[str(i)+" px" for i in range(13)],"shift",lambda x:x["style"]==0),
        (style,["原样","左右镜像","上下翻转","旋转 90°","局部遮挡","3 px 细线遮挡","统一变暗","低反差","反色","小幅噪声","仅换色调","换成其他图案"],"style",lambda x:x["shift"]==0)]:
    for i,label in enumerate(names):
        g=[r for r in inputs if r[field]==i and where(r)]
        counts=[sum(r["state"]=="present" and r["radius"]==rad for r in g) for rad in (0,2,4,6,8)]
        target.append([label,8,*counts,sum(r["state"]=="ambiguous" and r["radius"]==6 for r in g),sum(r["state"]=="absent" and r["radius"]==6 for r in g)])
head=["位移 / 方式","有效目标","目标通知","及时","晚到","无对应","完整确认","确认率","通知 P50"]
pages.append(page("64 示范与位移","从预览学得一处图案，按相同计划在三种尺寸的独立应用复用。位移以处理画面的横、纵偏移绝对值计。",widths,[
 part("两批实窗  /  每路 96 个有效目标，其中 72 个有位移，另有 48 次干扰",["观察方式","有效目标","及时","完整确认","确认率","移动目标","移动确认","干扰通知","未归属"],"siiipiiii",overall,"固定位置只查原框，其余三路在原位周围横纵各 ±6 px 内搜索。移动确认和干扰通知采用不同分母。"),
 part("按位移  /  有效目标包含 16、33、66 和 100 ms 四种计划曝光",head,"siiiiiipd",moves,"无对应 = 目标数 − 可归属通知数。通知时延单位为毫秒，无对应样本记为横线。"),
 part("按分辨率  /  同一示范，三个独立客户区尺寸",["尺寸 / 方式",*head[1:]],"siiiiiipd",by_size,"三个尺寸都为 16:9。客户区比例和图标相对位置变动时，应重新选择示范。移动按处理图像素计算。")]))
repeat=[]
for n in range(1,5):
    sub=[t for t in load("sensitivity") if t["confirmFrames"]==n and t["method"]=="two"]
    hit=sum(t["hits"] for t in sub);short=sum(t["short"] for t in sub);noise=[m for t in sub for m in t["noise"]]
    repeat.append([str(n)+" 帧",96,hit,short,48,hit-short,len(noise),noise.count(7),noise.count(9)])
pages.append(page("65 参照与干扰","可归属干扰、有效通知、应用标记和完整确认分别统计。真实应用回执仅存在于自有测试程序。",widths,[
 part("干扰分类  /  各路收到的可核实干扰通知，最右两列只看双参照",["干扰类型","每路次数","固定位置","位移搜索","一处参照","两处参照","减少次数","可核帧数","参照拒绝帧"],"siiiiiiii",neg,"减少次数为位移搜索减双参照。前两路没有检查参照；远处遮挡并未触及这三处图案。"),
 part("来源核验  /  先确定发出通知时的图案，再看应用读回",["方式","原通知","有效目标","干扰通知","未归属","应用标记","完整确认","坏码帧","应用拒绝"],"siiiiiiii",source,"原始通知包含有效目标、干扰和未归属事件。应用标记只有在原图案和后续像素均可核对时才计确认。"),
 part("分段时间  /  从目标出现至各阶段的累计耗时，毫秒",["方式","取帧 P50","取帧 P95","通知 P50","通知 P95","收到 P50","标记 P50","回读 P50","回读 P95"],"sdddddddd",timing,"各列按可核实到该阶段的事件计时；不要将分位数相加。"),
 part("观察成本  /  每路六窗，面板累计 CPU 毫秒，私有内存为 MiB",["方式","检查帧","间隔 P50","读图 P50","处理 P50","CPU 合计","内存 P50","相似帧","参照拒绝帧"],"sidddccii",cpu,"处理从图像准备好至发送前，含匹配、测试元数据与组包。间隔、读图和处理均先按窗取中位数。"),
 part("同帧序列离线重放  /  双参照按 1–4 帧确认。这里只统计能对上原始目标的触发，不推算应用回执",["确认要求","目标总数","核对触发","短时触发","短时目标","长时触发","干扰通知","参照均缺","远处遮挡"],"siiiiiiii",repeat,"计划 16 和 33 ms 合为短时组。离线重放没有让应用重新绘制，不能推断换策略后的实际确认率。")]))
head=["输入","图案数","半径 0","半径 2","半径 4","半径 6","半径 8","6 px 相似","6 px 未见"]
pages.append(page("66 识别边界","960 组原生合成试验与 9 个终版实窗分列。相似但不确定时中断判定。",widths,[
 part("对角位移  /  各半径下判为匹配的图案数，横纵均移动相同距离",head,"siiiiiiii",shifts,"半径限定搜索位置。采样后轮廓仍可能相同，因此不保证超出半径 1 像素就能拒绝。"),
 part("形变与替换  /  不位移时，8 种图案各自实跑",head,"siiiiiiii",style,"对称图案镜像后仍可能相同。此表只记录响应，不将所有非原样输入视为错误。原样与上表 0 px 为同一组。"),
 part("终版复验  /  同一套示范重开后使用，独立于主测",["尺寸 / 条件","帧数","通知","标记","回读确认","干扰通知","未归属","未确认","结果"],"siiiiiiis",edge,"未确认 = 原始通知 − 完整确认。撤销不能收回此前送达另一进程的通知。失效时不沿用旧示范。")]))
assert len(pages)==57
out=base/"tables.json"
if out.exists():assert load("tables")==pages
else:
    with out.open("x",encoding="utf8") as f:json.dump(pages,f,indent=1,ensure_ascii=False,allow_nan=False)
print([sum(len(s["rows"]) for s in p["sections"]) for p in pages[-3:]])
