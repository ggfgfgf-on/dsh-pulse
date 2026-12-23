using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.IO;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using F = System.Windows.Forms;

// Test application. Only this process sees the backing rows and scenario instructions.
sealed class Fixture : F.Form {
    protected override bool ShowWithoutActivation { get { return true; } }
    readonly F.Label catalog=new F.Label { Left=12,Top=8,Width=400 };
    readonly F.Label count=new F.Label { Left=12,Top=208,Width=400 };
    readonly F.Label other=new F.Label { Left=12,Top=234,Width=400,Visible=false };
    F.ListView list;
    // Secondary standard provider: its presence must never cause a guessed binding.
    F.DataGridView secondary;
    int instance, inputs, selections, moves;
    string[][] data;
    string[] headers;
    string filter;

    public Fixture(){
        Text=ScopeLab.Caption; ClientSize=new System.Drawing.Size(450,265); ShowInTaskbar=false;
        StartPosition=F.FormStartPosition.Manual; Left=8;Top=8;KeyPreview=true;
        Controls.AddRange(new F.Control[]{catalog,count,other});
        KeyDown+=(s,e)=>inputs++; MouseDown+=(s,e)=>inputs++;
        NewList();
        Shown+=(s,e)=>{
            Console.WriteLine(Handle.ToInt64());
            new Thread(Commands){IsBackground=true}.Start();
        };
    }

    void NewList(){
        var previous=list;
        list=new F.ListView{View=F.View.Details,FullRowSelect=true,TabStop=false};
        list.SetBounds(12,35,410,165);
        list.ItemSelectionChanged+=(s,e)=>selections++;
        list.MouseDown+=(s,e)=>inputs++;list.MouseWheel+=(s,e)=>inputs++;
        list.BeforeLabelEdit+=(s,e)=>inputs++; list.ItemActivate+=(s,e)=>inputs++;
        Controls.Add(list);list.CreateControl();instance++;
        if(previous!=null)previous.Dispose();
    }

    // Compare control state before and after every UIA observation, including viewport changes.
    int TopIndex(){return list.TopItem==null?-1:list.TopItem.Index;}
    int first;
    object HandleCommand(string line){
        if(line!="check"){
            var v=ScopeLab.Json.Deserialize<ViewSpec>(line);
            if(v.replace)NewList();
            data=v.data;filter=v.filter;headers=v.headers;
            var shown=v.indices.Select(i=>data[i]).ToArray();
            if(secondary!=null){secondary.Dispose();secondary=null;}
            if(v.filter=="mixed"){
                secondary=new F.DataGridView {ReadOnly=true,AllowUserToAddRows=false,RowHeadersVisible=false};
                secondary.SetBounds(12,138,410,58);
                foreach(string h in headers)secondary.Columns.Add(h,h);
                secondary.Rows.Add(shown[0]);Controls.Add(secondary);secondary.BringToFront();
            }
            catalog.Text=v.catalog;count.Text=v.count;other.Text=v.extra;other.Visible=!String.IsNullOrEmpty(v.extra);
            list.BeginUpdate();list.Clear();
            foreach(string h in headers)list.Columns.Add(h,118);
            foreach(var row in shown)list.Items.Add(new F.ListViewItem(row));
            list.EndUpdate();PerformLayout();Update();first=TopIndex();
        }
        int top=TopIndex();if(top!=first)moves++;
        return new { instance, data, filter, catalog=catalog.Text, count=count.Text, extra=other.Text,
            headers=list.Columns.Cast<F.ColumnHeader>().Select(c=>c.Text).ToArray(),
            visible=list.Items.Cast<F.ListViewItem>().Select(r=>r.SubItems.Cast<F.ListViewItem.ListViewSubItem>().Select(c=>c.Text).ToArray()).ToArray(),
            secondTable=secondary!=null && secondary.Visible, top,inputs,selections,moves,selected=list.SelectedIndices.Count };
    }

    void Commands(){
        try {
            string line;
            while((line=Console.ReadLine())!=null){
                var result=Invoke(new Func<string,object>(HandleCommand),line);
                Console.WriteLine(ScopeLab.Json.Serialize(result));
            }
        }finally{if(!IsDisposed)BeginInvoke(new Action(Close));}
    }

    public sealed class ViewSpec {
        public string[][] data {get;set;}
        public int[] indices {get;set;}
        public string[] headers {get;set;}
        public string catalog {get;set;}
        public string count {get;set;}
        public string extra {get;set;}
        public string filter {get;set;}
        public bool replace {get;set;}
    }
}

class ScopeLab {
    internal const string Caption="Pulse Scope Fixture";
    internal static readonly JavaScriptSerializer Json=new JavaScriptSerializer();
    static string Read(Process child){
        var task=child.StandardOutput.ReadLineAsync();
        if(!task.Wait(5000) || task.Result==null)throw new IOException("fixture handshake");
        return task.Result;
    }

    static void Collect(Process child,IntPtr handle){
        var source=Surface.Owned(handle,child.Id);
        string line;
        while((line=Console.ReadLine())!=null){
            if(line!="read"){
                child.StandardInput.WriteLine(line);Console.WriteLine(Read(child));
            }else{
                long start=Stopwatch.GetTimestamp();
                var frame=source.ReadScope();
                long end=Stopwatch.GetTimestamp();
                Console.WriteLine(Json.Serialize(new {start,end,frame}));
            }
        }
    }

    [STAThread] static int Main(string[] args){
        Console.OutputEncoding=new UTF8Encoding(false);Console.InputEncoding=new UTF8Encoding(false);
        try{
            Surface.SetProcessDPIAware();F.Application.EnableVisualStyles();
            if(args.Length==1 && args[0]=="child"){F.Application.Run(new Fixture());return 0;}
            var info=new ProcessStartInfo(F.Application.ExecutablePath,"child"){UseShellExecute=false,
                CreateNoWindow=true,RedirectStandardInput=true,RedirectStandardOutput=true};
            using(var child=Process.Start(info)){
                try {
                    var handle=new IntPtr(long.Parse(Read(child)));
                    Console.WriteLine(Json.Serialize(new {frequency=Stopwatch.Frequency}));
                    System.Threading.Tasks.Task.Run(()=>Collect(child,handle)).GetAwaiter().GetResult();
                }finally{
                    child.StandardInput.Close();
                    if(!child.WaitForExit(3000)){child.Kill();child.WaitForExit();}
                }
                return child.ExitCode;
            }
        }catch(Exception ex){Console.Error.WriteLine(ex);return 1;}
    }
}
