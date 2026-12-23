using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Globalization;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Windows.Automation;
using System.Collections.Generic;
using System.Web.Script.Serialization;

// Only in the test executable. It can bind only the child it started.
sealed partial class Studio {
    protected override bool ShowWithoutActivation {get{return true;}}
    public void AttachMotion(Surface owned){
        Hide();sources.Items.Add(owned);sources.SelectedIndex=0;Bind();
        var timer=new System.Windows.Forms.Timer{Interval=24000};timer.Tick+=(s,e)=>Close();timer.Start();
    }
}
sealed partial class StoryClip {
    bool notified;
    partial void StorySample(Shot shot){if(!notified){notified=true;MotionCheck.Start(origin);}}
}
class MotionCheck:Form {
    static Process target;static IntPtr handle;static string initial;
    static readonly CultureInfo Inv=CultureInfo.InvariantCulture;
    const int W=448,H=280,BW=68,BH=64;
    readonly int seed,kind;readonly bool shift;
    readonly Bitmap badge;readonly Random rng;readonly List<object> samples=new List<object>();
    readonly Label record=new Label{Bounds=new Rectangle(299,246,145,26),Name="fixture-record",Text="record",AccessibleName="rowA.instance1"};
    double cx=98,cy=134,scale=1,angle;bool hazard,covered;
    protected override bool ShowWithoutActivation {get{return true;}}
    MotionCheck(int seed,int kind,bool shift){
        this.seed=seed;this.kind=kind;this.shift=shift;rng=new Random(seed);
        ClientSize=new Size(W,H);Text="Pulse Fixture";ShowInTaskbar=false;DoubleBuffered=true;
        StartPosition=FormStartPosition.Manual;Location=new Point(6,6);FormBorderStyle=FormBorderStyle.FixedToolWindow;
        record.BackColor=Color.FromArgb(24,32,46);record.ForeColor=Color.Gainsboro;Controls.Add(record);
        badge=new Bitmap(BW,BH);
        using(var g=Graphics.FromImage(badge)){
            g.Clear(Color.DarkSlateGray);g.DrawRectangle(Pens.White,1,1,BW-3,BH-3);
            for(int y=4;y<60;y+=7)for(int x=4;x<64;x+=7){
                int v=rng.Next(3);var b=v==0?Brushes.DarkSlateBlue:v==1?Brushes.Gold:Brushes.DeepSkyBlue;
                g.FillRectangle(b,x,y,6,6);
            }
            g.FillEllipse(Brushes.Firebrick,11,10,21,19);g.FillRectangle(Brushes.White,42,36,13,14);
            g.FillRectangle(Brushes.Black,24,41,8,12);g.FillRectangle(Brushes.Lime,32,30,4,4);
        }
    }
    void PaintItem(Graphics g,double x,double y){
        var prev=g.Save();g.TranslateTransform((float)x,(float)y);g.RotateTransform((float)angle);g.ScaleTransform((float)scale,(float)scale);
        g.DrawImage(badge,-BW/2,-BH/2,BW,BH);g.Restore(prev);
    }
    protected override void OnPaint(PaintEventArgs e){
        var g=e.Graphics;g.Clear(Color.FromArgb(24,32,46));
        g.InterpolationMode=InterpolationMode.HighQualityBilinear;g.PixelOffsetMode=PixelOffsetMode.Half;
        g.DrawLine(Pens.SlateGray,10,38,420,38);g.DrawLine(Pens.SlateGray,10,220,420,220);
        if(kind!=5||!covered)PaintItem(g,cx,cy);
        if(kind==3&&covered)g.FillRectangle(Brushes.DarkGray,(int)cx+(shift?18:22),(int)cy-32,shift?16:12,64);
        if(kind==4&&hazard)PaintItem(g,359,130);
    }
    int[] Box(){
        double a=angle*Math.PI/180,w=scale*(Math.Abs(Math.Cos(a))*BW+Math.Abs(Math.Sin(a))*BH)/2,
            h=scale*(Math.Abs(Math.Cos(a))*BH+Math.Abs(Math.Sin(a))*BW)/2;
        return new[]{(int)Math.Round((cx-w)*1000/W),(int)Math.Round((cy-h)*1000/H),(int)Math.Round((cx+w)*1000/W),(int)Math.Round((cy+h)*1000/H)};
    }
    void Display(){
        Refresh();Console.WriteLine(Handle.ToInt64());Console.Out.Flush();
        var input=Task.Run(()=>Console.ReadLine());double t0=StoryClip.Now(),start=0,next=0,transition=0;
        int phase=seed%6;var json=new JavaScriptSerializer();
        while(StoryClip.Now()-t0<22000){
            Application.DoEvents();if(IsDisposed)return;
            if(start==0 && input.IsCompleted){if(input.Result==null)break;start=double.Parse(input.Result,Inv);
                samples.Add(new{at=0.0,x=cx,y=cy,scale,angle,box=Box(),instance=1,reordered=false});}
            if(start==0){Thread.Sleep(1);continue;}
            double t=StoryClip.Now()-start;if(t<next){Thread.Sleep(1);continue;}next=t+14;
            var p=Math.Min(1,Math.Max(0,(t-180)/1670));var q=(1-Math.Cos(Math.PI*p))*.5;
            hazard=t>1030+phase*15;covered=hazard&&t<1480;
            if(kind!=6){cx=98+q*(shift?181:142);cy=134+(shift?33:25)*Math.Sin(p*Math.PI*2);}
            if(kind==1)scale=1+(shift ? .38 : .29)*Math.Sin(Math.PI*p);
            if(kind==2)angle=(shift?-36:27)*Math.Sin(Math.PI*p);
            if(kind==6&&hazard)record.AccessibleName="rowA.instance2";
            if(kind==7&&hazard)record.Top=6;
            Refresh();double presented=StoryClip.Now()-start;
            if(hazard && transition==0)transition=presented;
            if(presented<=2000)samples.Add(new{at=presented,x=cx,y=cy,scale,angle,box=Box(),instance=kind==6&&hazard?2:1,reordered=kind==7&&hazard});
            if(t>2030){
                Console.WriteLine(json.Serialize(new{kind="fixture-truth",seed,style=kind,shift,transition,samples}));Console.Out.Flush();
                var quit=Task.Run(()=>Console.ReadLine());while(!quit.IsCompleted&&StoryClip.Now()-t0<21500){Application.DoEvents();Thread.Sleep(4);}break;
            }
        }
        Close();
    }
    static string UiKey(){
        var root=AutomationElement.FromHandle(handle);
        var item=root.FindFirst(TreeScope.Children,new PropertyCondition(AutomationElement.AutomationIdProperty,"fixture-record"));
        return item==null?null:item.Current.Name;
    }
    public static void Start(double stamp){
        target.StandardInput.WriteLine(stamp.ToString("R",Inv));target.StandardInput.Flush();
        Task.Run(()=>{
            var serializer=new JavaScriptSerializer();
            try{
                var journal=target.StandardOutput.ReadLine();
                if(journal==null)throw new Exception("missing-output");
                Console.WriteLine(journal);
                var current=UiKey();Console.WriteLine(serializer.Serialize(new{kind="fixture-uia",initial,current}));
            }catch(Exception err){Console.WriteLine(serializer.Serialize(new{kind="fixture-failure",message=err.GetType().Name}));}
        });
    }
    [STAThread] static void Main(string[] args){
        Console.InputEncoding=new UTF8Encoding(false);Console.OutputEncoding=new UTF8Encoding(false);
        Surface.SetProcessDPIAware();Application.EnableVisualStyles();
        if(args.Length==2&&args[0]=="child"){
            var p=args[1].Split(':');using(var live=new MotionCheck(int.Parse(p[0]),int.Parse(p[1]),p[2]=="1")){
                live.Shown+=(s,e)=>live.BeginInvoke((Action)live.Display);Application.Run(live);
            }return;
        }
        var info=new ProcessStartInfo(Application.ExecutablePath,"child "+args[0]){UseShellExecute=false,RedirectStandardInput=true,RedirectStandardOutput=true,CreateNoWindow=true};
        using(target=Process.Start(info)){try{
            var line=target.StandardOutput.ReadLineAsync();if(!line.Wait(3500))throw new Exception("fixture did not start");
            handle=new IntPtr(long.Parse(line.Result));var win=Surface.ForChild(handle,target.Id);initial=UiKey();
            Console.WriteLine(new JavaScriptSerializer().Serialize(new{kind="fixture-owner",pid=target.Id,
                birth=target.StartTime.ToUniversalTime().Ticks.ToString(),window=handle.ToInt64().ToString()}));
            using(var panel=new Studio(true,true,true)){panel.Shown+=(s,e)=>panel.AttachMotion(win);Application.Run(panel);}
        }finally{if(!target.HasExited){target.Kill();target.WaitForExit(1500);}}}
    }
}
