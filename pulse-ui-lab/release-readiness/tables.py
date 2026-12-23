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

import sys,re
sys.path.insert(0,str(base))
from package_review import store
pages=load("../unreceipted/tables");assert len(pages)==102
m=load("summary");docs=(base.parents[1]/"pulse-hybrid/Pulse_实施总计划.zh.md").read_text(encoding="utf-8").splitlines()
caps=[[v.strip() for v in l.strip("|").split("|")] for l in docs if re.match(r"^\| B[0-9]{2} \|",l)]
assert len(caps)==18;matrix=[];capabilities=[]
for k in ("核心必建","按需必建","总计"):
    x=[a for a in caps if a[2]==k or k=="总计"];numbers=[sum(row[3]==s for row in x) for s in ("已实测","已接入","部分实现")]
    assert sum(numbers)==len(x);matrix.append([k,len(x),*numbers,numbers[0]/len(x),"非完成率"])
assert matrix[-1][1:5]==[18,6,4,8]
for i,title,scope,status,now,limit,road,ev in caps:
    capabilities.append([i+" · "+title,scope,status,now,limit,road[1:4],ev.split("]")[0][1:]])
gate=[["只读诊断库","已验证","待确定","无权重","独立运行","先审许可","E761"],["完整 Windows 插件","已验证","待确定","需核对","隔离宿主","内部预览","E762"],["文档和原始试验","局部核实","待确定","素材另核","工作区内","整理后再发","E759"],["正式稳定版","缺验收","待确定","需核对","未跨机器","暂不发布","E776"]]
pages.append(page("112 发布判断","本地内部预览通过。优先审阅四个独立诊断函数，取得明确开源许可前不作对外分发。",[34,14,14,42,43,14,14],[
 part("白皮书交付口径  /  各列按当前状态只计一次",["范围","总项","已实测","已接入","部分实现","实测占比","口径"],"siiiips",matrix,"已实测限于原有测试范围。各项工作量与验收门槛不同，不能将实测占比换算为整体研发进度。"),
 part("按范围决定发布方式  /  许可证和测试分别核对",["候选","测试","项目许可","模型与材料","使用环境","建议","证据"],"sssssss",gate,"两个源码审阅包都保留 private 与 UNLICENSED。完整插件权重的具体分发条件尚未确认。"),
 part("18 项能力逐项核对  /  点计划或证据跳转",["编号与能力","范围","现状","现有证据","尚缺什么","计划","证据"],"sssssss",capabilities,"B03、B05、B07、B08 是目前四项部分实现的核心能力。对外实验预览不代表通用执行已经验收。")]))
arc=load("archives");actual=load("mounted");packs=[];assets=[];packages=[]
for key,title in [("core","只读诊断目录"),("plugin","完整插件内部目录")]:
    x=arc[key];p=load("clean-"+key);entry=actual[key];assert x["sha256"]==p["archive"] and x["files"]==p["sourceFiles"] and entry["entries"]==p["packed"]
    v=p["suite"];packs.append([title,x["files"],p["packed"],x["files"]-p["packed"],len(p["locked"]),v["tests"],v["pass"],v["pass"]/v["tests"]])
    packages.append([title,x["bytes"],entry["bytes"],len(x["weights"]),x["tests"],x["docs"],len(x["scan"]),"仅内部"])
    for path in x["weights"]:assets.append([path.split("/")[-1],"二进制","已随内部包","未进诊断库","已定位","待确认","未授权","E769"])
assets.extend([["文本参数和策略表","文本","已随内部包","未进诊断库","部分","待确认","未授权","E769"],["YAMNet、LiteRT","可选","不内置","未进诊断库","独立","另行核对","另行核对","E769"],["历史实验截图","PNG","不内置","未进诊断库","工作区","另行核对","另行核对","E760"],["第三方依赖许可","许可说明","4 项","1 项","已记录","不替代项目","待项目许可","E770"]])
pages.append(page("113 候选包核验","在同机临时目录解压，隔离安装、测试、核实实际归档。两套有重叠，不合并测试项数。",[32,15,16,17,15,16,17,15],[
 part("来源和测试  /  实际 npm 归档不含忽略规则和依赖锁文件",["审阅范围","ZIP 文件","npm 文件","差额","依赖项","测试项","通过","通过率"],"siiiiiip",packs,"从本机缓存按锁定版本还原。npm 的 private 限制 npm 发布，不能替代源码的开源许可。"),
 part("内容边界  /  本机有限规则检查和链接核对",["审阅范围","ZIP 字节","npm 字节","二进制权重","测试文件","本地链接","规则命中","分发"],"siiiiiis",packages,"已检查常见个人路径、密钥样式及文件类型，未发现命中不等于完整安全审计。启动说明以各包内 README 为准。"),
 part("权利和材料  /  不根据依赖的 MIT 许可推定项目授权",["项目","类型","内部插件","诊断包","来源","分发条件","对外授权","证据"],"ssssssss",assets,"每条 FSD50K 录音有自己的许可条件，需按实际子集确认。不能凭数据集总声明判断训练参数的分发权。")]))
plan=load("late-plan");summary=load("late-audit");rows=load("late-records")["rows"];totals=[];bycase=[];stops=[]
for k,label in plan["variants"].items():
    t=summary["totals"][k];late=t["runs"]-t["early"];totals.append([label,t["runs"],t["early"],late,t["late"],t["rejected"],t["late"]/late,t["overwritten"],t["stopLate"]])
    s=summary["states"][k];stops.append([label,t["replay"],s.get("adopted",0),s.get("unversioned",0)+s.get("stale",0),sum(1 for r in rows if r["mode"]==k and r["choice"] and r["status"] in ("expired","stopped","conflict")),s.get("stale",0),s.get("unversioned",0),t["aba"],t["replay"]])
for key,(label,stage,signal,choice) in plan["cases"].items():
    group=[[r for r in rows if r["case"]==key and r["mode"]==mode] for mode in plan["variants"]];assert all(len(g)==4 and len({q["status"] for q in g})==1 for g in group)
    bycase.append([label,4,*[sum(e["count"] for q in g for e in q["trace"] if e["step"]=="release") for g in group],*[m["labels"][g[0]["status"]] for g in group],"接管前" if group[0][0]["trace"][2]["step"]=="release" else "接管后"])
pages.append(page("114 旧进程晚写","真实临时 SQLite，三种写入条件各 48 项。在同一事务中比较原值、内容版本和持有代次。",[34,12,13,14,13,15,15,15,16],[
 part("迟到更新  /  每种路线有 28 次接管后写入尝试",["保护条件","总组数","接管前成功","晚写尝试","晚写生效","拒绝晚写","生效率","覆盖外改","停或改后生效"],"siiiiipii",totals,"版本不变并不表示持有者不变。三条路线在本地受控临时文件中比较；不代表外部应用具有上述能力。"),
 part("模拟选择  /  列 C、D、E 互斥；右侧三列是分项或子集",["保护条件","提示次数","仅采纳","版本问题","其他停止","版本已改","版本不可核","改回原值","拒绝重用"],"siiiiiiii",stops,"其他停止含选择拒绝、现场变为第三值和再次换会话。12 份改回原值样本均未推进。无真实用户确认或后续动作。"),
 part("逐场景配对  /  三列成功数指旧执行者实际写入，含接管前提交",["场景","每路组数","无条件成功","仅版本成功","加代次成功","无条件去向","仅版本去向","加代次去向","写入时点"],"siiiissss",bycase,"演练状态指本次交还判断，与实际写入次数分开。不能因显示停止就推断外部操作已被撤销。")]))
assert len(pages)==105 and pages[:102]==load("../unreceipted/tables");store("tables",pages);print([sum(len(s["rows"]) for s in page["sections"]) for page in pages[-3:]])
