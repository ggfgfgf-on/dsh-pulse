using System;
using System.Collections.Generic;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading.Tasks;

sealed partial class Surface {
    [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);

    // UI Automation rectangles are physical screen pixels. Measure the client
    // in the same space on the capture worker, never on the panel thread.
    internal sealed class LookLayout {
        internal int X,Y,W,H;
        readonly Dictionary<SceneItem,int[]> boxes=new Dictionary<SceneItem,int[]>();
        internal void Map(SceneItem item,System.Windows.Rect r){
            if(W<=0||H<=0||r.IsEmpty||!(r.Width>=2&&r.Height>=2&&r.Left>=X&&r.Top>=Y&&r.Right<=X+W&&r.Bottom<=Y+H))return;
            boxes[item]=new[]{(int)Math.Floor(1000*(r.Left-X)/W),(int)Math.Floor(1000*(r.Top-Y)/H),
                (int)Math.Ceiling(1000*(r.Right-X)/W),(int)Math.Ceiling(1000*(r.Bottom-Y)/H)};
        }
        internal void Apply(){foreach(var pair in boxes)pair.Key.box=pair.Value;}
        internal bool Same(LookLayout b){return b!=null&&X==b.X&&Y==b.Y&&W==b.W&&H==b.H;}
        internal bool Fits(CanvasPixels pixels){return W==pixels.ClientWidth&&H==pixels.ClientHeight;}
    }
    internal LookLayout MeasureLook(){
        var empty=new LookLayout();IntPtr prior;
        try{prior=SetThreadDpiAwarenessContext(new IntPtr(-3));}
        catch(EntryPointNotFoundException){return empty;}
        if(prior==IntPtr.Zero)return empty;
        try{
            Rect client;var origin=new ScreenPoint();
            if(!GetClientRect(hwnd,out client)||client.w<20||client.h<20||!ClientToScreen(hwnd,ref origin))return empty;
            var end=new ScreenPoint{x=client.w,y=client.h};
            if(!ClientToScreen(hwnd,ref end)||end.x-origin.x!=client.w||end.y-origin.y!=client.h)return empty;
            return new LookLayout{X=origin.x,Y=origin.y,W=client.w,H=client.h};
        }finally{if(SetThreadDpiAwarenessContext(prior)==IntPtr.Zero)throw new InvalidOperationException("未能恢复读取坐标系。");}
    }
}

sealed partial class FlowDesk {
    sealed class LookReference {
        internal CanvasPixels Image;internal string Stamp,MapStamp,Slot;internal int Read;
        internal bool Expired {get{return Image.Age>=30000;}}
    }
    static double SwatchShare(CanvasPixels pixels,System.Drawing.Rectangle r,int rgb){
        int count=0;
        for(int y=r.Top;y<r.Bottom;y++)for(int x=r.Left;x<r.Right;x++)
            if(CanvasPixels.Gap(pixels.ColorData[y*pixels.Width+x],rgb)<=18)count++;
        return (double)count/(r.Width*r.Height);
    }
    static bool SameLook(SharedScene.Snapshot a,SharedScene.Snapshot b){
        return a.Layout!=null&&a.Layout.Same(b.Layout)&&a.Stamp==b.Stamp&&a.MapStamp==b.MapStamp;
    }
    async Task ReadLook(SharedScene scope,SharedScene.Snapshot snapshot,LookReference prior,
        Dictionary<string,object> packet,string request,Func<bool> live){
        string slot=SceneText(packet,"view")??"A";
        var app=scope.Windows.Single(w=>w.Slot==slot).App;
        if(prior!=null&&(prior.Expired||prior.Stamp!=snapshot.Stamp||prior.MapStamp!=snapshot.MapStamp))
            throw new SharedScene.ReadFailure("scene-changed","控件或位置已改变，请重新观察。");
        var pixels=await Task.Run(()=>{if(!live())throw new OperationCanceledException();return app.CanvasRead();});
        var jpeg=prior==null?await Task.Run(()=>pixels.Jpeg()):null;
        var after=await Task.Run(()=>scope.Capture(live,true,slot));
        RefreshTicket();
        if(!live()||!SameLook(snapshot,after)||pixels.Age>1450||held||HasWords||SpeechPending||plan!=null||detail!=null||
           remainder!=null||columnQueue!=null||selectedPage!=null||!String.IsNullOrWhiteSpace(editor.Text))
            throw new SharedScene.ReadFailure("scene-changed","补看期间现场已变化，未返回结果。");
        var items=after.Items.Where(x=>x.key[0]==slot[0]&&x.box!=null&&after.Layout.Fits(pixels)).ToArray();
        string lease=scope.Id,stamp=after.Stamp;
        if(prior==null){
            if(scope.Looks>0&&scope.Reads<scope.ReadLimit-1&&items.Length>0)
                scope.Recent=new LookReference{Slot=slot,Image=pixels,Stamp=stamp,MapStamp=after.MapStamp,Read=scope.Reads};
            emit(new{kind="flow-scene-reply",lease,id=request,status="ok",picture=new{slot,stamp,width=pixels.Width,height=pixels.Height,jpeg,
                items,pair=scope.Recent==null?null:pixels.Id}});
            notice.Text="已补看 "+slot+"，余 "+scope.Looks+" 张。"+(scope.Recent==null?"":"30 秒内可圈区对照一次，占一张。")+"须重读控件，不授权点击。";
            return;
        }
        if(prior.Expired||!prior.Image.SameSize(pixels)||items.Length==0)
            throw new SharedScene.ReadFailure("scene-changed","补看已过期或窗口尺寸改变。");
        var region=prior.Image.Area(packet["region"],false);
        double changed=prior.Image.Change(pixels,region);
        double[] samples=null;string code=SceneText(packet,"swatch");
        if(code!=null){
            if(!System.Text.RegularExpressions.Regex.IsMatch(code,@"\A#[0-9a-fA-F]{6}\z"))throw new ArgumentException("颜色格式无效。");
            int rgb=Convert.ToInt32(code.Substring(1),16);
            samples=new[]{SwatchShare(prior.Image,region,rgb),SwatchShare(pixels,region,rgb)};
        }
        if(prior.Expired||!live())throw new SharedScene.ReadFailure("scene-changed","区域比对过期。");
        emit(new{kind="flow-scene-reply",lease,id=request,status="ok",picture=new{slot,stamp,items,pair=prior.Image.Id,
            region=pixels.Box(region),changed,samples,delay=(int)((pixels.Taken-prior.Image.Taken)*1000/System.Diagnostics.Stopwatch.Frequency)}});
        notice.Text="已对照 "+slot+" 的圈选区域，余 "+scope.Looks+" 张。没有发送第二张图。请重读控件，不作为操作回执。";
    }
}
