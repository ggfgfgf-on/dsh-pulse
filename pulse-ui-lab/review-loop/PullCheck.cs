using System;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Collections.Generic;
using System.Windows.Forms;

// The driver can only read our own instrumented form. Button dispatch is in
// a separate test phase and is never requested by a guest or a sampling call.
sealed partial class ReviewBoard {
    int reads;
    string bound;
    bool armed;
    void Respond(object result){Console.WriteLine(encoder.Serialize(result));Console.Out.Flush();}
    object Pixel(string png){
        using(var stream=new MemoryStream(Convert.FromBase64String(png)))using(var pic=new Bitmap(stream)){
            int serial=0,lo=352,hi=-1;
            for(int i=0;i<16;i++)if(pic.GetPixel(10+i*9,8).R>200)serial|=1<<i;
            for(int col=0;col<352;col++){
                var c=pic.GetPixel(col,42);if(c.G==208 && c.B>160 && c.R<90){lo=Math.Min(lo,col);hi=col;}
            }
            if(hi-lo!=25)throw new Exception("no unique marker");
            return new{token=serial,x=lo+13};
        }
    }
    void Prepare(string[] cmd){
        if(armed)throw new Exception("already started");
        layout=1;reads=0;
        int seed=int.Parse(cmd[1]);var rng=new Random(seed);string mode=cmd[2],action=cmd[3];
        if(!new[]{"brake","wait100","reverse"}.Contains(action))throw new Exception("test actions only");
        var initial=new Lane{condition=mode,x0=rng.Next(122,231),speed=rng.Next(88,206)*(rng.Next(2)==1?1:-1),
            token=rng.Next(1,65536),delay=mode.StartsWith("late")?rng.Next(129,185):rng.Next(12,46),ramp=rng.Next(42,80)};
        bound=seed.ToString()+":"+initial.token;
        lanes=Enumerable.Range(0,4).Select(j=>{var c=initial.Copy();c.action=j==0?action:"coast";c.requestKey=bound;return c;}).ToArray();
        var prefix=new List<object>();
        for(int t=-200;t<=0;t+=25){var png=Grab(t);prefix.Add(new{t=t+200,view=Pixel(png)});}
        Respond(new{prefix});
    }
    void Act(){
        if(armed || lanes==null)throw new Exception("missing test setup");
        armed=true;clock.Restart();
        if(lanes[0].action=="wait100")Advance(100);else Dispatch(0);
        Respond(new{start=true});
    }
    void Inspect(bool final){
        if(!armed || lanes[0].calls!=1 || (!final && ++reads>2))throw new Exception("read scope");
        Advance(final?400:200);double at=clock.Elapsed.TotalMilliseconds;
        string png=Grab(at);var view=Pixel(png);double ready=clock.Elapsed.TotalMilliseconds;
        var lane=lanes[0];lane.Pump(ready);
        if(final){
            clock.Stop();armed=false;
            Respond(new{at,ready,view,reads,lane.calls,lane.sent,lane.report,lane.Start,actual=lane.At(at)});
            lanes=null;
        }else Respond(new{at,ready,view,lane.replyKey,lane.report,arrival=lane.ready});
    }
    public void Listen(){
        surface=Surface.LocalBoard(this);Respond(new{ready=true});
        string line;
        while((line=Console.ReadLine())!=null){
            string[] parts=line.Split(' ');
            if(parts[0]=="prepare")Prepare(parts);
            else if(parts[0]=="start")Act();
            else if(parts[0]=="read")Inspect(false);
            else if(parts[0]=="end")Inspect(true);
            else throw new Exception("bad input");
            Application.DoEvents();
        }
    }
}

class PullCheck {
    [STAThread] static void Main(){
        CultureInfo.DefaultThreadCurrentCulture=CultureInfo.InvariantCulture;
        Surface.SetProcessDPIAware();Application.EnableVisualStyles();
        using(var f=new ReviewBoard()){
            f.Shown+=(s,e)=>f.BeginInvoke((Action)delegate{
                try{f.Listen();}catch(Exception err){Console.Error.WriteLine(err);Environment.ExitCode=1;}finally{f.Close();}
            });Application.Run(f);
        }
    }
}
