using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

sealed partial class Surface {
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(ScreenPoint pt);
    [DllImport("user32.dll",EntryPoint="SendMessageTimeoutW")]
    static extern IntPtr CanvasMessage(IntPtr window,uint message,IntPtr flags,IntPtr position,uint options,uint timeout,out IntPtr result);
    internal CanvasPixels CanvasRead(){
        Bitmap scratch=null;
        try{return CanvasRead(ref scratch);}finally{if(scratch!=null)scratch.Dispose();}
    }
    internal CanvasPixels CanvasRead(ref Bitmap scratch){
        Tie();long captured=PaintStory(ref scratch);Tie();
        return new CanvasPixels(scratch,captured);
    }
    internal bool FrontCanvas(){Check();Tie();return GetForegroundWindow()==hwnd||SetForegroundWindow(hwnd);}
    internal bool ActiveCanvas {get{return GetForegroundWindow()==hwnd;}}
    IntPtr HitClient(CanvasPixels image,Rectangle box,out IntPtr packed){
        Rect size;Check();Tie();
        if(!ActiveCanvas||!GetClientRect(hwnd,out size)||image.ClientWidth!=size.w||image.ClientHeight!=size.h)
            throw new InvalidOperationException("原窗口、前台或尺寸改变，未点击。");
        IntPtr hit=IntPtr.Zero;packed=IntPtr.Zero;
        foreach(int dy in new[]{2,1,3})foreach(int dx in new[]{2,1,3}){
            var point=image.ClientPoint(box.X+dx*box.Width/4,box.Y+dy*box.Height/4);
            var p=new ScreenPoint{x=point.X,y=point.Y};
            if(!ClientToScreen(hwnd,ref p))throw new InvalidOperationException("窗口坐标不可用。");
            IntPtr child=WindowFromPoint(p);int owner;
            if(child==IntPtr.Zero||GetWindowThreadProcessId(child,out owner)==0||owner!=pid||RootOf(child,2)!=hwnd||
                !IsWindowEnabled(child)||!IsWindowVisible(child)||hit!=IntPtr.Zero&&child!=hit)
                throw new InvalidOperationException("目标被遮挡或跨越多个控件，未点击。");
            if(hit==IntPtr.Zero){
                hit=child;var local=new Point(p.x,p.y);Rect inside;
                if(!ToClient(hit,ref local)||!GetClientRect(hit,out inside)||local.X<0||local.Y<0||local.X>=inside.w||local.Y>=inside.h||local.X>32767||local.Y>32767)
                    throw new InvalidOperationException("目标不在原客户区。");
                packed=new IntPtr(local.X|(local.Y<<16));
            }
        }
        return hit;
    }
    // Address only the checked client. Never fall back to global mouse input or retry a partial pair.
    internal IntPtr SignalTarget(CanvasPixels frame,Rectangle box){
        IntPtr point;return HitClient(frame,box,out point);
    }
}

static partial class FlowStore {
    internal static Ticket BeginCanvas(string previous,string target,string request,string gesture,CanvasDrive drive,int branch){
        var t=Previous();
        if(Ref(t)!=previous||HasRemainder(t)||WaitingBusiness(t)||t!=null&&t.Unresolved)
            throw new InvalidOperationException("原号变化或另有未决操作，未点击。");
        var id=Guid.NewGuid().ToString("N");
        var record=new Ticket{Run=id,Origin=id,State="pending",Window="A",Operation="canvas-tap",Position=1,Ordinal=1,Count=1,
            Revision=1,When=DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss")};
        record.CanvasInput=(branch>0?"蓝框 "+branch+" · ":"")+(drive==null?Surface.InputLabel(gesture):drive.Caption);
        record.SceneAttempt=request;record.Target=record.Mark(target);ArchiveFile(t);KeepReceipt(t);Put(Last,record,true);return record;
    }
}

sealed partial class FlowDesk {
    sealed class CanvasState {
        internal Surface App,Other;internal CanvasPixels Last;internal string OfferedFrame;internal int Images,ImageLimit=8;
        internal bool SystemMode,LastOther,Timeline;internal CanvasPatch Drop;
        internal Dictionary<string,ProgramWindow> Pool;internal bool Wake,VoiceUpdates;
        internal bool Desktop {get{return Pool!=null&&Pool["A"].Desktop!=null;}}
        internal sealed class Evidence {
            internal string Token,Request,Reference;internal CanvasPixels Baseline;internal Rectangle Area;
            internal int Checks;internal bool Observed;
            internal string Pair;internal int Width,Height,Delay;internal long Created;internal double Changed;
            internal bool PairFresh {get{return Pair!=null&&(Stopwatch.GetTimestamp()-Created)*1000/Stopwatch.Frequency<30000;}}
            internal void SavePair(CanvasPixels after){
                if(Baseline==null||!Baseline.SameSize(after)||Baseline.Age>=30000)return;
                int gap=8;double scale=Math.Min(1.0,620.0/Area.Width);
                int w=Math.Max(1,(int)(Area.Width*scale)),h=Math.Max(1,(int)(Area.Height*scale));
                Width=2*w+gap;Height=Math.Max(20,h);Delay=(int)Baseline.Age;Created=Baseline.Taken;
                Changed=Math.Round(Baseline.Change(after,Area),4);
                using(var left=Baseline.Image())using(var right=after.Image())
                using(var pair=new Bitmap(Width,Height))using(var stream=new System.IO.MemoryStream()){
                    using(var g=Graphics.FromImage(pair)){
                        g.Clear(Color.FromArgb(26,31,38));
                        g.DrawImage(left,new Rectangle(0,0,w,h),Area,GraphicsUnit.Pixel);
                        g.DrawImage(right,new Rectangle(w+gap,0,w,h),Area,GraphicsUnit.Pixel);
                    }
                    pair.Save(stream,System.Drawing.Imaging.ImageFormat.Jpeg);Pair=Convert.ToBase64String(stream.ToArray());
                }
            }
            internal bool Matches(FlowStore.Ticket t){
                return t!=null&&t.Operation=="canvas-tap"&&t.Target==t.Mark(Token)&&FlowStore.Ref(t)==Reference&&
                    t.State=="dispatched"&&t.VisualChange==Observed;
            }
        }
        internal Evidence LastTap;
        internal async Task<bool> CheckFeedback(Evidence action,Func<bool> live,int rounds){
            if(action==null||action!=LastTap||!live())return false;
            using(FlowStore.Lock())if(!action.Matches(FlowStore.Previous()))return false;
            if(action.Observed)return true;
            if(action.Checks>=4||action.Baseline==null||action.Baseline.Age>=30000)return false;
            action.Checks++;CanvasPixels prior=null;var observed=Stopwatch.StartNew();
            for(int round=0;round<rounds&&observed.ElapsedMilliseconds<2100;round++){
                await Task.Delay(140+round*45);if(!live()||!App.ActiveCanvas)return false;
                var after=await Task.Run(()=>App.CanvasRead());
                if(!live()||!App.ActiveCanvas||!after.SameSize(action.Baseline)||observed.ElapsedMilliseconds>=2400||action.Baseline.Age>30000)return false;
                if(after.Change(action.Baseline,action.Area)<.04){prior=null;continue;}
                if(prior!=null&&after.Change(prior,action.Area)<.01){
                    try{await Task.Run(()=>action.SavePair(after));}catch(Exception){action.Pair=null;}
                    if(!live()||action.Baseline.Age>=30000||!App.ActiveCanvas)return false;
                    using(FlowStore.Lock()){
                        var record=FlowStore.Previous();
                        if(!live()||!action.Matches(record))return false;
                        record.VisualChange=true;FlowStore.Finish(record,"dispatched");action.Observed=true;action.Reference=FlowStore.Ref(record);action.Baseline=null;
                    }
                    return true;
                }
                prior=after;
            }
            return false;
        }
        internal readonly List<CanvasPatch> Marks=new List<CanvasPatch>();
        internal string LastStamp,LastTrack;
        internal sealed class Reading {
            internal CanvasPixels Pixels,Other;internal string Stamp;internal Surface.SceneItem[] Items;
            internal Dictionary<string,Rectangle> Boxes=new Dictionary<string,Rectangle>();
            internal readonly Dictionary<string,Rectangle> Moving=new Dictionary<string,Rectangle>();
            internal bool Tracked(string id,out Rectangle box){return Boxes.TryGetValue(id,out box)||Moving.TryGetValue(id,out box);}
        }
        internal Reading Read(SharedScene scope,Func<bool> live){
            if(!live())throw new OperationCanceledException();
            var now=App.CanvasRead();var items=new List<Surface.SceneItem>();var result=new Reading{Pixels=now};
            if(Other!=null)result.Other=Other.CanvasRead();
            foreach(var mark in Marks){
                var image=mark==Drop?result.Other:now;
                Rectangle box;string state=mark.Find(image,live,out box);
                if(state=="candidate")result.Boxes[mark.Id]=box;
                items.Add(new Surface.SceneItem{key=(mark==Drop?"BP":"AP")+(items.Count+1),op="canvas",role="canvas",label=mark.Label,group="",
                    state=state,enabled=state=="candidate",stable=true,@ref=mark.Id,box=box.IsEmpty?null:image.Box(box)});
            }
            if(!live())throw new OperationCanceledException();
            result.Items=items.ToArray();result.Stamp=Surface.SceneStamp(scope.Salt,result.Items);return result;
        }
        internal async Task<Reading> Stable(SharedScene scope,Func<bool> live){
            var a=await Task.Run(()=>Read(scope,live));
            await Task.Delay(100);var b=await Task.Run(()=>Read(scope,live));
            for(int i=0;i<b.Items.Length;i++){
                var row=b.Items[i];Rectangle x,y;
                var prev=row.key[0]=='B'?a.Other:a.Pixels;var current=row.key[0]=='B'?b.Other:b.Pixels;
                if(row.state!="candidate")continue;
                if(!a.Boxes.TryGetValue(row.@ref,out x)||!b.Boxes.TryGetValue(row.@ref,out y)||x!=y||
                    !prev.SameSize(current)||prev.Change(current,y)>.01){
                    if(!SystemMode&&prev.SameSize(current)&&a.Boxes.TryGetValue(row.@ref,out x)&&b.Boxes.TryGetValue(row.@ref,out y)&&
                       Math.Abs(x.X-y.X)<=Math.Min(64,x.Width)&&Math.Abs(x.Y-y.Y)<=Math.Min(64,x.Height))b.Moving[row.@ref]=y;
                    row.state="moving";row.enabled=false;row.box=null;b.Boxes.Remove(row.@ref);
                }
            }
            b.Stamp=Surface.SceneStamp(scope.Salt,b.Items);return b;
        }
    }
    string localAttempt,localEffect;
    void RememberSceneResult(string attempt,string summary){localAttempt=attempt;localEffect=summary;}
    bool ReviewTaskResult(FlowStore.Ticket t,string detailText,int rev){
        if(t.Business!=null||t.SceneAttempt==null||t.State=="unsent"||t.State=="skipped"&&!t.SceneExpects||t.TaskReview!=null||!t.Unresolved&&t.Operation!="canvas-tap"&&!t.SceneExpects)return false;
        if(localAttempt==t.SceneAttempt&&!String.IsNullOrWhiteSpace(localEffect))detailText=localEffect+Environment.NewLine+Environment.NewLine+detailText;
        using(var dialog=new SceneDialog{Text="核对任务结果 · 不会重新执行",StartPosition=FormStartPosition.CenterParent,Font=Font,
            ClientSize=new Size(650,358),FormBorderStyle=FormBorderStyle.FixedDialog,MaximizeBox=false,MinimizeBox=false}){
            var title=new Label{Text="请在原应用检查目标是否确实达成。画面变化或错误提示不能代替结果。",UseMnemonic=false};
            title.SetBounds(16,12,618,48);
            var summary=new TextBox{Multiline=true,ReadOnly=true,BackColor=Color.White,ScrollBars=ScrollBars.Vertical,Text=detailText+Environment.NewLine+
                "选择「未确认，结束此步」会保留原记录，不重发，也不放行依赖此步的任务。"};
            summary.SetBounds(16,62,618,219);
            var back=new Button{Text="返回",DialogResult=DialogResult.Cancel};back.SetBounds(16,299,105,40);
            var retire=new Button{Text="未确认，结束此步",DialogResult=DialogResult.No};retire.SetBounds(204,299,196,40);
            var accept=new Button{Text="已在原应用确认达成",DialogResult=DialogResult.Yes};accept.SetBounds(414,299,220,40);
            dialog.Controls.AddRange(new Control[]{title,summary,back,retire,accept});dialog.CancelButton=back;dialog.ActiveControl=back;
            detail=dialog;DialogResult choice;try{choice=dialog.ShowDialog(this);}finally{FinishDialog(dialog);}
            if(!Current(rev)||choice!=DialogResult.Yes&&choice!=DialogResult.No)return true;
            t.TaskReview=choice==DialogResult.Yes?"confirmed":"retired";
            using(FlowStore.Lock()){
                if(!Current(rev))return true;
                FlowStore.Finish(t,t.Unresolved?"reviewed":t.State);
            }
            if(t.SceneAttempt==programSpeech){programReview=t.TaskReview;localQuestion=null;replyMic=null;}
            emit(new{kind="flow-scene-reviewed",id=t.SceneAttempt,outcome=t.TaskReview});
            notice.Text=choice==DialogResult.Yes?"已记录人工核对。后续动作仍需重新观察。":"已保留原号并结束此步，未判成功。请重新规划剩余任务。";
            return true;
        }
    }
    volatile string canvasReview;
    void OpenCanvas(bool system=false,bool transfer=false,bool timeline=false){
        if(timeline&&(system||transfer))return;
        if(!CanStart(false)||!linked||detail!=null)return;
        if(HasWords||token!=null||nextTicket!=null||remainder!=null||columnQueue!=null||plan!=null||!String.IsNullOrWhiteSpace(editor.Text)||selectedPage!=null){
            notice.Text="请先处理原清单、听写和未完成的任务，再共享画面。";return;
        }
        try{
            var windows=CurrentWindows();var app=windows["A"];app.Pin();app.Check();Surface other=null;
            if(transfer){
                if(!windows.TryGetValue("B",out other))throw new ArgumentException("请分别选择起点窗口 A 和落点窗口 B。");
                other.Pin();other.Check();
            }
            var details="窗口 A："+app.RelationLabel()+Environment.NewLine+Environment.NewLine+
                "当前会话的模型可以按需取得这个窗口的完整客户区图片及点击前后结果区的对照图，包含画面上的文字、数值和之后出现的内容。图片会作为会话附件保留；可从同一帧提取局部图案候选，仅供定位参考。"+Environment.NewLine+Environment.NewLine+
                "从控件任务交接时，必须是原面板和原窗口 A，仅能单独核对一次滚动。交接自暂停控件起最多 120 秒，重新共享画面不会延长交接。单次动作或整组动作须先在本机确认目标、范围与反馈。序列最多 16 项，每项反馈达标才继续；同一手势步进最多 24 次。可等待画面信号，应用声音需单独同意。检测到 Esc 时停下并结束共享；短按可能漏检。也可在面板点「结束画面」。到期或换窗结束共享。";
            if(!system&&!timeline)details="模型还可提出最多 60 秒、96 次输入的本地程序，另行显示观察区、动作范围和次数，确认前不运行。仅返回数值、事件和进度。"+Environment.NewLine+details;
            if(timeline)details="允许本次会话在 A 窗口按需观察 1–12 个区域，每段最多 2.4 秒，占一张图片额度。只返回事件时序，不发中间帧。时序结果不能触发操作。"+Environment.NewLine+details;
            if(system){
                var chosen=transfer?"A："+app.RelationLabel()+Environment.NewLine+"B："+other.RelationLabel():"A："+app.RelationLabel();
                if(!Confirm(transfer?"跨窗拖放 · A 到 B":"系统输入 · 窗口 A","同意本会话取图和提议一次系统输入？",
                    chosen+Environment.NewLine+"初始 3 分钟，共 8 张完整客户区图片，会作为会话附件保留。"+
                    (transfer?"两窗须并排可见；确认后的拖放会移动鼠标，可能移动原文件或内容。":"确认后可移动系统鼠标并单击、右击、滚动一格或发送一组按键，可能影响剪贴板、文件或界面。")+
                    "实际动作还须单独核对。按 Esc 停止，不能保证撤销已发动作。","共享并允许提议"))return;
                if(other!=null)other.Tie();
            }else if(!Confirm(timeline?"共享画面与区域时序 · A":"共享画面 · 仅窗口 A","初始 3 分钟、8 张图片（含对照图）。确认画面适合发送给当前会话的模型。",details,"共享窗口 A 画面"))return;
            app.Check();app.Tie();InvalidatePlan("");
            var scope=new SharedScene{Canvas=new CanvasState{App=app,Other=other,SystemMode=system,Timeline=timeline},Until=clock.ElapsedMilliseconds+180000};
            string handoff=system?null:WindowTag(app);
            sharedScene=scope;share.Text="结束画面";share.BackColor=green;share.ForeColor=Color.White;
            emit(new{kind="flow-scene-open",lease=scope.Id,canvas=true,handoff,system,transfer,timeline});
            if(system){State("ready",transfer?"先后取 A 和 B 的图，各标记一次。只允许核对一次跨窗拖放。":"仅 A 窗口系统输入，需核对一次按键或鼠标动作。点「结束画面」可撤销。");return;}
            State("ready",timeline?"已开启画面及区域时序。请回会话说明要观察的区域和颜色。时序只记录，不会点击。":"已共享窗口 A 画面。回会话说目标，模型会自行标定。提议需单独确认。点「结束画面」可撤销。");
        }catch(Exception e){notice.Text=Reason(e);}
    }
    async Task CanvasRequest(SharedScene scope,string request,Dictionary<string,object> packet,bool propose,Func<bool> live,int rev){
        var canvas=scope.Canvas;string lease=scope.Id;
        string kind=SceneText(packet,"canvasAction"),line=SceneText(packet,"line");
        Action<string> reject=reason=>emit(new{kind="flow-scene-reply",id=request,lease,status="blocked",reason});
        if(canvas.Desktop&&(propose||kind!="program-frame")){reject("desktop-readonly");return;}
        if(kind=="program-audit"&&!propose){
            var window=ProgramView(canvas,SceneText(packet,"view"));var seed=window==null?null:window.Last;
            if(!live()||programSpeech==null||programSpeech!=SceneText(packet,"attempt")||seed==null||window.Tag!=SceneText(packet,"tag")||
               seed.Id!=SceneText(packet,"frame")||WindowTag(window.App)!=window.Tag||canvas.Images+2>canvas.ImageLimit){reject("stale");return;}
            var check=new ProgramMachine(seed,(Dictionary<string,object>)packet["program"]);
            canvas.Images+=2;
            var audit=await Task.Run(()=>{
                Func<bool> scoped=()=>live()&&WindowTag(window.App)==window.Tag;
                if(check.CaptureMode=="isolated"){
                    using(var stream=new ProgramCapture(window.App,check,()=>scoped()&&window.App.ActiveCanvas))
                        return check.Audit(stream.Read,scoped);
                }
                return check.Audit(()=>{
                    if(!scoped())throw new OperationCanceledException();
                    return window.App.CanvasRead();
                },scoped);
            });
            if(!live()||window.Last!=seed||WindowTag(window.App)!=window.Tag||programSpeech!=SceneText(packet,"attempt"))
                throw new OperationCanceledException();
            emit(new{kind="flow-scene-reply",lease,id=request,status="ok",picture=new{audit,remaining=canvas.ImageLimit-canvas.Images}});
            notice.Text="已在原窗口重新核对两帧。请结合原应用实际结果判断。";return;
        }
        if(kind=="program-answer"&&!propose){
            string answer=SceneText(packet,"answer");
            if(!live()||!CurrentQuestion(scope)||modelReply!=null||questionId!=SceneText(packet,"question")||
               questionAttempt!=SceneText(packet,"attempt")||String.IsNullOrWhiteSpace(answer)||answer.Length>80||answer.Any(Char.IsControl)){reject("stale");return;}
            ReceivedAnswer(scope,answer);
            notice.Text="模型答复："+answer;OverviewStatus();
            emit(new{kind="flow-scene-reply",lease,id=request,status="ok",picture=new{displayed=true,queued=autoReply}});return;
        }
        if(kind=="program"&&propose||kind=="preflight"&&!propose){OfferProgram(scope,packet,request,rev,live,!propose);return;}
        if(kind=="program-frame"&&!propose){await ProgramPicture(scope,packet,request,live);return;}
        if(canvas.Pool!=null){reject("scope");return;}
        if(kind=="trace"&&!propose){
            var reference=canvas.Last;
            if(!canvas.Timeline||canvas.SystemMode||canvas.LastOther||held||plan!=null||canvasReview!=null){reject("scope");return;}
            if(reference==null||reference.Age>=60000||reference.Id!=SceneText(packet,"frame")){reject("stale");return;}
            if(canvas.Images>=canvas.ImageLimit){reject("image-budget");return;}
            int duration=(int)packet["durationMs"];var watches=new List<CanvasZone>();
            foreach(var obj in (System.Collections.IEnumerable)packet["signals"]){
                var zone=new CanvasZone((Dictionary<string,object>)obj,reference,Rectangle.Empty,Rectangle.Empty,Rectangle.Empty);
                if(watches.Count==12||watches.Any(z=>z.Area.IntersectsWith(zone.Area)))throw new ArgumentException("请分别框选不同的观察区。");
                watches.Add(zone);
            }
            if(duration<300||duration>2400||watches.Count==0)throw new ArgumentException();
            canvas.Images++;notice.Text="正在只读观察 "+watches.Count+" 个区域，最多 "+duration+" 毫秒，按 Esc 停止。";
            var trace=await Task.Run(()=>CanvasTimeline.Read(canvas.App,reference,watches,duration,live));
            if(!live()||canvas.Last!=reference)throw new OperationCanceledException();
            emit(new{kind="flow-scene-reply",lease,id=request,status="ok",picture=trace});
            notice.Text="本段已结束。请回会话查看时序和缺口；没有发出输入。";return;
        }
        if(kind=="comparison"&&!propose){
            var action=canvas.LastTap;
            if(canvas.Images>=canvas.ImageLimit){reject("image-budget");return;}
            if(action==null||!action.Observed||!action.PairFresh||action.Request!=SceneText(packet,"targetRef")){reject("no-pair");return;}
            using(FlowStore.Lock()){
                var ticket=FlowStore.Previous();
                if(!live()||!action.Matches(ticket)||ticket.SceneAttempt!=SceneText(packet,"attempt")){reject("no-pair");return;}
            }
            if(!live()||!action.PairFresh){reject("no-pair");return;}
            canvas.Images++;
            emit(new{kind="flow-scene-reply",lease,id=request,status="ok",picture=new{targetRef=action.Request,
                width=action.Width,height=action.Height,jpeg=action.Pair,delay=action.Delay,changed=action.Changed}});
            notice.Text="已提供原操作结果区的前后对照。未重新点击。请在原应用核对实际结果。";return;
        }
        if(kind=="recheck"&&!propose){
            var action=canvas.LastTap;
            if(action==null||action.Request!=SceneText(packet,"targetRef")){reject("stale");return;}
            using(FlowStore.Lock()){
                var ticket=FlowStore.Previous();
                if(!live()||!action.Matches(ticket)||ticket.SceneAttempt!=SceneText(packet,"attempt")){reject("stale");return;}
            }
            bool changed=await canvas.CheckFeedback(action,live,3);
            if(!live())throw new OperationCanceledException();
            RefreshTicket();
            string result=changed?"visual-change":action.Checks>=4||action.Baseline==null||action.Baseline.Age>=30000?"manual":"unknown";
            emit(new{kind="flow-scene-reply",lease,id=request,status="ok",picture=new{targetRef=action.Request,result}});
            notice.Text=changed?"按原号复查到结果区稳定变化。请点「核对上次」确认实际效果。":"未确认结果。请核对原应用，未重复点击。";return;
        }
        if(kind=="frame"&&!propose){
            if(canvas.Images>=canvas.ImageLimit){reject("image-budget");return;}
            bool other=SceneText(packet,"view")=="B";
            if(other&&canvas.Other==null){reject("scope");return;}
            string prior=SceneText(packet,"priorFrame");var previous=canvas.Last;
            if(prior!=null&&(previous==null||previous.Id!=prior||previous.Age>=60000||canvas.LastOther!=other)){reject("stale");return;}
            var picture=await Task.Run(()=>(other?canvas.Other:canvas.App).CanvasRead());
            var delta=prior==null?null:await Task.Run(()=>CanvasRegions.Difference(previous,picture,live));
            object relocate=null,oldRegion;
            if(delta!=null&&packet.TryGetValue("oldRegion",out oldRegion)){
                var region=previous.Area(oldRegion,true);
                relocate=await Task.Run(()=>CanvasRegions.Relocate(previous,picture,region,live));
            }
            if(prior!=null&&(delta==null||canvas.Last!=previous||previous.Age>=60000)){reject("stale");return;}
            if(!live())throw new OperationCanceledException();
            object flag;bool outlines=packet.TryGetValue("outlines",out flag)&&true.Equals(flag);
            var regions=outlines?await Task.Run(()=>CanvasRegions.Describe(picture,live)):null;
            var jpeg=await Task.Run(()=>picture.Jpeg());
            if(!live()||picture.Age>1800)throw new OperationCanceledException();
            canvas.Last=picture;canvas.LastOther=other;canvas.Images++;
            emit(new{kind="flow-scene-reply",lease,id=request,status="ok",picture=new{frame=picture.Id,width=picture.Width,height=picture.Height,jpeg,regions,delta,relocate}});
            notice.Text="已向本会话提供窗口 "+(other?"B":"A")+" 图像 "+canvas.Images+" / "+canvas.ImageLimit+"。未点击。";return;
        }
        if(kind=="mark"&&!propose){
            if(canvas.Marks.Count>=12){reject("limit");return;}
            var seed=canvas.Last;string label=SceneText(packet,"label");
            if(seed==null||seed.Age>=60000||seed.Id!=SceneText(packet,"frame")){reject("stale");return;}
            if(String.IsNullOrWhiteSpace(label)||label.Length>64||label.Any(Char.IsControl)){reject("unclear");return;}
            CanvasPatch mark;
            try{
                var region=seed.Area(packet["region"],true);var feedback=seed.Area(packet["feedback"],false);
                mark=new CanvasPatch(seed,label,region,feedback);
                bool unique=await Task.Run(()=>{Rectangle match;return mark.Find(seed,live,out match)=="candidate"&&match==region;});
                if(!unique){reject("unclear");return;}
            }catch(ArgumentException){reject("unclear");return;}
            if(!live()||seed!=canvas.Last||seed.Age>=60000){reject("stale");return;}
            if(canvas.SystemMode&&canvas.Marks.Any(m=>(m==canvas.Drop)==canvas.LastOther)){reject("limit");return;}
            if(canvas.LastOther)canvas.Drop=mark;
            canvas.Marks.Add(mark);
            emit(new{kind="flow-scene-reply",lease,id=request,status="ok",picture=new{slot=canvas.LastOther?"B":"A",label,@ref=mark.Id,region=seed.Box(mark.Seed),feedback=seed.Box(mark.Feedback)}});
            notice.Text="已保留本次外观标记「"+mark.Label+"」。实际位置须重新核对。";return;
        }
        if(kind!=null){reject("scope");return;}
        var read=await canvas.Stable(scope,live);
        if(!live())throw new OperationCanceledException();
        RefreshTicket();
        string hold=held?"review":hasTail||plan!=null||columnQueue!=null||remainder!=null||!String.IsNullOrWhiteSpace(editor.Text)?"draft":null;
        if(!propose){
            Rectangle seen;canvas.LastStamp=read.Stamp;
            canvas.LastTrack=read.Items.Length==1&&read.Tracked(read.Items[0].@ref,out seen)?read.Items[0].@ref:null;
            emit(new{kind="flow-scene-reply",lease,id=request,status="ok",scene=new{stamp=read.Stamp,remainingReads=scope.ReadLimit-scope.Reads,items=read.Items,hold}});return;
        }
        if(hold!=null){reject("busy");return;}
        var chosen=canvas.Marks.SingleOrDefault(m=>line=="tap:"+m.Id);Rectangle box;
        string gesture=SceneText(packet,"gesture")??"tap";bool following=gesture=="follow"||gesture=="followTap";
        if(chosen==null||chosen.Used||chosen==canvas.Drop){reject("moved");return;}
        if(canvas.SystemMode!=Surface.SystemAction(gesture)||canvas.SystemMode&&(
            (gesture=="dropToB")!=(canvas.Other!=null)||packet.ContainsKey("trigger")||packet.ContainsKey("drive")||packet.ContainsKey("handoff")||
            packet.ContainsKey("choices")||packet.ContainsKey("pursuit")||!String.IsNullOrEmpty(SceneText(packet,"when"))||
            (canvas.Other!=null?(canvas.Drop==null||canvas.Drop.Used||SceneText(packet,"destination")!=canvas.Drop.Id||!read.Boxes.ContainsKey(canvas.Drop.Id)):packet.ContainsKey("destination")))){reject("scope");return;}
        if(packet.ContainsKey("handoff")&&((gesture!="wheelUp"&&gesture!="wheelDown")||
            SceneText(packet,"handoff")!=WindowTag(canvas.App)||packet.ContainsKey("trigger")||packet.ContainsKey("drive")||
            packet.ContainsKey("choices")||packet.ContainsKey("destination")||packet.ContainsKey("pursuit"))){reject("scope");return;}
        if(following){
            if(canvas.LastStamp!=SceneText(packet,"stamp")||canvas.LastTrack!=chosen.Id||read.Items.Length!=1||
                !read.Tracked(chosen.Id,out box)){reject("track");return;}
        }else if(read.Stamp!=SceneText(packet,"stamp")||!read.Boxes.TryGetValue(chosen.Id,out box)){reject("moved");return;}
        canvas.LastStamp=canvas.LastTrack=null;
        string before;using(FlowStore.Lock())before=FlowStore.Ref(FlowStore.Previous());
        if(!live()||read.Pixels.Age>1250)throw new OperationCanceledException();
        CanvasSignal signal=null;CanvasDrag drag=null;CanvasPursuit follow=null;CanvasDrive drive=null;
        try{
            Surface.InputLabel(gesture);
            if(following!=packet.ContainsKey("pursuit")||following&&packet.ContainsKey("trigger"))throw new ArgumentException("请单独指定跟随区域。");
            if(following)follow=new CanvasPursuit((Dictionary<string,object>)packet["pursuit"],chosen,read.Pixels,box){Tap=gesture=="followTap"};
            string drop=canvas.SystemMode?null:SceneText(packet,"destination");
            if((gesture=="drag")!=(drop!=null))throw new InvalidOperationException("请单独提供拖动终点标记。");
            if(drop!=null){
                Rectangle end;var dest=canvas.Marks.SingleOrDefault(m=>m.Id==drop);
                if(dest==null||dest==chosen||!read.Boxes.TryGetValue(drop,out end))throw new InvalidOperationException("请重新核对不同的起点和终点。");
                drag=new CanvasDrag(dest,end,box);
            }
            if(packet.ContainsKey("trigger"))signal=new CanvasSignal((Dictionary<string,object>)packet["trigger"],read.Pixels,box,chosen.ResultArea(box),drag==null?Rectangle.Empty:drag.End);
            if((gesture=="choice")!=packet.ContainsKey("choices"))throw new ArgumentException("分支配置与操作不匹配。");
            if(gesture=="choice"){
                if(signal==null||packet.ContainsKey("drive")||!String.IsNullOrEmpty(SceneText(packet,"when")))
                    throw new ArgumentException("请单独核对分支手势，不得混入步进或其他前置动作。");
                signal.MapChoices(packet["choices"],chosen,canvas.Marks,read.Boxes);
            }
            if(packet.ContainsKey("drive")){
                if(following||drag!=null||!String.IsNullOrEmpty(SceneText(packet,"when")))
                    throw new ArgumentException("请核对固定锚点和独立的反馈区。");
                drive=new CanvasDrive((Dictionary<string,object>)packet["drive"],gesture,read.Pixels,box,chosen.ResultArea(box));
                if(drive.Series!=null)drive.Series.Bind(canvas.Marks,read.Boxes,chosen,chosen.ResultArea(box));
                if(read.Items.Length!=1&&(drive.Series==null||!drive.Series.Multiple||signal!=null))
                    throw new ArgumentException("多个标记只用于无触发器的多位置序列。");
            }
        }catch(Exception error){notice.Text=Reason(error);reject(gesture=="choice"?"choice":"signal");return;}
        object fileFlag;bool checkFile=packet.TryGetValue("fileEvidence",out fileFlag)&&true.Equals(fileFlag);
        if(checkFile&&(!canvas.SystemMode||gesture!="key:Ctrl+S")){reject("scope");return;}
        canvasReview=request;
        emit(new{kind="flow-scene-reply",lease,id=request,status="ok"});
        string when=packet.ContainsKey("handoff")?"控件任务暂停，仅滚动一次以寻找目标。画面变化不代表原任务完成。":SceneText(packet,"when")??"";
        BeginInvoke(new Action(()=>ReviewCanvas(scope,request,chosen,read,box,before,when,rev,gesture,signal,drag,follow,drive,checkFile)));
    }

    static Bitmap MarkedCanvas(CanvasPixels image,Rectangle target,Rectangle effect){
        var result=image.Image();
        using(var g=Graphics.FromImage(result))using(var green=new Pen(Color.Lime,3))using(var orange=new Pen(Color.Orange,3))using(var dark=new Pen(Color.Black,5)){
            orange.DashStyle=System.Drawing.Drawing2D.DashStyle.Dash;
            g.DrawRectangle(dark,target);g.DrawRectangle(green,target);g.DrawRectangle(orange,effect);
            int x=target.X+target.Width/2,y=target.Y+target.Height/2;
            foreach(var pen in new[]{dark,green}){g.DrawLine(pen,x-8,y,x+8,y);g.DrawLine(pen,x,y-8,x,y+8);}
        }
        return result;
    }
    void SystemTargetView(Form dialog,int left,int width,int height,string label,Bitmap scene,Bitmap original,Bitmap current){
        int strip=Math.Min(156,height/2),top=156+height-strip,cell=(width-8)/2;
        var whole=new PictureBox{Image=scene,AccessibleName=label+" · 绿色十字为动作位置，橙框为结果区",SizeMode=PictureBoxSizeMode.Zoom,BackColor=ink};
        whole.SetBounds(left,156,width,height-strip-4);dialog.Controls.Add(whole);
        for(int i=0;i<2;i++){
            int x=left+i*(cell+8);string title=label+(i==0?" · 原标记":" · 当前命中");
            var caption=new Label{Text=title,UseMnemonic=false,AutoEllipsis=true};caption.SetBounds(x,top,cell,24);
            var zoom=new PictureBox{Image=i==0?original:current,AccessibleName=title+"放大",SizeMode=PictureBoxSizeMode.Zoom,BackColor=ink};
            zoom.SetBounds(x,top+25,cell,strip-25);dialog.Controls.AddRange(new Control[]{caption,zoom});
        }
    }
    bool ConfirmSystem(CanvasState canvas,CanvasState.Reading read,CanvasPatch patch,Rectangle box,string gesture,int rev){
        bool transfer=canvas.Other!=null;
        var working=Screen.FromControl(this).WorkingArea;
        int width=Math.Min(1060,working.Width-60),height=Math.Min(670,working.Height-75);
        if(width<600||height<410)throw new InvalidOperationException("屏幕核对区过小。请扩大可用桌面。");
        var second=canvas.Drop;
        using(var originalA=patch.Original())
        using(var source=read.Pixels.Image())
        using(var foundA=source.Clone(box,source.PixelFormat))
        using(var originalB=transfer?second.Original():null)
        using(var destination=transfer?read.Other.Image():null)
        using(var foundB=transfer?destination.Clone(read.Boxes[second.Id],destination.PixelFormat):null)
        using(var a=MarkedCanvas(read.Pixels,box,patch.ResultArea(box)))
        using(var b=transfer?MarkedCanvas(read.Other,read.Boxes[second.Id],second.ResultArea(read.Boxes[second.Id])):null)
        using(var dialog=new SceneDialog{Text="核对一次系统输入 · "+Surface.SystemCaption(gesture),Font=Font,StartPosition=FormStartPosition.CenterParent,ClientSize=new Size(width,height),MinimizeBox=false,MaximizeBox=false,FormBorderStyle=FormBorderStyle.FixedDialog}){
            int half=transfer?(width-36)/2:width-24;
            var content=new TextBox{ReadOnly=true,Multiline=true,ScrollBars=ScrollBars.Vertical,Text=
                Surface.SystemCaption(gesture)+Environment.NewLine+"A："+canvas.App.RelationLabel()+" · "+patch.Label+
                (transfer?Environment.NewLine+"B："+canvas.Other.RelationLabel()+" · "+second.Label:"")+Environment.NewLine+
                (gesture.StartsWith("key:")?"发送给 A 绿标所在的已聚焦子窗口。请核对输入焦点和快捷键含义。剪贴板、文档或页面可能改变。":
                 transfer?"左图 A 绿标起拖，右图 B 绿标松开。将移动系统鼠标，应用可能移动而非复制。中断也可能落下。":"将移动系统鼠标到绿标并执行上方所列动作，可能改变应用内容或焦点。")+
                " 橙框是结果核对区。请比较原标记与当前命中。按 Esc 停发，不自动重试。"};
            content.SetBounds(12,10,width-24,140);dialog.Controls.Add(content);
            SystemTargetView(dialog,12,half,height-228,transfer?"A 起拖":"A 目标",a,originalA,foundA);
            if(transfer)SystemTargetView(dialog,24+half,half,height-228,"B 落点",b,originalB,foundB);
            var no=new Button{Text="返回",DialogResult=DialogResult.Cancel};no.SetBounds(12,height-57,110,42);
            var yes=new Button{Text=transfer?"确认从 A 拖放到 B 一次":"确认一次系统输入",BackColor=green,ForeColor=Color.White,FlatStyle=FlatStyle.Flat,DialogResult=DialogResult.OK};yes.SetBounds(width-271,height-57,258,42);
            dialog.Controls.AddRange(new Control[]{no,yes});dialog.CancelButton=no;dialog.ActiveControl=no;detail=dialog;
            try{return dialog.ShowDialog(this)==DialogResult.OK&&Current(rev);}finally{FinishDialog(dialog);}
        }
    }
    bool ConfirmCanvas(CanvasPixels pixels,Rectangle box,CanvasPatch patch,string when,int rev,string gesture,CanvasSignal signal,CanvasDrag drag,CanvasPursuit follow,CanvasDrive drive){
        var working=Screen.FromControl(this).WorkingArea;
        int width=Math.Min(970,working.Width-60),height=Math.Min(735,working.Height-75);
        if(width<520||height<400)throw new InvalidOperationException("请扩大可用桌面区域再核对。");
        using(var original=patch.Original())
        using(var clean=pixels.Image())
        using(var found=clean.Clone(box,clean.PixelFormat))
        using(var drawing=MarkedCanvas(pixels,box,patch.ResultArea(box)))
        using(var dialog=new SceneDialog{Text="画面操作 · 窗口 A",Font=Font,StartPosition=FormStartPosition.CenterParent,ClientSize=new Size(width,height),
            MinimizeBox=false,MaximizeBox=false,FormBorderStyle=FormBorderStyle.FixedDialog}){
            if(drive!=null&&drive.Series!=null&&drive.Series.Multiple)drive.Series.Draw(drawing);
            if(signal!=null)signal.Draw(drawing);if(drag!=null)drag.Draw(drawing,box);
            if(follow!=null)using(var g=Graphics.FromImage(drawing))using(var pen=new Pen(Color.Cyan,5))g.DrawRectangle(pen,follow.Bounds);
            var photo=new PictureBox{Image=drawing,SizeMode=PictureBoxSizeMode.Zoom,BackColor=ink,AccessibleName="绿色十字为动作起点，紫色为拖动终点，橙框为结果区，蓝框为可选信号区"+(follow==null?"":follow.Tap?"，青框限定跟踪单击范围":"，青框限定悬停范围")};
            bool choosing=signal!=null&&signal.Choice!=null;
            bool multi=drive!=null&&drive.Series!=null;
            int top=multi?Math.Min(286,height/2):choosing?Math.Min(236,height/2):signal!=null||follow!=null||drive!=null?Math.Min(170,height/3):drag==null?87:110;
            int side=Math.Min(234,width/3),half=(height-top-64)/2;
            photo.SetBounds(14,top,width-side-36,half*2);
            if(signal!=null)photo.Paint+=(sender,e)=>signal.DrawNumbers(e.Graphics,photo.ClientSize);
            var originalTitle=new Label{Text="原标记",AutoSize=true,Location=new Point(width-side-14,top)};
            var currentTitle=new Label{Text=choosing?"当前命中 · 无标线":follow!=null?"预演时的位置":drag==null?"当前命中 · 无标线":"拖动起点 · 当前",AutoSize=true,Location=new Point(width-side-14,top+half)};
            var oldView=new PictureBox{Image=original,SizeMode=PictureBoxSizeMode.Zoom,BackColor=ink,AccessibleName="原标记放大"};
            var newView=new PictureBox{Image=found,SizeMode=PictureBoxSizeMode.Zoom,BackColor=ink,AccessibleName="当前目标放大"};
            oldView.SetBounds(width-side-14,top+26,side,half-32);newView.SetBounds(width-side-14,top+26+half,side,half-32);
            var label=new TextBox{ReadOnly=true,Multiline=true,ScrollBars=ScrollBars.Vertical,BackColor=dialog.BackColor,BorderStyle=BorderStyle.None,
                Text="窗口 A · "+sharedScene.Canvas.App.RelationLabel()+Environment.NewLine+(choosing?"蓝框信号 → 同号绿标；看同号橙框核对变化。右侧切换只供看图，实际由信号选择。按键目标须已聚焦。":"目标："+patch.Label+"。绿色十字："+(drive==null?Surface.InputLabel(gesture)+"，限一次。橙框核对变化。":drive.Description))+
                    (drag==null?"":" 终点："+drag.Destination.Label+"。只在同一子窗口内分段移动，中途停止仍可能改变内容。")+
                    (follow==null?"":(follow.Tap?" 青框内三帧连续唯一且移动小才会单击一次。十字只表示预演位置。限 "+follow.Duration+" 毫秒。":" 青框内按图案移动悬停，最长 "+follow.Duration+" 毫秒或 120 次，不点击。")+"失焦、丢失、越界或 Esc 停止。"+(follow.Stop==null?"":" 橙框停止："+follow.Stop.Label))+
                    (multi||choosing||follow!=null||drag!=null||gesture=="tap"||gesture=="secondary"||gesture.StartsWith("wheel")?"":" 按键发送给该处已聚焦的子窗口，请确认输入焦点。")+
                    (signal==null?"":Environment.NewLine+signal.Label)+(String.IsNullOrEmpty(when)?"":Environment.NewLine+"执行前："+when)};
            int textY=9;
            if(multi){
                dialog.Text="反馈序列 · 窗口 A · 一次确认全部 "+drive.Limit+" 项";
                var summary=new Label{Font=Font,UseMnemonic=false,AutoSize=false,Text=
                    (drive.Series.Multiple?"@数字对应绿框，统一核对主橙框。右侧为主标记。":"启动：")+(signal==null?"确认后开始":signal.StartSummary)+Environment.NewLine+drive.Series.Overview};
                int lines=TextRenderer.MeasureText(summary.Text,Font,new Size(width-42,500),TextFormatFlags.WordBreak|TextFormatFlags.NoPrefix).Height+8;
                if(textY+lines+Math.Max(48,2*Font.Height)>top-4){
                    label.Text=summary.Text+Environment.NewLine+label.Text;summary.Dispose();
                }else{summary.SetBounds(18,textY,width-36,lines);dialog.Controls.Add(summary);textY+=lines;}
                label.AccessibleName="逐项反馈条件和启动阈值，可滚动核对";
            }
            label.SetBounds(18,textY,width-36,top-textY-4);
            var no=new Button{Text="返回",DialogResult=DialogResult.Cancel};no.SetBounds(width-316,height-52,106,37);
            var yes=new Button{Text=follow!=null?(follow.Tap?"确认跟踪并单击一次":"确认限区悬停"):signal!=null&&signal.UsesSound?"下一步：核对声音":choosing?"确认分支并等待":multi?(signal==null?"确认序列 · "+drive.Limit+" 项":"确认 "+drive.Limit+" 项并等待"):drive!=null?(drive.Hold?"确认限时按住":"确认反馈步进"):signal!=null?"确认并等待信号":drag!=null?"确认拖动一次":"确认并执行一次",DialogResult=DialogResult.OK,BackColor=green,ForeColor=Color.White,FlatStyle=FlatStyle.Flat};
            yes.SetBounds(width-196,height-52,182,37);
            dialog.Controls.AddRange(new Control[]{label,photo,originalTitle,currentTitle,oldView,newView,no,yes});dialog.CancelButton=no;dialog.ActiveControl=no;detail=dialog;
            Bitmap extraOriginal=null,extraCurrent=null;
            try{
                if(choosing){
                    originalTitle.Visible=false;var options=signal.Choice.Actions;
                    var picker=new ComboBox{DropDownStyle=ComboBoxStyle.DropDownList,AccessibleName="查看各分支原标记和当前命中",DropDownWidth=Math.Min(width-30,540)};
                    picker.SetBounds(width-side-14,top,side,26);
                    foreach(var entry in options)picker.Items.Add("原图 "+entry.Number+" · "+entry.Mark.Label);
                    picker.SelectedIndexChanged+=(sender,e)=>{
                        if(picker.SelectedIndex<0)return;
                        var entry=options[picker.SelectedIndex];
                        signal.Choice.Highlight=entry.Number;photo.Invalidate();
                        oldView.Image=original;newView.Image=found;
                        if(extraOriginal!=null){extraOriginal.Dispose();extraOriginal=null;}
                        if(extraCurrent!=null){extraCurrent.Dispose();extraCurrent=null;}
                        if(entry.Mark!=patch){
                            extraOriginal=entry.Mark.Original();extraCurrent=clean.Clone(entry.Box,clean.PixelFormat);
                            oldView.Image=extraOriginal;newView.Image=extraCurrent;
                        }
                        currentTitle.Text="当前图 "+entry.Number+" · 无标线";
                    };
                    dialog.Controls.Add(picker);picker.SelectedIndex=Array.FindIndex(options,o=>o.Mark==patch);
                    int offset=picker.Height+4;oldView.SetBounds(picker.Left,top+offset,side,Math.Max(1,half-offset-5));
                }
                return dialog.ShowDialog(this)==DialogResult.OK&&Current(rev);
            }finally{
                FinishDialog(dialog);oldView.Image=null;newView.Image=null;
                if(extraOriginal!=null)extraOriginal.Dispose();if(extraCurrent!=null)extraCurrent.Dispose();
            }
        }
    }
    async void ReviewCanvas(SharedScene scope,string request,CanvasPatch patch,CanvasState.Reading read,Rectangle box,string before,string when,int rev,string gesture,CanvasSignal signal,CanvasDrag drag,CanvasPursuit follow,CanvasDrive drive,bool checkFile){
        LocalFileComparison selectedFile=null;
        var canvas=scope.Canvas;var app=canvas.App;var area=patch.ResultArea(box);
        var dropBox=canvas.Drop==null?Rectangle.Empty:read.Boxes[canvas.Drop.Id];
        IntPtr dropChild=IntPtr.Zero;bool usedSystem=false;
        string status="cancelled",message="已退回提议，未执行。",issue=null;bool started=false,entered=false;
        int stopAt=Surface.EscapeGeneration;bool monitoring=false;
        var escape=new System.Windows.Forms.Timer{Interval=35};
        escape.Tick+=(sender,args)=>{if(monitoring&&sharedScene==scope&&canvasReview==request)Surface.SignalStop();};
        Func<bool> activeRequest=()=>ValidScene(scope)&&canvasReview==request&&Current(rev)&&
            (!monitoring||Surface.EscapeGeneration==stopAt);
        Func<bool> live=()=>activeRequest()&&!HasWords;
        try{
            if(!live()||busy||building||detail!=null||!String.IsNullOrWhiteSpace(editor.Text)||read.Pixels.Age>3000)return;
            entered=true;building=true;Buttons();
            State("review","核对窗口 A 的目标、位置、范围与反馈。返回可取消本次提议。");
            if(canvas.SystemMode){
                if(checkFile){
                    State("review","请选择原文件；取消文件选择会结束共享。文字核对可选。");
                    selectedFile=await SelectEvidenceFile(rev,scope,live);building=true;
                    if(selectedFile==null||!live())return;
                }
                if(!ConfirmSystem(canvas,read,patch,box,gesture,rev)||!live())return;
                usedSystem=true;
            }else if(!ConfirmCanvas(read.Pixels,box,patch,when,rev,gesture,signal,drag,follow,drive)||!live())return;
            if(signal!=null&&signal.UsesSound){
                var soundInfo="窗口 A："+app.RelationLabel()+Environment.NewLine+signal.Label+Environment.NewLine+
                    "只在本机检测输出音量。不会读取麦克风或其他进程的系统混音。浏览器同进程树内的其他标签页、子进程也可能触发。"+Environment.NewLine+
                    "音量上升不能证明是哪种提示音。不同意或设备不可用时停止，不改成纯画面触发。"+Environment.NewLine+
                    "达到条件后："+(signal.Choice!=null?"按上述分支只选一项。":(drive==null?Surface.InputLabel(gesture):drive.Description)+" · "+patch.Label+(drag==null?"":" → "+drag.Destination.Label));
                if(!Confirm("仅本次 · 应用声音","允许限时检测这个应用进程树的输出？检测到信号后仅执行已核对的动作范围。",soundInfo,"允许声音并等待")||!live())return;
            }
            if(follow!=null&&follow.Tap&&(!Confirm("仅此一次 · 跟踪单击","确认允许在青框内重新定位并单击？",
                "按当前观察位置单击一次，不能保证运动物体的原身份。请核对青框内没有其他可混淆对象。","允许跟踪单击")||!live()))return;
            stopAt=Surface.EscapeGeneration;monitoring=true;escape.Start();
            status="unsent";message="现场已变化或本次提议已撤回，未执行。";
            string lease=scope.Id;
            var permission=await Exchange(rev,new{action="scene-check",lease,id=request,preflight=true},"无法核对本次提议。");
            object active;if(!live()||!permission.TryGetValue("active",out active)||!true.Equals(active))return;
            if(!live())return;
            State("reading","正在定位原窗口与标记，尚未派发。Esc 停止并关闭共享。");
            if(!app.FrontCanvas()){message="无法切到原窗口。请保持窗口可见，再重新观察。";return;}
                if(!await PulseReady.UntilAsync(live,()=>app.ActiveCanvas&&app.EnabledNow,130))return;
            var checkedScene=await canvas.Stable(scope,activeRequest);Rectangle current=Rectangle.Empty;
            bool targetOk=follow!=null?checkedScene.Items.Length==1&&checkedScene.Tracked(patch.Id,out current)&&follow.Bounds.Contains(current):
                checkedScene.Stamp==read.Stamp&&checkedScene.Boxes.TryGetValue(patch.Id,out current)&&current==box;
            if(!live()||!targetOk||
               !app.ActiveCanvas||!read.Pixels.SameSize(checkedScene.Pixels)||read.Pixels.Change(checkedScene.Pixels,area)>.01){
                issue="target-changed";message="目标位置或结果区已变，原提议已失效。请重新观察。";return;
            }
            if(follow!=null){
                if(app.SignalTarget(checkedScene.Pixels,box)!=app.SignalTarget(checkedScene.Pixels,current))throw new SignalIssue("track-owner","图案已换到其他子窗口。");
                box=current;
            }
            if(follow!=null&&follow.Stop!=null&&follow.Stop.State(checkedScene.Pixels)!=0)throw new SignalIssue("drive-gate","停止条件已变化。");
            if(drive!=null)drive.Before(checkedScene.Pixels);
            var child=app.SignalTarget(checkedScene.Pixels,box);
            if(canvas.Drop!=null){
                Rectangle dest;
                if(!checkedScene.Boxes.TryGetValue(canvas.Drop.Id,out dest)||dest!=dropBox||!read.Other.SameSize(checkedScene.Other)||
                    read.Other.Change(checkedScene.Other,canvas.Drop.ResultArea(dropBox))>.01)throw new SignalIssue("target-changed","落点窗口发生变化。");
                canvas.Other.ScreenTarget(checkedScene.Other,dropBox,out dropChild);
            }
            if(drive!=null)app.CheckSeries(drive.Series,checkedScene.Pixels,true);
            if(drag!=null){
                Rectangle dest;
                if(!checkedScene.Boxes.TryGetValue(drag.Destination.Id,out dest)||dest!=drag.End||app.SignalTarget(checkedScene.Pixels,dest)!=child)
                    throw new SignalIssue("target-changed","拖动终点变化或跨越子窗口。请重新标记。");
            }
            if(signal!=null){
                if(signal.Choice!=null)signal.Choice.CheckTargets(app,checkedScene.Pixels,checkedScene.Boxes,true);
                if(signal.State(checkedScene.Pixels)!=0)throw new InvalidOperationException("初始状态已变，未开始等待。");
                State("signal","已确认："+(drive==null?Surface.InputLabel(gesture):drive.Caption)+"。"+signal.Label);
                emit(new{kind="flow-scene-progress",lease,id=request,status="waiting-signal",timing=signal.Timing(0)});
                await Task.Run(()=>signal.Watch(app,activeRequest));
                if(!live()||!signal.Fresh()||!app.ActiveCanvas||Surface.SignalStop())throw new OperationCanceledException();
                if(signal.Choice!=null){
                    var winner=signal.Choice.Winner;
                    if(winner==null||winner.Mark==null||winner.Child==IntPtr.Zero)throw new SignalIssue("branch-target","未选中可执行的分支。");
                    gesture=winner.Gesture;patch=winner.Mark;box=winner.Box;area=winner.Effect;child=winner.Child;
                    notice.Text="已选 "+winner.Caption+"。正在复核窗口与信号。";
                }
            }
            var check=await Exchange(rev,new{action="scene-check",lease,id=request},"无法核对本次提议。");
            if(!live()||!check.TryGetValue("active",out active)||!true.Equals(active))return;
            var journal=FlowStore.Journal(check,request);
            busy=true;building=false;Buttons();
            string branch=signal!=null&&signal.Choice!=null?signal.Choice.Winner.Caption+"。":"";
            RememberSceneResult(request,"窗口 A · "+app.RelationLabel()+Environment.NewLine+branch+"目标："+patch.Label+" · "+(drive==null?Surface.InputLabel(gesture):drive.Description)+"。请检查原窗口是否达成预期，不能只看颜色变化。");
            State("running",(drive==null?Surface.InputLabel(gesture):drive.Caption)+"，正在复核目标与反馈区。Esc 停止并结束共享。");
            if(drive!=null){
                drive.Progress=(number,stats)=>{
                    if(!activeRequest())return;
                    emit(new{kind="flow-scene-progress",lease,id=request,status="driving",timing=stats});
                    string progress=drive.Series==null?"已尝试 "+number+" / "+drive.Limit+" 步，等待橙框稳定。":
                        drive.Series.Settled==number?"第 "+number+" 项反馈达标。":
                        "第 "+number+" / "+drive.Limit+" 项 · "+Surface.InputLabel(drive.Series.Parts[number-1].Gesture)+"，等待橙框反馈。";
                    int seen=drive.Series==null?0:drive.Series.Settled;
                    string label=drive.Series==null?progress:progress+" 已尝试 "+number+" 项，已见反馈 "+seen+" 项。";
                    try{BeginInvoke(new Action(()=>{
                        if(activeRequest()&&busy)State("running",label+" Esc 停止。",seen,drive.Series==null?0:drive.Limit,
                            drive.Series==null?"canvas-active":"canvas-sequence");
                    }));}
                    catch(InvalidOperationException){ }
                };
            }
            emit(new{kind="flow-scene-progress",lease,id=request,status="started",timing=signal==null?null:signal.Timing(0)});
            var outcome=await Task.Run(()=>{
                using(FlowStore.Lock()){
                    if(!ValidScene(scope)||!Current(rev)||!app.ActiveCanvas)throw new OperationCanceledException();
                    Func<bool> currentRequest=()=>activeRequest()&&!Surface.SignalStop()&&
                        (started||signal==null||signal.Fresh());
                    var final=canvas.Read(scope,currentRequest);Rectangle actual;
                    if(!final.Boxes.TryGetValue(patch.Id,out actual)||
                        (follow==null?final.Stamp!=read.Stamp||actual!=box:final.Items.Length!=1||!follow.Accept(box,actual))||
                        read.Pixels.Change(final.Pixels,area)>.01||checkedScene.Pixels.Change(final.Pixels,area)>.01||!currentRequest())
                        throw new SignalIssue("target-changed","临近派发时界面已变化，未执行。");
                    if(drive!=null){drive.Before(final.Pixels);app.CheckSeries(drive.Series,final.Pixels,false);}
                    if(signal!=null&&signal.State(final.Pixels)!=1)throw new SignalIssue("target-changed","信号未持续到动作前，已取消。");
                    if(journal!=null)FlowStore.AdvanceGraph(journal,request);
                    var ticket=FlowStore.BeginCanvas(before,patch.Id+"/"+read.Stamp,request,gesture,drive,signal!=null&&signal.Choice!=null?signal.Choice.Picked:0);
                    try{
                        if(signal!=null||drag!=null){
                            var latest=canvas.Read(scope,currentRequest);Rectangle dest;
                            if(latest.Stamp!=final.Stamp||signal!=null&&signal.State(latest.Pixels)!=1||latest.Pixels.Change(final.Pixels,area)>.01||
                               drag!=null&&(!latest.Boxes.TryGetValue(drag.Destination.Id,out dest)||dest!=drag.End))
                                throw new SignalIssue("target-changed","临近派发时信号或结果区已变。");
                            if(signal!=null&&signal.Choice!=null)signal.Choice.CheckTargets(app,latest.Pixels,latest.Boxes,false);
                            final=latest;
                        }
                        if(canvas.SystemMode){
                            Rectangle dest;
                            if(canvas.Drop!=null&&(!final.Boxes.TryGetValue(canvas.Drop.Id,out dest)||dest!=dropBox||
                               !read.Other.SameSize(final.Other)||read.Other.Change(final.Other,canvas.Drop.ResultArea(dropBox))>.01))
                                throw new SignalIssue("target-changed","落点或对应窗口已变化。");
                            try{
                                if(selectedFile!=null)selectedFile.Check(currentRequest);
                                app.SystemGesture(gesture,final.Pixels,patch,actual,child,canvas.Other,final.Other,canvas.Drop,dropBox,dropChild,currentRequest,()=>{started=true;});
                            }finally{
                                if(started){patch.Used=true;if(canvas.Drop!=null)canvas.Drop.Used=true;}
                            }
                        }else if(drive!=null){
                            try{app.DriveInput(drive,patch,final.Pixels,box,child,signal,currentRequest,()=>{
                                if(signal!=null)signal.LagMs=Math.Max(0,(int)(FlashCamera.Clock()-signal.Fired));
                                started=true;
                            });}finally{
                                if(started){
                                    patch.Used=true;
                                    if(drive.Series!=null)foreach(var p in drive.Series.Parts.Take(drive.Count))p.Mark.Used=true;
                                }
                            }
                            if(!started)throw new SignalIssue(drive.Issue??"drive-interrupted","首项条件已变化。请重新核对序列。");
                        }else if(follow!=null){
                            if(app.SignalTarget(final.Pixels,actual)!=child)throw new SignalIssue("track-owner","目标离开原子窗口，未悬停。");
                            try{app.FollowMark(follow,final.Pixels,actual,child,currentRequest,()=>{started=true;});}
                            finally{if(started)patch.Used=true;}
                        }else{
                            app.SignalInput(final.Pixels,box,child,gesture,drag,signal,currentRequest,()=>{
                                if(signal!=null)signal.LagMs=Math.Max(0,(int)(FlashCamera.Clock()-signal.Fired));
                                started=true;patch.Used=true;
                            });
                        }
                        if(drive!=null&&drive.Series!=null)ticket.CanvasInput=drive.Caption+" · "+drive.Attempts;
                        FlowStore.Finish(ticket,"dispatched");
                        return Tuple.Create(ticket,final.Pixels);
                    }catch(Exception error){
                        if(!started)FlowStore.Finish(ticket,"unsent");
                        else if(drive!=null&&drive.Series!=null&&ticket.State=="pending"){
                            // Keep the original unresolved ticket. A failed receipt write
                            // must not hide an input or release error.
                            var stop=error as SignalIssue;
                            string reason=stop!=null&&stop.Code=="drive-release"?"释放未确认":
                                stop!=null&&stop.Code=="veto"?"禁止色":stop!=null&&stop.Code=="drive-anchor"?"锚点变化":
                                drive.Reason=="timeout"?"超时":"已中断";
                            ticket.CanvasInput=drive.Caption+" · "+drive.Attempts+" · "+reason+"，结果未确认";
                            try{FlowStore.Finish(ticket,"pending");}catch(Exception){drive.NoteMissing=true;}
                        }
                        throw;
                    }
                }
            });
            status="unknown";message=follow!=null&&follow.Tap?"已尝试跟踪单击。请核对原应用的实际结果。":follow!=null?(follow.Reached?"已见橙框停止信号。":"")+"已结束限区悬停（"+follow.Moves+" 次位置消息）。请核对实际结果，不会再次发送。":"已向原窗口发送一次动作，未确认结果。请按原号核对，不能自动重发。";
            if(branch.Length>0)message=branch+message;
            if(drive!=null){message=drive.Report;issue=drive.Issue;RememberSceneResult(request,drive.Review(message));}
            if(canvas.SystemMode){
                string localReceiptHint="本机记录 "+outcome.Item1.Run.Substring(0,8)+"。"+(canvas.Drop==null?"请检查 A 的实际结果":"请检查 A 原件和 B 落点")+"，再回 Pulse 点「待核对上次」。不要重发。";
                message="已尝试系统输入。"+localReceiptHint;
                if(selectedFile!=null)message+=await ReadFileOutcome(selectedFile,request,scope,live);
                if(canvas.Drop!=null&&live()){
                    var after=await Task.Run(()=>canvas.Other.CanvasRead());
                    await Task.Delay(140);if(!live())return;
                    var repeat=await Task.Run(()=>canvas.Other.CanvasRead());
                    var areaB=canvas.Drop.ResultArea(dropBox);
                    if(live()&&read.Other.SameSize(after)&&after.SameSize(repeat)&&after.Change(repeat,areaB)<.01&&
                       read.Other.Change(after,areaB)>=.04&&read.Other.Change(repeat,areaB)>=.04)
                        message="B 橙框两次读到稳定变化，未判成功。"+localReceiptHint;
                }
                RememberSceneResult(request,Surface.SystemCaption(gesture)+"。"+message);return;
            }
            if(!live())return;
            var baseline=canvas.LastTap=new CanvasState.Evidence{Token=patch.Id+"/"+read.Stamp,Request=patch.Id,
                Reference=FlowStore.Ref(outcome.Item1),Baseline=outcome.Item2,Area=area};
            if(await canvas.CheckFeedback(baseline,live,5)){
                status="visual-change";message=branch+(drive==null?"":drive.Report)+"结果区有稳定变化。点「核对上次」确认实际效果。";
            }
        }catch(Exception ex){
            var failure=ex as SignalIssue;if(failure!=null)issue=failure.Code;
            if(started){
                if(drag!=null)issue=drag.ReleaseUncertain?"release-uncertain":"partial-drag";
                status="unknown";
                message=drag!=null&&drag.ReleaseUncertain?"未确认原窗口收到松开消息。请先检查原应用是否仍处于拖动状态，再核对上次结果。不会重拖。":
                    (drag==null?"操作可能已发出。":"拖动可能只完成一部分。")+"请在原应用核对上次结果，不会重试。";
                if(signal!=null&&signal.Choice!=null&&signal.Choice.Winner!=null)message=signal.Choice.Winner.Caption+"。"+message;
                if(follow!=null)message=Reason(ex)+(follow.Tap?" 跟踪单击结果不明，核对原号，不重发。":" 已停止跟随，可能已产生悬停效果。请核对上次，未点击。");
                if(drive!=null){
                    if(issue==null)issue="drive-interrupted";
                    message=drive.Attempts+"。"+Reason(ex)+" 请核对上次，不再继续。";
                }
                if(issue=="drive-release"){
                    if(drive!=null)drive.Halt("interrupted");
                    message="未确认原窗口收到释放消息。请先检查按键或鼠标是否仍按住，再核对上次；不得重发。"+(drive==null?"":drive.Attempts+"。");
                }
                if(drive!=null&&drive.NoteMissing)message+=" 原号未能补记中断进度，请直接核对原窗口。";
                if(drive!=null||issue=="drive-release")RememberSceneResult(request,drive==null?message:drive.Review(message));
                if(follow!=null||drag!=null&&drag.ReleaseUncertain)RememberSceneResult(request,message);
            }
            else message=Reason(ex)+" 本次未执行。";
        }finally{
            escape.Stop();escape.Dispose();
            bool escaped=monitoring&&Surface.EscapeGeneration!=stopAt;monitoring=false;
            if(canvasReview==request){canvasReview=null;if(entered){busy=false;building=false;}
                if(!ended){
                    int moves=drag==null?0:drag.Moves;
                    object timing=drive!=null?drive.Timing(signal):follow!=null?follow.Timing():signal!=null?signal.Timing(moves):drag==null&&issue==null?null:new{frames=0,waitMs=0,lagMs=-1,moves};
                    emit(new{kind="flow-scene-progress",lease=scope.Id,id=request,status,timing,issue});
                    if(!started&&sharedScene!=scope)message=checkFile?"共享已结束，未执行本步。请重新共享原窗口并核对任务。":"共享已结束，本步未执行。";
                    else if(follow!=null&&!started)message+=" 本步暂停。如需换标记，请结束画面、重新共享窗口 A，只标一项后修订。";
                    else if((signal!=null||drag!=null||drive!=null)&&!started)message+=" 本步暂停，请先修订再观察。图案已变时须重新标记。";
                    if(usedSystem&&!escaped&&sharedScene==scope){EndScene("");message="本次系统输入共享已结束。"+message;}
                    if(escaped&&sharedScene==scope){
                        EndScene("");message="检测到 Esc，已结束共享。"+(started?"请按原号核对已尝试项。":"未发出输入。")+message;
                    }
                    RefreshTicket();State(status=="unknown"||status=="visual-change"?"uncertain":escaped?"stopped":"ready",message,
                        0,0,status=="visual-change"?"canvas-feedback":null);
                }
            }
        }
    }
}
