using System;
using System.Linq;
using System.Diagnostics;
using System.Threading;
using System.Windows.Forms;
using System.Web.Script.Serialization;
sealed partial class Surface {
 public static Surface Own(IntPtr h,int id){int p;GetWindowThreadProcessId(h,out p);if(p!=id||Title(h)!="Pulse Dynamic Lab")throw new Exception("foreign window");return new Surface(h,id,"Pulse Dynamic Lab");}
}
class Dynamic {
 static long Q(){return Stopwatch.GetTimestamp();}
 static void Child(){
  using(var f=new Form{Text="Pulse Dynamic Lab",ShowInTaskbar=false,Width=340,Height=170}){
   var b=new Button{Text="Apply",Width=140,Left=15,Top=20};
   var other=new Button{Text="Other",Width=140,Left=170,Top=20};
   var result=new TextBox{AccessibleName="Receipt",Width=200,Left=15,Top=70,ReadOnly=true};
   f.Controls.AddRange(new Control[]{b,other,result});
   long ready=0,ack=0;int good=0,bad=0;
   b.Click+=(s,e)=>{ack=Q();good++;result.Text="OK";};
   other.Click+=(s,e)=>{bad++;result.Text="WRONG";};
   var timer=new System.Windows.Forms.Timer();timer.Tick+=(s,e)=>{timer.Stop();b.Enabled=true;ready=Q();};
   f.Shown+=(s,e)=>{Console.WriteLine(f.Handle.ToInt64());
    var worker=new Thread(()=>{string line;while((line=Console.ReadLine())!=null){string op=line;
     f.Invoke((Action)(()=>{
      if(op=="reset"){timer.Stop();other.Text="Other";b.Visible=true;b.Enabled=true;ready=ack=good=bad=0;result.Clear();}
      else if(op=="replace"){b.Visible=false;other.Text="Apply";}
      else if(op=="status"){Console.WriteLine(ready+","+ack+","+good+","+bad+","+result.Text);return;}
      else{b.Enabled=false;timer.Interval=int.Parse(op);timer.Start();}
      Console.WriteLine("ok");
     }));
    }f.BeginInvoke((Action)(()=>f.Close()));});worker.IsBackground=true;worker.Start();};
   Application.Run(f);timer.Dispose();
  }
 }
 static string Read(Process p){var t=p.StandardOutput.ReadLineAsync();if(!t.Wait(3000)||t.Result==null)throw new Exception("child timeout");return t.Result;}
 static string Send(Process p,string op){p.StandardInput.WriteLine(op);return Read(p);}
 [STAThread] static void Main(string[] args){
  Console.OutputEncoding=new System.Text.UTF8Encoding(false);Application.EnableVisualStyles();Surface.SetProcessDPIAware();if(args[0]=="child"){Child();return;}
  var info=new ProcessStartInfo(Application.ExecutablePath,"child"){UseShellExecute=false,RedirectStandardInput=true,RedirectStandardOutput=true,CreateNoWindow=true};
  using(var p=Process.Start(info)){try{
   var h=new IntPtr(long.Parse(Read(p)));Thread.Sleep(150);var w=Surface.Own(h,p.Id);var json=new JavaScriptSerializer();var rng=new Random(9123);
   for(int i=0;i<int.Parse(args[0]);i++){int delay=rng.Next(35,145);
    foreach(string kind in new[]{"enable","replace","stop"})foreach(int poll in (rng.Next(2)==0?new[]{20,125}:new[]{125,20})){
     Send(p,"reset");var row=w.Read().Single(t=>t.Label=="Apply"&&t.Op=="press");
     long seen=0,gate=0,returned=0,stop=0;int reads=0;string error="";bool sent=false;
     if(kind=="replace")Send(p,"replace");
     if(kind=="stop")stop=Q();
     if(kind=="enable"){Send(p,delay.ToString());var sw=Stopwatch.StartNew();while(sw.ElapsedMilliseconds<900){
      reads++;if(w.Read().Any(t=>t.Key==row.Key&&t.Label==row.Label)){seen=Q();break;}Thread.Sleep(poll);
     }}
     try{if(kind!="enable"||seen>0){w.Commit(row,"",()=>{gate=Q();return stop==0;});sent=true;returned=Q();}}catch(Exception ex){error=ex.Message;}
     Thread.Sleep(35);string[] state=Send(p,"status").Split(',');
     Console.WriteLine(json.Serialize(new{i,kind,poll,delay,seen,gate,returned,stop,reads,error,sent,ready=long.Parse(state[0]),ack=long.Parse(state[1]),good=int.Parse(state[2]),bad=int.Parse(state[3]),value=state[4],freq=Stopwatch.Frequency}));
    }
   }
  }finally{p.StandardInput.Close();if(!p.WaitForExit(2500))p.Kill();}}
 }
}
