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

pages=load("../live-advisors/tables");assert len(pages)==15
for old in pages[-3:]:old["description"]="第 18 版记录。"+old["description"]
panel=[];types=[];paired=[];stricter=[];hints=[];aligned=[];alignedDiff=[];clips=[];more=[];position=[]
for key,tag in [("first","首批"),("second","复验")]:
    r=load(key+"-panel");g=load(key+"-guard");feedback=load(key+"-hints-score");trial=load(key+"-align-score")
    for arm,name in [("fixed80","固定"),("periodic","旧周期"),("auto","自动")]:
        x=r["native"]["arms"][arm]
        panel.append([tag+" · "+name,x["reads"],x["events"],x["timely"],x["timely"]/x["events"],x["ok"],x["miss"],x["cost"],x["p95"]])
    for s,label in [("colored","改色"),("reverse","反向移位"),("jump","换速暂失"),("unrelated","无关动画")]:
        b=r["conditions"][s];a=b["arms"];u=a["auto"];f=a["fixed80"];z=a["periodic"]
        types.append([tag+" · "+label,u["events"],f["timely"],z["timely"],u["timely"],u["timely"]-f["timely"],b["tracked"],b["decisions"],b["tracked"]/b["decisions"]])
    for ref,name in [("fixed80","固定"),("periodic","旧周期")]:
        d=r["native"]["comparisons"]["auto-"+ref];v=d["timelyPP"]
        paired.append([tag+" · 自动 / "+name,d["gain"],d["loss"],d["gain"]-d["loss"],v["delta"],*v["ci95"],d["cost"]["delta"],r["native"]["arms"]["auto"]["invalid"]])
    for arm,name in [("auto","两次"),("guard","三次")]:
        a=g["conditions"]["unrelated"]["arms"][arm];b=g["native"]["arms"][arm]
        stricter.append([tag+" · "+name,a["tracked"],a["reads"],a["tracked"]/a["reads"],b["events"],b["timely"],b["timely"]/b["events"],b["ok"],b["cost"]])
    for group,name in [("aligned","对齐"),("late","迟到"),("wrong","错源"),("silent","无提示"),("clutter","非目标区域"),("flash","一闪而过")]:
        d=feedback["groups"][group];a=d["auto"];f=d["fixed"];e=d["event"]
        hints.append([tag+" · "+name,a["events"],f["timely"],e["timely"],a["timely"],a["timely"]-f["timely"],a["event"],a["reads"],a["cost"]])
    for arm,name in [("fixed","固定"),("event","事件双速"),("initial","最初策略"),("restore","只归位"),("aim","只校时"),("auto","校时再归位")]:
        a=trial["arms"][arm];f=trial["arms"]["fixed"]
        aligned.append([tag+" · "+name,a["reads"],a["events"],a["timely"],a["timely"]/a["events"],a["timely"]-f["timely"],a["hit"],a["event"],a["cost"]])
    for ref,name in [("fixed","固定"),("initial","最初策略"),("event","事件双速")]:
        d=trial["compared"][ref];alignedDiff.append([tag+" · 对"+name,d["gain"],d["loss"],d["net"] if "net" in d else d["gain"]-d["loss"],*d["by50pp"],d["cost"][0],"是" if d["by50pp"][1]>0 else "否"])
for dataset,label in [("fresh","回顾"),("new","本轮")]:
    data=load(dataset+"-voice")
    for cond,mode in [("clean","原声"),("noise","加噪")]:
        m=data[cond];title=label+mode
        for k,name in [("prior","第 18 版"),("local","局部窗"),("rescue","只补拒答")]:
            a=m[k];clips.append([title+" · "+name,a["voice"],a["hit"],a["hit"]/a["voice"],a["precision"],a["unknown"],a["unknownFP"],a["unknownFP"]/a["unknown"],a["correct"]])
        d=m["added"];more.append([title,m["priorTotal"],m["fusedTotal"],d["gain"],d["loss"],d["net"],*d["ci"],m["rescuedUnknownAll"]])
for snr in ["18","6"]:
    src=load("onsets")["summary"][snr]
    for k,name in [("raw","检测窗"),("refined","能量细化")]:
        r=src[k];position.append([snr+" dB · "+name,src["n"],r["detected"],r["iou"],r["half"],r["half"]/src["n"],r["left"],r["right"],src["false"]])
widths=[25,14,14,14,14,14,15,15,15]
pages.append(page("25 自动采样","按目标格的实际变化决定是否跟随。计分从亮起到读数发布，50 ms 内且没有过期才算及时。",widths,[
    part("主试验   /   两批 × 16 组 × 3 种策略，共 96 次实采",["批次 / 方案","读取帧","事件数","及时数","及时率","有效命中","漏检","代价 ms","命中 P95"],"siiipiicc",panel,
         "同额度，实际帧数可不同。代价含漏检罚 300 ms，P95 仅统计命中。窗口内不执行点击。"),
    part("自动减对照   /   同一组事件的补回和反向丢失，区间按整组重采样",["批次 / 对照","补回","反向丢失","净增","差值 pp","下界 pp","上界 pp","代价差 ms","误读"],"siiicccci",paired,
         "pp 表示百分点。正值表示更多及时命中。误读不包括判定为跨亮起边界而放弃的帧。"),
    part("四种画面   /   每批每类 4 组，后三列只看自动方案",["批次 / 条件","目标数","固定及时","旧版及时","自动及时","较固定净增","跟随建议","实际读数","跟随比"],"siiiiiiip",types,
         "无关动画中仍会偶然进入跟随。跟随比是采样建议次数占比，不是业务误触或识别准确率。"),
    part("额外 48 次实采   /   增加一次确认，能否少误跟随且保住命中？",["批次 / 确认","误跟随","无关读数","误跟随比","全部目标","及时数","及时率","有效命中","代价 ms"],"siipiipic",stricter,
         "误跟随只看与目标无关的动画，及时率按本组全部目标数计算。两批均未满足事前保护条件。")]))
pages.append(page("26 提示校时","首轮暴露迟到与成本变化带来的反向漏读。补充试验换用独立种子，比较只校时、只归位和两者合用。",widths,[
    part("初版   /   每类 60 条，每条两个目标，所有路径 13 读",["批次 / 场景","目标","固定及时","双速及时","初版及时","较固定净增","事件分支","读取帧","代价 ms"],"siiiiiiic",hints,
         "相关提示还需同时看到所选格的变化。迟到、错源、无提示、非目标格四类在本组没有触发。"),
    part("独立复验   /   以 114 ms 为参考提前量，扣除提示已经过去的时间",["批次 / 方案","读取帧","目标","及时数","及时率","较固定净增","有效命中","事件分支","代价 ms"],"siiipiiic",aligned,
         "归位：临时移动一次观察后，下一次尽量回到原有节拍。事件双速默认在每一步都运行，不能把调用次数与命中混同。"),
    part("校时再归位减对照   /   一批只要没有同时胜过固定与初版，就只保留回放",["批次 / 对照","补回","反向丢失","净增","差值 pp","下界 pp","上界 pp","代价差 ms","下界 > 0"],"siiiccccs",alignedDiff,
         "复验相对初版及时率差的下界小于零。实际自动预览只记录匹配提示，不能凭它提前操作。")]))
pages.append(page("27 语音区间","二分类：语音命中和未知被误判为语音。多类补救另表，避免把识别为其它声音的误报混入人声误报。",widths,[
    part("局部窗与整段   /   只补拒答是研究对照，正式工具保留原标签",["组别 / 方法","语音数","命中","召回率","精确率","未知数","误为语音","人声误报率","二类正确"],"siippiipi",clips,
         "回顾 = 第 18 版留出；本轮 = 新编号和摘要。原声与 12 dB 叠噪共用相同录音。"),
    part("多类计分   /   仅在第 18 版返回未知时补语音，按录音配对",["组别","原正确","补后正确","补回","反向丢失","净增","下界","上界","多类误报"],"siiiiiiii",more,
         "最后一列为未知被判成任一已知类别的条数，前表只统计误判为语音。"),
    part("合成词插入   /   两档信噪比各 48 条，另各有 48 条同背景空白",["信噪比 / 方法","有词片段","有交叠","平均 IoU","IoU ≥ 0.5","达标率","起点误差","终点误差","空白误报"],"siidipcci",position,
         "IoU = 时间交集 ÷ 并集，漏检计零；起止误差仅在交叠样本取中位数，单位 ms。不是自然口语逐词标注。")]))
assert len(pages)==18
file=base/"tables.json"
if file.exists():assert load("tables")==pages
else:
    with file.open("x",encoding="utf8") as f:json.dump(pages,f,indent=1,ensure_ascii=False,allow_nan=False)
print(len(pages),[sum(len(s["rows"]) for s in p["sections"]) for p in pages[-3:]])
