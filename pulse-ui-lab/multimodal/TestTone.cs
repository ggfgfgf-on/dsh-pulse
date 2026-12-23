// Independent renderer for the process-isolation test. No microphone or user files.
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;
using System.Drawing;
[ComImport,Guid("F294ACFC-3146-4483-A7BF-ADDCA7C260E2"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface Render { void Get(uint n,out IntPtr buf);void Release(uint n,uint flags); }
class SourceForm : Form {protected override bool ShowWithoutActivation {get{return true;}}}
class TestTone {
    [DllImport("user32.dll")]static extern bool SetProcessDPIAware();
    static volatile int visual=0;
    static void Window(){
        Application.EnableVisualStyles();
        using(var form=new SourceForm{Text="Pulse Fixture",FormBorderStyle=FormBorderStyle.None,ShowInTaskbar=false,ClientSize=new Size(310,190),
            StartPosition=FormStartPosition.Manual,Location=new Point(24,40)}){
            var b=new Button{Text="Working",AccessibleName="Working",Location=new Point(22,52),Width=110};
            form.Controls.Add(b);
            var timer=new System.Windows.Forms.Timer{Interval=12};int state=-1;
            timer.Tick+=(s,e)=>{
                if(state==visual)return;
                state=visual;
                b.Text=b.AccessibleName=state==1?"Finished":"Working";
                form.BackColor=state==1?Color.White:Color.FromArgb(20,34,57);form.Refresh();
            };
            form.Shown+=(s,e)=>{timer.Start();Console.WriteLine(form.Handle.ToInt64());};
            Application.Run(form);timer.Dispose();
        }
    }
    static volatile int tone=-1;
    [MTAThread]static void Main(){
        SetProcessDPIAware();
        Device dev;((Devices)new DeviceEnumerator()).Default(0,1,out dev);Guid id=typeof(Client).GUID;object service;
        dev.Activate(ref id,23,IntPtr.Zero,out service);var client=(Client)service;var wave=Wave.Pcm();
        client.Initialize(0,0x88000000u,400000,0,ref wave,IntPtr.Zero);
        id=typeof(Render).GUID;client.Service(ref id,out service);var player=(Render)service;
        new Thread(delegate(){string s;while((s=Console.ReadLine())!=null){
            if(s=="light"||s=="dark"){visual=s=="light"?1:0;continue;}
            tone=int.Parse(s);if(tone==-1)break;
        }tone=-1;}){IsBackground=true}.Start();
        uint total;client.Size(out total);var data=new short[total*2];double phase=0;
        client.Start();var clock=Stopwatch.StartNew();
        Console.WriteLine(Process.GetCurrentProcess().StartTime.ToUniversalTime().Ticks);
        var ui=new Thread(Window){IsBackground=true};ui.SetApartmentState(ApartmentState.STA);ui.Start();
        while(clock.ElapsedMilliseconds<80000){
            int hz=tone;if(hz==-1 && clock.ElapsedMilliseconds>1500)break;
            uint padding;client.Padding(out padding);uint n=total-padding;
            if(n>0){
                IntPtr address;player.Get(n,out address);
                for(int i=0;i<n;i++){phase+=2*Math.PI*hz/48000.0;data[i*2]=data[i*2+1]=(short)(hz>0?100*Math.Sin(phase):0);}
                Marshal.Copy(data,0,address,(int)n*2);player.Release(n,0);
            }
            Thread.Sleep(4);
        }
        client.Stop();
    }
}
