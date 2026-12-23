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
from audit import store
pages=load("../verified-handoff/tables");assert len(pages)==108
t=load("terms");arc=load("archive");a=load("audit");p=load("bulk-plan");test=load("verified");m=load("synthetic")
obj=load("package-info");u=load("public");assert u["anonymous"] and arc["release"]["anonymous"] and obj["sha256"]==test["sha256"]==u["sha256"]
scope=[["普通 Windows 程序","同一安装包","个人非商业免费","商用先获书面许可","无企业功能密钥","E802"],["研究资料与模型","独立研究分支","个人非商业可复算","商用范围单列","第三方许可独立","E803"],["训练和历史档案","研究数据卷","按需恢复","不自动进入安装包","保留原始失败记录","E801"],["外部依赖及环境项","另列 11 项","上游或再生成","不能代替第三方授权","核对来源与署名","E803"]]
sizes=[]
for k,v in arc["volumes"].items():
    sizes.append([t["groups"][k],v["files"],v["original"],v["compressed"],v["compressed"]/v["original"],v["parts"]])
models=[[k,n,"直接入库","Git","含多个轮次","E801"] for k,n in arc["groups"].items()]
assert sum(v[1] for v in sizes)==2444 and sum(v[1] for v in models)==685 and sum(v[5] for v in sizes)==27
pages.append(page("118 程序与研究","普通安装只需 Windows ZIP。公开的研究资料可独立下载；个人非商业免费，商用须先取得权利人的书面授权。",[34,22,24,30,25,14],[
 part("按实际用途区分权利  /  不以设备归属及安装包名称判断",["对象","取得方式","个人使用","商业范围","限制","证据"],"ssssss",scope,"未列明的客户交付、再分发、转许可和组织部署须另行取得相应的书面许可。"),
 part("研究 Release  /  10 组分片均已重新匿名下载并逐文件核验",["组别","文件数","还原字节","下载字节","压缩后比例","卷数"],"siiipi",sizes,"合计 27 卷、2,444 份文件。另有 4,570 份 Git 研究条目及 11 份索引、还原和许可配套，不混入程序安装包。"),
 part("研究权重  /  不同项目、种子、起点和训练轮次按文件登记",["项目","参数文件","位置","载体","计数说明","证据"],"sissss",models,"685 个参数及检查点文件有 628 种不同摘要。历史副本、未采用候选及相同参数不作为新增架构。")]))
clock=[];compare=[];decisions=[]
for group,label in t["series"].items():
    for app,title in (("word","Word"),("excel","Excel")):
        for route,name in p["arms"].items():
            if route not in a[group]["summary"][app+"-all"]:continue
            for key,cap in t["label"].items():
                q=a[group]["summary"][app+"-"+key][route];n=q["n"];c=q["counts"];stale=c.get("stale",0);title2=label+" · "+title
                clock.append([title2,name,cap,n,stale,stale/n,*q["times"]])
                if key=="double" and route!="reopen":compare.append([title2+" · "+name,n,q["faster"],q["faster"]/n,q["mean"],*q["ci"],stale,"E815"])
                if key=="all":decisions.append([title2,name,n,*[c.get(v,0) for v in ("unknown","counter","identity","missing","stale")],"E815"])
pages.append(page("119 双读时效","首测和独立复验各 72 份临时副本。按双读或提前退出分类；每个应用的全部行已包含两类样本。",[37,20,15,12,12,16,16,15,15],[
 part("核验开始至返回并释放  /  单位 ms，350 ms 为证据年龄上限",["批次与应用","方式","口径","组数","过期","过期率","中位数","P95","最大"],"sssiipccc",clock,"换实例和缺读回预期会提前停下，不能把提前返回的耗时当作两次核验都完成。"),
 part("同份副本配对  /  双读任务，候选减重开，负数表示更快",["候选","配对","更快","更快占比","均差 ms","区间下界","区间上界","过期","证据"],"siipcccis",compare,"5,000 次整对重采样，95% 区间。应用、场景和文件结构固定，不能外推为真实用户文档成绩。"),
 part("结果去向  /  无独立业务凭据、没有一次追认成功",["批次与应用","方式","核验数","归属未决","累加待查","实例已变","缺少读回","过期","证据"],"ssiiiiiis",decisions,"不允许从最终值判断原动作归属或自动重做。350 ms 限制仍覆盖窗口创建、两次读数、独立查询和关闭确认。")]))
sensor=[];servo=[];credit=[]
for mode,title in (("standard","标准"),("shifted","偏移")):
    for key,q in m["replay"]["sensor"][mode].items():sensor.append([title,key,q["hints"],q["used"],q["extra"],q["n"],q["meanMs"],q["p50Ms"],q["p95Ms"]])
for k,rows in m["replay"]["servo"]["scenarios"].items():
    for q in rows["rows"]:servo.append([k,q["mode"],q["events"],q["missed"],q["events"]-q["missed"],q["decoys"],q["falseAlarms"],q["p50"],q["p95"]])
for label,(alln,dev) in arc["conditions"].items():credit.append([label,alln,dev,alln-dev,"仅衍生数值","无原音","各自许可","已列来源","E803"])
assert sum(r[1] for r in credit)==2163 and sum(r[2] for r in credit)==320 and all(r[2]-r[3]==r[4] for r in sensor)
pages.append(page("120 合成复算","程序中两套参数可复现。合成评估与语音训练资料各自登记，语料条款不等同于项目授权。",[24,19,16,16,19,15,17,16,15],[
 part("分片流预读  /  标准、偏移各 2,000 条，耗时为仿真毫秒",["组别","策略","预读提示","有效使用","多余提示","实际决策","平均 ms","P50","P95"],"ssiiiiccc",sensor,"不调用真实模型。有效使用是被后续请求利用的提前读取，不能把提示当成操作。"),
 part("定时采样  /  三组各 96 段，速度按命中事件计",["场景","策略","事件","错过","命中","诱饵","误报","P50 ms","P95 ms"],"ssiiiiicc",servo,"同一场景内不同策略复用同一组输入。观察时刻的模拟表现不能直接当作操作延迟。"),
 part("FSD50K 署名复核  /  单独统计所用的衍生数据",["原始许可","去重编号","开发子集","其余来源","材料","原录音","适用条件","署名","证据"],"siiisssss",credit,"2,163 个编号中 320 个为语音头开发集。原许可来自上游元数据，项目许可不替代上游授权。")]))
assert len(pages)==111 and pages[:108]==load("../verified-handoff/tables");store("tables",pages);print([sum(len(v["rows"]) for v in q["sections"]) for q in pages[-3:]])
