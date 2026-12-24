"""Regenerate the 130-tab offline view from the 52nd snapshot and the 55th records."""
import re,gzip,base64,hashlib
import sys,json,runpy
from pathlib import Path
root=Path(__file__).resolve().parent
base=root.parents[1]/"pulse-hybrid"
module=runpy.run_path(str(next(p for p in [base/"export_pulse_plan_55.py",base/"export_pulse_plan.py"] if p.is_file())))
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
    pages.append(dict(name=f"{k:02d} "+(module["NAV"][k-1] if k<9 else "更新记录"),description=desc if k<9 else "历史验收与本轮变更，按时间排序。",
        sections=[dict(title=title if k<9 else "历次变更",header=cols,formats="s"*len(cols),rows=rows,highlight=-1,
         note="R 编号可跳到实施计划，E 编号可跳到对应依据。" if k<8 else "")]))
pages.extend(extra)
assert len(pages)==130 and [int(p["name"].split()[0]) for p in pages]==list(range(130))
links=module["evidence_links"]();assert len(links)==882
pages[8]["links55"]={k:v.removeprefix("external:") for k,v in links.items()}
def encode_page(page):
    raw=json.dumps(page,ensure_ascii=False,separators=(",",":"),allow_nan=False).encode()
    data=base64.b64encode(gzip.compress(raw,compresslevel=4,mtime=0)).decode("ascii")
    return "<script type=application/octet-stream class=packed41>\n"+"\n".join(data[k:k+1752] for k in range(0,len(data),1752))+"\n</script>"
old=(base/"Pulse_重点表速览_52.html").read_bytes()
assert hashlib.sha256(old).hexdigest()=="1bc594c79696e0af9b4dcecb0beb6eef6ca7312f2aa517f1c2c7697cb66e5136"
prefix=b"<script type=application/octet-stream class=packed41>"
parts=old.split(prefix);assert len(parts)==128
bundles=[]
for i,p in enumerate(pages):
    if 10<=i<=126:
        block,tail=parts[i+1].split(b"</script>",1)
        decoded=json.loads(gzip.decompress(base64.b64decode(block)))
        assert decoded["name"]==p["name"],(i,p["name"])
        bundles.append((prefix+block+b"</script>").decode("ascii"))
    else: bundles.append(encode_page(p))
del parts,old
template=(root.parent/"source-continuity"/"tables.template.html").read_bytes()
assert hashlib.sha256(template).hexdigest()=="6dc289c8eb309a0862519271b82579f561ed7a913b029ccd618f4cf8a3641057"
html=template.decode("utf8")
mini=(base/"Pulse_连续核验_55.html").read_text(encoding="utf8")
def part(tag,identifier):
    start=mini.index("<"+tag+' id="'+identifier+'"')
    return mini[start:mini.index("</"+tag+">",start)+len(tag)+3]
def swap(a,b):
    global html
    assert html.count(a)==1,a
    html=html.replace(a,b)
swap("Pulse 52 · 进度与实测速览","Pulse 55 · 有序核验与进度速览")
swap("PULSE　/　52","PULSE　/　55")
swap("2026-12-23　·　127 张表","2026-12-24　·　130 张表")
swap("图形没变，还是原来的对象吗？","两次都显示就绪，为什么要停下来？")
swap("切换同一帧的外观与同窗记录，再查看双麦方向判断的结果。可按场景回看每次撤框、误停和漏停。","选择条件和种子，对比两版取证过程。第 127–129 页解释核验中断、恢复建议和回执状态。")
swap("Pulse_实施进度总表_52.xlsx","Pulse_实施进度总表_55.xlsx")
swap("外部资料链接使用同目录的项目文件。","新记录随包提供；部分历史依据链接到公开归档。")
swap("</style></head>","</style>"+part("style","styles55")+"</head>")
swap('<section class="r26 r27 lab29 rx39 rx40 rx41 rx42 rx43 rx44 rx45 rx46 rx47 rx48 rx50 rx51 rx52" hidden id="scene52"',part("section","study55").replace('id="study55"','id="study55" hidden')+'\n<section class="r26 r27 lab29 rx39 rx40 rx41 rx42 rx43 rx44 rx45 rx46 rx47 rx48 rx50 rx51 rx52" hidden id="scene52"')
swap("all.length!==127","all.length!==130")
swap("const main=[124,125,126,121,122,123,0,7];let active=124","const main=[127,128,129,0,4,7,124,125,126];let active=127")
swap("window.print();go(124)","window.print();go(127)")
swap("link.href=v}","link.href=all[8].links55[row[0]]||v}")
swap("  render52()\n}",'  render52()\n  $("study55").hidden=active<127||active>129\n}')
swap("<!-- ARCHIVE41 -->",part("script","script55")+"\n"+"\n".join(bundles))
dest=base/"Pulse_重点表速览_55.html"
if "--build" in sys.argv:
    with dest.open("x",encoding="utf8",newline="\n") as f:f.write(html)
else: assert dest.read_text(encoding="utf8")==html
print(len(bundles),"tabs",dest.stat().st_size,"bytes")
