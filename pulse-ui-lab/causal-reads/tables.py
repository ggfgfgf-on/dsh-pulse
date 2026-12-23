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
from audit import store,clock
p=load("plan");t=load("terms");zipinfo=load("package-info");verified=load("verified");release=load("public")
def display(value):
    if isinstance(value,str):return value.replace("公开个人版","公开预览").replace("个人版","插件").replace("Windows 个人技术预览","Windows 技术预览")
    if isinstance(value,list):return [display(x) for x in value]
    if isinstance(value,dict):return {k:display(v) for k,v in value.items()}
    return value
pages=display(load("../fresh-readback/tables"));assert len(pages)==111
assert release["sha256"]==verified["sha256"]==zipinfo["sha256"] and release["anonymous"]
rows=[];totals=[];pairs=[];methods=[];clocks=[]
for group,label in t["batches"].items():
    a=load("audit" if group=="formal" else "strict-audit");raw=load(group)["rows"]
    for name,title in p["labels"].items():
        q=a[name];r=[v for v in raw if v["method"]==name];normal=[v for v in r if v["k"] in ("normal","shift","jitter","gap")]
        rows.append([label+" · "+title,q["n"],q["faults"],q["rejected"],q["faults"]-q["rejected"],q["rejected"]/q["faults"],q["lateOwner"],q["accepted"],"E835" if group=="formal" else "E837"])
        totals.append([label+" · "+title,q["n"],q["guard"],q["n"]-q["guard"],q["success"],q["requests"],q["received"],q["events"],q["adoption"]])
        for keys,scope in [(set(["normal","shift","jitter","gap"]),"四类正常"),*[(set([n]),p["scenes"][n][0]) for n in ("normal","shift","jitter","gap","late","reboot","overdue","adopt")]]:
            sample=[v for v in r if v["k"] in keys];ms=clock([v["elapsed"] for v in sample]);rtts=[x["rtt"] for v in sample for x in v["logs"] if x["event"] in ("snapshot","journal")]
            clocks.append([label+" · "+title,scope,len(sample),*ms,len(rtts),clock(rtts)[1],sum(v["kind"]=="error" for v in sample)])
    for k,(title,*_) in p["scenes"].items():
        old,new=[a[n]["cases"][k] for n in p["order"]];assert old["n"]==new["n"]==4
        pairs.append([label+" · "+title,old["n"],old["guard"],new["guard"],new["guard"]-old["guard"],t[old["result"]],t[new["result"]],old["events"],new["events"]])
s=verified["results"];host=verified["host"]
checks=[["安装包回归",s["tests"],s["pass"],s["fail"],s["pass"]/s["tests"],"本机解压","无跳过","Pulse","E822"],["合成诊断",20,host["calls"],0,1,"隔离宿主","只读","运行时","E822"],["命令核验",8,host["checks"],0,1,"隔离宿主","含拒绝降级","运行时","E822"],["离线顺序示范",4,len(verified["demo"]),0,1,"内存","无需联网","模拟","E827"],["变造记录",48,load("audit")["rejectedMutations"],0,1,"离线审计","应拒绝","首批","E835"]]
pages.append(page("121 Pulse 更新","个人非商业使用免费，商业用途需事先获得书面授权。中英文插件名统一为 Pulse，Windows 程序版本为 0.3.0-preview.4。",[32,12,13,15,15,19,20,14,14],[
 part("发布核验  /  各项测试有重叠，不合计",["范围","输入","符合预期","不符合","符合率","环境","说明","类型","证据"],"siiipssss",checks,"实际安装包和标签源码已匿名下载并核对。旧发布标签、ZIP 地址和校验值保留。"),
 part("每批 9 类异常 × 4 个输入  /  旧主误认和错误采纳均为异常中的子集",["批次与路径","总任务","顺序异常","已拦截","未识别","拦截比例","旧主误认","错误采纳","证据"],"siiiipiis",rows,"只有 8 项旧主案例可直接核实当前持有者已变。其余顺序异常不等于真实业务误写，不能推断生产误报率。"),
 part("按最终命令计数  /  正常返回含未决与业务拒绝，不能全部当作生效",["批次与路径","任务数","命令阻断","正常返回","报告生效","查询尝试","收到响应","日志事件","交还提示"],"siiiiiiii",totals,"停止与来源撤销可在请求发出前被拦截，另有响应中途断开；查询尝试与实际收到的响应数分开。")]))
pages.append(page("122 双路径对照","每个场景两条路径使用相同业务设置。首批自动识别来源能力，复验中顺序路径明确指定 ordered。",[42,10,13,13,13,20,20,14,14],[
 part("全部 28 类  /  两批分别统计，阻断差为顺序路径减兼容路径",["批次与场景","配对","兼容阻断","顺序阻断","阻断差","兼容结论","顺序结论","兼容事件","顺序事件"],"siiiissii",pairs,"每组四对，交换先后顺序。显式顺序核验先看来源能力；普通命令遇到老适配器仍会显示兼容核验。")]))
pages.append(page("123 时钟与中断","按操作和单次读回分别计时。墙钟从夹具准备到最终判定，往返列只计收到响应的查询。所有时间单位均为毫秒。",[30,32,10,13,13,13,13,14,12],[
 part("正常、延迟、重开与采纳  /  四类正常含其下四个子项",["批次与路径","情形","数量","中位数","P95","最大值","响应数","往返 P95","阻断数"],"ssicccici",clocks,"P95 为最近秩。每路 16 项正常记录中的 P95 即最大值；时间包含抖动和测试进程调度。不能外推跨设备表现。")]))
assert len(pages)==114 and pages[:111]==display(load("../fresh-readback/tables"));store("tables",pages);print([(q["name"],sum(len(s["rows"]) for s in q["sections"])) for q in pages[-3:]])
