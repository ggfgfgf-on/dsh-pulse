using System;
using Map = System.Collections.Generic.Dictionary<string,object>;

// Caller-owned images only. This entry has no surface, file, device or input
// provider. A suggestion blocks here until the caller supplies a new image.
sealed class ProgramFrames {
    readonly ProgramPixels pipe=new ProgramPixels();
    int serial;bool first=true;CanvasPixels seed,received;ProgramMachine machine;
    CanvasPixels Next(bool receipt,bool local=false){
        byte[] data;var msg=pipe.Read(serial,true,out data);object sent;
        if(receipt!=msg.TryGetValue("applied",out sent)||receipt&&!true.Equals(sent))throw new ProgramMachine.Fault("unconfirmed");
        var picture=pipe.Decode(msg,data,0,false);
        if(!local&&!seed.SameSize(picture))throw new ProgramMachine.Fault("resize");return picture;
    }
    CanvasPixels Capture(){
        if(first){first=false;machine.FullRead();return seed;}
        if(received!=null){var next=received;received=null;return next;}
        var box=machine.NextCrop();
        if(box.HasValue){
            var r=box.Value;
            pipe.Write(new{kind="frame",turn=++serial,frames=machine.Frames,seen=machine.Seen,remainingGapMs=machine.ReadRemaining,
                region=new{x=r.X,y=r.Y,width=r.Width,height=r.Height}});
            var local=Next(false,true);
            if(machine.UseCrop(local,r))return local;
        }
        pipe.Write(new{kind="frame",turn=++serial,frames=machine.Frames,seen=machine.Seen,remainingGapMs=machine.ReadRemaining});
        var full=Next(false);machine.FullRead();return full;
    }
    void Propose(ProgramMachine.Input item,Action mark){
        if(item.Hold!=0||item.Gesture!="move"&&item.Gesture!="tap")throw new ProgramMachine.Fault("frame-gesture");
        var b=item.Box;var p=item.Image.ClientPoint(b.Left+b.Width/2,b.Top+b.Height/2);
        mark();pipe.Write(new{kind="suggestion",turn=++serial,gesture=item.Gesture,x=p.X,y=p.Y,zone=item.Zone,frames=machine.Frames,seen=machine.Seen});
        received=Next(true);
    }
    void Work(){
        pipe.Write(new{kind="ready"});
        try{
            byte[] data;var request=pipe.Read(0,true,out data);seed=pipe.Decode(request,data,0,false);
            machine=new ProgramMachine(seed,(Map)request["program"]);
            machine.SourceName="external";
            if(request.ContainsKey("followView")&&true.Equals(request["followView"]))machine.EnableFollow();
            if(machine.Decibels!=0||machine.HereSignal!=null||machine.RouteInfo.Length>0)throw new ProgramMachine.Fault("scope");
            machine.Capture=Capture;machine.Live=()=>true;machine.Deliver=Propose;
            machine.Run();pipe.Write(new{kind="finished",pixels=pipe.Timing(),report=machine.Status(true)});
        }catch(Exception e){var fault=e as ProgramMachine.Fault;pipe.Write(new{kind="failed",pixels=pipe.Timing(),reason=fault==null?"image-or-program":fault.Code});}
    }
    internal static void Run(){new ProgramFrames().Work();}
}
