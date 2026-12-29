// Isolated Excel fixture. The adapter receives only Inspect / Captions, never edit commands.
using System;
using System.IO;
using System.Text;
using System.Linq;
using System.Diagnostics;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Web.Script.Serialization;

internal static class SheetDesk {
    static dynamic app, book, sheet;
    static string file, stamp, phase = "init";
    static int epoch, revision, captionReads;
    static readonly JavaScriptSerializer Json = new JavaScriptSerializer();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out int pid);
    static int owned;
    static void Check(bool ok) { if (!ok) throw new InvalidOperationException(phase); }
    static void Emit(object result) { Console.WriteLine(Json.Serialize(result)); Console.Out.Flush(); }
    static string Pin() { using(var sha=SHA256.Create()) return BitConverter.ToString(sha.ComputeHash(File.ReadAllBytes(file))).Replace("-", ""); }
    static void AssertOwner() {
        int pid; GetWindowThreadProcessId(new IntPtr((int)app.Hwnd),out pid);
        Check(pid == owned && owned > 0 && !(bool)app.Visible && (int)app.Workbooks.Count == 1);
        Check((bool)book.ReadOnly && (string)book.FullName == file && (string)sheet.Name == "Desk" && (int)book.Worksheets.Count == 1);
    }
    static dynamic AddButton(string name, string title, int x, int y) {
        dynamic button=sheet.Buttons().Add(x,y,160,48);
        button.Name=name; button.Caption=title; button.OnAction="";
        return button;
    }
    static void Load() {
        if (book!=null) { book.Close(false); book=null; sheet=null; }
        Check(Pin()==stamp);
        book=app.Workbooks.Open(file,UpdateLinks:0,ReadOnly:true,AddToMru:false,Notify:false);
        sheet=book.Worksheets[1]; epoch++; revision=1;
        AssertOwner(); Check((int)sheet.Shapes.Count==2 && (bool)book.Saved);
    }
    static void Setup() {
        var folder=new DirectoryInfo(Environment.CurrentDirectory);
        Check(folder.Name.StartsWith("pulse-excel-") && folder.Parent.FullName.TrimEnd((char)92)==Path.GetTempPath().TrimEnd((char)92));
        phase="busy"; Check(Process.GetProcessesByName("EXCEL").Length==0);
        phase="isolated"; app=Activator.CreateInstance(Type.GetTypeFromProgID("Excel.Application",true));
        int pid; GetWindowThreadProcessId(new IntPtr((int)app.Hwnd),out pid);
        Check(pid>0 && !app.Visible && app.Workbooks.Count==0 && Process.GetProcessesByName("EXCEL").Length==1);
        owned=pid; app.DisplayAlerts=false; app.EnableEvents=false; app.AutomationSecurity=3; app.ScreenUpdating=false;
        file=Path.Combine(folder.FullName,"practice.xlsx"); Check(!File.Exists(file));
        phase="make"; book=app.Workbooks.Add(-4167); sheet=book.Worksheets[1]; sheet.Name="Desk";
        AddButton("Pulse_review","核对 Ａ１",40,36); AddButton("Pulse_next","下一项",320,36);
        book.SaveAs(Filename:file,FileFormat:51,AddToMru:false); Check((bool)book.Saved);
        book.Close(false); book=null; sheet=null;
        stamp=Pin(); phase="reopen"; Load();
        Emit(new {ready=true, processId=owned, version=(string)app.Version, controls=(int)sheet.Buttons().Count, readOnly=(bool)book.ReadOnly});
    }
    static void Edit(string op) {
        AssertOwner();
        dynamic main=sheet.Shapes.Item("Pulse_review");
        switch(op) {
            case "next": sheet.Shapes.Item("Pulse_next").Top=132; break;
            case "duplicate": sheet.Buttons("Pulse_next").Caption="核对 a1"; break;
            case "hidden": main.Visible=0; break;
            case "disabled": sheet.Buttons("Pulse_review").Enabled=false; break;
            case "rename": sheet.Buttons("Pulse_review").Caption="核对 B2"; break;
            case "replace": main.Delete(); AddButton("Pulse_review","核对 Ａ１",40,36); break;
            case "move": main.Left=220; main.Top=165; break;
            case "outside": main.Left=830; break;
            case "narrow": case "behind": case "hidden-cover": case "center": case "touch":
                dynamic cover=sheet.Shapes.AddShape(1,op=="touch"?200:op=="center"?112:82,36,op=="center"?16:3,48);
                cover.Name="Mask"; cover.Line.Visible=0; cover.Fill.Solid(); cover.Fill.Transparency=0;
                if(op=="behind")cover.ZOrder(1);
                if(op=="hidden-cover")cover.Visible=0;
                break;
            case "swarm": for(int j=0;j<31;j++)AddButton("Pulse_more"+j,"item",(j%5)*182+5,130+(j/5)*62); break;
            case "reload": Load(); return;
            default: throw new InvalidDataException();
        }
        revision++;
    }
    static void Inspect() {
        AssertOwner(); int n=sheet.Shapes.Count; Check(n>=0 && n<=64);
        var rows=new List<object>();
        for(int i=1;i<=n;i++){
            dynamic s=sheet.Shapes.Item(i); bool button=(int)s.Type==8 && (int)s.FormControlType==0;
            bool active=button && (bool)sheet.Buttons((string)s.Name).Enabled;
            rows.Add(new {id=(int)s.ID, key=button?(string)s.Name:null, button, layer=(int)s.ZOrderPosition,
                visible=(int)s.Visible==-1, active, rotation=(double)s.Rotation,
                rect=new double[]{(double)s.Left,(double)s.Top,(double)s.Width,(double)s.Height}});
        }
        Emit(new {epoch,revision,shapes=rows});
    }
    static void Captions(string raw) {
        AssertOwner(); var ids=raw.Split(',').Select(int.Parse).ToList();
        Check(ids.Count<=32 && ids.Distinct().Count()==ids.Count);
        var rows=new List<object>();
        for(int i=1;i<=sheet.Shapes.Count;i++){
            dynamic s=sheet.Shapes.Item(i); int id=(int)s.ID;
            if(!ids.Contains(id))continue;
            Check((int)s.Type==8 && (int)s.FormControlType==0 && (int)s.Visible==-1);
            string label=(string)sheet.Buttons((string)s.Name).Caption;
            Check(label.Length<=80); captionReads++; rows.Add(new {id,label});
        }
        Check(rows.Count==ids.Count); Emit(new {epoch,revision,rows});
    }
    [STAThread] static int Main() {
        Console.InputEncoding=new UTF8Encoding(false); Console.OutputEncoding=new UTF8Encoding(false);
        try {
            Setup(); string op; int count=0;
            while((op=Console.ReadLine())!=null){
                Check(++count<=800 && op.Length<420); phase=op.Split(' ')[0];
                if(op=="close"){
                    AssertOwner(); book.Close(false); book=null; sheet=null;
                    Check(stamp==Pin()); Emit(new {closed=true,unchanged=true,captionReads}); return 0;
                }
                if(op=="reset"){Load();Emit(new {epoch,revision});continue;}
                if(op=="binding"){AssertOwner();Emit(new {epoch,revision});continue;}
                if(op=="inspect"){Inspect();continue;}
                if(op.StartsWith("captions ")){Captions(op.Substring(9));continue;}
                if(op.StartsWith("edit ")){Edit(op.Substring(5));Emit(new {epoch,revision});continue;}
                throw new InvalidDataException();
            }
            return 2;
        } catch(Exception e) {Emit(new {error=e.GetType().Name,stage=phase,code=e.HResult});return 1;}
        finally {
            if(owned>0) {
                try { if(book!=null)book.Close(false); } finally {
                    if(!app.Visible && app.Workbooks.Count==0)app.Quit();
                    Marshal.FinalReleaseComObject(app);
                }
            }
            book=null;sheet=null;app=null;GC.Collect();GC.WaitForPendingFinalizers();
        }
    }
}
