using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Threading.Tasks;
using System.Windows.Forms;

// One private worker per selection. No paths, scene identifiers, OCR or app state on the wire.
sealed class AnchorWorker : IDisposable {
    readonly Process worker;
    readonly Rectangle seed;
    readonly string geometry;
    bool disposed;
    internal AnchorWorker(SightFrame frame,Rectangle box){
        seed=box;geometry=frame.Geometry;
        var info=new ProcessStartInfo("python.exe","-I -B -u track.py"){
            WorkingDirectory=AppDomain.CurrentDomain.BaseDirectory,UseShellExecute=false,CreateNoWindow=true,
            RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true};
        worker=Process.Start(info);
        worker.BeginErrorReadLine();
    }
    internal async Task<Tuple<string,Rectangle>> Match(SightFrame frame){
        if(disposed || !frame.Usable || frame.Geometry!=geometry)return Tuple.Create("invalid",Rectangle.Empty);
        var response=Task.Run(()=>{
            frame.Write(worker.StandardInput.BaseStream,seed);
            return worker.StandardOutput.ReadLine();
        });
        if(await Task.WhenAny(response,Task.Delay(3000))!=response){
            response.ContinueWith(t=>{var ignored=t.Exception;},TaskContinuationOptions.OnlyOnFaulted);
            throw new TimeoutException();
        }
        var text=await response;
        if(text==null)throw new IOException("worker closed");
        var parts=text.Split(' ');
        int x,y;
        if(parts.Length==3 && parts[0]=="match" && int.TryParse(parts[1],out x) && int.TryParse(parts[2],out y) &&
           x>=0 && y>=0 && x<=frame.Width-seed.Width && y<=frame.Height-seed.Height)
            return Tuple.Create("match",new Rectangle(x,y,seed.Width,seed.Height));
        return Tuple.Create(text=="ambiguous" || text=="flat" || text=="changed" || text=="lost"?text:"invalid",Rectangle.Empty);
    }
    public void Dispose(){
        if(disposed)return;disposed=true;
        try{if(!worker.HasExited)worker.Kill();worker.WaitForExit(1000);}catch(InvalidOperationException){}
        finally{worker.Dispose();}
    }
}

sealed partial class Sight {
    AnchorWorker tracker;
    Point? dragStart;
    bool matching;
    long observation;

    // Undo PictureBox.Zoom letterboxing. Ignore drags starting outside the actual frame.
    Point? Project(Point p){
        if(shown==null)return null;
        double k=Math.Min(image.ClientSize.Width/(double)shown.Width,image.ClientSize.Height/(double)shown.Height);
        int x=(int)Math.Floor((p.X-(image.ClientSize.Width-shown.Width*k)/2)/k);
        int y=(int)Math.Floor((p.Y-(image.ClientSize.Height-shown.Height*k)/2)/k);
        if(x<0 || y<0 || x>=shown.Width || y>=shown.Height)return null;
        return new Point(x,y);
    }
    static Rectangle Region(Point a,Point b){
        return Rectangle.FromLTRB(Math.Min(a.X,b.X),Math.Min(a.Y,b.Y),Math.Max(a.X,b.X)+1,Math.Max(a.Y,b.Y)+1);
    }
    void DragEvents(){
        image.MouseDown+=(s,e)=>{
            var p=Project(e.Location);if(e.Button!=MouseButtons.Left || !p.HasValue)return;
            Cut();dragStart=p;sendImage.Enabled=false;
        };
        image.MouseMove+=(s,e)=>{
            var p=Project(e.Location);if(!dragStart.HasValue || !p.HasValue)return;
            marker=Region(dragStart.Value,p.Value);image.Invalidate();
        };
        image.MouseUp+=async(s,e)=>{
            if(!dragStart.HasValue)return;
            var start=dragStart.Value;var end=Project(e.Location);dragStart=null;
            if(!end.HasValue){Cut();Status("invalid","请在画面内框选目标。");return;}
            await StartAnchor(Region(start,end.Value),false);
        };
    }
    void ForgetAnchor(){
        dragStart=null;matching=false;observation=0;
        if(tracker!=null){tracker.Dispose();tracker=null;}
    }
    async Task StartAnchor(Rectangle box,bool model){
        Cut();int id=epoch;
        if(shown==null || box.Width<12 || box.Height<12 || box.Width>384 || box.Height>384 ||
           !new Rectangle(Point.Empty,shown.Image.Size).Contains(box)){
            Status("invalid","请框选 12–384 像素的目标，包含可区分的轮廓。");return;
        }
        sendImage.Enabled=false;matching=true;
        Status("matching",model?"正在复查模型建议的图形…":"本机正在查找所选图形…");
        try{
            tracker=new AnchorWorker(shown,box);
            var initial=await tracker.Match(shown);
            if(!Live(id))return;
            if(initial.Item2!=box){Lost(initial.Item1);return;}
            deadline=clock.ElapsedMilliseconds+30000;
            matching=false;
            await Follow();
        }catch(Exception){if(Live(id))Pause("engine","图形定位不可用。请检查本地 Python、OpenCV 和 NumPy。");}
    }
    void Lost(string code){
        Pause(code=="ambiguous"?"ambiguous":code=="flat"?"flat":code=="invalid"?"invalid":"lost",
          code=="ambiguous"?"有多个相似目标，已撤掉标记。请框选更独特的外观。":
          code=="flat"?"选区缺少可区分的纹理。请重新取图，框入目标的边缘。":
          "画面无效、尺寸改变或外观不再匹配，已停止。请重新取图。");
    }
    async Task Follow(){
        if(tracker==null || matching)return;
        int id=epoch;var window=source;var worker=tracker;matching=true;
        SightFrame fresh=null;
        try{
            long start=clock.ElapsedMilliseconds;
            fresh=await Task.Run(()=>window.Capture());
            if(!Live(id))return;
            var hit=await worker.Match(fresh);
            if(!Live(id))return;
            if(clock.ElapsedMilliseconds>deadline || clock.ElapsedMilliseconds-start>750){
                Pause("expired","本次画面已过期，已撤掉标记。");return;
            }
            if(hit.Item2.IsEmpty){Lost(hit.Item1);return;}
            var old=shown;shown=fresh;fresh=null;image.Image=shown.Image;old.Dispose();
            bool initial=observation==0;
            marker=hit.Item2;observation=start;image.Invalidate();
            if(initial)Status("tracking","正在本地跟踪外观 · 仅标记，最多 30 秒。Esc 停止。");
        }catch(Exception){if(Live(id))Pause("unavailable","无法继续读取画面，已停止跟踪。");}
        finally{if(fresh!=null)fresh.Dispose();if(Live(id))matching=false;}
    }
}
