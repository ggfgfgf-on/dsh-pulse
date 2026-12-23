import json,collections
from pathlib import Path
base=Path(__file__).resolve().parent
def read(n):return json.loads((base/(n+".json")).read_bytes())
def section(title,note,header,formats,rows):
    assert len(header)==len(formats) and all(len(r)==len(header) for r in rows)
    return dict(title=title,note=note,header=header,formats=formats,rows=rows,highlight=-1)

extra=read("../experience-check/tables");changes=read("progress")
assert len({r["id"] for r in changes})==len(changes)==45
assert collections.Counter(r["old"] for r in changes)=={"部分实现":27,"仅实验":17,"待实现":1}
assert sum(r["now"]!=r["old"] for r in changes)==8
changes.sort(key=lambda r:(r["old"]==r["now"],r["id"]!="M16",r["id"]))
listing=[[r[k] for k in ("id","title","old","now","result","next","ref")] for r in changes]
extra.append(dict(name="13 本轮逐项",description="原来三类未完成项共 45 行。先列状态变化，再列补充了验证或代码但仍有缺口的条目。",
    widths=[11,28,15,15,50,43,11],sections=[section("实施与验收   /   点击编号回到原表，点击证据查看依据",
      "8 条变更状态。未调整状态的 37 条保留自己的实测边界。这里是跨表追踪清单，不作为项目完成率。",
      ["编号","能力或模型","原状态","状态","本轮结果","待验收","证据"],"sssssss",listing)]))
forecast=read("forecast-score");duplex=read("duplex-score")["rows"];timing=read("cadence-score")["rows"]
forecastRows=[[label,*[item["mae"] for split in ["test","external"] for item in forecast[split][key]["all"]]]
              for key,label in [("plain","无辅助"),("tiles","未来图块"),("latent","隐空间目标"),("stochastic","随机先验"),("gru09","旧 GRU 直接预测")]]
costs=[[k,*[q[t][m] for t in ["regular","shift"] for m in ["events","missed","score"]]] for k,q in duplex.items()]
cadence=[[k,*[timing[t][k][m] for t in ["standard","shifted","unannounced"] for m in ["missed","loss"]]] for k in timing["standard"]]
extra.append(dict(name="14 时序与预测",description="相位误差以周为单位；采样代价以毫秒为单位，未命中计 300 ms。只能在同一任务中比较。",widths=[29,18,18,18,18,18,18],sections=[
    section("多步预测   /   相位平均绝对误差，越低越好","窗口列来自同一批自绘窗口的历史数据，每列 640 个截点，非独立应用。",
            ["预测方式","合成 64 ms","合成 128 ms","合成 256 ms","窗口 64 ms","窗口 128 ms","窗口 256 ms"],"sdddddd",forecastRows),
    section("配对时序   /   同一批 256 条轨迹，各 13 次采样","迟到组同时延后提示并增加工作耗时。每条路线只用冻结种子，不据此切换默认。",
            ["调度器","常规事件","常规漏读","常规代价","迟到事件","迟到漏读","迟到代价"],"siidiid",costs),
    section("时钟回放   /   三种情形各 128 条轨迹","新入口 ct01 和 loop02 对应两条 liquid 权重。固定时钟、原有策略和两条定常候选作为对照。",
            ["调度器","常规漏读","常规代价","变化漏读","变化代价","无前兆漏读","无前兆代价"],"sididid",cadence)]))
budget=read("budgets");brands=["dual2","gate","critic","residual","resnet-ltc-gdn","resnet-gru","neural-kalman-gdn","hybrid"]
cases=[]
for (ident,values),name in zip(budget.items(),brands,strict=True):
    row=values["policies"][name];cases.append([ident+" / "+name,row["events"],row["seeds"],row["by50"],row["with16"],row["with32"],row["by100"]])
quality=read("vocabulary");sounds=[]
for name,tag in [("alarm","警报"),("knock","敲击"),("notification","提示音"),("speech","语音"),("unknown","未知")]:
    get=lambda model,t:quality[model][t]["byClass"][name]
    sounds.append([tag,get("frozen","clean")["n"],get("frozen","clean")["hit"],get("perClass","clean")["hit"],get("perClass","clean")["recall"],
        get("perClass","noisy12dB")["hit"],get("perClass","noisy12dB")["recall"]])
checks=read("audio-score");recovery=read("recovery");layout=read("layout-score")
proof=[["受控网页",layout["matched"]+layout["stopped"],layout["matched"],layout["stopped"],"找回","停止","真实 Edge"],
       ["独立事务",recovery["recovered"]["recentCount"],recovery["recovered"]["applied"],recovery["recovered"]["refused"],"生效","拒绝","临时数据库"],
       ["叠声提示",checks["perCase"],checks["overlap"],checks["perCase"]-checks["overlap"],"检出","漏检","合成参考"],
       ["纯回声",checks["perCase"],checks["perCase"]-checks["falseOverlap"],checks["falseOverlap"],"未触发","误报","合成参考"]]
extra.append(dict(name="15 证据与边界",description="声音分类复用已归档的开发与留出特征。发布余量按固定轨迹事后扣除，不代表一次新的现场操作。",widths=[32,16,16,16,17,17,17],sections=[
    section("来源与核验   /   两列按本行右侧含义阅读","没有将叠声当作指令。工作区中只保存经独立核实的结果及进度，不保存设备或应用授权。",
      ["检查","数量","结果 A","结果 B","A 含义","B 含义","范围"],"siiisss",proof),
    section("非语音与语音   /   开发集选择门槛，留出集只负责核对","原候选 195/270，逐类门槛 200/270。加噪条件下未知误报为 6/70；未通过升级。",
      ["类别","留出数","原候选对","校准后对","校准召回","加噪正确","加噪召回"],"siiipip",sounds),
    section("时限敏感性   /   50 ms 总预算再留 16 或 32 ms","按已有时延重算。每行的任务与分母不同；多个种子取平均，没有合并成一个总分。",
      ["编号与策略","事件/种子","种子","50 ms 内","再留 16 ms","再留 32 ms","100 ms 内"],"siipppp",cases)]))

if __name__=="__main__":
    dest=base/"tables.json"
    if dest.exists():assert read("tables")==extra
    else:
        with dest.open("x",encoding="utf-8") as f:json.dump(extra,f,indent=2,ensure_ascii=False,allow_nan=False)
    print([sum(len(section["rows"]) for section in item["sections"]) for item in extra])
