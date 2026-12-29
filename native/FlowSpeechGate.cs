using System;

// Gate suspected simultaneous voiced contours. Do not infer speakers or
// send the residual for recognition; retain only a short analysis window.
sealed class SpeechGate {
    const int Span=640;
    readonly double[] high=new double[Span],residual=new double[Span];
    int filled,streak,primary,secondary;
    double prior;
    internal void Clear(){
        Array.Clear(high,0,Span);Array.Clear(residual,0,Span);
        filled=streak=primary=secondary=0;prior=0;
    }
    static double Period(double[] data,int first,int lag){
        double a=0,b=0,c=0;
        for(int i=first+lag;i<Span;i+=2){double x=data[i],y=data[i-lag];a+=x*x;b+=y*y;c+=x*y;}
        return c/Math.Sqrt(a*b+1e-15);
    }
    static bool Multiple(int a,int b){
        double ratio=Math.Max(a,b)/(double)Math.Min(a,b);
        return Math.Abs(ratio-1)<.18||Math.Abs(ratio-Math.Round(ratio))<.08||Math.Abs(ratio*2-Math.Round(ratio*2))<.08;
    }
    static int Dominant(double[] data,int first,int other,out double quality){
        int best=0;quality=0;
        for(int lag=42;lag<=200;lag+=2){
            if(other!=0&&Multiple(other,lag))continue;
            double q=Period(data,first,lag);
            if(q>quality+.018){quality=q;best=lag;}
        }
        if(best==0)return 0;int coarse=best;
        for(int lag=coarse-1;lag<=coarse+1;lag+=2){
            if(other!=0&&Multiple(other,lag))continue;
            double q=Period(data,first,lag);if(q>quality){quality=q;best=lag;}
        }
        return best;
    }
    internal bool Contested(short[] frame,bool speech){
        if(!speech){if(filled>0)Clear();return false;}
        int start=Span-frame.Length;Array.Copy(high,frame.Length,high,0,start);
        for(int i=0;i<frame.Length;i++){double x=frame[i]/32768.0;high[start+i]=x-.86*prior;prior=x;}
        filled=Math.Min(Span,filled+frame.Length);if(filled<Span)return false;
        double strength;int p=Dominant(high,0,0,out strength);
        if(p==0||strength<.42||strength>.89){streak=0;return false;}
        double raw=0,left=0;
        for(int i=p;i<Span;i++){
            double x=high[i];double y=x-high[i-p];residual[i]=y;raw+=x*x;left+=y*y;
        }
        if(raw<.001||left<raw*.22){streak=0;return false;}
        double second;int q=Dominant(residual,p,p,out second);
        if(q==0||second<.58||second<Period(high,0,q)+.12){streak=0;return false;}
        bool stable=Math.Abs(primary-p)<=5&&Math.Abs(secondary-q)<=6;
        primary=p;secondary=q;streak=stable?Math.Min(5,streak+1):1;
        return streak>=3;
    }
}
