using System;
using System.Linq;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;

// Exercise the lossless store separately from the window capture clock.
class StoreCheck {
    static void Verify(bool ok,string label){if(!ok)throw new Exception(label);}
    static void Main(){
        var cache=new StoryDetail();
        using(var b=new Bitmap(1536,807,PixelFormat.Format32bppRgb)){
            using(var g=Graphics.FromImage(b))g.Clear(Color.Black);
            var initial=cache.Capture(b);int first=cache.bytes;
            var copy=cache.Capture(b);Verify(cache.bytes==first && initial[2]==copy[2],"static");
            b.SetPixel(1535,806,Color.Orange);var change=cache.Capture(b);
            Verify(cache.bytes-first==1536*4*7 && change.Last()!=initial.Last(),"last partial band");
            b.SetPixel(1400,32,Color.Red);var next=cache.Capture(b);
            Verify(next[2]!=change[2] && next.Last()==change.Last(),"single pixel");
            using(var a=new Bitmap(new MemoryStream(cache.Crop(initial,new int[]{1531,804,1536,807}))))
            using(var c=new Bitmap(new MemoryStream(cache.Crop(change,new int[]{1531,804,1536,807})))){
                Verify(c.GetPixel(4,2).R==255 && a.GetPixel(4,2).R==0,"history mutated");
            }
            for(int j=0;j<25;j++){
                using(var g=Graphics.FromImage(b))g.Clear(Color.FromArgb(50+j,70,80));
                int before=cache.bytes;var bands=cache.Capture(b);
                if(bands==null){Verify(before==cache.bytes,"partial commit");break;}
            }
            Verify(cache.bytes<=64*1024*1024 && cache.omitted==1,"capacity");
            cache.Retain(new[]{new StoryClip.Shot{bands=next}});
            Verify(change[2].All(v=>v==0) && next[2].Any(v=>v!=0),"release unused");
            cache.Retain(null);Verify(next.All(a=>a.All(v=>v==0)),"release retained");
            Console.WriteLine("PASS: unchanged bands, edge + single pixel, crop identity, bounded fallback, clearing. Peak data bytes: "+cache.bytes);
        }
    }
}
