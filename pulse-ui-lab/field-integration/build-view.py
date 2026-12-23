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
    item=positions[k];assert item[1]==title and item[3 if k.startswith("B") else 2]==now and item[4:6]==[result,limit] and item[-1]==ref,k
pages[13]["metrics"]=[["本轮核对",str(len(rows))+" 行"],["调整状态",str(sum(r[2]!=r[3] for r in rows))+" 行"],["插件回归","111 / 111"],["缺权重回退","4 / 4"]]
assert len(pages)==16
payload=json.dumps(pages,ensure_ascii=False,indent=1).replace("<",chr(92)+"u003c")
html=(root/"tables.template.html").read_text(encoding="utf-8").replace("/* TABLE_DATA */null",payload)
dest=base/"Pulse_重点表速览_15.html"
if "--build" in sys.argv:
    with dest.open("x",encoding="utf-8",newline="\n") as f:f.write(html)
else:assert dest.read_text(encoding="utf-8")==html
print(len(pages),"tabs",sum(len(s["rows"]) for page in pages for s in page["sections"]),"rows")
