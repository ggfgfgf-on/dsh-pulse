using System;

// Capture-clock guard. No speech content is inferred here: the only possible
// action of a new edge is to inhibit a pending dispatch.
sealed class VoiceFront {
    internal const int Clipped=16, Contested=32, MultipleVoices=64;
    readonly SpeechGate gate=new SpeechGate();
    internal bool Settling {get{return overlap!=0;}}
    internal void Clear(){gate.Clear();}
    internal bool Holding {get;private set;}
    internal bool Edge {get;private set;}
    int warm,attack,release,settle,overlap;
    double noise=.000012,prevInput,prevHigh;
    internal int Observe(short[] frame){
        double energy=0,peak=0,slope=0;int rails=0;
        foreach(short raw in frame){
            double x=raw/32768.0;double high=x-prevInput+.965*prevHigh;
            slope+=(high-prevHigh)*(high-prevHigh);prevInput=x;prevHigh=high;
            energy+=high*high;peak=Math.Max(peak,Math.Abs(high));if(Math.Abs(x)>=.992)rails++;
        }
        energy/=frame.Length;slope/=frame.Length;
        bool clipped=rails>1;
        bool strong=clipped||energy>=Math.Max(.00032,noise*20);
        bool possible=strong||energy>=Math.Max(.000035,noise*5.5)&&peak>.012&&slope>.0000004;
        if(!Holding&&!possible)noise=.97*noise+.03*Math.Min(.0003,energy);
        if(warm<8)warm++;
        attack=possible?Math.Min(8,attack+1):Math.Max(0,attack-2);
        release=possible?0:Math.Min(30,release+1);
        Edge=!Holding&&attack>=(strong?2:4);
        if(Edge)Holding=true;
        if(release>=18)Holding=false;
        bool mixed=gate.Contested(frame,possible&&Holding&&!clipped);
        return (warm<8?DuplexFilter.Uncertain:0)|(clipped?Clipped:0)|(mixed?MultipleVoices:0);
    }
    // A single utterance must not straddle a reference gap or suspected double
    // talk. Require a new quiet boundary before accepting a clean phrase.
    internal int Protect(int flags,bool paired){
        int dispute=MultipleVoices|Clipped|(paired?DuplexFilter.Mixed|DuplexFilter.Missing:0);
        if((flags&dispute)!=0&&Holding){overlap=1;settle=0;}
        if(overlap!=0){
            if((flags&(DuplexFilter.Reference|DuplexFilter.Missing|DuplexFilter.Mixed|Clipped|MultipleVoices))!=0||Holding)settle=0;
            else if(++settle>=12)overlap=0;
            if(overlap!=0)flags|=Contested;
        }
        return flags;
    }
}
