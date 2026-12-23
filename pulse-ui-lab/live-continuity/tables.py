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

import statistics as stats
pages=load("../continuous-evidence/tables");assert len(pages)==27
for old in pages[-3:]:old["description"]="第 22 版记录。"+old["description"]
parts=[("first","首批"),("second","复验")];summary=load("stress")
live=[];events=[];timing=[];method=[];sound=[];same=[];words=[];memory=[];stress=[]
order=load("plan")["live"]["cases"];titles=["平移","缩放","遮挡再现","重排","同形副本","控件重建","换绑记录","控件消失"]
voice=load("voice");matched=load("voice-matched");memory_data=load("memory")
for split,label in parts:
    v=load(split+"-results");d=v["summary"];rows=v["records"]
    live.append([label,d["n"],d["frames"],d["returned"],d["valid"],d["unsafe"],d["wrong"],d["straddle"],d["passed"]/d["n"]])
    timing.append([label,*d["latency"],*d["returnMs"],*d["stop"],*d["reentry"]])
    for key,title in zip(order,titles,strict=True):
        g=[r for r in rows if r["scene"]==key];assert len(g)==3
        aggregate=lambda field:sum(int(r[field]) for r in g)
        events.append([label+" · "+title,len(g),aggregate("passed"),aggregate("visible"),aggregate("paused"),aggregate("wrong"),aggregate("straddle"),
          sum(r["segments"]>1 for r in g),aggregate("passed")/len(g)])
    for m,name in [("full","固定原图"),("small","固定缩图"),("auto","首帧选尺"),("visual","仅视觉")]:
        allrows=[r["steps"][m] for r in rows];allowed=[r["steps"][m] for r in rows if not r["unsafe"]]
        n=sum(int(x["good"]) for x in allowed)
        method.append([label+" · "+name,len(allowed),n,n/len(allowed),sum(x["precise"] for x in allrows),
            stats.median(v["median"] for v in allrows),sum(r["scale"]=="full" for r in rows) if m=="auto" else "—",
            sum(r["scale"]=="small" for r in rows) if m=="auto" else "—",sum(r["steps"][m]["good"] for r in rows if r["scene"]=="occlusion")])
    for mode,tag in [("clean","原声"),("white","白噪"),("colored","带色"),("bursts","瞬态"),("hum","谐波")]:
        q=voice[split][mode];a,b,c=[q[n] for n in ["original","paired","supported"]]
        sound.append([label+" · "+tag,a["hit"],b["hit"],c["hit"],b["fp"],c["fp"],c["recall"],c["fpr"],c["correct"]-b["correct"]])
        z=matched[split][mode]["15"];u,w=z["raw"],z["filtered"];net=z["change"]
        same.append([label+" · "+tag,u["only"]["fp"],w["only"]["fp"],w["only"]["hit"]-u["only"]["hit"],net["win"],net["loss"],net["net"],*net["ci"]])
    for key,title in [("all","全部"),("steady","稳定"),("switch","切换"),("run","分段"),("random","随机")]:
        h=memory_data[split][key];memory.append([label+" · "+title,h["n"],h["last"],h["dynamic"],h["blend"],*h["ci"]["last"],*h["ci"]["dynamic"]])
for strength in ("18","6","0"):
    d=load("localized")["summary"][strength]
    for mode,title,wrong in [("vad","原活动","falseVAD"),("suppressed","抑噪活动","falseSteady"),("fallback","旧方案补缺","falseFallback"),("augmented","抑噪后补缺","falseAugmented")]:
        z=d[mode];words.append([strength+" dB · "+title,d["n"],z["detected"],z["iou"],z["half"],z["half"]/d["n"],z["left"],z["right"],d[wrong]])
for key,title in [("original","原片段"),("no-uia","无记录"),("pin-missing","缺标记"),("different-texture","换纹理"),("late","过期"),("duplicate","出现副本")]:
    g=[q for q in summary["checks"] if q["scenario"]==key]
    n=sum(x["resumed"] for x in g);wanted=len(g) if key=="original" else 0
    stress.append([title,len(g),wanted,n,len(g)-n,max(0,n-wanted),max(0,wanted-n),len(g)-abs(wanted-n),1-abs(wanted-n)/len(g)])
widths=[27,14,14,14,14,14,14,15,16]
pages.append(page("37 实时跟随","实测短时预览，不发动作；UIA 记录键与运行时实例均须一致，遮挡期间不输出位置。变更前采集、变更后到达的结果单列。",widths,[
 part("实际窗口  /  24 段应持续或重认，24 段应停止。每段至多 4 秒、48 帧",["批次","实采段","输入帧","返回状态","可续通过","停止通过","新帧误接","在途帧","符合率"],"siiiiiiip",live,
     "在途帧从变化前的画面估计，变化后才到达；返回状态包含暂停和重认。输入帧不含因 UIA 核对失败而拦截的图像。"),
 part("按场景  /  非空候选中心相对应用布局误差 ≤9 px；同形竞争不靠位置猜测",["场景","片段","符合预期","给出位置","暂停帧","新帧误接","在途帧","重认段数","符合率"],"siiiiiiip",events,
     "重认表示另起一个连续区段。停止类还要求在变化后 350 ms 内结束，不把首帧即失败算作停止成功。"),
 part("耗时 ms  /  均为 P50 与 P95，停止每批 12 段，重认每批只有 3 段",["批次","全程 50","全程 95","取完后 50","取完后 95","停 50","停 95","重认 50","重认 95"],"scccccccc",timing,
     "全程为抓图开始到本地给出结果，不含模型往返。停止与恢复以测试应用刷新完成为起点。小样本分位数不作时延承诺。")]))
pages.append(page("38 背景与活动","每批 56 条语音与 56 条未知，五条件共用录音。抑噪在显式回放中单列，不能将声学活动直接解释成命令。",widths,[
 part("独立新录音  /  旧配对与本轮抑噪配对，参数分别来自开发组",["批次 / 条件","原命中","旧命中","新命中","旧误报","新误报","新召回","新误报率","净增正确"],"siiiiippi",sound,
     "开发集与新留出均来自 FSD50K 官方 dev 的不重合子集；非官方评测。新条件较旧配对有损失，不能直接替换原输出。"),
 part("只改变滤波  /  同一 15 帧、0.34 弱支持门槛；前三个数字列为单独活动，其余为配对判断",["批次 / 条件","原误触","滤后误触","活动净增","改对","改错","净正确","区间下界","区间上界"],"siiiiiicc",same,
     "保持其他判据不变，区间按录音配对重采样。滤波不一定有利于已含语音和环境声音的复杂素材。"),
 part("定位  /  同底空白及 48 个合成词速组合，起止中位误差单位 ms",["条件 / 方法","有词","有交叠","平均 IoU","IoU≥0.5","达标率","起点误差","终点误差","空白误触"],"siidipcci",words,
     "活动覆盖整段也会与词段交叠。优先看时间交并比，空白误触不能忽略；已知词速的结果不能外推到任意真人语音。")]))
pages.append(page("39 重认与策略","三种尺度在同一批输入复算。恢复反例从实际遮挡窗口构造；长短期历史另用独立时间线模拟。",widths,[
 part("尺度与信号  /  每批 12 段有效场景，处理时间是单段帧中位数再取中位数",["方案","可跟段","全程可用","可用率","准位置帧","计算 ms","选原图","选缩图","遮挡续段"],"siipiciii",method,
     "此处不对已被来源拦截的帧补图。回放只给出算法成本，不能解释为实时全程延迟。仅视觉在失联后不重接。"),
 part("遮挡后能否重认  /  每个真实遮挡派生 5 种反例，不能合算成更多独立样本",["输入","片段","应重认","实际重认","未重认","误接","漏接","符合数","符合率"],"siiiiiiip",stress,
     "缺记录、超时、替换外观、存在相同副本都不跨断点。条件满足后单独建立新段，历史空白不补位置。"),
 part("模拟历史  /  代价越低越好，后四列为联合减上次、联合减动态的 95% 区间",["环境","轮数","上次 ms","动态 ms","联合 ms","对上次低","对上次高","对动态低","对动态高"],"siccccccc",memory,
     "每批 160 组 × 80 轮，按完整时间线重采样。联合方案未稳定优于上版动态窗口，保持实验。")]))
assert len(pages)==30
file=base/"tables.json"
if file.exists():assert load("tables")==pages
else:
    with file.open("x",encoding="utf8") as f:json.dump(pages,f,ensure_ascii=False,indent=1,allow_nan=False)
print([sum(len(s["rows"]) for s in p["sections"]) for p in pages[-3:]])
