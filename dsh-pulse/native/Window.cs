using System;
using System.Drawing;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Linq;
using System.Windows.Automation;

// Bound by HWND + process id + initial title. A change requires explicit reselection.
sealed partial class Surface {
    readonly IntPtr hwnd; readonly int pid; readonly string title;
    delegate bool Each(IntPtr h,IntPtr arg);
    [DllImport("user32.dll")] static extern bool EnumWindows(Each cb, IntPtr arg);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr hwnd);
    [DllImport("user32.dll")] static extern int GetWindowThreadProcessId(IntPtr h,out int pid);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h,StringBuilder s,int n);
    [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr h,out Rect r);
    [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr h,IntPtr dc,uint flags);
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    [StructLayout(LayoutKind.Sequential)] struct Rect { public int x,y,w,h; }
    static string Title(IntPtr h){var s=new StringBuilder(1024); GetWindowText(h,s,1024);return s.ToString();}
    Surface(IntPtr h,int p,string t){hwnd=h;pid=p;title=t;}
    public override string ToString(){return title+"  ·  "+pid;}
    public static List<Surface> List(){
        var list=new List<Surface>(); int own=Process.GetCurrentProcess().Id;
        EnumWindows(delegate(IntPtr h,IntPtr z){
            int p; GetWindowThreadProcessId(h,out p);
            if(p!=0 && p!=own && IsWindowVisible(h) && !IsIconic(h)) {
                var t=Title(h); if(t.Length>0 && t.Length<1023)list.Add(new Surface(h,p,t));
            }
            return true;
        },IntPtr.Zero);return list;
    }
    public void Check() {
        int p; GetWindowThreadProcessId(hwnd,out p);
        if(p!=pid || !IsWindowVisible(hwnd) || IsIconic(hwnd) || !IsWindowEnabled(hwnd) || Title(hwnd)!=title)
            throw new Exception("窗口已变更、被遮断或最小化，请重新选择");
    }
    public Bitmap Grab(){
        Check(); Rect r;
        if (!GetClientRect(hwnd,out r) || r.w<20 || r.h<20 || r.w>8192 || r.h>8192 || r.w*(long)r.h>18000000) throw new Exception("窗口尺寸不支持");
        using(var frame=new Bitmap(r.w,r.h)){
            using(var g=Graphics.FromImage(frame)){
                IntPtr dc=g.GetHdc();
                try{if(!PrintWindow(hwnd,dc,3)) throw new Exception("目标拒绝窗口采集");}finally{g.ReleaseHdc(dc);}
            }
            Check();double scale=Math.Min(1,Math.Min(1024.0/r.w,720.0/r.h));
            return new Bitmap(frame,(int)(r.w*scale),(int)(r.h*scale));
        }
    }
    static readonly Condition capabilities=new OrCondition(
        new PropertyCondition(AutomationElement.IsInvokePatternAvailableProperty,true),
        new PropertyCondition(AutomationElement.IsScrollPatternAvailableProperty,true),
        new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Edit));
    public sealed class Target {
        public string Label, Key, Op; public int Id;
        public AutomationElement Node;
        public override string ToString(){return Id+" · "+Op+" · "+Label;}
    }
    public List<Target> Read(){
        Check(); var root=AutomationElement.FromHandle(hwnd); var result=new List<Target>();
        foreach(AutomationElement el in root.FindAll(TreeScope.Descendants,capabilities)){
            try {
                var c=el.Current; if(c.ProcessId!=pid || c.IsOffscreen || c.IsPassword || !c.IsEnabled)continue;
                string label=c.Name.Trim(); if(label.Length>100)continue;
                object p; string op;
                if(el.TryGetCurrentPattern(ScrollPattern.Pattern,out p) && ((ScrollPattern)p).Current.VerticallyScrollable)op="scroll";
                else if(c.ControlType==ControlType.Edit && el.TryGetCurrentPattern(ValuePattern.Pattern,out p) && !((ValuePattern)p).Current.IsReadOnly) op="fill";
                else if(c.ControlType==ControlType.Button && label.Length>0 && el.TryGetCurrentPattern(InvokePattern.Pattern,out p))op="press";
                else continue;
                if (label.Length==0) label="("+c.LocalizedControlType+")";
                if(label.Any(Char.IsControl))continue;
                var key=String.Join(".",el.GetRuntimeId())+"/"+c.AutomationId;
                result.Add(new Target{Label=label,Key=key,Node=el,Op=op,Id=result.Count+1});
                if(result.Count>=48)break;
            } catch(ElementNotAvailableException){}
        }
        Check();return result;
    }
    public string ScrollSeries(Target target,bool down,Func<bool> valid){
        if(target.Op!="scroll")throw new Exception("仅限滚动区");
        var watch=Stopwatch.StartNew(); int count=0;
        Func<bool> live=()=>valid() && watch.ElapsedMilliseconds<3000;
        while(count<12 && live()){
            Commit(target,down?"down":"up",live,true); count++;
        }
        return "连续翻页完成，已核验 "+count+" 步";
    }
    public string Commit(Target requested,string arg,Func<bool> valid,bool small=false){
        // Re-discover identity from the same window, never resolve by stale list index.
        var row=Read().SingleOrDefault(e=>e.Key==requested.Key && e.Label==requested.Label && e.Op==requested.Op);
        if(row==null) throw new Exception("控件已变化，已放弃操作");
        var el=row.Node; var type=row.Op=="fill" ? ValuePattern.Pattern : row.Op=="press" ? InvokePattern.Pattern : ScrollPattern.Pattern;
        object p=el.GetCurrentPattern(type); Check();
        if(el.Current.IsPassword || !el.Current.IsEnabled || el.Current.IsOffscreen || !valid())throw new Exception("操作已过期");
        if(row.Op=="press"){ ((InvokePattern)p).Invoke(); return "已派发，未核验应用结果"; }
        if(row.Op=="fill"){
            var edit=(ValuePattern)p; edit.SetValue(arg);
            if(edit.Current.Value!=arg)throw new Exception("已尝试写入，回读不符，停止");
            return "已回读匹配";
        }
        var scroll=(ScrollPattern)p; double before=scroll.Current.VerticalScrollPercent;
        if(!valid())throw new Exception("操作已取消");
        var amount=small ? (arg=="down"?ScrollAmount.SmallIncrement:ScrollAmount.SmallDecrement) :
            (arg=="down"?ScrollAmount.LargeIncrement:ScrollAmount.LargeDecrement);
        scroll.Scroll(ScrollAmount.NoAmount,amount);
        System.Threading.Thread.Sleep(100);
        if(Math.Abs(scroll.Current.VerticalScrollPercent-before)<.001)throw new Exception("滚动没有变化，请检查边界");
        return "已核对滚动位置变化";
    }
}
