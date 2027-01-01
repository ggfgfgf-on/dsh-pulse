using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Threading;

sealed class SignalIssue : InvalidOperationException {
    internal readonly string Code;
    internal SignalIssue(string code,string text):base(text){Code=code;}
}

// All visual predicates sample one captured surface. A veto in any area wins.
sealed class CanvasZone {
    internal readonly Rectangle Area;
    readonly int Percent,color,veto;
    readonly string mode;
    readonly CanvasPixels seed;
    Rectangle source;byte[] sample;PatchDelta delta;
    internal string Label {get{
        string watch=mode=="change"?"像素改变 ≥ "+Percent+"%":"#"+color.ToString("X6")+
            (mode=="appear"?" 出现 ≥ "+Percent+"%（初始 ≤ "+(Percent-3)+"%）":" 消失 ≤ "+(Percent-3)+"%（初始 ≥ "+Percent+"%）");
        return watch+(veto<0?"":"；#"+veto.ToString("X6")+" 达 5% 即停止");
    }}
    static int ColorCode(Dictionary<string,object> spec,string key){
        object raw;if(!spec.TryGetValue(key,out raw))return -1;
        string text=raw as string;if(!Regex.IsMatch(text??"",@"\A#[a-fA-F0-9]{6}\z"))throw new ArgumentException();
        return Int32.Parse(text.Substring(1),NumberStyles.HexNumber,CultureInfo.InvariantCulture);
    }
    internal CanvasZone(Dictionary<string,object> spec,CanvasPixels image,Rectangle box,Rectangle result,Rectangle destination,Rectangle? fixedArea=null,bool deferInitial=false){
        seed=image;Area=fixedArea??image.Area(spec["region"],false);mode=(string)spec["event"];
        Percent=(int)spec["percent"];color=ColorCode(spec,"color");veto=ColorCode(spec,"vetoColor");
        if(Percent<5||Percent>80||mode!="appear"&&mode!="disappear"&&mode!="change"||
           (mode=="change")!=(color<0)||veto>=0&&color==veto)throw new ArgumentException();
        if(Area.Width<20||Area.Height<20)throw new ArgumentException(fixedArea.HasValue?"橙色反馈区宽、高至少 20 个画面像素。请结束画面、重新共享并标记。":"信号区宽、高至少需要 20 个画面像素，请扩大蓝框。");
        if(Area.IntersectsWith(box)||Area.IntersectsWith(result)||!destination.IsEmpty&&Area.IntersectsWith(destination))
            throw new ArgumentException("信号区必须避开动作目标、拖动终点与结果区。");
        if(!deferInitial&&State(image)!=0)throw new ArgumentException("信号已出现或接近阈值，请先恢复初始状态。");
    }
    // Hysteresis: no arming at a noisy threshold. A veto beats every positive edge.
    int Judge(int count,int negative,int total){
        if(negative*100>=5*total)throw new SignalIssue("veto","检测到禁止色，已停止后续输入。");
        if(mode=="change")return 0;
        if(count*100>=Percent*total)return mode=="appear"?1:0;
        if(count*100<=(Percent-3)*total)return mode=="appear"?0:1;
        return -1;
    }
    internal int State(CanvasPixels pixels){
        if(!seed.SameSize(pixels))throw new InvalidOperationException("触发期间窗口尺寸改变。");
        int hit=0,negative=0,changed=0;
        for(int y=Area.Top;y<Area.Bottom;y++)for(int x=Area.Left;x<Area.Right;x++){
            int i=y*pixels.Width+x,p=pixels.ColorData[i];
            if(color>=0&&CanvasPixels.Gap(p,color)<=24)hit++;
            if(veto>=0&&CanvasPixels.Gap(p,veto)<=24)negative++;
            if(mode=="change"&&CanvasPixels.Gap(p,seed.ColorData[i])>=40)changed++;
        }
        int total=Area.Width*Area.Height;int state=Judge(hit,negative,total);
        return mode!="change"?state:changed*100>=total*Percent?1:changed*100<=total*2?0:-1;
    }
    internal Rectangle Bind(Rectangle client){
        source=Rectangle.FromLTRB(client.X+Area.Left*client.Width/seed.Width,client.Y+Area.Top*client.Height/seed.Height,
            client.X+Area.Right*client.Width/seed.Width,client.Y+Area.Bottom*client.Height/seed.Height);
        if(source.Width<20||source.Height<20||source.Width*source.Height>2000000)throw new InvalidOperationException("请调整信号区大小。");
        if(mode=="change"){sample=new byte[4*source.Width*source.Height];delta=new PatchDelta(Percent);}
        return source;
    }
    internal int Measure(byte[] raw,Rectangle crop){
        int hit=0,negative=0;
        for(int y=0;y<source.Height;y++){
            int at=4*((source.Top+y-crop.Top)*crop.Width+source.Left-crop.Left);
            if(sample!=null)Buffer.BlockCopy(raw,at,sample,y*source.Width*4,source.Width*4);
            if(color>=0||veto>=0)for(int i=at;i<at+source.Width*4;i+=4){
                int p=raw[i]|(raw[i+1]<<8)|(raw[i+2]<<16);
                if(color>=0&&CanvasPixels.Gap(p,color)<=24)hit++;
                if(veto>=0&&CanvasPixels.Gap(p,veto)<=24)negative++;
            }
        }
        int state=Judge(hit,negative,source.Width*source.Height);
        return delta==null?state:delta.Measure(sample)=="present"?1:0;
    }
}

// Edges are ordered by capture time, not by delivery order or motor timing.
sealed class CanvasSequence {
    readonly int count,hold,gap;readonly bool ordered,any;
    double last=-1,edge=-1,since=-1;int prior,kept;
    internal int Stage,Held;internal bool Interrupted;
    internal CanvasSequence(int zones,bool orderedMode,bool anyMode,int dwell,int interval){
        count=zones;ordered=orderedMode;any=anyMode;hold=dwell;gap=interval;
    }
    internal bool Observe(int bits,double at,out int accepted){
        accepted=0;
        if(last>=0&&at<=last)throw new OperationCanceledException();
        if(last>=0&&at-last>160&&since>=0&&hold>0){since=-1;Held=0;Interrupted=true;}
        last=at;
        if(ordered){
            int rising=bits&~prior;prior=bits;
            if(Stage<count){
                if(Stage>0&&at-edge>gap)throw new SignalIssue("sequence-gap","信号已超过相邻间隔，未沿用旧事件。");
                if(rising==0)return false;
                if(rising!=(1<<Stage))throw new SignalIssue("sequence-order","蓝框顺序不符或同帧出现，未执行。");
                edge=at;Stage++;if(Stage<count)return false;
            }
            bits&=1<<(count-1);
            if(bits==0)throw new SignalIssue("unstable-signal","末信号已消失，未执行。");
        }else if(!any&&bits!=(1<<count)-1)bits=0;
        if(bits==0){if(since>=0)Interrupted=true;since=-1;Held=0;kept=0;return false;}
        if(since<0||(kept&bits)==0){since=at;kept=bits;}else kept&=bits;
        Held=Math.Max(0,(int)(at-since));
        if(Held<hold)return false;
        accepted=kept;return true;
    }
}

sealed class CanvasSignal {
    readonly List<CanvasZone> zones=new List<CanvasZone>();
    readonly CanvasPixels seed;readonly bool any,ordered;readonly int windowMs,threshold,join,hold,gap;
    readonly CanvasSequence sequence;
    internal readonly bool UsesSound;
    internal CanvasChoice Choice {get;private set;}
    internal void MapChoices(object input,CanvasPatch primary,List<CanvasPatch> marks,Dictionary<string,Rectangle> boxes){
        if(!any||zones.Count<2||Choice!=null)throw new ArgumentException("分支仅限两个或三个任一信号区。");
        Choice=new CanvasChoice(input,primary,seed,marks,boxes,zones);
    }
    int frames,waitMs,audioBlocks,hitMask,joinDelta=-1;
    internal int LagMs=-1;internal double Fired=-1;double limit;
    internal string StartSummary {get{
        string visual=zones.Count==0?"":"蓝框 "+zones.Count+" 区"+(ordered?"按序":any?"任一":"全部")+(hold>0?"持续 "+hold+" ms":"");
        return visual+(UsesSound?(visual.Length==0?"":" + ")+"应用声音":"")+"，最多等 "+windowMs+" ms";
    }}
    internal int FramesRead {get{return frames;}}
    internal int Waited {get{return waitMs;}}
    internal object Timing(int moves){return new{frames,waitMs,lagMs=LagMs,audioBlocks,zones=zones.Count,hitMask,moves,branch=Choice==null?0:Choice.Picked,joinDeltaMs=joinDelta,stage=sequence==null?0:sequence.Stage,heldMs=sequence==null?0:sequence.Held};}
    internal bool Fresh(){return Fired>=0&&FlashCamera.Clock()<=Math.Min(Fired+600,limit);}
    internal string Label {get{
        var parts=new List<string>();
        if(Choice!=null)parts.Add("仅执行唯一命中的一项；冲突、切换或停发即停止");
        else if(zones.Count>1)parts.Add(ordered?"按蓝框编号先后触发，每步间隔不超过 "+gap+" 毫秒，最后一处保持至派发":any?"任一蓝框满足":"所有蓝框同帧满足");
        for(int i=0;i<zones.Count;i++)parts.Add((Choice==null?"蓝框 "+(i+1):Choice.ForZone(i))+"："+zones[i].Label);
        if(hold>0)parts.Add("末条件持续至少 "+hold+" 毫秒");
        if(UsesSound)parts.Add("应用输出从安静转为 ≥ "+threshold+" dBFS"+(zones.Count>0?"，与画面相差不超过 "+join+" 毫秒":""));
        return String.Join(Choice==null?"。":Environment.NewLine,parts)+"。最多等 "+windowMs+" 毫秒。Esc 取消。";
    }}
    internal CanvasSignal(Dictionary<string,object> spec,CanvasPixels image,Rectangle box,Rectangle result,Rectangle destination){
        seed=image;windowMs=(int)spec["withinMs"];if(windowMs<500||windowMs>12000)throw new ArgumentException();
        UsesSound=spec.ContainsKey("sound");
        if(UsesSound){
            var options=(Dictionary<string,object>)spec["sound"];threshold=(int)options["thresholdDb"];join=(int)options["joinMs"];
            if(threshold< -50||threshold> -8||join<50||join>600)throw new ArgumentException();
        }
        if((string)spec["event"]=="sound"){
            if(!UsesSound||spec.Count!=3)throw new ArgumentException();return;
        }
        any=(string)spec["mode"]=="any";ordered=(string)spec["mode"]=="sequence";
        hold=(int)spec["holdMs"];gap=spec.ContainsKey("gapMs")?(int)spec["gapMs"]:1000;
        if(!any&&!ordered&&(string)spec["mode"]!="all"||hold<0||hold>1200||hold>=windowMs||
            gap<80||gap>4000||!ordered&&spec.ContainsKey("gapMs"))throw new ArgumentException("请核对触发方式、保持时间和相邻间隔。");
        zones.Add(new CanvasZone(spec,image,box,result,destination));
        if(spec.ContainsKey("zones"))foreach(var item in (System.Collections.IEnumerable)spec["zones"]){
            if(zones.Count==3)throw new ArgumentException();
            var next=new CanvasZone((Dictionary<string,object>)item,image,box,result,destination);
            if(zones.Exists(z=>z.Area.IntersectsWith(next.Area)))throw new ArgumentException("多个信号区请分别框选，不要重叠。");
            zones.Add(next);
        }
        if(ordered&&zones.Count<2)throw new ArgumentException("按序触发至少需要两处信号。");
        sequence=new CanvasSequence(zones.Count,ordered,any,hold,gap);
    }
    internal void Draw(Bitmap drawing){
        if(Choice!=null)Choice.Draw(drawing);
        using(var g=Graphics.FromImage(drawing))using(var pen=new Pen(Color.DeepSkyBlue,4)){
            for(int i=0;i<zones.Count;i++){
                Rectangle a=zones[i].Area;g.DrawRectangle(pen,a);

            }
        }
    }
    internal void DrawNumbers(Graphics g,Size view){
        float scale=Math.Min((float)view.Width/seed.Width,(float)view.Height/seed.Height);
        float left=(view.Width-scale*seed.Width)/2,top=(view.Height-scale*seed.Height)/2;
        var labels=new List<Rectangle>();
        using(var font=new Font(SystemFonts.DefaultFont.FontFamily,15,FontStyle.Bold,GraphicsUnit.Pixel)){
            for(int i=0;i<zones.Count;i++){
                var a=zones[i].Area;int x=(int)(left+a.X*scale),y=(int)(top+a.Y*scale);
                var r=new Rectangle(Math.Min(x,Math.Max(0,view.Width-23)),Math.Min(y,Math.Max(0,view.Height-23)),22,22);
                int dy=r.Top<view.Height/2?23:-23;
                while(labels.Exists(p=>p.IntersectsWith(r)))r.Offset(0,dy);
                labels.Add(r);g.DrawLine(Pens.DeepSkyBlue,x,y,r.X+11,r.Y+11);
                g.FillRectangle(Brushes.DeepSkyBlue,r);g.DrawRectangle(Pens.Black,r);
                g.DrawString((i+1).ToString(),font,Brushes.Black,r.X+4,r.Y+2);
            }
        }
        if(Choice!=null)Choice.DrawLabels(g,view,labels);
    }
    bool Active(int mask){return ordered?mask==(1<<(zones.Count-1)):any?mask!=0:mask==(1<<zones.Count)-1;}
    internal int State(CanvasPixels image){
        int bits=0;bool initial=true,unclear=false;
        for(int i=0;i<zones.Count;i++){int x=zones[i].State(image);if(x!=0)initial=false;if(x<0)unclear=true;if(x==1)bits|=1<<i;}
        if(Choice!=null&&Fired>=0)Choice.Observe(bits,unclear,true);
        if(Fired<0)return initial?0:-1;
        // In any-mode a second zone may not silently take over a transient hit.
        hitMask&=bits;return Fresh()&&(zones.Count==0||Active(hitMask))?1:-1;
    }
    internal void CheckVeto(CanvasPixels image){foreach(var zone in zones)zone.State(image);}
    internal Rectangle IncludeSensors(Rectangle client,Rectangle crop){
        foreach(var zone in zones)crop=Rectangle.Union(crop,zone.Bind(client));
        if(crop.Width*crop.Height>4000000)throw new InvalidOperationException("停止区和启动区相距太远，请缩小范围。");
        return crop;
    }
    internal void CheckVeto(byte[] data,Rectangle crop){foreach(var zone in zones)zone.Measure(data,crop);}
    internal void Watch(Surface app,Func<bool> live){
        Func<bool> keep=()=>live()&&app.ActiveCanvas&&!Surface.SignalStop();
        if(!keep())throw new OperationCanceledException();
        var pin=app.SignalPin(seed);
        using(var audio=UsesSound?app.OpenSignalSound(threshold,keep):null)
        using(var cancel=new CancellationTokenSource())
        using(var camera=zones.Count>0?app.OpenCamera(pin,cancel.Token,true):null){
            Rectangle client=Rectangle.Empty,crop=Rectangle.Empty;
            if(camera!=null){
                client=app.FlashBounds(pin,camera.Width,camera.Height);
                foreach(var zone in zones){var bounds=zone.Bind(client);crop=crop.IsEmpty?bounds:Rectangle.Union(crop,bounds);}
                if(crop.Width*crop.Height>4000000)throw new InvalidOperationException("信号范围过大，请缩小蓝框间距。");
            }
            if(!keep())throw new OperationCanceledException();
            double start=FlashCamera.Clock();limit=start+windowMs;cancel.CancelAfter(windowMs+100);
            if(camera!=null)camera.Start();if(audio!=null)audio.Begin();
            bool armed=false,mismatch=false;double visual=-1,checkAt=start;int accepted=0;
            while(keep()&&FlashCamera.Clock()<limit&&frames<1440){
                if(audio!=null){
                    if(FlashCamera.Clock()>=checkAt){
                        int[] ignored;if(app.FollowIdentity(pin,out ignored)!="visual")throw new OperationCanceledException();
                        checkAt=FlashCamera.Clock()+75;
                    }
                    audio.Read(start,keep);audioBlocks=audio.Blocks;
                }
                if(camera!=null){
                    double acquired,source;var raw=camera.Take(audio==null?20:6,limit,cancel.Token,crop,out acquired,out source);
                    if(raw!=null&&source>=start&&source<=acquired+3&&FlashCamera.Clock()-source<120){
                        if(app.FlashBounds(pin,camera.Width,camera.Height)!=client||raw.Length!=crop.Width*crop.Height*4)throw new OperationCanceledException();
                        int bits=0;bool initial=true,unclear=false;
                        for(int i=0;i<zones.Count;i++){int state=zones[i].Measure(raw,crop);if(state!=0)initial=false;if(state<0)unclear=true;if(state==1)bits|=1<<i;}
                        frames++;
                        if(!armed){
                            if(!initial||State(app.CanvasRead())!=0)throw new InvalidOperationException("起始信号不稳定，请先恢复初始状态。");
                            armed=true;
                        }else{
                            if(Choice!=null)Choice.Observe(bits,unclear,false);
                            int valid;
                            if(!sequence.Observe(bits,source,out valid)){visual=-1;accepted=0;}
                            else if(visual<0||(accepted&valid)==0){visual=source;accepted=valid;}
                            else accepted&=valid;
                        }
                    }
                }else if(audio.Edge<0)Thread.Sleep(3);
                double now=FlashCamera.Clock();waitMs=(int)(now-start);
                if(!keep()||now>=limit)break;
                if(camera!=null&&visual<0||audio!=null&&audio.Edge<0)continue;
                if(camera!=null&&audio!=null){
                    double separation=Math.Abs(visual-audio.Edge);if(separation>join||now-Math.Min(visual,audio.Edge)>600){mismatch=true;continue;}
                    joinDelta=(int)Math.Round(separation);
                }
                hitMask=accepted;Fired=Math.Max(visual,audio==null?-1:audio.Edge);
                if(Fresh())return;throw new OperationCanceledException();
            }
            if(!keep())throw new OperationCanceledException();
            waitMs=(int)(FlashCamera.Clock()-start);
            if(sequence!=null&&hold>0&&visual<0&&(sequence.Interrupted||sequence.Held>0))
                throw new SignalIssue("unstable-signal","未持续观测到足够长的信号。");
            if(UsesSound&&audioBlocks==0)throw new SignalIssue("no-audio","未读到有效的应用输出，未把缺失的声音当作安静。");
            if(mismatch)throw new SignalIssue("join-missed","声音和画面已出现，但时间差或有效期不符。");
            if(audio!=null&&audio.Edge<0)throw new SignalIssue("no-rise","未等到先安静 120 毫秒、再达到阈值的声音。");
            throw new SignalIssue("timeout","未在时限内等到所需的新信号。");
        }
    }
}

sealed partial class Surface {
    internal FollowPin SignalPin(CanvasPixels seed){
        return new FollowPin{width=seed.ClientWidth,height=seed.ClientHeight,processBirth=Birth(this).ToString()};
    }
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll",EntryPoint="SendNotifyMessageW")]
    static extern bool QueueButton(IntPtr window,uint message,IntPtr flags,IntPtr position);
    [DllImport("user32.dll")] static extern uint MapVirtualKeyW(uint code,uint kind);
    [StructLayout(LayoutKind.Sequential)] struct FocusState {
        internal int size,flags;internal IntPtr active,focus,capture,menu,move,caret;internal int l,t,r,b;
    }
    [DllImport("user32.dll")] static extern bool GetGUIThreadInfo(uint thread,ref FocusState state);
    // Keep a generation so an Esc seen by a worker survives input release.
    static int escapeGeneration;
    internal static int EscapeGeneration {get{return Volatile.Read(ref escapeGeneration);}}
    internal static bool SignalStop(){
        if(GetAsyncKeyState(27)>=0)return false;
        Interlocked.Increment(ref escapeGeneration);return true;
    }
    static readonly Dictionary<string,int> LocalKeys=new Dictionary<string,int>{
        {"ArrowLeft",37},{"ArrowRight",39},{"ArrowUp",38},{"ArrowDown",40},{"PageUp",33},{"PageDown",34},{"Home",36},{"End",35},{"Space",32}
    };
    internal bool HasChoiceFocus(string gesture,IntPtr child){
        if(!LocalKeys.ContainsKey(gesture))return true;
        int owner;var thread=GetWindowThreadProcessId(child,out owner);
        var state=new FocusState{size=Marshal.SizeOf(typeof(FocusState))};
        return thread!=0&&owner==pid&&GetGUIThreadInfo((uint)thread,ref state)&&state.focus==child;
    }
    internal static string InputLabel(string gesture){
        if(SystemAction(gesture))return SystemCaption(gesture);
        switch(gesture){
            case "Ctrl+A":return "在标准文本框内全选 (Ctrl+A)";
            case "Ctrl+Home":return "把光标移到文本开头 (Ctrl+Home)";
            case "Ctrl+End":return "把光标移到文本末尾 (Ctrl+End)";
            case "choice":return "按蓝框选择一项";case "tap":return "左键单击";case "secondary":return "右键单击";
            case "wheelUp":return "向上滚动一格";case "wheelDown":return "向下滚动一格";
            case "followTap":return "青框内连续定位后单击一次";case "follow":return "限区跟随悬停";case "drag":return "拖到紫色终点";case "Space":return "按空格键";
            default:if(gesture!=null&&LocalKeys.ContainsKey(gesture))return "按 "+gesture+" 键";
                throw new ArgumentException("不支持此画面动作。");
        }
    }
    internal void SignalInput(CanvasPixels frame,Rectangle box,IntPtr expected,string gesture,CanvasDrag drag,CanvasSignal signal,Func<bool> live,Action started,Action pressed=null,int holdMs=0){
        InputLabel(gesture);
        if(SystemAction(gesture)||gesture=="followTap")throw new InvalidOperationException("请核对输入方式。");
        if(gesture=="choice")throw new InvalidOperationException("缺少唯一可执行的分支。");
        if(gesture=="follow")throw new InvalidOperationException("悬停必须使用单独确认的跟随范围。");
        IntPtr position,reply;var child=HitClient(frame,box,out position);
        int owner,key;var thread=GetWindowThreadProcessId(child,out owner);
        if(thread==0||owner!=pid||child!=expected||SignalStop())throw new OperationCanceledException();
        var focus=new FocusState{size=Marshal.SizeOf(typeof(FocusState))};
        if(!GetGUIThreadInfo((uint)thread,ref focus)||focus.capture!=IntPtr.Zero||focus.menu!=IntPtr.Zero||focus.move!=IntPtr.Zero)
            throw new InvalidOperationException("窗口正在处理其他输入，请先结束菜单或拖动。");
        if(PhysicalInput())
            throw new InvalidOperationException("正在使用鼠标或组合键，本次已取消。");
        if(gesture=="drag"){
            if(drag==null)throw new InvalidOperationException("无法核对拖动终点。");
            DragInput(frame,box,drag,signal,child,thread,position,live,started);return;
        }
        if(gesture.StartsWith("Ctrl+")){
            // EM_SETSEL is scoped to this Edit. Never press a global modifier.
            if(signal!=null||pressed!=null||focus.focus!=child||!String.Equals(ClassOf(child),"Edit",StringComparison.OrdinalIgnoreCase)||
               !SameInput(child,thread,"Home",false)||!HasChoiceFocus("Home",child))
                throw new InvalidOperationException("只支持已聚焦的标准文本框，未发送组合键。");
            bool all=gesture=="Ctrl+A";int at=gesture=="Ctrl+End"?Int32.MaxValue:0;
            if(SignalTarget(frame,box)!=child||!live()||frame.Age>400||!ActiveCanvas||!HasChoiceFocus("Home",child))throw new OperationCanceledException();
            started();
            if(CanvasMessage(child,0xb1,new IntPtr(at),new IntPtr(all?-1:at),0x22,300,out reply)==IntPtr.Zero||
               GetWindowThreadProcessId(child,out owner)!=thread||owner!=pid||!live()||!ActiveCanvas||!HasChoiceFocus("Home",child))
                throw new InvalidOperationException("选区未核实，请在原窗口检查，不要重发。");
            if(!all&&CanvasMessage(child,0xb7,IntPtr.Zero,IntPtr.Zero,0x22,200,out reply)==IntPtr.Zero)
                throw new InvalidOperationException("光标滚动未确认，请核对原操作。");
            return;
        }
        bool primary=gesture=="tap";
        uint down=primary?0x201u:0x204u,up=primary?0x202u:0x205u;
        IntPtr flags=new IntPtr(primary?1:2),released=IntPtr.Zero,endPosition=position;
        if(LocalKeys.TryGetValue(gesture,out key)){
            if(focus.focus!=child||GetAsyncKeyState(key)<0)throw new InvalidOperationException("标记所在子窗口没有键盘焦点，或按键仍在使用。请先检查焦点。");
            uint code=MapVirtualKeyW((uint)key,0);if(code==0)throw new InvalidOperationException("键盘布局不支持该键。");
            int signature=(int)((code&255)<<16)|1|(key==32?0:1<<24);
            down=0x100;up=0x101;flags=released=new IntPtr(key);
            position=new IntPtr(signature);endPosition=new IntPtr(signature|unchecked((int)0xC0000000));
        }else if(gesture=="wheelUp"||gesture=="wheelDown"){
            var point=new ScreenPoint{x=position.ToInt32()&65535,y=(position.ToInt32()>>16)&65535};
            if(!ClientToScreen(child,ref point)||point.x<short.MinValue||point.x>short.MaxValue||point.y<short.MinValue||point.y>short.MaxValue)
                throw new InvalidOperationException("滚动位置超出可用范围。");
            down=0x20a;up=0;flags=new IntPtr((gesture=="wheelUp"?120:-120)<<16);position=new IntPtr((point.x&65535)|(point.y<<16));
        }
        if(SignalTarget(frame,box)!=child||!live()||SignalStop()||!ActiveCanvas||frame.Age>600)throw new OperationCanceledException();
        if(signal!=null&&signal.Choice!=null&&!HasChoiceFocus(gesture,child))throw new SignalIssue("branch-focus","按键焦点已变化。");
        if(pressed!=null&&up==0)throw new InvalidOperationException("滚轮不支持按住。");
        started();
        if(pressed==null&&up!=0){
            // Submit both edges to the same window thread before waiting. A
            // blocked down handler cannot hold the release hostage. WM_NULL
            // checks responsiveness, not whether the application accepted it.
            if(!QueueButton(child,down,flags,position))throw new SignalIssue("input-refused","原窗口未接受按下。");
            if(GetWindowThreadProcessId(child,out owner)!=thread||owner!=pid||RootOf(child,2)!=hwnd||
                !QueueButton(child,up,released,endPosition))
                throw new SignalIssue("drive-release","无法向原窗口提交松开，请核对原操作。");
            if(CanvasMessage(child,0,IntPtr.Zero,IntPtr.Zero,0x22,220,out reply)==IntPtr.Zero)
                throw new SignalIssue("input-uncertain","窗口响应未确认，请核对原操作。");
            return;
        }
        try{
            uint timeout=pressed==null?650u:(uint)Math.Min(90,Math.Max(1,holdMs));
            bool confirmed=CanvasMessage(child,down,flags,position,0x22,timeout,out reply)!=IntPtr.Zero;
            // A timed-out window procedure may already own the press. Its reply
            // cannot extend or shorten the hold. WhileHeld still checks stop and ownership.
            if(pressed!=null)pressed();
            if(!confirmed)throw new InvalidOperationException("窗口未及时响应，请核对原号。");
        }finally{
            // A cancelled wait still owes the original child its key/button up.
            if(up!=0&&(GetWindowThreadProcessId(child,out owner)!=thread||owner!=pid||RootOf(child,2)!=hwnd||
                CanvasMessage(child,up,released,endPosition,0x22,220,out reply)==IntPtr.Zero))
                throw new SignalIssue("drive-release","未确认原窗口收到松开消息。请检查按键或鼠标状态。");
        }
    }
}
