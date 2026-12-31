using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.Linq;
using System.Runtime.InteropServices;

// Only the local picker can create this source. It never has an input-capable Surface.
sealed class DesktopView {
    [StructLayout(LayoutKind.Sequential)] struct Bounds {internal int Left,Top,Right,Bottom;}
    delegate bool Visitor(IntPtr handle,IntPtr dc,ref Bounds rect,IntPtr state);
    [DllImport("user32.dll")] static extern bool EnumDisplayMonitors(IntPtr dc,IntPtr clip,Visitor visit,IntPtr state);
    [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr dpi);
    readonly Rectangle area;
    readonly string topology;
    readonly Func<DesktopView> current;
    readonly Func<Rectangle,Bitmap> copy;

    internal DesktopView(IEnumerable<KeyValuePair<long,Rectangle>> screens,Func<DesktopView> measure,Func<Rectangle,Bitmap> capture){
        var all=screens.OrderBy(p=>p.Key).ToArray();
        if(all.Length==0)throw new InvalidOperationException("没有可共享的显示器。");
        var box=all[0].Value;
        foreach(var part in all){
            if(part.Value.Width<1||part.Value.Height<1)throw new InvalidOperationException("显示器尺寸无效。");
            box=Rectangle.Union(box,part.Value);
        }
        if(box.Width<20||box.Height<20||(long)box.Width*box.Height>64*1024*1024)
            throw new InvalidOperationException("桌面尺寸超出上限，请改选窗口。");
        area=box;current=measure;copy=capture;
        topology=String.Join(";",all.Select(p=>p.Key+":"+p.Value.X+","+p.Value.Y+","+p.Value.Width+","+p.Value.Height));
    }
    static T Physical<T>(Func<T> read){
        var prior=SetThreadDpiAwarenessContext(new IntPtr(-3));
        if(prior==IntPtr.Zero)throw new InvalidOperationException("无法核对桌面缩放。");
        try{return read();}finally{if(SetThreadDpiAwarenessContext(prior)==IntPtr.Zero)throw new InvalidOperationException("无法恢复桌面缩放。");}
    }
    static DesktopView Measure(){
        var all=new List<KeyValuePair<long,Rectangle>>();
        bool ok=EnumDisplayMonitors(IntPtr.Zero,IntPtr.Zero,delegate(IntPtr monitor,IntPtr dc,ref Bounds r,IntPtr state){
            all.Add(new KeyValuePair<long,Rectangle>(monitor.ToInt64(),Rectangle.FromLTRB(r.Left,r.Top,r.Right,r.Bottom)));return true;
        },IntPtr.Zero);
        if(!ok)throw new InvalidOperationException("无法核对显示器布局。");
        return new DesktopView(all,Measure,Copy);
    }
    static Bitmap Copy(Rectangle rect){
        var image=new Bitmap(rect.Width,rect.Height,PixelFormat.Format32bppRgb);
        try{
            using(var g=Graphics.FromImage(image))g.CopyFromScreen(rect.Location,Point.Empty,rect.Size,CopyPixelOperation.SourceCopy);
            return image;
        }catch{image.Dispose();throw;}
    }
    internal static DesktopView Bind(){return Physical(Measure);}
    internal bool SameLayout(){return current().topology==topology;}
    internal CanvasPixels Read(Func<bool> live){
        if(!live()||!SameLayout())throw new OperationCanceledException();
        long taken=System.Diagnostics.Stopwatch.GetTimestamp();
        using(var bitmap=copy(area)){
            if(!live()||!SameLayout()||bitmap.Size!=area.Size)throw new OperationCanceledException();
            return new CanvasPixels(bitmap,taken);
        }
    }
    internal CanvasPixels Capture(Func<bool> live){return Physical(()=>Read(live));}
    internal bool StillBound(){return Physical(SameLayout);}
}
