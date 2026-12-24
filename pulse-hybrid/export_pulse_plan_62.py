"""Generate a fresh, linked Pulse workbook from the master Markdown plan."""
import argparse
import json
import math
import re
import unicodedata
from functools import lru_cache
from pathlib import Path

import xlsxwriter

BASE = Path(__file__).resolve().parent
MD = BASE / "Pulse_实施总计划_62.zh.md"
PUBLIC = "https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/"
@lru_cache(maxsize=1)
def evidence_links():
    # Earlier observations may be in another release volume or a pinned program tag.
    refs = {}
    for line in MD.read_text(encoding="utf-8-sig").splitlines():
        m = re.match(r"^\| (E\d+) \|[^|]+\| \[([^]]+)\]\(([^)]+)\) \|",line)
        if not m: continue
        key,label,target = m.groups()
        if target.startswith("https://"): refs[key]=target; continue
        path=(BASE/target.split("#")[0]).resolve()
        rel=path.relative_to(BASE.parent.resolve()).as_posix()
        local=rel.startswith("dsh-pulse-github/") or rel.startswith("pulse-hybrid/") and "_62." in rel
        refs[key]="external:"+target if local and path.is_file() else PUBLIC+rel+("#"+target.split("#",1)[1] if "#" in target else "")
    return refs
HOME, LOG = "00 总览", "09 更新记录"
NAV = ["声音进度", "模型进度", "系统架构", "核心与按需", "多模态支持", "实施计划", "验证指标", "依据索引"]
PREFIX = "ANSBMRKE"
WIDTHS = [
    [11, 23, 16, 26, 44, 45, 11, 12],
    [11, 32, 16, 31, 47, 44, 11, 12],
    [11, 26, 31, 36, 43, 41, 12],
    [11, 30, 16, 16, 45, 46, 11, 12],
    [11, 26, 16, 27, 45, 46, 11, 12],
    [11, 13, 27, 20, 45, 53, 33],
    [11, 29, 33, 38, 41, 39, 12],
    [11, 39, 74, 60],
]
COLORS = {
    "已实测": ("126752", "DDF4EC"), "已接入": ("215D9B", "E4F0FF"),
    "部分实现": ("92510E", "FFF0D2"), "仅实验": ("664591", "F0E9FD"),
    "待实现": ("854745", "FCEBE9"), "受条件限制": ("8E385A", "F9E5EF"),
    "核心必建": ("194E75", "E1EEF9"), "按需必建": ("086965", "DEF3F1"),
    "P0": ("9A3C20", "FCE5DC"), "P1": ("875008", "FFEFCC"), "P2": ("275280", "E8F0FA"),
}
STATUS = list(COLORS)[:6]
NOTES = ["注明的范围内已跑过", "有入口，目标实测待补", "有缺口或尚未过门槛",
         "独立原型或研究对照", "目标链路尚未建成", "依赖模型、设备或环境"]
NAVY, INK, TEAL = "122D47", "203B51", "00776F"
LIGHT, MUTED, EDGE = "EDF4F8", "536C7C", "D8E4EA"


def parse():
    lines = MD.read_text(encoding="utf-8-sig").splitlines()
    stamp = re.search(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", lines[2]).group()
    def plain(v):
        return re.sub(r"\[([^]]+)\]\([^)]+\)", r"\1", v.strip()).replace("`", "")
    sections = []
    for index in range(1, 10):
        title = next(i for i, v in enumerate(lines) if v.startswith(f"## {index:02d}　"))
        start = next(i for i in range(title+1, len(lines)) if lines[i].startswith("|"))
        table = []
        for row in lines[start:]:
            if not row.startswith("|"):
                break
            table.append([plain(cell) for cell in row.strip("|").split("|")])
        header, rows = table[0], table[2:]
        if not rows or any(len(row) != len(header) for row in rows):
            raise ValueError(f"Malformed table {index}")
        if index <= 8:
            if len(header) != len(WIDTHS[index-1]):
                raise ValueError(f"Check columns in {index}")
            for row in rows:
                if not re.fullmatch(PREFIX[index-1]+r"[0-9]{2,3}",row[0]):
                    raise ValueError(f"Bad ID: {row[0]}")
                if "状态" in header and row[header.index("状态")] not in STATUS:
                    raise ValueError(f"Unknown status: {row[0]}")
        sections.append((lines[title][6:].strip(), plain(lines[title+2]), header, rows))
    ids = [row[0] for _, _, _, rows in sections[:8] for row in rows]
    if len(ids) != len(set(ids)):
        raise ValueError("Duplicate ID")
    for _, _, cols, rows in sections[:7]:
        for col in [i for i, label in enumerate(cols) if label in ("证据", "计划")]:
            if any(row[col] not in ids for row in rows):
                raise ValueError("Unknown reference")
    evidence=evidence_links()
    for row in sections[7][-1]:
        if row[0] not in evidence:
            raise ValueError(f"Missing file: {row[2]}")
    return stamp, sections


def line_count(value, width):
    units = sum(2.1 if unicodedata.east_asian_width(ch) in ("W", "F") else 1.1 for ch in value)
    return max(1, math.ceil(units / (width - 3)))


def build(path, results=None):
    stamp, sections = parse()
    evidence = evidence_links()
    if path.parent.resolve() != BASE or path.suffix.lower() != ".xlsx":
        raise ValueError("Keep the workbook next to the master plan for relative links")
    # Avoid replacing a workbook containing handwritten notes.
    with path.open("xb") as stream, xlsxwriter.Workbook(stream, {"strings_to_formulas":False, "strings_to_urls":False}) as wb:
        wb.set_properties({"title":"Pulse 实施总计划与进度表", "subject":"多模态感知、架构与模型交付", "author":"Pulse"})
        home = wb.add_worksheet(HOME)
        names = [f"{i:02d} {title}" for i,title in enumerate(NAV,1)]
        sheets = [wb.add_worksheet(n) for n in names]
        journal = wb.add_worksheet(LOG)
        def style(**kw):
            return wb.add_format({"font_name":"Microsoft YaHei", "font_size":10, "valign":"vcenter",
                                  "font_color":INK, "align":"left", **kw})
        title_fmt = style(bold=True, font_size=17, bg_color=NAVY, font_color="FFFFFF", indent=1)
        bar_fmt = style(bold=True, font_size=10, bg_color=TEAL, font_color="FFFFFF", align="center")
        home_link = style(font_color=TEAL, bg_color="C9EBE5", bold=True, align="center",underline=True)
        head = style(font_color="FFFFFF", bg_color="245071", bold=True, align="center", bottom=2, bottom_color="5BC4B2")
        lead = style(bg_color=LIGHT, font_color=INK, indent=1, text_wrap=True)
        small = style(bg_color="E5F4F2", font_color="0D5C58", indent=1, text_wrap=True)
        sub = style(font_color=TEAL, bg_color="EBF6F5", indent=1, bold=True)
        @lru_cache(None)
        def cell(kind="body", stripe=0, color=""):
            fg,bg = COLORS.get(color,(INK, "F3F7FA" if stripe else "FFFFFF"))
            centered=kind in ("id","pill","nav","count")
            return style(font_color=TEAL if kind in ("link","nav") else NAVY if kind=="id" else fg,
                         bg_color=bg, bottom=1, bottom_color=EDGE, align="center" if centered else "left",
                         text_wrap=True, indent=0 if centered else 1, underline=kind in ("link","nav"),
                         bold=kind in ("id","pill","nav","count","name"),
                         font_size=14 if kind=="count" else 10)
        @lru_cache(None)
        def tint(value):
            fg,bg=COLORS[value]
            return wb.add_format({"bg_color":bg,"font_color":fg,"bold":True})
        def setup(sheet, widths, accent, zoom=85):
            sheet.hide_gridlines(2); sheet.set_tab_color(accent); sheet.set_zoom(zoom)
            sheet.set_landscape(); sheet.set_paper(8); sheet.fit_to_pages(1, 0)
            sheet.set_margins(.25,.25,.38,.45); sheet.center_horizontally()
            sheet.set_footer("&LPulse   /   "+stamp+"&C&A&R&P / &N", {"margin":.18})
            for i,w in enumerate(widths):sheet.set_column(i,i,w)
        def goto(sheet,r,c,name,target,text,fmt):
            sheet.write_url(r,c,"internal:"+chr(39)+name+chr(39)+"!"+target,fmt,text)
        def header(sheet, label, desc, width, page):
            sheet.merge_range(0,0,0,width-2,f"{page:02d}    /    {label}",title_fmt)
            goto(sheet,0,width-1,HOME,"A1","← 总览",home_link)
            sheet.merge_range(1,0,1,width-1,desc,lead)
            sheet.set_row(0,40);sheet.set_row(1,32);sheet.set_row(2,7);sheet.set_row(3,28)
            sheet.freeze_panes(4,2);sheet.repeat_rows(0,3)
        refs = {row[0]:(names[i],f"A{j+5}") for i,(_,_,_,rows) in enumerate(sections[:8]) for j,row in enumerate(rows)}
        for i,(tab, section, widths) in enumerate(zip(sheets,sections,WIDTHS)):
            label,desc,headers,rows=section
            setup(tab,widths,["0A8880","2E6E9F","467795","0D6B6A","0B888C","CA782B","505D91","6D8491"][i])
            header(tab,label,desc,len(headers),i+1)
            tab.write_row(3,0,headers,head)
            end=len(rows)+3
            tab.autofilter(3,0,end,len(headers)-1)
            if "状态" in headers:
                col=headers.index("状态")
                tab.data_validation(4,col,end,col,{"validate":"list","source":STATUS,"error_title":"不在状态字典内",
                    "error_message":"请选择现有的六种状态之一。","error_type":"stop"})
                for text in STATUS:
                    tab.conditional_format(4,col,end,col,{"type":"cell","criteria":"==","value":chr(34)+text+chr(34),"format":tint(text)})
            for offset,row in enumerate(rows):
                rr=offset+4;stripe=offset%2
                line=max(line_count(v,w) for v,w in zip(row,widths))
                tab.set_row(rr,max(40,18*line+12))
                for j,(col,v) in enumerate(zip(headers,row)):
                    if col in ("证据","计划"):
                        goto(tab,rr,j,*refs[v],v,cell("nav",stripe))
                    elif col=="相对路径":
                        tab.write_url(rr,j,evidence[row[0]],cell("link",stripe),v)
                    elif col=="状态":tab.write(rr,j,v,cell("pill",stripe))
                    elif v in COLORS:tab.write(rr,j,v,cell("pill",stripe,v))
                    else:tab.write(rr,j,v,cell("id" if not j else "name" if j==1 or (i==5 and j==2) else "body",stripe))
            tab.print_area(0,0,end,len(headers)-1)
            if len(rows)<=12:tab.fit_to_pages(1,1)
            if len(rows)>18:tab.set_h_pagebreaks([4+math.ceil(len(rows)/2)])

        setup(journal,[18,14,22,17,17,49,39,18],"888B9B")
        header(journal,"更新记录","每次变更追加一行，保留旧结论。同步修订对应编号的状态、下一步和证据；导出新副本前请先合并手填记录。",8,9)
        journal.write_row(3,0,["日期","版本","涉及编号","原状态","新状态","变更与复核结果","仍需完成","证据编号"],head)
        entries=sections[8][-1]
        for i in range(max(24,len(entries)+8)):
            if i<len(entries):
                date,ver,items,record,*evidence=entries[i]
                row=[date,ver,items,"","",record,"按对应实施计划验收",evidence[0] if evidence else "E02 / E03"]
            else:row=[""]*8
            journal.set_row(i+4,61 if i<len(entries) else 38)
            for j,v in enumerate(row):journal.write(i+4,j,v,cell("body" if j in (5,6) else "id",i%2))
        journal.data_validation(4,3,503,4,{"validate":"list","source":STATUS})
        journal.autofilter(3,0,503,7);journal.print_area(0,0,max(14,len(entries)+3),7)

        setup(home,[16,22,14,22,16,22,14,22],NAVY,90)
        home.set_paper(9);home.fit_to_pages(1,1);home.print_area("A1:H27")
        home.set_row(0,42);home.set_row(1,29)
        home.merge_range("A1:F1","PULSE    /    实施总计划与进度表",title_fmt)
        home.merge_range("G1:H1",sections[8][-1][-1][1]+"     ·     "+stamp,bar_fmt)
        home.merge_range("A2:H2","全部能力都要实现。核心机制服务所有任务；按需能力由主模型选择，需支持关闭、降级和复用。",lead)
        home.set_row(2,8);home.set_row(3,24);home.set_row(4,36)
        metrics=[("核心必建",3,"C","核心必建"),("按需必建",3,"C","按需必建"),("声音能力",0,"A",None),("模型与算法",1,"A",None)]
        def span(index,column):
            return chr(39)+names[index]+chr(39)+"!$"+column+"$5:$"+column+"$"+str(4+len(sections[index][-1]))
        def count_formula(index,column,term):
            return "=COUNTIF("+span(index,column)+","+chr(34)+term+chr(34)+")"
        for i,(key,idx,column,term) in enumerate(metrics):
            col=i*2;data=sections[idx][-1]
            cached=sum(row[2]==term for row in data) if term else len(data)
            formula=count_formula(idx,column,term) if term else "=COUNTA("+span(idx,column)+")"
            h=style(bg_color=["1F5277","006D68","235F80","445579"][i],font_color="FFFFFF",bold=True,align="center")
            n=style(font_size=21,bold=True,font_color=NAVY,bg_color=["E3F1F9","E1F5F1","E8F2FC","EEF0F9"][i],align="center")
            home.merge_range(3,col,3,col+1,key,h);home.merge_range(4,col,4,col+1,"",n)
            home.write_formula(4,col,formula,n,cached)
        home.set_row(5,8);home.set_row(6,25)
        home.merge_range("A7:H7","查阅入口    /    点击页名跳转；明细内点击 R 编号看计划、E 编号看依据。",sub)
        tips=["A01–A16   采集、识别、原音与双向语音", "N01–N24   液态、Duplex、世界模型",
              "S01–S11   从用户意图到结果回读", "B01–B18   交付范围与当前状态",
              "M01–M20   各模态能读什么、缺什么", "R01–R10   顺序、依赖与验收条件",
              "K   有效覆盖、误读与时延", "E   打开原始研究和实测记录"]
        tips=[f"{s[3][0][0]}–{s[3][-1][0]}   "+tip.split("   ",1)[1] for s,tip in zip(sections,tips)]
        for i,(name,tip) in enumerate(zip(names,tips)):
            row=7+i//2;col=i%2*4;stripe=(i//2)%2
            home.set_row(row,30)
            home.merge_range(row,col,row,col+1,"",cell("nav",stripe))
            goto(home,row,col,name,"A1",name,cell("nav",stripe))
            home.merge_range(row,col+2,row,col+3,tip,cell("body",stripe))
        home.set_row(11,8);home.set_row(12,25)
        home.merge_range("A13:D13","状态分布    /    四个视角分别计数，不相加。",sub)
        groups=[(3,"D","交付 B"),(0,"C","声音 A"),(1,"C","模型 N"),(4,"C","多模态 M")]
        for j,(_,_,label) in enumerate(groups):home.write(12,j+4,label,head)
        for i,(key,note) in enumerate(zip(STATUS,NOTES)):
            rr=13+i;stripe=i%2
            home.set_row(rr,23)
            home.write(rr,0,key,cell("pill",0,key))
            home.merge_range(rr,1,rr,3,note,cell("body",stripe))
            for j,(idx,col,_) in enumerate(groups):
                cache=sum(r[ord(col)-65]==key for r in sections[idx][-1])
                home.write_formula(rr,j+4,count_formula(idx,col,key),cell("id",stripe),cache)
        home.set_row(19,8);home.set_row(20,25)
        home.merge_range("A21:H21","最近检查点    /    先确认读到了什么，再判断是否够快。",sub)
        for i,row in enumerate(sections[5][-1][:3]):
            rr=21+i;home.set_row(rr,31)
            home.write(rr,0,row[1],cell("pill",0,row[1]))
            home.merge_range(rr,1,rr,2,"",cell("nav",i%2))
            goto(home,rr,1,*refs[row[0]],row[0]+"  "+row[2],cell("nav",i%2))
            home.merge_range(rr,3,rr,7,row[4],cell("body",i%2))
        home.set_row(24,8);home.set_row(25,29);home.set_row(26,28)
        home.merge_range("A26:H26","“世界加 A”暂按 World＋Action 登记在 N18。World 09（N17）和 JEPA / RSSM（N19）分别列出，避免把状态预测当成动作模拟。",lead)
        home.merge_range("A27:B27","",home_link);goto(home,26,0,LOG,"A1","09  更新记录  →",home_link)
        home.merge_range("C27:H27","新增证据后更新对应状态并追加记录。表内目标值用于验收，不是当前成绩。",small)
        if results:
            # Keep the original ten tabs and their addresses stable for existing links.
            if not 3<=len(results)<=141 or len(results)%3:
                raise ValueError("Expected one to forty-seven groups of three result tabs")
            home.set_row(5,30)
            if len(results)>=6:home.set_row(11,27)
            if len(results)>=9:home.set_row(19,27)
            if len(results)>=12:home.set_row(24,27)
            if len(results)>=15:
                home.set_row(27,27);home.print_area("A1:H28")
            if len(results)>=18:
                home.set_row(28,27);home.print_area("A1:H29")
            if len(results)>=21:
                home.set_row(29,27);home.print_area("A1:H30")
            if len(results)>=24:
                home.set_row(30,27);home.print_area("A1:H31")
            if len(results)>=27:
                home.set_row(31,27);home.print_area("A1:H32")
            if len(results)>=30:
                home.set_row(32,27);home.print_area("A1:H33")
            if len(results)>=33:
                home.set_row(33,27);home.print_area("A1:H34")
            if len(results)>=36:
                home.set_row(34,27);home.print_area("A1:H35")
            if len(results)>=39:
                home.set_row(35,27);home.print_area("A1:H36")
            if len(results)>=42:
                home.set_row(36,27);home.print_area("A1:H37")
            if len(results)>=45:
                home.set_row(37,27);home.print_area("A1:H38")
            if len(results)>=48:
                home.set_row(38,27);home.print_area("A1:H39")
            if len(results)>=51:
                home.set_row(39,27);home.print_area("A1:H40")
            if len(results)>=54:
                home.set_row(40,27);home.print_area("A1:H41")
            if len(results)>=57:
                home.set_row(41,27);home.print_area("A1:H42")
            if len(results)>=60:
                home.set_row(42,27);home.print_area("A1:H43")
            if len(results)>=63:
                home.set_row(43,27);home.print_area("A1:H44")
            if len(results)>=66:
                home.set_row(44,27);home.print_area("A1:H45")
            if len(results)>=69:
                home.set_row(45,27);home.print_area("A1:H46")
            if len(results)>=72:
                home.set_row(46,27);home.print_area("A1:H47")
            if len(results)>=75:
                home.set_row(47,27);home.print_area("A1:H48")
            if len(results)>=78:
                home.set_row(48,27);home.print_area("A1:H49")
            if len(results)>=81:
                home.set_row(49,27);home.print_area("A1:H50")
            if len(results)>=84:
                home.set_row(50,27);home.print_area("A1:H51")
            if len(results)>=87:
                home.set_row(51,27);home.print_area("A1:H52")
            if len(results)>=90:
                home.set_row(52,27);home.print_area("A1:H53")
            if len(results)>=93:
                home.set_row(53,27);home.print_area("A1:H54")
            if len(results)>=96:
                home.set_row(54,27);home.print_area("A1:H55")
            if len(results)>=99:
                home.set_row(55,27);home.print_area("A1:H56")
            if len(results)>=102:
                home.set_row(56,27);home.print_area("A1:H57")
            if len(results)>=105:
                home.set_row(57,27);home.print_area("A1:H58")
            if len(results)>=108:
                home.set_row(58,27);home.print_area("A1:H59")
            if len(results)>=111:
                home.set_row(59,27);home.print_area("A1:H60")
            if len(results)>=114:
                home.set_row(60,27);home.print_area("A1:H61")
            if len(results)>=117:
                home.set_row(61,27);home.print_area("A1:H62")
            if len(results)>=120:
                home.set_row(62,27);home.print_area("A1:H63")
            if len(results)>=123:
                home.set_row(63,27);home.print_area("A1:H64")
            if len(results)>=126:
                home.set_row(64,27);home.print_area("A1:H65")
            if len(results)>=129:
                home.set_row(65,27);home.print_area("A1:H66")
            if len(results)>=132:
                home.set_row(66,27);home.print_area("A1:H67")
            if len(results)>=135:
                home.set_row(67,27);home.print_area("A1:H68")
            if len(results)>=138:
                home.set_row(68,27);home.print_area("A1:H69")
            if len(results)>=141:
                home.set_row(69,27);home.print_area("A1:H70")
            @lru_cache(None)
            def number(fmt,focus,stripe):
                bg="DBF2EC" if focus else ("F1F6FA" if stripe else "FFFFFF")
                return style(align="center",font_color=TEAL if focus else INK,bg_color=bg,
                             bold=focus,num_format={"c":"0.00","i":"#,##0","p":"0.0%","d":"0.0000"}[fmt],
                             bottom=1,bottom_color=EDGE)
            highlight=style(font_color=TEAL,bg_color="DBF2EC",bold=True,text_wrap=True,indent=1,bottom=1,bottom_color=EDGE)
            for page,spec in enumerate(results,10):
                tab=wb.add_worksheet(spec["name"]);width=len(spec["widths"])
                slot=(page-10)%3
                start,stop=((0,1),(2,4),(5,7))[slot]
                navrow=(5,11,19,24,*range(27,70))[(len(results)-1)//3-(page-10)//3]
                home.merge_range(navrow,start,navrow,stop,"",home_link)
                goto(home,navrow,start,spec["name"],"A1",spec["name"]+"  →",home_link)
                setup(tab,spec["widths"],["008275","275879","5D578E"][slot],90)
                header(tab,spec["name"].split(" ",1)[1],spec["description"],width,page)
                tab.freeze_panes(2,1);tab.repeat_rows(0,1);tab.fit_to_pages(1,1)
                rr=3
                for index,part in enumerate(spec["sections"]):
                    if len(part["formats"])!=width or len(part["header"])!=width:
                        raise ValueError("Wrong result column count")
                    tab.merge_range(rr,0,rr,width-1,part["title"],sub);tab.set_row(rr,27);rr+=1
                    tab.write_row(rr,0,part["header"],head);tab.set_row(rr,28);rr+=1
                    first=rr
                    if page in (13,19,20,127,128,129,130,131,132,133,134,135,136,137,138,139,140,141,142,143,144,145,146,147,148,149,150):
                        tab.freeze_panes(5,2);tab.repeat_rows(0,4);tab.fit_to_pages(1,0)
                    if page in (21,94,95,96,97,98,99,100,101,102,103,104,105,106,107,108,109,110,111,112,113,114,115,116,117,118,119,120,121,122,123,124,125,126,127,128,129,130,131,132,133,134,135,136,137,138,139,140,141,142,143,144,145,146,147,148,149,150):tab.fit_to_pages(1,0)
                    for j,values in enumerate(part["rows"]):
                        focus=part["highlight"]==j;tab.set_row(rr,42 if page==18 else 30)
                        if page in (13,19,112,113,114,115,116,117,118,119,120,121,122,123,124,125,126,127,128,129,130,131,132,133,134,135,136,137,138,139,140,141,142,143,144,145,146,147,148,149,150):
                            lines=max(line_count(str(value),w) for value,w in zip(values,spec["widths"]))
                            tab.set_row(rr,max(45,18*lines+12))
                        for col,(fmt,v) in enumerate(zip(part["formats"],values,strict=True)):
                            if fmt=="s" or v=="—":
                                if page in (13,19,112,113,115,116,118,119,120,121,126,127,128,129,130,131,132,133,134,135,136,137,138,139,140,141,142,143,144,145,146,147,148,149,150) and part["header"][col] in ("证据","计划"):
                                    goto(tab,rr,col,*refs[v],v,cell("nav",j%2))
                                elif page==13 and v in STATUS:tab.write_string(rr,col,v,cell("pill",j%2,v))
                                elif page in (13,19) and col==0:goto(tab,rr,col,*refs[v],v,cell("nav",j%2))
                                elif page==19 and col in (3,4,5):tab.write_string(rr,col,v,cell("body",j%2))
                                elif page==19 and col==1:tab.write_string(rr,col,v,cell("name",j%2))
                                elif page==18 and col>=3:tab.write_string(rr,col,v,cell("body",j%2))
                                elif page>=127:tab.write_string(rr,col,v,cell("name" if col==0 else "body",j%2))
                                else:tab.write_string(rr,col,v,highlight if focus else cell("name" if col==0 else "id",j%2))
                                continue
                            st=number(fmt,focus,j%2);row=rr+1;formula=None
                            if page==20 and col==4:formula=f"=ROUND(C{row}-D{row},5)"
                            if page==22 and index in (0,2):
                                if col==4:formula=f"=D{row}/C{row}"
                                if col==6:formula=f"=C{row}-F{row}"
                            if page in (22,23,24) and index==1 and col==3:formula=f"=B{row}-C{row}"
                            if page==23 and index==2:
                                if col==4:formula=f"=D{row}/C{row}"
                                if col==8:formula=f"=1-H{row}"
                            if page==24 and index==0:
                                if col==3:formula=f"=C{row}/B{row}"
                                if col==7:formula=f"=G{row}/F{row}"
                            if page==25:
                                if index==0 and col==4:formula=f"=D{row}/C{row}"
                                if index==0 and col==6:formula=f"=C{row}-F{row}"
                                if index==1 and col==3:formula=f"=B{row}-C{row}"
                                if index==2 and col==5:formula=f"=E{row}-C{row}"
                                if index==2 and col==8:formula=f"=G{row}/H{row}"
                                if index==3 and col==3:formula=f"=B{row}/C{row}"
                                if index==3 and col==6:formula=f"=F{row}/E{row}"
                            if page==26:
                                if index==0 and col==5:formula=f"=E{row}-C{row}"
                                if index==1 and col==4:formula=f"=D{row}/C{row}"
                                if index==1 and col==5:formula=f"=D{row}-$D${first+1+6*(j//6)}"
                                if index==2 and col==3:formula=f"=B{row}-C{row}"
                            if page==27:
                                if index==0 and col==3:formula=f"=C{row}/B{row}"
                                if index==0 and col==7:formula=f"=G{row}/F{row}"
                                if index==1 and col==5:formula=f"=D{row}-E{row}"
                                if index==2 and col==5:formula=f"=E{row}/B{row}"
                            if page==28:
                                if index==0 and col==4:formula=f"=D{row}/B{row}"
                                if index==0 and col==6:formula=f"=B{row}-F{row}"
                                if index==1 and col==3:formula=f"=B{row}-C{row}"
                            if page==29:
                                if index==0 and col==3:formula=f"=C{row}/B{row}"
                                if index>0 and col==7:formula=f"=F{row}/G{row}"
                            if page==30:
                                if index==0 and col==3:formula=f"=C{row}/B{row}"
                                if index==0 and col==7:formula=f"=G{row}/F{row}"
                                if index==1 and col==3:formula=f"=B{row}-C{row}"
                                if index==2 and col==5:formula=f"=E{row}/B{row}"
                            if page==31:
                                if index==0 and col==7:formula=f"=C{row}+D{row}"
                                if index==0 and col==8:formula=f"=H{row}/B{row}"
                                if index==2 and col==3:formula=f"=C{row}*16"
                                if index==2 and col==5:formula=f"=E{row}/D{row}"
                            if page==32:
                                if index<2 and col==6:formula=f"=D{row}/56"
                                if index<2 and col==7:formula=f"=F{row}/56"
                                if index<2 and col==8:formula=f"=D{row}-C{row}+E{row}-F{row}"
                                if index==2 and col==5:formula=f"=E{row}/B{row}"
                            if page==33:
                                if index==0 and col==3:formula=f"=C{row}/B{row}"
                                if index==0 and col==7:formula=f"=G{row}-F{row}"
                                if index==2 and j==14 and col>0:
                                    c=chr(65+col);formula=f"=SUM({c}{row-14}:{c}{row-1})"
                            if page==34:
                                if index==0 and col==8:formula=f"=G{row}/H{row}"
                                if index==2 and col==5:formula=f"=E{row}-D{row}"
                            if page==35:
                                if index==0 and col==7:formula=f"=E{row}/56"
                                if index==0 and col==8:formula=f"=G{row}/56"
                                if index==1 and col==6:formula=f"=E{row}-F{row}"
                                if index==2 and col==5:formula=f"=E{row}/B{row}"
                            if page==36:
                                if index==1 and j==12 and col>0:
                                    c=chr(65+col);formula=f"=SUM({c}{row-12}:{c}{row-1})"
                                if index==2 and col==4:formula=f"=B{row}-D{row}"
                            if page==37:
                                if index==0 and col==8:formula=f"=(E{row}+F{row})/B{row}"
                                if index==1 and col==8:formula=f"=C{row}/B{row}"
                            if page==38:
                                if index==0 and col==6:formula=f"=D{row}/56"
                                if index==0 and col==7:formula=f"=F{row}/56"
                                if index==0 and col==8:formula=f"=D{row}-C{row}+E{row}-F{row}"
                                if index==1 and col==6:formula=f"=E{row}-F{row}"
                                if index==2 and col==5:formula=f"=E{row}/B{row}"
                            if page==39:
                                if index==0 and col==3:formula=f"=C{row}/B{row}"
                                if index==1 and col==4:formula=f"=B{row}-D{row}"
                                if index==1 and col==7:formula=f"=B{row}-F{row}-G{row}"
                                if index==1 and col==8:formula=f"=H{row}/B{row}"
                            if page==124:
                                if index==0 and col==5:formula=f"=D{row}-E{row}"
                                if index==1 and col==1:formula=f"=SUM(C{row}:H{row})"
                            if page in (125,126) and index==0:
                                if col==1:formula=f"=C{row}+G{row}"
                                if col==5:formula=f"=C{row}-E{row}"
                            if page==125:
                                if index==1 and col==1:formula=f"=SUM(C{row}:H{row})"
                                if index==2 and col==3:formula=f"=B{row}-C{row}"
                            if page==126 and index==1 and col==1:formula=f"=SUM(D{row}:G{row})"
                            if page==121:
                                if index==0 and col==3:formula=f"=B{row}-C{row}"
                                if index==0 and col==4:formula=f"=C{row}/B{row}"
                                if index==1 and col==4:formula=f"=C{row}-D{row}"
                                if index==1 and col==5:formula=f"=D{row}/C{row}"
                                if index==2 and col==3:formula=f"=B{row}-C{row}"
                            if page==122 and col==4:formula=f"=D{row}-C{row}"
                            if page==118 and index==1 and col==4:formula=f"=D{row}/C{row}"
                            if page==119 and index==0 and col==5:formula=f"=E{row}/D{row}"
                            if page==119 and index==1 and col==3:formula=f"=C{row}/B{row}"
                            if page==120 and index==0 and col==4:formula=f"=C{row}-D{row}"
                            if page==120 and index==1 and col==4:formula=f"=C{row}-D{row}"
                            if page==115 and index==0:
                                if col==3:formula=f"=B{row}-C{row}"
                                if col==4:formula=f"=C{row}/B{row}"
                            if page==116 and index==1:
                                if col==3:formula=f"=C{row}/B{row}"
                            if page==117 and index==0:
                                if col==1:formula=f"=SUM(C{row}:G{row})"
                                if col==7:formula=f"=G{row}/B{row}"
                            if page==112 and index==0:
                                if col==1:formula=f"=SUM(C{row}:E{row})"
                                if col==5:formula=f"=C{row}/B{row}"
                            if page==113 and index==0:
                                if col==3:formula=f"=B{row}-C{row}"
                                if col==7:formula=f"=G{row}/F{row}"
                            if page==114:
                                if index==0 and col==3:formula=f"=B{row}-C{row}"
                                if index==0 and col==5:formula=f"=D{row}-E{row}"
                                if index==0 and col==6:formula=f"=E{row}/D{row}"
                                if index==1 and col==1:formula=f"=SUM(C{row}:E{row})"
                            if page==109:
                                if index==0 and col==1:formula=f"=SUM(C{row}:H{row})"
                                if index==0 and j==4 and col>1:
                                    c=chr(65+col);formula=f"=SUM({c}{row-4}:{c}{row-1})"
                                if index==2 and col==2:formula=f"=D{row}+E{row}"
                            if page==110:
                                if index==2 and col==2:formula=f"=SUM(F{row}:H{row})"
                                if index==3 and col==5:formula=f"=C{row}-E{row}"
                            if page==111:
                                if index==1 and col==3:formula=f"=B{row}-C{row}-E{row}"
                                if index==1 and col==6:formula=f"=B{row}-F{row}-H{row}"
                                if index==2 and col==3:formula=f"=B{row}-C{row}"
                                if index==2 and col==7:formula=f"=C{row}/B{row}"
                                if index==2 and col==8:formula=f"=F{row}/E{row}"
                            if page==106 and index==0 and col==1:formula=f"=SUM(C{row}:F{row})"
                            if page==107 and index==2 and col==6:formula=f"=B{row}-F{row}"
                            if page==108:
                                if index==0 and col==3:formula=f"=B{row}-C{row}"
                                if index==0 and col==7:formula=f"=C{row}/B{row}"
                                if index==2 and col==3:formula=f"=B{row}-C{row}"
                                if index==2 and col==4:formula=f"=C{row}/B{row}"
                                if index==3 and col==5:formula=f"=D{row}-E{row}"
                            if page==103 and index==0 and col==1:formula=f"=SUM(C{row}:F{row})"
                            if page==105:
                                if index==1 and col==3:formula=f"=B{row}-C{row}"
                                if index==1 and col==4:formula=f"=C{row}/B{row}"
                                if index==2 and col==3:formula=f"=B{row}-C{row}"
                                if index==2 and col==8:formula=f"=C{row}/B{row}"
                                if index==3 and col==2:formula=f"=B{row}-D{row}"
                                if index==3 and col==4:formula=f"=D{row}/B{row}"
                            if page==100:
                                if index==0 and col==1:formula=f"=SUM(C{row}:G{row})"
                                if index==2 and col==3:formula=f"=B{row}-C{row}"
                                if index==2 and col==4:formula=f"=C{row}*34"
                                if index==3 and col==4:formula=f"=D{row}-C{row}"
                            if page==101:
                                if index==1 and col==5:formula=f"=C{row}-E{row}"
                                if index==2 and col==2:formula=f"=B{row}/SUM($B${first+1}:$B${first+len(part['rows'])})"
                                if index==2 and col==5:formula=f"=B{row}-D{row}"
                            if page==102:
                                if index in (0,2) and col==3:formula=f"=C{row}/B{row}"
                                if index==1 and col==6:formula=f"=D{row}-E{row}"
                                if index==2 and col==7:formula=f"=B{row}-C{row}"
                                if index==3 and col==3:formula=f"=B{row}-C{row}"
                                if index==3 and col==5:formula=f"=G{row}+H{row}"
                            if page==97:
                                if index==0 and col==3:formula=f"=B{row}-C{row}"
                                if index==0 and col==4:formula=f"=C{row}*34"
                                if index==1 and col==6:formula=f"=E{row}-F{row}"
                                if index==2 and col==3:formula=f"=B{row}-C{row}-E{row}"
                                if index==2 and col==6:formula=f"=F{row}*34"
                            if page==98 and index==1 and col==2:formula=f"=B{row}-D{row}"
                            if page==99:
                                if index in (0,3) and col==3:formula=f"=C{row}/B{row}"
                                if index==1 and col==6:formula=f"=E{row}-F{row}"
                            if page==94:
                                if index==0 and col==4:formula=f"=C{row}-D{row}"
                                if index==0 and col==8:formula=f"=D{row}+SUM(F{row}:H{row})"
                                if index in (1,2) and col==3:formula=f"=B{row}-C{row}"
                                if index==1 and col==7:formula=f"=C{row}+I{row}"
                                if index==1 and col==8:formula=f"=SUM(E{row}:G{row})"
                                if index==3 and col==4:formula=f"=D{row}-C{row}"
                            if page==95:
                                if index==1 and col==4:formula=f"=C{row}-D{row}"
                                if index==1 and col==7:formula=f"=C{row}-G{row}"
                                if index in (2,3) and col==4:formula=f"=C{row}-D{row}"
                                if index==2 and col==7:formula=f"=B{row}-G{row}"
                                if index==2 and col==8:formula=f"=G{row}/B{row}"
                                if index==3 and col==8:formula=f"=D{row}/C{row}"
                            if page==96:
                                if index==0 and col==1:formula=f"=SUM(C{row}:G{row})"
                                if index==0 and col==7:formula=f"=C{row}/B{row}"
                                if index==0 and col==8:formula=f"=(C{row}+D{row})/B{row}"
                                if index==1 and col==6:formula=f"=ROUND(E{row}-$E${first+2},5)"
                                if index==3 and col==8:formula=f"=E{row}/C{row}"
                                if index==4 and col==5:formula=f"=D{row}-E{row}"
                                if index==4 and col==7:formula=f"=C{row}-D{row}-G{row}"
                            if page==91:
                                if index in (0,1,2) and col==3:formula=f"=C{row}/B{row}"
                                if index==0 and col==4:formula=f"=B{row}-C{row}-F{row}"
                                if index==3 and col==3:formula=f"=C{row}-B{row}"
                                if index==3 and col==8:formula=f"=21-G{row}-H{row}"
                            if page==92:
                                if index in (0,1) and col==3:formula=f"=B{row}-C{row}-E{row}"
                                if index in (0,1) and col==8:formula=f"=C{row}/B{row}"
                                if index==3 and col==4:formula=f"=C{row}-D{row}"
                            if page==93 and index==3 and col==8:
                                obtain=6+j
                                formula=f"=D{obtain}/C{obtain}"
                            if page==88:
                                if index==0 and col==3:formula=f"=C{row}/B{row}"
                                if index==0 and col==4:formula=f"=B{row}-C{row}-F{row}"
                                if index in (1,2) and col==7:formula=f"=B{row}-G{row}"
                                if index in (1,2) and col==8:formula=f"=G{row}/B{row}"
                                if index==3 and col==3:formula=f"=C{row}-B{row}"
                                if index==3 and col==8:formula=f"=21-G{row}-H{row}"
                            if page==89:
                                if index==0 and col==7:formula=f"=B{row}-G{row}"
                                if index==0 and col==8:formula=f"=G{row}/B{row}"
                                if index==1 and col==6:formula=f"=C{row}-F{row}"
                            if page==90:
                                if index==4 and col==3:formula=f"=C{row}/B{row}"
                                if index==0 and col==6:formula=f"=C{row}-D{row}"
                                if index==2 and col==8:formula=f"=E{row}/E${first+1}"
                                if index==3 and col==4:formula=f"=D{row}-C{row}"
                                if index==3 and col in (5,6):formula=f"={chr(67+col-5)}{row}/B{row}"
                                if index==3 and col in (7,8):formula=f"=B{row}-{chr(67+col-7)}{row}"
                            if page==85:
                                if index in (0,1) and col==3:formula=f"=C{row}/B{row}"
                                if index in (0,1) and col==5:formula=f"=B{row}-C{row}-E{row}-G{row}"
                                if index==3 and col==3:formula=f"=C{row}-B{row}"
                                if index==3 and col==8:formula=f"=21-G{row}-H{row}"
                            if page==86:
                                if index==1 and col==4:formula=f"=B{row}-C{row}-D{row}"
                                if index==2 and col==7:formula=f"=F{row}-G{row}"
                            if page==87:
                                if index==1 and col==4:formula=f"=B{row}-C{row}-D{row}-F{row}-G{row}"
                                if index==1 and col==8:formula=f"=E{row}/B{row}"
                                if index==2 and col==8:formula=f"=D{row-j%4+1}-D{row}"
                            if page==82:
                                if index in (0,1) and col==3:formula=f"=C{row}/B{row}"
                                if index==0 and col==4:formula=f"=B{row}-C{row}"
                                if index==1 and col==5:formula=f"=E{row}/42"
                                if index==3 and col==3:formula=f"=C{row}-B{row}"
                            if page==83:
                                if index==0 and col==5:formula=f"=E{row}-D{row}"
                                if index==0 and col>=6:formula=f"={chr(69-(col-6))}{row}/B{row}"
                                if index==2 and col==4:formula=f"=B{row}-C{row}-D{row}"
                            if page==84:
                                if index==0 and col==3:formula=f"=C{row}-B{row}"
                                if index==0 and col==6:formula=f"=F{row}-E{row}"
                                if index==1 and col==6:formula=f"=E{row}-F{row}"
                                if index==2 and col==3:formula=f"=C{row}/B{row}"
                                if index==3 and col==7:formula=f"=C{row}-E{row}"
                            if page==79:
                                if index==0 and col==3:formula=f"=C{row}-B{row}"
                                if index==0 and col==4:formula=f"=D{row}/48"
                                if index in (1,3) and col==3:formula=f"=C{row}/B{row}"
                                if index==1 and col==4:formula=f"=C{row}-F{row}"
                                if index==3 and col==4:formula=f"=B{row}-C{row}"
                            if page==80:
                                if index==0 and col==8:formula=f"=F{row}/B{row}"
                                if index==1 and col==4:formula=f"=B{row}-C{row}-D{row}"
                                if index==4 and col==1:formula=f"=SUM(C{row}:F{row})"
                            if page==81 and index==1 and col==3:formula=f"=C{row}/B{row}"
                            if page==81 and index==2:
                                if col==4:formula=f"=D{row}-C{row}"
                                if col==7:formula=f"=G{row}-F{row}"
                            if page==76:
                                if index==0 and col==4:formula=f"=D{row}-C{row}"
                                if index==0 and col==7:formula=f"=F{row}-G{row}"
                                if index==2 and col==3:formula=f"=B{row}-C{row}"
                                if index==2 and col==8:formula=f"=G{row}-H{row}"
                                if index==3 and col==3:formula=f"=B{row}-C{row}"
                            if page==77:
                                if index==0 and col==3:formula=f"=C{row}/B{row}"
                                if index==0 and col==5:formula=f"=B{row}-C{row}"
                                if index==1 and col==6:formula=f"=SUM(B{row}:F{row})"
                                if index==1 and col==8:formula=f"=G{row}+H{row}"
                                if index==2 and col==4:formula=f"=B{row}-C{row}-D{row}"
                            if page==78:
                                if index==1 and col==4:formula=f"=D{row}-B{row}"
                                if index==2 and col==3:formula=f"=C{row}/B{row}"
                            if page==73:
                                if index==0 and col==7:formula=f"=F{row}-G{row}"
                                if index==2 and col==6:formula=f"=SUM(C{row}:E{row})"
                                if index==3 and col==5:formula=f"=C{row}-D{row}"
                            if page==74:
                                if index==0 and col==3:formula=f"=C{row}/B{row}"
                                if index==0 and col==5:formula=f"=C{row}-E{row}"
                                if index in (1,2) and col==4:formula=f"=C{row}-D{row}"
                                if index in (1,2) and col==5:formula=f"=B{row}-C{row}"
                                if index in (1,2) and col==7:formula=f"=G{row}/B{row}"
                                if index==3 and col==4:formula=f"=B{row}-C{row}-D{row}"
                            if page==75:
                                if index==0 and col==4:formula=f"=B{row}+C{row}+D{row}"
                                if index==1 and col==3:formula=f"=C{row}/B{row}"
                                if index==2 and col==7:formula=f"=C{row}-E{row}"
                            if page==70:
                                if index==0 and col==3:formula=f"=C{row}/B{row}"
                                if index==0 and col==5:formula=f"=C{row}-E{row}"
                                if index>0 and col==4:formula=f"=C{row}-D{row}"
                                if index>0 and col==5:formula=f"=B{row}-C{row}"
                                if index>0 and col==7:formula=f"=G{row}/B{row}"
                            if page==71:
                                if index==0 and col==6:formula=f"=C{row}-F{row}"
                                if index==0 and col==8:formula=f"=E{row}-H{row}"
                                if index==1 and col==4:formula=f"=B{row}-C{row}-D{row}"
                                if index==4 and col==3:formula=f"=B{row}-C{row}"
                            if page==72:
                                if index in (0,2) and col==4:formula=f"=B{row}-C{row}"
                                if index==1 and col==4:formula=f"=B{row}-C{row}-D{row}"
                                if index==1 and col==7:formula=f"=G{row}/B{row}"
                                if index==4 and col==7:formula=f"=C{row}-E{row}"
                            if page==67:
                                if index==0 and col==4:formula=f"=D{row}/B{row}"
                                if index==0 and col==6:formula=f"=D{row}-F{row}"
                                if index>0 and col==4:formula=f"=C{row}-D{row}"
                                if index>0 and col==5:formula=f"=B{row}-C{row}"
                                if index>0 and col==7:formula=f"=G{row}/B{row}"
                            if page==68:
                                if index in (0,4) and col==6:formula=f"=C{row}-F{row}"
                                if index==1 and col==4:formula=f"=B{row}-C{row}-D{row}"
                                if index==4 and col==8:formula=f"=B{row}-F{row}-H{row}"
                            if page==69:
                                if index==0 and col==5:formula=f"=B{row}-C{row}"
                                if index==1 and col==4:formula=f"=B{row}-C{row}-D{row}"
                                if index==1 and col==7:formula=f"=G{row}/B{row}"
                                if index==2 and col==3:formula=f"=B{row}-C{row}"
                                if index==2 and col==8:formula=f"=C{row}/B{row}"
                                if index==3 and col==7:formula=f"=C{row}-E{row}"
                            if page==64:
                                if index==0 and col==4:formula=f"=D{row}/B{row}"
                                if index>0 and col==4:formula=f"=C{row}-D{row}"
                                if index>0 and col==5:formula=f"=B{row}-C{row}"
                                if index>0 and col==7:formula=f"=G{row}/B{row}"
                            if page==65:
                                if index==0 and col==6:formula=f"=D{row}-F{row}"
                                if index==1 and col==4:formula=f"=B{row}-C{row}-D{row}"
                                if index==4 and col==5:formula=f"=C{row}-D{row}"
                            if page==66:
                                if index<2 and col==8:formula=f"=B{row}-F{row}-H{row}"
                                if index==2 and col==7:formula=f"=C{row}-E{row}"
                            if page==61:
                                if index==0 and col==4:formula=f"=D{row}/B{row}"
                                if index==1 and col==6:formula=f"=C{row}-F{row}"
                            if (page==61 and index==2) or (page==62 and index==0):
                                if col==4:formula=f"=B{row}-C{row}-D{row}"
                                if col==6:formula=f"=F{row}/B{row}"
                            if page==62 and index==1 and col==4:formula=f"=B{row}-C{row}-D{row}"
                            if page==63:
                                if index==0 and col==6:formula=f"=SUM(D{row}:F{row})"
                                if index==1 and col==5:formula=f"=D{row}+E{row}"
                                if index==1 and col==6:formula=f"=F{row}/B{row}"
                                if index==2 and col==7:formula=f"=C{row}-E{row}"
                            if page==58:
                                if col==5:formula=f"=C{row}-D{row}-E{row}"
                                if col==6:formula=f"=B{row}-C{row}"
                                if col==8:formula=f"=H{row}/B{row}"
                            if page==59 and index==1 and col==3:formula=f"=C{row}/B{row}"
                            if page==59 and index==2 and col==4:formula=f"=C{row}-D{row}"
                            if page==60 and index==0 and col==4:formula=f"=B{row}-C{row}"
                            if page==60 and index==1 and col==6:formula=f"=C{row}-D{row}"
                            if page==60 and index==2 and col==8:formula=f"=G{row}-H{row}"
                            if page==55:
                                if col==5:formula=f"=D{row}-E{row}"
                                if col==6:formula=f"=B{row}-D{row}"
                                if col==7:formula=f"=E{row}/B{row}"
                            if page==56 and index==1 and col==3:formula=f"=C{row}/B{row}"
                            if page==56 and index==2 and col==6:formula=f"=D{row}-E{row}"
                            if page==57 and index==0 and col==6:formula=f"=C{row}-F{row}"
                            if page==57 and index==1:
                                if col==3:formula=f"=B{row}-C{row}"
                                if col==7:formula=f"=G{row}-F{row}"
                            if page==52:
                                if col==5:formula=f"=D{row}-E{row}"
                                if col==6:formula=f"=B{row}-D{row}"
                                if col==7:formula=f"=E{row}/B{row}"
                            if page==53 and index==0 and col==3:formula=f"=C{row}/B{row}"
                            if page==53 and index==2 and col==6:formula=f"=D{row}-E{row}"
                            if page==54 and index==0 and col==5:formula=f"=C{row}-D{row}-E{row}"
                            if page==54 and index==2:
                                if j==10 and col>0:
                                    c=chr(65+col);formula=f"=SUM({c}{row-10}:{c}{row-1})"
                                elif col==7:formula=f"=B{row}-F{row}-G{row}"
                            if page==49 and index==0 and col==4:formula=f"=D{row}/(6*B{row})"
                            if page==49 and index==2 and col==4:formula=f"=1-D{row}/C{row}"
                            if page==50 and index<2 and col==3:formula=f"=B{row}-C{row}"
                            if page==51 and index==0 and col==2:formula=f"=B{row}/6"
                            if page==51 and index==2:
                                if j==12 and col>0:
                                    c=chr(65+col);formula=f"=SUM({c}{row-12}:{c}{row-1})"
                                elif col==7:formula=f"=B{row}-F{row}-G{row}"
                            if page==46 and index==0:
                                if col==5:formula=f"=E{row}/C{row}"
                                if col==6:formula=f"=E{row}/(4*B{row})"
                            if page==46 and index==2 and col==3:formula=f"=C{row}/4"
                            if page==47 and index==2 and col==3:formula=f"=B{row}-C{row}"
                            if page==43 and index==0 and col==4:formula=f"=B{row}-C{row}-D{row}"
                            if page==45 and index==0:
                                if j==8 and col>0:
                                    c=chr(65+col);formula=f"=SUM({c}{row-8}:{c}{row-1})"
                                elif col==5:formula=f"=SUM(C{row}:E{row})"
                                elif col==8:formula=f"=B{row}-G{row}-H{row}"
                            if page==40:
                                if index==0 and col==2:formula=f"=B{row}-E{row}"
                                if index==0 and col==7:formula=f"=F{row}-G{row}"
                            if page==41:
                                if index==0 and col==5:formula=f"=B{row}-E{row}"
                                if index==1 and col==3:formula=f"=C{row}/B{row}"
                                if index==2 and col==4:formula=f"=B{row}-D{row}"
                                if index==2 and col==7:formula=f"=B{row}-F{row}-G{row}"
                                if index==2 and col==8:formula=f"=H{row}/B{row}"
                            if page==42:
                                if index==1 and j<9 and col==7:formula=f"=B{row}-C{row}"
                                if index==1 and j==9 and col>0:
                                    c=chr(65+col);formula=f"=SUM({c}{row-9}:{c}{row-1})"
                                if index==2 and col==5:formula=f"=C{row}/B{row}"
                            if page==10:
                                if index<2 and col==5:formula=f"=C{row}+D{row}"
                                if index==2 and j==2 and 1<=col<=5:
                                    c=chr(65+col);formula=f"=SUM({c}{row-2}:{c}{row-1})"
                                if col==6:formula=f"={'F' if index<2 else 'C'}{row}/B{row}"
                            if formula:tab.write_formula(rr,col,formula,st,v)
                            else:tab.write_number(rr,col,v,st)
                        rr+=1
                    if page==21 and index==2:tab.set_h_pagebreaks([rr+2])
                    if len(spec["sections"])==1:tab.autofilter(first-1,0,rr-1,width-1)
                    tab.merge_range(rr,0,rr,width-1,part["note"],lead);tab.set_row(rr,33);rr+=1
                    tab.set_row(rr,8);rr+=1
                tab.print_area(0,0,rr-2,width-1)
        home.activate()


if __name__ == "__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out",type=Path,required=True)
    parser.add_argument("--results",type=Path,help="Optional linked result tables (JSON)")
    args=parser.parse_args()
    results=json.loads(args.results.read_text(encoding="utf-8")) if args.results else None
    build(BASE / args.out, results)
    print(args.out.name)
