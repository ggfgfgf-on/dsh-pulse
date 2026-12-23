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
pages=load("../async-recovery/tables");assert len(pages)==93
data=load("formal-audit");proof=load("evidence");terms=load("terms");states=terms["states"];speech=load("sound-plan");w=load("races");g=load("gap");layout=load("layout")
cohort=[];cases=[];rows=[];challenges=[];recover=[];paths=[];times=[];voice=[];fields=[]
for seed in plan["seeds"]:
    batch=[v for v in data["details"] if v["seed"]==seed]
    cohort.append([str(seed),len(batch),*[sum(v["status"]==k for v in batch) for k in ("done","stopped","review","unknown")],*[sum(v[k] for v in batch) for k in ("cycles","oldBlocked","writes")]])
for k,(name,step,phase,status,amount) in plan["cases"].items():
    s=data["cases"][k];assert amount*s["count"]==s["writes"]
    cases.append([name,terms["phases"][phase],step,s["count"],states[status],s["cycles"],s["writes"],s["oldBlocked"],s["full"][0]])
    t=[a for a in data["details"] if a["kind"]==k];i=t[0];assert len(set((v["checkpoint"],v["prefix"],v["handoff"]) for v in t))==1
    recover.append([name,i["checkpoint"],i["prefix"],states[i["handoff"]],states[status],s["skips"],s["retried"],s["query"][0],s["full"][1]])
pages.append(page("103 重启接管","112 次正式任务，共 116 次三进程硬退出与重开。按操作号查询独立库存服务，再决定是否申请下一步。",[34,16,12,13,14,13,13,14,15],[
 part("正式任务  /  28 类故障 × 四个独立输入；拒绝旧主按请求计",["种子","任务","完成","停止","复核","未决","重开轮次","拒绝旧主","实际写入"],"siiiiiiii",cohort,"每次事务提交只记一个业务变化；免检有记录但不写入。另有四次已知外部漂移注入，不计入任务写入。"),
 part("故障插入位置  /  各种情形分列，时间从三个角色都退出到新宿主首次对账",["任务","中断位置","第几步","任务数","裁决","重开轮次","写入","拒绝旧主","恢复 P50"],"ssiisiiic",cases,"每组 4 次。恢复用时单位毫秒，含新宿主初始化和业务角色重开，不含后续步骤执行。")]))
for mode,title in terms["online"].items():
    q=[t for t in w["rows"] if t["mode"]==mode];challenges.append([title,len(q),sum(t["rivals"] for t in q),sum(t["won"] for t in q),sum(t["stillAlive"] for t in q),*[sum(t["refusals"][k]=="fenced" for t in q) for k in range(3)],sum(t["posted"] for t in q)])
for mode,title in terms["gap"].items():
    q=[t for t in g if t["mode"]==mode];a=q[0];paths.append([title,len(q),sum(t["before"]=="accepted" for t in q),sum(t["after"]=="fenced" for t in q),sum(t["posted"] for t in q),states[a["localOnly"]],states[a["diagnostic"]],states[a["result"]],a["next"] or "—"])
pages.append(page("104 旧主与竞争","本地拿到任务和执行方切换持有者是两个时刻。信号、实例和业务事实必须重新核实。",[35,13,13,16,13,13,13,14,15],[
 part("原宿主仍在线  /  每组有两个新申请者",["情形","组数","申请者","成功接管","旧主存活","旧主拒绝","败方拒绝","旧包拒绝","业务写入"],"siiiiiiii",challenges,"另做 12 组。每组只允许一位取得下一代次。三个拒绝列分别代表旧主、新竞争败方和旧主的迟到业务包。"),
 part("半接管  /  本地换主后、服务换主前，接管者再次退出",["旧请求时刻","组数","空档受理","换主后拒绝","写入","仅本地","接管初查","最终诊断","待确认步"],"siiiisssi",paths,"空档内送达的旧意图可能继续生效。待确认不是自动授权。不能凭本地换主或超时宣布撤销。"),
 part("逐类恢复位置  /  计数指已连续确认的步数；冲突时不采信历史前缀",["任务","本地已核实","初查相符","首次诊断","最终裁决","跳过","再试","查询 P50","恢复 P95"],"siissiicc",recover,"首次诊断来自独立服务和本地检查点；等待不重发。每行 4 个样本，P95 取最近秩即最大值。")]))
for group,label in (("main","主测"),("repeat","复验"),("both","合并")):
    c=proof["clock"][group]
    for k,name in (("even","原匀帧"),("earlier","提前确认")):
        v=c[k];times.append([label+" · "+name,v["runs"],v["inputs"],v["accepted"],v["tp"],v["interruptions"],*v["first"][:2],v["due"][1]])
    for k,name in (("first","首组"),("due","提醒"),("boot","启动")):
        x=c[k];rows.append([label+" · "+name,x["n"],x["faster"],x["n"]-x["faster"],x["faster"]/x["n"],x["mean"],*x["ci"],"支持缩短" if x["ci"][1]<0 else "更慢" if x["ci"][0]>0 else "未确认"])
for k,name in [*speech["conditions"].items(),("all","合计")]:
    for method,label in speech["paths"].items():
        q=proof["speech"]["totals"][k][method];voice.append([name+" · "+label,q["tp"]+q["miss"],q["tp"],q["miss"],q["fp"]+q["tn"],q["fp"],q["echo"],q["labels"],q["tp"]/(q["tp"]+q["miss"])])
for name,n,blocked in (("正式库存快照",layout["seen"],layout["blocked"]),("额外布局变体",len(layout["extra"]),layout["rejected"])):
    fields.append([name,n,n-blocked,blocked,blocked/n,layout["fields"],"已复核","已复核","无"])
pages.append(page("105 冷启与插话","两批真实冷启动各十二对。合成语音交叉控制时刻与反射路径，未打开真实麦克风。",[36,12,12,12,13,13,13,14,14],[
 part("首次完整候选  /  均无预热，时延单位毫秒",["批次","窗口","输入帧","接收帧","命中事件","长间隔","首组 P50","首组 P95","提醒 P95"],"siiiiiccc",times,"候选仅在隔离编译件中改变第二次确认时刻；第一轮和复验使用不同背景，保持后续帧槽。"),
 part("配对比较  /  候选减原版；按整窗 5,000 次重采样",["批次 · 口径","窗口对","更快","其余","更快比例","均差 ms","区间下界","区间上界","结果"],"siiipcccs",rows,"提醒只包括两边均有完整事件的窗口。两批首组改善未同时通过，保留原默认。"),
 part("合成中文打断  /  448 条输入，每条分别试验三种算法",["条件 · 方法","应停","命中","漏停","不应停","误停","纯回声误停","词语相符","召回率"],"siiiiiiip",voice,"448 是输入次数，416 个不同混合波形。纯播放对照有重复。分段算法额外缓冲最多 128 ms，未测真实端到端时延。"),
 part("布局推断  /  从中间快照区分经常相同的两列",["数据组","总数","给出值","拒绝","拒绝率","映射列","重开","回退","写入"],"siiipisss",fields,"旧驱动先失败，在预试上完成规则修订和重绑后再读正式数据；SKU 与实例不符时拒绝。")]))
assert len(pages)==96 and pages[:93]==load("../async-recovery/tables");save("tables",pages);print([sum(len(t["rows"]) for t in p["sections"]) for p in pages[-3:]])
