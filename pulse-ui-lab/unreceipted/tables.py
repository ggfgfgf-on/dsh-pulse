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

import sys
sys.path.insert(0,str(base))
from audit import plan,load_group,stats
from office_io import write
from collections import Counter
pages=load("../network-recovery/tables");assert len(pages)==99
report=load("evidence");formal=report["formal"];records=load_group("formal");names=load("terms");layout=load("layout");graph=load("graphs")
def rows(k):return [r for r in records if r["case"]==k]
def total(sample,actor):return sum(e["actor"]==actor for r in sample for e in r["edits"])
def events(sample,key):return sum(t["event"]==key for r in sample for t in r["trace"])
overview=[];compared=[];details=[]
for s in [*plan["seeds"],None]:
    items=[r for r in records if s is None or r["seed"]==s];outcomes=Counter(r["status"] for r in items)
    overview.append([str(s) if s else "全部正式任务",len(items),*[outcomes[k] for k in ("done","adopted","review","unknown","conflict","stopped")],total(items,"host")])
for i,(left,right) in enumerate(plan["pairs"]):
    a,b=rows(left),rows(right);v=a[0]["checks"][0]["diagnosis"];same=sum(p[1:3]==[left,right] for p in report["pairs"])
    compared.append([["保存丢回复 ／ 外部同值","未执行 ／ 写后恢复","采纳保存值 ／ 采纳外部值","累加 ／ 外部同额"][i],len(a),same,total(a,"host"),total(b,"host"),total(a,"external"),total(b,"external"),"目标值" if v["value"]=="target" else "原值",plan["states"][a[0]["status"]]])
for k,(title,kind,state,cnt) in plan["cases"].items():
    x=rows(k);assert {r["status"] for r in x}=={state};details.append([title,len(x),events(x,"intent"),events(x,"reply"),events(x,"gap"),total(x,"host"),total(x,"external"),events(x,"restart"),plan["states"][state]])
pages.append(page("109 同值与归属","正式 128 项，另有 32 项预试。两份读回可以确认当前内容，但不证明原操作由谁执行。",[38,11,13,13,13,13,13,14,17],[
 part("最终去向  /  六列互斥，写入按实际保存计",["输入种子","任务数","直接满足","采纳后满足","交还复核","未决","冲突","停止","宿主写入"],"siiiiiiii",overview,"直接满足含只读及预先满足的步骤。采纳为合成决定，仅更新后续基准。不据此给原动作记功。"),
 part("四类成对对照  /  两侧业务读数、判断和后续结果均一致",["甲 ／ 乙","对数","同读对数","甲宿主写","乙宿主写","甲外部写","乙外部写","首次读回","任务去向"],"siiiiiiss",compared,"同读按业务字段及诊断输入比较，忽略独立会话标识。事后审计才区分来源，外部写由试验夹具完成。"),
 part("逐情形核对  /  意图、回复与实际保存分开，单位为次",["情形","任务数","派发意图","有回复","缺回复","宿主保存","外部保存","重启","任务去向"],"siiiiiiis",details,"正式 164 次意图，80 次缺完整回复。宿主保存 148 次，外部模拟 44 次；未执行、已恢复与同值写入分别统计。")]))
goals=[];handlers=[];stress=[];learning=[]
for kind,title in plan["goals"].items():
    x=[r for r in records if plan["cases"][r["case"]][1]==kind];m=Counter(k for r in x for k in r["stored"]["methods"])
    goals.append([title,len(x),sum(len(r["nodes"]) for r in x),m["read"],m["already"],m["skipped"],m["adopted"],total(x,"host"),sum(r["status"] in ("done","adopted") for r in x)])
for k in ("accept","acceptTwin","decline","stale","hold","retarget","previous","resume","counterConfirm","partial","lateChange"):
    x=rows(k);z=x[0];handlers.append([plan["cases"][k][0],len(x),events(x,"gap"),events(x,"blocked"),events(x,"offer"),events(x,"expired"),events(x,"new_offer"),events(x,"used"),plan["states"][z["status"]]])
for n in range(1,13):
    x=[r for r in graph["runs"] if r["n"]==n];m=Counter();edges=[r["edges"] for r in x]
    for r in x:m.update(r["counts"])
    stress.append([f"{n} 个节点",len(x),n*len(x),min(edges),max(edges),m["set"],m["read"],m["skipped"],sum(r["n"]==n for r in graph["holds"])])
for k,title in [("active","优先区分剩余列"),("sequential","逐条查看"),("incomplete","缺少两类区分记录")]:
    d=layout[k];g=d["gaps"];learning.append([title,len(g),60,g[0],g[-1],60-g[-1],12 if d["ok"] else 0,"是" if d["ok"] else "否","只读"])
pages.append(page("110 交还与任务图","七种 Office 目标与动态依赖试验分列。重新核对后采纳现状，仍要逐步确认；没有真人参与。",[37,11,13,14,13,13,13,13,17],[
 part("真实生成副本  /  任务为终局计数，节点含未到达步骤",["目标","任务数","计划节点","纯核对","原已满足","条件跳过","采纳现状","宿主保存","满足任务"],"siiiiiiii",goals,"两支可分别就绪，演练顺序执行，汇合前核对全部字段。未决时阻止其他分支。"),
 part("改口、停下与重开  /  提示、旧选择失效、重新提示和实际采用分列",["场景","任务数","缺回复","重启阻断","首次提示","旧选择拒绝","重新提示","采用次数","最终去向"],"siiiiiiis",handlers,"新选择只对当前会话和最新观察有效。停止不撤销已落盘内容；不允许采纳来证明累加事件。"),
 part("图形变化压力  /  仅决策进程和内存表，无 Office 调用",["规模","图数","节点总数","最少依赖边","最多依赖边","赋值","读取","跳过","额外阻断图"],"siiiiiiii",stress,"另 12 种无效图在编译期被拒。随机组是合成输入，不并入正式 128 项。"),
 part("双语列名学习  /  用开发组的字段变化选择证据",["方法","已选样例","初始歧义","首次后剩余","最终剩余","消除歧义","获映射列","唯一对应","权限"],"siiiiiiss",learning,"每个新列从六个候选开始。正式 256 份变体读对 248、拒绝 8；另 96 条检查通过 16、拒绝 80。")]))
clock=[];edge=[];sound=[];cost=[]
for key,title in [("cold","主测"),("stress","困难"),("all","合并")]:
    v=report["visual"][key]
    for arm,label in (("python","Python"),("native","C# 固定模板")):
        t=v[arm];clock.append([title+" · "+label,t["n"],t["frames"],t["firsts"],t["under"],t["ready"][1],*t["first"][:2],t["tick"][1]])
for k,title in (("clear","清晰且原件在场"),("absent","目标缺席"),("competition","同图竞争"),("partial","局部遮挡"),("replacement","外观相同的替换对象")):
    a,b=[report["visual"]["all"][arm]["counts"][k] for arm in ("python","native")];edge.append([title,sum(a.values()),a["hit"],a["none"],a["unsafe"]+a["wrong"],b["hit"],b["none"],b["unsafe"]+b["wrong"],"不能归属" if k=="replacement" else "外观判断"])
for k,title in names["sound"].items():
    for path,p in names["arms"].items():
        d=report["speech"][2][k][path];sound.append([title+" · "+p,d["tp"]+d["miss"],d["tp"],d["miss"],d["tn"]+d["fp"],d["fp"],d["echo"],d["tp"]/(d["tp"]+d["miss"]),d["fp"]/(d["tn"]+d["fp"])])
for i,g in enumerate(report["speech"]):
    for path,p in names["arms"].items():
        d=g["all"][path];cost.append([["初测","复验","合并"][i]+" · "+p,d["tp"]+d["fp"]+d["tn"]+d["miss"],d["tp"],d["fp"],*d["ms"][:2],*d["asr"][:2],d["labels"]])
pages.append(page("111 冷启与叠声","同一批自绘画面分别启动两条路径。离线语音分别改变回声、旁路内容和音色。全部时钟单位为毫秒。",[35,12,13,13,13,14,14,14,16],[
 part("首次正确双目标  /  从创建新进程起，不含采集和绘制",["组别 · 路径","窗口数","输入帧","有首对","≤100 ms","就绪 P95","首对 P50","首对 P95","单帧 P95"],"siiiicccc",clock,"主测 24 对，困难 12 对。C# 仅适用固定亮度背景与比例，编译一次另计；不能直接推断面板响应。"),
 part("逐帧判断  /  双目标同时给框才算输出",["画面真值","总帧数","原正确","原未报双框","原错报","新正确","新未报双框","新错报","边界"],"siiiiiiis",edge,"同貌替换只来自一个窗口。连续给出 36 帧候选不代表 36 个独立替换事件。"),
 part("两批合并  /  以指定近端说话人的意图计分，无近端误停属于误停子集",["声场 · 方法","应停","命中","漏停","不应停","误停","无近端误停","召回率","误停率"],"siiiiiipp",sound,"560 条合成混音各跑三条路径。没有说话人身份信号，旁路指令不算近端命令。"),
 part("整段计算与识别  /  不含流式采集、设备、排队和最终动作",["分组 · 方法","输入数","停止命中","误停","滤波 P50","滤波 P95","识别 P50","识别 P95","逐字相符"],"siiicccci",cost,"原窗最多 255 个样本延迟，扩窗最多 1,023 个。路径名中的 32 或 64 ms 是每次估计的处理块长度。")]))
assert len(pages)==102 and pages[:99]==load("../network-recovery/tables");write("tables",pages);print([(p["name"],sum(len(s["rows"]) for s in p["sections"])) for p in pages[-3:]])
