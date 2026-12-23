using System;
using System.Diagnostics;
using System.Text;
using System.Windows.Forms;
using System.Threading;

// Test build only. Bind to the exact renderer created by the parent test.
sealed partial class Studio {
    public void AttachSoundFixture(Surface owned){
        sources.Items.Add(owned);sources.SelectedIndex=0;Bind();
    }
}
class Probe {
    [STAThread] public static void Main(string[] args){
        Console.InputEncoding=new UTF8Encoding(false);Console.OutputEncoding=new UTF8Encoding(false);
        Surface.SetProcessDPIAware();Application.EnableVisualStyles();
        int pid=int.Parse(args[0]);
        using(var actor=Process.GetProcessById(pid)){
            if(actor.ProcessName!="TestTone"||actor.StartTime.ToUniversalTime().Ticks.ToString()!=args[1])throw new Exception("fixture");
            var target=Surface.ForChild(new IntPtr(long.Parse(args[2])),pid);
            using(var gui=new Studio(true,true)){
                gui.Shown+=(s,e)=>gui.AttachSoundFixture(target);Application.Run(gui);
            }
        }
    }
}
