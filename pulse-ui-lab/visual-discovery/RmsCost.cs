using System;
using System.Diagnostics;
using System.IO;
using System.Globalization;

// Time only the same 144-byte RMS comparison. The process is not a desktop adapter.
static class RmsCost {
    static double Rms(byte[] a, byte[] b){
        int sum=0;
        for(int i=0;i<144;i++){int d=a[i]-b[i];sum+=d*d;}
        return Math.Sqrt(sum/144.0);
    }
    static double Micros(long a,long b){return (b-a)*1e6/Stopwatch.Frequency;}
    static void Main(){
        CultureInfo.CurrentCulture=CultureInfo.InvariantCulture;
        var input=new BinaryReader(Console.OpenStandardInput());
        int n=input.ReadInt32();if(n<2||n>4096)throw new Exception();
        var a=new byte[n][];var b=new byte[n][];
        for(int i=0;i<n;i++){a[i]=input.ReadBytes(144);b[i]=input.ReadBytes(144);}
        var start=Stopwatch.GetTimestamp();double first=Rms(a[0],b[0]);var finish=Stopwatch.GetTimestamp();
        Console.WriteLine(Micros(start,finish).ToString("R"));
        for(int i=0;i<n;i++)Console.WriteLine(Rms(a[i],b[i]).ToString("R"));
        double sink=first;
        for(int j=0;j<31;j++){
            start=Stopwatch.GetTimestamp();
            for(int rep=0;rep<32;rep++)for(int i=0;i<n;i++)sink+=Rms(a[i],b[i]);
            finish=Stopwatch.GetTimestamp();Console.WriteLine((Micros(start,finish)/(32*n)).ToString("R"));
        }
        GC.KeepAlive(sink);
    }
}
