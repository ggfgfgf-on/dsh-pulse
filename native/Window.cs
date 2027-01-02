using System;
using System.Drawing;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Linq;
using System.Windows.Automation;

// The first probe always runs immediately. Only a negative observation backs off.
// Callers pass read-only probes; this must never replay an input.
internal static class PulseReady {
    internal static bool Until(Func<bool> live, Func<bool> probe, int timeout){
        var age=Stopwatch.StartNew();int poll=4;
        for(;;){
            if(!live())throw new OperationCanceledException();
            if(probe())return live()&&age.ElapsedMilliseconds<=timeout;
            int left=timeout-(int)age.ElapsedMilliseconds;
            if(left<=0)return false;
            System.Threading.Thread.Sleep(Math.Min(left,poll));poll=Math.Min(32,poll*2);
        }
    }
    internal static async System.Threading.Tasks.Task<bool> UntilAsync(Func<bool> live, Func<bool> probe, int timeout){
        var age=Stopwatch.StartNew();int poll=4;
        for(;;){
            if(!live())return false;
            if(probe())return live()&&age.ElapsedMilliseconds<=timeout;
            int left=timeout-(int)age.ElapsedMilliseconds;
            if(left<=0)return false;
            await System.Threading.Tasks.Task.Delay(Math.Min(left,poll));poll=Math.Min(32,poll*2);
        }
    }
}

// Bound by HWND + process id + initial title. A change requires explicit reselection.
sealed partial class Surface {
    static long Birth(Surface source){
        source.Check();
        using(var process=Process.GetProcessById(source.pid))return process.StartTime.ToUniversalTime().Ticks;
    }
    static Target[] Choose(Target[] options,string ids){
        string[] parts=ids.Split(',','，');
        if(parts.Length<2 || parts.Length>4 || options.Length>=48)throw new ArgumentException();
        var targets=parts.Select(k=>options.Single(r=>r.Op=="fill" && r.Id==Int32.Parse(k))).ToArray();
        if(targets.Any(t=>String.IsNullOrEmpty(t.Key)) || targets.Select(t=>t.Key).Distinct().Count()!=targets.Length)
            throw new ArgumentException();
        return targets;
    }

    // One deliberate handoff between two selected windows. No clipboard or model transport.
    internal sealed class FieldSource {
        internal readonly Surface Window;
        internal readonly Target[] Targets;
        readonly Stopwatch age=Stopwatch.StartNew();
        readonly long birth;
        readonly byte[] salt=Guid.NewGuid().ToByteArray();
        readonly string[] stamps;
        bool taken;
        internal bool Fresh {get{return age.ElapsedMilliseconds<60000;}}
        internal FieldSource(Surface window,Target[] snapshot,string ids){
            Window=window;birth=Birth(window);
            Targets=Choose(snapshot,ids).Select(t=>new Target{Id=t.Id,Key=t.Key,Label=t.Label,Op=t.Op}).ToArray();
            stamps=Read().Select(Stamp).ToArray();
        }
        string Stamp(string text){
            using(var digest=System.Security.Cryptography.SHA256.Create())
                return Convert.ToBase64String(digest.ComputeHash(salt.Concat(Encoding.UTF8.GetBytes(text)).ToArray()));
        }
        internal string[] Read(){
            if(!Fresh || Birth(Window)!=birth)throw new InvalidOperationException();
            var rows=Window.Read();
            var values=Targets.Select(t=>FieldList.Find(rows,t).Current.Value).ToArray();
            if(values.Any(v=>String.IsNullOrWhiteSpace(v)||v.Length>160||v.Any(Char.IsControl)) ||
               (stamps!=null&&!values.Select(Stamp).SequenceEqual(stamps)))throw new InvalidOperationException();
            return values;
        }
        internal void Consume(Surface destination){
            if(taken || !Fresh || destination.hwnd==Window.hwnd)throw new InvalidOperationException();
            taken=true;
        }
    }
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
        public string Label, Key, Op, Detail; public int Id; public bool InitiallyDisabled;
        internal bool Ambiguous,CanBind=true;
        internal string ColumnStamp;
        internal string InvokeRole;
        internal string Ordinal;
        public AutomationElement Node;
        public override string ToString(){return Id+" · "+Op+" · "+Label;}
    }
    public List<Target> Read(){return ReadControls(false);}
    List<Target> ReadControls(bool extended,bool includeLater=false){
        Check(); var root=AutomationElement.FromHandle(hwnd); var result=new List<Target>();
        foreach(AutomationElement el in root.FindAll(TreeScope.Descendants,extended?flowCapabilities:capabilities)){
            try {
                var c=el.Current;if(c.ProcessId!=pid||c.IsOffscreen||c.IsPassword)continue;
                bool disabled=!c.IsEnabled;
                if(disabled&&(!includeLater||c.ControlType!=ControlType.Button||String.IsNullOrWhiteSpace(c.AutomationId)))continue;
                string label=c.Name.Trim(); if(label.Length>100)continue;
                object p; string op;
                if(el.TryGetCurrentPattern(ScrollPattern.Pattern,out p) && ((ScrollPattern)p).Current.VerticallyScrollable)op="scroll";
                else if(c.ControlType==ControlType.Edit && el.TryGetCurrentPattern(ValuePattern.Pattern,out p) && !((ValuePattern)p).Current.IsReadOnly) op="fill";
                else if(c.ControlType==ControlType.Button && label.Length>0 && el.TryGetCurrentPattern(InvokePattern.Pattern,out p))op="press";
                else if(extended&&label.Length>0)op=ExtraKind(el,c.ControlType);
                else continue;
                if(op==null||disabled&&op!="press")continue;
                if (label.Length==0) label="("+c.LocalizedControlType+")";
                if(label.Any(Char.IsControl))continue;
                var key=String.Join(".",el.GetRuntimeId())+"/"+c.AutomationId;
                string invokeRole=op=="press"&&c.ControlType!=ControlType.Button?c.ControlType.ProgrammaticName:null;
                if(invokeRole!=null)key+="/"+invokeRole;
                result.Add(new Target{Label=label,Key=key,Node=el,Op=op,InvokeRole=invokeRole,InitiallyDisabled=disabled,Id=result.Count+1});
                if(result.Count>=(extended?100:48))break;
            } catch(ElementNotAvailableException){}
        }
        Check();return result;
    }
    public string ScrollSeries(Target target,bool down,Func<bool> valid){
        return ScrollSeries(target,down,completed=>valid());
    }
    internal string ScrollSeries(Target target,bool down,Func<int,bool> valid){
        if(target.Op!="scroll")throw new Exception("仅限滚动区");
        var watch=Stopwatch.StartNew(); int count=0;
        Func<bool> live=()=>valid(count) && watch.ElapsedMilliseconds<3000;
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
        if(!PulseReady.Until(valid,()=>{
            Check();double after=scroll.Current.VerticalScrollPercent;
            return before>=0&&after>=0&&(arg=="down"?after-before:before-after)>=.001;
        },100))throw new Exception("滚动没有出现预期方向的变化，请检查边界");
        return "已核对滚动位置变化";
    }
}

// Only the panel may prepare a list. Each call to ApplyOne consumes one reviewed field.
sealed partial class Surface {
    internal sealed class FieldList {
        readonly long birth;
        readonly FieldSource other;
        readonly List<Target> matched=new List<Target>();
        readonly List<string> unchanged=new List<string>();
        readonly List<int> origins=new List<int>();
        internal string SourceLabel {get{return other==null?"":"来源："+other.Window+" · "+other.Targets[origins[position]]+"\n目标：";}}
        internal string Differences {get{return String.Join("、",targets.Select(t=>t.Id));}}
        internal FieldList(Surface destination,Target[] snapshot,string ids,FieldSource source,Func<bool> valid){
            surface=destination;birth=Birth(destination);other=source;
            source.Consume(destination);
            var requested=Choose(snapshot,ids);
            if(requested.Length!=source.Targets.Length || !valid())throw new InvalidOperationException();
            var values=source.Read();var rows=surface.Read();
            for(int i=0;i<requested.Length;i++){
                var row=requested[i];string value=Find(rows,row).Current.Value;
                if(value==null || value.Length>160)throw new InvalidOperationException();
                if(value==values[i]){matched.Add(row);unchanged.Add(value);continue;}
                targets.Add(row);initial.Add(value);desired.Add(values[i]);origins.Add(i);
            }
            CheckAll(0,valid);
        }
        readonly Surface surface;
        readonly List<Target> targets=new List<Target>();
        readonly List<string> initial=new List<string>(),desired=new List<string>();
        int position;
        bool spent;
        readonly Stopwatch lifetime=Stopwatch.StartNew();
        internal int Index {get{return position;}}
        internal int Count {get{return targets.Count;}}
        internal Target Current {get{return targets[position];}}
        internal string Value {get{return desired[position];}}
        internal bool Live {get{return !spent && position<Count && lifetime.ElapsedMilliseconds<60000 && (other==null||other.Fresh);}}

        internal FieldList(Surface source,IEnumerable<Target> snapshot,string specification){
            surface=source;birth=Birth(source);
            string[] fields=specification.Split(';','；');
            if(fields.Length<2 || fields.Length>4 || specification.Length>360)throw new ArgumentException();
            foreach(string field in fields){
                int k=field.IndexOf('='),id;
                if(k<1 || !Int32.TryParse(field.Substring(0,k).Trim(),out id))throw new ArgumentException();
                var row=snapshot.Single(t=>t.Id==id && t.Op=="fill");
                string value=field.Substring(k+1);
                if(String.IsNullOrWhiteSpace(value) || value.Length>160 || value.Any(Char.IsControl) ||
                   String.IsNullOrEmpty(row.Key) || targets.Any(t=>t.Key==row.Key))throw new ArgumentException();
                targets.Add(row);desired.Add(value);
            }
            var rows=surface.Read();
            foreach(var target in targets){
                string old=Find(rows,target).Current.Value;
                if(old==null || old.Length>160 || old==desired[initial.Count])throw new InvalidOperationException();
                initial.Add(old);
            }
        }
        internal static ValuePattern Find(List<Target> rows,Target expected){
            if(rows.Count>=48)throw new InvalidOperationException();
            var el=rows.Single(t=>t.Key==expected.Key && t.Label==expected.Label && t.Op=="fill").Node;
            var value=(ValuePattern)el.GetCurrentPattern(ValuePattern.Pattern);
            if(el.Current.IsPassword || !el.Current.IsEnabled || el.Current.IsOffscreen || value.Current.IsReadOnly)
                throw new InvalidOperationException();
            return value;
        }
        void CheckAll(int done,Func<bool> valid){
            if(!valid() || Birth(surface)!=birth)throw new OperationCanceledException();
            if(other!=null)other.Read();
            var rows=surface.Read();
            for(int i=0;i<matched.Count;i++)if(Find(rows,matched[i]).Current.Value!=unchanged[i])throw new InvalidOperationException();
            for(int i=0;i<Count;i++){
                if(Find(rows,targets[i]).Current.Value!=(i<done?desired[i]:initial[i]))throw new InvalidOperationException();
            }
        }
        internal void ApplyOne(int reviewedIndex,Func<bool> valid){
            if(!Live || reviewedIndex!=position)throw new InvalidOperationException();
            spent=true; // A rejected or uncertain write may not be retried from the same review.
            Func<bool> current=()=>valid() && lifetime.ElapsedMilliseconds<60000 && (other==null||other.Fresh);
            CheckAll(position,current);
            var field=Find(surface.Read(),Current);
            surface.Check();
            if(field.Current.Value!=initial[position] || !current())throw new OperationCanceledException();
            field.SetValue(Value);
            CheckAll(position+1,current);
            if(!current())throw new OperationCanceledException();
            position++;spent=false;
        }
    }

    // Visual order is only a selection hint. Reject multiple rows and truncated control lists.
    internal int Locate(string text,List<Target> visible){
        var m=System.Text.RegularExpressions.Regex.Match(text,@"^定位(左边|右边)第([一二三四1234])个(按钮|输入框)$");
        if(!m.Success || visible.Count>=48)throw new InvalidOperationException();
        int rank="一二三四1234".IndexOf(m.Groups[2].Value,StringComparison.Ordinal)%4;
        string kind=m.Groups[3].Value=="按钮"?"press":"fill";
        var current=Read();
        if(current.Count!=visible.Count || current.Where((r,i)=>r.Key!=visible[i].Key || r.Op!=visible[i].Op || r.Label!=visible[i].Label).Any())
            throw new InvalidOperationException();
        Rect bounds;var origin=new ScreenPoint();
        if(!GetClientRect(hwnd,out bounds) || !ClientToScreen(hwnd,ref origin))throw new InvalidOperationException();
        var client=new System.Windows.Rect(origin.x,origin.y,bounds.w,bounds.h);
        var all=current.Where(t=>t.Op==kind).Select(t=>new{row=t,box=t.Node.Current.BoundingRectangle}).ToArray();
        // Window chrome is also reported by UIA. Never count caption buttons as form controls.
        if(all.Any(t=>t.box.IsEmpty || !(t.box.Width>0 && t.box.Height>0)))throw new InvalidOperationException();
        var candidates=all.Where(t=>t.box.Bottom>client.Top && t.box.Top<client.Bottom &&
            t.box.Left<client.Right && t.box.Right>client.Left).OrderBy(t=>t.box.Left).ToArray();
        if(candidates.Length<=rank || candidates.Any(t=>!client.Contains(t.box)) ||
           !(candidates.Max(t=>t.box.Top)<candidates.Min(t=>t.box.Bottom)))throw new InvalidOperationException();
        for(int i=1;i<candidates.Length;i++)if(!(candidates[i-1].box.Right<=candidates[i].box.Left))throw new InvalidOperationException();
        Check();
        return candidates[m.Groups[1].Value=="左边"?rank:candidates.Length-1-rank].row.Id-1;
    }
}
