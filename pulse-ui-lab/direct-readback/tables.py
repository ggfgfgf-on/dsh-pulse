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
pages=load("../event-wake/tables");assert len(pages)==45
cfg=load("plan");stats=load("summary")["methods"];groups=load("results")["groups"];checks=load("check-results");filters=load("filter")
labels=dict(zip(cfg["methods"],cfg["labels"],strict=True));widths=[28,13,13,13,13,13,13,15,17]
overall=[];bins=[];batches=[];cost=[];timing=[];paired=[];edge=[];fast=[];same=[]
def count(label,v):return [label,v["n"],v["captured"],v["reported"],v["timely"],v["late"],v["miss"],v["timely"]/v["n"],v["delay"][0] if v["delay"] else "—"]
for section,group in [("全部","total"),("8–16 ms","short"),("33–100 ms","longer")]:
    for k,label in labels.items():overall.append(count(section+" · "+label,stats[k][group]))
for i,value in enumerate(cfg["widths"]):
    for k,label in labels.items():bins.append(count(str(value)+" ms · "+label,stats[k]["bins"][i]))
for k,label in labels.items():
    q=stats[k];m=q["total"]
    timing.append([label,*[p[0] for p in m["parts"]],m["delay"][0],m["delay"][1],q["reads"][0],q["reads"][1]])
    cost.append([label,q["frames"],q["screened"] if k in ("direct","roi") else "—",q["screened"]/q["frames"] if k in ("direct","roi") else "—",q["skip"],q["cpu"],q["private"][0],q["setup"][0],q["setup"][1]])
for g,name in [("first","首批"),("second","复验")]:
    for mode,label in labels.items():
        rows=sorted((r for r in groups[g] if r["method"]==mode),key=lambda x:x["seed"]);assert len(rows)==3
        ev=[e for r in rows for e in r["events"] if e["width"]<=16]
        d=statistics.median(e["delay"] for e in ev if e["reported"]);hits=sum(e["reported"] for e in ev);t=sum(e["timely"] for e in ev)
        batches.append([name+" · "+label,len(ev),sum(e["captured"] for e in ev),hits,t,hits-t,len(ev)-hits,t/len(ev),d])
        for r in rows:
            seq=r["events"];hits=r["hits"];ok=sum(e["timely"] for e in seq)
            paired.append([str(r["seed"])+" · "+label,len(seq),r["frames"],hits,ok,r["false"],hits-ok,statistics.median(r["reads"]),r["cpu"]])
cases={0:"目标组",1:"中途停止",2:"全程静止",3:"同形及异形",5:"窗口改名",8:"全在框外",9:"目标触边",10:"框内外各一",11:"框内两个"}
for g,rows in [("主测",groups["guard"]),("补测",checks)]:
    for r in rows:
        boundary=sum(t[2]=="boundary" for t in r["trace"])
        edge.append([g+" · "+(labels[r["method"]] if not r["variant"] else cases[r["variant"]]),r["frames"],r["hits"],r["conflicts"],boundary,r["false"],r["hits"]-r["false"],r["reason"],"符合" if r["valid"] else "待查"])
for k,label in enumerate(["极少同色点","单个目标","两个候选","同色方形","稀疏同色噪点","小尺寸色块"]):
    rows=[e for e in filters if e["kind"]==k];skipped=sum(r["screened"] for r in rows)
    a,b=[statistics.median(r[key] for r in rows) for key in ("old","current")]
    fast.append([label,len(rows),skipped,len(rows)-skipped,sum(r["expected"]!=r["actual"] for r in rows),a,b,b-a,"少耗时" if b<a else "多耗时"])
for r in groups["pair"]:
    same.append([labels[r["method"]],r["paired"],r["bytes"],r["mismatch"],r["windows"][0],r["windows"][1],r["sync"][0],r["sync"][1],"一致" if not r["mismatch"] else "待查"])
offset=load("offset");same.append(["偏移 · 334×215",offset["pairs"],offset["bytes"],offset["diff"],"—","—","—","—","一致" if not offset["diff"] else "待查"])
head=["方式 / 条件","目标数","有帧","已反馈","及时","晚到","漏报","及时率","反馈 P50 ms"]
pages.append(page("55 直接读回","同一内容计划轮换四条路径。及时要求在应用提交消失画面前发出反馈；历史计数不能替代即时反应。",widths,[
 part("全部与长短曝光  /  先比较及时率，再看漏读与晚到",head,"siiiiiipc",overall,"每路六个 9 秒窗口，150 次提示。全部、短组和长组是同批样本的分解，不能加总。"),
 part("五档逐组比较  /  按计划时长分组，按真实曝光起止判分",head,"siiiiiipc",bins,"时延只统计已经发布的目标，包括晚到。8 ms 仍有漏读，实际显示器点亮时长未测。"),
 part("按批次复核  /  每批各 30 次短闪（8、16 ms）",head,"siiiiiipc",batches,"同窗提示相关，不能把 150 次闪现当成 150 个独立窗口。原帧事件仍为默认，另可明确指定直接读回。")]))
pages.append(page("56 分段与资源","分开核对软件窗口绘制、采集、像素就绪、本地判断与发出反馈。时间单位为毫秒。",widths,[
 part("已报告目标的阶段中位耗时  /  末两列改为全部采集帧",["方式","取帧前","像素就绪","本地处理","发出反馈","总 P50","总 P95","全帧读 P50","全帧读 P95"],"sdddddddd",timing,"各段独立求中位数，不相加。像素就绪包括读回和转换；本地处理包括判定与夹具记录。"),
 part("面板开销  /  6 窗合计与各窗中位数。私有内存 MiB",["方式","检查帧","初筛跳过","初筛占比","跳帧","CPU 合计","私有 P50","准备 P50","准备 P95"],"siipicccc",cost,"初筛数据只由直接路径上报。准备从请求到采集起点，面板 CPU 不含 GPU、桌面合成器或宿主其他进程。"),
 part("24 窗原始摘要  /  同一编号表示同一内容计划",["种子 / 方法","目标数","检查帧","已反馈","及时","误报","晚到","读回 P50","CPU ms"],"siiiiiidc",paired,"比较方法时需同时检查目标出现相位和读回时间。对照窗口按计划顺序分别运行。")]))
pages.append(page("57 边界与初筛","冻结版与终版补测分开，检查触边、重复、撤销、同帧像素和分类开销。",widths,[
 part("局部唯一性与撤销  /  主测触边按冲突处理，终版另列触边",["条件","检查帧","报告数","冲突帧","触边帧","误报","有效报告","停止原因","结果"],"siiiiiiss",edge,"框外同形不参与判断。框内两个与裁切边缘均不当作唯一出现。停止前可能已有合法报告。"),
 part("同像素对照  /  新旧分类耗时，单位微秒，正差表示变慢",["输入","样本数","跳过","完整判断","误判","旧版 P50","本版 P50","差值 μs","变化"],"siiiicccs",fast,"初筛仅能提前判定目标颜色像素不足。出现候选时多一次计数可能更慢，不能把读回优化算成分类加速。"),
 part("同张 GPU 纹理  /  逐字节核对 BGRA。参考时间为毫秒",["范围","对照帧","字节数","差异","位图 P50","位图 P95","同步 P50","同步 P95","结论"],"siiidddds",same,"逐帧核对会增加额外开销，不进入主测速率分母。同步参考仅供一致性验证，正式路径使用有界等待。")]))
assert len(pages)==48
out=base/"tables.json"
if out.exists():assert load("tables")==pages
else:
    with out.open("x",encoding="utf8") as f:json.dump(pages,f,indent=1,ensure_ascii=False,allow_nan=False)
print([sum(len(s["rows"]) for s in p["sections"]) for p in pages[-3:]])
