# Windows desktop bridge, adapted from dsh-mdl-screen. The single request arrives on stdin.
$ErrorActionPreference = "Stop"
$encoded=[Console]::ReadLine()
if (!$encoded -or $encoded.Length -gt 65536) {throw "Invalid request"}
$req=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($encoded)) | ConvertFrom-Json
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @'
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
public static class DTA {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [StructLayout(LayoutKind.Sequential)] public struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)] public struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)] public struct HARDWAREINPUT { public uint uMsg; public ushort wParamL; public ushort wParamH; }
  [StructLayout(LayoutKind.Explicit)] public struct InputUnion { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; [FieldOffset(0)] public HARDWAREINPUT hi; }
  [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public InputUnion U; }
  [DllImport("user32.dll", SetLastError=true)] public static extern uint SendInput(uint n, INPUT[] inputs, int size);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr context);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern int GetSystemMetrics(int metric);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h,out RECT r);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h,IntPtr dc,uint flags);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x,int y);
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT p);
  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h,uint flags);
  [DllImport("user32.dll")] public static extern IntPtr MonitorFromPoint(POINT p,uint how);
  [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int key);
  public struct RECT {public int Left,Top,Right,Bottom;}
  public struct POINT {public int X,Y;}
  public static void Activate(IntPtr h){
    if(h==IntPtr.Zero||IsIconic(h)||!IsWindowVisible(h))throw new InvalidOperationException("Window unavailable");
    if(GetForegroundWindow()!=h){
      SetForegroundWindow(h);var elapsed=System.Diagnostics.Stopwatch.StartNew();
      while(GetForegroundWindow()!=h && elapsed.ElapsedMilliseconds<100){
        if(!IsWindowVisible(h)||IsIconic(h)||GetAsyncKeyState(27)<0)throw new InvalidOperationException("Focus changed");
        System.Threading.Thread.Sleep(4);
      }
    }
    Focus(h);
  }
  static void Focus(IntPtr h){
    if(h==IntPtr.Zero||GetForegroundWindow()!=h||GetAsyncKeyState(27)<0)throw new InvalidOperationException("Focus changed");
  }
  static INPUT Key(int vk,bool up){
    INPUT i=new INPUT();i.type=1;i.U.ki.wVk=(ushort)vk;
    i.U.ki.dwFlags=(up?2u:0u)|(vk==91||vk>=33&&vk<=40||vk==45||vk==46?1u:0u);return i;
  }
  static void Deliver(INPUT[] events){
    int size=Marshal.SizeOf(typeof(INPUT));int n=(int)SendInput((uint)events.Length,events,size);
    if(n==events.Length)return;
    // A partial SendInput must not leave a modifier or a mouse button down.
    var held=new System.Collections.Generic.Stack<INPUT>();
    for(int k=0;k<n;k++){
      INPUT i=events[k];
      if(i.type==1&&(i.U.ki.dwFlags&2)==0){i.U.ki.dwFlags|=2;held.Push(i);}
      else if(i.type==0&&(i.U.mi.dwFlags==2||i.U.mi.dwFlags==8)){i.U.mi.dwFlags<<=1;held.Push(i);}
      else if(held.Count>0)held.Pop();
    }
    if(held.Count>0)SendInput((uint)held.Count,held.ToArray(),size);
    throw new InvalidOperationException("Partial input");
  }
  public static void Chord(IntPtr h,int[] keys){
    if(keys.Length==0||keys.Length>5)throw new ArgumentException();
    var events=new INPUT[keys.Length*2];
    for(int k=0;k<keys.Length;k++){
      if(keys[k]<1||keys[k]>254||GetAsyncKeyState(keys[k])<0)throw new InvalidOperationException("Key unavailable");
      events[k]=Key(keys[k],false);events[events.Length-1-k]=Key(keys[k],true);
    }
    Focus(h);Deliver(events);
  }
  public static void TypeText(IntPtr h,string text){
    int start=0;while(start<text.Length){
      int end=Math.Min(text.Length,start+32);if(Char.IsHighSurrogate(text[end-1]))end--;
      if(start==end)throw new ArgumentException();var events=new INPUT[2*(end-start)];
      for(int k=start;k<end;k++){
        int j=2*(k-start);events[j].type=1;events[j].U.ki.wScan=(ushort)text[k];events[j].U.ki.dwFlags=4;
        events[j+1]=events[j];events[j+1].U.ki.dwFlags=6;
      }
      Focus(h);Deliver(events);start=end;
    }
  }
  public static void Mouse(IntPtr h,int x,int y,string click,int delta){
    POINT pt=new POINT{X=x,Y=y};
    if(MonitorFromPoint(pt,0)==IntPtr.Zero||GetAsyncKeyState(27)<0||!SetCursorPos(x,y))throw new InvalidOperationException("Invalid point");
    if(h!=IntPtr.Zero && GetAncestor(WindowFromPoint(pt),2)!=h)throw new InvalidOperationException("Target covered");
    if(click=="left"||click=="right"){
      INPUT[] pair=new INPUT[2];pair[0].U.mi.dwFlags=click=="left"?2u:8u;pair[1].U.mi.dwFlags=pair[0].U.mi.dwFlags<<1;Deliver(pair);
    }
    if(delta!=0){var scroll=new INPUT();scroll.U.mi.dwFlags=0x800;scroll.U.mi.mouseData=unchecked((uint)delta);Deliver(new[]{scroll});}
  }
}
'@
try { $null=[DTA]::SetProcessDpiAwarenessContext([IntPtr](-4)) } catch { $null=[DTA]::SetProcessDPIAware() }
$left=[DTA]::GetSystemMetrics(76); $top=[DTA]::GetSystemMetrics(77)
$width=[DTA]::GetSystemMetrics(78); $height=[DTA]::GetSystemMetrics(79)
$handle=[IntPtr]::Zero
if ($req.window) {
  $hits=@(Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle.IndexOf($req.window,[StringComparison]::OrdinalIgnoreCase) -ge 0 })
  if ($hits.Count -ne 1) { throw "Expected a unique window title" }
  $handle=$hits[0].MainWindowHandle
  if ($req.action -ne "desktop_screen") { [DTA]::Activate($handle) }
  $rect=New-Object DTA+RECT
  if ([DTA]::IsIconic($handle) -or ![DTA]::IsWindowVisible($handle) -or ![DTA]::GetWindowRect($handle,[ref]$rect)) {throw "Window unavailable"}
  $left=$rect.Left; $top=$rect.Top; $width=$rect.Right-$left; $height=$rect.Bottom-$top
}
if($width -lt 1 -or $height -lt 1 -or [long]$width*$height -gt 134217728){throw "Invalid desktop size"}
switch ($req.action) {
  "desktop_status" { [Console]::WriteLine("${width}x${height} (${left},${top})"); exit 0 }
  "desktop_screen" {
    $image=New-Object System.Drawing.Bitmap($width,$height)
    try {
      $g=[Drawing.Graphics]::FromImage($image)
      try {
        if ($handle -ne [IntPtr]::Zero) {
          $dc=$g.GetHdc()
          try {if(![DTA]::PrintWindow($handle,$dc,2)){throw "PrintWindow failed"}}finally{$g.ReleaseHdc($dc)}
        } else { $g.CopyFromScreen($left,$top,0,0,$image.Size) }
      } finally { $g.Dispose() }
      $image.Save($req.output,[Drawing.Imaging.ImageFormat]::Png)
    } finally { $image.Dispose() }
    [Console]::WriteLine("saved");exit 0
  }
  "desktop_mouse" {
    if($req.x -lt 0 -or $req.x -ge $width -or $req.y -lt 0 -or $req.y -ge $height){throw "Outside screenshot"}
    [DTA]::Mouse($handle,($left+$req.x),($top+$req.y),$req.click,$req.scroll)
  }
  "desktop_key" {
    if ($handle -eq [IntPtr]::Zero) { $handle=[DTA]::GetForegroundWindow() }
    foreach ($chord in $req.chords){ [DTA]::Chord($handle,[int[]]$chord) }
  }
  "desktop_type" {
    if ($handle -eq [IntPtr]::Zero) { $handle=[DTA]::GetForegroundWindow() }
    [DTA]::TypeText($handle,$req.text)
  }
  default { throw "Unknown screen request" }
}
[Console]::WriteLine("sent")
