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

pages=load("../auto-observe/tables");assert len(pages)==18
for old in pages[-3:]:old["description"]="第 19 版记录。"+old["description"]
primary=[];pairs=[];scenes=[];sim=[];handoff=[];transfer=[];sound=[];extras=[];words=[]
voice=load("voice-results")
for key,tag in [("first","首批"),("second","复验")]:
    panel=load(key+"-panel");ab=load(key+"-ablation");a=load(key+"-handoff");b=load(key+"-transfer")
    for arm,name in [("uniform","固定"),("center","中央四格"),("marked","指定起始格"),("discover","自动找格")]:
        x=panel["native"]["arms"][arm]
        primary.append([tag+" · "+name,x["events"],x["reads"],x["timely"],x["timely"]/x["events"],x["ok"],x["miss"],x["cost"],x["p95"]])
        if arm=="discover":continue
        p=panel["native"]["comparisons"][arm];d=p["timelyPP"];net=p["gain"]-p["loss"]
        assert net==panel["native"]["arms"]["discover"]["timely"]-x["timely"]
        pairs.append([tag+" · 对"+name,p["gain"],p["loss"],net,d["delta"],*d["ci95"],p["cost"]["delta"],panel["equalPrefix"]["comparisons"][arm]["timelyPP"]["delta"]])
    for kind,label in [("edge","边缘"),("reverse","反向"),("move","换位"),("distractor","无关动画")]:
        subset=panel["conditions"][kind];group=subset["arms"];v=group["discover"]
        wrong=sum(r["wrong"] for r in panel["returns"] if r["kind"]==kind)
        scenes.append([tag+" · "+label,v["events"],*[group[m]["timely"] for m in ("uniform","center","marked","discover")],subset["tracked"],subset["decisions"],wrong])
    for arm,label in [("fixed","固定"),("two","两次"),("three","三次"),("variable","看波动"),("feedback","波动＋历史")]:
        m=ab["totals"][arm]
        sim.append([tag+" · "+label,m["events"],m["timely"],m["timely"]/m["events"],m["misled"],m["paused"],m["wrong"],m["reads"],m["cost"]])
    for arm,label in [("feedback","原发现"),("detach","只断开"),("relearn","只减确认"),("both","组合")]:
        d=b["transfers"][arm];m=b["totals"][arm]
        transfer.append([tag+" · "+label,d["previous"],d["returned"],d["wrong"],d["medianMs"],m["timely"],m["events"],m["timely"]/m["events"],m["misled"]])
    for arm,label in [("discover","原发现"),("recovery","快速断开")]:
        d=a["transfer"][arm];r=a["native"]["arms"][arm]
        handoff.append([tag+" · "+label,d["initial"],d["rebound"],d["wrong"],d["median"],r["timely"],r["events"],r["timely"]/r["events"],r["reads"]])
    for kind,name in [("clean","原声"),("white","白噪"),("colored","变噪")]:
        group=voice[key][kind]
        for arm,label in [("prior","原版"),("filtered","仅增强"),("union","并集")]:
            v=group[arm]
            sound.append([tag+name+" · "+label,v["voice"],v["hit"],v["recall"],v["precision"],v["unknown"],v["falsePositive"],v["fpr"],v["correct"]])
        z=group["pair"];v=group["union"]
        extras.append([tag+name,z["win"],z["loss"],z["net"],*z["ci"],v["recall"],v["fpr"],"是" if v["fpr"]<=.05 else "否"])
for snr in (18,6,0):
    s=load("onsets")["summary"][str(snr)]
    for key,name,negative in [("refined","原版","false"),("enhanced","增强","falseEnhanced"),("combined","补漏","falseCombined")]:
        v=s[key];words.append([str(snr)+" dB · "+name,s["n"],v["detected"],v["iou"],v["half"],v["half"]/s["n"],v["left"],v["right"],s[negative]])
width=[25,14,14,14,14,14,14,15,16]
pages.append(page("28 自动找格","按已观测的反馈自动发现候选格。指定起始格只在开局提供位置；换位后没有真值提示。各方法自行取帧。",width,[
    part("真实预览  /  32 组 × 4 种办法；发布须在灯灭前且不迟于 50 ms",["批次 / 策略","目标","帧数","及时数","及时率","有效命中","漏检","代价 ms","命中 P95"],"siiipiicc",primary,
         "同额度，不同实际帧数。漏检按 300 ms 计入平均代价，命中 P95 只计算有效命中。"),
    part("自动找格减对照  /  及时率差为百分点，按整组重采样 5,000 次",["批次 / 对照","补回","反向丢失","净增","差值 pp","下界 pp","上界 pp","代价差 ms","等帧差 pp"],"siiiccccc",pairs,
         "等帧按同组最短路径截断；保留原目标数。及时率差的正值有利，代价差的负值有利。"),
    part("分场景  /  中间四列为各自及时数，末三列来自自动方案",["批次 / 场景","目标","固定","中央四格","起始格","自动找格","跟随建议","读数","位置不符"],"siiiiiiii",scenes,
         "无关动画中即使找到正确的反馈格，跟随无关节拍仍属于误跟随；位置不符和误跟随分开统计。")]))
pages.append(page("29 动态确认","先看六类合成时序，后看针对换位的独立试验。位置不符指建议指向了其它格子，系统没有发送鼠标操作。",width,[
    part("消融  /  两批各 240 段，规律、抖动、无关、同形竞争、换位与空白",["批次 / 方案","目标","及时数","及时率","干扰跟随","暂停建议","位置不符","读数","代价 ms"],"siipiiiic",sim,
         "比较每次都等两次、三次，以及按波动或近期反馈增加确认。空白不产生目标，保留它的取样及误跟随。"),
    part("换位补充模拟  /  两批各 300 段，前四列数字看换位，最后四列看全体",["批次 / 方案","先跟上","重新进入","位置不符","中位 ms","及时数","目标数","及时率","干扰跟随"],"siiiciipi",transfer,
         "中位数从换位到首次跟上新格，只看换位前已经进入且之后重新找到的样本。"),
    part("换位真实复验  /  两批各 10 对。采用条件要求每批差值区间下界均高于 −3 个百分点",["批次 / 方案","先跟上","重新进入","位置不符","中位 ms","及时数","目标数","及时率","实际读数"],"siiiciipi",handoff,
         "快速断开减少错误跟随建议，但及时率一批低、一批高，未达到两批保护门槛。仍采用原发现方案。")]))
pages.append(page("30 噪声人声","两批未用录音，每批人声与未知各 56 条。原声、6 dB 白噪及非平稳带色噪声共用同一录音。增强提示只用于显式回放。",width,[
    part("逐批人声检测  /  原版为第 19 版局部窗，增强需两窗支持。并集只作研究对照",["批次 / 判定","人声数","命中","召回率","精确率","未知数","误为人声","误报率","正确总数"],"siippiipi",sound,
         "只有语音与未知两种标注。不把不同噪声算作不同录音，也不能据此通过五类声音验收。"),
    part("只增加提示会怎样  /  并集相对原版的净正确条数与 95% 配对区间",["批次 / 条件","补回","反向损失","净正确","下界","上界","召回率","误报率","误报 ≤5%"],"siiiccpps",extras,
         "未知误判为语音会抵消新增命中。第一批变噪方案未过误报门槛，插件不自动合并标签。"),
    part("合成词定位  /  同样 48 个词和语速组合，在不同噪声条件下重复测量",["信噪比 / 方法","有词片段","有交叠","平均 IoU","IoU ≥0.5","达标率","起点误差","终点误差","空白误报"],"siidipcci",words,
         "漏检重合度计零，边界误差为检出后的中位数（毫秒）。补漏仅在原版无检测窗时使用增强区间。")]))
assert len(pages)==21
file=base/"tables.json"
if file.exists():assert load("tables")==pages
else:
    with file.open("x",encoding="utf8") as f:json.dump(pages,f,indent=1,ensure_ascii=False,allow_nan=False)
print(len(pages),[sum(len(s["rows"]) for s in page["sections"]) for page in pages[-3:]])
