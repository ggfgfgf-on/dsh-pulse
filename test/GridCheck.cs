using System;
using System.Linq;
using System.Collections.ObjectModel;
using System.Diagnostics;
using System.Threading;
using System.Threading.Tasks;
using System.Text;
using System.Web.Script.Serialization;
using W = System.Windows;
using C = System.Windows.Controls;
using Forms = System.Windows.Forms;

// Test-only WPF application. No custom automation peers, HelpText or business metadata.
class GridCheck {
    public sealed class Entry {
        public string Number {get;set;}
        public string Project {get;set;}
        public string Note {get;set;}
    }
    static readonly JavaScriptSerializer Json = new JavaScriptSerializer();
    static C.DataGrid Table(ObservableCollection<Entry> entries){
        var table=new C.DataGrid {AutoGenerateColumns=false, IsReadOnly=true, CanUserAddRows=false,
            EnableRowVirtualization=true, EnableColumnVirtualization=false, RowHeight=30,
            HeadersVisibility=C.DataGridHeadersVisibility.Column, ItemsSource=entries, Height=188};
        foreach(var name in new[]{"Note","Number","Project"}){
            table.Columns.Add(new C.DataGridTextColumn {Header=name, Width=new C.DataGridLength(132),
                Binding=new System.Windows.Data.Binding(name)});
        }
        // Disable deferred offscreen prefetch so the oracle can also compare realized row sets.
        C.VirtualizingPanel.SetCacheLength(table,new C.VirtualizationCacheLength(0));
        return table;
    }

    static void Child(){
        var entries=new ObservableCollection<Entry>();
        var panel=new C.StackPanel();
        var caption=new C.TextBlock{Text="Project list"};
        panel.Children.Add(caption);
        C.DataGrid table=null;
        int inputs=0, moves=0, tableInstance=0;
        double offset=0, horizontal=0;
        Action rebuild=()=>{
            if(table!=null)panel.Children.Remove(table);
            table=Table(entries);panel.Children.Add(table);tableInstance++;
            table.BeginningEdit+=(s,e)=>inputs++;
            table.SelectionChanged+=(s,e)=>inputs++;
            table.AddHandler(C.ScrollViewer.ScrollChangedEvent,new C.ScrollChangedEventHandler((s,e)=>{
                if(e.VerticalChange!=0 || e.HorizontalChange!=0)moves++;
                offset=e.VerticalOffset;horizontal=e.HorizontalOffset;
            }));
        };
        rebuild();
        var window=new W.Window{Title="Pulse Fixture",ShowInTaskbar=false,ShowActivated=false,
            Width=485,Height=275,Left=15,Top=15,Content=panel};
        window.PreviewKeyDown+=(s,e)=>inputs++;window.PreviewMouseDown+=(s,e)=>inputs++;
        window.PreviewTextInput+=(s,e)=>inputs++;window.PreviewMouseWheel+=(s,e)=>inputs++;
        Action reset=()=>{
            while(panel.Children.Count>2)panel.Children.RemoveAt(2);
            entries.Clear();caption.Text="Project list";
            table.Columns[0].Width=new C.DataGridLength(132);
            table.Columns[0].Header="Note";table.Columns[1].Header="Number";table.Columns[2].Header="Project";
            entries.Add(new Entry{Number="P-10",Project="Maple",Note="P-20"});
            entries.Add(new Entry{Number="P-20",Project="Cedar",Note="P-10"});
            entries.Add(new Entry{Number="P-30",Project="Maple",Note="P-20"});
        };
        Action<string> change=op=>{
            switch(op){
            case "base": reset();break;
            case "duplicate": entries[2].Number="P-20";break;
            case "blank": entries[1].Number="";break;
            case "swap": entries[1].Project="Maple";entries[0].Project="Cedar";break;
            case "change": entries[1].Number="P-21";break;
            case "reverse": entries.Move(1,0);break;
            case "headers": table.Columns[0].Header="Number";break;
            case "unknown": table.Columns[1].Header="Other";break;
            case "page": entries.RemoveAt(2);caption.Text="Page 1 of 2";break;
            case "scroll": for(int i=0;i<9;i++)entries.Add(new Entry{Number=i==8?"P-20":"Q-"+i,Project="Birch"});break;
            case "page-plain": entries.RemoveAt(2);break;
            case "sideways": table.Columns[0].Width=new C.DataGridLength(700);break;
            case "two": panel.Children.Add(Table(entries));break;
            case "newgrid": rebuild();break;
            case "check": break;
            default: throw new ArgumentException("unknown scenario");
            }
            if(op!="check")table.Items.Refresh();
            window.UpdateLayout();
            var rows=table.Items.Cast<Entry>().ToArray();
            Console.WriteLine(Json.Serialize(new {kind="app",op,inputs,moves,offset,horizontal,tableInstance,
                selected=table.SelectedIndex,caption=caption.Text,rows,tables=panel.Children.Count-1,
                firstWidth=table.Columns[0].ActualWidth,viewport=table.ActualWidth,
                headers=table.Columns.Select(c=>c.Header.ToString()).ToArray(),
                realized=Enumerable.Range(0,rows.Length).Where(i=>table.ItemContainerGenerator.ContainerFromIndex(i)!=null).ToArray()}));
        };
        reset();
        window.ContentRendered+=(s,e)=>{
            Console.WriteLine(new System.Windows.Interop.WindowInteropHelper(window).Handle.ToInt64());
            new Thread(()=>{
                string line;
                while((line=Console.ReadLine())!=null)window.Dispatcher.Invoke(new Action(()=>change(line)));
                window.Dispatcher.BeginInvoke(new Action(window.Close));
            }){IsBackground=true}.Start();
        };
        new W.Application().Run(window);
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
                    var hwnd=new IntPtr(long.Parse(Receive(child)));
                    var source=Surface.ForChild(hwnd,child.Id);
                    Action<string> step=op=>{child.StandardInput.WriteLine(op);Console.WriteLine(Receive(child));};
                    using(var gui=new Studio(true)){
                        gui.ShowInTaskbar=false;gui.Opacity=0;
                        gui.Shown+=(s,e)=>gui.RunGridChecks(source,step);
                        Forms.Application.Run(gui);
                        if(!gui.GridPassed)return 1;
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

// All test traffic below is local and synthetic. App lines pass through unchanged;
// they are not available to the observer or the mock planner as decision inputs.
sealed partial class Studio {
    public bool GridPassed;
    async Task WaitGrid(bool reply){
        var watch=Stopwatch.StartNew();
        while(reading || (reply && waiting)){
            if(watch.ElapsedMilliseconds>5000)throw new TimeoutException("panel response");
            await Task.Delay(8);
        }
    }

    void Evidence(string point){
        var choices=items.Items.Cast<Surface.Record>().Select(x=>new {key=x.Key,value=x.Control.Label}).ToArray();
        Send(new {kind="observation",point,stage,choices,selected=items.SelectedIndex,
            preview=request.Text,reason=info.Text,approval=commit.Enabled || pending!=null,sharing=share.Enabled || share.Checked});
    }

    public async void RunGridChecks(Surface source,Action<string> change){
        try{
            tick.Stop();sources.Items.Add(source);sources.SelectedIndex=0;Bind();
            identityPreview.Checked=true;cloud.Checked=true;
            const string command="读表 Number Project 3";
            Action<string,string,string> start=(name,op,query)=>{
                Send(new {kind="trial",name,query});
                change("base");if(op!="base")change(op);
            };
            foreach(string op in new[]{"no-total","same-column","wrong-total","oversize","duplicate","blank",
                                      "headers","unknown","page","page-plain","scroll","sideways","two"}){
                string query=command, scenario=op;
                switch(op){
                    case "no-total": query="读表 Number Project";scenario="base";break;
                    case "same-column": query="读表 Number Number 3";scenario="base";break;
                    case "wrong-total": query="读表 Number Project 2";scenario="base";break;
                    case "oversize": query="读表 Number Project 33";scenario="base";break;
                    case "scroll": query="读表 Number Project 12";break;
                    case "page": query="读表 Number Project 2";break;
                }
                start(op,scenario,query);Submit(query);await WaitGrid(false);Evidence("read");change("check");
            }
            cloud.Checked=false;
            start("local-note","base","读表 Number Note 3");
            Submit("读表 Number Note 3");await WaitGrid(false);Evidence("read");change("check");
            items.SelectedItem=items.Items.Cast<Surface.Record>().Single(x=>x.Key=="P-20");
            Submit("核对所选记录");await WaitGrid(false);Evidence("reply");change("check");
            cloud.Checked=true;
            foreach(string op in new[]{"stable","reverse","swap","change","duplicate","page","scroll","newgrid","expiry","unsafe","stop"}){
                start("reply-"+op,"base",command);Submit(command);await WaitGrid(false);Evidence("read");change("check");
                var target=items.Items.Cast<Surface.Record>().Single(x=>x.Key=="P-20");
                items.SelectedItem=target;Submit("核对所选记录");await WaitGrid(false);Evidence("asked");
                if(!waiting)throw new Exception("No record request: "+info.Text);
                int issued=id;
                if(op=="expiry")target.Captured-=21*Stopwatch.Frequency;
                else if(op=="stop")Stop();
                else if(op!="stable" && op!="unsafe")change(op);
                Send(new {kind="release",id=issued,invalid=op=="unsafe"});
                await WaitGrid(true);Evidence("reply");change("check");
            }
            Send(new {kind="complete"});
            GridPassed=true;
        }catch(Exception ex){Console.Error.WriteLine(ex);}
        finally{Close();}
    }
}
