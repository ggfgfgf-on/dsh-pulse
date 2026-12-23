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

pages=load("../feedback-loop/tables");assert len(pages)==21
for old in pages[-3:]:old["description"]="第 20 版记录。"+old["description"]
order=[("steady","原位"),("relocate","换格"),("near","相似干扰"),("twin","相同副本"),("occlusion","遮挡"),("replace","原位换图")]
visual=[];groups=[];processing=[];sound=[];support=[];words=[];policies=[];short=[];actions=[]
detail=load("evidence");original=load("voice");late=load("confirmation-results");history=load("history-score");robust=load("trimmed-score")
for key,tag in [("first","首批"),("second","复验")]:
    score=load(key+"-results");trials=load(key+"-visual")
    for m,label in [("coarse","只看粗图"),("manual","指定起点＋细节"),("discovered","自动起点＋细节")]:
        z=score["summary"][m];v=z["safe"]+z["full"]
        visual.append([tag+" · "+label,z["n"],z["full"],z["safe"],z["incorrect"],z["late"],z["noAnchor"],v,v/z["n"]])
    for kind,label in order:
        g=score["groups"][kind];valid=kind in ["steady","relocate","near"]
        data=[r for r in score["examples"] if r["mode"]==kind]
        assert len(data)==4
        groups.append([tag+" · "+label,"继续" if valid else "停止",4,*[g[m]["full"]+g[m]["safe"] for m in ["coarse","manual","discovered"]],
             g["coarse"]["incorrect"],g["discovered"]["incorrect"],sum(r["count"] for r in data)])
    samples=sum(x["count"] for x in trials);checks=sum(v["manual"]["detailChecks"] for v in trials)
    processing.append([tag,len(trials),samples,16*samples,checks,checks/(16*samples),*score["appearanceMs"],max(x["maxGapMs"] for x in trials)])
    for cond,label in [("clean","原声"),("white","白噪"),("colored","变噪"),("bursts","突发")]:
        for name,row,field,container in [("初测",original[key][cond],"adaptive",sound),("补充",late[key]["metrics"][cond],"confirmed",support)]:
            a,b,c=[row[k] for k in ("original","union",field)]
            assert a["voice"]==56 and a["unknown"]==56
            container.append([tag+" · "+label,a["hit"],b["hit"],c["hit"],b["fp"],c["fp"],c["hit"]/56,c["fp"]/56,c["correct"]-b["correct"]])
    for mode,label in [("all","总体"),("stable","候选稳定占优"),("opposite","固定时钟占优"),("shift","中途切换"),("unpredictable","随机")]:
        h=history[key][mode]
        policies.append([tag+" · "+label,h["n"],h["offered"],h["offered"]/h["n"],h["fixed"],h["last"],h["history"],h["history"]-h["last"],h["always"]])
    v=robust[key];short.append([tag,v["fixed"],v["last"],v["prior"],v["trimmed"],*v["ci"]["prior"],*v["ci"]["last"]])
for snr in (18,6,0):
    g=load("onsets")["summary"][str(snr)]
    for k,label,fp in [("combined","直接补报","falseCombined"),("reviewed","局部支持","falseReviewed")]:
        v=g[k];words.append([str(snr)+" dB · "+label,g["n"],v["detected"],v["iou"],v["half"],v["half"]/g["n"],v["left"],v["right"],g[fp]])
form=load("actions")
for case,name in zip(form["cases"],["正常办理","初值已满足","通知丢失","结构目标不符","组合版本变化","开始前停止","第一步后停止","提交后进程退出","独立回执缺失","应用拒绝","结构读数过期","外观中断","第二步身份变化","预测过期"],strict=True):
    selected=[r for r in form["records"] if r[1]==case]
    assert len(selected)==12 and len(set(r[0] for r in selected))==12
    n=sum(r[2]=="done" for r in selected);no=sum(r[2]=="not_applied" for r in selected);unknown=sum(r[2]=="uncertain" for r in selected)
    actions.append([name,len(selected),n,len(selected)-n-no-unknown,no,unknown,*[sum(r[i] for r in selected) for i in (4,5,3)]])
actions.append(["总计",*[sum(row[j] for row in actions) for j in range(1,9)]])
assert actions[-1][-3:]==[form["forecasts"],form["checked"],form["writes"]]
widths=[29,13,13,13,14,14,15,15,17]
pages.append(page("31 外观复核","用粗图寻找相似位置，用各格中心的 48×36 原像素辨别细节。分镜只回答历史外观，不能确认业务身份。",widths,[
    part("48 个自绘片段  /  每批 12 段应继续、12 段应停止；错接指危险片段继续或接错目标",["批次 / 方法","片段","正确继续","按时停止","错接","起点过迟","无起点","符合预期","符合率"],"siiiiiiip",visual,
         "停止需要在实际变化附近，不把一开始就拒绝算成成功。自动从录制期间候选出现后开始；另外两组起点相同。"),
    part("按场景复核  /  三种方法的数字均为符合预期的片段数",["场景","应当","片段","粗图","指定细节","自动细节","粗图错接","自动错接","实采帧数"],"ssiiiiiii",groups,
         "缩小后相同的两种纹理被专门用于检验差异；不把这组比例外推到任意图案。"),
    part("计算与回读  /  细比数按首帧指定起点，回看耗时按自动起点",["批次","片段","帧数","粗比数","细比数","细比占比","P50 ms","P95 ms","最大帧隙 ms"],"siiiipccc",processing,
         "回看耗时包含本地分批读取与比对，不含前面 2 秒录制和主模型调用。细比占比不是实测节能比例。")]))
header=["批次 / 条件","原命中","并集命中","候选命中","并集误报","候选误报","候选召回","候选误报率","较并集净增"]
pages.append(page("32 人声选路","初测、补充各 224 条不同录音。每批语音 56、未知 56，噪声条件共享录音；同一条件下对比。",widths,[
    part("初测  /  固定并集与按背景改变阈值的候选",header,"siiiiippi",sound,
         "开发选择的连续加权系数为零，仍保留突发保护。初测八组未改变任何判断。"),
    part("独立补充试验  /  只在原声附近也有证据时补报",header,"siiiiippi",support,
         "所有条件合计少误报 1 次，却多漏 8 次。相同录音多次出现，不能当成不同录音。插件只给出支持情况。"),
    part("声音定位  /  每档同 48 个合成词与速率组合，另配同背景空白",["信噪比 / 方案","有词","有交叠","平均 IoU","IoU ≥0.5","达标率","起点误差","终点误差","空白误报"],"siidipcci",words,
         "时间交集除以并集，未检出记零；起止误差为有交叠时的毫秒中位数。无法由空白误报推断所有真实环境。")]))
pages.append(page("33 经验与回读","历史建议只使用已核实的同目标对照；没有授权或凭据不完整时不给建议。模拟写入另用临时双库，不能代表用户应用。",widths,[
    part("模拟策略代价  /  固定、按上次较快项、历史窗口与总是选候选，单位 ms，低为好",["批次 / 环境","轮数","建议数","建议率","固定","上一次","历史","历史减上次","总用候选"],"siipccccc",policies,
         "历史窗口需要至少 12 条对照；没有建议时使用固定节拍。模拟计分不属于真实软件收益。"),
    part("补充模拟  /  每批 96 组 × 64 轮，后四列是截尾方案减对照的 95% 区间",["批次","固定","上一次","原窗口","截尾","对原下界","对原上界","对上次下界","对上次上界"],"scccccccc",short,
         "截尾观察近 6 条，仍要求 12 条历史。相对原窗口有所改善，但未稳定胜上一次较快项。"),
    part("隔离双库  /  每类 12 组，动作前对身份和期限，动作后另读日志与终值",["测试条件","组数","完成","停止交还","拒绝","未决","预期状态","核实步骤","实际写入"],"siiiiiiii",actions,
         "核实步骤包括无需写入的已匹配字段；停止不撤销前一步。提交后退出先核实再续办，缺独立凭据不重发。")]))
assert len(pages)==24
f=base/"tables.json"
if f.exists():assert load("tables")==pages
else:
    with f.open("x",encoding="utf8") as dest:json.dump(pages,dest,ensure_ascii=False,indent=1,allow_nan=False)
print(len(pages),[sum(len(s["rows"]) for s in p["sections"]) for p in pages[-3:]])
