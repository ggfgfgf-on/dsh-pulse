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
pages=load("../direct-readback/tables");assert len(pages)==48
cfg=load("plan");report=load("summary");groups=load("results");check=load("check-results");runs=groups["first"]+groups["second"]
labels=dict(zip(cfg["methods"],cfg["labels"],strict=True));res=["540p","1080p","1440p","2160p"]
widths=[29,13,13,13,13,13,13,15,15]
overall=[];by_time=[];by_size=[];latency=[];resource=[];detail=[];integrity=[];guards=[];confirm=[]
def line(title,q):return [title,q["n"],q["notified"],q["timely"],q["early"],q["late"],q["miss"],q["confirmed"],q["confirmed"]/q["n"]]
for n,field in [("全部","total"),("8–16 ms","short"),("33–66 ms","longer")]:
    for m,label in labels.items():overall.append(line(n+" · "+label,report["methods"][m][field]))
for i,width in enumerate(cfg["durations"]):
    for m,label in labels.items():by_time.append(line(str(width)+" ms · "+label,report["methods"][m]["bins"][i]))
for i,label in enumerate(res):
    for m,mode in labels.items():by_size.append(line(label+" · "+mode,report["sizes"][i][m]["total"]))
for m,label in labels.items():
    q=report["methods"][m];t=q["total"];g=[r for r in runs if r["method"]==m];median=lambda field:statistics.median(r[field][0] for r in g)
    latency.append([label,*t["wait"][:2],*t["delay"][:2],t["receive"][0],t["markedMs"][0],*t["receiptMs"][:2]])
    resource.append([label,q["runs"],q["frames"],q["frames"]/q["runs"],median("cadence"),median("capture"),q["cpu"],q["memory"][0],q["setup"][0]])
    integrity.append([label,q["notifications"],t["notified"],q["appAccepted"],q["notifications"]-t["notified"],q["bad"],q["wrong"],q["skipped"],t["confirmed"]])
    for r in sorted(g,key=lambda y:y["seed"]):
        a=measures(r["details"])
        detail.append([str(r["seed"])+" · "+label,r["frames"],r["notifications"],a["notified"],r["notifications"]-a["notified"],a["timely"],a["confirmed"],r["cadence"][0],r["cpu"]])
cases=["中途停止","规则停用","同形冲突","画面变化 ≥3%","连续 2 帧","冷却 700 ms","图案消失"]
for r in groups["guard"]:
    emitted=r["notifications"];verified=sum(e["confirmed"] for e in r["details"])
    guards.append([cases[r["variant"]-1],r["frames"],emitted,verified,r["conflicts"],r["cooling"],emitted-verified,r["reason"],"仅通知" if r["variant"]==7 else "含回执"])
for i in [2,3]:
    for m,mode in labels.items():
        a,b=[next(r for r in check if r["method"]==m and r["size"]==i and r["variant"]==v) for v in (0,5)]
        x,y=measures(a["details"]),measures(b["details"])
        confirm.append([res[i]+" · "+mode,x["timely"],y["timely"],a["bad"],b["bad"],a["n"],x["confirmed"],y["confirmed"],x["confirmed"]-y["confirmed"]])
head=["方式 / 条件","目标数","归属通知","及时","提前","晚到","无对应通知","已确认","确认率"]
pages.append(page("58 持续重绘","按应用绘制区间核算及时通知，再核对测试应用的标记与回读。不完整或无法归属的通知不计成功。",widths,[
 part("连续背景  /  32 个独立窗口、512 次目标，分长短组复看",head,"siiiiiiip",overall,"每条路径 128 个目标。确认率以所有目标为分母；无对应通知 = 目标数 − 有可归属通知的目标数。"),
 part("目标时长  /  按计划毫秒数分组，实际曝光起止判分",head,"siiiiiiip",by_time,"4 ms 为窗口采集的最小更新间隔请求，并非固定采样周期。快照有缺口时，不能只按发出次数判断。"),
 part("按尺寸  /  两个独立相位，每路每尺寸各 32 个目标",head,"siiiiiiip",by_size,"局部均是客户区左上四分之一。测试窗提交完整缓冲区，超屏应用及其他绘制引擎需要另测。")]))
pages.append(page("59 通知与回执","耗时从应用提交图案开始。面板 CPU 仅计观察期，间隔和读回先按窗取中位数。时间单位为毫秒。",widths,[
 part("等待与反馈  /  各阶段到达时刻，均相对第一次出现",["方式","取帧 P50","取帧 P95","通知 P50","通知 P95","收到 P50","标记 P50","回读 P50","回读 P95"],"sdddddddd",latency,"各列条件不同。等待统计采到的目标，通知统计可归属通知，回读只统计确认样本；不可相加。"),
 part("开销  /  每窗 6 秒；内存为私有 MiB，准备含首帧",["方式","窗口数","检查帧","帧 / 窗","间隔 P50","读回 P50","CPU 合计","内存 P50","准备 P50"],"siicddccc",resource,"短间隔可能增加 CPU 负担。不同尺寸共用同一时间协议，面板 CPU 不含窗口绘制进程、GPU 或整机能耗。"),
 part("逐窗核对  /  原通知为规则实际发出次数，未归属另列",["种子 / 方式","检查帧","原通知","可归属","未归属","及时","已确认","间隔 P50","CPU ms"],"siiiiiidc",detail,"同编号是同一计划，不是同一帧。每个目标均独立等候应用回执与后续像素，未确认时不重发。")]))
pages.append(page("60 规则与边界","原始通知、应用标记及回读分开。七组反例和 16 个附加窗口不加入主测分母。",widths,[
 part("完整性  /  原帧标记不完整、状态不符和跳帧分别计数",["方式","原通知","可归属","应用标记","未归属","坏码帧","状态差异","跳帧","已确认"],"siiiiiiii",integrity,"应用标记含无法归属的通知；只有原始目标、标记与像素全部对应才算确认。坏码帧和状态差异是帧数。"),
 part("边界试验  /  停用和中途停止前各有一次有效触发",["场景","检查帧","通知","已确认","冲突帧","冷却略过","未确认","结束原因","路径"],"siiiiiiss",guards,"图案消失仅报告状态，未接应用回执。冲突、冷却、取消与规则停用按各自语义核对。"),
 part("追加 16 窗  /  单帧与双帧确认；末列为单帧减双帧",["尺寸 / 方式","单帧及时","双帧及时","单帧坏码","双帧坏码","各目标数","单帧确认","双帧确认","确认差"],"siiiiiiii",confirm,"两帧匹配要等新的画面，可能丢失很短的提示。是否连续确认按任务决定，单次不得反复触发。")]))
assert len(pages)==51
out=base/"tables.json"
if out.exists():assert load("tables")==pages
else:
    with out.open("x",encoding="utf8") as f:json.dump(pages,f,indent=1,ensure_ascii=False,allow_nan=False)
print([sum(len(s["rows"]) for s in p["sections"]) for p in pages[-3:]])
