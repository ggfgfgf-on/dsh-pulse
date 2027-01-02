using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

sealed partial class Surface {
    // Distinct, locally chosen one-operation lease; never a fallback for a window message.
    [StructLayout(LayoutKind.Explicit,Size=40)] struct SystemStroke {
        [FieldOffset(0)] public uint kind;
        [FieldOffset(8)] public int x;[FieldOffset(12)] public int y;
        [FieldOffset(16)] public int mouseData;[FieldOffset(20)] public uint mouseFlags;
        [FieldOffset(8)] public ushort key;[FieldOffset(12)] public uint keyFlags;
    }
    [DllImport("user32.dll",SetLastError=true)] static extern uint SendInput(uint count,SystemStroke[] input,int size);
    [DllImport("user32.dll")] static extern bool GetCursorPos(out ScreenPoint pt);
    [DllImport("user32.dll")] static extern int GetSystemMetrics(int n);
    static readonly HashSet<string> SystemKeys=new HashSet<string>{
        "Ctrl+A","Ctrl+C","Ctrl+V","Ctrl+X","Ctrl+Z","Ctrl+Y","Ctrl+F","Ctrl+S",
        "Ctrl+P","Ctrl+L","Ctrl+Home","Ctrl+End","Ctrl+ArrowLeft","Ctrl+ArrowRight","Ctrl+Tab","Ctrl+Shift+Tab",
        "Ctrl+Shift+S","Ctrl+Shift+Z","Ctrl+Shift+ArrowLeft","Ctrl+Shift+ArrowRight","Shift+ArrowLeft","Shift+ArrowRight","Shift+ArrowUp","Shift+ArrowDown",
        "Shift+Tab","Shift+Home","Shift+End","Alt+ArrowLeft","Alt+ArrowRight","Ctrl+B","Ctrl+D","Ctrl+E",
        "Ctrl+G","Ctrl+H","Ctrl+I","Ctrl+J","Ctrl+K","Ctrl+M","Ctrl+N","Ctrl+O",
        "Ctrl+Q","Ctrl+R","Ctrl+T","Ctrl+U","Ctrl+W","Ctrl+0","Ctrl+1","Ctrl+2",
        "Ctrl+3","Ctrl+4","Ctrl+5","Ctrl+6","Ctrl+7","Ctrl+8","Ctrl+9","Ctrl+ArrowUp",
        "Ctrl+ArrowDown","Ctrl+PageUp","Ctrl+PageDown","Ctrl+Space","Ctrl+Shift+A","Ctrl+Shift+B","Ctrl+Shift+C","Ctrl+Shift+D",
        "Ctrl+Shift+E","Ctrl+Shift+F","Ctrl+Shift+G","Ctrl+Shift+H","Ctrl+Shift+I","Ctrl+Shift+J","Ctrl+Shift+K","Ctrl+Shift+L",
        "Ctrl+Shift+M","Ctrl+Shift+N","Ctrl+Shift+O","Ctrl+Shift+P","Ctrl+Shift+Q","Ctrl+Shift+R","Ctrl+Shift+T","Ctrl+Shift+U",
        "Ctrl+Shift+V","Ctrl+Shift+W","Ctrl+Shift+X","Ctrl+Shift+Y","Ctrl+Shift+0","Ctrl+Shift+1","Ctrl+Shift+2","Ctrl+Shift+3",
        "Ctrl+Shift+4","Ctrl+Shift+5","Ctrl+Shift+6","Ctrl+Shift+7","Ctrl+Shift+8","Ctrl+Shift+9","Ctrl+Shift+ArrowUp","Ctrl+Shift+ArrowDown",
        "Ctrl+Shift+Home","Ctrl+Shift+End","Ctrl+Shift+PageUp","Ctrl+Shift+PageDown","Ctrl+Shift+Space","Shift+PageUp","Shift+PageDown","Enter",
        "Tab","Backspace","Insert","Delete","Home","End","PageUp","PageDown",
        "Space","ArrowUp","ArrowDown","ArrowLeft","ArrowRight","F1","F2","F3",
        "F4","F5","F6","F7","F8","F9","F10","F11",
        "F12",
    };
    static readonly Dictionary<string,int> WheelTicks=new Dictionary<string,int>{
        {"pointerWheelUp",120},{"pointerWheelDown",-120},{"pointerWheelLeft",-120},{"pointerWheelRight",120}};
    internal static bool SystemAction(string name){
        return name!=null&&(name=="pointerTap"||name=="pointerSecondary"||WheelTicks.ContainsKey(name)||name=="dropToB"||name.StartsWith("key:",StringComparison.Ordinal)&&SystemKeys.Contains(name.Substring(4)));
    }
    internal static string SystemCaption(string name){
        if(!SystemAction(name))throw new ArgumentException("未开放此系统手势。");
        if(name=="pointerTap")return "系统鼠标 · 移动并单击一次";
        if(name=="pointerSecondary")return "系统鼠标 · 移动并右击一次";
        if(WheelTicks.ContainsKey(name))return "系统鼠标 · 移动并向"+(name.EndsWith("Left")?"左":name.EndsWith("Right")?"右":name.EndsWith("Up")?"上":"下")+"滚动一格";
        if(name=="dropToB")return "系统鼠标 · 从 A 拖放到 B 一次";
        return "系统组合键 · "+name.Substring(4);
    }
    static SystemStroke KeyStroke(int key,bool up){
        return new SystemStroke{kind=1,key=(ushort)key,keyFlags=(up?2u:0u)|(key>=33&&key<=40||key==45||key==46?1u:0u)};
    }
    static bool SendStrokes(params SystemStroke[] input){return SendInput((uint)input.Length,input,40)==(uint)input.Length;}
    static void Guard(bool ok){if(!ok)throw new SignalIssue("input-owner","窗口、焦点、标记或系统输入已变化，停止本次动作。");}
    internal Point ScreenTarget(CanvasPixels pixels,Rectangle box,out IntPtr hit){
        Check();Tie();var layout=MeasureLook();Guard(layout.Fits(pixels));
        Point point=pixels.ClientPoint(box.Left+box.Width/2,box.Top+box.Height/2);
        point.Offset(layout.X,layout.Y);hit=IntPtr.Zero;
        foreach(int y in new[]{1,2,3})foreach(int x in new[]{1,2,3}){
            var p=pixels.ClientPoint(box.Left+x*box.Width/4,box.Top+y*box.Height/4);
            IntPtr h=WindowFromPoint(new ScreenPoint{x=p.X+layout.X,y=p.Y+layout.Y});int owner;
            Guard(h!=IntPtr.Zero&&GetWindowThreadProcessId(h,out owner)!=0&&owner==pid&&RootOf(h,2)==hwnd&&
                IsWindowVisible(h)&&IsWindowEnabled(h)&&(hit==IntPtr.Zero||hit==h));hit=h;
        }
        return point;
    }
    static bool CursorNear(Point p){
        ScreenPoint at;return GetCursorPos(out at)&&Math.Abs(at.x-p.X)<=1&&Math.Abs(at.y-p.Y)<=1;
    }
    static SystemStroke MoveTo(Point p){
        int x=p.X-GetSystemMetrics(76),y=p.Y-GetSystemMetrics(77),w=GetSystemMetrics(78),h=GetSystemMetrics(79);
        Guard(w>0&&h>0&&x>=0&&x<w&&y>=0&&y<h&&w<=65535&&h<=65535);
        return new SystemStroke{mouseFlags=0xc001,x=(int)((x+.5)*65536/w),y=(int)((y+.5)*65536/h)};
    }
    static bool ForeignButton(){
        foreach(int key in new[]{2,4,5,6,16,17,18,91,92})if(GetAsyncKeyState(key)<0)return true;
        return false;
    }
    static bool OwnerAt(Point p,Surface a,Surface b){
        var hit=WindowFromPoint(new ScreenPoint{x=p.X,y=p.Y});
        if(hit==IntPtr.Zero)return false;var top=RootOf(hit,2);
        return top==a.hwnd||b!=null&&top==b.hwnd;
    }
    internal void SystemGesture(string name,CanvasPixels seed,CanvasPatch mark,Rectangle box,IntPtr owner,
        Surface other,CanvasPixels endSeed,CanvasPatch endMark,Rectangle endBox,IntPtr endOwner,Func<bool> live,Action start){
        Guard(SystemAction(name)&&IntPtr.Size==8&&!PhysicalInput()&&live()&&ActiveCanvas&&seed.Age<480);
        var prior=SetThreadDpiAwarenessContext(new IntPtr(-3));Guard(prior!=IntPtr.Zero);
        try{
            IntPtr hit;var source=ScreenTarget(seed,box,out hit);Guard(hit==owner);
            if(name.StartsWith("key:")){
                var codes=new List<int>();
                foreach(string part in name.Substring(4).Split('+')){
                    int key=part=="Ctrl"?17:part=="Shift"?16:part=="Alt"?18:part=="Tab"?9:part=="Backspace"?8:
                        part=="Enter"?13:part=="Insert"?45:part=="Delete"?46:part.Length==1?(int)part[0]:
                        part.StartsWith("F",StringComparison.Ordinal)?111+Int32.Parse(part.Substring(1)):LocalKeys[part];
                    Guard(GetAsyncKeyState(key)>=0);codes.Add(key);
                }
                var sequence=codes.Select(k=>KeyStroke(k,false)).Concat(codes.AsEnumerable().Reverse().Select(k=>KeyStroke(k,true))).ToArray();
                int pidNow;var thread=GetWindowThreadProcessId(owner,out pidNow);
                Guard(pidNow==pid&&thread!=0&&HasChoiceFocus("Home",owner)&&SameInput(owner,thread,"Home",false)&&live());
                start();uint sent=SendInput((uint)sequence.Length,sequence,40);
                if(sent!=sequence.Length){
                    int pressed=sent<=codes.Count?(int)sent:sequence.Length-(int)sent;
                    if(pressed>0&&!SendStrokes(codes.Take(pressed).Reverse().Select(k=>KeyStroke(k,true)).ToArray()))
                        throw new SignalIssue("drive-release","未能确认组合键已释放。");
                    throw new SignalIssue("input-owner","系统未确认完整的按键序列，请检查原窗口。");
                }
                return;
            }
            bool transfer=name=="dropToB";var end=source;
            if(transfer){
                Guard(other!=null&&endMark!=null&&endSeed!=null&&endSeed.Age<480);
                end=other.ScreenTarget(endSeed,endBox,out hit);Guard(hit==endOwner&&source!=end);
            }
            int distance=Math.Max(Math.Abs(end.X-source.X),Math.Abs(end.Y-source.Y));
            int steps=transfer?Math.Max(8,Math.Min(80,(distance+11)/12)):1;var path=new Point[steps+1];
            for(int i=0;i<=steps;i++){
                path[i]=new Point(source.X+(end.X-source.X)*i/steps,source.Y+(end.Y-source.Y)*i/steps);
                Guard(OwnerAt(path[i],this,other));
            }
            Guard(live()&&ActiveCanvas&&!PhysicalInput()&&!ForeignButton()&&GetSystemMetrics(23)==0&&OwnerAt(source,this,null));
            start();Guard(SendStrokes(MoveTo(source)));
            Guard(PulseReady.Until(live,()=>CursorNear(source)&&OwnerAt(source,this,null),45));
            var current=CanvasRead();Rectangle actual;
            Guard(current.SameSize(seed)&&mark.Find(current,live,out actual)=="candidate"&&actual==box&&
                ScreenTarget(current,box,out hit)==source&&hit==owner&&current.Age<=220);
            if(transfer){
                var target=other.CanvasRead();
                Guard(target.SameSize(endSeed)&&endMark.Find(target,live,out actual)=="candidate"&&actual==endBox&&
                    other.ScreenTarget(target,endBox,out hit)==end&&hit==endOwner&&target.Age<=220);
            }
            Guard(current.Age<=420&&live()&&ActiveCanvas&&!ForeignButton()&&!PhysicalInput()&&CursorNear(source)&&OwnerAt(source,this,null));
            int tick;
            if(WheelTicks.TryGetValue(name,out tick)){
                bool horizontal=name.EndsWith("Left")||name.EndsWith("Right");
                Guard(live()&&ActiveCanvas&&OwnerAt(source,this,null)&&CursorNear(source)&&!PhysicalInput());
                Guard(SendStrokes(new SystemStroke{mouseFlags=horizontal?0x1000u:0x0800u,mouseData=tick}));return;
            }
            bool right=name=="pointerSecondary";
            bool down=false,landed=false;var clock=Stopwatch.StartNew();
            try{
                down=SendStrokes(new SystemStroke{mouseFlags=right?8u:2u});Guard(down);
                if(transfer)for(int i=1;i<=steps;i++){
                    Thread.Sleep(12);
                    Guard(clock.ElapsedMilliseconds<1300&&live()&&ActiveCanvas&&!ForeignButton()&&GetAsyncKeyState(1)<0&&CursorNear(path[i-1])&&OwnerAt(path[i],this,other));
                    if(i==1||i%5==0||i==steps){
                        Guard(ScreenTarget(seed,box,out hit)==source&&hit==owner&&other.ScreenTarget(endSeed,endBox,out hit)==end&&hit==endOwner);
                    }
                    Guard(live()&&SendStrokes(MoveTo(path[i])));
                }
                if(transfer){Thread.Sleep(22);Guard(live()&&CursorNear(end)&&OwnerAt(end,other,null)&&!ForeignButton()&&
                    other.ScreenTarget(endSeed,endBox,out hit)==end&&hit==endOwner&&ActiveCanvas);}
                landed=true;
            }finally{
                if(down){
                    if(!landed&&transfer&&ActiveCanvas){
                        IntPtr ignored;CanvasMessage(owner,0x1f,IntPtr.Zero,IntPtr.Zero,0x22,80,out ignored);
                    }
                    if(!SendStrokes(new SystemStroke{mouseFlags=right?16u:4u}))throw new SignalIssue("drive-release","系统鼠标释放未确认。");
                }
            }
        }finally{SetThreadDpiAwarenessContext(prior);}
    }
}
