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

pages=load("../visual-discovery/tables");assert len(pages)==36
plan=load("plan");report=load("results");totals=report["totals"];runs=report["runs"]
native=load("native");reference=load("reference");transport=load("transport");finish=load("finish-results")
methods={"find12":"普通 12","fast12":"原生 12","fast30":"原生 30","fast60":"原生 60"}
scenes=["交叉","遮挡","副本","换页","重名","缺失","撤销","慢窗"]
stages=["取帧准备","原生处理","送到宿主","接收到发布","采集至发布"]
reasons={"cancelled":"用户停止","gap":"断流","stale":"过期","missing":"未找到","ambiguous":"不唯一","scene":"场景变化","end":"正常结束"}
widths=[28,14,14,14,14,14,14,14,16]
main=[];arms=[];timing=[];buffer=[];cost=[];kernel=[];safety=[];last=[];tradeoff=[]
for key,title in methods.items():
    s=totals[key];assert s["frames"]+s["missed"]==s["requested"] and s["frames"]-s["dropped"]==s["published"]
    main.append([title,s["n"],s["requested"],s["frames"],s["published"],s["coverage"],s["feedback"],s["unique"],s["gate"]])
    timing.append([title,s["first"][0],s["first"][1],s["first"][2],s["costs"][-1][0],s["costs"][-1][1],s["movement"][0],s["movement"][1],s["movement"][2]])
    cost.append([title,*[x[0] for x in s["costs"]],s["cpu"][0],s["cpu"][1],s["startup"][0]])
    tradeoff.append([title,s["missed"],s["dropped"],s["visible"],s["held"],s["late"],s["wrong"],s["recovered"],s["checks"]])
    for group,name in [("first","首"),("second","复")]:
        for r in sorted([t for t in runs[group] if t["method"]==key],key=lambda v:v["index"]):
            arms.append([name+" · "+scenes[r["index"]]+" · "+title,r["requested"],r["published"],r["feedback"],r["first"],r["latency"][1],r["held"],r["wrong"],"通过" if r["gate"] else "首回慢"])
for key,label in [("jpeg","JPEG + Base64"),("binary","二进制 JPEG"),("raw","原始 BGR"),("shared","单槽共享内存")]:
    v=transport["summary"][key];buffer.append([label,v["n"],v["bytes"],*v["cost"],*v["first"]])
for i in range(3):
    for label,t in [("OpenCV",native["samples"][i]["metrics"]["opencv"]),("原生初测",reference["samples"][i]["metrics"]["managed"]),("分区平均",native["samples"][i]["metrics"]["managed"])]:
        kernel.append([scenes[i]+" · "+label,t["boxes"]+t["withheld"],t["boxes"],t["withheld"],t["wrong"],t["new"],*t["error"]])
for r in runs["guard"]:
    safety.append([scenes[r["index"]]+" · "+methods[r["method"]],r["frames"],r["published"],r["visible"],r["wrong"],r["late"],r["ended"],reasons[r["reason"]],"符合" if r["passed"] else "复核"])
for r in finish:
    last.append([scenes[r["index"]]+" · "+methods[r["method"]],r["requested"],r["updates"],r["frames"],r["published"],r["normal"],r["wrong"],reasons[r["reason"]],"符合" if r["passed"] else "复核"])
pages.append(page("46 实际反馈率","每档 6 段，每段 4 秒。已收到的状态包含暂不给坐标的反馈，不代表应用自身刷新或屏幕实际绘制帧数。",widths,[
 part("吞吐  /  请求频率、发布状态与场景真实变化分开",["入口 / 请求 Hz","观察段","预算帧","收到帧","发布帧","预算兑现","反馈 Hz","变化 Hz","速度达标"],"siiiipcci",main,
      "变化 Hz：连续两次反馈间，测试窗口的可见目标布局确有变化且本次至少一个目标有位置。首回 <100 ms、反馈 ≥预算 90%、P95 <25 ms 且定位符合才达标。"),
 part("时延  /  命令到首次反馈、单帧发布与移动后的等待，单位 ms",["入口","首回 P50","首回 P95","首回峰值","帧 P50","帧 P95","移动 P50","移动 P95","移动峰值"],"scccccccc",timing,
      "移动等待从首目标累计位移至少 12 px 的绘制时刻，到之后新采并返回正确首目标位置。若中途遮挡或冲突，等待包含重找。"),
 part("逐段对照  /  保留两批独立布局，不按某一次最快值判断",["批次 / 场景 / 入口","预算","发布帧","反馈 Hz","首回 ms","帧 P95","暂停数","错框","门槛"],"siiccciis",arms,
      "同一组布局与种子配对，采集时间不同，数量按实际输出。旧版是参考入口，文字和同色方位查找仍用普通模式。")]))
pages.append(page("47 计算与传输","上一版的三个实录共 144 帧，轮换四种管道方案。另用同一批解码结果测试原生跟踪，不能把不同环节的时间直接相减。",widths,[
 part("同帧传输  /  管道字节为每帧请求平均值，计算含工作进程往返，时间 ms",["传输方式","帧次","管道字节","P50","P95","最大","首帧 P50","首帧 P95","首帧峰值"],"sicdddddd",buffer,
      "共享内存仍需传递 414,720 字节像素；12 字节仅是管道通知。JPEG 已预先压缩。首帧指进程就绪后重置跟踪器到首帧返回。"),
 part("现场分段  /  每阶段中位数及面板 CPU 时间，单位 ms",["入口","取帧","原生段","传输","宿主段","合计","CPU P50","CPU P95","启动 P50"],"sdddddddc",cost,
      "原生段包含普通路径的 JPEG 编码或快速路径的跟踪。CPU 为单独面板进程每段约 4 秒的计时，不含 Python、宿主和绘制目标，不能比较整机负载。"),
 part("同图位置  /  在相同的已解码图像上对照，误差为像素",["场景 / 实现","编号总数","位置数","暂停数","错框","候选数","偏差 P50","偏差 P95","最大偏差"],"siiiiiccc",kernel,
      "候选数是新段候选位置次数。原生初测单点签名在压缩边缘有损失，改用 12×12 分区亮度均值。输入样本重复计算不扩大独立样本数。")]))
pages.append(page("48 失效与代价","同形冲突和遮挡期间暂停位置。提前停止的负例单列，不纳入稳定频率。补测使用不同时间与种子。",widths,[
 part("正式两批  /  缺口分为没有送抵的名额和到达但未发布的帧",["入口","未送达","未发布","有位置","暂停数","在途框","错误框","新候选段","只读查询"],"siiiiiiii",tradeoff,
      "在途框是变化前已经开始采集、变化后才发布的位置。每帧可有多个编号，位置数不等于帧数。"),
 part("10 段负例  /  包括换页、歧义、目标不存在、撤销及窗口延迟",["条件 / 入口","收到帧","发布帧","位置数","错误框","在途框","结束 ms","原因","结果"],"siiiiicss",safety,
      "断流时不应补发先前位置；撤销用第 4 次反馈触发，均检查终态不提供位置。结束时刻相对本段开始，不是事件到停止的时间。"),
 part("终版补测  /  检查快速采样总上限以及普通传感通道隔离",["条件 / 入口","预算帧","取图次数","收到帧","发布帧","常规通知","错框","原因","结果"],"siiiiiiss",last,
      "快速预算限制实际采样槽。普通 12 的旧版预算只限制送入算法的帧数。常规通知未跟着快速通道升到 30 或 60 Hz。")]))
assert len(pages)==39
out=base/"tables.json"
if out.exists():assert load("tables")==pages
else:
    with out.open("x",encoding="utf-8") as f:json.dump(pages,f,indent=1,ensure_ascii=False,allow_nan=False)
print([sum(len(s["rows"]) for s in p["sections"]) for p in pages[-3:]])
