using System;

// Source and render positions are QPC/625 (16 kHz). Only this short ring
// sees the render samples. Never feed them to the recognizer by themselves.
sealed class DuplexFilter {
    internal const int Block=160;
    internal const int Reference=1, Mixed=2, Uncertain=4, Missing=8;
    const int Capacity=16384,Mask=Capacity-1,Taps=192,Search=3200,Analysis=640;
    readonly float[] render=new float[Capacity],voice=new float[Analysis];
    readonly long[] stamp=new long[Capacity];
    readonly double[] weight=new double[Taps];
    int delay=-1,counter,trained,freeze,history,active,near,quiet,guard;
    bool open;
    double background=.00001;
    internal bool Onset {get;private set;}
    internal bool Near {get{return open;}}
    internal bool RenderActive {get{return active>0;}}
    internal void Clear(){
        Array.Clear(render,0,render.Length);Array.Clear(stamp,0,stamp.Length);
        Array.Clear(voice,0,voice.Length);Array.Clear(weight,0,weight.Length);
        delay=-1;counter=trained=freeze=history=active=near=quiet=0;guard=25;open=Onset=false;
    }
    internal void ReferenceBlock(short[] samples,int size,long start){
        for(int i=0;i<size;i++){
            long at=start+i;int p=(int)(at&Mask);render[p]=samples[i]/32768f;stamp[p]=at+1;
        }
    }
    float At(long pos){int p=(int)(pos&Mask);return stamp[p]==pos+1?render[p]:0;}
    internal bool HasReference(long start){
        for(long t=start;t<start+Block;t++)if(stamp[t&Mask]!=t+1)return false;
        return true;
    }
    double Score(long start,int offset,int stride){
        double r=0,m=0,x=0;int valid=0;
        for(int i=0;i<Analysis;i+=stride){
            long t=start+i-offset;int p=(int)(t&Mask);if(stamp[p]!=t+1)continue;
            double a=render[p],b=voice[i];x+=a*b;r+=a*a;m+=b*b;valid++;
        }
        if(valid*stride<Analysis*3/4||r<.00001*valid||m<.000001*valid)return 0;
        return x*x/(r*m+1e-15);
    }
    void Align(long end){
        long start=end-Analysis;double peak=0;int best=0;
        for(int d=0;d<=Search;d+=5){double s=Score(start,d,4);if(s>peak){best=d;peak=s;}}
        int center=best;peak=0;
        for(int d=Math.Max(0,center-5);d<=Math.Min(Search,center+5);d++){
            double s=Score(start,d,1);if(s>peak){best=d;peak=s;}
        }
        if(peak<.20||delay>=0&&Math.Abs(delay-best)<=12)return;
        if(delay>=0&&peak<Score(start,delay,1)+.08)return;
        delay=best;Array.Clear(weight,0,Taps);trained=0;guard=Math.Max(guard,8);
    }
    internal int Reduce(short[] mic,long start,byte[] output,bool disputed=false){
        if(disputed)freeze=Math.Max(freeze,12);
        Array.Copy(voice,Block,voice,0,Analysis-Block);double raw=0,refPower=0;bool clipped=false;
        for(int i=0;i<Block;i++){
            float v=mic[i]/32768f;voice[Analysis-Block+i]=v;raw+=v*v;clipped|=Math.Abs(v)>.993;
            double a=At(start+i);refPower+=a*a;
        }
        if(refPower>.000002*Block)active=32;else if(active>0)active--;
        history=Math.Min(Analysis,history+Block);
        if(history>=Analysis&&active>0&&freeze==0&&!clipped&&(counter++%5==0||delay<0&&counter%2==0))Align(start+Block);
        // Leave a short pre-roll for jitter before the strongest acoustic path.
        int lag=Math.Max(0,delay-24);double energy=0,err=0,fit=0,cross=0;
        for(int k=0;k<Taps;k++){double h=At(start-lag-k);energy+=h*h;}
        // Check the previous model against this block BEFORE adaptation. Otherwise
        // a second voice can be learnt as part of the echo path in the same block.
        bool suspect=false;
        if(active>0&&delay>=0&&trained>=8&&!clipped&&raw>.001){
            double predicted=0,shared=0,left=0;
            for(int i=0;i<Block;i+=2){
                double estimate=0;long tick=start+i-lag;
                for(int k=0;k<Taps;k++)estimate+=weight[k]*At(tick-k);
                double m=voice[Analysis-Block+i];predicted+=estimate*estimate;shared+=estimate*m;left+=m*m;
            }
            double remaining=Math.Max(0,left+predicted-2*shared);
            suspect=remaining>Math.Max(.0018,left*.20)&&(predicted<.00004||shared<.90*Math.Sqrt(predicted*left));
            if(suspect)freeze=Math.Max(8,freeze);
        }
        bool learn=active>0&&delay>=0&&freeze==0&&!clipped&&!disputed;
        for(int i=0;i<Block;i++){
            long at=start+i-lag;double sample=voice[Analysis-Block+i],prediction=0;
            if(i>0){double add=At(at),drop=At(at-Taps);energy=Math.Max(0,energy+add*add-drop*drop);}
            if(delay>=0&&active>0)for(int k=0;k<Taps;k++)prediction+=weight[k]*At(at-k);
            double residual=sample-prediction;
            if(learn&&energy>.001){
                double step=.32*residual/(.006+energy);
                for(int k=0;k<Taps;k++)weight[k]+=step*At(at-k);
            }
            fit+=prediction*prediction;cross+=prediction*sample;err+=residual*residual;
            short v=(short)Math.Max(-32768,Math.Min(32767,Math.Round(residual*32768)));
            output[i*2]=(byte)v;output[i*2+1]=(byte)(v>>8);
        }
        if(learn&&fit>.00025)trained=Math.Min(1000,trained+1);
        double coherence=cross/Math.Sqrt(fit*raw+1e-13);
        bool mismatch=suspect||active>0&&trained>=8&&fit>.0001&&err>Math.Max(.0025,.14*raw)&&coherence<.94;
        if(freeze>0)freeze--;
        if(mismatch)freeze=8;
        if(raw<=1e-12){Array.Clear(output,0,output.Length);err=0;}
        if(err>raw*1.8+.0003||Double.IsNaN(err)||Double.IsInfinity(err)){
            Array.Clear(weight,0,Taps);trained=0;delay=-1;guard=25;err=raw;
            Buffer.BlockCopy(mic,0,output,0,Block*2);
        }
        double mean=err/Block;
        bool speech=!clipped&&mean>Math.Max(.000045,background*8)&&(active==0||mismatch||delay<0);
        if(!speech&&active==0)background=.98*background+.02*Math.Min(.0005,mean);
        near=speech?Math.Min(8,near+1):0;quiet=speech?0:Math.Min(60,quiet+1);
        Onset=!open&&near>=3;if(Onset)open=true;if(quiet>=22)open=false;
        int flags=active>0?Reference:0;
        if(!HasReference(start))flags|=Missing;
        if(mismatch||freeze>0)flags|=Mixed;
        if(guard>0||clipped||active>0&&trained<8)flags|=Uncertain;
        if(guard>0)guard--;return flags;
    }
}
