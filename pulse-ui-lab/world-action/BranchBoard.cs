using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Web.Script.Serialization;
using System.Windows.Forms;

sealed partial class Surface {
    public static Surface FixtureOnly(BranchBoard f) {
        return new Surface(f.Handle,Process.GetCurrentProcess().Id,f.Text);
    }
}

// Every mutable field belongs to this value, including pending responses.
// Time advances only in the small test application, never by sleeping the desktop.
sealed class Snapshot {
    public int token,layout,goal,lag,clock,dispatch=-1,effect=-1,calls,applied;
    public double x,v,initialV,drag;
    public string fault,request,receipt;
    public Snapshot Copy(){return (Snapshot)MemberwiseClone();}
    public void Handle(string action){
        if(++calls!=1)throw new Exception("duplicate request");
        dispatch=clock;request=action;
        if(fault=="reject"){receipt="refused";return;}
        effect=clock+lag;
    }
    public void Advance(int until){
        if(until<clock || until%5!=0)throw new Exception("bad time");
        while(clock<until){
            if(clock==effect){applied++;if(fault!="missing")receipt="applied";}
            if(applied>0){
                double target=request=="brake"?0:-initialV;
                v+=(target-v)*drag;
            }
            x+=.005*v;clock+=5;
        }
    }
}

sealed class BranchBoard:Form {
    readonly Button brake=new Button(),reverse=new Button();
    static readonly JavaScriptSerializer json=new JavaScriptSerializer{MaxJsonLength=8000000};
    static readonly string[] actions={"coast","brake","wait100","reverse"};
    readonly List<double> costs=new List<double>();
    Snapshot state;
    Surface local;
    string stress;int stale;
    int y {get{return new[]{83,110,62}[state.layout];}}
    static string Digest(byte[] data){using(var hash=SHA256.Create())return BitConverter.ToString(hash.ComputeHash(data)).Replace("-","").ToLowerInvariant();}
    string Fingerprint(){return Digest(Encoding.UTF8.GetBytes(json.Serialize(state)));}
    protected override bool ShowWithoutActivation {get{return true;}}
    public BranchBoard(){
        Text="Pulse branch laboratory";ClientSize=new Size(352,202);AutoScaleMode=AutoScaleMode.None;
        FormBorderStyle=FormBorderStyle.None;ShowInTaskbar=false;DoubleBuffered=true;
        StartPosition=FormStartPosition.Manual;Location=new Point(4,4);
        brake.Text="Brake";reverse.Text="Reverse";
        brake.SetBounds(22,159,135,32);reverse.SetBounds(191,159,135,32);
        foreach(var b in new[]{brake,reverse}){b.TabStop=false;b.FlatStyle=FlatStyle.Flat;
            b.BackColor=Color.FromArgb(39,62,88);b.ForeColor=Color.White;Controls.Add(b);}
        brake.Click+=(s,e)=>state.Handle("brake");reverse.Click+=(s,e)=>state.Handle("reverse");
    }
    void Marker(Graphics g,int x){
        using(var ink=new SolidBrush(Color.FromArgb(26+state.layout*14,211,184+state.layout*16)))
            g.FillRectangle(ink,x-13,y-13,26,26);
        g.FillRectangle(Brushes.MidnightBlue,x-9,y-9,18,18);
        g.FillPolygon(Brushes.Gold,new[]{new Point(x-5,y-7),new Point(x+7,y),new Point(x-5,y+7)});
    }
    protected override void OnPaint(PaintEventArgs e){
        var g=e.Graphics;g.Clear(Color.FromArgb(19,31,48));if(state==null)return;
        int token=state.token;bool last=state.clock==0;
        if(last && stress=="identity")token^=1;
        for(int i=0;i<16;i++)g.FillRectangle((token&(1<<i))!=0?Brushes.Orange:Brushes.SlateGray,8+i*9,8,6,8);
        // A visible logical clock lets the capture loop reject a previous paint
        // without knowing where the object or the desired result should be.
        g.FillRectangle(Brushes.White,220,8,7,8); // A blank surface is not logical time zero.
        for(int i=0;i<10;i++)g.FillRectangle(((state.clock+200)&(1<<i))!=0?Brushes.White:Brushes.DimGray,235+i*10,8,7,8);
        using(var pen=new Pen(Color.FromArgb(63,81,103),2)){g.DrawLine(pen,12,141,340,141);}
        g.FillRectangle(Brushes.OrangeRed,state.goal-2,134,5,14);
        if(!(last && stress=="hidden"))Marker(g,(int)Math.Round(state.x));
        if(last && stress=="twin")Marker(g,311);
    }
    string See(){
        var watch=Stopwatch.StartNew();Refresh();
        for(int attempt=0;attempt<10;attempt++){
            using(var view=local.Grab())using(var b=new MemoryStream()){
                if(view.Width!=352 || view.Height!=202)throw new Exception("changed viewport");
                int mark=0;
                for(int i=0;i<10;i++)if(view.GetPixel(238+i*10,11).R>200)mark|=1<<i;
                if(view.GetPixel(223,11).R<200 || mark!=state.clock+200){stale++;Refresh();continue;}
                view.Save(b,ImageFormat.Png);costs.Add(watch.Elapsed.TotalMilliseconds);
                return Convert.ToBase64String(b.ToArray());
            }
        }
        throw new Exception("no fresh paint");
    }
    object Measure(int seed,int seq,string split){
        int layout=split=="hold"?1:split=="repeat"?2:0;
        int[] ticks=layout==0?new[]{-200,-175,-150,-125,-100,-75,-50,-25,0}:
            layout==1?new[]{-200,-180,-145,-120,-92,-74,-55,-26,0}:new[]{-200,-156,-127,-107,-72,-40,-22,0};
        var rng=new Random(seed);int speed=(88+rng.Next(118))*(rng.Next(2)==0?1:-1);
        int pivot=rng.Next(121,232);int kind=split=="pilot"?seq%3:seq%10;
        stress=split=="guard"?new[]{"hidden","twin","identity"}[seq%3]:"normal";
        state=new Snapshot{token=rng.Next(1,65536),layout=layout,v=speed,initialV=speed,x=pivot,
            goal=pivot+rng.Next(-47,48),lag=5*rng.Next(2,12),drag=.082+rng.NextDouble()*.13,
            fault=kind==0?"reject":kind==1?"missing":"ok"};
        var prefix=new List<object>();string last=null;
        foreach(int ms in ticks){
            state.clock=ms;state.x=pivot+speed*ms*.001;
            last=See();prefix.Add(new{t=ms+200,png=last});
        }
        int first=(int)Math.Round(pivot-speed*.2);
        var saved=state.Copy();string stamp=Fingerprint();
        var paths=new List<object>();var order=actions.OrderBy(a=>rng.Next()).ToArray();
        if(stress=="normal")foreach(string action in order){
            state=saved.Copy();string reset=Fingerprint(),before=See();
            if(reset!=stamp || before!=last)throw new Exception("different initial state or pixels");
            if(action=="brake")brake.PerformClick();
            if(action=="reverse")reverse.PerformClick();
            var readings=new List<object>();
            foreach(int t in new[]{100,200,300}){
                state.Advance(t);
                if(action=="wait100" && t==100)brake.PerformClick();
                readings.Add(new{t,png=See(),actual=state.x,calls=state.calls,applied=state.applied,receipt=state.receipt});
            }
            paths.Add(new{action,reset,pixel=Digest(Convert.FromBase64String(before)),readings,
                state.calls,state.dispatch,state.effect,state.applied,state.receipt,state.request});
        }
        return new{seed,layout,stress,prefix,paths,stamp,selection=new[]{first-16,y-16,first+16,y+16},
            audit=new{saved.token,saved.fault,saved.goal,saved.lag,saved.v,saved.x,saved.drag}};
    }
    void Run(string split,int seed,int count){
        local=Surface.FixtureOnly(this);var watch=Stopwatch.StartNew();
        for(int i=0;i<count;i++){
            Console.WriteLine(json.Serialize(Measure(seed+37*i,i,split)));
            if((i+1)%10==0)Application.DoEvents();
        }
        using(var p=Process.GetCurrentProcess())Console.WriteLine(json.Serialize(new{count,
            elapsed=watch.Elapsed.TotalMilliseconds,cpu=p.TotalProcessorTime.TotalMilliseconds,peak=p.PeakWorkingSet64,stale,costs}));
    }
    [STAThread] static void Main(string[] args){
        CultureInfo.DefaultThreadCurrentCulture=CultureInfo.InvariantCulture;
        Surface.SetProcessDPIAware();Application.EnableVisualStyles();
        using(var f=new BranchBoard()){
            f.Shown+=(s,e)=>f.BeginInvoke((Action)delegate{
                try{f.Run(args[0],int.Parse(args[1]),int.Parse(args[2]));}
                catch(Exception ex){Console.Error.WriteLine(ex);Environment.ExitCode=1;}
                finally{f.Close();}
            });Application.Run(f);
        }
    }
}
