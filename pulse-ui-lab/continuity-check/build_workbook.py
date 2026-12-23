import sys
sys.path.insert(0,r"C:\Users\chesand\AppData\Local\pip\Cache\http-v2\c\4\5\4\d\c454d6bb50ffb3158e25a72cd69db6ae0ac81050b5a937ebb4814127.body")
import xlsxwriter
from pathlib import Path
out=Path("Pulse_第53版跨进程进度表.xlsx")
wb=xlsxwriter.Workbook(out)
navy="#173B55";teal="#087468";line="#D7E3E8";stripe="#F5F8FA"
title=wb.add_format({"bold":True,"font_size":18,"font_color":"#FFFFFF","bg_color":navy})
head=wb.add_format({"bold":True,"font_color":"#FFFFFF","bg_color":navy,"border":1,"border_color":line,"text_wrap":True})
cell=wb.add_format({"border":1,"border_color":line,"valign":"top","text_wrap":True})
alt=wb.add_format({"border":1,"border_color":line,"bg_color":stripe,"valign":"top","text_wrap":True})
good=wb.add_format({"bold":True,"font_color":teal,"border":1,"border_color":line})
ws=wb.add_worksheet("00 总览");ws.set_column("A:A",28);ws.set_column("B:B",22);ws.set_column("C:C",52)
ws.merge_range("A1:C1","Pulse 53 · 跨进程时序与接管恢复",title)
ws.write_row("A3",["指标","结果","说明"],head)
summary=[["独立进程场景",224,"4 个种子 × 56 个场景"],["服务进程",17,"包含重启和重新注册"],["ordered 核验",112,"要求 streamId、sequence、challenge"],["兼容核验",112,"旧适配器路径，不能提供重启顺序保证"],["重启相关",16,"服务重启或采用选择重启"],["中断相关",24,"断开、停止或来源撤销"],["旧回执异常",48,"缓存、重复、乱序、旧 challenge、缺证据"],["mismatches",0,"全部结果与预期一致"]]
for r,row in enumerate(summary,3):ws.write_row(r,0,row,good if row[0]=="mismatches" else (cell if r%2 else alt))
ws.freeze_panes(3,0)
w=wb.add_worksheet("53 跨进程核验");w.set_column("A:A",18);w.set_column("B:B",14);w.set_column("C:D",16);w.set_column("E:E",46)
w.merge_range("A1:E1","代表场景与处理边界",title);w.write_row("A3",["场景","路径","预期","观察","解释"],head)
rows=[["normal","ordered","applied","applied","正常三次读回与回执相符"],["reboot","ordered","restart","restart","服务重启后旧选择失效"],["reboot","legacy","applied","applied","兼容路径没有重启序列保证"],["cached","ordered","readId","readId","缓存快照不能代替新读回"],["duplicate","ordered","order","order","重复序号拒绝"],["outOfOrder","ordered","order","order","乱序响应拒绝"],["oldProof","ordered","journalId","journalId","旧 challenge 回执拒绝"],["staleSample","ordered","early","early","早于请求的采样拒绝"],["lost","ordered","unavailable","unavailable","服务断开不发布结果"],["detach","ordered","stopped","stopped","来源撤销停止核验"],["selectRestart","ordered","expired","expired","重启后采用选择失效"],["contended","ordered","owner","owner","持有代次变化拒绝旧证据"]]
for r,row in enumerate(rows,3):w.write_row(r,0,row,cell if r%2 else alt);w.write(r,2,row[2],good);w.write(r,3,row[3],good)
w.freeze_panes(3,0);w.autofilter(2,0,2+len(rows),4)
c=wb.add_worksheet("能力状态");c.set_column("A:A",10);c.set_column("B:B",32);c.set_column("C:C",15);c.set_column("D:D",64)
c.merge_range("A1:D1","18 项能力的第53版状态",title);c.write_row("A3",["编号","能力","状态","第53版关注点"],head)
caps=[["B03","统一时间轴与来源","部分实现","新增 224 条独立进程复核；真实设备时钟仍待验"],["B08","交互执行与验证","部分实现","ordered 路径拒绝旧回执；业务流水仍需真实适配器"],["B18","专项压力与回归测试","已接入","30 项单元测试和 224 条独立进程场景"],["B05","多模态关联与复核","部分实现","受信来源才能处理同形替换"],["B07","状态、取消与恢复","部分实现","来源撤销、停止和重启均 fail closed"],["B10","图像、视频与视觉跟踪","部分实现","纯视觉仍不能证明身份"],["B11","听觉、语音和对话","部分实现","同向干扰和重叠发言仍有边界"],["B09","文字与结构化通道","已接入","只在可靠目标键存在时使用"]]
for r,row in enumerate(caps,3):c.write_row(r,0,row,cell if r%2 else alt);c.write(r,2,row[2],good)
c.freeze_panes(3,0)
u=wb.add_worksheet("09 更新记录");u.set_column("A:A",14);u.set_column("B:B",60);u.set_column("C:C",70)
u.merge_range("A1:C1","版本更新记录",title);u.write_row("A3",["日期","版本","变化"],head);u.write_row("A4",["2026-12-24","53","独立进程顺序核验、重启、旧回执、缓存和来源断开；224 条记录无偏差"],cell);u.write_row("A5",["2026-12-23","52","同窗记录、视觉替换、双麦前向和叠声研究"],alt);u.freeze_panes(3,0)
wb.close();print(out.resolve(),out.stat().st_size)
