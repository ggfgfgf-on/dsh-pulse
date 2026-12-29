using System;
using System.Collections.Generic;
using System.Diagnostics;

// Process-relative diagnostics on the existing input pipe, before any UI dispatch.
// Each form has a single pipe reader. No timer, business state or sampling is needed.
sealed class ProcessClock {
    readonly string generation=Guid.NewGuid().ToString("N");
    long sequence;
    internal bool Reply(Dictionary<string,object> packet,Stopwatch source,Action<object> send){
        object kind,raw;Guid id;
        if(!packet.TryGetValue("kind",out kind)||!Object.Equals(kind,"clock-probe"))return false;
        if(packet.Count==2&&packet.TryGetValue("id",out raw)&&Guid.TryParseExact(raw as string,"D",out id)){
            double stamp=source.Elapsed.TotalMilliseconds;
            send(new{kind="clock-reply",id=id.ToString("D"),generation,sequence=++sequence,stamp});
        }
        return true;
    }
}
