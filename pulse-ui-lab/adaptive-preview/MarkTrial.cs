using System;
using System.Linq;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Web.Script.Serialization;

// This fixture has no input backend, window selector, file name or external target.
// Its only mutation is one marker on its own in-memory, childless surface.
sealed class MarkTrial:Form {
    sealed class Ticket {internal int record,version;internal bool live;internal double deadline;}
    readonly Stopwatch timer=Stopwatch.StartNew();
    int version,record,marks,receipt,inputs,index,attempts;bool flag,revoked,hide,copy;Rectangle box;
    string fault;
    static readonly string[] types={"ordinary","moving","duplicate","changed","expired","cancelled","recovered","lost-receipt","frozen","repeat","version","lost-ack"};
    protected override bool ShowWithoutActivation {get{return true;}}
    MarkTrial(){
        FormBorderStyle=FormBorderStyle.None;AutoScaleMode=AutoScaleMode.None;ClientSize=new Size(480,288);Text="Pulse 27 isolated readback";
        ShowInTaskbar=false;StartPosition=FormStartPosition.Manual;Location=new Point(12,12);DoubleBuffered=true;
        MouseDown+=(s,e)=>inputs++;KeyDown+=(s,e)=>inputs++;
    }
    double Now(){return timer.Elapsed.TotalMilliseconds;}
    protected override void OnPaint(PaintEventArgs e){
        var g=e.Graphics;g.Clear(Color.FromArgb(27,38,56));
        using(var blue=new SolidBrush(Color.FromArgb(40,119,224))){
            if(!hide)g.FillRectangle(blue,box);if(copy)g.FillRectangle(blue,373,183,box.Width,box.Height);
        }
        if(flag)g.FillRectangle(Brushes.Lime,424,240,35,22);
    }
    Ticket GetTicket(){return new Ticket{version=version,record=record,live=!revoked,deadline=Now()+180};}
    Bitmap ReadPixels(){var b=new Bitmap(480,288);DrawToBitmap(b,ClientRectangle);return b;}
    FastColors.Item Locate(FastColors detector){
        FastColors.Item[] items;using(var pic=ReadPixels()){
            string why=detector.Observe(pic,Now(),out items);return why==null?items[0]:null;
        }
    }
    bool Visible(){
        using(var b=ReadPixels()){int hits=0;for(int y=241;y<262;y+=4)for(int x=425;x<458;x+=4){
            var c=b.GetPixel(x,y);if(c.G>220&&c.R<40&&c.B<40)hits++;
        }return hits>=45;}
    }
    bool Allowed(Ticket t){return t.live&&!revoked&&record==t.record&&version==t.version&&Now()<t.deadline;}
    string Apply(Ticket t,int x,int y,int intent){
        attempts++;if(!Allowed(t)||marks!=0||!box.Contains(x,y))return "denied";
        marks++;version++;flag=fault!="frozen";if(fault!="lost-receipt")receipt=intent;Refresh();
        return fault=="lost-ack"?"unknown":"ack";
    }
    string Submit(Ticket t,int x,int y,int intent){
        if(receipt==intent&&marks==1&&record==t.record&&version==t.version+1)return "already-recorded";
        if(!Allowed(t)||marks!=0)return "withheld";
        return Apply(t,x,y,intent);
    }
    object Trial(string op,int seed){
        int side=34+(seed%6)*4;box=new Rectangle(50+(seed*23)%190,43+(seed*11)%113,side,side);
        fault=op;revoked=hide=copy=flag=false;marks=receipt=attempts=0;version=1;record=++index;
        Refresh();var detector=new FastColors(new[]{"blue"},new[]{"square"});
        var t=GetTicket();int intent=seed+record*127;
        double start=Now();var initial=Locate(detector);if(initial==null||initial.region==null||Visible())throw new Exception("initial observation invalid");
        if(op=="moving")box.X+=11;
        if(op=="duplicate")copy=true;
        if(op=="changed")record+=5000;
        if(op=="version")version++;
        if(op=="cancelled")revoked=true;
        if(op=="expired")t.deadline=Now()-1;
        if(op=="recovered"){hide=true;Refresh();var absent=Locate(detector);if(absent.region!=null)throw new Exception("hidden");hide=false;Refresh();var pending=Locate(detector);if(pending.region!=null)throw new Exception("early");}
        Refresh();var current=Locate(detector);double seen=Now();
        string answer="not-issued";bool second=false;double delta=0;
        if(Allowed(t)&&current!=null&&current.region!=null&&current.segment==1&&current.state=="following"){
            var b=current.region;int x=(int)Math.Round((b[0]+b[2])*.24),y=(int)Math.Round((b[1]+b[3])*.144);
            delta=Math.Abs(x-(initial.region[0]+initial.region[2])*.24);
            answer=Submit(t,x,y,intent);
            if(op=="repeat")second=Submit(t,x,y,intent)=="already-recorded";
        }
        double sent=Now();bool pixels=Visible(),logged=receipt==intent&&record==t.record&&version==t.version+1;
        string state=attempts==0?"withheld":logged&&pixels?"verified":"pending";
        double done=Now();
        return new{op,seed,state,answer,pixels,logged,marks,attempts,second,delta,phase=current==null?"invalid":current.state,
            observe=seen-start,apply=sent-seen,readback=done-sent,total=done-start,inputs,controls=Controls.Count};
    }
    async void Run(){
        var rows=new List<object>();var keys=new JavaScriptSerializer();
        Trial("ordinary",211);
        for(int k=0;k<10;k++){
            for(int j=0;j<types.Length;j++){int n=(j+5*k)%types.Length;rows.Add(Trial(types[n],220+k*types.Length+n));}
            await Task.Yield();
        }
        Console.WriteLine(keys.Serialize(rows));Close();
    }
    [STAThread] static void Main(){
        Application.SetUnhandledExceptionMode(UnhandledExceptionMode.ThrowException);Application.EnableVisualStyles();
        using(var cutoff=new System.Threading.Timer(o=>Environment.Exit(4),null,25000,System.Threading.Timeout.Infinite))
        using(var f=new MarkTrial()){f.Shown+=(s,e)=>f.BeginInvoke((Action)f.Run);Application.Run(f);}
    }
}
