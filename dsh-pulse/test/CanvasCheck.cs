using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

// A single owner-drawn client surface. No child controls, accessibility peer, text or
// metadata describing targets. The app sends truth to the offline scorer, never to the matcher.
sealed class CanvasCheck : Form {
    internal const string Caption="Pulse visual fixture";
    protected override bool ShowWithoutActivation {get{return true;}}
    readonly JavaScriptSerializer json=new JavaScriptSerializer();
    int seed,inputs,x,y;string scene;
    const int side=56;
    Color background,ink;
    public CanvasCheck(){
        Text=Caption;ShowInTaskbar=false;StartPosition=FormStartPosition.Manual;Location=new Point(6,6);
        FormBorderStyle=FormBorderStyle.FixedSingle;MaximizeBox=false;DoubleBuffered=true;
        MouseDown+=(s,e)=>inputs++;MouseWheel+=(s,e)=>inputs++;KeyDown+=(s,e)=>inputs++;
        SetScene("0 seed");
        Shown+=(s,e)=>{
            Console.WriteLine(Handle.ToInt64());
            new System.Threading.Thread(Commands){IsBackground=true}.Start();
        };
    }

    void SetScene(string line){
        var parts=line.Split(' ');seed=int.Parse(parts[0]);scene=parts[1];
        ClientSize=new Size(scene=="resize"?720:640,360);
        bool dark=(seed&1)==0;
        background=dark?Color.FromArgb(19,31,48):Color.FromArgb(240,245,251);
        ink=dark?Color.FromArgb(47,215,165):Color.FromArgb(18,91,170);
        var rng=new Random(seed*193+17);
        x=52;y=68;
        if(scene=="move"){x=308+rng.Next(176);y=86+rng.Next(54);}
        if(scene=="again" || scene=="cover" || scene=="duplicate" || scene=="near" || scene=="gone"){
            x=70+rng.Next(204);y=203+rng.Next(64);
        }
        Invalidate();Update();
    }
    void Commands(){
        string line;
        while((line=Console.ReadLine())!=null){
            Invoke(new Action(()=>{
                if(line!="check")SetScene(line);
                Console.WriteLine(json.Serialize(new {kind="truth",scene,seed,x,y,side,inputs,
                    children=Controls.Count,width=ClientSize.Width,height=ClientSize.Height}));
            }));
        }
        BeginInvoke(new Action(Close));
    }

    void Shape(Graphics g,int kind,int left,int top){
        var state=g.Save();g.TranslateTransform(left,top);
        using(var fill=new SolidBrush(ink))using(var edge=new Pen(ink,5))using(var hole=new SolidBrush(background)){
            switch(kind){
            case 0: // ring with a notch and centre dot
                g.DrawArc(edge,7,7,41,41,15,290);g.FillEllipse(fill,21,21,14,14);break;
            case 1: // lightning glyph
                g.FillPolygon(fill,new[]{new Point(30,4),new Point(9,31),new Point(24,31),
                    new Point(18,52),new Point(47,21),new Point(32,21),new Point(40,4)});break;
            default: // slider thumb with grip
                g.FillRectangle(fill,8,6,40,44);g.FillRectangle(hole,20,16,4,24);g.FillRectangle(hole,32,16,4,24);break;
            }
        }
        g.Restore(state);
    }
    protected override void OnPaint(PaintEventArgs e){
        var g=e.Graphics;g.Clear(scene=="blank"?Color.Black:background);
        if(scene=="blank")return;
        g.SmoothingMode=SmoothingMode.AntiAlias;
        using(var bar=new SolidBrush(Color.FromArgb(90,105,137))){
            g.FillRectangle(bar,14,14,ClientSize.Width-28,22);
            g.FillRectangle(bar,22,315,scene=="move"?490:285,8);
        }
        int shape=seed%3;
        Shape(g,(shape+1)%3,540,64);Shape(g,(shape+2)%3,350,220);
        if(scene!="gone")Shape(g,shape,x,y);
        if(scene=="duplicate" || scene=="near")Shape(g,shape,506,216);
        if(scene=="near")g.FillRectangle(Brushes.OrangeRed,530,238,6,6);
        if(scene=="cover")g.FillRectangle(Brushes.Gray,x+14,y,34,56);
    }

    [STAThread] public static int Main(string[] args){
        Console.InputEncoding=Console.OutputEncoding=new UTF8Encoding(false);
        SightWindow.SetProcessDPIAware();Application.EnableVisualStyles();
        if(args.Length==1 && args[0]=="child"){Application.Run(new CanvasCheck());return 0;}
        var info=new ProcessStartInfo(Application.ExecutablePath,"child"){UseShellExecute=false,
            RedirectStandardInput=true,RedirectStandardOutput=true,CreateNoWindow=true};
        using(var child=Process.Start(info)){
            try{
                var ticket=child.StandardOutput.ReadLineAsync();
                if(!ticket.Wait(5000))throw new TimeoutException();
                var target=new SightWindow(new IntPtr(long.Parse(ticket.Result)),child.Id,Caption);
                using(var ui=new Sight(true)){
                    ui.Opacity=0;ui.ShowInTaskbar=false;
                    ui.Shown+=(s,e)=>ui.TestCanvas(child,target,int.Parse(args[0]),args.Length>1);
                    Application.Run(ui);
                    if(!ui.Passed)return 1;
                }
            }finally{
                child.StandardInput.Close();if(!child.WaitForExit(2500)){child.Kill();child.WaitForExit();}
            }
            return child.ExitCode;
        }
    }
}

sealed partial class Sight {
    internal bool Passed;
    static void Event(Process child,string op){
        child.StandardInput.WriteLine(op);
        var ack=child.StandardOutput.ReadLineAsync();
        if(!ack.Wait(4000)||ack.Result==null)throw new TimeoutException();
        Console.WriteLine(ack.Result);
    }
    void Result(string point,long start,bool observed=true){
        Send(new {kind="result",point,stage,observed,elapsed=Stopwatch.GetTimestamp()-start,
            x=marker.X,y=marker.Y,w=marker.Width,h=marker.Height,live=tracker!=null});
    }
    internal async void TestCanvas(Process child,SightWindow window,int rounds,bool samples){
        try{
            timer.Stop();source=window;
            if(Array.Exists(typeof(Sight).Assembly.GetReferencedAssemblies(),a=>a.Name.StartsWith("UIAutomation")))
                throw new Exception("UIA assembly in visual process");
            Send(new {kind="suite",freq=Stopwatch.Frequency,uia=false});
            string[] faults={"duplicate","near","gone","cover","resize","blank"};
            for(int i=0;i<rounds;i++){
                int seed=1301+i;string fault=faults[(i+i/6)%6];
                Event(child,seed+" seed");
                long captureStart=Stopwatch.GetTimestamp();
                await Inspect(false);
                if(shown==null)throw new Exception("frame unavailable: "+stage);
                Send(new {kind="capture",seed,ticks=Stopwatch.GetTimestamp()-captureStart});
                if(samples && i<3)shown.Image.Save("seed-"+i+".png",ImageFormat.Png);
                long start=Stopwatch.GetTimestamp();
                // One fixed initial drag on the preview. No position hints after initialization.
                // Exercise reverse dragging and letterbox mapping at the actual preview dimensions.
                double zoom=Math.Min(image.ClientSize.Width/640.0,image.ClientSize.Height/360.0);
                double left=(image.ClientSize.Width-640*zoom)/2,top=(image.ClientSize.Height-360*zoom)/2;
                var bottomRight=Project(new Point((int)Math.Ceiling(left+107*zoom),(int)Math.Ceiling(top+123*zoom)));
                var topLeft=Project(new Point((int)Math.Ceiling(left+52*zoom),(int)Math.Ceiling(top+68*zoom)));
                if(Project(Point.Empty)!=null || !topLeft.HasValue || !bottomRight.HasValue)throw new Exception("preview mapping");
                await StartAnchor(Region(bottomRight.Value,topLeft.Value),false);
                Result("seed",start);Event(child,"check");
                foreach(string phase in new[]{"move","again",fault}){
                    Event(child,seed+" "+phase);start=Stopwatch.GetTimestamp();
                    bool active=tracker!=null;
                    await Watch();Result(phase,start,active);Event(child,"check");
                    if(samples && phase=="move" && i<3 && shown!=null)shown.Image.Save("move-"+i+".png",ImageFormat.Png);
                }
                Stop();
            }
            Event(child,"31 seed");await Inspect(false);
            long flatStart=Stopwatch.GetTimestamp();
            await StartAnchor(new Rectangle(142,81,48,48),false);Result("flat",flatStart);Event(child,"check");
            Event(child,"31 seed");await Inspect(false);
            await StartAnchor(new Rectangle(52,68,56,56),false);
            if(tracker==null)throw new Exception("no initial marker");
            observation=clock.ElapsedMilliseconds-751;await Watch();Result("expired",flatStart);Event(child,"check");
            Event(child,"31 blank");await Inspect(false);Result("black-start",flatStart);Event(child,"check");
            foreach(string scenario in new[]{"model","stale","unsafe","stop"}){
                Event(child,"31 seed");query.Text="定位闪电图形";await Inspect(false);await Share();
                int ticket=epoch;
                if(!waiting)throw new Exception("no model request");
                if(scenario=="stale")Event(child,"31 move");
                if(scenario=="stop")Stop();
                Send(new {kind="release",id=ticket,scenario});
                long start=Stopwatch.GetTimestamp();var timeout=Stopwatch.StartNew();
                while(stage=="planning" || stage=="matching"){
                    if(timeout.ElapsedMilliseconds>8000)throw new TimeoutException("model response");
                    await Task.Delay(10);
                }
                if(scenario=="stop")Accept(new Dictionary<string,object>{{"kind","candidate"},{"id",ticket}});
                Result(scenario,start);Event(child,"check");Stop();
            }
            Send(new {kind="complete"});Passed=true;
        }catch(Exception ex){Console.Error.WriteLine(ex);}
        finally{Close();}
    }
}
