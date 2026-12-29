using System;
using System.Collections.Generic;
using System.Drawing;
using System.Linq;
using System.Threading;

// Collect observations only. A light that remains on while another rises
// is not a second onset; near-threshold samples never reset the latch.
sealed class CanvasTimeline {
    int lastMask;double last=-1;int frames,uncertain,maxGap;
    bool interrupted,truncated;readonly List<object> events=new List<object>();
    internal int Rising(int[] states,double at){
        if(last<0&&at>160)interrupted=true;
        if(last>=0&&at<=last)throw new InvalidOperationException("画面时钟发生倒退。");
        int gap=last<0?0:(int)Math.Ceiling(at-last);maxGap=Math.Max(maxGap,gap);
        if(gap>160)interrupted=true;
        int mask=lastMask;bool ambiguous=false;
        for(int i=0;i<states.Length;i++){
            if(states[i]<0){ambiguous=true;continue;}
            if(states[i]==1)mask|=1<<i;else mask&=~(1<<i);
        }
        if(ambiguous)uncertain++;
        int rise=mask&~lastMask;lastMask=mask;frames++;last=at;
        if(frames==1||gap>160){if(mask!=0||ambiguous)interrupted=true;return 0;}
        if(rise==0)return 0;
        if((rise&(rise-1))!=0||ambiguous){interrupted=true;return 0;}
        if(events.Count>=64){truncated=true;return 0;}
        int slot=1;while((rise>>=1)>0)slot++;
        events.Add(new{slot,ms=(int)at});return slot;
    }
    internal static object Read(Surface app,CanvasPixels seed,List<CanvasZone> zones,int duration,Func<bool> live){
        var trace=new CanvasTimeline();var pin=app.SignalPin(seed);
        using(var ctl=new CancellationTokenSource())using(var camera=app.OpenCamera(pin,ctl.Token,true)){
            var bounds=app.FlashBounds(pin,camera.Width,camera.Height);Rectangle crop=Rectangle.Empty;
            foreach(var zone in zones){var rect=zone.Bind(bounds);crop=crop.IsEmpty?rect:Rectangle.Union(crop,rect);}
            if(crop.Width*crop.Height>4000000)throw new ArgumentException("信号间距过大。请缩小观察范围。");
            if(!live())throw new OperationCanceledException();
            double start=FlashCamera.Clock(),end=start+duration;ctl.CancelAfter(duration+120);
            camera.Start();
            try{
                while(live()&&FlashCamera.Clock()<end&&trace.frames<640&&!trace.truncated){
                    double acquired,source;var raw=camera.Take(18,end,ctl.Token,crop,out acquired,out source);
                    if(raw==null||source<start)continue;
                    if(!live()||app.FlashBounds(pin,camera.Width,camera.Height)!=bounds||raw.Length!=crop.Width*crop.Height*4)throw new OperationCanceledException();
                    if(source>end||source>acquired+3||FlashCamera.Clock()-source>120){trace.interrupted=true;continue;}
                    trace.Rising(zones.Select(z=>z.Measure(raw,crop)).ToArray(),source-start);
                }
            }finally{ctl.Cancel();}
            if(!live())throw new OperationCanceledException();
            bool gap=trace.interrupted||trace.frames<2||duration-trace.last>160||trace.frames>=640;
            return new{frame=seed.Id,frames=trace.frames,events=trace.events,uncertain=trace.uncertain,maxGap=trace.maxGap,
                interrupted=gap,truncated=trace.truncated,held=trace.lastMask!=0};
        }
    }
}
