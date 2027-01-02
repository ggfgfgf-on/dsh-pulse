using System;
using System.Linq;
using System.IO;
using System.Text;
using System.Drawing;
using System.Diagnostics;
using System.Globalization;
using System.Windows.Forms;
using System.Speech.Recognition;
using System.Web.Script.Serialization;
using System.Threading.Tasks;
using System.Collections.Generic;

sealed partial class Studio : Form {
    readonly bool useClock;
    bool modelPixels,modelOff,modelWantsRgb,timerFallback; string modelPacing="";
    const string ModelOffHint="固定预览 · /pulse model auto 重新启用。";
    string ModelIntro(){
        return modelOff?ModelOffHint:(modelWantsRgb?"本机 48×32 缩略图":"本机亮度格")+" · 列出窗口 → 选择 → 仅预览所选窗口。";
    }
    public bool ModelPanel {get;set;}
    bool holdPreview;
    int sequence, activeFrame; int[] previousFrame;
    long startedAt, refill; double credit=3; int requestedPeriod=125;
    bool AllowFrame(long now){
        if(!useClock)return true;
        credit=Math.Min(3,credit+Math.Max(0,now-refill)/80.0);refill=now;
        if(credit<.999999)return false;credit-=1;return true;
    }
    readonly bool online;
    readonly JavaScriptSerializer json=new JavaScriptSerializer{MaxJsonLength=8*1024*1024};
    readonly Stopwatch time=Stopwatch.StartNew();
    readonly Timer tick=new Timer{Interval=16};
    readonly ComboBox sources=new ComboBox(), items=new ComboBox();
    readonly PictureBox image=new PictureBox();
    readonly TextBox input=new TextBox();
    readonly CheckBox cloud=new CheckBox(), share=new CheckBox(), mic=new CheckBox(), identityPreview=new CheckBox();
    readonly Label info=new Label(), telemetry=new Label(), tip=new Label(), title=new Label(), request=new Label(), voice=new Label();
    readonly Button commit=new Button(),back=new Button();
    readonly WarmRead warm=new WarmRead();
    bool verifying;
    readonly Arena arena=new Arena();
    SpeechRecognitionEngine speech;
    readonly Label sensing=new Label();
    Surface win; Bitmap last; Point? marker;
    List<Surface.Target> rows=new List<Surface.Target>();
    Surface.Target pending; string argument="", goal="", mode="lab", stage="idle", receipt="";
    volatile int id; volatile bool closing;
    int turns, modelMs=-1; bool waiting, grabbing, applying, reading, heardActive;
    int[] fingerprint; long askTime, nextGrab, deadline, lastStatus;
    readonly Color dark=Color.FromArgb(24,41,61), accent=Color.FromArgb(11,115,103);
    static string TrimText(string text,int max){return text.Length>max?text.Substring(0,max-1)+"…":text;}
    void Put(Control c,int x,int y,int w,int h,string label){
        c.SetBounds(x,y,w,h);c.Text=label;Controls.Add(c);
        var l=c as Label; if(l!=null){l.TextAlign=ContentAlignment.MiddleLeft;l.AutoEllipsis=true;l.UseMnemonic=false;}
    }
    void ButtonAt(Button b,int x,int y,int w,string label,Action handler,bool primary){
        b.FlatStyle=FlatStyle.Flat; b.FlatAppearance.BorderSize=0;
        b.BackColor=primary?accent:Color.FromArgb(226,234,242); b.ForeColor=primary?Color.White:dark;
        b.Click+=(s,e)=>handler();Put(b,x,y,w,34,label);
    }
    void Btn(int x,int y,int w,string label,Action handler){ButtonAt(new Button(),x,y,w,label,handler,false);}
    void Send(object e){if(!closing)lock(json)Console.WriteLine(json.Serialize(e));}
    void Status(string text,string next){
        info.Text=text; stage=next;
        Send(new {kind="state",mode=mode,stage=stage,mic=speech!=null,
            binding=useClock && win!=null ? win.AudioOwner() : null});
    }
    public Studio(bool dsh,bool clock=false,bool precise=false,bool modelPanel=false){
        ModelPanel=modelPanel;
        online=dsh;useClock=clock; Text="Pulse   /   实时操控"; StartPosition=FormStartPosition.CenterScreen;
        Font=new Font("Microsoft YaHei UI",10); ForeColor=dark;BackColor=Color.FromArgb(247,249,252);
        ClientSize=new Size(726,712); FormBorderStyle=FormBorderStyle.FixedSingle; MaximizeBox=false;
        KeyPreview=true; AutoScaleMode=AutoScaleMode.None;
        title.Font=new Font(Font.FontFamily,15,FontStyle.Bold);Put(title,18,10,198,36,"Pulse    实时操控");
        Btn(218,10,111,"连续任务",()=>OpenDesk());
        Put(mic,342,12,136,30,"本地中文语音");
        ButtonAt(back,490,10,98,"回到测试",Lab,false);
        var stop=new Button(); ButtonAt(stop,596,10,112,"停止  Esc",Stop,true);stop.BackColor=Color.FromArgb(177,55,55);
        Put(sources,18,57,425,32,"");sources.DropDownStyle=ComboBoxStyle.DropDownList;
        sources.SelectedIndexChanged+=(s,e)=>{
            var selected=sources.SelectedItem as Surface;
            if(win==null){if(selected!=transferTarget){sourceFields=null;transferTarget=null;}return;}
            if(selected==win)return;
            var pin=sourceFields;
            Lab();
            if(pin!=null && pin.Fresh && selected!=null && pin.Window!=selected){
                sourceFields=pin;transferTarget=selected;
                Status("已切换。请预览并读目标控件，跨窗核对只可使用一次。","select");
            }else Status("已切换选择，旧预览和分镜已清除。请点「仅预览所选窗口」。","select");
        };
        Btn(453,54,105,"列出窗口",ListWindows);Btn(566,54,142,"仅预览所选窗口",Bind);
        image.SizeMode=PictureBoxSizeMode.Zoom;image.BackColor=Color.FromArgb(17,28,43);
        Put(image,18,99,690,304,""); image.Paint+=(s,e)=>PaintMarker(e.Graphics);
        SetupFollowPicker();
        image.MouseDown+=(s,e)=>{
            if(win!=null || arena.Enabled)return; float k=image.Height/320f;
            int x=(int)((e.X-(image.Width-k*640)/2)/k); if(x>=0 && x<640)arena.Click(new Point(x,(int)(e.Y/k)));
        };
        Put(telemetry,18,405,690,30,"");telemetry.ForeColor=accent;
        Put(sensing,18,405,690,30,"");sensing.ForeColor=accent;sensing.Visible=false;sensing.BringToFront();
        Put(items,18,442,336,30,"");items.DropDownStyle=ComboBoxStyle.DropDownList;
        Btn(364,439,98,"读控件",delegate{Read(false);});
        Btn(474,439,111,"跟踪绿色",delegate{LocalTrack(true);});Btn(596,439,112,"跟踪橙色",delegate{LocalTrack(false);});
        Put(cloud,18,478,240,30,"模型规划（文字与控件名）");
        Put(share,268,478,245,30,"附图（交给 DSH 保存并发送）");
        Put(voice,514,478,194,30,"");voice.ForeColor=accent;
        cloud.Enabled=dsh; share.Enabled=false;
        Put(identityPreview,18,508,200,30,"只读核对记录（实验）");identityPreview.Visible=false;
        cloud.CheckedChanged+=(s,e)=>{mic.Checked=false;Stop();share.Enabled=cloud.Checked && !identityPreview.Checked;if(!cloud.Checked)share.Checked=false;
            Status(identityPreview.Checked?(cloud.Checked?"模型只判断核对意图。发送输入文字、状态、控件类型和临时引用，不附图。":"仅在本地核对所选记录。") :
                cloud.Checked?"模型模式 · 口述或输入的非本地命令及控件名会发送给当前会话模型。":"仅本地操作。","idle");};
        identityPreview.CheckedChanged+=(s,e)=>IdentityChanged();
        items.SelectedIndexChanged+=(s,e)=>{
            if(fields!=null){Cut();Status("控件选择已变化，已取消剩余填写。","stopped");return;}
            if(!identityPreview.Checked || items.SelectedIndex<0)return;
            Cut();Status("已改选，尚未核对。输入「核对所选记录」查看本次结果。","identity-selected");
        };
        share.CheckedChanged+=(s,e)=>Stop(); mic.CheckedChanged+=(s,e)=>ToggleVoice();
        Put(tip,18,508,690,30,"");
        Put(input,18,545,573,31,"");input.MaxLength=360;
        ButtonAt(new Button(),601,541,107,"发送  ↵",delegate{Submit(input.Text);},true);
        input.KeyDown+=(s,e)=>{ if(e.KeyCode==Keys.Enter){e.SuppressKeyPress=true; Submit(input.Text);} };
        KeyDown+=(s,e)=>{if(e.KeyCode==Keys.Escape){Stop();e.SuppressKeyPress=true;}};
        Put(request,18,582,550,63,"");request.ForeColor=dark;
        ButtonAt(commit,571,596,137,"确认这一步",Approve,true);commit.Enabled=false;commit.TabStop=true; commit.KeyDown+=(s,e)=>{if(e.KeyCode==Keys.Enter)e.SuppressKeyPress=true;};
        Put(info,18,652,690,48,""); info.ForeColor=accent;
        if(clock && precise){
            try{alarm=new PreviewAlarm(()=>Post(()=>PollPreview(true)));}
            catch(NotSupportedException){if(!ModelPanel)throw;timerFallback=true;}
        }
        tick.Tick+=(s,e)=>Step(); FormClosing+=(s,e)=>{closing=true;ClearFollow();DropStory();id++;tick.Stop();if(alarm!=null){alarm.Shutdown();alarm=null;}Quiet();ReleaseSpeech();};
        FormClosed+=(s,e)=>{tick.Dispose();image.Image=null;if(last!=null) last.Dispose();arena.Dispose();};
        Shown+=(s,e)=>{Lab();tick.Start();if(timerFallback)Status("高精度唤醒不可用，已使用普通计时。","timer-fallback"); Send(new{kind="ready"}); Task.Run((Action)ReadPipe);};
    }
    void Post(Action a){if(!closing && IsHandleCreated)try{BeginInvoke(a);}catch(InvalidOperationException){}}
    void ReadPipe(){
        try {
            var parser=new JavaScriptSerializer(); string line;
            var timing=new ProcessClock();
            while((line=Console.ReadLine())!=null){
                var packet=parser.Deserialize<Dictionary<string,object>>(line);
                if(timing.Reply(packet,time,Send))continue;
                object kind;if(packet.TryGetValue("kind",out kind)){
                    var current=desk;object stopId,lease;
                    if(current!=null){
                        if((string)kind=="stop"||(string)kind=="flow-stop")current.FenceProgram(null,null);
                        else if((string)kind=="flow-scene-cancel"&&packet.TryGetValue("id",out stopId)&&packet.TryGetValue("lease",out lease)&&stopId is string)
                            current.FenceProgram((string)stopId,lease as string);
                    }
                }
                if(packet.ContainsKey("kind")&&packet["kind"] as string=="flow-link-revoke"){
                    var active=desk;if(active!=null&&packet.ContainsKey("nonce"))active.RevokeLink(packet["nonce"] as string);continue;
                }
                Post(delegate{Accept(packet);});
            }
        }catch(Exception){}
        var openDesk=desk;if(openDesk!=null)openDesk.FenceProgram(null,null);
        Post(Close);
    }
    // Optional hooks keep the stand-alone instrumentation builds independent.
    partial void DropStory();
    partial void StoryStatus();
    partial void StoryRequest(Dictionary<string,object> data);
    partial void StoryPreview(int[] grid,double acquired,int generation);
    partial void FollowCommand(Dictionary<string,object> packet);
    partial void FollowPreview(Bitmap frame,double acquired);
    partial void FollowTick();
    partial void FastClockLost();
    partial void SetupFollowPicker();
    partial void SetFollowPreview(bool enabled);
    partial void FollowAcquiring(double acquired);
    partial void PaintFollow(Graphics g);
    partial void ClearFollow();
    void Cut(){
        turnGate.Reset();recognition.Cancel();
        sourceFields=null;transferTarget=null;
        SetFollowPreview(false);
        ClearFollow();
        DropStory();
        sensing.Visible=false;
        Quiet();
        activeFrame=0;previousFrame=null;requestedPeriod=125;
        modelPixels=false;modelPacing="";
        if(ModelPanel && win!=null)tip.Text=modelOff?ModelOffHint:"模型采样暂停 · 再点预览恢复，/pulse model off 停用。";
        id++; warm.Cancel(); heardActive=false; Send(new{kind="cut",id=id}); waiting=false;pending=null;fields=null;argument="";commit.Enabled=false;
        recordRequest=null;
        commit.Text="确认这一步";request.Text="";marker=null;deadline=0;fingerprint=null;image.Invalidate();
    }
    void Stop(){
        Cut();arena.Clear();heardActive=false;goal="";receipt="";
        Status("动作已停。"+(speech!=null?" 仍在监听，请取消语音勾选关麦。":" 麦克风已关。")+(win!=null?" 已撤销跟随和分镜。重新跟随前请再点「仅预览所选窗口」。":""),"stopped");
    }
    void Reset(){
        mic.Checked=false;Stop();win=null;mode="lab";image.Image=null;rows.Clear();items.Items.Clear();
        identityPreview.Checked=false;identityPreview.Visible=false;tip.SetBounds(18,508,690,30);
        if(last!=null)last.Dispose();last=null;
        if(share.Checked)share.Checked=false; if(cloud.Checked)cloud.Checked=false;
    }
    void Lab(){
        Reset();back.Text="回到测试";image.Image=arena.Frame;
        if(ModelPanel){tip.Text=ModelIntro();Status("仅本机调节预览节拍。无需开启麦克风、模型规划或附图。","idle");return;}
        tip.Text="离线测试：追绿色、换橙色、快一点、慢一点、停。也可用鼠标点选绿色圆盘。";
        Status(online?"默认离线。勾选模型规划后，其他自然语言指令交给当前会话模型。":"独立离线模式。通过 DSH 的 /pulse 使用模型规划。","idle");
    }
    void LocalTrack(bool green){if(win!=null){Cut();Status("请先回到测试。","idle");return;}Cut();arena.Track(green);Status(green?"像素跟踪 · 绿色":"像素跟踪 · 橙色","tracking");}
    void ListWindows(){
        if(win!=null)Lab();else Cut();
        sources.Items.Clear();foreach(var w in Surface.List()) sources.Items.Add(w);
        Status("请选择要在本地采集的窗口，然后点仅预览所选窗口。","select");
    }
    void Bind(){
        var pin=sourceFields;var selected=transferTarget;
        Cut();var w=sources.SelectedItem as Surface;
        if(w==null){Status("先列出窗口并选择一个目标。","idle");return;}
        Reset();back.Text="断开预览";win=w;mode="window";nextGrab=0;
        if(pin!=null && pin.Fresh && selected==w){sourceFields=pin;transferTarget=w;}
        identityPreview.Visible=true;tip.SetBounds(224,508,484,30);
        SetFollowPreview(true);
        tip.Text=ModelPanel&&modelOff?ModelOffHint:ModelPanel?"模型采样 · /pulse stats 查看状态，/pulse model off 停用。":useClock?"uniform precise 预览：回 DSH 输入 /pulse flash 红色圆形":"读控件后：定位右边第二个按钮、滚动到 65%、逐项填写。Esc 停止。";
        Status(ModelPanel&&modelOff?ModelOffHint:ModelPanel?"本地模型仅调整预览频率。/pulse models 查看路线，Esc 停止。":useClock?"仅看画面，无需读控件。回 DSH 输入 /pulse follow find 蓝色方块，或拖框后用 /pulse follow visual。Esc 停止。":"仅本地预览 · "+w+"。已关麦。","preview");
    }
    void PaintMarker(Graphics g){
        PaintFollow(g);
        var pic=image.Image;if(pic==null)return; var p=win==null ? arena.Cursor : marker; if(!p.HasValue)return;
        float k=Math.Min(image.Width/(float)pic.Width,image.Height/(float)pic.Height);
        float x=(image.Width-k*pic.Width)/2+p.Value.X*k,y=(image.Height-k*pic.Height)/2+p.Value.Y*k;
        using(var pen=new Pen(Color.White,2)){ g.DrawEllipse(pen,x-16,y-16,32,32);g.DrawLine(pen,x-21,y,x-10,y);g.DrawLine(pen,x+10,y,x+21,y); }
    }
    PreviewAlarm alarm;
    // The explicit fast lease owns the cadence only until its deadline or a cut.
    int fastRate,fastSlot,fastLimit,fastStride=1,fastTaken;long fastStart,fastSensor;
    void SetFastStride(int rate){
        if(fastRate!=60||rate!=15&&rate!=30&&rate!=60)return;
        fastStride=60/rate;requestedPeriod=(int)Math.Round(1000.0/rate);
        fastSlot=fastTaken+fastStride;nextGrab=fastStart+(fastSlot*1000L+59)/60;
        WakePreview();
    }
    void FastClock(int hz,int seconds=0){
        if(fastRate==0&&hz==0)return;
        fastRate=hz;fastLimit=hz*seconds;activeFrame=0;fastSlot=0;fastStart=time.ElapsedMilliseconds;
        fastStride=1;fastTaken=0;
        fastSensor=fastStart+80;
        nextGrab=fastStart+(hz==0?80:0);requestedPeriod=hz==0?80:(int)Math.Round(1000.0/hz);
        WakePreview();
    }
    void WakePreview(){
        if(alarm==null || win==null || closing || grabbing || holdPreview)return;
        double remain=nextGrab-time.Elapsed.TotalMilliseconds;
        if(!alarm.Arm(Math.Max(.5,remain))){
            alarm.Shutdown();alarm=null;
            if(fastRate>0)FastClockLost();
            Status("高精度计时器失效，已恢复普通预览。","timer-fallback");
        }
    }
    void PollPreview(bool woke){
        if(win==null || closing || grabbing || holdPreview)return;
        long now=time.ElapsedMilliseconds;
        if(now<nextGrab){if(woke)WakePreview();return;}
        if(fastRate>0){
            if(fastSlot>=fastLimit||(now-fastStart)*fastRate>=fastLimit*1000L)return;
            if(follow!=null&&follow.book!=null&&followReading){nextGrab=now+3;WakePreview();return;}
            // Skip missed slots instead of scheduling a catch-up burst.
            // An opt-in scene uses the lease clock directly. The second confirmation
            // starts no earlier than 55 ms. Give its predecessor up to 87 ms to finish.
            if(follow!=null&&follow.even&&fastSlot==1&&follow.samples==1&&follow.shown<=0&&now<fastStart+87){
                nextGrab=fastStart+87;WakePreview();return;
            }
            int lead=follow!=null&&follow.even?29:0;
            fastTaken=Math.Max(fastSlot,(int)((now-fastStart+lead)*fastRate/1000));
            if(fastTaken>=fastLimit)return;
            fastSlot=fastTaken+fastStride;
            nextGrab=fastStart+(fastSlot*1000L+fastRate-1)/fastRate-lead;
            startedAt=now;activeFrame=0;Grab();return;
        }
        if(!AllowFrame(now)){
            nextGrab=now+Math.Max(1L,(long)Math.Ceiling((1-credit)*80));
            WakePreview();return;
        }
        startedAt=now;activeFrame=0;nextGrab=now+125;Grab();
    }
    void Step(){
        if(sourceFields!=null && !sourceFields.Fresh){sourceFields=null;transferTarget=null;Status("跨窗来源已过期，请重新选择。","expired");}
        FollowTick();
        long now=time.ElapsedMilliseconds; if(pending!=null)commit.Text="确认  "+Math.Max(0,(deadline-now+999)/1000)+" s";
        if(deadline!=0 && now>deadline){
            if(identityPreview.Checked)PauseRecord(waiting?"模型响应超时":"本次核对结果已失效");
            else{Stop();Status("指令已过期，请重新下达。","expired");}
        }
        if(win==null){arena.Tick();image.Invalidate();}
        else PollPreview(false);
        if(now-lastStatus>=250){
            lastStatus=now;string stats=win==null?arena.Summary():"本地窗口  ·  "+TrimText(win.ToString(),31)+"   ·   "+
                (identityPreview.Checked?items.Items.Count+" 个记录控件":rows.Count+" 个可用控件");
            telemetry.Text=(modelPacing.Length>0?modelPacing:stats)+(useClock && win!=null?" · " + requestedPeriod + " ms" + (alarm!=null?" · 精准":""):"")+(modelMs>=0?"    首指令 "+modelMs+" ms":"");
            StoryStatus();
        }
    }
    async void Grab(){
        grabbing=true;var w=win; int generation=id;double acquired=ClockMs();
        FollowAcquiring(acquired);
        try {
            var lease=follow;
            var frame=await Task.Run(()=>CaptureWithTracks(w,lease,acquired));
            if(frame==null){
                if(lease!=null&&follow==lease&&generation==id&&!closing){
                    var failure=lease.evidenceFailure??"trackMarkers";
                    CloseFollowReport();Send(new{kind="follow-error",id,source=lease.source,reason=failure});
                }
                return;
            }
            if(lease!=follow&&lease!=null&&lease.book!=null){frame.Dispose();return;}
            if(closing||holdPreview||win!=w||generation!=id){frame.Dispose();return;}
            var old=last;last=frame;image.Image=last;if(old!=null)old.Dispose();
            if(useClock&&generation==id&&fastRate>0){
                FollowPreview(frame,acquired);
                // Do not grant extra frames to the story or sensor subscriptions.
                if(startedAt<fastSensor||!AllowFrame(startedAt))return;
                fastSensor=fastStart+((startedAt-fastStart)/80+1)*80;
            }
            var grid=(useClock || fingerprint!=null)?Pixels.Fingerprint(frame):null;
            if(useClock && generation==id){
                StoryPreview(grid,acquired,generation);
                if(fastRate==0)FollowPreview(frame,acquired);
                var delta=previousFrame==null?0:Pixels.Delta(previousFrame,grid);previousFrame=grid;
                string modelRgb=modelPixels?ModelPreview(frame):null;
                long now=time.ElapsedMilliseconds; activeFrame=++sequence;
                Send(new{kind="observe",seq=sequence,id=id,ms=now,delta=delta,pending=waiting||applying||reading||pending!=null,
                    workMs=now-startedAt,requestedPeriod,precise=alarm!=null,grid=Light(grid),modelRgb,acquired,sent=ClockMs()});
            }
            if(fingerprint!=null && Pixels.Delta(fingerprint,grid)>.09){
                bool retry=waiting && cloud.Checked && turns<3;Cut();
                if(retry){Status("画面突变，丢弃旧计划并重新观察。","refresh"); Read(true);}
                else Status("画面变化，旧计划已作废。","stale");
            }
        } catch(Exception e){if(!closing && win==w){Lab();Status("已断开："+e.Message,"error");}}
        finally{grabbing=false;WakePreview();}
    }
    async void Read(bool model){
        if(identityPreview.Checked){CheckRecord(true,null,false);return;}
        if(win==null){ if(model) Ask(); else Status("请先选择窗口并预览。","idle");return; }
        if(reading || applying){Status("上次读取或操作尚未结束，请稍后重试。","busy");return;}
        var pin=!model && transferTarget==win ? sourceFields : null;
        Cut(); int stamp=id;var w=win;reading=true;
        Status("正在读取目标窗口，随时可停止。","reading");
        try {
            var result=await Task.Run(()=>w.Read());
            if(closing || stamp!=id || win!=w)return;
            rows=result;items.Items.Clear(); foreach(var item in rows)items.Items.Add(item);
            if(rows.Count>0)items.SelectedIndex=0;
            if(pin!=null && pin.Fresh){
                sourceFields=pin;transferTarget=w;
                Status("已读目标控件。键入：跨窗核对 1,2 或 逐项转填 1,2，编号按来源顺序。","ready");return;
            }
            Status(ModelPanel&&!modelOff?"已读取控件。模型采样暂停，重新点预览恢复。":"已读取 "+rows.Count+" 个控件。非密码编辑框可输入：逐项填写 1=甲;2=乙。","ready");
            if(model) Ask();
        }catch(Exception e){if(stamp==id)Status("无法读取控件："+e.Message,"error");}
        finally{reading=false;}
    }
    void Ask(){
        if(identityPreview.Checked){PauseRecord("不可使用普通操作规划");return;}
        if(!online || !cloud.Checked || ++turns>3 || String.IsNullOrEmpty(goal)){Cut();Status("已达到本轮上限或模型规划关闭。","idle");return;}
        if(win!=null && last==null){Status("等待首帧后重试。","wait");return;}
        Cut();id++;waiting=true;askTime=time.ElapsedMilliseconds;deadline=time.ElapsedMilliseconds+20000;modelMs=-1;
        if(win!=null) fingerprint=Pixels.Fingerprint(last);
        var content=share.Checked?Pixels.Jpeg(win!=null?last:arena.Frame):null;
        Send(new{kind="ask",id=id,text=goal,mode=mode,controls=rows.Select(x=>x.ToString()).ToArray(),
            history=receipt,lab=win==null?(arena.Enabled?(arena.Green?"green":"orange"):"idle")+" speed "+arena.Speed:null,jpeg=content});
        Status("模型规划中 · "+turns+"/3。可改口、输入新任务或停止。","planning");
    }
    // Keep the list local. No model reply, recognition result, or stored skill can populate it.
    Surface.FieldList fields;
    Surface.FieldSource sourceFields;
    Surface transferTarget;
    async void CompareFields(string text,Surface.FieldSource pin,Surface destination){
        if(win==null || last==null || rows.Count==0 || verifying || reading || applying || cloud.Checked || mic.Checked || identityPreview.Checked){
            Status("请关麦和模型规划，预览所选窗口并先读取普通编辑框。","idle");return;
        }
        var w=win;var snapshot=rows.ToArray();int stamp=id;reading=true;
        try{
            if(text.StartsWith("对照来源 ")){
                var saved=await Task.Run(()=>new Surface.FieldSource(w,snapshot,text.Substring(5)));
                if(closing || stamp!=id || win!=w)return;
                sourceFields=saved;
                Status("已记下来源。60 秒内直接改选另一个窗口，预览并读控件。输入：跨窗核对 1,2。Esc 清除。","pinned");return;
            }
            if(pin==null || !pin.Fresh || destination!=w || !(text.StartsWith("跨窗核对 ") || text.StartsWith("逐项转填 "))){
                Status("无有效来源。先在来源窗口输入：对照来源 1,2。","idle");return;
            }
            bool transfer=text.StartsWith("逐项转填 ");
            string prompt="来源："+pin.Window+"\n"+String.Join("\n",pin.Targets.Select(v=>v.ToString()))+
                "\n目标："+w+"\n"+text+"\n仅限非敏感字段。"+(transfer?"逐项核对后才可能写入。":"只核对，不写入。");
            if(MessageBox.Show(this,prompt,"复核窗口和字段顺序",MessageBoxButtons.OKCancel,MessageBoxIcon.Information,MessageBoxDefaultButton.Button2)!=DialogResult.OK)return;
            if(stamp!=id || closing || win!=w)return;
            var list=await Task.Run(()=>new Surface.FieldList(w,snapshot,text.Substring(5),pin,()=>!closing && stamp==id));
            if(stamp!=id || closing || win!=w)return;
            if(list.Count==0)Status("各项当前相符。未写入，不证明保存或归属。","readback");
            else if(!transfer)Status("目标编辑框 "+list.Differences+" 与来源不同。未写入。本次来源已用完。","readback");
            else ShowField(list);
        }catch{if(stamp==id && !closing)Status("窗口、来源值或字段不可用。请核对现状并重新选取。","stale");}
        finally{reading=false;}
    }
    async void PlanFields(string value){
        if(win==null || last==null || reading || verifying || applying || rows.Count==0){
            Status("请先预览目标窗口，读取控件并核对编辑框编号。","idle");return;
        }
        var snapshot=rows.ToArray();var w=win;int stamp=id;reading=true;
        try{
            var prepared=await Task.Run(()=>new Surface.FieldList(w,snapshot,value));
            if(!closing && stamp==id && w==win)ShowField(prepared);
        }catch{if(!closing && stamp==id)Status("请核对 2–4 个不同的非密码编辑框、内容及编号。例：逐项填写 1=甲;2=乙。","idle");}
        finally{reading=false;}
    }
    void ShowField(Surface.FieldList plan){
        if(!plan.Live){Cut();Status("填写清单已过期。请核对已填项，再重新读取。","expired");return;}
        Preview(plan.Current,plan.Value);
        if(pending==null)return;
        fields=plan;
        request.Text="第 "+(plan.Index+1)+"/"+plan.Count+" 项 · "+request.Text;
        Status("仅确认当前字段。每次都会复核已填和待填字段。Esc 停止，不撤销已填项。","review");
    }
    static readonly string[] Interruptions={"停","停止","暂停","先停一下","不要继续","取消填写","先别动","取消操作"};
    internal static bool Interrupt(string words){
        string text=words.Trim().TrimEnd('。','！','!','.');
        return Interruptions.Contains(text) || String.Equals(text,"stop",StringComparison.OrdinalIgnoreCase);
    }
    async void LocateControl(string words){
        items.SelectedIndex=-1;
        if(win==null || rows.Count==0 || reading || verifying){Status("请先预览窗口并读取控件。","idle");return;}
        var w=win;var visible=rows.ToList();int stamp=id;reading=true;
        try{
            int index=await Task.Run(()=>w.Locate(words,visible));
            if(closing || stamp!=id || w!=win)return;
            items.SelectedIndex=index;
            Status("仅选中列表中的第 "+(index+1)+" 项。请核对目标，尚未点击或填写。","selected");
        }catch{if(!closing && stamp==id)Status("没有明确的同排顺序。请重读控件并手动选择。","idle");}
        finally{reading=false;}
    }
    void Submit(string raw,bool fromVoice=false){
        var t=raw.Trim();if(t.Length==0)return;
        if(t=="/pulse"||t.StartsWith("/pulse ",StringComparison.OrdinalIgnoreCase)){
            info.Text="请把 /pulse 命令发到 DSH 聊天框。当前选区保留至原到期时间。";return;
        }
        if(Interrupt(t)){Stop();return;}
        if(applying){Cut();Status("已中断后续操作。待当前步骤返回再试。","busy");return;}
        var pin=sourceFields;var destination=transferTarget;
        Cut();goal="";turns=0;receipt="";
        if(t.StartsWith("对照来源") || t.StartsWith("跨窗核对") || t.StartsWith("逐项转填")){
            input.Clear();
            if(fromVoice){Status("跨窗核对或转填必须本人在面板键入。","idle");return;}
            CompareFields(t,pin,destination);return;
        }
        if(t.StartsWith("逐项填写")){
            input.Clear();
            if(fromVoice || identityPreview.Checked || !t.StartsWith("逐项填写 ")){
                Status("仅限普通预览下本人键入：逐项填写 1=甲;2=乙。","idle");return;
            }
            PlanFields(t.Substring(5));return;
        }
        if(identityPreview.Checked){CheckRecord(false,t,false);return;}
        if(t.StartsWith("定位")){LocateControl(t);return;}
        if(win==null){
            if(new[]{"绿色","追绿色","跟踪绿色","换绿色","开始"}.Contains(t)){LocalTrack(true);return;}
            if(new[]{"橙色","追橙色","跟踪橙色","换橙色"}.Contains(t)){LocalTrack(false);return;}
            if(t=="快一点"||t=="慢一点"){arena.Speed=Math.Min(3,Math.Max(1,arena.Speed+(t=="快一点"?1:-1)));Status("速度 · "+arena.Speed,"speed");return;}
        }else{
            var x=items.SelectedItem as Surface.Target;
            int pos;
            if(t.StartsWith("滚动到")){
                var percent=t.Substring(3).Trim().TrimEnd('%','％');
                if(x==null || x.Op!="scroll" || !int.TryParse(percent,out pos) || pos<0 || pos>100){Status("先读控件并选择滚动区，输入：滚动到 65%","idle");return;}
                Preview(x,"position:"+pos);return;
            }
            if(t=="连续上翻" || t=="连续下翻" || t=="点击" || t.StartsWith("填写 ") || t=="向下滚动" || t=="向上滚动"){
                string op=t=="点击"?"press":t.StartsWith("填写 ")?"fill":"scroll";
                string value=op=="fill"?t.Substring(3):t=="连续上翻"?"burst-up":t=="连续下翻"?"burst-down":op=="scroll"?(t=="向下滚动"?"down":"up"):"";
                if(x==null || x.Op!=op){Status("先读控件并选中 "+op+" 类型的目标。","idle");return;}
                Preview(x,value);return;
            }
        }
        if(!cloud.Checked || !online){ Status("未匹配本地口令。自然语言需使用 /pulse 并勾选模型规划。","idle");return;}
        goal=t;Read(true);
    }
    void Preview(Surface.Target row,string value){
        if(identityPreview.Checked){PauseRecord("此模式不接受执行请求");return;}
        Cut(); if(win==null || last==null || value.Length>160 || value.Any(Char.IsControl)){Status("无法预览该操作。","error");return;}
        pending=row;argument=value;deadline=time.ElapsedMilliseconds+15000;
        fingerprint=Pixels.Fingerprint(last);
        request.Text=TrimText(win.ToString(),42)+"\r\n"+row+"  "+(row.Op=="scroll" && value.StartsWith("position:")?"到 "+value.Substring(9)+"%，最多 12 步 / 3 秒":row.Op=="scroll" && value.StartsWith("burst-") ? (value=="burst-down"?"向下":"向上")+"，最多 12 小步 / 3 秒" : value);
        commit.Enabled=true;Status("仅预览 · 核对窗口、控件及完整内容。15 秒内确认或按 Esc 放弃。","review");
    }
    async void Approve(){
        if(identityPreview.Checked || pending==null || applying || time.ElapsedMilliseconds>deadline){Stop();return;}
        var group=fields;int index=group==null ? -1 : group.Index;
        var row=pending; string value=argument;var w=win;var expected=fingerprint;long end=deadline; bool burst=row.Op=="scroll" && value.StartsWith("burst-");
        if(!burst && (group!=null || (row+"  "+value).Length>48) && MessageBox.Show(this,(group==null?"":group.SourceLabel)+w+"\n"+row+"\n"+value,"核对完整操作",MessageBoxButtons.OKCancel,MessageBoxIcon.Information,MessageBoxDefaultButton.Button2)!=DialogResult.OK){Stop();return;}
        if(identityPreview.Checked || group!=fields || row!=pending || w!=win || time.ElapsedMilliseconds>end)return;
        Cut();int stamp=id; applying=true;Status("正在复核并派发…","applying");
        try {
            string result=await Task.Run(delegate{
                using(var frame=w.Grab()) if(Pixels.Delta(expected,Pixels.Fingerprint(frame))>.09)throw new Exception("目标画面已变");
                if(group!=null){
                    group.ApplyOne(index,()=>!closing && stamp==id && time.ElapsedMilliseconds<=end);
                    return "各项已重读相符，未核实保存或提交。";
                }
                if(row.Op=="scroll" && value.StartsWith("position:"))
                    return w.ScrollTo(row,int.Parse(value.Substring(9)),()=>!closing && stamp==id && time.ElapsedMilliseconds<=end).ToString();
                if(!burst)return w.Commit(row,value,()=>!closing && stamp==id && time.ElapsedMilliseconds<=end);
                return w.ScrollSeries(row,value=="burst-down",()=>!closing && stamp==id);
            });
            if(stamp!=id || closing)return;
            if(group!=null){
                if(group.Index==group.Count){
                    items.Items.Clear();rows.Clear();Status(result,"readback");
                }else{
                    using(var frame=await Task.Run(()=>w.Grab())){
                        if(stamp!=id || closing || w!=win)return;
                        ShowField(group);
                        if(fields==group)fingerprint=Pixels.Fingerprint(frame);
                    }
                }
                return;
            }
            receipt+=row+" "+result+"; "; Status(result,"applied");items.Items.Clear();rows.Clear();
            if(cloud.Checked && goal.Length>0 && turns<3){
                // Fill and scroll already have positive in-app readback. Only a bare
                // invocation needs to wait for a visible transition before reading.
                if(row.Op=="press"){
                    var age=Stopwatch.StartNew();int poll=8;
                    while(stamp==id && !closing && w==win && age.ElapsedMilliseconds<250){
                        var changed=await Task.Run(()=>{using(var next=w.Grab())return Pixels.Delta(expected,Pixels.Fingerprint(next))>.01;});
                        if(changed||stamp!=id||closing||w!=win)break;
                        int left=250-(int)age.ElapsedMilliseconds;if(left<=0)break;
                        await Task.Delay(Math.Min(poll,left));poll=Math.Min(48,poll*2);
                    }
                }
                if(stamp!=id || closing || w!=win)return;
                applying=false;Read(true);
            }
        }catch(Exception e){
            if(stamp==id && !closing)Status(group!=null?"逐项填写已中断，请先核实已填项。未重试、未回滚。":"中止："+e.Message+"，请核实实际结果。","error");
        }
        finally{applying=false;}
    }
    async void ModelPreview(Surface.Target row,string value){
        if(verifying || win==null || fingerprint==null){Stop();Status("复核忙，请重试。","busy");return;}
        int stamp=id;var w=win;waiting=false;verifying=true;
        try{
            bool used=await warm.Verify(w,stamp,row,fingerprint,()=>stamp==id && !closing && win==w && time.ElapsedMilliseconds<=deadline);
            if(stamp!=id || closing)return;
            long readyMs=time.ElapsedMilliseconds-askTime;
            Preview(row,value);
            if(pending!=null){
                Send(new{kind="verified",ms=readyMs,reused=used});
                Status((used?"已复用预读":"已重新取样")+" · "+readyMs+" ms · 15 秒内确认，或按 Esc 放弃。","review");
            }
        }catch(Exception ex){ if(stamp==id && !closing){ Cut();Status("预览校验失败："+ex.Message,"stale"); } }
        finally{verifying=false;}
    }
    void Accept(Dictionary<string,object> data){
        string k=(string)data["kind"];
        if(k=="flow-open"){OpenDesk(data);return;}
        if(k.StartsWith("flow-",StringComparison.Ordinal)){if(desk!=null)desk.Receive(k,data);return;}
        if(k=="stop"){if(desk!=null)desk.Stop();Stop();return;}
        if(desk!=null)return;
        if(k.StartsWith("follow-",StringComparison.Ordinal)){FollowCommand(data);return;}
        if(k.StartsWith("story-",StringComparison.Ordinal)){
            if(holdPreview){
                if(k!="story-drop")Send(new{kind="story-error",id,source=data["source"],message="短闪观察占用预览。请等它结束，或停止后重新选窗预览。"});
                return;
            }
            StoryRequest(data);return;
        }
        if(k=="sensing"){
            if(online && Convert.ToInt32(data["id"])==id) {
                sensing.Text=(string)data["text"];sensing.Visible=sensing.Text.Length>0;
            }
            return;
        }
        if(k=="sample-labels"){if(online && Convert.ToInt32(data["id"])==id)SampleLabels((string)data["nonce"]);return;}
        if(k=="speak"){
            if(online && Convert.ToInt32(data["id"])==id)Speak((string)data["text"]);
            Send(new{kind="speech-ack",id,nonce=(string)data["nonce"],started=online && Convert.ToInt32(data["id"])==id && speaker!=null});
            return;
        }
        if(k=="model-intro" && ModelPanel){
            modelOff=data.ContainsKey("off")&&Convert.ToBoolean(data["off"]);
            modelWantsRgb=Convert.ToBoolean(data["rgb"]);
            if(modelOff){modelPixels=false;modelPacing="";tip.Text=ModelOffHint;return;}
            if(win==null || modelPacing.Length==0)tip.Text=ModelIntro();
            return;
        }
        if(k=="model-pacing"){
            if(!useClock||Convert.ToInt32(data["id"])!=id)return;
            modelOff=data.ContainsKey("off")&&Convert.ToBoolean(data["off"]);
            if(modelOff){modelPixels=false;modelPacing="";tip.Text=ModelOffHint;return;}
            if(win==null)return;
            modelPixels=Convert.ToBoolean(data["rgb"]);
            string label=data["text"] as string;modelPacing=label!=null && label.Length<=90?label:"";
            if(ModelPanel)tip.Text=modelPixels?"本机缩略图采样 · /pulse stats 查看，/pulse model off 停用。":"本机采样 · /pulse stats 查看，/pulse model off 停用。";
            return;
        }
        if(k=="period"){
            if(fastRate!=0||!useClock || win==null || activeFrame<=0 || time.ElapsedMilliseconds-startedAt>125 || Convert.ToInt32(data["id"])!=id || Convert.ToInt32(data["seq"])!=activeFrame)return;
            int period=Convert.ToInt32(data["interval"]);if(period<32||period>160)return;
#if CLOCK_CHECK
            Send(new{kind="applied-period",interval=period,id,seq=activeFrame,route=data.ContainsKey("route")?(string)data["route"]:"fixed",model=data.ContainsKey("model") && Convert.ToBoolean(data["model"])});
#endif
            activeFrame=0;requestedPeriod=period;nextGrab=startedAt+period;WakePreview();return;
        }
        if(time.ElapsedMilliseconds>deadline || !waiting || !cloud.Checked || Convert.ToInt32(data["id"])!=id)return;
        if(identityPreview.Checked){RecordReply(k,data);return;}
        if(k=="warm"){ if(win!=null && !verifying && warm.TryWarm(win,id))Send(new{kind="prefetch-began",id=id}); return; }
        if(k=="latency"){modelMs=Convert.ToInt32(data["ms"]);return;}
        if(k=="error"){Stop();Status((string)data["text"],"error");return;}
        if(k!="line")return;
        var line=(string)data["line"];string[] a=line.Split(new[]{' '},3);int n,x,y;
        if(line=="done"){ waiting=false;deadline=0;fingerprint=null;Status("本轮结束 · 已派发项目请核对实际结果。","done");return;}
        if(line=="refresh"){Cut();Read(true);return;}
        if(line.StartsWith("say ")){request.Text=line.Substring(4);return;}
        if(win==null && (line=="track green"||line=="track orange")){arena.Track(line=="track green");return;}
        if(win==null && a[0]=="speed" && a.Length==2 && int.TryParse(a[1],out n) && n>=1 && n<=3){arena.Speed=n;return;}
        if(win!=null && a[0]=="point" && a.Length==3 && int.TryParse(a[1],out x) && int.TryParse(a[2],out y) && x>=0 && y>=0 && x<=999 && y<=999){
            marker=new Point(x*(last.Width-1)/999,y*(last.Height-1)/999);image.Invalidate();return;
        }
        if(win!=null && a.Length>=2 && int.TryParse(a[1],out n) && n>0 && n<=rows.Count && rows[n-1].Op==a[0]){
            if(a[0]=="press" && a.Length==2){ModelPreview(rows[n-1],"");return;}
            if(a.Length==3 && (a[0]=="fill" || (a[0]=="scroll" && (a[2]=="up" || a[2]=="down")))){ModelPreview(rows[n-1],a[2]);return;}
        }
        Stop();Status("规划指令与当前场景不符，未执行。","error");
    }
    static SpeechRecognitionEngine Recognizer(bool dictation){
        var engine=new SpeechRecognitionEngine(new CultureInfo("zh-CN"));
        try{
            var grammar=new GrammarBuilder{Culture=engine.RecognizerInfo.Culture};
            var positions=from side in new[]{"左边","右边"} from digit in new[]{"一","二","三","四"}
                          from kind in new[]{"按钮","输入框"} select "定位"+side+"第"+digit+"个"+kind;
            var commands=new[]{"开始","绿色","橙色","换橙色","换绿色","追绿色","追橙色","跟踪绿色","跟踪橙色","慢一点","快一点","点击","连续上翻","连续下翻","向上滚动","向下滚动"};
            grammar.Append(new Choices(commands.Concat(Interruptions).Concat(positions).ToArray()));
            engine.LoadGrammar(new Grammar(grammar){Name="commands",Priority=5});
            if(dictation) engine.LoadGrammar(new DictationGrammar());
            engine.EndSilenceTimeout=TimeSpan.FromMilliseconds(180);
            engine.EndSilenceTimeoutAmbiguous=TimeSpan.FromMilliseconds(350);
            return engine;
        }catch{engine.Dispose();throw;}
    }
    void ReleaseSpeech(){
        turnGate.Reset();recognition.Cancel();heardActive=false;
        var old=speech;speech=null;voice.Text="";
        if(old!=null){try{old.RecognizeAsyncCancel();old.Dispose();}catch{}}
    }
    void ToggleVoice(){
        ReleaseSpeech(); Stop(); if(!mic.Checked){Status("麦克风已关闭。","idle");return;}
        try {
            var s=Recognizer(cloud.Checked);speech=s;
            int serial=0;
            s.SpeechDetected+=(sender,e)=>{
                int token=System.Threading.Interlocked.Increment(ref serial),epoch=id;long observed=time.ElapsedMilliseconds;
                Post(delegate{
                    if(speech!=s||epoch!=id||token!=System.Threading.Volatile.Read(ref serial))return;
                    bool playing=speaker!=null;turnGate.Reset();heardActive=false;
                    if(!playing&&observed>=echoUntil&&time.ElapsedMilliseconds-observed<=500)Cut();
                    var phase=recognition.Begin(token,observed,time.ElapsedMilliseconds,playing,echoUntil,e.AudioPosition.Ticks);
                    if(phase=="stale"&&!playing&&observed>=echoUntil)voice.Text="这段识别已过期，请重新说一次";
                    if(phase!="listening")return;
                    heardActive=true;voice.Text="听取中…";Status("插话已撤销旧规划和待确认动作。","voice");
                });
            };
            s.SpeechHypothesized+=(sender,e)=>{
                int token=System.Threading.Volatile.Read(ref serial);long observed=time.ElapsedMilliseconds;
                Post(delegate{
                    if(speech!=s)return;
                    if(Interrupt(e.Result.Text)){Stop();voice.Text="动作已停 · 仍在监听";return;}
                    if(token!=System.Threading.Volatile.Read(ref serial))return;
                    if(recognition.Earlier(token,e.Result))return;
                    if(!AcceptSpeechEvent(token,observed,false))return;
                    if(EchoGuard(e.Result.Text,e.Result.Confidence,false,observed)||!heardActive)return;
                    voice.Text="… "+e.Result.Text;
                });
            };
            s.SpeechRecognized+=(sender,e)=>{
                int token=System.Threading.Volatile.Read(ref serial);long observed=time.ElapsedMilliseconds;
                Post(delegate{
                    if(speech!=s)return;
                    if(Interrupt(e.Result.Text)){Stop();voice.Text="动作已停 · 仍在监听";return;}
                    if(token!=System.Threading.Volatile.Read(ref serial))return;
                    // The engine may finish an earlier segment after a newer SpeechDetected callback.
                    if(recognition.Earlier(token,e.Result))return;
                    if(!MatchesUtterance(token,e.Result)){
                        if(heardActive&&recognition.Reject(token)){heardActive=false;turnGate.Reset();voice.Text="识别片段已变，请重新说一次";}
                        return;
                    }
                    if(!AcceptSpeechEvent(token,observed,true))return;
                    if(EchoGuard(e.Result.Text,e.Result.Confidence,true,observed)||!heardActive)return;heardActive=false;
                    var t=e.Result.Text.Trim();voice.Text="监听中 · "+t;
                    if(!(e.Result.Confidence>=.55&&e.Result.Confidence<=1)){Status("置信度不足，未执行。","uncertain");return;}
                    input.Text=TrimText(t,360);Submit(input.Text,true);
                });
            };
            s.SpeechRecognitionRejected+=(sender,e)=>{
                int token=System.Threading.Volatile.Read(ref serial);
                Post(delegate{if(speech==s&&token==System.Threading.Volatile.Read(ref serial)&&!recognition.Earlier(token,e.Result)&&recognition.Reject(token)){turnGate.Reset();heardActive=false;voice.Text="未听清";}});
            };
            s.RecognizeCompleted+=(sender,e)=>Post(delegate{if(speech==s){mic.Checked=false;Status("监听已结束，请重新打开语音。","idle");}});
            s.SetInputToDefaultAudioDevice();s.RecognizeAsync(RecognizeMode.Multiple);
            voice.Text="正在监听";Status(cloud.Checked?"本地转写已开启；自然语言会发给当前模型。":"只识别本地固定口令，不发送录音。","listening");
        }catch(Exception e){mic.Checked=false;Status("请检查中文语音包和麦克风："+e.Message,"error");}
    }
    static object Check(){
        string speechResult="";
        try{
            using(var r=Recognizer(false)) using(var tts=new System.Speech.Synthesis.SpeechSynthesizer()) using(var wav=new MemoryStream()){
                var zh=tts.GetInstalledVoices().First(v=>v.Enabled && v.VoiceInfo.Culture.Name=="zh-CN");
                tts.SelectVoice(zh.VoiceInfo.Name); tts.SetOutputToWaveStream(wav);tts.Speak("停止");tts.SetOutputToNull();
                wav.Position=0;r.SetInputToWaveStream(wav);var res=r.Recognize(TimeSpan.FromSeconds(3));speechResult=res==null?"no match":res.Text;
            }
        }catch(Exception ex){speechResult=ex.Message;}
        using(var a=new Bitmap(640,320)) using(var b=new Bitmap(640,320)){
            using(var g=Graphics.FromImage(b))g.Clear(Color.White);
            double diff=Pixels.Delta(Pixels.Fingerprint(a),Pixels.Fingerprint(b));
            if(diff<.99 || Pixels.Delta(Pixels.Fingerprint(a),Pixels.Fingerprint(a))!=0)throw new Exception("guard failed");
            return new {contrast=diff,jpegOk=Pixels.Jpeg(a).StartsWith("/9j/"), synthesizedStop=speechResult};
        }
    }
    [STAThread] public static void Main(string[] args){
        Console.InputEncoding=new UTF8Encoding(false); Console.OutputEncoding=new UTF8Encoding(false);
        string flag=args.Length>0?args[0]:"--offline";
        if(flag=="--bench" || flag=="--check"){Console.WriteLine(new JavaScriptSerializer().Serialize(flag=="--bench" ? Arena.Bench() : Check()));return;}
        if(flag=="--window-reader"){Surface.SetProcessDPIAware();WindowReader.Serve();return;}
        if(flag=="--program-stream"){ProgramStream.Run();return;}
        if(flag=="--program-frames"){ProgramFrames.Run();return;}
        if(flag=="--window-session"){Surface.SetProcessDPIAware();Surface.SessionWindow.Serve();return;}
        Surface.SetProcessDPIAware();Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);
        if(flag=="--dsh-handoff"){DeliveryForm.Run();return;}
        if(flag=="--dsh-inbox"){InboxForm.Run();return;}
        bool model=flag=="--dsh-model",precise=model||flag=="--dsh-precise",clock=flag=="--dsh-clock" || precise;
        using(var gui=new Studio(flag=="--dsh" || clock,clock,precise,model)){Application.Run(gui);}
    }
}

// Only the host binds process audio. Never include handles in model observations.
sealed partial class Surface {
    public object AudioOwner(){
        try {
            Check();
            using(var p=Process.GetProcessById(pid))
                return new {pid,birth=p.StartTime.ToUniversalTime().Ticks.ToString()};
        }catch{return null;}
    }
}

sealed partial class Studio {
    bool samplingLabels;
    async void SampleLabels(string nonce){
        if(holdPreview || !useClock || identityPreview.Checked || win==null || nonce.Length!=36){
            Send(new{kind="sample-labels",id,nonce,unavailable=true});return;
        }
        if(samplingLabels)return;
        var w=win;int stamp=id;samplingLabels=true;double acquired=ClockMs();
        try{
            var targets=await Task.Run(()=>w.Read());
            if(!closing && !holdPreview && stamp==id && win==w && !identityPreview.Checked){
                Send(new{kind="sample-labels",id=stamp,nonce,acquired,sent=ClockMs(),count=targets.Count,
                    labels=targets.Select(x=>x.Label).Where(t=>!string.IsNullOrEmpty(t)).Take(8).ToArray()});
            }
        }catch{if(!closing && stamp==id)Send(new{kind="sample-labels",id=stamp,nonce,unavailable=true});}
        finally{samplingLabels=false;}
    }
    System.Speech.Synthesis.SpeechSynthesizer speaker;
    readonly TurnGate turnGate=new TurnGate();
    readonly RecognitionWindow recognition=new RecognitionWindow();
    long echoUntil;
    string spoken="";
    static double ClockMs(){return Stopwatch.GetTimestamp()*(1000.0/Stopwatch.Frequency);}
    static string ModelPreview(Bitmap frame){
        var rgb=new byte[48*32*3];int n=0;
        using(var tiny=new Bitmap(frame,48,32)){
            for(int y=0;y<32;y++)for(int x=0;x<48;x++){
                Color c=tiny.GetPixel(x,y);rgb[n++]=c.R;rgb[n++]=c.G;rgb[n++]=c.B;
            }
        }
        return Convert.ToBase64String(rgb);
    }
    static double[] Light(int[] rgb){
        var cells=new double[16];
        for(int y=0;y<36;y++)for(int x=0;x<64;x++){
            int c=rgb[y*64+x];
            cells[y/9*4+x/16]+=(((c>>16)&255)*.299+((c>>8)&255)*.587+(c&255)*.114)/(144*255);
        }
        for(int i=0;i<cells.Length;i++)cells[i]=Math.Max(0,Math.Min(1,cells[i]));
        return cells;
    }
    void Quiet(){
        if(speaker==null)return;
        turnGate.Reset();recognition.Cancel();var old=speaker;speaker=null;echoUntil=time.ElapsedMilliseconds+450;
        try{old.SpeakAsyncCancelAll();old.Dispose();}catch{}
    }
    void Speak(string text){
        if(String.IsNullOrWhiteSpace(text)||text.Length>300||closing)return;
        Quiet();turnGate.Reset();recognition.Cancel();heardActive=false;
        try{
            var synth=new System.Speech.Synthesis.SpeechSynthesizer();speaker=synth;
            var zh=synth.GetInstalledVoices().FirstOrDefault(v=>v.Enabled && v.VoiceInfo.Culture.Name=="zh-CN");
            if(zh!=null)synth.SelectVoice(zh.VoiceInfo.Name);
            spoken=text; synth.SetOutputToDefaultAudioDevice();
            synth.SpeakCompleted+=(s,e)=>Post(delegate{
                if(speaker!=synth)return;
                Quiet();Status(e.Error==null?"播报结束。":"播报未完成。","speech-end");
            });
            synth.SpeakAsync(text);Status(speech==null?"正在本地播报 · Esc 停止。":"可说‘停’或按 Esc 中断。插话只取消，待播报停止后请重说新指令。","speaking");
        }catch{Quiet();Status("无法播报，请检查本机语音和输出设备。","speech-error");}
    }
    async void ReadyAfterEcho(int epoch,long until){
        await System.Threading.Tasks.Task.Delay((int)Math.Max(1,until-time.ElapsedMilliseconds+1));
        if(!closing&&id==epoch&&speaker==null&&speech!=null&&!heardActive&&echoUntil==until)voice.Text="可重新说出指令";
    }
    bool MatchesUtterance(int token,RecognitionResult result){
        try{
            var audio=result.Audio;
            return audio!=null&&recognition.SameUtterance(token,audio.AudioPosition.Ticks,audio.Duration.Ticks);
        }catch(InvalidOperationException){return false;}catch(NotSupportedException){return false;}
    }
    bool AcceptSpeechEvent(int token,long observed,bool final){
        if(recognition.Accept(token,observed,time.ElapsedMilliseconds,speaker!=null,final))return true;
        if(heardActive){heardActive=false;turnGate.Reset();voice.Text="这段识别已过期，请重新说一次";}
        return false;
    }
    bool EchoGuard(string t,float confidence,bool final,long observed){
        if(speaker==null && time.ElapsedMilliseconds>=echoUntil)return false;
        // A different utterance can interrupt playback, never execute a command.
        if(speaker!=null && turnGate.Check(t,confidence,final,spoken,observed)=="interrupt"){
            Cut();Status("已中断播报和待处理操作，正在等回声消退。","speech-interrupted");
            ReadyAfterEcho(id,echoUntil);
        }
        heardActive=false;return true;
    }
}

// A single reusable high-resolution alarm wakes the UI dispatcher. The regular
// WinForms tick is a fallback only. Both routes use the same budget and deadline.
sealed class PreviewAlarm : System.Threading.WaitHandle {
    [System.Runtime.InteropServices.DllImport("kernel32.dll",EntryPoint="CreateWaitableTimerExW",SetLastError=true)]
    static extern IntPtr Create(IntPtr attrs,IntPtr name,uint flags,uint access);
    [System.Runtime.InteropServices.DllImport("kernel32.dll",SetLastError=true)]
    static extern bool SetWaitableTimer(Microsoft.Win32.SafeHandles.SafeWaitHandle timer,ref long due,int period,IntPtr callback,IntPtr state,bool resume);
    readonly System.Threading.ManualResetEvent quit=new System.Threading.ManualResetEvent(false);
    readonly System.Threading.Thread worker;
#if CLOCK_CHECK
    public static bool SimulateUnsupported {get;set;}
#endif
    public PreviewAlarm(Action wake){
        IntPtr handle;
        try{
#if CLOCK_CHECK
            if(SimulateUnsupported)throw new EntryPointNotFoundException();
#endif
            handle=Create(IntPtr.Zero,IntPtr.Zero,2,0x100002);
        }catch(EntryPointNotFoundException e){
            quit.Dispose();throw new NotSupportedException("本机不支持高精度计时，请去掉 precise 后重试。",e);
        }
        if(handle==IntPtr.Zero){quit.Dispose();throw new NotSupportedException("本机不支持高精度计时，请去掉 precise 后重试。");}
        SafeWaitHandle=new Microsoft.Win32.SafeHandles.SafeWaitHandle(handle,true);
        worker=new System.Threading.Thread(delegate(){
            var waits=new System.Threading.WaitHandle[]{quit,this};
            while(WaitAny(waits)==1)wake();
        }){IsBackground=true};worker.Start();
    }
    public bool Arm(double delay){
        long due=-Math.Max(1L,(long)(delay*10000));
        return SetWaitableTimer(SafeWaitHandle,ref due,0,IntPtr.Zero,IntPtr.Zero,false);
    }
    public void Shutdown(){quit.Set();worker.Join();quit.Dispose();Close();}
}
