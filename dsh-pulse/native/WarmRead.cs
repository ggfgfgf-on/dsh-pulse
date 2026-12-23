using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Threading.Tasks;

// Local-only prediction target: a disposable fingerprint and a list of UIA candidates.
// A read is never an approval. Surface.Commit still obtains a separate fresh observation.
sealed class WarmRead {
    sealed class Snapshot { public List<Surface.Target> Rows; public int[] PixelsSeen; }
    sealed class Pending {
        public int Generation; public Surface Source; public long Started;
        public Task<Snapshot> Work;
    }
    const double FreshMs=80;
    Pending slot; Task previous;
    public void Cancel(){slot=null;}
    static double Age(Pending p){return (Stopwatch.GetTimestamp()-p.Started)*1000.0/Stopwatch.Frequency;}
    static Pending Read(Surface w,int generation){
        var p=new Pending{Source=w, Generation=generation, Started=Stopwatch.GetTimestamp()};
        p.Work=Task.Run(delegate{
            using(var b=w.Grab())return new Snapshot{PixelsSeen=Pixels.Fingerprint(b),Rows=w.Read()};
        });
        p.Work.ContinueWith(t=>{var ignored=t.Exception;},TaskContinuationOptions.OnlyOnFaulted);
        return p;
    }
    public bool TryWarm(Surface w,int generation){
        if(w==null || slot!=null || (previous!=null && !previous.IsCompleted))return false;
        slot=Read(w,generation);previous=slot.Work;return true;
    }
    public async Task<bool> Verify(Surface w,int generation,Surface.Target target,int[] baseline,Func<bool> current){
        var p=slot;slot=null;bool reuse=p!=null && p.Source==w && p.Generation==generation && Age(p)<=FreshMs;
        if(!current())throw new OperationCanceledException();
        if(!reuse)p=Read(w,generation);
        var snap=await p.Work;
        if(!current())throw new OperationCanceledException();
        if(reuse && Age(p)>FreshMs){reuse=false;p=Read(w,generation);snap=await p.Work;}
        if(!current() || Age(p)>750)throw new OperationCanceledException();
        w.Check();
        if(Pixels.Delta(baseline,snap.PixelsSeen)>.09 || snap.Rows.Count(x=>x.Op==target.Op && x.Key==target.Key && x.Label==target.Label)!=1)
            throw new InvalidOperationException("目标或画面已改变，取消过期建议");
        return reuse;
    }
}
