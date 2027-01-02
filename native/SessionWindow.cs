using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Diagnostics;
using System.IO;
using System.Threading;
using System.Web.Script.Serialization;

sealed partial class Surface {
    // One explicitly bound client area per external SDK owner. No enumeration,
    // focus acquisition, resizing or fallback to a desktop capture.
    internal sealed class SessionWindow {
        sealed class Request {
            public int id {get;set;} public string op {get;set;} public int pid {get;set;}
            public long hwnd {get;set;} public int width {get;set;} public int height {get;set;}
            public int x {get;set;} public int y {get;set;} public int hold {get;set;}
            public int frame {get;set;} public int maxAge {get;set;} public int limit {get;set;}
            public int leaseMs {get;set;} public int stopBy {get;set;}
        }
        readonly JavaScriptSerializer json=new JavaScriptSerializer{MaxJsonLength=8*1024*1024,RecursionLimit=8};
        readonly ManualResetEvent stop=new ManualResetEvent(false);
        readonly AutoResetEvent wake=new AutoResetEvent(false);
        readonly Stopwatch clock=Stopwatch.StartNew();
        Request next; Surface window; LookLayout bounds; Bitmap pixels;
        int left,stamp,last,lease; long taken; Point? prepared; IntPtr child;
        string phase="open";
        readonly AutoResetEvent pulse=new AutoResetEvent(false);
        PreviewAlarm alarm;
        void Write(object data){Console.WriteLine(json.Serialize(data));Console.Out.Flush();}
        void Receive(){
            try{
                string line;
                while((line=Console.ReadLine())!=null){
                    if(line.Length>2048)break;
                    var req=json.Deserialize<Request>(line);
                    if(req==null||req.op=="close"||Interlocked.CompareExchange(ref next,req,null)!=null)break;
                    wake.Set();
                }
            }catch(Exception){}
            finally{stop.Set();wake.Set();}
        }
        void Check(){
            phase="lease";Guard(!stop.WaitOne(0)&&clock.ElapsedMilliseconds<lease&&!SignalStop());
            phase="identity";window.Check();window.Tie();
            phase="geometry";Guard(bounds.Same(window.MeasureLook()));
        }
        void Bind(Request r){
            Guard(window==null&&r.hwnd>0&&r.pid>0&&r.pid!=Process.GetCurrentProcess().Id&&
                  r.width>=20&&r.height>=20&&r.width<=1280&&r.height<=900&&r.width*r.height<=1048576&&
                  r.limit>=0&&r.limit<=1000000&&r.leaseMs>=1&&r.leaseMs<=1800000);
            var h=new IntPtr(r.hwnd);phase="root";Guard(RootOf(h,2)==h);
            window=new Surface(h,r.pid,Title(h));phase="identity";window.Pin();
            bounds=window.MeasureLook();phase="size";Guard(bounds.W==r.width&&bounds.H==r.height);
            left=r.limit;lease=r.leaseMs;clock.Restart();Check();
        }
        void Snap(int id){
            Check();taken=window.PaintStory(ref pixels);Check();
            Guard(pixels.Width==bounds.W&&pixels.Height==bounds.H);
            using(var png=new MemoryStream()){
                pixels.Save(png,ImageFormat.Png);Guard(png.Length<=4194304);Check();
                stamp=id;Write(new{kind="frame",id,png=Convert.ToBase64String(png.GetBuffer(),0,(int)png.Length)});
            }
        }
        double Age(){return (Stopwatch.GetTimestamp()-taken)*1000.0/Stopwatch.Frequency;}
        bool Hit(Point at,out IntPtr target){
            target=WindowFromPoint(new ScreenPoint{x=at.X,y=at.Y});int owner;
            return target!=IntPtr.Zero&&GetWindowThreadProcessId(target,out owner)!=0&&owner==window.pid&&
                RootOf(target,2)==window.hwnd&&IsWindowVisible(target)&&IsWindowEnabled(target);
        }
        void Input(Request r){
            Check();phase="focus";Guard(window.ActiveCanvas);phase="input";Guard((r.op=="tap"||r.op=="move")&&left>0&&stamp>0&&r.frame==stamp&&
                r.x>=0&&r.x<bounds.W&&r.y>=0&&r.y<bounds.H&&r.maxAge>0&&r.maxAge<=250&&
                r.hold>=0&&r.hold<=1500&&r.stopBy>0&&r.stopBy<=1800000);
            stamp=0;left--;var at=new Point(r.x+bounds.X,r.y+bounds.Y);IntPtr target=IntPtr.Zero;
            Guard(!PhysicalInput()&&!ForeignButton()&&GetSystemMetrics(23)==0&&Hit(at,out target));
            if(Age()>=r.maxAge){Write(new{kind="expired",id=r.id});return;}
            // A normal tap moves once. A prepared tap must still be on the
            // same child, without trying to move back after a takeover.
            if(r.op=="tap"&&prepared.HasValue&&prepared.Value==at){
                Guard(child==target&&CursorNear(at));
            }else{
                Guard(window.ActiveCanvas&&SendStrokes(MoveTo(at)));
                Guard(CursorNear(at));
            }
            if(r.op=="move"){
                prepared=at;child=target;Write(new{kind="moved",id=r.id});return;
            }
            prepared=null;Check();var down=Age();IntPtr now;
            if(down>=r.maxAge||down+r.hold>=r.stopBy||clock.ElapsedMilliseconds+r.hold>=lease){
                Write(new{kind="expired",id=r.id});return;
            }
            phase="press";Guard(window.ActiveCanvas&&!PhysicalInput()&&!ForeignButton()&&CursorNear(at)&&Hit(at,out now)&&target==now);
            bool pressed=false,released=false,cancelled=false;double up=0;
            try{
                down=Age();Guard(down<r.maxAge&&down+r.hold<r.stopBy&&!stop.WaitOne(0));
                pressed=SendStrokes(new SystemStroke{mouseFlags=2u});Guard(pressed);
                while(Age()-down<r.hold){
                    var remaining=Math.Min(16.0,r.hold-(Age()-down));
                    if(remaining<=0)break;
                    if(alarm!=null&&alarm.Arm(remaining))pulse.WaitOne(32);
                    else stop.WaitOne(Math.Max(1,(int)Math.Ceiling(remaining)));
                    if(stop.WaitOne(0)||SignalStop()||!window.ActiveCanvas||
                       !CursorNear(at)||clock.ElapsedMilliseconds>=lease){cancelled=true;break;}
                }
            }finally{
                if(pressed){released=SendStrokes(new SystemStroke{mouseFlags=4u});up=Age();}
            }
            Guard(released);Write(new{kind="released",id=r.id,down,up,cancelled});
        }
        internal static void Serve(){new SessionWindow().Loop();}
        void Loop(){
            if(!Console.IsInputRedirected)return;
            var dpi=SetThreadDpiAwarenessContext(new IntPtr(-3));if(dpi==IntPtr.Zero)return;
            try{
                try{alarm=new PreviewAlarm(()=>pulse.Set());}catch(NotSupportedException){}
                var reader=new Thread(Receive){IsBackground=true};reader.Start();Write(new{kind="ready"});
                while(wake.WaitOne(window==null?12000:Math.Max(1,lease-(int)clock.ElapsedMilliseconds))&&!stop.WaitOne(0)){
                    var r=Interlocked.Exchange(ref next,null);Guard(r!=null&&r.id==++last);
                    if(r.op=="bind"){Bind(r);Write(new{kind="bound",id=r.id});}
                    else if(r.op=="snap")Snap(r.id);
                    else Input(r);
                }
            }catch(Exception){Write(new{kind="stopped",id=last,phase});}
            finally{stop.Set();if(alarm!=null)alarm.Shutdown();pulse.Dispose();if(pixels!=null)pixels.Dispose();SetThreadDpiAwarenessContext(dpi);}
        }
    }
}
