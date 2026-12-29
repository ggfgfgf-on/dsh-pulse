using System;
using System.Drawing;

sealed partial class ProgramMachine {
    Point lastMove;string lastArea,lastTrack;int lastSegment,moveCount,boundedSteps,rebases,pulseCount,longestPulse,maxDistance;
    static bool Locked(Probe p){return p.Found&&p.Why==null&&p.Stable>=2&&p.Confidence>=35&&p.Margin>=9;}
    static Rectangle Around(int x,int y){return new Rectangle(x-2,y-2,5,5);}
    Rectangle FollowBox(Node step,Rectangle zone,out Rectangle observed){
        var p=probes[step.Follow];Need(Locked(p)&&p.Stable>=step.MinimumFrames,"track-uncertain");
        int x=(int)(p.X*image.Width/1000),y=(int)(p.Y*image.Height/1000);
        Need(zone.Contains(Around(x,y)),"out-of-zone");
        observed=Around(x,y);if(step.MaxStep==0)return observed;
        // Restart from the reviewed area after lost identity, never from a forecast.
        bool continued=lastArea==step.Other&&lastTrack==step.Follow&&p.Segment==lastSegment;
        var start=continued?lastMove:new Point(zone.Left+zone.Width/2,zone.Top+zone.Height/2);
        if(!continued)rebases++;
        double dx=x-start.X,dy=y-start.Y,dist=Math.Sqrt(dx*dx+dy*dy);
        double speed=Math.Sqrt(p.Vx*p.Vx+p.Vy*p.Vy);
        double gain=Math.Min(1,.48+.004*p.Confidence+Math.Min(.22,speed/4000));
        double damping=1.0/(1.0+Math.Min(1.5,p.Jitter/20.0));
        int budget=Math.Max(2,(int)(step.MaxStep*gain*damping));
        if(dist>budget){
            x=start.X+(int)(dx*budget/dist);y=start.Y+(int)(dy*budget/dist);boundedSteps++;
        }
        int length=(int)Math.Ceiling(Math.Sqrt((x-start.X)*(x-start.X)+(y-start.Y)*(y-start.Y)));
        Need(length<=step.MaxStep&&zone.Contains(Around(x,y)),"out-of-zone");
        maxDistance=Math.Max(maxDistance,length);return Around(x,y);
    }
    void NoteControl(Node n,Input input){
        if(n.Pulse!=null){pulseCount++;longestPulse=Math.Max(longestPulse,input.Hold);}
        if(n.Follow==null){lastArea=lastTrack=null;return;}
        moveCount++;lastTrack=n.Follow;lastArea=n.Other;lastSegment=probes[n.Follow].Segment;
        lastMove=new Point(input.Box.X+2,input.Box.Y+2);
    }
    object ControlReport(){return new{moves=moveCount,limited=boundedSteps,rebases,maxStepPx=maxDistance,pulses=pulseCount,longestPulseMs=longestPulse};}
}
