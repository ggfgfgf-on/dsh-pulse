using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.Threading;
using System.Threading.Tasks;
using System.Text;
using System.Web.Script.Serialization;
using System.Windows.Forms;

// No target controls, no UIA record tags. This fixture is never in the shipping binary.
sealed partial class Surface {
    internal static int uiaCalls;
    partial void CountFollowUia(){Interlocked.Increment(ref uiaCalls);}
}
sealed partial class Studio {
    protected override bool ShowWithoutActivation {get{return true;}}
    static TimeSpan cpuBase;
    static long firstUsage;
    public void AttachCanvas(Surface owned,int mode){
        var usage=new System.Windows.Forms.Timer{Interval=4000};usage.Tick+=(q,r)=>{
            if(follow==null)return;using(var p=Process.GetCurrentProcess())Send(new{kind="fixture-memory",age=ClockMs()-follow.origin,
                privateBytes=p.PrivateMemorySize64,working=p.WorkingSet64,handles=p.HandleCount,gc=GC.CollectionCount(2),cpu=(p.TotalProcessorTime-cpuBase).TotalMilliseconds});
        };usage.Start();FormClosed+=(q,r)=>usage.Dispose();
        info.TextChanged+=(s,e)=>{
            if(info.Text.StartsWith("实时观察"))Send(new{kind="fixture-hint",text=info.Text,marks=follow!=null&&follow.marks!=null?follow.marks.Length:0});
        };
        Hide();sources.Items.Add(owned);sources.SelectedIndex=0;Bind();
        Send(new{kind="fixture-owner",owner=owned.MotionWindow()});
        var limit=new System.Windows.Forms.Timer{Interval=85000};limit.Tick+=(s,e)=>Close();limit.Start();
        // Stopping a watch must not kill the independent paint log before its final receipt.
        if(mode<20||mode>=30)return;
        var shutdown=new System.Windows.Forms.Timer{Interval=40};
        shutdown.Tick+=(s,e)=>{if(!previewAllowed){shutdown.Stop();Close();}};
        shutdown.Start();FormClosed+=(s,e)=>shutdown.Dispose();
        var pick=new System.Windows.Forms.Timer{Interval=280};
        pick.Tick+=(s,e)=>{
            if(last==null||!previewAllowed||!learnEnabled||localSelection!=null)return;
            var b=PreviewArea();if(b.Width<=0||b.Height<=0)return;
            Func<double,double,Point> pt=(x,y)=>new Point((int)Math.Round(b.Left+x*b.Width),(int)Math.Round(b.Top+y*b.Height));
            pick.Stop();pickStart=pt(.1375,.395833333);CompletePick(pt(.2625,.604166667));
        };pick.Start();FormClosed+=(s,e)=>pick.Dispose();
    }
    partial void InspectPacePicture(Bitmap picture,double acquired){
        int serial=0;
        for(int bit=0;bit<14;bit++){bool a=picture.GetPixel(10+bit*8,9).R>130,b=picture.GetPixel(10+bit*8,18).R>130;if(a==b){serial=-1;break;}if(a)serial|=1<<bit;}
        Send(new{kind="fixture-paint",acquired,serial});
    }
    Bitmap fixtureCanvas;
    partial void InspectTrackReceipt(double acquired,string status){
        Send(new{kind="fixture-receipt",acquired,status,at=ClockMs(),alert=info.Text.Contains("事件已满足")});
        if(status!="accepted")return;
        if(fixtureCanvas==null){fixtureCanvas=new Bitmap(image.Width,image.Height);FormClosed+=(s,e)=>fixtureCanvas.Dispose();}
        // Exercise the actual overlay painter on a private bitmap. No desktop pixels are read.
        using(var g=Graphics.FromImage(fixtureCanvas)){g.Clear(Color.Black);PaintFollow(g);g.Flush();}
    }
    partial void InspectTrackPaint(double acquired,int count){
        Send(new{kind="fixture-render",acquired,count,at=ClockMs()});
    }
    partial void FollowBegin(double stamp){
        using(var p=Process.GetCurrentProcess()){cpuBase=p.TotalProcessorTime;firstUsage=p.WorkingSet64;}
        EventTrial.Start(stamp);
    }
    public static void Audit(){
        using(var p=Process.GetCurrentProcess())Console.WriteLine(new JavaScriptSerializer().Serialize(new{kind="fixture-audit",uia=Surface.uiaCalls,
            panelCpu=(p.TotalProcessorTime-cpuBase).TotalMilliseconds,workingDelta=p.WorkingSet64-firstUsage}));
    }
}
class EventTrial:Form {
    static Process child;static int duration;
    readonly int seed,kind;readonly bool shift;
    protected override bool ShowWithoutActivation{get{return true;}}
    int serial,inputs;bool changed;
    public sealed class Badge {public double x,y,angle,ratio;public int pose,slot;public bool original,partial;}
    readonly List<Badge> actors=new List<Badge>();
    EventTrial(int n,int k,bool altered){
        seed=n;kind=k;shift=altered;int size=k>=20&&k<30?640:480+120*(seed%3);
        ShowInTaskbar=false;StartPosition=FormStartPosition.Manual;Location=new Point(4,4);AutoScaleMode=AutoScaleMode.None;
        FormBorderStyle=FormBorderStyle.FixedToolWindow;ClientSize=new Size(size,size*3/5);Text="Pulse Fixture";DoubleBuffered=true;
        MouseDown+=(s,e)=>inputs++;KeyDown+=(s,e)=>inputs++;MoveAt(0);
    }
    static double Rise(double t,double start,double duration){return Math.Min(1,Math.Max(0,(t-start)/duration));}
    void MoveAt(double at){
        actors.Clear();changed=kind==9&&at>=950;
        if(kind>=20&&kind<30){
            if(kind!=26)actors.Add(new Badge{slot=1,x=128,y=192,ratio=1,pose=kind-20,original=true});
            return;
        }
        double t=at-(seed%10)*23,run=shift?1310:1120,turn=shift?240:310;
        if(seed>=42700){t-=13+(seed%10)*11;run+=47;turn+=18;}
        double x=120+225*Rise(t,turn,run),y=shift?202:157,bx=515,by=shift?139:209;
        bool visible=true,covered=false,original=true;
        switch(kind){
            case 19: x=120+202*Rise(t,240,1050);covered=t>=1300&&t<1425;break;
            case 1: x=128+197*Rise(t,350,1000)-110*Rise(t,1360,245);break;
            case 2: bx=x+185;if(t>1580)bx-=55*Rise(t,1580,720);break;
            case 3: x=124+170*Rise(t,turn,run)+(t>turn+run?3*Math.Sin((t-turn-run)*.033):0);break;
            case 16: case 18: case 4: x=120+202*Rise(t,240,1050);covered=t>=1380&&t<(shift?1525:1510);break;
            case 5: x=120+202*Rise(t,240,1050);visible=t<1370||t>2470;break;
            case 6: if(t>=910&&t<2200)actors.Add(new Badge{slot=0,x=128,y=288,ratio=1,pose=0,original=false});break;
            case 7: x=140+200*Rise(t,200,800)-200*Rise(t,1580,590)+200*Rise(t,2320,760);break;
            case 8: x=332;bx=557-69*Rise(t,360,900);break;
            case 12: x=350-170*Rise(t,620,1000);break;
            case 14: x=125+190*Rise(t,300,910)-89*Rise(t,1260,210)+89*Rise(t,1550,225);break;
            case 15: original=t<1050;break;
            case 31:case 33:case 35: original=at<940;break;
            case 34: covered=at>=930&&at<1140;break;
        }
        if(visible)actors.Add(new Badge{slot=1,x=x,y=y,ratio=1,pose=0,partial=covered&&kind!=16,original=original});
        actors.Add(new Badge{slot=2,x=bx,y=by,ratio=1,pose=2,original=kind!=32||at<940,partial=covered&&(kind==16||kind==18)});
    }
    void DrawBadge(Graphics g,Badge a){
        var mark=g.Save();g.TranslateTransform((float)a.x,(float)a.y);g.RotateTransform((float)a.angle);g.ScaleTransform((float)a.ratio,(float)a.ratio);
        if(a.pose==2||a.pose==3||a.pose==5){
            if(a.pose==2){
                g.FillPolygon(Brushes.SeaGreen,new[]{new Point(-34,23),new Point(-29,-18),new Point(0,-34),new Point(32,-22),new Point(30,22),new Point(0,34)});
                g.FillEllipse(Brushes.PaleGreen,-23,-26,42,50);g.FillEllipse(Brushes.DarkGreen,-16,-17,28,31);
                using(var pen=new Pen(Color.WhiteSmoke,5)){g.DrawLine(pen,-18,20,18,-20);g.DrawLine(pen,0,0,-6,-14);}
            }else if(a.pose==3){
                using(var pen=new Pen(Color.Coral,7))g.DrawRectangle(pen,-35,-35,70,70);
                using(var pen=new Pen(Color.FloralWhite,3))g.DrawRectangle(pen,-29,-29,58,58);
                g.FillRectangle(Brushes.Gold,-12,-37,24,9);g.FillRectangle(Brushes.AliceBlue,-37,-8,9,16);
            }else{
                g.FillPolygon(Brushes.MediumPurple,new[]{new Point(-30,-10),new Point(0,-37),new Point(34,-8),new Point(0,36)});
                g.FillPolygon(Brushes.WhiteSmoke,new[]{new Point(-21,-9),new Point(0,-27),new Point(20,-9),new Point(0,11)});
                g.FillRectangle(Brushes.Indigo,-6,-12,12,33);
            }
            g.Restore(mark);return;
        }
        using(var blue=new SolidBrush(a.pose==4?Color.FromArgb(27,145,170):Color.FromArgb(24,148,172)))
        using(var yellow=new SolidBrush(a.pose==4?Color.FromArgb(254,190,53):Color.FromArgb(255,192,48)))
        using(var line=new Pen(Color.FromArgb(226,245,241),3)){
            g.FillEllipse(blue,-36,-36,72,72);g.DrawEllipse(line,-35,-35,70,70);g.FillEllipse(Brushes.MidnightBlue,-28,-28,56,56);
            if(a.pose!=1){
                g.FillPolygon(yellow,new[]{new Point(-21,7),new Point(-1,-25),new Point(5,-7),new Point(24,-4),new Point(3,23),new Point(-4,6)});
                g.FillPolygon(Brushes.MidnightBlue,new[]{new Point(-6,0),new Point(0,-10),new Point(6,0),new Point(0,10)});
                g.FillEllipse(Brushes.WhiteSmoke,-23,-17,8,8);g.FillEllipse(Brushes.WhiteSmoke,13,10,8,8);
            }else{
                g.FillEllipse(Brushes.WhiteSmoke,-22,-23,43,43);g.FillEllipse(Brushes.MidnightBlue,-10,-24,34,32);
                g.FillPolygon(yellow,new[]{new Point(7,-20),new Point(12,-11),new Point(21,-8),new Point(12,-4),new Point(7,5),new Point(3,-4),new Point(-6,-8),new Point(3,-11)});
                g.FillRectangle(yellow,-20,20,24,4);
            }
        }g.Restore(mark);
    }
    protected override void OnPaint(PaintEventArgs e){
        var g=e.Graphics;g.Clear(changed?Color.FromArgb(229,226,220):shift?Color.FromArgb(39,45,60):Color.FromArgb(20,32,46));
        for(int bit=0;bit<14;bit++){bool on=(serial&(1<<bit))!=0;g.FillRectangle(on?Brushes.White:Brushes.Black,7+bit*8,6,6,6);g.FillRectangle(on?Brushes.Black:Brushes.White,7+bit*8,15,6,6);}
        g.SmoothingMode=System.Drawing.Drawing2D.SmoothingMode.AntiAlias;float s=ClientSize.Width/640f;g.ScaleTransform(s,s);
        using(var line=new Pen(Color.FromArgb(65,76,90),3)){for(int i=0;i<6;i++){int x=32+i*98;g.DrawEllipse(line,x,320,30,30);g.DrawLine(line,x+35,336,x+73,336);}}
        foreach(var a in actors)DrawBadge(g,a);
        foreach(var a in actors)if(a.partial){
            using(var mask=new SolidBrush(Color.FromArgb(86,91,102)))if(seed>=41400&&seed%10==1)g.FillRectangle(mask,(int)a.x-44,(int)a.y-44,42,88);
            else if(seed>=41400&&seed%10==2)g.FillRectangle(mask,(int)a.x-44,(int)a.y+2,88,42);
            else g.FillRectangle(mask,(int)a.x+(shift?2:4),(int)a.y-44,44,88);
        }
    }
    // Publish the application record stream separately from the sealed paint truth.
    void PublishLedger(double at){
        if(kind<30)return;
        bool cut=at>=940;var rows=new List<object>();
        foreach(var actor in actors){
            bool first=actor.slot==1;string key=first?"itemA":"itemB";
            string instance=first?"card1":"card2";int generation=1;string container="canvas";
            if(cut&&((first&&kind==31)||(!first&&kind==32)))instance="next";
            if(cut&&first&&kind==33)generation=3;
            if(cut&&first&&kind==35)container="other";
            var box=new int[]{(int)((actor.x-40)/.64),(int)((actor.y-40)/.384),(int)((actor.x+40)/.64),(int)((actor.y+40)/.384)};
            rows.Add(new{key,container,instance,generation,box});
            if(cut&&first&&kind==36)rows.Add(new{key="itemC",container,instance="twin",generation,box});
        }
        Console.WriteLine(new JavaScriptSerializer().Serialize(new{kind="fixture-ledger",serial,at,rows}));Console.Out.Flush();
    }
    async void Run(){
        Refresh();Console.WriteLine(Handle.ToInt64());Console.Out.Flush();
        string line=await Task.Run(()=>Console.ReadLine());if(line==null){Close();return;}
        double origin=double.Parse(line,CultureInfo.InvariantCulture),next=0;var marks=new List<object>();
        marks.Add(new{serial,at=0.0,actors=actors.ToArray()});
        PublishLedger(0);
        while(!IsDisposed){
            double at=StoryClip.Now()-origin;if(at<next){await Task.Delay(2);continue;}next=at+12;
            MoveAt(at);serial++;PublishLedger(at);Refresh();marks.Add(new{serial,at=StoryClip.Now()-origin,actors=actors.ToArray()});
            if(at>duration+150)break;
        }
        Console.WriteLine(new JavaScriptSerializer{MaxJsonLength=4000000}.Serialize(new{kind="fixture-truth",seed,style=kind,shift,marks,
          side=80,width=ClientSize.Width,height=ClientSize.Height,inputs,controls=Controls.Count}));Console.Out.Flush();
        await Task.Delay(850);Close();
    }
    public static void Start(double stamp){
        child.StandardInput.WriteLine(stamp.ToString("R",CultureInfo.InvariantCulture));child.StandardInput.Flush();
        Task.Run(()=>{string answer;while((answer=child.StandardOutput.ReadLine())!=null){
            if(answer.Contains("fixture-ledger")){Console.WriteLine(answer);Console.Out.Flush();continue;}
            Studio.Audit();
            Console.WriteLine(answer);break;
        }});
    }
    [STAThread] static void Main(string[] args){
        try{RunMain(args);}catch(Exception error){Console.Error.WriteLine(error.GetType().Name+" at "+(error.TargetSite==null?"start":error.TargetSite.Name)+" "+error.Message);Environment.ExitCode=2;}
    }
    static void RunMain(string[] args){
        Console.InputEncoding=new UTF8Encoding(false);Console.OutputEncoding=new UTF8Encoding(false);
        Application.SetUnhandledExceptionMode(UnhandledExceptionMode.ThrowException);Surface.SetProcessDPIAware();Application.EnableVisualStyles();
        bool target=args.Length==2&&args[0]=="child";var p=args[target?1:0].Split(':');
        int seed=int.Parse(p[0]);duration=1000*int.Parse(p[3]);
        if(target){
            var cutoff=new System.Threading.Timer(o=>Environment.Exit(3),null,85000,Timeout.Infinite);
            using(var f=new EventTrial(seed,int.Parse(p[1]),p[2]=="1")){f.Shown+=(s,e)=>f.BeginInvoke((Action)f.Run);Application.Run(f);}
            GC.KeepAlive(cutoff);return;
        }
        var si=new ProcessStartInfo(Application.ExecutablePath,"child "+args[0]){UseShellExecute=false,RedirectStandardInput=true,RedirectStandardOutput=true,CreateNoWindow=true};
        using(child=Process.Start(si)){try{
            var pipe=child.StandardOutput.ReadLineAsync();if(!pipe.Wait(3000))throw new Exception("missing child");
            if(pipe.Result==null)throw new Exception("fixture failed before first draw");var owned=Surface.ForChild(new IntPtr(long.Parse(pipe.Result)),child.Id);
            using(var panel=new Studio(true,true,true)){panel.Shown+=(s,e)=>panel.AttachCanvas(owned,int.Parse(p[1]));Application.Run(panel);}
        }finally{if(!child.HasExited){child.Kill();child.WaitForExit(1500);}}}
    }
}
