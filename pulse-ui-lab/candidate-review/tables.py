import json
from pathlib import Path
base=Path(__file__).resolve().parent
def read(n):return json.loads((base/(n+".json")).read_bytes())
def section(title,note,header,formats,rows,highlight=-1):
    assert len(header)==len(formats) and all(len(row)==len(formats) for row in rows)
    return dict(title=title,note=note,header=header,formats=formats,rows=rows,highlight=highlight)

extra=read("../skill-chains/tables");decisions=read("decisions")
assert {row[0] for row in decisions}=={f"N{i:02d}" for i in range(2,25)}
assert len(decisions)==28 and len(extra)==9
extra.append(dict(name="19 候选取舍",widths=[10,25,16,44,47,40,10],
    description="先看候选在哪些场景能补上基线的短板，再看它会损失什么。正式默认、历史强基线与实验参照分别注明。",
    sections=[section("23 个编号，28 项判断   /   前六项优先阅读。点编号查原表，点证据查依据。",
      "限定试用表示仅有适用范围内的研究依据。没有批准默认切换。不跨实验比较分数。",
      ["编号","候选与路线","建议","有何优势","为何未全面替换","怎样补差","证据"],"sssssss",decisions)]))

history=read("tradeoffs");options=[];rows=[]
for key,group in history.items():
    for p in group["pairs"].values():
        label=key+" · "+p["method"]+" / "+p["versus"]
        options.append(dict(label=label,source=key,**p))
for tag,short in [("first","首批"),("second","复验")]:
    current=read(tag+"-clock")
    for k,label in [("pll","PLL"),("original","旧残差")]:
        options.append(dict(label="N15 新"+short+" · 优化 / "+label,source="native",**current["paired"][k]))
    options.append(dict(label="N08 新"+short+" · Dual2 / Dual1",source="timing",**read(tag+"-duplex")["contrasts"]["originalVsSingle"]))
for p in options:
    assert abs(p["win"]-p["loss"]-p["net"])<.00001
    assert abs(p["candidate"]-p["baseline"]-p["delta"])<.00001
    rows.append([p["label"],p["n"],p["win"],p["loss"],round(p["net"],5),p.get("uniqueInSet","—"),
                 p["sharedLag"],p["delta"],*p["ci95"]])
extra.append(dict(name="20 互补得失",widths=[40,12,12,13,12,14,16,14,14,14],
    description="前项为候选，后项为基线。补回、反向丢失、净增均为事件数，训练种子先平均。代价为毫秒；负差值更好，95% 区间按完整组重采样。",
    sections=[section("同一目标的两种结果   /   N21 只比 13 次读数的控制臂。a / b 为首批 / 复验。",
      "组内独有：该候选成功、同档其余所有方法均失败的数量。— 表示新比较只做指定配对。共同延迟只用双方都命中的事件。",
      ["候选 / 对照","事件","补回","反向丢失","净增","组内独有","共同延迟差","代价差","区间下界","区间上界"],"sicccccccc",rows)]))

sections=[];period=[];lag=[];duplex=[];prefix=[];sound=[];actions=[]
for name,label in [("first","首批"),("second","复验")]:
    batch=read(name+"-clock");ab=read(name+"-ablation")["results"]
    for key,text in [("pll","纯 PLL"),("original","旧双向残差"),("tuned","新单向残差")]:
        r=batch["results"][key];period.append([label+" · "+text,r["events"],r["cost"],r["miss"],r["by50"],r["p50"],r["p95"]])
    lag.append([label,*[ab[k]["cost"] for k in ["pll","fixed14","original","both14","late22","tuned"]]])
    for key in ["dual1","dual2"]:
        r=read(name+"-duplex")["results"][key];duplex.append([label+" · "+key,r["cost"],r["miss"],*r["by"]])
    for key,text in [("rule","规则"),("net","网络"),("local","分区")]:
        r=read("prefix-score")[name]["results"][key];prefix.append([label+" · "+text,4000,r["n"],r["used"],r["waste"],r["wait"],r["cost"]])
for dataset,label in [("old","旧留出"),("complete","新录音")]:
    source=read("sound-"+dataset)
    for condition,noise in [("clean","原声"),("noise","加噪")]:
        scores=source[condition]["scores"];x=scores["v17"]
        sound.append([label+" · "+noise,source["n"],scores["lab03"]["correct"],scores["v15"]["correct"],x["correct"],x["unknownError"],source[condition]["none"]])
form=read("prefill");cases=read("plan")["chain"]["cases"]
for kind,label in zip(cases,["正常预填","两字段已相同","通知丢失","错目标","执行前停止","两步间停止","组合改版","首次提交后退出","缺业务回执","实例替换","输入过期","应用拒绝"],strict=True):
    attempts=[r for r in form["records"] if r[1]==kind];assert len(attempts)==12
    complete=sum(r[2]=="done" for r in attempts);rejected=sum(r[2]=="not_applied" for r in attempts)
    pending=sum(r[2]=="uncertain" for r in attempts);halted=len(attempts)-complete-rejected-pending
    actions.append([label,len(attempts),complete,halted,rejected,pending,sum(r[3] for r in attempts)])
actions.append(["总计",*[sum(row[i] for row in actions) for i in range(1,7)]])
assert actions[-1][1]==form["n"] and actions[-1][-1]==form["writes"]
sections.append(section("N15 周期信号   /   两批新 WinForms，每批 48 组，各臂 13 次观察",
    "代价 = 命中用时或漏检罚 300 ms。P50 / P95 仅按命中事件计算；不是系统点击耗时。",
    ["批次与方法","事件数","代价 ms","平均漏检","50 ms 内","P50 ms","P95 ms"],"siccpcc",period))
sections.append(section("N15 拆解   /   仅改时钟是否足够？下列均为代价 ms",
    "14 / 22 是目标在预计相位跨越之后的毫秒数。单向只允许在 PLL 上推迟 0 或 1 拍。拆解为事后诊断。",
    ["批次","纯时钟22","纯时钟14","双向22","双向14","单向22","单向14"],"scccccc",lag))
sections.append(section("N02 前缀   /   按动词与到达间隔分区",
    "等待和代价均按需预检任务数归一。每次无效预读折价 10 ms；慢流少空读，但等待变长。",
    ["批次与方法","流数","需预检","复用数","无效读","等待 ms","代价 ms"],"siiiicc",prefix))
sections.append(section("N08 单速与双速   /   两批各 512 条新合成时序",
    "后三项加前兆列为场景代价，等权平均。双速在静默组两批都更好，总体未稳定胜出。",
    ["批次与方法","代价 ms","平均漏检","有前兆","有噪","无提示","错位"],"scccccc",duplex))
sections.append(section("N22 声音   /   现用词表、15 版候选与本轮优化",
    "未知误报按 70 条未知类计算。都未对为四法均未判对的条数，含未在本表单列的 sound04。原声和加噪共享录音。",
    ["分区","录音数","现用正确","15 版正确","17 版正确","17 未知误报","都未对"],"siiiipi",sound))
sections.append(section("受控预填   /   临时双库，写入由测试宿主单独授权，插件依然只读",
    "没有重复或错对象写入。停止不回滚前一项已完成写入；缺独立凭据时不重发。",
    ["情形","组数","完成","停止/交还","拒绝","未决","写入次数"],"siiiiii",actions,len(actions)-1))
extra.append(dict(name="21 优化复验",description="时钟与预读按各自的验收代价比较，声音单看正确数与误报。最下方单列 12 类受控预填结果。",widths=[28,17,17,17,17,17,17],sections=sections))
for page in extra:
    for part in page["sections"]:assert len(page["widths"])==len(part["header"])
for n,obj in [("tables",extra),("comparisons",options)]:
    path=base/(n+".json")
    if path.exists():assert obj==read(n)
    else:
        with path.open("x",encoding="utf8") as f:json.dump(obj,f,ensure_ascii=False,allow_nan=False,indent=1)
print(len(extra),len(options),len(decisions),actions[-1][1:])
