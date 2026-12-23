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
from audit import store,office,ms
pages=load("../release-readiness/tables");assert len(pages)==105
plan=load("plan");t=load("terms");a=load("audit");release=load("public");tests=load("verified");kit=load("package-info")
ws=tests["results"];assert tests["sha256"]==release["sha256"]==kit["sha256"]
summary=[["个人版解压回归",ws["tests"],ws["pass"],ws["fail"],ws["pass"]/ws["tests"],"不含额外研究模型","E796"],["隔离旧诊断",20,tests["host"]["calls"],0,1,"合成输入，不是现场授权","E796"],["宿主核验命令",6,tests["host"]["checks"],0,1,"独立 Host，不安装到常驻配置","E796"],["隔离浏览器与流水",120,a["browser"],0,1,"含预期拦截，不是写入成功率","E790"],["审计异常样本",8,a["mutations"],0,1,"变造须全部拒绝","E793"]]
delivery=[["安装包",release["tag"],"公开预览","个人非商业免费","不含研究权重","已匿名下载并核对校验值","E781"],["版权与商用","协议 1.0","保留版权","个人自用","非自由商用","商业用途需另签书面许可","E782"],["实际核验","/pulse verify","查询来源","两次复读","只读","支持的应用须有独立业务流水","E783"],["选择时效","30 秒","一次选择","60 秒基准","仅本会话","不继承，不签发动作权限","E784"],["时钟","350 ms","最早证据","80 ms 区间","2.5 秒预算","跨机物理时钟另验","E784"]]
pages.append(page("115 公开个人版","Windows 技术预览已经公开，个人非商业使用免费。使用范围、独立试验与稳定产品验收分别登记。",[29,27,17,22,18,41,14],[
 part("独立验证  /  各项互有重叠，不作合计",["项目","样本数","符合预期","不符","符合率","范围","证据"],"siiipss",summary,"回归只检查本机实际安装附件结构和行为。现场写入和商业软件兼容性没有由此验收。"),
 part("发行和调用  /  入口以已加载的个人版为准",["范围","版本或指令","状态","使用条件","边界","注意","证据"],"sssssss",delivery,"完整的内部研究包没有上传。源码可查阅不等于允许自由商用。旧版本或未加载当前插件的宿主可能没有新命令。")]))
breakdown=[];decisions=[]
for k,(label,outcome) in plan["scenes"].items():
    q=a["byCase"][k];n=q["count"];breakdown.append([label,n,q["reads"],q["queries"],q["offered"],q["adopted"],q["applied"],q["blocked"],t["outcomes"][outcome]])
    decisions.append([label,n,q["events"],q["events"]/n,*q["ms"],q["queries"]/n,"E790"])
pages.append(page("116 跨来源核验","隔离 Edge 与临时业务记录。当前页面、应用查询、操作流水三者独立判断；30 项预试不混入正式组。",[34,12,14,15,13,13,13,14,24],[
 part("逐情形  /  30 类 × 4 组，拦截列是末次命令明确返回错误的场景数",["场景","任务数","应用读回","流水查询","交还提示","采纳基准","证实生效","拦截","结论"],"siiiiiiis",breakdown,"未决、明确拒绝、仅页面相符也是正常返回，不能按命令成功推断业务生效。独立流水匹配只发生在 8 项。"),
 part("主控时钟  /  含页面准备、故障注入和选择操作，小样本 P95 等于最大值",["场景","任务数","事件总数","每项事件","P50 ms","P95 ms","最大 ms","每项查询","证据"],"siicccccs",decisions,"按任务保留完整上下文。约定的 350 ms 是最早证据的年龄上界，与整条任务耗时口径不同。")]))
raw=load("office-records")["rows"];config=load("office-plan");off=[];time=[];details=[]
for app,title in [("excel","Excel"),("word","Word")]:
    for k,label in [(None,"全部"),*config["scenarios"].items()]:
        batch=[r for r in raw if r["app"]==app and (not k or k==r["case"])];why=[office(r) for r in batch];n=len(batch)
        off.append([title+" · "+label,n,*[why.count(name) for name in ("unknown","counter","identity","missing","stale")],why.count("stale")/n,"未确认"])
        time.append([title+" · "+label,n,sum(r["actor"]=="original" for r in batch),sum(r["actor"]=="other" for r in batch),*[sum(t["source"]==z for r in batch for t in r["reads"]) for z in ("app","file")],*ms([r["ms"] for r in batch])])
pages.append(page("117 文档与时效","普通表格没有操作号。同值不能证明写入者，过期不能当成未执行。按应用汇总行已覆盖下方各子项。",[36,11,14,14,14,14,13,15,14],[
 part("结果  /  每种应用 18 组，列 C–G 为互斥去向",["场景","任务数","未决","累加复核","实例不同","缺读回","已过期","过期率","原操作"],"siiiiiips",off,"Office 临时生成副本，没有回执列。10 份最早证据过期；没有改变 350 ms 门槛。"),
 part("副本准备与核验时间  /  计时从发起核验至命令返回，毫秒",["场景","任务数","原操作保存","外部保存","应用读回","文件读回","P50 ms","P95 ms","最大 ms"],"siiiiiccc",time,"模拟外部更改由夹具完成。应用和独立解析来自相同文件，不能看作两份独立业务凭据。")]))
assert len(pages)==108 and pages[:105]==load("../release-readiness/tables");store("tables",pages);print([sum(len(s["rows"]) for s in v["sections"]) for v in pages[-3:]])
