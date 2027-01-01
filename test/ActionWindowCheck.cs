using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Threading;
using System.Web.Script.Serialization;
using Map = System.Collections.Generic.Dictionary<string,object>;

// Use the production interpreter and clock without operating a real desktop.
static class ActionWindowCheck {
    static CanvasPixels Frame(bool acknowledged) {
        var pixels=new int[160*100];
        for(int y=0;y<100;y++)for(int x=0;x<160;x++)
            pixels[y*160+x]=x<40 && x%2==1 ? 0xffffff : x>=120 && acknowledged ? 0x33cc66 : 0;
        return new CanvasPixels(pixels,160,100);
    }
    static object Run(Map item) {
        var stages=((System.Collections.IEnumerable)item["programs"]).Cast<Map>().Select(p=>new ProgramMachine(Frame(false),p)).ToArray();
        var series=new ProgramSeries(stages,stages.Select(p=>new string[0]).ToArray());
        var releases=new List<long>();bool live=true;string mode=(string)item["mode"];
        series.Run(()=>live,(i,m)=>{
            m.Live=()=>live;
            m.Capture=()=>Frame(mode!="missing" && m.Sent>0);
            m.Deliver=(action,mark)=>{
                mark();var t=Stopwatch.StartNew();
                Func<bool> owner=()=>{
                    if(mode=="stop" && t.ElapsedMilliseconds>=75)live=false;
                    return live && (mode!="lost" || t.ElapsedMilliseconds<75);
                };
                try{
                    if(mode=="late-reply")Thread.Sleep(215);
                    if(action.WhileHeld!=null)action.WhileHeld(owner);
                    else if(action.Gesture=="drag")Thread.Sleep(365);
                }finally{releases.Add(t.ElapsedMilliseconds);}
            };
            m.Run();
        },p=>{});
        return new{reason=series.Current.Reason,stage=series.Index+1,sent=series.Sent,seen=series.Seen,pending=series.Pending,
            ms=series.Millis,releases,elapsed=stages.Select(s=>s.Elapsed).ToArray()};
    }
    static void Main(){
        var json=new JavaScriptSerializer();var items=json.Deserialize<Map[]>(Console.In.ReadToEnd());
        Console.WriteLine(json.Serialize(items.Select(Run).ToArray()));
    }
}
