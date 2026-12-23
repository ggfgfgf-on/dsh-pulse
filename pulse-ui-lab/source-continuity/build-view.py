import sys,json,runpy
from pathlib import Path
root=Path(__file__).resolve().parent
base=root.parents[1]/"pulse-hybrid"
module=runpy.run_path(str(base/"export_pulse_plan.py"))
stamp,parts=module["parse"]()
extra=json.loads((root/"tables.json").read_bytes())
statuses=module["STATUS"]
status=[[k,*[sum(row[col]==k for row in parts[page][3]) for page,col in ((3,3),(0,2),(1,2),(4,2))]] for k in statuses]
counts=[["核心必建",sum(row[2]=="核心必建" for row in parts[3][3])],["按需必建",sum(row[2]=="按需必建" for row in parts[3][3])],
        ["模型与算法",len(parts[1][3])],["实测依据",len(parts[7][3])]]
overview=dict(name="00 总览",description="同一项目按四种口径统计，各列单独阅读。",metrics=counts,sections=[
    dict(title="状态分布",note="已实测仅指注明范围通过。仅实验的模型不表示已用于真实业务。",header=["状态","交付能力","声音","模型","多模态"],
         formats="siiii",rows=status,highlight=-1)])
pages=[overview]
for k,(title,desc,cols,rows) in enumerate(parts,1):
    if k==8:
        for row in rows:
            path=(base/row[2]).resolve();assert path.is_relative_to(base.parent) and path.is_file()
    pages.append(dict(name=f"{k:02d} "+(module["NAV"][k-1] if k<9 else "更新记录"),description=desc if k<9 else "历史验收与本轮变更，按时间排序。",
        sections=[dict(title=title if k<9 else "历次变更",header=cols,formats="s"*len(cols),rows=rows,highlight=-1,
         note="R 编号可跳到实施计划，E 编号可跳到对应依据。" if k<8 else "")]))
pages.extend(extra)
key=extra[0]["sections"][1]["rows"][1]
pages[10]["metrics"]=[["14 版 · 早期未决",f"{key[1]:,}"],["独立核实",f"{key[5]:,}"],["仍未决",f"{key[4]:,}"],["未决核实率",f"{key[6]:.1%}"]]
positions={row[0]:row for table in parts[:5] for row in table[3]}
rows=pages[13]["sections"][0]["rows"]
for k,title,old,now,result,limit,ref in rows:
    item=positions[k];assert item[1]==title,k
pages[13]["metrics"]=[["第 15 版核对",str(len(rows))+" 行"],["调整状态",str(sum(r[2]!=r[3] for r in rows))+" 行"],["插件回归","111 / 111"],["缺权重回退","4 / 4"]]
paired=json.loads((root.parent/"skill-chains/paired.json").read_bytes());edge=json.loads((root.parent/"skill-chains/edge-discovered.json").read_bytes())
practice=json.loads((root.parent/"skill-chains/practice.json").read_bytes())
assert paired["chain"]["wrong"]==0 and edge["wrong"]==0 and edge["recorded"]==0
reduction=1-paired["chain"]["calls"]/paired["separate"]["calls"]
pages[16]["metrics"]=[["配对输入",str(paired["attempts"])],["正常完成",str(paired["fullReads"])],["正确交还",str(paired["chain"]["handoffs"])],["工具调用减少",f"{reduction:.0%}"]]
pages[17]["metrics"]=[["真实浏览器",str(len(edge["details"]))+" 次"],["正常完成",str(edge["matched"])],["异常交还",str(edge["handoffs"])],["误放",str(edge["wrong"])]]
pages[18]["metrics"]=[["合格示范",str(practice["verifiedDemos"])],["异常凭据",str(practice["conflicts"]) + " 类"],["启用后核验",str(practice["activeEvidence"])],["插件回归","118 / 118"]]
pages[16]["trace"]=[[row[0],row[1],row[2],row[4],row[5],row[6],next(a[8] for a in paired["pairs"] if a[1]==kind)] for row,kind in zip(pages[16]["sections"][0]["rows"],paired["types"])]
kinds=list(dict.fromkeys(r["kind"] for r in edge["details"]))
pages[17]["trace"]=[[item[0],*[r for r in edge["details"] if r["kind"]==kind]] for item,kind in zip(pages[17]["sections"][0]["rows"],kinds)]
assert len(pages)==127
import gzip,hashlib
def this52(n):return json.loads((root/(n+".json")).read_bytes())
plan52=this52("plan");terms52=this52("terms");kit52=this52("public");qa52=this52("verified")
vis52=this52("vision-audit");tim52=this52("timing");sound52=this52("audio-audit")
assert kit52["anonymous"] and kit52["files"]==210 and qa52["results"]["pass"]==357
assert hashlib.sha256((root/kit52["archive"]).read_bytes()).hexdigest()==kit52["sha256"]==qa52["sha256"]
def picture_set52(group):
    pixels=this52("pixels-"+group);grades=this52("verdicts-"+group);old=group=="legacy"
    if old:
        name="temporal-events/extra-15-0.json.gz"
        refs=[dict(file="../"+name,sha256=this52("prior")[name])]
    else:refs=this52(group+"-capture")["pairs"]
    result=[]
    for i,(p,g,ref) in enumerate(zip(pixels,grades,refs,strict=True)):
        payload=(root/ref["file"]).read_bytes();assert hashlib.sha256(payload).hexdigest()==ref["sha256"]
        raw=json.loads(gzip.decompress(payload));images={f["ordinal"]:f["jpeg"] for f in raw["frames"]}
        assert p["seed"]==g["seed"]==raw["seed"] and p["mode"]==g["mode"]
        timing=None if old else tim52[group]["rows"][i]
        scene=dict(seed=p["seed"],case=p["mode"] if group=="formal" else group,
            exit="simulated" if old else vis52[group]["rows"][i]["exit"],delay=timing and timing["stop"],frames=[])
        for obs,event in zip(p["frames"],g["frames"],strict=True):
            assert event["n"]==obs["n"]
            scene["frames"].append(dict(**event,at=round(obs["stamp"],2),jpeg=images[event["n"]],
                boxes=[x["region"] for x in obs["state"]],sent=obs["actual"] is not None))
        result.append(scene)
    return result
cases52=plan52["vision"]["trials"]|dict(visual=terms52["plain"],legacy=terms52["legacy"])
views52=[s for k in ("formal","visual","legacy") for s in picture_set52(k)]
assert len(views52)==53 and sum(len(x["frames"]) for x in views52)==1700
pages[124].update(cases=cases52,scenes=views52,labels=terms52,release=kit52)
pages[124]["metrics"]=[["正式受控窗口","48 个"],["首个替换帧被拦下","16 / 16"],["替换至结束 · 中位","41.38 ms"],["正常窗触发提醒","4 / 4"]]
def clips52(name,part):
    rows=this52(name+"-"+part)["results"];ret=[]
    for i,r in enumerate(rows,1):
        mode=r["k"];near=plan52["sound"]["words"][r["j"]] if mode not in ("side","same","reflection","dualMono") else None
        status=r["mode"] if name=="sep" else r["front"]["status"]
        ret.append(dict(k=mode,batch=part,id=i,near=near,label=r["label"],heard=r.get("heard"),status=status,
              raw=r["raw"],kept=r["kept"],expected=r["expected"],ms=r["ms"],rate=r["rate"],digest=r["digest"][:12]))
    return ret
pages[125].update(clips=clips52("audio","first")+clips52("audio","repeat"),pipe=this52("pipe"))
pages[126].update(clips=clips52("sep","extra")+clips52("sep","first")+clips52("sep","repeat"))
assert len(pages[125]["clips"])==sound52["audio"]["both"]["all"]["n"]==672 and len(pages[126]["clips"])==336
pages[125]["metrics"]=[["双声道合成混音","672 条"],["目标命中 / 64","64 → 32"],["误停 / 608","473 → 112"],["模拟解释器调用","5 → 1"]]
pages[126]["metrics"]=[["追加混音","224 条"],["目标命中 / 64","57 → 57"],["误停 / 160","64 → 22"],["同向误停 / 40","18 → 18"]]
def this51(n):return json.loads((root.parent/"causal-reads"/(n+".json")).read_bytes())
config51=this51("plan");labels51=this51("terms");release51=this51("public");checked51=this51("verified")
assert checked51["display"]=="Pulse" and checked51["results"]["pass"]==345 and release51["anonymous"]
assert hashlib.sha256((root.parent/"causal-reads"/release51["archive"]).read_bytes()).hexdigest()==release51["sha256"]
trials51={name:this51(name)["rows"] for name in labels51["batches"]}
assert all(len(v)==224 and sum(len(r["logs"]) for r in v)==1252 for v in trials51.values())
results51={"formal":this51("audit"),"strict":this51("strict-audit")}
pages[121].update(release=release51,labels=labels51,checks=checked51)
pages[121]["metrics"]=[["Windows 预览","0.3.0-preview.4"],["解压回归","345 / 345"],["两批配对","224 对"],["顺序异常拦截","72 / 72"]]
pages[122].update(plan=config51,trials=trials51)
pages[122]["metrics"]=[["正式场景","28 类"],["正式核验","448 次"],["逐步事件","2,504 条"],["服务重启","32 次"]]
pages[123].update(stats=results51)
pages[123]["metrics"]=[["新路径正常组","32 / 32"],["接管后误认","16 → 0"],["重启或重置误采纳","16 → 0"],["审计变造拒绝","48 / 48"]]
import gzip,hashlib
def this50(n):return json.loads((root.parent/"fresh-readback"/(n+".json")).read_bytes())
release50=this50("public");research50=this50("archive");stats50=this50("audit");terms50=this50("terms")
assert release50["anonymous"] and research50["release"]["anonymous"] and hashlib.sha256((root.parent/"fresh-readback"/release50["archive"]).read_bytes()).hexdigest()==release50["sha256"]
pages[118].update(release=release50,terms=terms50,archive=research50)
pages[118]["metrics"]=[["Windows 共用程序","1 个安装包"],["Git 研究条目","4,570 份"],["大文件与记录","2,444 份"],["权重与检查点","685 份"]]
from importlib.util import spec_from_file_location,module_from_spec
auditModule=spec_from_file_location("audit50",root.parent/"fresh-readback"/"audit.py");audit50=module_from_spec(auditModule);auditModule.loader.exec_module(audit50)
runs50={}
for name in ["formal","bulk-formal"]:
    # The v50 observations are archived. Check their own release hashes, not a newer checkout.
    raw50=(root.parent/"fresh-readback"/(name+".json")).read_bytes()
    assert hashlib.sha256(raw50).hexdigest()==this50("release")["evidence"][name+".json"]
    all50=json.loads(raw50)["rows"];assert len(all50)==72
    for t in all50:
        for q in t["arms"]:q["reason"]=audit50.inspect_arm(t,q)
    runs50[name]=[dict(seed=t["seed"],case=t["case"],app=t["app"],actor=t["actor"],target=t["intent"]["target"],arms=[dict(path=q["path"],ms=q["ms"],reason=q["reason"],message=q["result"]["text"],events=[[e["source"],e["ms"]] for e in q["reads"]]) for q in t["arms"]]) for t in all50]
pages[119].update(config=this50("bulk-plan"),stats=stats50,records=runs50)
pages[119]["metrics"]=[["正式核验","360 次"],["Word 双读 P95","200.76 ms"],["Excel 双读 P95","142.00 ms"],["无回执误认","0 次"]]
pages[120].update(synth=this50("synthetic"))
pages[120]["metrics"]=[["可重建参数","2 套"],["合成分片流","4,000 条"],["调度时序","288 段"],["署名来源","2,163 条"]]
import gzip,hashlib
def this49(n):return json.loads((root.parent/"verified-handoff"/(n+".json")).read_bytes())
summary49=this49("audit");all49=this49("formal")["records"];doc49=this49("office-records")["rows"];release49=this49("public");terms49=this49("terms")
assert len(all49)==120 and sum(len(r["logs"]) for r in all49)==592 and len(doc49)==36
assert release49["anonymous"] and hashlib.sha256((root.parent/"verified-handoff"/release49["archive"]).read_bytes()).hexdigest()==release49["sha256"]
pages[115].update(release=release49,checked=this49("verified"),terms=terms49)
pages[115]["metrics"]=[["插件回归","326 / 326"],["浏览器正式核验","120 项"],["Office 副本","36 份"],["无回执误认","0 / 36"]]
pages[116].update(plan=this49("plan"),trials=all49,counts=summary49["byCase"])
pages[116]["metrics"]=[["读应用记录","192 次"],["查独立流水","100 次"],["确认已生效","8 项"],["错误确认","0 项"]]
pages[117].update(plan=this49("office-plan"),trials=doc49,stats=summary49["office"])
pages[117]["metrics"]=[["无操作号的文档","36 份"],["同值不同来源","6 对"],["Excel 过期","1 / 18"],["Word 过期","9 / 18"]]
import gzip,hashlib
def this48(n):return json.loads((root.parent/"release-readiness"/(n+".json")).read_bytes())
m48=this48("summary");arc48=this48("archives");facts48=this48("late-audit");raw48=this48("late-records");plan48=this48("late-plan")
assert len(raw48["rows"])==144 and len(pages[112]["sections"][2]["rows"])==18
assert pages[112]["sections"][0]["rows"][-1][1:5]==[18,6,4,8]
pages[112].update(decisions=m48["decisions"],caps=pages[112]["sections"][2]["rows"])
pages[112]["description"]="第 48 版内部审阅阶段的记录，当前发布见第 121 页。"
pages[112]["metrics"]=[["白皮书交付项","18 项"],["限定范围已实测","6 项"],["已有入口","4 项"],["部分实现","8 项"]]
for k,v in arc48.items():
    assert hashlib.sha256((root.parent/"release-readiness"/v["archive"]).read_bytes()).hexdigest()==v["sha256"]
    v["hashes"]=sorted(v["hashes"])
pages[113].update(packs=arc48,clean={k:this48("clean-"+k) for k in arc48},mounted=this48("mounted"))
pages[113]["metrics"]=[["诊断包回归","27 / 27"],["完整插件回归","318 / 318"],["隔离宿主诊断","20 / 20"],["公开发布","尚未授权"]]
pages[114].update(cfg=plan48,rows=raw48["rows"],summary=facts48,terms=m48)
pages[114]["metrics"]=[["本机配对任务","144 组"],["无条件晚写生效","28 / 28"],["只核版本","12 / 28"],["加持有代次","0 / 28"]]
import gzip,hashlib
def this47(n):return json.loads((root.parent/"unreceipted"/(n+".json")).read_bytes())
facts47=this47("evidence");plan47=this47("plan");terms47=this47("terms");media47=this47("visual")
b47=(root.parent/"unreceipted"/"formal-records.json.gz").read_bytes();assert hashlib.sha256(b47).hexdigest()==this47("formal-capture")["hash"]
items47=[]
for r in json.loads(gzip.decompress(b47)):
    rec={k:r[k] for k in ("seed","case","key","nodes","trace","status","ms","rounds")}
    rec["methods"]=dict(zip(r["stored"]["done"],r["stored"]["methods"],strict=True))
    rec["changes"]=[{k:e[k] for k in ("actor","node","app","row","col","old","value")} for e in r["edits"]]
    rec["checks"]=[dict(node=c["node"],diagnosis=c["diagnosis"],sample={k:v for k,v in c["sample"].items() if k!="context"}) for c in r["checks"]]
    items47.append(rec)
assert len(items47)==128 and sum(len(t["trace"]) for t in items47)==1228 and len(facts47["pairs"])==16
pages[109].update(runs=items47,cfg=plan47,terms=terms47,paired=facts47["pairs"])
pages[109]["metrics"]=[["正式任务","128 项"],["回复缺失","80 次"],["同读、不同来源","16 对"],["原步骤重发","0 次"]]
pages[110].update(offers=this47("probe")["calls"],layout=this47("layout"),graphs=this47("graphs"))
pages[110]["metrics"]=[["决策进程重开","88 次"],["旧选择失效","8 / 8"],["模拟采纳","12 次"],["图形压力试验","72 张图"]]
visual47=[]
for v in media47["rows"]:
    sample={k:v[k] for k in ("file","index","size","group")};path=root.parent/("network-recovery" if v["group"] in ("main","repeat") else "temporal-events")/v["file"]
    source=path.read_bytes();assert hashlib.sha256(source).hexdigest()==v["sha"];frames=json.loads(gzip.decompress(source))["frames"]
    a=v["native"];b=v["python"];assert a["timeline"]==b["timeline"]
    sample["clock"]=[[v[k]["ready"],v[k]["first"]] for k in ("python","native")]
    sample["frames"]=[[f["jpeg"],*a["timeline"][i],b["frames"][i][2],a["frames"][i][2]] for i,f in enumerate(frames)]
    visual47.append(sample)
assert sum(len(v["frames"]) for v in visual47)==1727
pages[111].update(audio=facts47["speech"],visual=facts47["visual"],examples=visual47)
pages[111]["metrics"]=[["主测首对 P95","83.14 ms"],["同貌替换误续","36 / 36 帧"],["离线混合输入","560 条"],["扩窗长回声命中","29 / 32"]]
import gzip,hashlib
def this46(n):return json.loads((root.parent/"network-recovery"/(n+".json")).read_bytes())
facts46=this46("evidence");terms46=this46("terms");reports46=this46("formal-audit");plans46=this46("plan")
zip46=(root.parent/"network-recovery"/"formal-records.json.gz").read_bytes();assert hashlib.sha256(zip46).hexdigest()==this46("formal-capture")["hash"]
trials46=[]
for run46,d in zip(json.loads(gzip.decompress(zip46)),reports46["details"],strict=True):
    assert (run46["seed"],run46["kind"])==(d["seed"],d["kind"])
    wire46=run46["wire"];history=[]
    for frame in run46["trace"]:
        if frame["type"]=="send":
            matches=[x for x in wire46 if x["kind"]=="deliver" and x["request"]==frame["request"] and x["mode"] not in ("duplicate","late")];assert len(matches)==1
            frame["mode"]=matches[0]["mode"];frame["serverResult"]=matches[0].get("reply");del frame["request"]
        history.append(frame)
    trials46.append(dict(detail=d,trace=history))
assert len(trials46)==144 and sum(len(x["trace"]) for x in trials46)==4148
pages[106].update(lost=this46("lost"),cfg=plans46,labels=terms46,runs=trials46,stats=facts46["total"])
pages[106]["metrics"]=[["正式任务","144 项"],["未获完整回复","48 次"],["其中最终生效","36 次"],["其中未生效","12 次"]]
pages[107].update(wall=this46("wall"),races=this46("handover"),diagnosis=this46("probe")["calls"],layout=this46("layout"))
pages[107]["metrics"]=[["超过保留条件","16 项未决"],["真实时钟补验","6 组"],["旧主持有者在线","12 组"],["当前会话诊断","12 / 12"]]
pages[108].update(audio=this46("sound-plan"),stressPlan=this46("contrast-plan"),speech=facts46["speech"],stress=facts46["stress"],clock=facts46["clock"])
pages[108]["metrics"]=[["离线识别","1,848 次"],["64 ms 基础命中","128 / 128"],["64 ms 压力命中","11 / 48"],["冷启动比较","24 对"]]
import gzip,hashlib
def this45(n):return json.loads((root.parent/"durable-takeover"/(n+".json")).read_bytes())
plan45=this45("plan");labels45=this45("terms");proof45=this45("evidence");summary45=proof45["summary"];details45=this45("formal-audit")["details"]
packed45=(root.parent/"durable-takeover"/"formal-records.json.gz").read_bytes();assert hashlib.sha256(packed45).hexdigest()==this45("formal-capture")["hash"]
cases45=[]
for record,detail in zip(json.loads(gzip.decompress(packed45)),details45,strict=True):
    assert record["kind"]==detail["kind"] and record["seed"]==detail["seed"]
    timeline=record["trace"];assert [e["event"] for e in timeline]==detail["events"]
    cases45.append(dict(detail=detail,timeline=timeline,boots=[q["boot"] for q in record["processes"]],rows=record["files"]["journal"]))
assert len(cases45)==112 and sum(len(c["timeline"]) for c in cases45)==2584
pages[103].update(config=plan45,terms=labels45,trials=cases45,summary=summary45)
pages[103]["metrics"]=[["正式任务","112 项"],["三进程退出重开","116 轮"],["实际业务写入","312 次"],["重开到初查 P95","259.81 ms"]]
pages[104].update(races=this45("races"),gap=this45("gap"),layout=this45("layout"),proof=proof45)
pages[104]["metrics"]=[["旧主在线竞争","12 组"],["接管空档受理","8 / 8"],["换主后旧包拒绝","12 / 12"],["审计反例拒绝","24 / 24"]]
pages[105].update(sound=this45("sound-plan"),voice=proof45["speech"],timing=proof45["clock"])
pages[105]["metrics"]=[["无预热视觉对照","24 对"],["合成混合输入","448 条"],["分段重估停止命中","126 / 128"],["误停","0 / 320"]]
import gzip,hashlib
def this44(n):return json.loads((root.parent/"async-recovery"/(n+".json")).read_bytes())
state44=this44("formal-audit");spec44=this44("plan");timing44=this44("summary");sounds44=[];report44=this44("integrity");words44=this44("terms")
z=(root.parent/"async-recovery"/"formal-records.json.gz").read_bytes();assert hashlib.sha256(z).hexdigest()==this44("formal-capture")["sha"]
windows44=[];projection44=this44("projection");tokens44=projection44["results"]
for r in json.loads(gzip.decompress(z)):
    record={k:r[k] for k in ("seed","case","firstKey","key","waitMs","ms","status","trace")}
    record["diagnoses"]=[{k:x[k] for k in ("op","step","attempt","result","late","review")} for x in tokens44 if (x["seed"],x["case"])==(r["seed"],r["case"])]
    record["targets"]=[]
    for item in r["published"]:
        sheet=item["rows"];h=sheet[0];col=("Note" if "Note" in h else "Comment") if item["step"]==1 else ("Tag" if "Tag" in h else "Label")
        row=next(v for v in sheet[1:] if v[h.index("Key" if "Key" in h else "Record")]==item["key"])
        record["targets"].append(dict(step=item["step"],value=row[h.index(col)],key=item["key"],row=sheet.index(row)+1,epoch=item["epoch"]))
    assert len(record["diagnoses"])==len(r["requests"]);windows44.append(record)
assert len(windows44)==144 and sum(len(r["trace"]) for r in windows44)==2646
pages[100].update(plan=spec44,cases=windows44,report=state44,terms=words44,stats=report44)
pages[100]["metrics"]=[["正式任务","144 次"],["在途停止或改口","24 次"],["停后才落盘","18 次"],["仅回执晚到","6 次"]]
pages[101].update(inside=this44("inside"),projection=projection44["totals"],layout=this44("layout"))
pages[101]["metrics"]=[["进程硬退出","30 次"],["核实后完成","24 次"],["重复请求被拒","48 组"],["主模型试跑","264 条"]]
for key in ("speech","voice-check","drift"):
    data=this44(key);sounds44.append({"summary":data["summary"],"rows":[[v["phrase"],v["rate"],v["gain"],v["expected"],v.get("variant"),{k:[a["heard"],a["stop"]] for k,a in v["outputs"].items()}] for v in data["results"]]})
pages[102].update(speech=sounds44,timing=timing44,parity=this44("parity"))
pages[102]["metrics"]=[["视觉配对","36 对"],["预热后首组 P95",f"{timing44['both']['ready']['first'][1]:.2f} ms"],["同图逐帧一致","1,090 / 1,090"],["语音路径比较","924 次"]]
import gzip,hashlib
def this43(n):return json.loads((root.parent/"application-proof"/(n+".json")).read_bytes())
summary43=this43("summary");report43=this43("office-audit");claims43=this43("proof");cfg43=this43("terms")
rawOffice=(root.parent/"application-proof"/"office-records.json.gz").read_bytes();assert hashlib.sha256(rawOffice).hexdigest()==this43("office-capture")["sha"]
office=[]
for r in json.loads(gzip.decompress(rawOffice)):
    diagrams={}
    for app in ("excel","word"):
        def layout(rows):
            names=[cfg43["keys"][k] for k in rows[0]];return [[v[names.index(col)] for col in ("编号","实例","项目","备注","标签","凭据")] for v in rows[1:]]
        before,after=layout(r["before"][app]),layout(r["after"][app])
        for row in after:
            if row[-1].startswith("P43-"):row[-1]="已写标记"
        diagrams[app]=[before,after]
    office.append(dict(seed=r["seed"],case=r["case"],key=r["key"],status=r["status"],duration=r["duration"],trace=r["trace"],phases=r["phases"],log=[q["index"] for q in r["log"]],witnesses=r["witnesses"],tables=diagrams))
assert len(office)==126 and len({(v["case"],v["seed"]) for v in office})==126
pages[97].update(cases=office,labels=cfg43,results=report43,proof=claims43)
pages[97]["metrics"]=[["正式任务","126 次"],["完成 / 拦截 / 未决","48 / 66 / 12"],["发布到目标副本","102 次"],["旁路字段错写","0 / 3,468"]]
pages[98].update(reuse=this43("reuse"),resources=this43("resources"),prior=this43("app-pilot-audit"))
pages[98]["metrics"]=[["控制器硬退出","18 次"],["核实后完成","12 次"],["退出后保持未决","6 次"],["失去凭据未决","另 6 次"]]
data43=[]
for group in ("timing","cold","aligned","confirm"):data43.extend(this43(group+"-results"))
assert len(data43)==126;even43=summary43["delivery"]["ready"];legacy43=summary43["delivery"]["legacy"]
pages[99].update(runs=data43,summary=summary43,pairs=this43("paired"),names=json.loads((root.parent/"temporal-events/evaluation.json").read_bytes())["sceneNames"])
pages[99]["metrics"]=[["交付版现场配对","36 对"],["长间隔（原 → 新）",str(legacy43["interruptions"])+" → "+str(even43["interruptions"])],["预热后首组 P50",f"{even43['first'][0]:.2f} ms"],["含准备 P50",f"{even43['inclusive'][0]:.2f} ms"]]
import gzip,hashlib
def this42(n):return json.loads((root.parent/"temporal-events"/(n+".json")).read_bytes())
source42=this42("summary");timeline42=this42("replay");checks42=this42("delivery");settings42=this42("evaluation");stats42=this42("comparison")
names42={"verification":"交付主测","challenge":"变化验证","extra":"修订边界","final":"修订主测","repeat":"修订复验","main":"初版主测","check":"初版复验","guard":"初版边界"}
pages[94].update(config=settings42,names=names42,counts=source42,paired=this42("paired"),timing=checks42)
pages[94]["metrics"]=[["交付版新窗口","45 个"],["条件满足后命中","27 / 27"],["提前或误报","0 次"],["满足至提醒 P95",f"{checks42['due'][1]:.1f} ms"]]
windows42=[];totals42=0
for group in names42:
    rows=this42(group+"-scores");raws=this42(group+"-capture")
    for run,meta,methods in zip(rows,raws,timeline42[group],strict=True):
        z=(root.parent/"temporal-events"/meta["file"]).read_bytes();assert hashlib.sha256(z).hexdigest()==meta["hash"]
        trial=json.loads(gzip.decompress(z));images={t["ordinal"]:t["jpeg"] for t in trial["frames"]}
        assert trial["seed"]==run["seed"]==methods["seed"] and trial["index"]==run["index"]==methods["index"]
        assert not (trial["reference"]["inputs"] or trial["reference"]["controls"] or trial["afterStop"])
        saved={k:run[k] for k in ("group","index","seed","size","condition","reason","real","delay","events")}
        saved["methods"]={"live":methods["live"],**methods["series"]};saved["rows"]=[]
        for row in run["rows"]:
            t=row["temporal"]["snapshot"];step={k:row[k] for k in ("n","ms","post","receive","serial","targets","truth")}
            step.update(t);step["image"]=images[row["n"]];step["events"]=[e["type"] for e in row["temporal"]["events"]]
            saved["rows"].append(step)
        windows42.append(saved);totals42+=len(saved["rows"])
assert len(windows42)==146 and totals42==6701
pages[95].update(runs=windows42,errors=this42("audit")["failures"],jitter=this42("jitter")["summary"],drops={g:d["summary"] for g,d in this42("one-drop").items()})
pages[95]["metrics"]=[["全部批次","146 窗"],["原图与反馈","6,701 帧"],["只读查询","1,230 次"],["保留失败窗口","5 个"]]
pages[96].update(overview=stats42,clocks=this42("clocks"),sensitivity=this42("sensitivity"),vision=this42("vision-shift"),forecast=this42("final-forecast"),probe=this42("probe"))
pages[96]["metrics"]=[["范围已实测","6 / 18"],["另有入口","4 / 18"],["仍为实验","10 项"],["真实写入全项验收","0 / 6"]]
def this41(n):return json.loads((root.parent/"visual-scene"/(n+".json")).read_bytes())
import gzip,hashlib
report41=this41("summary");plan41=this41("final-plan");verification41=this41("verification");primary41=report41["final"];out41=primary41["counts"][2];streams41=[]
for group in ("final","extra","main","check","guard"):
    for meta,w in zip(this41(group+"-capture"),this41(group+"-results"),strict=True):
        z=(root.parent/"visual-scene"/meta["file"]).read_bytes();assert hashlib.sha256(z).hexdigest()==meta["hash"]
        raw=json.loads(gzip.decompress(z));images={f["ordinal"]:f["jpeg"] for f in raw["frames"]}
        assert raw["reference"]["controls"]==0 and raw["reference"]["inputs"]==0 and raw["index"]==w["index"] and raw["seed"]==w["seed"]
        for row in w["rows"]:row["image"]=images[row["n"]]
        streams41.append(w)
assert len(streams41)==67 and sum(len(w["rows"]) for w in streams41)==2982
pages[91]["setup"]=plan41;pages[91]["compare"]=report41;pages[91]["pair"]=this41("paired")
pages[91]["metrics"]=[["终版主测","21 窗"],["不同组重复占用","49 → 0"],["遮挡线索","17 / 17"],["同貌误续","90 / 90"]]
pages[92]["streams"]=streams41;pages[92]["faults"]=verification41["faults"]
pages[92]["metrics"]=[["原始反馈","2,982 帧"],["主测关系正确","595 / 628"],["未给关系","33 次"],["四对象边界误判","1 次"]]
pages[93]["bench"]=this41("compute");pages[93]["batches"]=verification41["groups"]
pages[93]["metrics"]=[["反馈 P50",f"{primary41['delay'][0]:.2f} ms"],["绘制 P50",f"{primary41['render'][0]:.2f} ms"],["已测窗口","67 个"],["插件回归",str(this41("tests")["pass"])+" 项"]]
def this40(n):return json.loads((root.parent/"appearance-bank"/(n+".json")).read_bytes())
report40=this40("summary");plan40=this40("plan");check40=this40("verification");data40=[]
for group in ("main","check","guard","confirm"):data40.extend(this40(group+"-scores"))
assert len(data40)==48 and sum(len(w["rows"]) for w in data40)==2562
pages[88]["config"]=plan40;pages[88]["summary"]=report40;pages[88]["paired"]=this40("paired")
pages[88]["metrics"]=[["独立主测","21 窗"],["完整路径正确","872 / 902"],["竞争期误报","0 / 65"],["同貌替身误续","115 / 115"]]
# Include only the locally drawn benchmark frames, indexed by the original observation ordinal.
import gzip,hashlib
for group in ("main","check","guard","confirm"):
    for meta in this40(group+"-capture"):
        z=(root.parent/"appearance-bank"/meta["file"]).read_bytes();assert hashlib.sha256(z).hexdigest()==meta["hash"]
        sample=json.loads(gzip.decompress(z));images={f["ordinal"]:f["jpeg"] for f in sample["frames"]}
        assert sample["reference"]["controls"]==0 and sample["reference"]["inputs"]==0
        w=next(v for v in data40 if v["group"]==group and v["index"]==meta["index"] and v["seed"]==meta["seed"])
        for row in w["rows"]:row["frame"]=images[row["n"]]
pages[89]["runs"]=data40;pages[89]["returns"]=check40["returns"]
pages[89]["metrics"]=[["实测反馈","2,562 帧"],["主测与复验找回","6 / 6"],["首次采样起 P50","97.48 ms"],["画布重现起 P50","159.30 ms"]]
pages[90]["device"]=this40("compute");pages[90]["encoder"]=this40("encoder")["scores"]
pages[90]["metrics"]=[["CPU 粗搜 P50","6.00 ms"],["OpenCL 粗搜 P50","34.27 ms"],["每路热测","120 次"],["插件回归",str(this40("tests")["pass"])+" 项"]]
def this39(n):return json.loads((root.parent/"visual-tracks"/(n+".json")).read_bytes())
data39=this39("results");summary39=this39("summary");config39=this39("plan");verify39=this39("verification");f39=verify39["groups"]["final"]
assert len(data39)==36 and sum(len(r["rows"]) for r in data39)==4006 and f39["sent"]==2519
pages[85]["setup"]=config39;pages[85]["results"]=summary39;pages[85]["aggregate"]=this39("paired")["scenes"]
pages[85]["metrics"]=[["主测窗口","21 个"],["目标分开时正确","5,235 / 5,604"],["同纹交叉后未报","360 次"],["同纹替身误续","199 / 199"]]
pages[86]["tracks"]=data39;pages[86]["metrics"]=[["交叉后恢复","6 / 6"],["短遮挡后恢复","3 / 3"],["重叠给框","0 / 96"],["缺席给框","0 / 18"]]
pages[87]["clock"]=verify39;pages[87]["draw"]=this39("loss-check");pages[87]["predict"]=this39("forecast")["results"]
pages[87]["metrics"]=[["宿主发送",str(f39["sent"])],["面板接收",str(f39["accepted"])],["内存绘制 P50",f"{verify39['render'][0]:.2f} ms"],["插件回归",str(this39("tests")["pass"])+" 项"]]
def this38(n):return json.loads((root.parent/"identity-memory"/(n+".json")).read_bytes())
cfg38=this38("plan");main38=this38("verified-results");checks38=this38("check-results");raw38=this38("counterfactual");report38=this38("verified-summary");coverage38=this38("coverage")
groups38=list(cfg38["groups"]);valid38=[r for group in groups38 for r in main38[group]];methods38=cfg38["methods"]
assert len(valid38)==27 and len(checks38)==18 and len(raw38["windows"])==45
assert sum(len(r["details"]) for r in valid38)==432 and sum(len(r["negative"]) for r in valid38)==216
pages[82]["setup"]=cfg38;pages[82]["compare"]=this38("paired");pages[82]["measure"]=report38
pages[82]["metrics"]=[["终版主测","27 窗"],["逐帧位移 · 干扰",str(report38["methods"]["motion"]["unexpected"])+" / 72"],["核对实例 · 可归属干扰",str(report38["methods"]["record"]["unexpected"])+" / 72"],["有记录组 · 确认",str(report38["methods"]["record"]["eligible"]["confirmed"])+" / 126"]]
pages[83]["windows"]=raw38["windows"];loss38=this38("losses");pages[83]["failure"]=loss38["counts"]
for w in raw38["windows"]:
    options=checks38 if w["group"]=="check" else main38[w["group"]]
    match=next(r for r in options if all(r[k]==w[k] for k in ("seed","method","variant")))
    for clip in w["clips"]:
        clip["measurement"]=next(e for e in match["details"]+match["negative"] if e["token"]==clip["token"])
        if w["group"]!="check" and w["method"]=="record":clip["loss"]=next((r["code"] for r in loss38["examples"] if r["seed"]==w["seed"] and r["token"]==clip["token"]),None)
pages[83]["metrics"]=[["记录路 · 目标","144 次"],["完整确认","108 次"],["未提供记录","18 次"],["未归属提示","1 条"]]
pages[84]["past"]=this38("previous-cases")["examples"];pages[84]["pairs"]=raw38["main"];pages[84]["coverage"]=coverage38["final"]
pages[84]["metrics"]=[["第 37 版同貌误报","9 / 9"],["同帧对照","9 窗"],["压力测试","18 窗"],["回归通过",str(this38("tests")["pass"])+" 项"]]
def this37(n):return json.loads((root.parent/"stage-memory"/(n+".json")).read_bytes())
cfg37=this37("plan");measured37=this37("results");paired37=this37("paired")["comparisons"];timing37=this37("full-timing");checks37=this37("check-results")+this37("final-results")+this37("strong-results")
arms37=cfg37["methods"];groups37=list(cfg37["phases"]);valid37=[r for key in groups37 for r in measured37[key]]
assert len(valid37)==36 and len(checks37)==35 and len(timing37["windows"])==66
assert sum(len(r["details"]) for r in valid37)==576 and sum(len(r["negative"]) for r in valid37)==288
pages[79]["config"]=cfg37;pages[79]["compare"]=paired37;pages[79]["stats"]=this37("summary")["batches"]
pages[79]["metrics"]=[["主测新窗","36 个"],["长前奏 · 顺序",str(pages[79]["stats"]["first"]["ordered"]["total"]["confirmed"])+" / 48"],["备选终态 · 双终态",str(pages[79]["stats"]["second"]["variants"]["terminal"][1]["confirmed"])+" / 24"],["短遮挡 · 完整规则",str(pages[79]["stats"]["covered"]["memory"]["total"]["confirmed"])+" / 48"]]
pages[80]["runs"]=[]
for r in valid37+[q for q in checks37 if q["variant"]>=10]:
    w=next(t for t in timing37["windows"] if t["group"]==r["group"] and t["seed"]==r["seed"] and t["method"]==r["method"] and t["variant"]==r["variant"])
    for clip in w["clips"]:
        evidence=next(e for e in r["details"]+r["negative"] if e["token"]==clip["token"]);clip["evidence"]=evidence
        clip["fired"]=[clip["token"] in t["hits"]+t["noise"] for t in w["cases"]]
    pages[80]["runs"].append(w)
pages[80]["metrics"]=[["有效目标","576 次"],["干扰","288 次"],["前奏提前提示",str(sum(r["preTriggers"] for r in valid37))+" 次"],["完整规则同貌误报",str(this37("summary")["methods"]["memory"]["negatives"][-1])+" / 9"]]
pages[81]["past"]=this37("audit36");pages[81]["sweep"]=timing37["summary"]
pages[81]["metrics"]=[["旧版无通知","38 个"],["清晰帧不足","27 个"],["独立复验","20 + 6 + 9 窗"],["回归通过",str(this37("tests")["pass"])+" 项"]]
def this36(n):return json.loads((root.parent/"context-policy"/(n+".json")).read_bytes())
plan36=this36("plan");results36=this36("results");hist36=this36("history");checks36=this36("check-results");shadow36=this36("shadow")
modes36=list(plan36["labels"]);policies36=list(plan36["profiles"]);keys36=["first","second","drift"]
active36=[r for g in keys36 for r in results36[g]]
assert len(active36)==54 and sum(len(r["details"]) for r in active36)==864 and sum(len(r["negative"]) for r in active36)==432
assert len(checks36)==17 and len(shadow36["windows"])==54
pages[76]["context"]={"plan":plan36,"fitted":hist36["fitted"],"risk":this36("paired")["profiles"],"cv":hist36["validation"]}
pages[76]["metrics"]=[["历史窗口",str(len(hist36["records"]))+" 个"],["独立种子","18 个"],["满足换档条件",str(sum(t["reason"]=="selected" for q in hist36["fitted"].values() for t in q.values()))+" / 12"],["主测实际换档",str(sum(bool(t["context"] and t["context"]["selected"]) for t in active36))+" / 27"]]
pages[77]["batches"]=[[[next(w for w in results36[g] if w["method"]==m and w["size"]==i) for m in modes36] for i in range(3)]for g in keys36]
pages[77]["metrics"]=[["独立新窗口","54 个"],["目标 / 干扰","864 / 432"],["完整确认",str(sum(e["confirmed"] for v in active36 for e in v["details"]))],["来源不明",str(sum(r["unknown"] for r in active36))]]
pages[78]["replay"]=shadow36;pages[77]["clocks"]=this36("clocks")
pages[78]["metrics"]=[["同帧序列","54 组"],["计分任务","3 种"],["单独复验","17 窗"],["回归通过",str(this36("tests")["pass"])+" 项"]]
def this35(n):return json.loads((root.parent/"policy-learning"/(n+".json")).read_bytes())
plan35=this35("plan");groups35=this35("results");fit35=this35("history");choice35=this35("choices");arms35=list(choice35["strategies"])
pages[73]["learn"]={"profiles":plan35["profiles"],"fit":fit35["profiles"],"scores":fit35["scores"],"risk":this35("paired")["profiles"],"arms":arms35,"labels":{**plan35["anchorLabels"],"speed":"推荐 16 ms"}}
pages[73]["metrics"]=[["训练窗口","15 个"],["候选配置","255 组"],["独立新窗口","30 个"],["通过胜出门槛",str(sum(v["passed"] for v in pages[73]["learn"]["risk"].values()))+" / 3"]]
pages[74]["batches"]=[[[next(w for w in groups35[batch] if w["method"]==m and w["size"]==i) for m in arms35] for i in range(3)] for batch in ("first","second")]
valid35=groups35["first"]+groups35["second"];check35=this35("check-results")
assert len(valid35)==30 and len(check35)==23
pages[74]["metrics"]=[["有效目标",str(sum(len(v["details"]) for v in valid35))],["干扰",str(sum(len(v["negative"]) for v in valid35))],["完整确认",str(sum(e["confirmed"] for r in valid35 for e in r["details"]))],["来源不明",str(sum(v["unknown"] for v in valid35))]]
pages[75]["extra"]=[r for r in check35 if r["variant"] in (10,11)]
pages[75]["metrics"]=[["过渡对照","18 窗"],["授权与失效","5 窗"],["配对次数","5,000"],["回归通过",str(this35("tests")["pass"])+" 项"]]
def this34(n):return json.loads((root.parent/"adaptive-review"/(n+".json")).read_bytes())
cfg34=this34("plan");logs34=this34("results");totals34=this34("summary")["methods"];modes34=cfg34["methods"]
pages[70]["batches"]=[[[next(r for r in logs34[group] if r["size"]==s and r["method"]==m) for m in modes34] for s in range(3)] for group in ("first","second")]
runs34=[r for b in pages[70]["batches"] for g in b for r in g]
assert sum(len(r["details"]) for r in runs34)==384 and sum(len(r["negative"]) for r in runs34)==192
pages[70]["metrics"]=[[label+" · 16 ms 确认",str(totals34[m]["bins"][0]["confirmed"])+" / 24"] for label,m in zip(cfg34["labels"],modes34)]
pages[71]["metrics"]=[[label+" · 干扰通知",str(totals34[m]["unexpected"])+" / 48"] for label,m in zip(cfg34["labels"],modes34)]
timing34=this34("timing");checks34=this34("check-results")
for w in timing34["windows"]:
    if w["batch"]=="check":continue
    stored=next(r for r in runs34 if r["seed"]==w["seed"] and r["method"]==w["method"])
    stored["decisions"]=next(r for r in w["runs"] if r["actual"])["decisions"]
pages[71]["sweep"]=timing34["sweep"]
pages[72]["tracks"]=[]
for w in timing34["windows"]:
    if w["variant"] not in (10,11):continue
    actual=next(r for r in w["runs"] if r["actual"])
    row=next(r for r in checks34 if r["variant"]==w["variant"] and r["size"]==w["size"] and r["method"]==w["method"])
    for track,event in zip(actual["tracks"],row["details"],strict=True):
        assert event["token"]==track["token"];track["actual"]=event;track["limits"]=[event["token"] in q["hits"] for q in w["runs"]]
    pages[72]["tracks"].append(dict(size=w["size"],variant=w["variant"],tracks=actual["tracks"]))
assert len(pages[72]["tracks"])==6
def total34(variant,m):return str(sum(e["confirmed"] for r in checks34 if r["variant"]==variant and r["method"]==m for e in r["details"]))+" / 48"
pages[72]["metrics"]=[["固定复查 · 过渡确认",total34(10,"review")],["自适应 · 过渡确认",total34(10,"fast")],["长过渡 · 确认",total34(11,"fast")],["插件回归",str(this34("tests")["pass"])+" 项"]]
def this33(n):return json.loads((root.parent/"visual-recovery"/(n+".json")).read_bytes())
cfg33=this33("plan");logs33=this33("results");totals33=this33("summary")["methods"];modes33=cfg33["methods"]
pages[67]["batches"]=[[[next(r for r in logs33[group] if r["size"]==s and r["method"]==m) for m in modes33] for s in range(3)] for group in ("first","second")]
runs33=[r for b in pages[67]["batches"] for g in b for r in g]
assert sum(len(r["details"]) for r in runs33)==384 and sum(len(r["negative"]) for r in runs33)==192
pages[67]["metrics"]=[[label+" · 完整确认",str(totals33[m]["total"]["confirmed"])+" / 96"] for label,m in zip(cfg33["labels"],modes33)]
pages[68]["metrics"]=[[label+" · 干扰通知",str(totals33[m]["unexpected"])+" / 48"] for label,m in zip(cfg33["labels"],modes33)]
pages[68]["lab"]=this33("samples");assert len(pages[68]["lab"]["all"])==768
pages[69]["history"]=this33("old-replay-final")
timing33=this33("timing");check33=this33("check-results");rows33=[r for r in check33 if r["variant"]==10]
pages[69]["traces"]=[w for w in timing33["windows"] if w["variant"]==10]
assert len(rows33)==len(pages[69]["traces"])==6
pages[69]["observation"]=rows33
pages[69]["metrics"]=[[labels+" · 实窗确认",str(sum(e["confirmed"] for r in rows33 if r["method"]==m for e in r["details"]))+" / 48"] for m,labels in [("review","严格复查"),("recover","允许恢复")]]+[["旧例 · 逐帧重放","3 段"],["插件回归",str(this33("tests")["pass"])+" 项"]]
def this32(n):return json.loads((root.parent/"visual-exemplar"/(n+".json")).read_bytes())
cfg32=this32("plan");logs32=this32("results");totals32=this32("summary")["methods"];modes32=cfg32["methods"]
pages[64]["batches"]=[[[next(r for r in logs32[group] if r["size"]==s and r["method"]==m) for m in modes32] for s in range(3)] for group in ("first","second")]
runs32=[r for b in pages[64]["batches"] for g in b for r in g]
assert sum(len(r["details"]) for r in runs32)==384 and sum(len(r["negative"]) for r in runs32)==192
pages[64]["metrics"]=[[label+" · 完整确认",str(totals32[m]["total"]["confirmed"])+" / 96"] for label,m in zip(cfg32["labels"],modes32)]
pages[65]["metrics"]=[[label+" · 干扰通知",str(totals32[m]["unexpected"])+" / 48"] for label,m in zip(cfg32["labels"],modes32)]
pages[66]["lab"]=this32("samples");assert len(pages[66]["lab"]["all"])==960
pages[66]["metrics"]=[["合成图案","8 种"],["原生匹配器","960 组"],["独立复验","9 窗"],["插件回归",str(this32("tests")["pass"])+" 项"]]
def this31(n):return json.loads((root.parent/"frame-integrity"/(n+".json")).read_bytes())
cfg31=this31("plan");logs31=this31("results");totals31=this31("summary")["methods"];modes31=cfg31["methods"]
pages[61]["batches"]=[[[next(r for r in logs31[group] if r["size"]==s and r["method"]==m) for m in modes31] for s in range(3)] for group in ("first","second")]
runs31=[r for batch in pages[61]["batches"] for g in batch for r in g]
assert sum(len(r["details"]) for r in runs31)==384 and sum(len(r["negative"]) for r in runs31)==192
pages[61]["metrics"]=[[name+" · 干扰通知",str(totals31[m]["unexpected"])+" / 48"] for name,m in zip(cfg31["labels"],modes31)]
pages[62]["metrics"]=[[name+" · 完整确认",str(totals31[m]["total"]["confirmed"])+" / 96"] for name,m in zip(cfg31["labels"],modes31)]
pages[63]["examples"]=this31("examples")
seq31=[r for r in this31("check-results") if r["variant"]==5]
counts31=[sum(len(r[k]) for r in seq31) for k in ("details","negative")]
assert counts31==[18,30] and all(e["confirmed"] for r in seq31 for e in r["details"]) and not any(e["fired"] for r in seq31 for e in r["negative"])
pages[63]["metrics"]=[["实窗顺序 · 回读确认","18 / 18"],["无效顺序 · 触发","0 / 30"],["合成试跑",str(sum(len(e["runs"]) for e in pages[63]["examples"]))+" 组"],["插件回归",str(this31("tests")["pass"])+" 项"]]
import gzip,base64
def this30(n):return json.loads((root.parent/"reaction-window"/(n+".json")).read_bytes())
plan30=this30("plan");summary30=this30("summary")["methods"];logs30=this30("results");modes30=plan30["methods"]
pages[58]["series"]=[[[next(r for r in logs30[group] if r["size"]==sz and r["method"]==mode) for mode in modes30] for sz in range(4)] for group in ("first","second")]
assert sum(len(r["details"]) for batch in pages[58]["series"] for size in batch for r in size)==512
pages[58]["metrics"]=[[label+" · 已确认",str(summary30[k]["total"]["confirmed"])+" / 128"] for k,label in zip(modes30,plan30["labels"],strict=True)]
pages[59]["metrics"]=[[label+" · 回读中位数",format(summary30[k]["total"]["receiptMs"][0],".2f")+" ms"] for k,label in zip(modes30,plan30["labels"],strict=True)]
pages[60]["examples"]=this30("examples")
c30=this30("check-results");confirmed30=[sum(e["confirmed"] for row in c30 if row["variant"]==v for e in row["details"] if e["span"]<=16) for v in (0,5)]
pages[60]["metrics"]=[["单帧 · 短闪确认",str(confirmed30[0])+" / 64"],["双帧 · 短闪确认",str(confirmed30[1])+" / 64"],["主测 · 未归属通知",str(sum(v["notifications"]-v["total"]["notified"] for v in summary30.values()))+" 次"],["插件回归",str(this30("tests")["pass"])+" 项"]]
def this29(n):return json.loads((root.parent/"direct-readback"/(n+".json")).read_bytes())
cfg29=this29("plan");raw29=this29("results");t29=raw29["groups"];m29=raw29["summary"]["methods"]
main29=t29["first"]+t29["second"];assert len(main29)==24
pages[55]["series"]=[[[dict(seed=r["seed"],**e) for r in sorted(main29,key=lambda x:x["seed"]) if r["method"]==mode for e in r["events"] if e["width"]==w] for mode in cfg29["methods"]] for w in cfg29["widths"]]
assert all(len(s)==30 for v in pages[55]["series"] for s in v)
pages[55]["metrics"]=[[label+" · 及时",str(m29[k]["total"]["timely"])+" / 150"] for k,label in zip(cfg29["methods"],cfg29["labels"])]
pages[56]["metrics"]=[[label+" · 读回中位数",format(m29[k]["reads"][0],".3f")+" ms"] for k,label in zip(cfg29["methods"],cfg29["labels"])]
pages[57]["metrics"]=[["新旧像素对照",str(sum(x[1] for x in pages[57]["sections"][2]["rows"]))+" 帧"],["字节差异","0"],["分类对照",str(len(this29("filter")))+" 组"],["插件回归",str(this29("tests")["pass"])+" 项"]]
def this28(n):return json.loads((root.parent/"event-wake"/(n+".json")).read_bytes())
sample28=this28("results");plan28=this28("plan");groups28=sample28["groups"];main28=groups28["first"]+groups28["second"]
events28=[[[x for r in main28 if r["method"]==mode for x in r["events"] if x["requested"]==ms] for mode in plan28["methods"]] for ms in plan28["targets"]]
assert all(len(row)==30 for grp in events28 for row in grp)
pages[52]["traces"]=events28
pages[52]["metrics"]=[["帧事件 · 已报告","145 / 150"],["帧事件 · 及时","119 / 150"],["固定 60 · 及时","128 / 150"],["自动轮询 · 及时","94 / 150"]]
pages[53]["metrics"]=[["帧事件 · 检查","401 帧"],["固定 60 · 检查","3,240 帧"],["帧事件 · 准备 P50","244.09 ms"],["固定 60 · 准备 P50","33.04 ms"]]
pages[54]["metrics"]=[["独立观察","10 × 60 秒"],["隔离操作","20 组"],["实际点击","10 次"],["重复提交","0 次"]]
def latest27(n):return json.loads((root.parent/"adaptive-preview"/(n+".json")).read_bytes())
sample=latest27("results");groups=sample["groups"];names=latest27("plan")["methods"];axis=[]
for key in ("first","second"):
    panels=[]
    for index in range(4):
        rows={v["method"]:v for v in groups[key] if v["index"]==index}
        ordered=[]
        for method in names:
            r=rows[method];xs=[[v["end"],v["hz"],int(any(not t[2] for t in v["targets"])),v["why"]] for v in r["path"]]
            ordered.append(dict(starts=r["starts"],switches=r["switches"],frames=xs,wakes=r["events"]))
        panels.append(ordered)
    axis.append(panels)
assert sum(len(r["frames"]) for g in axis for s in g for r in s)==6153
pages[49]["data"]=axis
pages[49]["metrics"]=[["间歇场景少取图","46.25%"],["自动 · 运动 P95","38.64 ms"],["自动 · 起动 P95","67.48 ms"],["固定 60 · 起动 P95","32.87 ms"]]
pages[50]["metrics"]=[["实测窗口尺寸","4 种"],["绘制方式","2 种"],["采集方法","3 种"],["有效 / 尝试","551 / 554"]]
pages[51]["metrics"]=[["连续观察","60 秒"],["实际反馈","2,231 次"],["句柄范围","362–363"],["隔离回读","120 组"]]
def read26(n):return json.loads((root.parent/"fast-preview"/(n+".json")).read_bytes())
import gzip
series=read26("results");signals=[];methods=read26("plan")["methods"]
for batch,key in enumerate(("first","second")):
    for r in series["runs"][key]:
        record=json.loads(gzip.decompress((root.parent/"fast-preview"/(key+"-"+str(r["index"])+"-"+r["method"]+".run.gz")).read_bytes()))
        lag=r["startup"];events=[]
        for o in r["path"]:
            events.append([round(o["end"]+lag,3),round(o["a"]+lag,3),sum(t[3] is None for t in o["targets"]),sum(t[1]=="candidate" for t in o["targets"])])
        signals.append(dict(batch=batch,scene=r["index"],mode=methods.index(r["method"]),hz=r["feedback"],changes=r["changeRate"],
             end=r["ended"]+lag,count=len(r["path"][0]["targets"]),events=events,replace=[round(z-record["requestAt"],3) for z in record["updates"]]))
assert len(signals)==24 and sum(len(r["events"]) for r in signals)==2728
pages[46]["signals"]=signals
pages[46]["metrics"]=[["普通首回 P50","230.92 ms"],["原生 30 首回 P50","43.23 ms"],["60 档反馈","59.67 次/秒"],["60 档布局变化","38.33 次/秒"]]
pages[47]["metrics"]=[["进程准备 P50","159.88 ms"],["共享缓冲 P50","0.666 ms"],["原生计算 P50","0.203 ms"],["同图重放","144 帧"]]
pages[47]["bench"]={"launch":read26("transport")["launch"][0],"kernel":read26("native")["ms"][0]}
pages[48]["metrics"]=[["正式对照","24 段"],["快速档达标","18 / 18"],["负例处理","10 / 10"],["终版补测","11 / 11"]]
def read25(n):return json.loads((root.parent/"visual-discovery"/(n+".json")).read_bytes())
trials=read25("viewer");assert len(trials)==46
for v in trials:
    raw=json.dumps(v.pop("steps"),separators=(",",":")).encode()
    encoded=base64.b64encode(gzip.compress(raw,compresslevel=6,mtime=0)).decode()
    v["blob"]=[encoded[i:i+1080] for i in range(0,len(encoded),1080)]
pages[43]["trials"]=trials
pages[43]["metrics"]=[["正式两批","24 段"],["反馈 / 位置","800 / 1,328"],["重复文字漏读","2 段"],["身份不可辨","2 段"]]
pages[44]["metrics"]=[["默认首次调用","84.42 ms"],["只用 CPU 首次调用","0.066 ms"],["现场反馈 P50","8.96 ms"],["采样间隔 P50","80.03 ms"]]
pages[45]["events"]=read25("browser-inputs")["rows"]
pages[45]["metrics"]=[["真实浏览器事件","16 次"],["完整核实","4 组"],["保留未决","4 组"],["提前拦截","8 组"]]
def trial(n):return json.loads((root.parent/"screen-first"/(n+".json")).read_bytes())
data24=trial("viewer");assert len(data24)==44
for record in data24:
    packed=json.dumps(record.pop("pictures"),separators=(",",":")).encode()
    encoded=base64.b64encode(gzip.compress(packed,compresslevel=6,mtime=0)).decode()
    record["blob"]=[encoded[i:i+1080] for i in range(0,len(encoded),1080)]
pages[40]["samples"]=data24
f=trial("checks")["summaries"]["main"]
pages[40]["metrics"]=[["正式无控件窗口",str(f["samples"])+" 段"],["UIA 读取",str(f["uiaCalls"])+" 次"],["找回相似图案","12 / 12"],["本地反馈 P95",f"{f['latency'][1]:.2f} ms"]]
pages[41]["metrics"]=[["单次预算","360 帧"],["修订后覆盖","2 / 2"],["长时重现","12 / 12"],["派生反例","40 个"]]
pages[42]["metrics"]=[["隔离试验","90 组"],["仅画布内标记","40 次"],["无回执未决","10 组"],["真实键鼠输入","0 次"]]
def fresh(n):return json.loads((root.parent/"live-continuity"/(n+".json")).read_bytes())
live=fresh("viewer-data");assert len(live)==48
for v in live:
    data=json.dumps(v.pop("pictures"),separators=(",",":")).encode()
    encoded=base64.b64encode(gzip.compress(data,compresslevel=7,mtime=0)).decode()
    v["blob"]=[encoded[i:i+1080] for i in range(0,len(encoded),1080)]
pages[37]["runs"]=live
check=fresh("stress");counts=check["counts"]
pages[37]["metrics"]=[["实际窗口","48 段"],["返回状态",f"{counts['returned']:,} 帧"],["遮挡后重认","6 / 6"],["反馈 P95",f"{check['latency'][1]:.1f} ms"]]
pages[38]["metrics"]=[["新留出录音","224 条"],["合成 6 dB · 原误触","48 / 48"],["抑噪后误触","3 / 48"],["定位达标","46 / 48"]]
pages[38]["examples"]=[{k:v for k,v in s.items() if k in ("word","rate","snr","start","end","segments","steady","limited","negativeVAD","negativeSteady","vad","suppressed")} for s in fresh("localized")["rows"]]
pages[39]["metrics"]=[["原始遮挡","6 段"],["派生反例","30 条"],["策略模拟","25,600 轮"],["新策略","仍为实验"]]
def current(n):return json.loads((root.parent/"continuous-evidence"/(n+".json")).read_bytes())
tapes=current("viewer-data");assert len(tapes)==96
pages[34]["metrics"]=[["两轮独立实录","96 段"],["原始帧",f"{sum(r['n'] for r in tapes):,}"],["补充组完整保留","28 / 30"],["补充组按时停止","18 / 18"]]
pages[35]["metrics"]=[["新增公开录音","224 条"],["白噪 · 原版检出","30 / 112"],["配对后检出","57 / 112"],["配对后误报","9 / 112"]]
pages[35]["segments"]=[{k:v for k,v in r.items() if k in ("start","end","word","rate","snr","segments","added","short","combined","fallback")} for r in current("localized")["rows"]]
stats=current("operations")["summary"]
pages[36]["metrics"]=[["Edge 结构复查","64 次"],["临时双库",str(stats["n"])+" 组"],["实际写入",str(stats["writes"])+" 次"],["重复或错写","0 次"]]
pages[36]["messages"]=["一段正常平移提前中止。","目标移动后仍核实当前实例。","按记录实例查找，忽略列表顺序。","目标键不变，实例变化，第二步被拦截。","多个外观候选不再继续。","目标未返回，第二步未发出。","未用过期读数作依据。","已经完成的第一步不自动撤回。","应用来源不符，保留首步。","同一记录重复不能明确定位。","丢失独立回执，不重发。","三段局部遮挡导致提前中止。"]
def latest(n):return json.loads((root.parent/"object-feedback"/(n+".json")).read_bytes())
appear=latest("evidence")
for item in appear["examples"]:
    for field in ("before","same","second"):
        s=item[field];item[field]=[s[i:i+800] for i in range(0,len(s),800)]
pages[31]["cases"]=appear["examples"]
pages[31]["metrics"]=[["实测片段",str(appear["matched"])+" 段"],["原始画面",f"{appear['frames']:,} 帧"],["按条件中断",str(appear["stopped"])+" 段"],["细节错接","0 / 24"]]
pages[32]["group"]=latest("confirmation-results")
pages[32]["metrics"]=[["初测新录音","224 条"],["补充新录音","224 条"],["支持性复核少误报","1 次"],["相应少检出","8 次"]]
tx=latest("actions")
pages[33]["metrics"]=[["受控模拟",str(tx["n"])+" 组"],["实际字段写入",str(tx["writes"])+" 次"],["缺凭据未决",str(tx["counts"]["uncertain"])+" 组"],["重复或错写","0 次"]]
pages[33]["notes"]=["按当前值和身份核对两个字段。","值已匹配，仅核对，无写入。","通知缺失时由独立回执核实。","结构来源在写入前拒绝。","组合已变，旧授权不可延续。","开始前停止，未发出写入。","只保留已经完成的第一步。","先核实首步已提交，再重获测试授权。","终值正确也不能替代回执，保持未决。","只有应用明确拒绝才能进入后续重试判断。","过期的结构读数在写入前被拒绝。","外观中断是额外停止条件，不是业务核验。","业务对象变更，第二步停止。","判断过期后不再派发第二步。"]
def this_round(n):return json.loads((root.parent/"feedback-loop"/(n+".json")).read_bytes())
trials=this_round("cross-check")["panel"]
pages[28]["cases"]={k:v["witness"] for k,v in trials.items()}
cases=[this_round(k+"-panel")["native"]["arms"] for k in ("first","second")]
def value(name,k):return sum(d[name][k] for d in cases)
pages[28]["metrics"]=[["主试验窗口","128 次"],["每种方法","358 个目标"],["比固定少抓",str(value("uniform","reads")-value("discover","reads"))+" 帧"],["比固定多及时",str(value("discover","timely")-value("uniform","timely"))+" 个"]]
pages[29]["metrics"]=[["首次模拟","480 段"],["换位模拟","600 段"],["额外实采","40 次"],["快速断开","未采用"]]
pages[30]["examples"]=[{k:v for k,v in x.items() if k!="source"} for x in this_round("onsets")["rows"]]
pages[30]["metrics"]=[["新录音","224 条"],["6 dB 白噪 · 原版","39 / 112"],["合并检出","55 / 112"],["新增误报","3 条"]]
older=root.parent/"live-advisors"
def batch(n):return json.loads((root.parent/"auto-observe"/(n+".json")).read_bytes())
for name,tag in [("main","panel"),("guard","guard")]:
    pages[25][name]=[batch(k+"-"+tag) for k in ("first","second")]
def overall(arm,key):return sum(r["native"]["arms"][arm][key] for r in pages[25]["main"])
pages[25]["metrics"]=[["主试验 + 补充试验","96 + 48 次"],["主试验目标",str(overall("auto","events"))+" 个"],["自动较固定少抓",str(overall("fixed80","reads")-overall("auto","reads"))+" 帧"],["自动较固定多及时",str(overall("auto","timely")-overall("fixed80","timely"))+" 个"]]
a,b=[batch(k+"-align-score") for k in ("first","second")]
pages[26]["metrics"]=[["初次对照","720 条"],["独立复验","960 条"],["较固定多及时",str(sum(q["arms"]["auto"]["timely"]-q["arms"]["fixed"]["timely"] for q in (a,b)))+" 个"],["校时适用范围","回放试验"]]
speech=batch("new-voice");regions=batch("onsets")
pages[27]["examples"]=[{k:v for k,v in r.items() if k!="source"} for r in regions["rows"]]
pages[27]["metrics"]=[["新增录音",str(speech["n"])+" 条"],["局部窗 / 步长","480 / 160 ms"],["18 dB 区间交叠","43 / 48"],["6 dB 区间交叠","17 / 48"]]
measurements=[json.loads((older/(s+"-panel.json")).read_bytes()) for s in ("first","second")]
pages[22]["measurements"]=measurements
def total(k,field):return sum(doc["native"]["arms"][k][field] for doc in measurements)
pages[22]["metrics"]=[["窗口试验",str(sum(doc["n"] for doc in measurements)*4)+" 次"],["每种策略的信号",str(total("periodic","events"))+" 个"],["周期比固定少读",str(total("fixed80","reads")-total("periodic","reads"))+" 帧"],["两批及时净增",str(total("periodic","timely")-total("fixed80","timely"))+" 个"]]
cpu=json.loads((older/"compute.json").read_bytes())["summary"]
pages[23]["metrics"]=[["新时序","1,024 条"],["单速 · 每步",format(cpu[0]["p50"],".3f")+" ms"],["事件 · 每步",format(cpu[2]["p50"],".3f")+" ms"],["同输入计算节省",format(1-cpu[2]["ratioToDual1"],".1%")]]
audio=json.loads((older/"fresh-voice.json").read_bytes())
head=audio["clean"]["temporal"]
pages[24]["metrics"]=[["新增录音",str(audio["n"])+" 条"],["17 版语音命中",str(audio["clean"]["v17"]["voice"])+" / 64"],["补检后语音命中",str(head["voice"])+" / 64"],["未知误报",str(head["unknownFP"])+" / 64"]]
compare=json.loads((root.parent/"candidate-review/comparisons.json").read_bytes());pages[20]["compare"]=compare
pages[19]["metrics"]=[["复核判断",str(len(pages[19]["sections"][0]["rows"]))+" 项"],["新周期事件","2,151"],["新录音","197 条"],["默认改动","0 项"]]
pages[20]["metrics"]=[["成对比较",str(len(compare))+" 组"],["历史分析","22 组"],["新增比较","6 组"],["配对重采样","5,000 次"]]
pages[21]["metrics"]=[["独立窗口","2 批"],["合成时序","1,024 条"],["前缀分片流","8,000 条"],["预填场景","144 组"]]
refs={r[0] for r in parts[7][3]}
assert all(r[0] in positions and r[-1] in refs for r in pages[19]["sections"][0]["rows"])
import base64
pages[34]["tapes"]=tapes
def encode_page(page):
    raw=json.dumps(page,ensure_ascii=False,separators=(",",":"),allow_nan=False).encode()
    data=base64.b64encode(gzip.compress(raw,compresslevel=4,mtime=0)).decode("ascii")
    return "<script type=application/octet-stream class=packed41>\n"+"\n".join(data[k:k+1752] for k in range(0,len(data),1752))+"\n</script>"
bundles=[encode_page(page) for page in pages]
payload="\n".join(bundles)
if "--index" in sys.argv:print(json.dumps([[len(b.splitlines()),hashlib.sha256(b.encode()).hexdigest()] for b in bundles],separators=(",",":")))
html=(root/"tables.template.html").read_text(encoding="utf-8").replace("<!-- ARCHIVE41 -->",payload)
dest=base/"Pulse_重点表速览_52.html"
if "--build" in sys.argv:
    with dest.open("x",encoding="utf-8",newline="\n") as f:f.write(html)
else:assert dest.read_text(encoding="utf-8")==html
print(len(pages),"tabs",sum(len(s["rows"]) for page in pages for s in page["sections"]),"rows")
