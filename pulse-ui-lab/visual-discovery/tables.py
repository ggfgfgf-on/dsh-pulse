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

pages=load("../screen-first/tables");assert len(pages)==33
raw=load("results");stats=raw["stats"];runs=raw["runs"];perf=load("performance");ops=load("browser-inputs")["rows"]
widths=[28,14,14,14,14,14,14,14,15]
groups={"first":"首批","second":"复验","echo":"同窗与撤销","final":"终版补测"}
kinds=["三目标交叉","单项遮挡","同形副本","切换场景","相对定位","最左图案","条件歧义","目标缺失","单处文字","双处文字","同像素替换","同色交叉","同窗换位","同窗换页","同窗换纹理","中途撤销","同色单项遮挡"]
labels=["正常","位置移动","重复图案","换记录","缺失回执","撤销","画面冻结","过期"]
def note(r):return "符合" if r["passed"] else "不可辨" if r["passed"] is None else "未达标"
scan=[];numbers=[];more=[];kernels=[];time=[];check=[];browser=[];again=[];text=[]
for code,name in groups.items():
    q=stats[code];scan.append([name,q["n"],q["passed"],q["unknown"],q["n"]-q["passed"]-q["unknown"],q["inputs"],q["frames"],q["visible"],q["withheld"]])
for v in runs:
    k=v["index"];kind=kinds[k];group=v["batch"];label=groups[group]+" · "+kind
    if group in ("first","second"):
        numbers.append([label,v["frames"],v["visible"],v["withheld"],v["wrong"],v["late"],v["recovered"],v["maxError"] if v["maxError"]!=None else "—",note(v)])
    if group=="final" and (k<12 or k==16):
        more.append([kind,v["inputs"],v["frames"],v["visible"],v["withheld"],v["wrong"],v["recovered"],v["elapsed"],note(v)])
    if k in (12,13,14,15) and (v["passId"]==2 or k==15):
        reason={"end":"候选","scene":"场景变更","different":"外观变更","cancelled":"撤销"}[v["reason"]]
        again.append([("初测" if group=="echo" else "补测")+" · "+kind,v["frames"],v["visible"],v["withheld"],v["recovered"],v["wrong"],v["elapsed"],reason,note(v)])
for key,title in [("default","OpenCV 默认"),("probe","仅查 OpenCL"),("noIPP","仅关 IPP"),("numpy","NumPy"),("cpu","OpenCV 仅 CPU"),("csharp","C# 内存循环")]:
    a=perf["kernels"][key];kernels.append([title,len([r for r in perf["rows"] if r["mode"]==key]),*a["cold"],*(a.get("warm") or ["—"]*3),(a.get("setup") or ["—"])[0]])
for i,name in enumerate(("采集与准备","检查与编码","原生到宿主","宿主至结果","整帧合计","相邻采样间隔")):
    m=stats["main"];a=stats["final"];f=lambda d:d["costs"][i] if i<5 else d["interval"]
    count=lambda d:d["frames"] if i<5 else d["inputs"]-d["n"]
    time.append([name,count(m),*f(m),count(a),*f(a)])
for mode,title in [("cpu","OpenCV 仅 CPU"),("numpy","NumPy")]:
    a=perf["frames"][mode];check.append([title,a["n"],*a["decode"][:2],*a["engine"][:2],*a["total"]])
start=[]
for code,title in [("colors","图案查找"),("text","文字查找"),("main","正式组全部"),("final","终版补测")]:
    q=stats[code];start.append([title,q["n"],*q["startup"],sum(v["first"] is not None for v in runs if (v["batch"]==code if code=="final" else v["batch"] in ("first","second") and (code=="main" or (v["index"] in (8,9))==(code=="text")))),*q["first"]])
for name,title in zip(load("plan")["browser"],labels,strict=True):
    cases=[x for x in ops if x["kind"]==name];assert len(cases)==2
    actions=[step for x in cases for step in x["actions"]]
    browser.append([title,2,*[sum(a["op"]==event for a in actions) for event in ["click","keydown","wheel"]],len(actions),
                    sum(c["state"]=="verified" for c in cases),sum(c["state"] in ("frozen","unacknowledged") for c in cases),sum(not c["actions"] for c in cases)])
browser.append(["总计",*[sum(row[i] for row in browser) for i in range(1,9)]])
for sample in load("ocr"):
    k=sample["file"].split("-");tag=groups[k[0]];n=1 if k[1][0]=="8" else 2
    v=next(v for v in runs if v["batch"]==k[0] and v["index"]==7+n)
    text.append([tag+(" · 一处" if n==1 else " · 两处"),n,len(sample["record"]),len(sample["now"]),v["frames"],v["visible"],v["wrong"],"唯一" if n==1 else "多处" if v["reason"]=="textTwin" else "漏读",note(v)])
pages.append(page("43 多目标查找","按描述顺序编号。可见时核对坐标，冲突时暂停；交叉后只保留外观候选。正式首批、复验、跨段及补测分开。",widths,[
 part("分组  /  观察段和给出位置的次数分别计数",["输入","段数","符合","不可辨","未达标","送入帧","反馈帧","位置数","暂停数"],"siiiiiiii",scan,
      "正式 24 段中重复文字两段漏读，另两段换身份但像素相同。终版补测是另取窗口，不覆盖原结果。"),
 part("正式两批  /  位置按编号计，误差单位为处理图像素",["场景","反馈帧","位置数","暂停数","错误框","在途框","新候选段","最大偏差","结果"],"siiiiiics",numbers,
      "中心偏差阈值 9 px。已在采集的旧帧跨越变化点时单独计数；图案正确不能证明业务对象没有变化。"),
 part("修订后新窗口  /  同形混淆、双文字与仍可区分的同色目标",["窗口","输入帧","反馈帧","位置数","暂停数","错误框","新候选段","终止 ms","结果"],"siiiiiics",more,
      "重叠导致证据不足时仍撤框。同色单项遮挡中另一个纹理可区分的图案连续得到位置。其余 7 段见第 45 页。")]))
pages.append(page("44 性能与实现","首次调用、稳定单块、整帧和启动等待分别测量。每项 8 个新进程，稳定单块用微秒，其他时间列用毫秒。",widths,[
 part("12 × 12 亮度块  /  冷调 ms、稳定 μs、设置 ms",["方法","进程","冷 P50","冷 P95","冷峰值","稳 P50","稳 P95","稳峰值","设置 P50"],"siddddddd",kernels,
      "每轮先取一批稳定调用的中位数。OpenCL 探针不做距离运算，C# 为内存循环，不含跨进程调用和编译。"),
 part("同一批实际帧  /  相同坐标与段号，轮换顺序，去掉首轮预热。单位 ms",["处理路径","帧次","解码 P50","解码 P95","跟踪 P50","跟踪 P95","合计 P50","合计 P95","峰值"],"siddddddd",check,
      "143 个输入各重放 7 遍。不含原生取图和进程启动，不能把 C# 的单块差值套用到整帧。"),
 part("现场分段  /  左为正式两批合并，右为终版补测，单位 ms",["阶段","正式数量","P50","P95","最大","补测数量","P50","P95","最大"],"sidddiddd",time,
      "相邻采样间隔包含跳过的预览。整帧合计按每帧的起止点直接计算，不相加各阶段分位数。"),
 part("从用户命令到首次反馈  /  只统计实际发出至少一次目标反馈的段，单位 ms",["入口","请求数","启动 P50","启动 P95","启动峰值","有反馈段","首回 P50","首回 P95","首回峰值"],"siccciccc",start,
      "启动为收到命令到原生观察起点。首回包含启动、首帧等待和处理；文字组可用首回只有两段。")]))
pages.append(page("45 输入与复查","受控空白浏览器内的画布事件；图像和应用回执独立复核。Windows 读取工具不会借此取得操作权限。",widths,[
 part("隔离浏览器  /  每组独立核对事件及像素变化",["场景","组数","点击","回车","滚轮","事件合计","核实组","未决组","拦截组"],"siiiiiiii",browser,
      "缺凭据和画面未变化分别停止，不重发。过期采用零时限注入，撤销由测试驱动设置。"),
 part("跨片段  /  与同一选窗的前段对照，仅显示后段及撤销结果",["窗口","反馈帧","位置数","暂停数","新候选段","错误框","结束 ms","状态","结果"],"siiiiicss",again,
      "外观摘要仅同一预览有效，结束后 60 秒内可复查一次。场景、进程、工作区、外观不符时不复用。"),
 part("相同图像重放  /  旧版仅整页，新版失败后分区复查",["来源","实际字样","旧版命中","新版命中","现场反馈","位置数","错误框","现场识别","现场结果"],"siiiiiiss",text,
      "双处同文时原版没有识别出两处，虽无误定位仍记漏读。新版复查仍需用新画面检验字形。")]))
assert len(pages)==36
out=base/"tables.json"
if out.exists():assert load("tables")==pages
else:
    with out.open("x",encoding="utf-8") as f:json.dump(pages,f,indent=1,ensure_ascii=False,allow_nan=False)
print([sum(len(s["rows"]) for s in p["sections"]) for p in pages[-3:]])
