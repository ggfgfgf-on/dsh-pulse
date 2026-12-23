using System;

// Local to one user request. Uses only current pixel decisions and elapsed processing time.
internal sealed class PreviewPace {
    internal sealed class Advice {
        public int rate;
        public string reason;
    }
    readonly int[][] previous=new int[4][];
    double lastChange=Double.NegativeInfinity,slowUntil,overrunUntil;
    bool started;
    internal Advice Next(FastColors.Item[] rows,double ms,double cost){
        bool changed=false,missing=false;
        for(int i=0;i<rows.Length;i++){
            var a=previous[i];var b=rows[i].region;
            if(b==null)missing=true;
            if(started){
                if(a==null||b==null)changed|=(a==null)!=(b==null);
                else if(Math.Abs(a[0]+a[2]-b[0]-b[2])>=3||Math.Abs(a[1]+a[3]-b[1]-b[3])>=3||
                        Math.Abs((a[2]-a[0])-(b[2]-b[0]))>=4||Math.Abs((a[3]-a[1])-(b[3]-b[1]))>=4)changed=true;
            }
            previous[i]=b;
        }
        started=true;
        if(changed)lastChange=ms;
        // Hold a lower ceiling after an expensive read instead of alternating on every frame.
        if(cost>27)overrunUntil=ms+650;
        if(cost>13.5)slowUntil=ms+450;
        int desired=ms-lastChange<180?60:missing||ms<250||ms-lastChange<370?30:15;
        int ceiling=ms<overrunUntil?15:ms<slowUntil?30:60;
        return new Advice{rate=Math.Min(desired,ceiling),reason=ceiling<desired?"load":
            desired==60?"motion":missing?"search":desired==15?"idle":"settle"};
    }
}
