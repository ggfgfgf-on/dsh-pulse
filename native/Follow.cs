using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Windows.Automation;
using System.Runtime.InteropServices;
using System.Threading.Tasks;

sealed partial class Surface {
    [StructLayout(LayoutKind.Sequential)] struct ScreenPoint {internal int x,y;}
    [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr handle,ref ScreenPoint point);

    // UIA data stays in the native process. Never send names, values or durable keys.
    internal sealed class FollowPin {
        internal string anchor,root,version;
        internal int[] region;
        internal int width,height;
        internal string processBirth;
    }
    static double Intersection(int[] a,int[] b){
        double same=Math.Max(0,Math.Min(a[2],b[2])-Math.Max(a[0],b[0]))*Math.Max(0,Math.Min(a[3],b[3])-Math.Max(a[1],b[1]));
        return same/Math.Max(1,(a[2]-a[0])*(a[3]-a[1])+(b[2]-b[0])*(b[3]-b[1])-same);
    }
    int[] FollowBox(AutomationElement item,Rect size,ScreenPoint origin){
        var bounds=item.Cached.BoundingRectangle;
        if(bounds.IsEmpty||bounds.Width<1||bounds.Height<1)throw new RecordPause("bounds");
        var box=new[]{(int)Math.Round((bounds.Left-origin.x)*1000/size.w),(int)Math.Round((bounds.Top-origin.y)*1000/size.h),
            (int)Math.Round((bounds.Right-origin.x)*1000/size.w),(int)Math.Round((bounds.Bottom-origin.y)*1000/size.h)};
        return box;
    }
    partial void CountFollowUia();
    internal string FollowIdentity(FollowPin pin,out int[] area){
        area=null;Check();Rect size;var origin=new ScreenPoint();
        using(var p=System.Diagnostics.Process.GetProcessById(pid))if(pin.processBirth!=p.StartTime.ToUniversalTime().Ticks.ToString())return "binding";
        if(!GetClientRect(hwnd,out size)||size.w<20||size.h<20||!ClientToScreen(hwnd,ref origin))return "geometry";
        if(pin.width==0){pin.width=size.w;pin.height=size.h;}
        if(size.w!=pin.width||size.h!=pin.height)return "geometry";
        if(pin.region==null)return "visual";
        return FollowRecord(pin,size,origin,out area);
    }
    string FollowRecord(FollowPin pin,Rect size,ScreenPoint origin,out int[] area){
        area=null;CountFollowUia();
        // One UIA snapshot of direct, explicitly marked controls. Do not read their names or values.
        var request=new CacheRequest{TreeScope=TreeScope.Element|TreeScope.Children,AutomationElementMode=AutomationElementMode.None};
        foreach(var prop in new[]{AutomationElement.RuntimeIdProperty,AutomationElement.ProcessIdProperty,
            AutomationElement.BoundingRectangleProperty,AutomationElement.IsEnabledProperty,AutomationElement.IsOffscreenProperty,
            AutomationElement.IsPasswordProperty,AutomationElement.HelpTextProperty,AutomationElement.ControlTypeProperty})request.Add(prop);
        AutomationElement window;using(request.Activate())window=AutomationElement.FromHandle(hwnd);
        var header=RecordHeader.Match(window.Cached.HelpText??"");
        if(!header.Success||window.Cached.ProcessId!=pid)return "unbound";
        var key=String.Join(".",(int[])window.GetCachedPropertyValue(AutomationElement.RuntimeIdProperty));
        if(key.Length==0)return "binding";
        if(pin.root==null){pin.root=key;pin.version=header.Value;}
        if(pin.root!=key||pin.version!=header.Value)return "binding";
        int total=int.Parse(header.Groups[2].Value);if(total>48)return "unbound";
        var seen=new HashSet<string>();var ids=new HashSet<string>();int count=0;int[] selected=null;string selectedKey=null;
        var children=window.CachedChildren;if(children==null||children.Count>96)return "unbound";
        foreach(AutomationElement item in children){
            var c=item.Cached;var tag=c.HelpText??"";if(!tag.StartsWith("dsh.record",StringComparison.Ordinal))continue;
            var marker=RecordMarker.Match(tag);
            if(!marker.Success||!seen.Add(tag)||c.ProcessId!=pid||c.IsPassword||!c.IsEnabled||c.IsOffscreen)return "binding";
            var uid=String.Join(".",(int[])item.GetCachedPropertyValue(AutomationElement.RuntimeIdProperty));
            if(uid.Length==0||!ids.Add(uid))return "binding";
            var rect=FollowBox(item,size,origin);count++;
            string ident=uid+"/"+tag+"/"+c.ControlType.Id;
            if(pin.anchor==null?Intersection(pin.region,rect)>=.55:ident==pin.anchor){
                if(selected!=null)return "unbound";selected=rect;selectedKey=ident;
            }
        }
        if(count!=total||selected==null)return pin.anchor==null?"unbound":"binding";
        pin.anchor=selectedKey;area=selected;Check();
        if(area.Any(x=>x<0||x>1000)||area[2]<=area[0]||area[3]<=area[1])return "geometry";
        return "same";
    }
}

sealed partial class Studio {
    // Dragging on the local preview only selects a region; it never sends pointer input.
    Point? pickStart,pickEnd;int[] localSelection;double pickUntil;
    sealed class LocalAppearance {
        readonly int width,height;readonly int[] values,dense;
        public LocalAppearance(Bitmap picture,int[] region){
            width=picture.Width;height=picture.Height;values=Signature(picture,region);dense=Signature(picture,region,32);
        }
        static int[] Signature(Bitmap picture,int[] region,int side=16){
            int[] samples=new int[side*side*3];int next=0;
            for(int y=0;y<side;y++)for(int x=0;x<side;x++){
                int px=(int)((region[0]+(region[2]-region[0])*(x+.5)/side)*picture.Width/1000);
                int py=(int)((region[1]+(region[3]-region[1])*(y+.5)/side)*picture.Height/1000);
                var color=picture.GetPixel(px,py);samples[next++]=color.R;samples[next++]=color.G;samples[next++]=color.B;
            }
            return samples;
        }
        internal object Describe(int[] region,bool detail){return Exemplar.Describe(values,region,width,height,detail?dense:null);}
        internal object View(int[] region){
            var light=new int[1024];var bands=new int[32];int lo=255,hi=0;
            for(int i=0;i<1024;i++){
                int k=i*3,r=dense[k],g=dense[k+1],b=dense[k+2],j=2*((i/256)*4+(i%32)/8);
                light[i]=(77*r+150*g+29*b)>>8;lo=Math.Min(lo,light[i]);hi=Math.Max(hi,light[i]);
                bands[j]+=r-g;bands[j+1]+=b-g;
            }
            if(hi-lo<50)return null;
            var grid=new char[1024];int low=0,high=0,edges=0;
            for(int i=0;i<1024;i++){
                int level=(light[i]-lo)*15/(hi-lo);grid[i]="0123456789abcdef"[level];
                if(level<=5)low++;if(level>=9)high++;
                if(i%32!=0&&Math.Abs(light[i]-light[i-1])>=32)edges++;
                if(i>=32&&Math.Abs(light[i]-light[i-32])>=32)edges++;
            }
            if(low<40||high<40||edges<60)return null;
            for(int i=0;i<bands.Length;i++)bands[i]=(int)Math.Round(bands[i]/512.0);
            return new{box=region,aspect=(int)Math.Round(10000.0*width/height),shade=new string(grid),chroma=bands};
        }
        public bool Matches(Bitmap picture,int[] region){
            if(width!=picture.Width||height!=picture.Height)return false;
            var current=Signature(picture,region);int delta=0,large=0;
            for(int i=0;i<current.Length;i++){int error=Math.Abs(current[i]-values[i]);delta+=error;if(error>50)large++;}
            return delta<=14*current.Length&&large*10<=current.Length;
        }
    }
    LocalAppearance pickedPatch;int pickId;
    bool previewAllowed,learnEnabled;
    RectangleF PreviewArea(){
        var pic=image.Image;if(pic==null)return RectangleF.Empty;
        float k=Math.Min(image.Width/(float)pic.Width,image.Height/(float)pic.Height);
        float w=pic.Width*k,h=pic.Height*k;
        return new RectangleF((image.Width-w)/2,(image.Height-h)/2,w,h);
    }
    partial void SetupFollowPicker(){
        image.MouseDown+=(s,e)=>{
            if(useClock&&win!=null&&!previewAllowed){info.Text="跟随权限已撤销，请再点「仅预览所选窗口」。";return;}
            if(useClock&&win!=null&&(mic.Checked||reading||applying||waiting||identityPreview.Checked||pending!=null)){
                info.Text="请关闭麦克风、退出记录核对，等当前操作结束后再选框。";return;
            }
            if(e.Button!=System.Windows.Forms.MouseButtons.Left||!useClock||win==null||last==null||
               follow!=null||flash!=null||pending!=null||reading||applying||waiting||identityPreview.Checked)return;
            if(!PreviewArea().Contains(e.X,e.Y)){
                ForgetSelection();Send(new{kind="follow-selection",id,region=(int[])null});
                info.Text="此处是预览留白，已清除旧选区。请在画面里重新拖框。";return;
            }
            pickStart=pickEnd=e.Location;localSelection=null;pickedPatch=null;image.Capture=true;image.Invalidate();
            Send(new{kind="follow-selection",id,region=(int[])null});
        };
        image.MouseMove+=(s,e)=>{if(pickStart.HasValue&&localSelection==null&&image.Capture){pickEnd=e.Location;image.Invalidate();}};
        image.MouseUp+=(s,e)=>{
            if(!pickStart.HasValue||!image.Capture||e.Button!=System.Windows.Forms.MouseButtons.Left)return;
            CompletePick(e.Location);image.Capture=false;
        };
        image.MouseCaptureChanged+=(s,e)=>{
            if(image.Capture||localSelection!=null||!pickStart.HasValue)return;
            pickStart=pickEnd=null;image.Invalidate();info.Text="拖框中断，当前没有选区。请重新拖框。";
        };
    }
    void CompletePick(Point end){
        var b=PreviewArea();if(!pickStart.HasValue||b.Width<=0||b.Height<=0||win==null||last==null)return;
        var a=pickStart.Value;pickEnd=end;
        Func<float,float,int> unit=(p,length)=>Math.Max(0,Math.Min(1000,(int)Math.Round(1000*p/length)));
        int[] box={unit(Math.Min(a.X,end.X)-b.Left,b.Width),unit(Math.Min(a.Y,end.Y)-b.Top,b.Height),
            unit(Math.Max(a.X,end.X)-b.Left,b.Width),unit(Math.Max(a.Y,end.Y)-b.Top,b.Height)};
        double scale=Math.Min(1,Math.Min(640.0/last.Width,400.0/last.Height));
        int w=(int)Math.Round(last.Width*scale),h=(int)Math.Round(last.Height*scale);
        double bw=Math.Round(w*box[2]/1000.0)-Math.Round(w*box[0]/1000.0),bh=Math.Round(h*box[3]/1000.0)-Math.Round(h*box[1]/1000.0);
        if(Math.Min(bw,bh)<20||Math.Max(bw,bh)>250){
            pickStart=pickEnd=null;localSelection=null;info.Text="请重新框选。处理图上的宽、高都要在 20–250 像素内。";
        }else{
            localSelection=box;pickUntil=ClockMs()+20000;
            pickedPatch=new LocalAppearance(last,box);pickId++;
            info.Text=learnEnabled?"20 秒内 /pulse learn badge 保存轮廓；加 view 保存外观或 detail 保存色差和边缘。":
                "20 秒内可用 /pulse follow visual。保存示范需先 /pulse close，再用 /pulse uniform precise。";
        }
        Send(new{kind="follow-selection",id,region=localSelection,pickId});image.Invalidate();
    }
    void ForgetSelection(){
        pickStart=pickEnd=null;localSelection=null;pickUntil=0;pickedPatch=null;image.Capture=false;image.Invalidate();
    }
    static RectangleF LabelRect(RectangleF area,RectangleF box,SizeF size,List<RectangleF> used){
        float w=Math.Min(area.Width,Math.Max(22,size.Width+5)),h=Math.Min(area.Height,Math.Max(18,size.Height+2));
        float bestCost=Single.MaxValue;var best=RectangleF.Empty;
        foreach(float y in new[]{box.Top-h-1,box.Bottom+1,box.Top,box.Top-2*h-2,box.Bottom+h+2}){
            foreach(float x in new[]{box.Left,box.Right-w,box.Right+1,box.Left-w-1}){
                var r=new RectangleF(Math.Max(area.Left,Math.Min(area.Right-w,x)),Math.Max(area.Top,Math.Min(area.Bottom-h,y)),w,h);
                float cost=used.Sum(t=>{var joint=RectangleF.Intersect(t,r);return joint.Width*joint.Height;});
                if(cost<bestCost){bestCost=cost;best=r;}
                if(cost==0)return r;
            }
        }
        return best;
    }
    sealed class FollowMark {internal int slot,generation;internal int[] region;internal bool provisional;}
    sealed class FollowLease {
        internal FollowMark[] marks;
        internal Surface.TrackBook book;internal Surface.TrackPair pair;internal string evidenceFailure;
        internal FastColors colors;
        internal PreviewPace pace;
        internal string source;internal int epoch,samples;
        internal int duration,limit,expiry;internal bool visual,find,even;internal double newest;
        internal LocalAppearance initial;internal int[] region;internal bool provisional;
        internal double origin,readAt,shown;internal int[] candidate;internal Surface target;internal Surface.FollowPin pin;
    }
    FollowLease follow;bool followReading;
    string closedFollow;int closedEpoch;
    void CloseFollowReport(){
        var previous=follow;ClearFollow();
        if(previous!=null){closedEpoch=previous.epoch;closedFollow=previous.source;}
    }
    partial void PaintFollow(Graphics g){
        if(pickStart.HasValue&&pickEnd.HasValue){
            var a=pickStart.Value;var endPoint=pickEnd.Value;var clip=PreviewArea();
            var selected=RectangleF.Intersect(clip,new RectangleF(Math.Min(a.X,endPoint.X),Math.Min(a.Y,endPoint.Y),Math.Abs(a.X-endPoint.X),Math.Abs(a.Y-endPoint.Y)));
            if(!selected.IsEmpty)using(var pen=new Pen(Color.Gold,2))g.DrawRectangle(pen,selected.X,selected.Y,selected.Width,selected.Height);
        }
        var f=follow;var pic=image.Image;
        if(f==null||pic==null||ClockMs()-f.shown>=f.expiry)return;
        if(f.marks!=null){
            var used=new List<RectangleF>();
            var bounds=PreviewArea();
            foreach(var mark in f.marks){
                var box=mark.region;float left=bounds.X+bounds.Width*box[0]/1000,top=bounds.Y+bounds.Height*box[1]/1000;
                var color=mark.provisional?Color.Gold:Color.FromArgb(67,235,202);
                using(var pen=new Pen(color,2))using(var brush=new SolidBrush(color)){
                    if(mark.provisional)pen.DashStyle=System.Drawing.Drawing2D.DashStyle.Dash;
                    g.DrawRectangle(pen,left,top,bounds.Width*(box[2]-box[0])/1000,bounds.Height*(box[3]-box[1])/1000);
                    string label=mark.generation>0?mark.generation+":"+mark.slot:mark.slot.ToString();
                    var rect=LabelRect(bounds,new RectangleF(left,top,bounds.Width*(box[2]-box[0])/1000,bounds.Height*(box[3]-box[1])/1000),g.MeasureString(label,image.Font),used);
                    used.Add(rect);g.FillRectangle(brush,rect);g.DrawString(label,image.Font,Brushes.Black,rect.Left+2,rect.Top+1);
                }
            }
            InspectTrackPaint(f.shown,f.marks.Length);
            return;
        }
        if(f.candidate==null)return;
        float zoom=Math.Min(image.Width/(float)pic.Width,image.Height/(float)pic.Height);
        float w=pic.Width*zoom,h=pic.Height*zoom;var b=f.candidate;
        float x=(image.Width-w)/2+w*b[0]/1000,y=(image.Height-h)/2+h*b[1]/1000;
        using(var pen=new Pen(f.provisional?Color.Gold:Color.FromArgb(67,235,202),2)){
            if(f.provisional)pen.DashStyle=System.Drawing.Drawing2D.DashStyle.Dash;
            g.DrawRectangle(pen,x,y,w*(b[2]-b[0])/1000,h*(b[3]-b[1])/1000);
            InspectTrackPaint(f.shown,1);
        }
    }
    partial void SetFollowPreview(bool enabled){previewAllowed=enabled;learnEnabled=false;}
    partial void FollowAcquiring(double acquired){
        var f=follow;if(f==null||!f.visual||acquired<f.origin)return;
        f.newest=acquired;f.candidate=null;f.marks=null;image.Invalidate();
        if(f.colors!=null&&f.colors.Gather)info.Text="正在核对新画面 · 暂无当前位置 · Esc 停止";
        Send(new{kind="follow-replace",source=f.source,id,acquired});
    }
    partial void FollowBegin(double stamp);
    partial void InspectPacePicture(Bitmap picture,double acquired);
    partial void InspectTrackReceipt(double acquired,string status);
    partial void InspectTrackPaint(double acquired,int count);
    double recallUntil;string recallHint;
    void FollowNotice(Dictionary<string,object> packet){
        info.Text=(string)packet["text"];
        recallUntil=packet.ContainsKey("recallUntil")?Convert.ToDouble(packet["recallUntil"]):0;
        recallHint=recallUntil>0?info.Text:null;
    }
    partial void FastClockLost(){
        if(follow==null||follow.colors==null&&!follow.even)return;
        string source=follow.source;CloseFollowReport();Send(new{kind="follow-error",id,source,reason="clock"});
    }
    partial void ClearFollow(){
        EndFlash();
        FastClock(0);
        recallUntil=0;recallHint=null;
        closedFollow=null;ForgetSelection();
        if(follow!=null){follow=null;info.Text="实时观察已结束。";}
    }
    partial void InspectLocalNotice(Dictionary<string,object> packet);
    partial void FollowCommand(Dictionary<string,object> packet){
        int epoch=Convert.ToInt32(packet["id"]);string source=(string)packet["source"],kind=(string)packet["kind"];
        if(epoch!=id||closing)return;
        if(kind=="follow-picker"){learnEnabled=previewAllowed&&alarm!=null&&packet.ContainsKey("learn")&&true.Equals(packet["learn"]);return;}
        if(kind=="follow-learn"){LearnSelection(packet,source);return;}
        if(kind=="follow-flash-start"){StartFlash(packet,epoch,source);return;}
        if(flash!=null&&flash.source==source&&kind=="follow-stop"){EndFlash();FollowNotice(packet);return;}
        if(flash!=null&&flash.source==source&&kind=="follow-flash-info"){InspectLocalNotice(packet);info.Text=(string)packet["text"];return;}
        if(kind=="follow-start"){
            if(flash!=null||flashDraining||follow!=null||followReading||!useClock||!previewAllowed||win==null||identityPreview.Checked||waiting||reading||applying||pending!=null||mic.Checked){
                Send(new{kind="follow-error",id,source,reason="unavailable"});return;
            }
            int[] region=((System.Collections.IEnumerable)packet["region"]).Cast<object>().Select(Convert.ToInt32).ToArray();
            if(region.Length!=4||region.Any(x=>x<0||x>1000)||region[2]<=region[0]||region[3]<=region[1])return;
            bool paired=(bool)packet["uia"];
            bool visual=packet.ContainsKey("visual")&&(bool)packet["visual"];
            int seconds=visual?Convert.ToInt32(packet["seconds"]):4;
            bool scene=packet.ContainsKey("scene")&&true.Equals(packet["scene"]);
            bool recover=packet.ContainsKey("recover")&&true.Equals(packet["recover"]);
            bool sustained=packet.ContainsKey("longTracks")&&true.Equals(packet["longTracks"]);
            bool recordsForBlobs=packet.ContainsKey("trackUia")&&true.Equals(packet["trackUia"]);
            if(recordsForBlobs&&!sustained){Send(new{kind="follow-error",id,source,reason="protocol"});return;}
            if(sustained&&(!visual||scene||recover||!packet.ContainsKey("tracks")||!true.Equals(packet["tracks"])||!packet.ContainsKey("hz")||paired)){
                Send(new{kind="follow-error",id,source,reason="protocol"});return;
            }
            bool single=visual&&!paired&&!sustained&&!scene&&(!packet.ContainsKey("find")||!true.Equals(packet["find"]))&&!packet.ContainsKey("hz");
            bool sliced=packet.ContainsKey("segmentSeconds");
            int segment=sliced?Convert.ToInt32(packet["segmentSeconds"]):0;
            if(sliced&&(!single||segment<4||segment>300||segment>seconds)||
            seconds<4||seconds>(sliced?86400:sustained?1800:(scene||recover)?300:60)||visual&&paired||
                recover&&(!visual||scene||true.Equals(packet["find"])||packet.ContainsKey("hz"))||
                scene&&(!visual||alarm==null||!packet.ContainsKey("find")||!true.Equals(packet["find"])||packet.ContainsKey("pickId")||packet.ContainsKey("hz"))){
                Send(new{kind="follow-error",id,source,reason="protocol"});return;
            }
            int hz=packet.ContainsKey("hz")?Convert.ToInt32(packet["hz"]):0;
            bool adaptive=packet.ContainsKey("adaptive")&&packet["adaptive"] is bool&&(bool)packet["adaptive"];
            bool even=packet.ContainsKey("even")&&true.Equals(packet["even"]);
            if(even&&(!visual||paired||hz!=0||alarm==null||!packet.ContainsKey("find")||!true.Equals(packet["find"])||packet.ContainsKey("pickId"))){
                Send(new{kind="follow-error",id,source,reason=alarm==null?"clock":"protocol"});return;
            }
            if(adaptive&&hz!=60){Send(new{kind="follow-error",id,source,reason="protocol"});return;}
            FastColors fast=null;
            if(sustained&&hz==0){Send(new{kind="follow-error",id,source,reason="protocol"});return;}
            if(hz!=0){
                if(alarm==null){Send(new{kind="follow-error",id,source,reason="clock"});return;}
                try{
                    if(!visual||paired||!(bool)packet["find"]||(!adaptive&&!sustained&&seconds>12)||sustained&&(hz!=30&&hz!=60||adaptive)||(hz!=12&&hz!=30&&hz!=60)||packet.ContainsKey("pickId"))throw new ArgumentException();
                    var colors=((System.Collections.IEnumerable)packet["colors"]).Cast<string>().ToArray();
                    var shapes=((System.Collections.IEnumerable)packet["shapes"]).Cast<string>().ToArray();
                    bool gather=packet.ContainsKey("tracks")&&true.Equals(packet["tracks"]);
                    if(gather&&(adaptive||colors.Length!=1||shapes.Length!=1))throw new ArgumentException();
                    fast=new FastColors(colors,shapes,false,false,gather,sustained);
                }catch(Exception){Send(new{kind="follow-error",id,source,reason="protocol"});return;}
            }
            LocalAppearance initial=null;
            if(visual&&packet.ContainsKey("pickId")){
                if(localSelection==null||pickedPatch==null||!localSelection.SequenceEqual(region)||pickId!=Convert.ToInt32(packet["pickId"])||ClockMs()>=pickUntil){
                    Send(new{kind="follow-error",id,source,reason="selection"});return;
                }
                initial=pickedPatch;
            }
            ForgetSelection();
            recallUntil=0;recallHint=null;
            var pin=new Surface.FollowPin{region=paired?region:null,processBirth=(string)packet["birth"]};
            closedFollow=null;
            follow=new FollowLease{book=recordsForBlobs?new Surface.TrackBook():null,even=even,colors=fast,pace=adaptive?new PreviewPace():null,find=packet.ContainsKey("find")&&(bool)packet["find"],initial=initial,region=region,duration=seconds*1000,limit=(hz==0?12:hz)*seconds,expiry=visual?120:190,visual=visual,epoch=id,target=win,source=source,pin=pin,origin=ClockMs()};
            if(even||hz!=0){FastClock(even?12:hz,seconds);if(follow==null)return;}
            info.Text=recordsForBlobs?"同貌观察 · 核对取帧前后的窗口记录。Esc 停止。":paired?"实时观察 · 正在核对 UIA 记录。Esc 停止。":"实时观察 · 仅核对外观。Esc 停止。";
            bool records=packet.ContainsKey("records")&&true.Equals(packet["records"]);
            object owner=null;
            if(records){
                try{owner=win.MotionWindow();}
                catch{ClearFollow();Send(new{kind="follow-error",id,source,reason="association"});return;}
                info.Text="实时观察 · 等待外观与同窗记录。Esc 停止。";
            }
            FollowBegin(follow.origin);
            if(records)Send(new{kind="follow-started",id,source,origin=follow.origin,owner});
            else Send(new{kind="follow-started",id,source,origin=follow.origin});
            return;
        }
        if(kind=="follow-stop"&&follow==null&&closedFollow==source&&closedEpoch==epoch){
            FollowNotice(packet);closedFollow=null;return;
        }
        if(follow==null||follow.source!=source)return;
        if(kind=="follow-stop"){ClearFollow();FollowNotice(packet);return;}
        if(kind=="follow-regroup"&&follow.colors!=null&&follow.colors.Gather&&follow.book==null){
            var selection=packet.ContainsKey("slots")?packet["slots"] as System.Collections.IEnumerable:null;
            int[] slots=selection==null?null:selection.Cast<object>().Select(Convert.ToInt32).ToArray();
            if(slots!=null&&(slots.Length<1||slots.Length>8||slots.Any(v=>v<1||v>8)||slots.Distinct().Count()!=slots.Length))return;
            if(follow.marks!=null)follow.marks=slots==null?null:follow.marks.Where(m=>!slots.Contains(m.slot)).ToArray();
            follow.candidate=null;image.Invalidate();info.Text=slots==null?"重新编号中 · 已撤销原组位置。":"仅为失联项重新编号，等待分离。";return;
        }
        if(kind=="follow-feedback"){
            double acquired=Convert.ToDouble(packet["acquired"]),age=ClockMs()-acquired;
            if(age<0||age>=follow.expiry||follow.visual&&acquired<follow.newest||acquired<follow.shown){
                InspectTrackReceipt(acquired,age<0||age>=follow.expiry?"stale":"superseded");return;
            }
            follow.shown=acquired;follow.candidate=null;
            follow.marks=null;
            if(follow.visual&&packet.ContainsKey("targets")){
                var marks=new List<FollowMark>();
                foreach(var obj in (System.Collections.IEnumerable)packet["targets"]){
                    var entry=(Dictionary<string,object>)obj;
                    if(entry["region"]==null)continue;
                    var b=((System.Collections.IEnumerable)entry["region"]).Cast<object>().Select(Convert.ToInt32).ToArray();
                    if(b.Length!=4||b.Any(x=>x<0||x>1000)||b[0]>=b[2]||b[1]>=b[3])return;
                    marks.Add(new FollowMark{generation=entry.ContainsKey("generation")?Convert.ToInt32(entry["generation"]):0,slot=Convert.ToInt32(entry["slot"]),region=b,provisional=(string)entry["state"]=="candidate"});
                }
                follow.marks=marks.ToArray();
            }
            follow.provisional=follow.visual&&(Convert.ToInt32(packet["segment"])>1||packet.ContainsKey("status")&&"candidate".Equals(packet["status"]));
            var region=packet["region"] as System.Collections.IEnumerable;
            if(region!=null){
                var values=region.Cast<object>().Select(Convert.ToInt32).ToArray();
                if(values.Length==4&&values.All(v=>v>=0&&v<=1000))follow.candidate=values;
            }
            info.Text=(string)packet["text"];image.Invalidate();
            InspectTrackReceipt(acquired,"accepted");
            if(follow.even&&follow.samples==1&&time.ElapsedMilliseconds>=fastStart+55){
                nextGrab=time.ElapsedMilliseconds;WakePreview();
            }
        }
    }
    partial void FollowTick(){
        if(recallUntil>0&&ClockMs()>=recallUntil){
            if(info.Text==recallHint)info.Text="查找记录已过期，请用 /pulse follow find 重新查找。";
            recallUntil=0;recallHint=null;
        }
        if(localSelection!=null&&ClockMs()>=pickUntil){ForgetSelection();Send(new{kind="follow-selection",id,region=(int[])null});info.Text="选区已过期，请在预览图重新拖框。";}
        if(follow==null)return;
        if(follow.shown>0&&ClockMs()-follow.shown>=follow.expiry){
            if(follow.candidate!=null||follow.marks!=null){follow.candidate=null;follow.marks=null;image.Invalidate();}
            info.Text="画面已过期，暂无位置。";
        }
        if(followReading && follow.readAt>0 && ClockMs()-follow.readAt>=follow.expiry){
            var source=follow.source;CloseFollowReport();Send(new{kind="follow-error",source,id,reason="stale"});return;
        }
        if(ClockMs()-follow.origin>=follow.duration){var source=follow.source;CloseFollowReport();Send(new{kind="follow-end",source,id});}
    }
    // Reuse the preview bitmap; one asynchronous reader at most, no backlog.
    partial void FollowPreview(Bitmap frame,double acquired){
        var f=follow;
        if(f==null||f.samples>=f.limit||acquired<f.origin||acquired-f.origin>=f.duration)return;
        if(f.visual){
            if(f.initial!=null){
                if(!f.initial.Matches(frame,f.region)){
                    CloseFollowReport();Send(new{kind="follow-error",id,source=f.source,reason="selection"});return;
                }
                f.initial=null;
            }
            // At 80 ms the preview produces 12.5 fps. Reserve evidence for the end
            // of the lease without pinning an outdated box on a skipped preview.
            // Leave enough time for the final sample to return before the lease expires.
            double lead=f.find&&f.samples>=f.limit-2?22:0;
            if(!f.even&&f.colors==null&&(acquired-f.origin+lead)*12<f.samples*1000)return;
        }
        if(followReading)return;
        InspectPacePicture(frame,acquired);
        followReading=true;f.readAt=acquired;var clone=(Bitmap)frame.Clone();int ordinal=++f.samples;
        if(f.colors!=null){ReadColors(f,clone,acquired,ClockMs(),ordinal);return;}
        ReadFollow(f,clone,acquired,ClockMs(),ordinal);
    }
    async void ReadColors(FollowLease f,Bitmap copy,double acquired,double ready,int ordinal){
        try{
            FastColors.Item[] rows=null;
            var pair=f.pair;f.pair=null;
            string why=await Task.Run(()=>{
                using(copy){
                    if(closing||f.epoch!=id||ClockMs()-acquired>=f.expiry)return "stale";
                    int[] box;string state=f.target.FollowIdentity(f.pin,out box);
                    if(state!="visual"||box!=null)return "binding";
                    double ratio=Math.Min(1,Math.Min(640.0/copy.Width,400.0/copy.Height));
                    if(ratio==1)return f.colors.Observe(copy,acquired-f.origin,out rows);
                    using(var scaled=new Bitmap(copy,(int)Math.Round(copy.Width*ratio),(int)Math.Round(copy.Height*ratio)))
                        return f.colors.Observe(scaled,acquired-f.origin,out rows);
                }
            });
            if(follow!=f||f.epoch!=id||closing||win!=f.target)return;
            if(why!=null||ClockMs()-acquired>=f.expiry){
                CloseFollowReport();Send(new{kind="follow-error",id,source=f.source,reason=why??"stale"});return;
            }
            if(f.colors.Gather){
                bool clipped=f.colors.Boundary;
                if(f.book!=null){
                    if(pair==null){CloseFollowReport();Send(new{kind="follow-error",id,source=f.source,reason="trackMarkers"});return;}
                    var anchors=pair.Join(f.colors.Blobs);
                    Send(new{kind="follow-blobs",id,source=f.source,ordinal,acquired,ready,sent=ClockMs(),anchors,clipped,
                        overflow=f.colors.Overflow,blobs=f.colors.Blobs.ToArray()});return;
                }
                Send(new{kind="follow-blobs",id,source=f.source,ordinal,acquired,ready,sent=ClockMs(),clipped,
                    overflow=f.colors.Overflow,blobs=f.colors.Blobs.ToArray()});return;
            }
            bool seen=rows.Any(t=>t.region!=null);
            var result=new{status=seen?"following":"searching",reason=seen?"match":"uncertain",targets=rows};
            if(f.pace!=null){
                var policy=f.pace.Next(rows,acquired-f.origin,ClockMs()-acquired);
                SetFastStride(policy.rate);
                if(follow!=f||f.epoch!=id)return;
                Send(new{kind="follow-colors",id,source=f.source,ordinal,acquired,ready,sent=ClockMs(),result,policy});
            }else Send(new{kind="follow-colors",id,source=f.source,ordinal,acquired,ready,sent=ClockMs(),result});
        }catch(Exception){
            if(follow==f&&f.epoch==id&&!closing){CloseFollowReport();Send(new{kind="follow-error",id,source=f.source,reason="capture"});}
        }finally{followReading=false;}
    }
    async void ReadFollow(FollowLease f,Bitmap imageCopy,double acquired,double ready,int ordinal){
        try{
            int[] box=null;string state=null;int width=0,height=0;
            string jpeg=await Task.Run(()=>{
                using(imageCopy){
                    if(closing||f.epoch!=id||ClockMs()-acquired>=f.expiry)return null;
                    state=f.target.FollowIdentity(f.pin,out box);
                    if(state!="same"&&state!="visual")return null;
                    double ratio=Math.Min(1,Math.Min(640.0/imageCopy.Width,400.0/imageCopy.Height));
                    width=(int)Math.Round(imageCopy.Width*ratio);height=(int)Math.Round(imageCopy.Height*ratio);
                    using(var scaled=new Bitmap(imageCopy,width,height))using(var buf=new MemoryStream()){
                        scaled.Save(buf,ImageFormat.Jpeg);return Convert.ToBase64String(buf.GetBuffer(),0,(int)buf.Length);
                    }
                }
            });
            if(follow!=f||f.epoch!=id||closing||win!=f.target)return;
            if(jpeg==null||ClockMs()-acquired>=f.expiry){
                Send(new{kind="follow-error",id,source=f.source,reason=jpeg==null?(state??"stale"):"stale"});CloseFollowReport();return;
            }
            Send(new{kind="follow-frame",id,source=f.source,ordinal,acquired,ready,sent=ClockMs(),width,height,state,box,jpeg});
        }catch(Exception){
            if(follow==f&&f.epoch==id&&!closing){Send(new{kind="follow-error",id,source=f.source,reason=f.pin.region==null?"capture":"provider"});CloseFollowReport();}
        }finally{followReading=false;}
    }
}
