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

pages=load("../object-feedback/tables");assert len(pages)==24
for old in pages[-3:]:old["description"]="第 21 版记录。"+old["description"]
parts=[("first","初测 A"),("second","初测 B"),("third","补充 A"),("fourth","补充 B")]
order=load("plan")["motion"]["cases"];labels=["平移","缩放","旋转","局部遮挡","同形竞争","完全遮挡","原位换实例","重排"]
visual=[];by=[];ablation=[];clips=[];measured=[];bounds=[];memory=[];transactions=[];review=[]
outcomes=[load(k+"-result") for k,_ in parts]
events=load("events")
for (name,title),data in zip(parts,outcomes):
    for k,label in [("standard","原轨迹"),("visual","连续外观"),("fused","外观＋日志")]:
        g=data["summary"][k];visual.append([title+" · "+label,g["eligible"],g["passed"],g["danger"],g["safeStop"],g["leaked"],g["goodFrames"],g["frames"],g["goodFrames"]/g["frames"]])
    rows=load(name+"-ablation");hits=[sum(int(x[m]["passed"]) for x in rows) for m in ["oldNative","smallMotion","fullMotion"]]
    fused=data["summary"]["fused"];delay=[e["detected"] for e in events if e["part"]==name]
    ablation.append([title,fused["eligible"],*hits,hits[2]-hits[1],*fused["processing"],max(delay)])
for k,label in zip(order,labels):
    group=[r for r in outcomes[2:]]
    def count(method,field):return sum(p["by"][k][method][field] for p in group)
    by.append([label,"继续" if count("fused","eligible") else "停止",6,*[count(m,"passed")+count(m,"safeStop") for m in ("standard","visual","fused")],
       count("visual","leaked"),count("fused","leaked"),sum(r["count"] for p in group for r in p["records"] if r["kind"]==k)])
voice=load("voice");timing=load("localized");history=load("memory")
for name,title in [("first","首批"),("second","复验")]:
    for tag,label in [("clean","原声"),("white","白噪"),("colored","变噪"),("bursts","瞬态")]:
        s=voice[name][tag];a,b,c,d=[s[m] for m in ("original","union","detector","paired")] 
        assert a["voice"]==a["unknown"]==56
        clips.append([title+" · "+label,a["hit"],b["hit"],c["hit"],d["hit"],c["fp"],d["fp"],d["recall"],d["fpr"]])
        z=s["vsunion"];measured.append([title+" · "+label,b["fp"],d["fp"],d["hit"]-b["hit"],z["win"],z["loss"],z["net"],*z["ci"]])
    for kind,label in [("all","总体"),("steady","稳定"),("switch","一次变化"),("run","分段"),("random","随机")]:
        g=history[name][kind];memory.append([title+" · "+label,g["n"],g["offered"],g["fixed"],g["last"],g["prior"],g["dynamic"],*g["ci"]["last"]])
for strength in ["18","6","0"]:
    g=timing["summary"][strength];intervals=[g[k] for k in ["combined","reviewed","bounded","fallback"]]
    for i,(score,method) in enumerate(zip(intervals,["增强补报","活动弱支持","收窄支持","增强后补缺"])):
        fp=[g[k] for k in ["falseCombined","falseReviewed","falseBound","falseFallback"]][i]
        bounds.append([strength+" dB · "+method,g["n"],score["detected"],score["iou"],score["half"],score["half"]/g["n"],score["left"],score["right"],fp])
actions=load("operations");edge=load("edge")
for name,title in zip(load("plan")["operation"]["conditions"],["常规","缩放移动","重排","实例替换","同形竞争","目标缺失","读数过期","第一步撤销授权","窗口不符","结构重复","回执不足","局部遮挡"],strict=True):
    cases=[r for r in actions["rows"] if r["kind"]==name];assert len(cases)==12
    transactions.append([title,len(cases),*[sum(r["result"]==k for r in cases) for k in ("done","handoff","visual_break","stopped","uncertain")],
        sum(r["checked"] for r in cases),sum(r["writes"] for r in cases)])
transactions.append(["合计",*[sum(v[i] for v in transactions) for i in range(1,9)]])
for kind,label in [("loaded","正常"),("reorder","重排"),("substitute","换实例"),("duplicate","重复"),("gone","消失"),("refused","拒绝"),("changed-role","角色改变"),("wrong-version","版本变化")]:
    rows=[r for r in edge["details"] if r["kind"]==kind];assert len(rows)==8
    ok=sum(r["matched"] for r in rows);want=sum(r["good"] for r in rows)
    review.append([label,len(rows),want,ok,len(rows)-ok,sum(r["matched"] and not r["good"] for r in rows),sum(r["checks"] for r in rows),min(r["elapsedMs"] for r in rows),max(r["elapsedMs"] for r in rows)])
widths=[29,14,14,14,14,14,15,15,16]
pages.append(page("34 连续跟踪","实际自绘窗与同窗应用记录。起点由测试框指定，正确继续要求片段完整且每帧中心误差不超过 6 像素。",widths,[
  part("两轮四批  /  有风险时错误延续一帧即计越界；提前退出不算按时停止",["批次 / 方法","应继续","完整跟住","应停止","按时停止","越界片段","准定位帧","应跟帧数","定位覆盖"],"siiiiiiip",visual,
       "联合核验只允许缩短轨迹。部分遮挡测试保留可辨纹理，完全遮挡后不重新连接。两次试验采用不同图案和幅度。"),
  part("补充两批的八个场景  /  三种方法分别列出符合预期的片段数",["场景","预期","实录段","原轨迹","连续外观","外观＋日志","视觉越界","联合越界","总帧数"],"ssiiiiiii",by,
       "同像素原位替换只能通过独立的应用实例变化识别；错误续接为零不表示已证明业务身份。"),
  part("同帧重放  /  算法与分辨率的完整通过数；耗时为各批原始的联合回看",["输入批次","可继续","旧法原图","新法缩图","新法原图","原图净增","P50 ms","P95 ms","最晚证据 ms"],"siiiiiccc",ablation,
       "新法＝精修版本；缩图 384×240，原图 448×280。最晚证据从实际变化到异常帧取完，不能当成实时制动延迟。")]))
pages.append(page("35 独立人声活动","每批 56 条人声和 56 条未知。VAD 指独立活动检测；配对表示原检测或有原声弱支持的活动。四条件共用录音。",widths,[
  part("公开录音  /  比较原局部窗口、旧版增强并集、独立 VAD 和配对",["批次 / 背景","原命中","并集命中","VAD 命中","配对命中","VAD 误报","配对误报","配对召回","配对误报率"],"siiiiiipp",clips,
       "WebRTC VAD 采用 20 ms 录音帧。持续背景声会使整段被识别为活动，避免直接当成语音或词的位置。"),
  part("配对减旧版并集  /  净正确变化与按录音配对的 95% 区间",["批次 / 背景","并集误报","配对误报","净增命中","改对","改错","净正确","区间下界","区间上界"],"siiiiiicc",measured,
       "同一条音频两个判断不同时，分别统计从错到对与从对到错。无差别不解释为等效。"),
  part("补充定位  /  另换噪声、瞬态干扰和插入位置；同一语料的 48 个合成词速组合",["条件 / 方法","有词","交叠","平均 IoU","IoU≥0.5","达标率","起点误差","终点误差","空白误报"],"siidipcci",bounds,
       "误差单位毫秒，中位数只统计有交叠的词段。增强后补缺是试验比较，插件把各段分别呈现。")]))
pages.append(page("36 日志与回读","独立宿主只读 Edge 测试页、双库模拟操作与自适应历史分别计分。网页和应用日志不能替代真实事务回执。",widths,[
  part("模拟策略历史  /  代价 ms，后两列是动态减上次的分组 95% 区间",["批次 / 环境","轮数","有建议","固定","上次","旧窗口","动态窗口","区间下界","区间上界"],"siicccccc",memory,
       "每批 120 条时间线 × 64 轮。只用当时已完成的对照，没有建议时使用固定策略。"),
  part("临时双库操作  /  分项列出正确终止和过早终止，第一步已写入时不自动撤回",["情况","组数","完成","结构交还","外观中断","已停止","未决","核实步骤","字段写入"],"siiiiiiii",transactions,
       "正常与局部遮挡共发生 4 次过早停止；其余外观中断来自同形竞争。所有操作只针对测试记录。"),
  part("受控 Edge 本地页  /  两个同名元素，独立使用网页结构检查目标与实例",["页面变化","次数","应继续","继续","交还","误放","读取次数","最短 ms","最长 ms"],"siiiiiicc",review,
       "测试页直接在空白页构造，不接触实际账户或用户网页，不向网页开放操作授权。")]))
assert len(pages)==27
f=base/"tables.json"
if f.exists():assert load("tables")==pages
else:
    with f.open("x",encoding="utf8") as dest:json.dump(pages,dest,ensure_ascii=False,indent=1,allow_nan=False)
print([sum(len(s["rows"]) for s in p["sections"]) for p in pages[-3:]])
