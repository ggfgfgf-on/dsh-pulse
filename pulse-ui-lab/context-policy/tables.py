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
pages=load("../policy-learning/tables");assert len(pages)==66
cfg=load("plan");fit=load("history");summary=load("summary");results=load("results");checks=load("check-results");shadow=load("shadow");paired=load("paired")["profiles"]
groups={"first":"常规","second":"慢速","drift":"中途变慢"};names=cfg["labels"];cells={"light":"常规 · 轻","medium":"常规 · 中","heavy":"常规 · 重","slow":"较慢"}
why={"selected":"采用","margin":"收益不足","split":"多数未改善","same":"基线最优","sparse":"种子不足","holdout":"留出未改善","range":"超范围","interference":"开头有目标或异常","clock":"时钟无效","gap":"跳帧","stale":"过期","warming":"样本不足","unavailable":"模型不可用","drift":"漂移"}
arms=[];gates=[];folds=[];pairedRows=[];split=[];fail=[];counts=[];cost=[];times=[];tryouts=[];stress=[];clock=[];revoke=[];stages=[]
widths=[29,14,14,14,14,14,14,14,17]
main=[r for g in groups for r in results[g]];assert len(main)==54
for k,w in cfg["profiles"].items():
    label=w["name"];f=fit["fitted"][k];cv=fit["validation"][k];p=paired[k];scores=p["risks"];current=scores[k];old=scores[p["baseline"]]
    folds.append([label,cfg["baselines"][k],cv["baseline"],cv["score"],cv["score"]-cv["baseline"],current["total"],old["total"],current["total"]-old["total"],"达标" if p["passed"] else "未达标"])
    for c,title in cells.items():
        q=f[c];gates.append([label+" · "+title,q["windows"],q["seeds"],q["best"],q["budgetMs"],q["gain"],q["held"],q["wins"],why[q["reason"]]])
    for m in cfg["anchors"]:
        v=scores[m];pairedRows.append([label+" · "+names[m],current["total"],v["total"],current["total"]-v["total"],v["low"],v["high"],v["wins"],v["ties"],"最佳固定" if p["bestFixed"]==m else "上版" if p["baseline"]==m else "固定"])
    for g,group in groups.items():
        rs=[r["context"] for r in results[g] if r["method"]==k];assert len(rs)==3
        use=sum(bool(r["selected"]) for r in rs);rollback=sum(bool(r["revertedAt"]) for r in rs)
        split.append([label+" · "+group,3,use,3-use,rollback,sum(r.get("observedStop",{}).get("reason")=="drift" for r in rs),current[g],old[g],current[g]-old[g]])
    for mode,title in [("baseline","上版"),("guarded","有门槛"),("candidate","仅按拟合")]:
        v=shadow["summary"][k][mode];tryouts.append([label+" · "+title,54,v["selected"],v["reverted"],v["changed"],v["miss"],v["bad"],v["unknown"],v["cost"]])
    for g,label2 in groups.items():
        z=shadow["batches"][g][k];v=z["candidate"];prior=z["baseline"];stages.append([label+" · "+label2,prior["cost"],z["guarded"]["cost"],v["cost"],v["cost"]-prior["cost"],v["selected"],v["reverted"],v["miss"]-prior["miss"],v["bad"]-prior["bad"]])
for k,title in names.items():
    q=summary["methods"][k];t=q["total"];l=q["losses"];rows=[x for x in main if x["method"]==k]
    assert t["n"]==144 and not (t["early"] or q["duplicate"] or q["foreign"])
    arms.append([title,t["n"],t["confirmed"],t["confirmed"]/t["n"],q["bins"][0]["confirmed"],t["n"]-t["confirmed"],q["unexpected"],q["unknown"],t["delay"][0]])
    fail.append([title,l["noFrame"],l["noNotice"],l["late"],l["notMarked"],l["noReadback"],t["n"]-t["confirmed"],t["confirmed"],t["n"]])
    counts.append([title,q["notifications"],t["notified"],q["unexpected"],q["unknown"],t["timely"],q["accepted"],t["confirmed"],q["rejected"]])
    times.append([title,*t["wait"][:2],*t["delay"][:2],t["receive"][0],t["markedMs"][0],*t["receiptMs"][:2]])
    cost.append([title,q["frames"],statistics.median(x["processing"][0] for x in rows),q["cpu"],q["memory"][0],q["single"],q["reviewed"],q["recovered"],q["skipped"]])
for v,title in [(11,"长过渡"),(12,"范围外")]:
    for k in ("legacy","speed"):
        rows=[r for r in checks if r["variant"]==v and r["method"]==k];assert len(rows)==3
        q=aggregate(rows);t=q["total"];stress.append([title+" · "+names[k],t["n"],t["confirmed"],t["confirmed"]/t["n"],q["limit"],q["unexpected"],q["unknown"],sum(x["context"]["reason"]=="range" for x in rows) if k=="speed" else "—",t["receiptMs"][0] if t["confirmed"] else "—"])
for v,title in [(1,"停止"),(2,"停用"),(3,"删除参照"),(4,"缺参照"),(5,"比例不符")]:
    rs=[r for r in results["guard"]+checks if r["variant"]==v];assert len(rs)==2
    vals=[sum(r[key] for r in rs) for key in ("frames","notifications","accepted","unknown","refused")] 
    revoke.append([title,len(rs),*vals,sum(x["confirmed"] for r in rs for x in r["details"]),"失效" if v>3 else "停止"])
pages.append(page("76 情境选择","先按第 35 版预算运行。只有启动帧合格且所在环境的收益通过验证，才允许换档。负差值表示代价较低，不能跨任务偏好比较。",widths,[
 part("三种任务  /  留出时每次排除整个种子；实测部分列出独立重开差异",["任务偏好","初始 ms","留出基线","留出策略","留出差值","新窗代价","上版新窗","实际差值","胜出门槛"],"sidddddds",folds,"历史重放估计送达。新窗要求应用接收、写入和像素回读。没有实际换档时，独立开窗的差异不能归因于策略。"),
 part("历史门槛  /  增益为基线减候选，正值表示候选较好。多数按独立种子计算，非窗口数。",["偏好 / 环境","历史窗","种子","拟合 ms","采用 ms","拟合增益","留一增益","改善种子","决定"],"siiiiddis",gates,"至少 3 个种子、平均改善至少 1 分、过半数种子改善，且留一重选的平均改善为正，才有资格换档。"),
 part("各批实窗  /  每偏好每批独立测试三个尺寸；中途检测到漂移不等于已换档",["任务 / 批次","窗口","换档","原值","撤回","原值遇漂移","情境代价","上版代价","差值"],"siiiiiddd",split,"初始值来自第 35 版，少漏为 16 ms，均衡和少扰为 22 ms。按每百计划事件计分。"),
 part("三种固定对照  /  九对窗口、整对重采样 5,000 次，差值为情境减固定",["任务 / 对照","情境代价","对照代价","差值","下界","上界","较低窗","持平窗","对照"],"sdddddiis",pairedRows,"区间取 2.5% 与 97.5% 分位。三批均须比上版好、区间上界为负、实际换档且同帧也改善，才报稳定获益。")]))
pages.append(page("77 漏失与回读","三批 × 三种尺寸 × 六种策略，共 54 窗。相同参数也独立采样。按目标是否显示、通知和应用提交划分失败阶段。",widths,[
 part("每路 144 个目标与 72 次干扰  /  计划 16 ms 的短目标为 36 个",["策略","目标","完整确认","确认率","短时确认","未确认","干扰通知","未归属","通知 P50"],"siipiiiid",arms,"未确认 = 目标数减完整回读数。干扰按来源计数，通知晚到不归干扰。"),
 part("逐层归因  /  前五项互斥，按证据链中最早缺失的环节计一次",["策略","无可核帧","无通知","晚到","未标记","无回读","未确认","完整确认","目标数"],"siiiiiiii",fail,"无可核帧表示没有能关联此清晰目标的来源，不能直接归因于图案识别。未标记包括及时通知到达应用时已消失。"),
 part("双重核实  /  原始图案来源不能用应用接受替代",["策略","通知","目标通知","干扰通知","未归属","及时通知","应用标记","像素确认","应用拒绝"],"siiiiiiii",counts,"应用拒绝按真实拒绝回执计。来源不明不算完整确认。"),
 part("时延  /  从自绘应用提交目标完成起算，毫秒",["策略","取帧 P50","取帧 P95","通知 P50","通知 P95","接收 P50","标记 P50","回读 P50","回读 P95"],"sdddddddd",times,"分位数分母按实际可核实阶段计，不能累加。"),
 part("每路九窗的实际开销  /  CPU 累计毫秒，私有内存 MiB",["策略","帧数","处理 P50","CPU 合计","内存 P50","单帧","复查","疑似恢复","跳帧"],"sidcciiii",cost,"CPU 仅计观察面板，不含独立应用、GPU 或系统整体；恢复包含在复查中。")]))
pages.append(page("78 回放与漂移","同输入回放只估算时序。仅按拟合的对照只忽略历史收益门槛，仍检查时钟与图案；没有向应用发送新消息。",widths,[
 part("同一组来源帧  /  每行 54 窗、864 个有效目标、432 次干扰。改变窗指触发序号改变的窗口。",["偏好 / 判定","窗口","换档","撤回","改变窗","估计漏失","坏通知","未归属","估计代价"],"siiiiiiid",tryouts,"坏通知包括干扰、重复和来源不明。上版和带门槛在同一时序上的差异才说明换档产生了影响。"),
 part("按批次  /  每偏好每批 18 窗。差值和增减均为仅按拟合减上版。",["偏好 / 批次","上版","有门槛","仅拟合","拟合差值","拟合换档","拟合撤回","漏失增减","坏通知增减"],"sddddiiii",stages,"送达时间按收帧后 0.35 ms 估计，候选的换档与撤回都是离线重放。"),
 part("独立补测  /  长残缺与开头就很慢的环境分列，各路有 24 次干扰",["负载 / 策略","有效目标","完整确认","确认率","疑似超限","干扰通知","未归属","超范围窗","回读 P50"],"siipiiiid",stress,"开头帧距超出历史支持时保留原预算。长过渡计划残缺 50–88 ms 后显示清晰目标 66 ms。"),
 part("撤销前后  /  每个场景在两个阶段独立执行",["操作","窗口","帧数","已发通知","应用标记","未归属","拒绝启动","完整确认","状态"],"siiiiiiis",revoke,"撤销后已发出的消息仍可能完成标记，未取得后续画面不算完整确认。")]))
assert len(pages)==69
out=base/"tables.json"
if out.exists():assert load("tables")==pages
else:
    with out.open("x",encoding="utf8") as f:json.dump(pages,f,indent=1,ensure_ascii=False,allow_nan=False)
print([sum(len(s["rows"]) for s in p["sections"]) for p in pages[-3:]])
