// Feeds only deterministic lab samples through the existing PCM line protocol. No audio device APIs.
using System;
using System.IO;
using System.Threading;
using System.Diagnostics;
using System.Globalization;
class PairLab {
  static long T(){return (long)(Stopwatch.GetTimestamp()*10000000.0/Stopwatch.Frequency);}
  static void Send(string line){Console.WriteLine(line);Console.Out.Flush();}
  static double Sound(int i){return .12*Math.Sin(i*.065+3*Math.Sin(i*.067))+.08*Math.Cos(.31*i+.003*Math.Sin(i*.32));}
  static int Main(string[] args){
    Thread.CurrentThread.CurrentCulture=CultureInfo.InvariantCulture;
    if(args.Length!=2||args[0]!="mic"||args[1].Length!=64)return 7;
    char mode=args[1][0];if("ABCDEF".IndexOf(mode)<0)return 8;
    byte[] payload=new byte[480*4];const long tick=100000;long origin=T();Send("ready "+origin);
    for(int packet=1;packet<=150;packet++){
      for(int i=0;i<480;i++){
        int t=(packet-1)*480+i;bool side=mode=='B'||(mode=='C'&&packet>10);
        short left=(short)(Sound(t)*32767),right=(short)(Sound(t-(side?12:0))*(mode=='D'?1.0:.91)*32767);
        if(mode=='E'){left=0;right=0;}
        payload[i*4]=(byte)left;payload[i*4+1]=(byte)(left>>8);payload[i*4+2]=(byte)right;payload[i*4+3]=(byte)(right>>8);
      }
      while(T()<origin+tick*packet)Thread.Sleep(1);
      Send("pcm "+(origin+tick*(packet-1))+" "+T()+" 0 "+(packet+(mode=='F'&&packet>5?1:0))+" "+(480*packet)+" "+Convert.ToBase64String(payload));
    }return 0;
  }
}
