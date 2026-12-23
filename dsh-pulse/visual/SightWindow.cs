using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Text;

// No accessibility APIs, input injection or desktop-wide capture. Bind once, inspect only this client.
sealed class SightWindow {
    [DllImport("user32.dll")] internal static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] static extern int GetWindowThreadProcessId(IntPtr h,out int owner);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h,StringBuilder title,int size);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr h,out Rect r);
    [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr h,IntPtr dc,uint flags);
    [DllImport("user32.dll")] static extern bool EnumWindows(Visit visit,IntPtr state);
    delegate bool Visit(IntPtr h,IntPtr state);
    [StructLayout(LayoutKind.Sequential)] struct Rect {public int X,Y,Width,Height;}
    readonly int owner;
    readonly IntPtr handle;
    readonly string title;
    internal SightWindow(IntPtr h,int pid,string caption){handle=h;owner=pid;title=caption;}
    public override string ToString(){return title+" · "+owner;}

    static string Caption(IntPtr h){
        var b=new StringBuilder(1024);int length=GetWindowText(h,b,b.Capacity);
        return length>0 && length<b.Capacity-1?b.ToString():null;
    }
    internal static List<SightWindow> List(){
        var list=new List<SightWindow>();int self=Process.GetCurrentProcess().Id;
        EnumWindows((h,_)=>{
            int pid;GetWindowThreadProcessId(h,out pid);
            if(pid!=0 && pid!=self && IsWindowVisible(h) && !IsIconic(h)){
                string caption=Caption(h);if(caption!=null)list.Add(new SightWindow(h,pid,caption));
            }
            return true;
        },IntPtr.Zero);
        return list;
    }
    Rect Check(){
        int pid;Rect r;GetWindowThreadProcessId(handle,out pid);
        if(pid!=owner || !IsWindowVisible(handle) || IsIconic(handle) || Caption(handle)!=title ||
           !GetClientRect(handle,out r) || r.Width<20 || r.Height<20 || r.Width>8192 || r.Height>8192 ||
           (long)r.Width*r.Height>18000000)throw new InvalidOperationException("capture unavailable");
        return r;
    }
    internal SightFrame Capture(){
        var r=Check();
        using(var original=new Bitmap(r.Width,r.Height,PixelFormat.Format32bppRgb)){
            using(var g=Graphics.FromImage(original)){
                var dc=g.GetHdc();
                try{if(!PrintWindow(handle,dc,3))throw new InvalidOperationException("capture failed");}
                finally{g.ReleaseHdc(dc);}
            }
            var check=Check();
            if(check.Width!=r.Width || check.Height!=r.Height)throw new InvalidOperationException("window resized");
            double scale=Math.Min(1,Math.Min(1440.0/r.Width,960.0/r.Height));
            return new SightFrame(new Bitmap(original,(int)(r.Width*scale),(int)(r.Height*scale)),r.Width,r.Height);
        }
    }
}
