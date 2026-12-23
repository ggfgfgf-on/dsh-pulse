"""Join the new chain evidence with a read-only copy of the previous six result sheets."""
import json,collections
from pathlib import Path
base=Path(__file__).resolve().parent
def read(n):return json.loads((base/(n+".json")).read_bytes())
def table(title,note,header,formats,rows,highlight=-1):
    assert len(header)==len(formats) and all(len(row)==len(header) for row in rows)
    return dict(title=title,note=note,header=header,formats=formats,rows=rows,highlight=highlight)

pair=read("paired");web=read("edge-discovered");demo=read("practice");legacy=read("compatibility")
assert pair["attempts"]==len(pair["pairs"])==pair["perGroup"]*len(pair["types"])
extra=read("../field-integration/tables")
extra[3]["name"]="13 旧版逐项";extra[3]["description"]="第 15 版的历史清单。原状态为第 14 版，状态为第 15 版。点编号查当前进度。"
groups=collections.defaultdict(list)
for n,kind,truth,end,step,chain,calls,checks,reason in pair["pairs"]:
    assert truth==step==chain and chain==(reason=="skill")
    groups[kind].append([truth,end,step,chain,calls,checks])
labels={"normal":"正常就绪","reordered":"列表重排","delayed":"延迟就绪","replaced":"同号换实例","duplicate":"目标重复",
        "wrong-first":"首步状态不符","wrong-source":"来源变化","regression":"版本倒退","truncated":"结构截断",
        "late":"超时到达","unresolved":"一直等待","refused":"明确拒绝"}
rows=[]
for k in pair["types"]:
    batch=groups[k];n=len(batch);assert n==pair["perGroup"]
    wrong=sum(r[1] and not r[0] for r in batch);accepted=sum(r[3] for r in batch)
    rows.append([labels[k],n,wrong,accepted,n-accepted,sum(r[4] for r in batch),n])
rows.append(["合计",*[sum(r[i] for r in rows) for i in range(1,7)]])
assert rows[-1][1:]==[pair["attempts"],pair["terminalOnly"]["wrong"],pair["fullReads"],pair["chain"]["handoffs"],pair["separate"]["calls"],pair["chain"]["calls"]]
extra.append(dict(name="16 技能链对照",description="同一批时间序列：末帧只核对项目号和当前状态；分步与整链执行相同的目标身份、代次及期限检查。",
    widths=[24,14,18,18,18,18,18],sections=[table("两步复查   /   正常结束与正确停止分开统计",
    "两种完整复查均判对所有样本。最后两列只计判定阶段的工具调用，未包含授权、建链与训练；不等于模型耗时。",
    ["输入情形","样本","末帧误放","整链通过","整链交还","分步调用","整链调用"],"siiiiii",rows,len(rows)-1)]))

cases={"loaded":"正常加载","reorder":"列表重排","substitute":"实例替换","duplicate":"重复目标","gone":"目标消失",
       "refused":"明确拒绝","changed-role":"角色变化","wrong-version":"页面换版"}
reasons={"skill":"完成读取","identity":"身份不符","unavailable":"来源不完整","conflict":"状态不符","deadline":"超过时限","stale":"证据过期"}
def nth(a,p):return sorted(a)[(len(a)*p+99)//100-1]
rows=[]
for kind,label in cases.items():
    samples=[v for v in web["details"] if v["kind"]==kind];times=[v["elapsedMs"] for v in samples]
    assert all(v["good"]==v["matched"] for v in samples)
    n=len(samples);correct=sum(v["matched"] for v in samples)
    rows.append([label,n,correct,n-correct,nth(times,50),nth(times,95),"、".join(sorted({reasons[v["reason"]] for v in samples}))])
assert sum(r[2] for r in rows)==web["matched"] and sum(r[3] for r in rows)==web["handoffs"]
rows.append(["合计",len(web["details"]),web["matched"],web["handoffs"],*web["wallMs"],"误放 0 次"])
extra.append(dict(name="17 网页复查",description="在真实 Edge 中运行自绘网页。先通过单次采样取得项目身份，再重新授权。耗时从复查开始算，包含等待时间。",
    widths=[25,14,14,14,18,18,24],sections=[table("受控浏览器   /   第二次验收，8 种情况各 6 次",
    "通过表示两次读数满足条件，不能证明业务已提交。累计练习 0 次；未将首次相同设计的 48 次合并计数。",
    ["场景","样本","通过","交还","P50 (ms)","P95 (ms)","判断"],"siiiiis",rows,len(rows)-1)]))

rows=[["示范核实",demo["verifiedDemos"],"次","独立 SQLite 读取证据","审查连续性和会话跨度"],
      ["重复回执",demo["duplicates"],"次","不增加新凭据","不作为跨会话的新记录"],
      ["异常回执",demo["conflicts"],"种","缺失、错号、错状态、上下文或代次异常","交还，不累计为成功"],
      ["候选门槛",demo["eligibleAfterSessions"],"个会话","至少 3 条连续新凭据","达标后仍需创建草稿"],
      ["显式采用",demo["adopted"],"个版本","顺序、换实例与缺目标测试","通过后再采用"],
      ["采用后的凭据",demo["activeEvidence"],"次","单独核对当前版本","与训练示范分开计数"],
      ["错场景阻断",demo["foreignBindingsStopped"],"种","上下文、应用代次、版本变化","原链未继续读数"],
      ["回放参与学习",demo["practiceReplays"],"次","普通回放不能更新熟练度","浏览器也没有独立回执"],
      ["旧版文件核验",legacy["oldModuleFiles"],"个","核对第 15 版发布清单","仅在临时目录恢复"],
      ["旧结果复算",sum(v["batches"] for v in legacy["previous"].values()),"批","第 12 至 14 版各两批","使用历史依赖复原"]]
extra.append(dict(name="18 示范与恢复",description="测试应用分开存储显示状态和核验日志。中断后在另一进程重新加载定义，并为每次读取重新取得来源。",
   widths=[25,12,14,48,40],sections=[table("证据、采用与回退   /   不同检查不可相加",
   "当前只读。练习不赋予填写、提交或其他写入权限。独立应用仍需可信适配器。",["核对项","数量","单位","证据来源","解释"],"sisss",rows)]))
dest=base/"tables.json"
if dest.exists():assert read("tables")==extra
else:
    with dest.open("x",encoding="utf-8") as f:json.dump(extra,f,ensure_ascii=False,indent=2)
print(len(extra),"result sheets",sum(len(s["rows"]) for page in extra for s in page["sections"]),"rows")
