using System;
using System.Diagnostics;
using System.Collections.Generic;
using System.Web.Script.Serialization;

class TextureSamples {
    const int W=640,H=360;
    // Ordinary synthetic vertical strokes / tiled material. No ID strip or capture metadata.
    static byte[] Input(int seed,int change){
        var pixels=new byte[4*W*H];var rng=new Random(31500+seed);
        int cell=10+seed%13;
        for(int y=0;y<H;y++)for(int x=0;x<W;x++){
            int pos=(y*W+x)*4;
            bool inside=x>=W/2&&y>=H/2;
            int v=inside?(((x/cell+y/(cell+1)+seed)%2==0)?62:180):96;
            if(change==1)v+=21;
            if(change==2)v+=rng.Next(-6,7);
            if(change==3&&!inside)v=18;
            if(change==4&&inside)v=126;
            if(change==5&&inside)v=242-v;
            if(change==6&&inside&&x<3*W/4)v=93;
            if(change==7&&inside&&x<W/2+6)v=36;
            if(change==8&&inside)v=(((x+2)/cell+y/(cell+1)+seed)%2==0)?62:180;
            pixels[pos]=pixels[pos+1]=pixels[pos+2]=(byte)v;pixels[pos+3]=255;
        }
        return pixels;
    }
    static void Main(){
        var rows=new List<object>();var area=new[]{500,500,1000,1000};
        for(int s=0;s<32;s++){
            var guard=new TextureGuard(area);byte[] orig=Input(s,0);
            string start=guard.Check(orig,W,H);if(start!="ok")throw new Exception("baseline");
            for(int k=0;k<=8;k++){
                var bytes=Input(s,k);string result=guard.Check(bytes,W,H);
                var clock=Stopwatch.StartNew();for(int n=0;n<200;n++)guard.Check(bytes,W,H);clock.Stop();
                if(guard.Check(orig,W,H)!="ok")throw new Exception("baseline moved");
                rows.Add(new{seed=s,variant=k,result,us=clock.Elapsed.TotalMilliseconds*5});
            }
            var blank=new TextureGuard(area);if(blank.Check(Input(s,4),W,H)!="flat"||blank.Check(orig,W,H)!="ok")throw new Exception("blank");
        }
        Console.WriteLine(new JavaScriptSerializer().Serialize(rows));
    }
}
