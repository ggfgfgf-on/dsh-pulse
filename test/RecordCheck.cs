using System;
using System.Linq;
using System.Text;
using System.Diagnostics;
using System.Threading;
using System.Threading.Tasks;
using System.Collections.Generic;
using System.Windows.Automation;
using W = System.Windows;
using C = System.Windows.Controls;
using Forms = System.Windows.Forms;

// Only compiled for --record-check. The fixture has no external target selector.
class RecordCheck {
    static void Child(){
        var app=new W.Application();
        var panel=new C.WrapPanel();
        var f=new W.Window {Title="Pulse Fixture",Content=panel,Width=560,Height=270,
            ShowInTaskbar=false,ShowActivated=false,Left=10,Top=10};
        int inputs=0;
        f.PreviewKeyDown+=(s,e)=>inputs++; f.PreviewMouseDown+=(s,e)=>inputs++;
        f.PreviewMouseWheel+=(s,e)=>inputs++; f.PreviewTextInput+=(s,e)=>inputs++;
        Func<string,C.Button> add=key=>{
            var x=new C.Button{Content="Private label",Width=58,Height=24};
            AutomationProperties.SetAutomationId(x,"sameId");
            AutomationProperties.SetHelpText(x,key);
            x.Click+=(s,e)=>inputs++;panel.Children.Add(x);return x;
        };
        C.Button a=null, b=null;
        const string A="dsh.record:private-A", B="dsh.record:private-B";
        Action<string> change=op=>{
            switch(op){
                case "reset":
                    panel.Children.Clear();a=add(A);b=add(B);
                    AutomationProperties.SetHelpText(f,"dsh.records:v1:1:2");break;
                case "header": AutomationProperties.SetHelpText(f,"");break;
                case "missing": AutomationProperties.SetHelpText(b,"");break;
                case "oversized": AutomationProperties.SetHelpText(f,"dsh.records:v1:1:49");break;
                case "countMismatch": AutomationProperties.SetHelpText(f,"dsh.records:v1:1:3");break;
                case "invalid": AutomationProperties.SetHelpText(a,"dsh.record:bad key");break;
                case "duplicate": AutomationProperties.SetHelpText(b,A);break;
                case "reuse": AutomationProperties.SetHelpText(a,"dsh.record:private-C");break;
                case "version": AutomationProperties.SetHelpText(f,"dsh.records:v1:2:2");break;
                case "replace": panel.Children.Remove(a);a=add(A);break;
                case "reorder": panel.Children.Remove(b);panel.Children.Insert(0,b);break;
                case "truncated": for(int i=0;i<49;i++)add("");break;
                case "parent":
                    panel.Children.Clear();
                    var group=new C.GroupBox{Header="Row"};
                    AutomationProperties.SetHelpText(group,A);
                    var stack=new C.StackPanel();group.Content=stack;panel.Children.Add(group);
                    var edit=new C.TextBox{Width=130,Text="unchanged"};
                    AutomationProperties.SetName(edit,"Private editor");edit.TextChanged+=(s,e)=>inputs++;
                    stack.Children.Add(edit);stack.Children.Add(new C.Button{Content="Other action"});break;
                case "count": break;
                default: throw new ArgumentException("unknown fixture command");
            }
            f.UpdateLayout();
        };
        f.Loaded+=(s,e)=>{
            change("reset");
            Console.WriteLine(new System.Windows.Interop.WindowInteropHelper(f).Handle.ToInt64());
            new Thread(()=>{
                string command;
                while((command=Console.ReadLine())!=null){
                    f.Dispatcher.Invoke(new Action(()=>change(command)));
                    Console.WriteLine(inputs);
                }
                f.Dispatcher.BeginInvoke(new Action(f.Close));
            }){IsBackground=true}.Start();
        };
        app.Run(f);
    }

    static string Receive(Process child){
        var line=child.StandardOutput.ReadLineAsync();
        if(!line.Wait(4000) || line.Result==null)throw new Exception("fixture handshake");
        return line.Result;
    }

    [STAThread] public static int Main(string[] args){
        Console.OutputEncoding=new UTF8Encoding(false);Console.InputEncoding=new UTF8Encoding(false);
        try{
            if(args.Length==1 && args[0]=="fixture"){Child();return 0;}
            var start=new ProcessStartInfo(Forms.Application.ExecutablePath,"fixture"){
                UseShellExecute=false,RedirectStandardInput=true,RedirectStandardOutput=true,CreateNoWindow=true};
            using(var child=Process.Start(start)){
                try{
                    var w=Surface.ForChild(new IntPtr(long.Parse(Receive(child))),child.Id);
                    Action<string> step=op=>{
                        child.StandardInput.WriteLine(op);
                        if(Receive(child)!="0")throw new Exception("unexpected application input");
                    };
                    using(var gui=new Studio(true)){
                        gui.ShowInTaskbar=false;gui.Opacity=0;
                        gui.Shown+=(s,e)=>gui.RunRecordChecks(w,step);
                        Forms.Application.Run(gui);
                        if(!gui.Passed)return 1;
                    }
                }finally{
                    child.StandardInput.Close();
                    if(!child.WaitForExit(3000)){child.Kill();child.WaitForExit();}
                }
                return child.ExitCode;
            }
        }catch(Exception ex){Console.Error.WriteLine(ex);return 1;}
    }
}

sealed partial class Studio {
    public bool Passed;
    void Require(bool test,string what){
        if(!test)throw new Exception(what+": "+stage+" / "+info.Text);
        if(identityPreview.Checked && (pending!=null || commit.Enabled || share.Enabled || share.Checked))
            throw new Exception("read-only mode exposed approval or attachments");
    }
    async Task Settled(string expected){
        var watch=Stopwatch.StartNew();
        while((reading || stage!=expected) && watch.ElapsedMilliseconds<3000){
            if(!reading && stage=="identity-blocked")break;
            await Task.Delay(10);
        }
        Require(!reading && stage==expected,"expected "+expected);
    }
    async Task Pick(){
        Read(false);await Settled("identity-ready");
        Require(items.Items.Count==2 && items.SelectedIndex<0,"manual selection required");
        items.SelectedIndex=0;
        Require(stage=="identity-selected" && request.Text=="","selection not acknowledged");
    }
    public async void RunRecordChecks(Surface w,Action<string> step){
        try{
            tick.Stop();sources.Items.Add(w);sources.SelectedIndex=0;Bind();
            Require(!identityPreview.Checked && identityPreview.Visible,"default mode");
            last=new System.Drawing.Bitmap(100,100);
            cloud.Checked=true;share.Checked=true;
            pending=new Surface.Target();commit.Enabled=true;
            identityPreview.Checked=true;
            Require(!mic.Checked && !cloud.Checked && pending==null,"old pending or cloud state survived");
            Submit("点击");Require(stage=="identity-blocked","no implicit control");
            var blocked=new List<string>();
            var reasons=new Dictionary<string,string>{
                {"header","未提供记录版本"},{"missing","数量不符"},{"invalid","格式无效"},
                {"duplicate","相同业务编号"},{"truncated","候选列表可能被截断"},
                {"oversized","候选过多"},{"countMismatch","数量不符"},
                {"reuse","其他记录"},{"version","版本变化"},{"replace","已更换"},
                {"expired","证据过期"},{"unsafe","模型无法确认"}
            };
            foreach(string fault in new[]{"header","missing","invalid","duplicate","truncated","oversized","countMismatch"}){
                step("reset");step(fault);Read(false);await Settled("identity-blocked");
                Require(items.Items.Count==0 && info.Text.Contains(reasons[fault]),fault);blocked.Add(fault);
            }
            step("reset");step("parent");await Pick();
            Require(items.Items.Cast<Surface.Record>().Any(r=>r.Control.Op=="fill"),"parent-scoped edit");
            foreach(string text in new[]{"点击","填写 示例","向下滚动","连续上翻","滚动到 65%"}){
                Submit(text);await Settled("identity-preview");
            }
            step("reset");await Pick();
            ((Surface.Record)items.SelectedItem).Captured-=21*Stopwatch.Frequency;
            Submit("核对");await Settled("identity-blocked");
            Require(info.Text.Contains(reasons["expired"]),"expired");blocked.Add("expired");
            step("reset");await Pick();step("reorder");Submit("核对");await Settled("identity-preview");
            items.SelectedIndex=1;Require(stage=="identity-selected" && request.Text=="" && deadline==0,"old result survived selection");
            Submit("核对");await Settled("identity-preview");
            deadline=time.ElapsedMilliseconds-1;nextGrab=long.MaxValue;Step();
            Require(stage=="identity-blocked" && request.Text=="" && items.Items.Count==0,"preview expiry");
            cloud.Checked=true;
            foreach(string fault in new[]{"stable","reuse","version","replace","duplicate","truncated",
                                         "missing","expired","unsafe","stop","reselect","exit"}){
                step("reset");await Pick();Submit("核对所选记录");await Settled("planning");
                int issued=id;
                if(fault=="stop")Stop();
                else if(fault=="reselect")items.SelectedIndex=1;
                else if(fault=="exit")identityPreview.Checked=false;
                else if(fault=="expired")recordRequest.Captured-=21*Stopwatch.Frequency;
                else if(fault!="stable" && fault!="unsafe")step(fault);
                Send(new{kind="release",id=issued,unsafeReply=fault=="unsafe"});
                if(fault=="stop" || fault=="reselect" || fault=="exit"){
                    Accept(new Dictionary<string,object>{{"kind","identity-review"},{"id",issued},{"reference","R"+issued}});
                    string expected=fault=="stop"?"stopped":fault=="reselect"?"identity-selected":"idle";
                    Require(stage==expected && !waiting && request.Text=="","late reply");
                }else{
                    await Settled(fault=="stable"?"identity-preview":"identity-blocked");
                    if(fault!="stable"){
                        Require(info.Text.Contains(reasons[fault]) && items.Items.Count==0,"reply-"+fault);
                        blocked.Add("reply-"+fault);
                    }
                }
            }
            step("count");
            identityPreview.Checked=false;
            Require(items.Items.Count==0 && pending==null && !commit.Enabled && !cloud.Checked && !mic.Checked,
                    "stale approval or data sharing after exit");
            Send(new{kind="record-check",blocked=blocked.ToArray()});Passed=true;
        }catch(Exception e){Console.Error.WriteLine(e);}
        finally{Close();}
    }
}
