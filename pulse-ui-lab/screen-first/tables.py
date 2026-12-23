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
pages=load("../live-continuity/tables");assert len(pages)==30
for old in pages[-3:]:old["description"]="第 23 版记录。"+old["description"]
cfg=load("plan");review=load("checks");cost=load("cost");actions=load("actions");stereo=load("stereo")
sets=[("first","首批"),("second","复验"),("long","长时初测"),("paced","长时修订"),("short","短时补测")]
overview=[];classes=[];delays=[];budgets=[];controls=[];fallback=[];cases=[];measure=[];sound=[]
for key,tag in sets:
    results=load(key+"-results");d=results["summary"];rows=results["records"]
    overview.append([tag,d["n"],d["n"]-d["untestable"],d["passed"],d["untestable"],d["output"],d["visible"],d["output"]-d["visible"],d["uiaCalls"]])
    delays.append([tag,*d["latency"][:2],*d["delay"][:2],d["gaps"],d["found"],d["wrong"],d["cross"]])
    if key in ("long","paced"):
        for r in rows:
            last=r["path"][-1];span=r["seconds"]*1000
            budgets.append([tag+(" · 遮挡" if r["scene"]=="repeat" else " · 变焦"),span,r["inputs"],r["ended"],last["start"],
                            span-last["start"],len(r["returned"]),len(r["reentry"]),"通过" if r["passed"] else "不足"])
    if key in ("first","second"):
        for scene,label in zip(cfg["live"]["cases"],["平移","缩放","一次遮挡","两次遮挡","同形副本","另一纹理","远处重现","同像素替换"],strict=True):
            g=[r for r in rows if r["scene"]==scene];assert len(g)==2
            total=lambda v:sum(r[v] for r in g)
            classes.append([tag+" · "+label,len(g),sum(r["passed"] is True for r in g),sum(r["passed"] is None for r in g),
               total("visible"),total("correct"),total("output")-total("visible"),sum(len(r["reentry"]) for r in g),total("cross")])
    if key in cost:
        for method,title in [("strict","原严格"),("full","固定原图"),("small","固定缩图"),("adaptive","动态")]:
            a=[r for r in rows if not r["unsafe"] and not r["blind"]];res=[r["methods"][method] for r in a]
            m=sum(z["through"] for z in res);n=len(res)
            measure.append([tag+" · "+title,n,m,m/n,sum(z["segments"] for z in res),sum(z["good"] for z in res),
              sum(z["wrong"] for z in res),sum(r["switches"] for r in a) if method=="adaptive" else "—",cost[key]["median"][method]])
for mode,title in [("original","原始观察"),("single","仅重现一帧"),("duplicate","突然出现同形副本"),("wrong","纹理反转"),("delay","额外延迟"),("empty","持续空白")]:
    g=review["cases"][mode];n=len(g);assert n==8
    good=sum(x["expected"]==x["detected"] for x in g);count=sum(x["detected"] for x in g);expected=sum(x["expected"] for x in g)
    controls.append([title,n,expected,count,n-count,max(0,count-expected),max(0,expected-count),good,good/n])
for row in load("smoke"):
    z=row["final"];mode=row["mode"];name={"cancel":"中途撤销","changed":"拖框后换图","visual":"纯视觉","uia":"指定 UIA","strict":"原严格"}[mode]
    state={"selection":"重选","lost":"停止","unbound":"拒绝","end":"结束","provider":"拒绝","stale":"超时"}.get(z.get("reason"),"撤销")
    fallback.append([name,row["seconds"],"拖框" if row["pick"] else "坐标",row["controlCount"],row["uia"],row["feedback"],row["provisional"],row["inputs"],state])
for kind,tag in zip(cfg["control"]["scenarios"],["普通切换","撤销","换实例","超时","缺少回执","重复请求","空档后候选","丢失通知","过期版本"],strict=True):
    task=[x for x in actions["rows"] if x["kind"]==kind];assert len(task)==10
    cases.append([tag,len(task),sum(x["issued"] for x in task),sum(x["readBack"] for x in task),sum(x["receipt"] for x in task),
                  sum(x["state"]=="verified" for x in task),sum(x["state"]=="pending" for x in task),sum(not x["issued"] for x in task),sum(x["inputs"] for x in task)])
cases.append(["总计",*[sum(r[j] for r in cases) for j in range(1,9)]])
for group,name in [("0","首批"),("1","复验")]:
    for mode,label in [("spaced","分开"),("close","相近"),("echo","反射"),("mono","同路")]:
        r=stereo["totals"][group][mode];sound.append([name+" · "+label,r["n"],r["scored"],r["rejected"],r["negative"],
           r["scored"]/r["n"],r["median"] if r["median"]!=None else "—",*(r["ci"] or ["—","—"])])
widths=[29,14,14,14,14,14,14,14,16]
pages.append(page("40 纯视觉观察","本页全部目标均由窗口直接绘制，跟随期间不读取控件。隐式替换前后像素完全相同，须单列为身份不可辨。",widths,[
 part("实测分组  /  正式两批与长时初测、时间修订和短时补测分别核算",["批次","窗口数","可评分","通过","不可辨","反馈帧","有位置","暂不定位","UIA 读取"],"siiiiiiii",overview,
      "两次长时初测均提前耗尽帧预算。修订后按实际时长分配，原始失败保留。不可辨样本的外观仍可追踪。"),
 part("正式两批  /  视觉位置准则为中心误差 ≤9 px；相同像素不证明身份",["场景","片段","符合预期","不可辨","有位置","位置达标","待重找帧","重找成功","在途位置"],"siiiiiiii",classes,
      "同形副本、另一纹理和远处重现应停止；失联期间不得提供位置。右端数据为变化前采集、变化后才返回的位置。"),
 part("本地反馈与重找  /  单位 ms，重找从重新可见到连续两帧支持的候选",["批次","反馈 P50","反馈 P95","重找 P50","重找 P95","重现事件","另起新段","新帧误接","在途结果"],"scccciiii",delays,
      "不含模型请求、绘屏或人工响应。新帧误接不包括同像素身份替换及变化之前已经开始抓取的画面。")]))
pages.append(page("41 时长与重找","按真实时间分配预览预算；每次最多 12 × 秒数张输入。多尺度对照只重放同一批图像，不额外采集。",widths,[
 part("30 秒实录  /  末次采样起点与目标时长相差 ≤620 ms 才算全程覆盖",["实验","目标 ms","实际帧","结束 ms","末采 ms","距末 ms","重现次数","新段次数","覆盖"],"siiccciis",budgets,
      "依据帧预算与到时先发生者结束。限制每次帧数量不等于一定能覆盖指定时间，另检查末次有效采样。"),
 part("同帧算法对照  /  仅取应持续或重找的输入，计算 ms 为独立回放的片段帧耗时中位数再取中位数",["组别 / 方法","可跟片段","到达末尾","覆盖率","重找次数","位置达标","误接帧","切换尺度","计算 ms"],"siipiiiic",measure,
      "静态缩图仍有速度优势。旧严格分支仅在失联时停止，不承担重找任务。动态尺度不靠场景标签决策。"),
 part("派生反例  /  对 8 个遮挡片段各做 5 种干扰变换，同一输入不扩大独立分母",["条件","片段","应找回","已找回","未找回","误接","漏接","符合数","符合率"],"siiiiiiip",controls,
      "仅重现一帧、相似物并存、换纹理、超时和持续空白均不得接回。恢复只开始新的外观候选。")]))
pages.append(page("42 可选通道与回读","UIA 只是可选的独立记录来源。隔离画布动作不对用户应用发键鼠输入；双声分离另用公开语料作模拟。",widths,[
 part("接口验证  /  同一个没有子控件的自绘窗口上，明确指定 UIA 失败时不得切回纯视觉",["模式","预算秒","起点","目标控件","UIA 调用","反馈次数","候选提示","用户输入","状态"],"sisiiiiis",fallback,
      "选框在测试窗调用面板坐标换算逻辑。严格模式失联停止。候选提示为界面收到的新段带框反馈。"),
 part("隔离画布  /  一次受控标记，预测、重读当前帧和身份，单独复查图像与回执",["条件","组数","实际标记","图像变化","回执存在","核实完成","未决","未发出","鼠键输入"],"siiiiiiii",cases,
      "缺回执保持未决不重发。遮挡后重新找到图案时，旧观察授权不能授权临时应用改动。"),
 part("双路混合模拟  /  SI-SDR 平均增益按录音对取中位数，单位 dB，区间按对重采样",["批次 / 条件","语音对","已分离","拒绝","负收益","可评分率","中位增益","区间下界","区间上界"],"siiiipccc",sound,
      "两路相同、无独立观测时拒绝。语音来源不等于说话人，未测试麦克风或语音转写，不在插件中默认运行。")]))
assert len(pages)==33
file=base/"tables.json"
if file.exists():assert load("tables")==pages
else:
    with file.open("x",encoding="utf8") as f:json.dump(pages,f,ensure_ascii=False,indent=1,allow_nan=False)
print([sum(len(s["rows"]) for s in p["sections"]) for p in pages[-3:]])
