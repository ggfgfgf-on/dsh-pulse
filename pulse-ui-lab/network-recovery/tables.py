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
from audit import raw,read as load,plan,save,pct
pages=load("../durable-takeover/tables");assert len(pages)==96
report=load("formal-audit");facts=load("evidence");terms=load("terms");wall=load("wall");agents=load("handover");labels=plan["states"];raws=raw("formal")
overview=[];branches=[];shifts=[];expiry=[];clocks=[];races=[];time=[];paired=[];audio=[];active=[];probe=[]
for seed in plan["seeds"]:
    s=[r for r in report["details"] if r["seed"]==seed]
    overview.append([str(seed),len(s),*[sum(r["state"]==k for r in s) for k in ("done","stopped","unknown","review")],*[sum(r[k] for r in s) for k in ("sends","writes","resumed")]])
for key,(title,step,state,count) in plan["cases"].items():
    row=report["cases"][key];assert row["writes"]==row["n"]*count
    branches.append([title,step or "—",row["n"],labels[state],row["sends"],row["writes"],row["queries"],row["lost"],row["duration"][0]])
    if key in ("claimBefore","claimLost","claimGap","oldFirst","newFirst","double","pendingStop","stopOffline","changed","many"):
        x=[a for a in raws if a["kind"]==key];t=[q for r in x for q in r["trace"]]
        shifts.append([title,row["n"],row["sessions"],row["resumed"],sum(e["type"]=="activated" for e in t),row["hard"],row["writes"],row["recovery"][0] or "—",labels[state]])
    if key.startswith("ttl") or key=="purgeRetry":
        x=next(a for a in raws if a["kind"]==key);e=next(t for t in x["trace"] if t["type"]=="expiry");q=next(t for t in x["trace"] if t["type"]=="query" and t["round"])
        expiry.append([title,e["tick"],row["n"],e["complete"],e["markers"],terms["deadlines"][q["retention"]],row["writes"],row["done"],labels[state]])
pages.append(page("106 断线与重连","36 类真实 HTTP 回环故障与对照，四个独立种子。应用已受理、传输完整及宿主已核对是不同事实。",[37,11,12,13,13,13,12,13,15],[
 part("正式结果  /  任务按最后裁决计；发送和写入按步骤计",["输入","任务数","完成","停止","未决","复核","发送","写入","重开轮次"],"siiiiiiii",overview,"每轮允许最多两次尝试；未决和复核不算完成。试验代理额外重投的重复包不计入客户端发送次数。"),
 part("逐个断点  /  时长为从初始启动到任务裁决的中位数，单位毫秒",["情形","第几步","任务","判定","发送","写入","对账查询","失效读数","用时 P50"],"siisiiiic",branches,"失效读数包括无完整回复和版本、查询号不符。每个任务使用合成单据。外部变更不计为任务写入。"),
 part("持有权接管与中断  /  服务登记优先，重开后以查到的状态为准",["场景","任务","会话","重开轮次","本地激活","强制退出","业务写入","初查 P50","裁决"],"siiiiiics",shifts,"会话指实际参与交接的候选持有者，不含竞争败方。没有初查的轮次显示空缺。等待和缺证均不能自动重发。")]))
for v in wall:
    p=v["phases"];clocks.append([str(v["seed"]),*[x["ms"] for x in p],*[terms["states"][x["status"]] for x in p],v["writes"],v["hard"]])
for k,title in terms["holders"].items():
    v=[w for w in agents if w["mode"]==k];races.append([title,len(v),v[0]["local"],v[0]["server"],sum(q["confirmed"] for q in v),sum(q["oldAnswer"]=="fenced" for q in v),sum(q["writes"] for q in v),labels[v[0]["next"]],"否"])
for q in load("probe")["calls"]:
    desc=terms["reasons"].get(q["reason"],"持有者不符");probe.append([desc,labels[q["state"]],q["next"] or "—","是","否","否","否","否","只读"])
pages.append(page("107 回执与换主","完整结果和去重记录按不同的期限清理。服务额外保留单调步骤号，防止过期请求回到旧步骤。",[36,14,13,13,15,18,15,13,13],[
 part("保留期  /  第 60 秒和第 180 秒均已失效；详情和标记是单个任务当时可核实的记录数",["情形","逻辑秒","任务","完整条数","保留键数","保留状态","总写入","完成","结论"],"siiiisiis",expiry,"过期时仍有去重键，不能据此确认业务成功。保留的最高处理步号也不能恢复完整凭据。"),
 part("实时时钟补测  /  从首次提交开始计实际毫秒，服务中途重启，观察同号重复投递",["输入","首查 ms","标记期 ms","清除后 ms","首查结果","标记期结果","清除后结果","写入","退出"],"siiisssii",clocks,"试验副本保留完整详情 1.2 秒、保留键 2.8 秒。每条原业务仅执行一次。"),
 part("旧宿主仍在运行  /  新主尚未本地激活时，旧宿主尝试发出已准备的请求",["换主返回","组数","本地代次","服务代次","新主生效","旧包拒绝","实际写入","最终诊断","能自动重发"],"siiiiiiss",races,"当换主请求未送达时旧主依然有效，此时新主不激活。补测不计入正式 144 项。"),
 part("当前会话只读试跑  /  十二条显式合成快照，无网络和提交权限",["诊断说明","结果","待确认步","合成输入","可重发","可写入","新授权","远端访问","入口"],"ssissssss",probe,"待确认位置不能用作执行许可。已在本轮当前会话实际调用新诊断。")]))
for k,name in (("main","主测"),("repeat","复验"),("both","合并")):
    d=facts["clock"][k]
    for tag,label in (("even","原解释器"),("minimal","最小导入")):
        w=d[tag];time.append([name+" · "+label,w["runs"],w["inputs"],w["accepted"],w["tp"],w["interruptions"],*w["first"][:2],w["due"][1]])
    for m,title in (("first","首响"),("due","事件"),("boot","启动")):
        q=d[m];paired.append([name+" · "+title,q["n"],q["faster"],q["n"]-q["faster"],q["faster"]/q["n"],q["mean"],*q["ci"],"加快" if q["ci"][1]<0 else "减慢" if q["ci"][0]>0 else "未确认"])
for tag,group in (("speech","基础"),("stress","压力")):
    cfg=load("sound-plan" if tag=="speech" else "contrast-plan")
    for key,name in [*cfg["conditions"].items(),("all",group+"合计")]:
        for method,label in cfg["paths"].items():
            q=facts[tag]["totals"][key][method];audio.append([name+" · "+label,q["tp"]+q["miss"],q["tp"],q["miss"],q["fp"]+q["tn"],q["fp"],q["echo"],q["tp"]/(q["tp"]+q["miss"]),q["compute"][1]])
for k,t in (("active","按歧义选取"),("sequential","顺序选取"),("incomplete","缺少中间证据")):
    z=load("layout")[k];v=z["gaps"];active.append([t,len(v),"→".join(map(str,z["selected"])),v[0],v[-1],v[0]-v[-1],"是" if z["ok"] else "否",10 if z["ok"] else "—","否"])
pages.append(page("108 短块与冷启","比较三种离线回声估计块长、完整冷启和自选开发快照。合成输入与真实对话分开。",[38,11,18,12,12,12,13,14,14],[
 part("短块回声估计  /  逐条件分列，最后一列为整段算法计算 P95，单位毫秒",["输入 · 方法","应停","停止命中","漏停","不应停","误停","回声误停","召回率","计算 P95"],"siiiiiipc",audio,"计算仅指给定音频的滤波用时，不涵盖采集、排队、ASR 或人机反应。硬件设备、多人环境、不同说话人未验。"),
 part("视觉  /  不预热，两批每批 12 对新进程画布",["路径","窗口","输入帧","接受帧","提醒命中","长间隔","首响 P50","首响 P95","提醒 P95"],"siiiiiccc",time,"视觉候选只在临时插件副本调整导入方式，原始跟踪器和时钟未改。"),
 part("配对比较  /  5,000 次整窗重采样，候选减原路径",["阶段","配对","候选更快","其余","比例","均差 ms","区间下界","区间上界","证据"],"siiipcccs",paired,"有效事件差异只用双方均完整命中的有事件窗口。候选未通过采用条件。"),
 part("选择补充快照  /  只在预试的已知侧比较候选区分能力",["方法","快照数","采用步号","初始歧义","剩余歧义","消除","唯一对应","映射列","写入"],"sisiiisis",active,"歧义量为各个新列剩余候选数减一后的总和。未知列只在选中该快照后读取。")]))
assert len(pages)==99 and pages[:96]==load("../durable-takeover/tables");save("tables",pages);print([sum(len(x["rows"]) for x in p["sections"]) for p in pages[-3:]])
