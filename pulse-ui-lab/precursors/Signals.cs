// Test-only extension to the locked, self-capture FrameProbe. No audio device.
using System;
using System.IO;
using System.Threading.Tasks;
using System.Collections.Generic;
using System.Web.Script.Serialization;

sealed partial class FrameProbe {
    public class Pulse {public string line;public double[][] voice;}
    public class Input {public int condition;public int[] shift;public int[] jitter;public Pulse[] pulses;}
    static readonly Input[] inputs=new JavaScriptSerializer{MaxJsonLength=8000000}
        .Deserialize<Input[]>(File.ReadAllText("hints.json"));
    void Hints(int id,int[] anchors,double origin){
        var input=inputs[id-1];
        if(input.condition==3)return;
        var cues=new List<Tuple<int,string,object>>();
        for(int i=0;i<2;i++){
            int delta=input.shift[i];
            int line=anchors[i]-112+input.jitter[i];
            int audio=line-32;
            if(input.condition==1 || input.condition==2)audio+=delta;
            if(input.condition==2)line+=delta;
            var sample=input.pulses[i];
            cues.Add(Tuple.Create(line,"text",(object)sample.line));
            for(int k=0;k<sample.voice.Length;k++)
                cues.Add(Tuple.Create(audio+16*k,"sound",(object)sample.voice[k]));
        }
        cues.Sort((a,b)=>a.Item1.CompareTo(b.Item1));
        foreach(var e in cues){
            WaitRead(origin+e.Item1);
            if(epoch!=id)return;
            // Do not send a seed, condition, scheduled time, target code or slot.
            Emit(new{kind=e.Item2,id,at=Clock()-origin,payload=e.Item3});
        }
    }
    Task StartStreams(int id,int[] anchors,double origin){
        var events=Task.Run(delegate{try{Hints(id,anchors,origin);}catch(Exception e){Emit(new{kind="error",message=e.Message});}});
        var frames=Task.Run(delegate{
            try{
                for(int i=0;i<=60;i++)ReadFrame(id,0,i,i*16);
            }catch(Exception e){Emit(new{kind="error",message=e.Message});}
        });
        return Task.WhenAll(events,frames);
    }
}
