using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Linq;
using Map = System.Collections.Generic.Dictionary<string,object>;

// This pipe has no desktop or page handle. The owner provides a new PNG for
// each request, and is the only party able to accept or reject a gesture.
sealed class ProgramStream {
    readonly ProgramPixels pipe=new ProgramPixels();
    int turn,index;ProgramSeries group;bool[] regions,paired;bool fullReview,canPair;
    CanvasPixels ReadPicture(string phase,Rectangle? crop=null,bool choiceReview=false){
        object region=null;
        if(crop.HasValue){var r=crop.Value;region=new{x=r.X,y=r.Y,width=r.Width,height=r.Height};}
        var live=phase=="live"?group.Current:null;
        pipe.Write(new{kind="picture",turn=++turn,index,phase,region,choiceReview,finishing=live!=null&&live.Finishing,
            needsIndependent=live==null||live.NeedsIndependent,interval=live==null?0:live.RequestInterval,purpose=live==null?null:live.Purpose,strategy=live==null?null:live.Strategy,ahead=live!=null&&live.AllowAhead,acceptAhead=live!=null&&live.CanUseAhead});
        byte[] body;var msg=pipe.Read(turn,true,out body);
        object usable;canPair=phase=="live"&&msg.TryGetValue("canPair",out usable)&&true.Equals(usable);
        object whole;fullReview=msg.TryGetValue("whole",out whole)&&true.Equals(whole);
        if(fullReview&&phase!="confirm")throw new InvalidDataException();
        return pipe.Decode(msg,body,index,crop.HasValue&&!fullReview);
    }
    CanvasPixels LivePicture(ProgramMachine m){
        if(m.RequestChoiceReview)return ReadPicture("confirm",null,true);
        var box=m.NextCrop();
        if(box.HasValue){
            var patch=ReadPicture("live",box);
            if(m.UseCrop(patch,box.Value))return patch;
        }
        var full=ReadPicture("live");m.FullRead();return full;
    }
    void Confirm(ProgramMachine machine){
        byte[] empty;var reply=pipe.Read(turn,false,out empty);
        object ok;if(!reply.TryGetValue("applied",out ok)||!true.Equals(ok))throw new ProgramMachine.Fault("transport-unknown");
        machine.EarlyReceipt=reply.TryGetValue("readNow",out ok)&&true.Equals(ok);
    }
    void Send(ProgramMachine.Input command,Action mark){
        var b=command.Box;var p=command.Image.ClientPoint(b.Left+b.Width/2,b.Top+b.Height/2);
        if(command.Gesture!="tap"&&command.Gesture!="move")throw new ProgramMachine.Fault("frame-gesture");
        var machine=group.Current;var area=machine.ReviewBounds(command);
        bool aligned=paired[index]&&canPair&&machine.ReviewPair(command);
        bool choiceReview=!aligned&&machine.UseChoiceReview(command);
        if(!aligned&&!choiceReview){
            if(regions[index]&&(area.Width!=command.Image.ClientWidth||area.Height!=command.Image.ClientHeight)){
                var fresh=ReadPicture("confirm",area);
                if(fullReview)machine.ReviewLive(fresh,command);else machine.ReviewPatch(fresh,command,area);
            }else machine.ReviewLive(ReadPicture("confirm"),command);
        }
        mark();pipe.Write(new{kind="input",turn=++turn,index,gesture=command.Gesture,zone=command.Zone,x=p.X,y=p.Y,hold=command.Hold,
            aligned,choiceReview,signal=command.Focus});Confirm(machine);
    }
    void Work(){
        pipe.Write(new{kind="ready"});
        try{
            byte[] body;var packet=pipe.Read(turn,false,out body);var parts=((System.Collections.IEnumerable)packet["parts"]).Cast<Map>().ToArray();
            if(parts.Length<1)throw new InvalidDataException();
            paired=parts.Select(part=>part.ContainsKey("paired")&&true.Equals(part["paired"])).ToArray();
            regions=parts.Select(part=>part.ContainsKey("regions")&&true.Equals(part["regions"])).ToArray();
            var machines=new List<ProgramMachine>();var imports=new List<string[]>();
            long seedPixels=0;
            for(index=0;index<parts.Length;index++){
                var seed=ReadPicture("seed");seedPixels+=(long)seed.ClientWidth*seed.ClientHeight;
                if(seedPixels>6L*2560*1600)throw new ProgramMachine.Fault("seed-memory");
                var m=new ProgramMachine(seed,(Map)parts[index]["program"]);
                m.SourceName="page";m.PairedAllowed=paired[index];
                m.ChoiceReviewEnabled=parts[index].ContainsKey("choiceReview")&&true.Equals(parts[index]["choiceReview"]);
                if(parts[index].ContainsKey("followView")&&true.Equals(parts[index]["followView"])){
                    if(parts.Length!=1||!regions[index])throw new ProgramMachine.Fault("follow-scope");
                    m.EnableFollow();
                }
                if(m.Decibels!=0)throw new ProgramMachine.Fault("scope");
                machines.Add(m);imports.Add(((System.Collections.IEnumerable)parts[index]["carry"]).Cast<string>().ToArray());
            }
            group=new ProgramSeries(machines.ToArray(),imports.ToArray());
            group.Run(()=>true,(i,m)=>{
                index=i;m.Live=()=>true;m.Capture=()=>LivePicture(m);m.Deliver=Send;m.Run();
            },r=>pipe.Write(new{kind="progress",index,report=r}));
            pipe.Write(new{kind="finished",pixels=pipe.Timing(),report=group.Status(true),pictures=pipe.Pictures,bytes=pipe.Bytes,identical=pipe.Identical});
        }catch(Exception e){
            var fault=e as ProgramMachine.Fault;string reason=fault==null?"transport":fault.Code;
            if(group!=null)group.Current.Reason=reason;
            pipe.Write(new{kind="failed",pixels=pipe.Timing(),reason,index,report=group==null?null:group.Status(true),pictures=pipe.Pictures,bytes=pipe.Bytes});
        }
    }
    internal static void Run(){new ProgramStream().Work();}
}
