"""Create the linked evidence tables from the original results, without hand-entered scores."""
import json,sys
from pathlib import Path

root=Path(__file__).resolve().parent
def read(p):return json.loads(p.read_bytes())
def section(title,note,header,formats,rows,highlight=-1):
    assert len(header)==len(formats) and all(len(r)==len(header) for r in rows)
    return dict(title=title,note=note,header=header,formats=formats,rows=rows,highlight=highlight)

def summary():
    batches=["first","second"]
    old=[read(root.parent/"outcome-memory"/(b+"-score.json")) for b in batches]
    cur=[read(root/(b+"-score.json")) for b in batches]
    assert all(r["split"]==k for pair in (old,cur) for r,k in zip(pair,batches,strict=True))
    def totals(label,yes,no,missing):
        n=yes+no+missing
        return [label,n,yes,no,missing,yes+no,(yes+no)/n]
    def oldsum(group,key):return sum(r[group][key] for r in old)
    def newsum(key):return sum(r["counts"][key] for r in cur)
    a,b,c=[oldsum("reported",k) for k in ("applied","refused","unresolved")]
    x,y,z=[oldsum("unresolvedAudit",k) for k in ("verified","not_applied","uncertain")]
    assert x+y+z==c
    header=["核对范围","请求数","已生效","未生效","未决","有结论","有结论占比"]
    before=section("13 版   /   独立对账能补回多少结果？","第二行只核对第一行中的未决请求。第三行是全部请求的最终去向，不把三行相加。",
        header,"siiiiip",[totals("380 ms · 只看通知",a,b,c),totals("500 ms · 只看原未决",x,y,z),totals("500 ms · 全部请求",a+x,b+y,z)],2)
    early=newsum("unconfirmed");assert early+newsum("early")==newsum("requests")
    current=section("14 版   /   两个模拟应用的独立核验","已生效与未生效必须有业务记录支持。只有早期未决且后来可核实的请求，才进入本轮概率评分。",
        header,"siiiiip",[totals("380 ms · 只看通知",newsum("applied")-newsum("audit_applied"),newsum("refused")-newsum("audit_refused"),early),
        totals("1,200 ms · 只看原未决",newsum("audit_applied"),newsum("audit_refused"),newsum("audit_unknown")),
        totals("1,200 ms · 全部请求",newsum("applied"),newsum("refused"),newsum("unknown"))],2)
    learning=[]
    for name,r in zip(["首批","复验"],cur):
        v=r["counts"];nums=[v[k] for k in ["unconfirmed","updates_accepted","updates_pending","updates_retired","beyond"]]
        assert nums[0]==sum(nums[1:]);learning.append([name,*nums,nums[1]/nums[0]])
    total=[sum(r[i] for r in learning) for i in range(1,6)]
    learning.append(["合计",*total,total[1]/total[0]])
    updates=section("14 版   /   哪些证据真的进入经验库？","从预测时刻看：期末未到包括本轮结束后才送达的证据。未决、版本已失效及未到期的反馈均不更新。",
        ["批次","早期未决","实际更新","未决跳过","换版隔离","期末未到","更新占比"],"siiiiip",learning,2)
    metrics=["方法","首批 Brier","首批 NLL","首批 ECE","复验 Brier","复验 NLL","复验 ECE"]
    def compare(data,names):
        return [[label,*[d["metrics"][key][m] for d in data for m in ["brier","nll","ece"]]] for key,label in names]
    variants=[("frozen","冻结，不学习"),("pooled","跨应用混用并减权"),("sticky","分应用，换版沿用"),("versioned","分应用，换版清空"),("adaptive","分应用、换版清空并减权")]
    oldmethods=[("clock","只看经过时间"),("current","时间与当前提示"),("raw","加上历史记忆"),("calibrated","记忆与温度校准")]
    four=section("13 版   /   四种状态概率","两批分别有 1,227 和 1,223 个未收到通知的观察时刻。复验中调温后分数上升，未通过升级门槛。",metrics,"sdddddd",compare(old,oldmethods))
    two=section("14 版   /   有独立核验结论时的生效概率","两批分别有 2,783 和 2,891 个可评分请求。只比较本表内部；任务和分母均与 13 版不同。",metrics,"sdddddd",compare(cur,variants),4)
    ci=[]
    for k,label in variants[:-1]:
        ci.append([label,*[v for r in cur for v in [r["differences"][k]["delta"],*r["differences"][k]["ci95"]]]])
    intervals=section("14 版   /   自适应减对照：Brier 差值和 95% 区间","负值表示自适应误差更低。两批相对换版清空的区间均跨零，不能证明减权稳定更优。",
        ["对照","首批差值","下界","上界","复验差值","下界","上界"],"sdddddd",ci,3)
    phases=[]
    for n,caption in [("form","表单预填"),("queue","队列归档")]:
        for i,label in enumerate(("首批","复验")):
            for j in (0,1):
                d=cur[i]["byPhase"][n+str(j)]
                phases.append([caption,label,"第 1–12 轮" if not j else "第 13–24 轮",d["adaptive"]["n"],d["adaptive"]["actual"],
                               *[d[k]["brier"] for k in ("frozen","sticky","versioned","adaptive")]])
    ab=section("14 版   /   版本提示和隐性变化的差异","表单第 13 轮明确升级；队列版本不变但通过率上升。后四列为 Brier，越低越好。",
        ["模拟应用","批次","阶段","可评分","实际生效率","冻结","换版沿用","换版清空","再加减权"],"sssipdddd",phases)
    return [dict(name="10 结果对账",description="先看早期通知，再看独立业务记录。分母不同的行不能相加。",widths=[30,16,16,16,16,16,17],sections=[before,current,updates]),
            dict(name="11 概率对照",description="Brier 衡量概率误差，NLL 是对数损失，ECE 是分箱校准误差；三项均越低越好。",widths=[32,16,16,16,16,16,16],sections=[four,two,intervals]),
            dict(name="12 应用明细",description="对比同一模型在不同应用、不同阶段的误差。两批为独立种子；所有数据均为受控模拟。",widths=[17,11,18,12,16,13,14,14,15],sections=[ab])]

if __name__=="__main__":
    path=root/"tables.json";payload=summary()
    if path.exists():assert read(path)==payload
    else:
        with path.open("x",encoding="utf-8") as f:json.dump(payload,f,indent=2,ensure_ascii=False)
    print([(s["name"],sum(len(t["rows"]) for t in s["sections"])) for s in payload])
