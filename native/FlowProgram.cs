using System;
using System.Collections.Generic;
using System.Drawing;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;
using Map = System.Collections.Generic.Dictionary<string,object>;

sealed partial class Surface {
    internal void ProgramInput(ProgramMachine.Input input,IntPtr expected,Func<bool> live,Action mark){
        if(ProgramPairs.Contains(input.Gesture)){SendPair(input,expected,live,mark);return;}
        if(input.Gesture=="move"){
            IntPtr pos,result;var child=HitClient(input.Image,input.Box,out pos);int owner;
            var thread=GetWindowThreadProcessId(child,out owner);
            if(thread==0||owner!=pid||child!=expected||!SameInput(child,thread,"tap",false)||!live())throw new OperationCanceledException();
            mark();
            if(CanvasMessage(child,0x200,IntPtr.Zero,pos,0x22,140,out result)==IntPtr.Zero)throw new OperationCanceledException();
            return;
        }
        CanvasDrag drag=null;
        if(input.Gesture=="drag"){
            var dest=new CanvasPatch(input.Image,"destination",input.End,input.End);Rectangle end;
            if(dest.Find(input.Image,live,out end)!="candidate"||end!=input.End)throw new ProgramMachine.Fault("destination");
            drag=new CanvasDrag(dest,end,input.Box);
        }
        Action hold=null;
        if(input.Hold!=0){
            int owner;int thread=GetWindowThreadProcessId(expected,out owner);
            if(owner!=pid||thread==0||input.WhileHeld==null)throw new OperationCanceledException();
            hold=()=>input.WhileHeld(()=>live()&&SameInput(expected,thread,input.Gesture,true));
        }
        SignalInput(input.Image,input.Box,expected,input.Gesture,drag,null,live,mark,hold,input.Hold);
    }
}

sealed partial class FlowDesk {

    static int ExpiredPart(ProgramSeries run){return Array.FindIndex(run.Parts,p=>p.Seed.Age>=60000);}
    string TimeShort(ProgramSeries batch,SharedScene scope){
        long remaining=scope.Until-clock.ElapsedMilliseconds,required=batch.Millis+500L*batch.Parts.Length;
        return remaining<=0?"共享已结束，请重新共享。":"整组含预留需要 "+((required+999)/1000)+" 秒，共享剩 "+(remaining/1000)+" 秒。请缩短计划或续时。";
    }
    bool ProgramDialog(ProgramJob job,SharedScene scope){
        var batch=job.Run;int rev=job.Revision;var area=Screen.FromControl(this).WorkingArea;
        int w=Math.Min(1080,area.Width-54),h=Math.Min(820,area.Height-70);
        if(w<640||h<485)throw new ProgramMachine.Fault("small-screen");
        int bottom=h-60,right=Math.Min(380,w*2/5);var seen=new bool[batch.Parts.Length];
        using(var dialog=new SceneDialog{Text="本次程序 · "+job.RouteLabel,Font=Font,StartPosition=FormStartPosition.CenterParent,ClientSize=new Size(w,h),
            MinimizeBox=false,MaximizeBox=false,FormBorderStyle=FormBorderStyle.FixedDialog})
        using(var tick=new Timer{Interval=250}){
            string nl=Environment.NewLine;
            var limit=new Label{UseMnemonic=false,ForeColor=batch.Limit==0?green:Color.Maroon,Text=
                "按顺序切到前台："+job.RouteLabel+" · "+(batch.Limit==0?"只观察，不输入":"最多 "+batch.Limit+" 次输入")+" · 程序合计 "+(batch.Millis/1000.0)+" 秒。Esc 结束共享，已发动作不能撤销。"};
            limit.SetBounds(16,10,w-32,47);
            var steps=new ComboBox{DropDownStyle=ComboBoxStyle.DropDownList,AccessibleName="查看各段执行范围",DropDownWidth=w-42};
            for(int i=0;i<batch.Parts.Length;i++)steps.Items.Add("第 "+(i+1)+" 段 · "+job.Windows[i].Slot+" · "+job.Windows[i].App.SafeCaption);
            steps.SetBounds(16,60,w-right-42,35);
            var zoom=new ComboBox{DropDownStyle=ComboBoxStyle.DropDownList,AccessibleName="局部放大"};
            zoom.SetBounds(w-right-14,60,right,35);
            var time=new Label{UseMnemonic=false,ForeColor=ink};time.SetBounds(16,103,w-32,52);
            var photo=new PictureBox{SizeMode=PictureBoxSizeMode.Zoom,BackColor=Color.FromArgb(22,28,36)};
            photo.SetBounds(14,156,w-right-38,bottom-168);
            var summary=new TextBox{ReadOnly=true,Multiline=true,ScrollBars=ScrollBars.Vertical,BackColor=Color.White};
            summary.SetBounds(w-right-13,156,right,bottom-168);
            var no=new Button{DialogResult=DialogResult.Cancel,Text="返回"};no.SetBounds(14,bottom,108,43);
            var next=new Button{Text="核对下一段"};next.SetBounds(139,bottom,146,43);
            var yes=new Button{DialogResult=DialogResult.OK,Text=batch.Parts.Any(m=>m.Decibels!=0)?"下一步：核对声音":batch.Limit==0?"允许前台观察":"允许本组 · 最多 "+batch.Limit+" 次",BackColor=green,ForeColor=Color.White,FlatStyle=FlatStyle.Flat};
            yes.SetBounds(w-284,bottom,268,43);dialog.Controls.AddRange(new Control[]{limit,steps,zoom,time,photo,summary,no,next,yes});
            dialog.CancelButton=no;dialog.ActiveControl=no;detail=dialog;
            Action update=()=>{
                int left=(int)Math.Min(60000-batch.Parts.Max(m=>m.Seed.Age),scope.Until-clock.ElapsedMilliseconds-batch.Millis-500*batch.Parts.Length);
                int stale=ExpiredPart(batch);int missing=Array.IndexOf(seen,false);
                yes.Enabled=Current(rev)&&left>0&&missing<0;next.Enabled=left>0&&missing>=0;
                time.Text=left<=0?(stale<0?TimeShort(batch,scope):"第 "+(stale+1)+" 段标定已过期。请返回，让模型取新图并重新核对。"):
                    "提交还剩 "+((left+999)/1000)+" 秒 · 已查看 "+seen.Count(b=>b)+" / "+seen.Length+" 段。"+(missing>=0?"请查看第 "+(missing+1)+" 段。":"请核对窗口及下列范围。")+" 达到结束条件才进入下段。";
            };
            string[] regions=new string[0];
            zoom.SelectedIndexChanged+=(s,e)=>{
                if(zoom.SelectedIndex<0||steps.SelectedIndex<0)return;
                var m=batch.Parts[steps.SelectedIndex];var bitmap=m.Seed.Image();var original=photo.Image;
                if(zoom.SelectedIndex==0){
                    using(var g=Graphics.FromImage(bitmap))using(var pen=new Pen(Color.Cyan,3))using(var font=new Font(Font.FontFamily,11,FontStyle.Bold)){
                        foreach(var z in m.Zones.OrderBy(k=>m.Targets.Contains(k.Key)?1:0)){
                            bool target=m.Targets.Contains(z.Key);var box=z.Value;
                            bool anchor=z.Key==m.Anchor;
                            pen.Color=target?Color.Lime:anchor?Color.Yellow:Color.Cyan;
                            pen.DashStyle=anchor?System.Drawing.Drawing2D.DashStyle.Dash:System.Drawing.Drawing2D.DashStyle.Solid;
                            g.DrawRectangle(pen,box.X,box.Y,box.Width-1,box.Height-1);
                            string name=(target?"▶ ":anchor?"◇ ":"")+z.Key;var size=g.MeasureString(name,font);
                            float x=Math.Max(0,Math.Min(box.Left,bitmap.Width-size.Width)),y=Math.Max(0,box.Top-size.Height);
                            g.FillRectangle(Brushes.Black,x,y,size.Width,size.Height);g.DrawString(name,font,target?Brushes.Lime:anchor?Brushes.Yellow:Brushes.White,x,y);
                        }
                    }
                }else{
                    Rectangle r=m.Zones[regions[zoom.SelectedIndex-1]];var box=r;box.Inflate(18,18);box.Intersect(new Rectangle(Point.Empty,bitmap.Size));
                    string name=regions[zoom.SelectedIndex-1];
                    using(var g=Graphics.FromImage(bitmap))using(var pen=new Pen(m.Targets.Contains(name)?Color.Lime:m.Anchor==name?Color.Yellow:Color.Cyan,2)){
                        if(m.Anchor==name)pen.DashStyle=System.Drawing.Drawing2D.DashStyle.Dash;
                        g.DrawRectangle(pen,r.X,r.Y,r.Width-1,r.Height-1);
                    }
                    var detailImage=bitmap.Clone(box,bitmap.PixelFormat);bitmap.Dispose();bitmap=detailImage;
                }
                photo.Image=bitmap;if(original!=null)original.Dispose();
            };
            steps.SelectedIndexChanged+=(s,e)=>{
                int i=steps.SelectedIndex;if(i<0)return;var m=batch.Parts[i];var slot=job.Windows[i];
                seen[i]=true;regions=m.Zones.Keys.OrderByDescending(k=>m.Targets.Contains(k)).ToArray();
                zoom.Items.Clear();zoom.Items.Add("整图 · 选择区域放大");foreach(string k in regions)zoom.Items.Add((m.Targets.Contains(k)?"▶ 输入 · ":m.Anchor==k?"◇ 参照 · ":"观察 · ")+k);zoom.SelectedIndex=0;
                var inherited=i==0?job.ResumeKeys:batch.Imported(i);
                string provenance=inherited.Length==0?"继承数值：无":(i==0?"来自原检查点：":"来自第 "+i+" 段 / 窗口 "+job.Windows[i-1].Slot+"：")+String.Join("、",inherited);
                summary.Text=slot.Slot+"："+slot.App.RelationLabel()+nl+"模型说明："+job.Title+nl+nl+
                    provenance+nl+(m.RouteInfo.Length==0?"":"按当前画面选择，每个分支最多一次："+m.RouteInfo+nl)+
                    (job.Cadence==null?"采样间隔至少 "+m.Tick+" 毫秒":job.Cadence)+nl+(m.LinkLabel==null?"":"交接复读："+m.LinkLabel+nl)+m.CaptureLabel+nl+m.StrategyLabel+nl+(m.PairWindow==0?"":"信号对齐："+m.FirstSignal+" / "+m.SecondSignal+" ≤ "+m.PairWindow+" 毫秒"+nl)+"本段上限 "+(m.ApprovedMillis/1000.0)+" 秒"+(m.Limit>0?"（前 "+(m.Millis/1000.0)+" 秒可新发）":"")+" · "+(m.Limit==0?"仅观察":"最多 "+m.Limit+" 次")+nl+
                    (m.Limit>0?(m.RouteInfo.Length>0?"绿框 ▶ 固定区中心":"绿框 ▶ 输入范围（动态位置可能在框内任一点）")+nl+String.Join(nl,m.Rights)+nl+"黄虚框 ◇ 参照："+m.Anchor:"不发送键鼠操作")+nl+nl+
                    (m.EntryLabel==null?"":"开始前等待："+m.EntryLabel+nl)+(m.Veto.Length==0?"":"出现即停："+String.Join("、",m.Veto)+nl)+(m.Guard==null?"":"持续条件："+m.Guard+nl)+(m.FinishLabel==null?"":"结束条件："+m.FinishLabel+nl)+
                    "观察条件 · 青框或重叠区域"+nl+String.Join(nl,m.Sensors.Select(p=>p.Key+"："+p.Value))+nl+nl+
                    "模型收到信号摘要、进度和保存的数值。相邻段可传递指定数值。画面变化不证明业务成功。";
                update();
            };
            next.Click+=(s,e)=>{int i=Array.IndexOf(seen,false);if(i>=0)steps.SelectedIndex=i;};
            tick.Tick+=(s,e)=>update();
            try{steps.SelectedIndex=0;tick.Start();return dialog.ShowDialog(this)==DialogResult.OK&&Current(rev)&&seen.All(x=>x);}
            finally{tick.Stop();if(photo.Image!=null)photo.Image.Dispose();FinishDialog(dialog);}
        }
    }
    string programSpeech,programReview;string programSlot;int programSent,programSeen,programFrames,programCap;
    volatile string stoppedProgram,executingProgram;
    internal void FenceProgram(string id,string lease){
        var s=sharedScene;var current=canvasReview;
        if(current!=null&&(id==null||current==id&&s!=null&&s.Id==lease))stoppedProgram=current;
    }
    void RunProgram(ProgramJob job,Func<bool> active,Action<object> progress){
        var series=job.Run;var slots=job.Windows;
        using(var handle=FlowStore.Lock()){
            if(!active()||FlowStore.Ref(FlowStore.Previous())!=job.Prior)throw new OperationCanceledException();
            var ticket=series.Limit==0?null:FlowStore.BeginCanvas(job.Prior,"program/"+job.Route+"/"+series.Current.Seed.Id,job.Request,"tap",null,0);
            try{
                if(ticket!=null){
                    ticket.Window=slots[0].Slot;ticket.CanvasInput="本地程序 "+job.Route+" · 上限 "+series.Limit+" 次，核对整组，不重发";FlowStore.Finish(ticket,"pending");
                }
                series.Run(active,(i,m)=>{
                    double stageStart=FlashCamera.Clock();
                    var window=slots[i];var app=window.App;
                    if(!active()||WindowTag(app)!=window.Tag)throw new OperationCanceledException();
                    if(i>0){
                        var from=slots[i-1];
                        if(!from.App.ActiveCanvas||WindowTag(from.App)!=from.Tag||!from.App.EnabledNow)throw new ProgramMachine.Fault("handoff-changed");
                    }
                    if(!app.ActiveCanvas){
                        if(i==0||!app.FrontCanvas())throw new ProgramMachine.Fault("focus");
                        int stable=0;for(int j=0;j<60&&active()&&stable<3;j++){
                            stable=app.ActiveCanvas&&app.EnabledNow?stable+1:0;System.Threading.Thread.Sleep(12);
                        }
                        if(stable!=3||!active())throw new ProgramMachine.Fault("focus");
                    }
                    Func<bool> live=()=>active()&&app.ActiveCanvas&&!Surface.SignalStop();
                    if(!live())throw new OperationCanceledException();
                    using(var stream=new ProgramCapture(app,m,live)){
                        var check=stream.Entry();m.CheckImage(check);
                        if(i>0&&m.Limit>0){
                            if(!live()||WindowTag(app)!=window.Tag)throw new ProgramMachine.Fault("focus");
                            System.Threading.Thread.Sleep(32);var next=stream.Entry();m.CheckImage(next);
                            if(!live()||m.Targets.Any(k=>check.Change(next,m.Zones[k])>.02))throw new ProgramMachine.Fault("target-changed");
                            check=next;
                        }
                        if(m.Limit>0&&m.Targets.Any(k=>m.Seed.Change(check,m.Zones[k])>.05))throw new ProgramMachine.Fault("target-changed");
                        if(!live()||WindowTag(app)!=window.Tag)throw new ProgramMachine.Fault("focus");
                        if(m.Limit>0&&check.Age>Math.Min(320,m.Gap))throw new ProgramMachine.Fault("stale");
                        var owners=m.Targets.ToDictionary(t=>t,t=>app.SignalTarget(check,m.Zones[t]));
                        m.Live=live;
                        if(ticket!=null&&i>0){
                            ticket.CanvasInput="程序 "+job.Route+" · 已见反馈 "+series.Seen+" 次，即将进入第 "+(i+1)+" 段";
                            FlowStore.Finish(ticket,"pending");
                        }
                        using(var sound=m.Decibels==0?null:app.OpenSignalSound(m.Decibels,live)){
                            m.stageSetupMs=ProgramMachine.ElapsedMs(FlashCamera.Clock()-stageStart);
                            m.Capture=stream.Read;
                            if(sound!=null){
                                double start=FlashCamera.Clock(),edge=-1;sound.Begin();
                                m.AudioEdge=()=>{
                                    int oldGaps=sound.Gaps;sound.Read(start,live);m.AudioBlocks=sound.Blocks;m.AudioGaps=sound.Gaps;
                                    if(sound.Gaps!=oldGaps)m.BreakTimeline();
                                    if(sound.Edge<=edge)return false;edge=sound.Edge;
                                    m.AudioAt=m.Elapsed-(FlashCamera.Clock()-edge);return m.AudioAt>=0&&m.Elapsed-m.AudioAt<=180;
                                };
                            }
                            m.Deliver=(input,mark)=>{
                                if(!live()||ticket==null||input.To!=null&&owners[input.Zone]!=owners[input.To])throw new OperationCanceledException();
                                var expected=owners[input.Zone];int sequence=series.Sent+1;
                                if(sequence>series.Limit||series.Pending||WindowTag(app)!=window.Tag)throw new ProgramMachine.Fault("duplicate");
                                ticket.Window=window.Slot;ticket.CanvasInput="程序 "+job.Route+" · 第 "+(i+1)+" 段 · 第 "+sequence+" 次输入待核对，已见反馈 "+series.Seen+" 次";
                                FlowStore.Finish(ticket,"pending");
                                if(!live())throw new OperationCanceledException();
                                var now=stream.Review();m.ReviewLive(now,input);
                                if(!live()||app.SignalTarget(now,input.Box)!=expected)throw new ProgramMachine.Fault("target-changed");
                                app.ProgramInput(input,expected,()=>live()&&m.InTime,()=>{
                                    if(sequence!=series.Sent+1||!live()||now.Age>190||WindowTag(app)!=window.Tag)throw new OperationCanceledException();
                                    mark();job.LastInputWindow=window.Slot;
                                });
                                stream.Fence();
                            };
                            m.Run();
                        }
                    }
                },progress);
            }finally{
                if(ticket!=null){
                    if(job.LastInputWindow!=null)ticket.Window=job.LastInputWindow;
                    ticket.CanvasInput="程序 "+job.RouteLabel+" · 停在窗口 "+slots[series.Index].Slot+
                        (job.LastInputWindow==null?" · 没有输入":" · 末次输入窗口 "+job.LastInputWindow)+" · 第 "+(series.Index+1)+" 段 · 尝试 "+series.Sent+" 次，见反馈 "+series.Seen+" 次"+(series.Pending?"，末次待核对":"，请核对实际结果");
                    FlowStore.Finish(ticket,series.Sent==0?"unsent":"dispatched");
                }
            }
        }
    }
    async void ReviewProgram(SharedScene scope,ProgramJob job){
        string request=job.Request,lease=job.Lease,status="cancelled";var batch=job.Run;int rev=job.Revision;
        int escape=Surface.EscapeGeneration;bool entered=false,started=false;
        var monitor=new Timer{Interval=35};
        monitor.Tick+=(s,e)=>{if(canvasReview==request)Surface.SignalStop();};
        Func<bool> live=()=>ValidScene(scope)&&canvasReview==request&&stoppedProgram!=request&&Current(rev)&&escape==Surface.EscapeGeneration;
        try{
            if(!live()||building||busy||detail!=null||HasWords)return;
            if(ExpiredPart(batch)>=0){batch.Current.Reason="stale";return;}
            building=entered=true;State("review","核对 "+job.Route+" 的观察条件、范围、时间与次数。所有段核对完才开始。");
            if(!ProgramDialog(job,scope)||!live()){if(ExpiredPart(batch)>=0)batch.Current.Reason="stale";return;}
            int lastSound=Array.FindLastIndex(batch.Parts,part=>part.Decibels!=0);
            for(int i=0;i<batch.Parts.Length;i++){
                var m=batch.Parts[i];var w=job.Windows[i];
                if(!live())return;
                if(m.Decibels!=0&&(!Confirm("仅本段 · 应用声音","允许检测窗口 "+w.Slot+" 所属进程树的输出音量？",
                    w.App.RelationLabel()+Environment.NewLine+"最长 "+(m.ApprovedMillis/1000.0)+" 秒，阈值 "+m.Decibels+" dBFS。同一进程树其他标签页也可能触发。只检测音量边沿，不取麦克风。"+
                    (m.Limit>0?"本段最多输入 "+m.Limit+" 次。":"本段只读。")+
                    (i==lastSound?Environment.NewLine+"同意后将启动整组："+job.RouteLabel+"。总上限 "+batch.Limit+" 次。可暂停，Esc 结束共享。":""),i==lastSound?"允许声音并启动整组":"允许本段声音")||!live()))return;
            }

            monitor.Start();status="unsent";
            if(ExpiredPart(batch)>=0){batch.Current.Reason="stale";return;}
            if(batch.Millis+batch.Parts.Length*500L>scope.Until-clock.ElapsedMilliseconds){batch.Current.Reason="lease-short";return;}
            var token=await Exchange(rev,new{action="scene-check",id=request,lease,preflight=true},"无法核对本次程序。");object allowed;
            var firstWindow=job.Windows[0].App;
            if(!live()||!token.TryGetValue("active",out allowed)||!true.Equals(allowed)||!firstWindow.FrontCanvas())return;
            await Task.Delay(130);if(!live()||!firstWindow.ActiveCanvas)return;
            var grant=await Exchange(rev,new{action="scene-check",id=request,lease},"原程序已撤回。");
            if(!live()||!grant.TryGetValue("active",out allowed)||!true.Equals(allowed))return;
            if(ExpiredPart(batch)>=0){batch.Current.Reason="stale";return;}
            if(batch.Millis+batch.Parts.Length*500L>scope.Until-clock.ElapsedMilliseconds){batch.Current.Reason="lease-short";return;}
            programReview=null;programComparison=null;lastProgramInput=null;EndDialogue();
            started=busy=true;building=false;status="finished";executingProgram=programSpeech=request;programParts=batch.Parts.Length;programPart=1;programCap=batch.Parts[0].Limit;stageTimeLeft=batch.Parts[0].Millis;stageInputsLeft=programCap;programReason="";programSlot=job.Windows[0].Slot;programSent=programSeen=programFrames=0;
            LayoutDesk();State("running","程序已开始。按 Esc 或点「停止」中断；待核对项不会重发。");
            emit(new{kind="flow-scene-program",lease,id=request,status="running",report=batch.Status(false)});
            int spokenStage=0;Action<object> update=report=>{
                if(!live())return;
                emit(new{kind="flow-scene-program",lease,id=request,status="progress",report});
                int seen=batch.Seen,sent=batch.Sent,frames=batch.Frames,stage=batch.Index+1;string slot=job.Windows[stage-1].Slot;
                int left=Math.Max(0,batch.Current.ActiveMillis-batch.Current.Elapsed),available=Math.Max(0,batch.Current.Limit-batch.Current.Sent);
                try{BeginInvoke(new Action(()=>{
                    if(!live()||!busy)return;programPart=stage;stageTimeLeft=left;stageInputsLeft=available;programCap=batch.Parts[stage-1].Limit;programSlot=slot;programSeen=seen;programSent=sent;programFrames=frames;
                    if(stage>spokenStage&&stage>1&&batch.Parts.All(p=>p.Decibels==0)){spokenStage=stage;SayProgram(scope,"已进入第 "+stage+" 段。");}
                    State("running",slot+" · 第 "+stage+" / "+batch.Parts.Length+" 段 · "+frames+" 帧"+(programCap>0?" · 本段可输入":" · 本段只读")+" · 整组上限 "+batch.Limit+" 次，尝试 "+sent+" 次，见反馈 "+seen+" 次。Esc 停止。",stage-1,batch.Parts.Length,"program-stage");
                }));}catch(InvalidOperationException){}
            };
            await Task.Run(()=>RunProgram(job,live,update));
        }catch(ProgramMachine.Fault f){batch.Current.Reason=f.Code;}
        catch(OperationCanceledException){batch.Current.Reason="interrupted";}
        catch(Exception){batch.Current.Reason="io";}
        finally{
            monitor.Stop();monitor.Dispose();
            if(canvasReview==request){
                if(started){
                    stageTimeLeft=Math.Max(0,batch.Current.ActiveMillis-batch.Current.Elapsed);
                    stageInputsLeft=Math.Max(0,batch.Current.Limit-batch.Current.Sent);
                    lastProgramInput=job.LastInputWindow;programReading=batch.Current.ObservationText;
                    programComparison=batch.Current.ComparisonText;programReason=batch.Current.Reason;programPart=batch.Index+1;programSeen=batch.Seen;programSent=batch.Sent;programFrames=batch.Frames;programSlot=job.Windows[batch.Index].Slot;}
                executingProgram=null;canvasReview=null;if(entered){building=false;busy=false;}if(!ended)LayoutDesk();
                if(!ended){
                    var m=batch.Current;
                    string message=m.Reason=="lease-short"&&!started?TimeShort(batch,scope):
                        m.Reason=="stale"&&!started?"标定图已过期，未派发。请让模型取新图重新标定。":
                        m.Reason=="small-screen"?"显示区域不足，未启动。请扩大桌面可用区域再取图。":!started?(status=="cancelled"?"已退回，未运行。":"原窗口或共享已变化，未运行。请重新取图。"):
                        m.Reason=="complete"?(m.FinishLabel==null?"程序结束，未指定最终画面条件。":"程序结束，请核对实际结果。"):
                        m.Reason=="yield"?"已保存检查点，交回模型。":
                        m.Reason=="focus"||m.Reason=="handoff-changed"?"前台或交接条件已变，已拦住下一段。":
                        ProgramCause(m.Reason)??(
                        m.Reason=="gap"||m.Reason=="crossing"||m.Reason.StartsWith("track-")?"采样中断或目标不清，请让模型重新定位。":
                        m.Reason=="interrupted"?"已中断。回会话说明新目标。":m.Reason=="deadline"?"本次时限已到。":
                        m.Reason=="input-limit"?"已达到输入上限。":m.Reason=="drive-release"?"未确认按键或鼠标释放，请检查原窗口。":
                        m.Reason=="halt"?"已按程序条件停下。":"运行暂停（"+m.Reason+"）。请让模型检查程序。");
                    if(started){
                        int completed=batch.Index+(m.Reason=="complete"?1:0);
                        string progressLine="当前窗口 "+programSlot+" · "+completed+" / "+batch.Parts.Length+" 段已结束。";
                        message+=Environment.NewLine+progressLine+m.ObservationText;
                    }
                    if(batch.Sent>0){
                        string count="尝试 "+batch.Sent+" 次，画面反馈 "+batch.Seen+" 次。";
                        string last="末次输入在窗口 "+job.LastInputWindow+"。"+(m.Sent==0?"当前段未输入。":"");
                        string nextStep=batch.Pending?"上次输入仍待核对，勿重发。":"请在原应用核对结果。";
                        message=nextStep+last+Environment.NewLine+count+Environment.NewLine+message;
                    }
                    if(started&&!batch.Pending&&m.Reason!="complete"){
                        if(m.HereSignal!=null&&batch.Index>0){
                            string origin=job.Windows[batch.Index-1].Slot;
                            string pair="第 "+batch.Index+" 段（"+origin+"）和第 "+(batch.Index+1)+" 段（"+programSlot+"）";
                            if(m.Reason=="handoff-mismatch")
                                message+=" 请比对"+pair+"的标志"+(m.FailedPair==null?"":"（"+m.FailedPair+"）")+"，确认是同一对象后再安排余项。";
                            else message+=" 请重取"+pair+"的画面，不重放已完成段。";
                        }
                        else if(m.RouteInfo.Length>0)message+=" 核对已执行分支后，仅为余项新建计划。";
                        else if(m.HasCheckpoint)message+=" 已保留检查点，核对后可让模型只续余项。";
                        else if(m.Sent>0)message+=" 当前段没有可续检查点，请核实原结果后另列余项。";
                    }
                    if(batch.Sent>0)RememberSceneResult(request,message);
                    if(started)programSummary=message;
                    emit(new{kind="flow-scene-program",lease,id=request,status,report=batch.Status(true)});
                    if(escape!=Surface.EscapeGeneration&&sharedScene==scope)EndScene("");
                    if(started&&ValidScene(scope)&&Current(rev))SayProgram(scope,batch.Pending?"程序已停，上次待核对。":m.Reason=="complete"?"程序已结束，请核对效果。":"程序已停，请查看原因。");
                    RefreshTicket();State(batch.Sent>0?"uncertain":started&&m.Reason!="complete"?"stopped":"ready",message);
                }
            }
        }
    }
}
