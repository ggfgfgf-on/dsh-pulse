using System;
using System.Text;
using System.Linq;
using System.IO;
using System.Diagnostics;
using System.Threading;
using System.Windows.Forms;

// Compiled into a test binary only. No selectors, no user applications, no model and no microphone.
sealed partial class Studio {
    public void AttachFixture(Surface owned) {
        sources.Items.Add(owned); sources.SelectedIndex=0; Bind();
        var end=new System.Windows.Forms.Timer{Interval=3200};
        end.Tick+=(s,e)=>{end.Stop();end.Dispose();Close();};end.Start();
    }
}

class ClockCheck {
    [STAThread] public static void Main(string[] args){
        Console.OutputEncoding=new UTF8Encoding(false);Console.InputEncoding=new UTF8Encoding(false);
        Surface.SetProcessDPIAware();Application.EnableVisualStyles();
        if(args.Length==1 && args[0]=="child"){
            using(var f=new Form{Text="Pulse Fixture",ClientSize=new System.Drawing.Size(400,270),ShowInTaskbar=false}){
                var timeout=new System.Windows.Forms.Timer{Interval=12000};timeout.Tick+=(s,e)=>f.Close();timeout.Start();
                int index=0;var motion=new System.Windows.Forms.Timer{Interval=75};motion.Tick+=(s,e)=>{
                    index++;if(index<12 || index>31)f.BackColor=index%2==0?System.Drawing.Color.White:System.Drawing.Color.DarkBlue;
                };motion.Start();f.Shown+=(s,e)=>Console.WriteLine(f.Handle.ToInt64());Application.Run(f);return;
            }
        }
        var start=new ProcessStartInfo(Application.ExecutablePath,"child"){UseShellExecute=false,RedirectStandardOutput=true,CreateNoWindow=true};
        using(var child=Process.Start(start)){try{
            var line=child.StandardOutput.ReadLineAsync();if(!line.Wait(3000))throw new Exception("fixture startup timeout");
            var target=Surface.ForChild(new IntPtr(long.Parse(line.Result)),child.Id);
            bool unavailable=args.Length==1 && args[0]=="model-fallback";
            PreviewAlarm.SimulateUnsupported=unavailable;
            using(var gui=new Studio(false,true,unavailable || (args.Length==1 && args[0]=="precise"),unavailable)){
                gui.Shown+=(s,e)=>gui.AttachFixture(target); Application.Run(gui);
            }
        }finally{if(!child.HasExited){child.Kill();child.WaitForExit(2000);}}}
    }
}
