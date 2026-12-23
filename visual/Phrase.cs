using System;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Text;
using System.Web.Script.Serialization;

internal static class Phrase {
    private sealed class Request {public string text {get;set;} public string jpeg {get;set;}}
    static Rectangle[] Match(Bitmap source,Rectangle area,string phrase){
        using(var slice=source.Clone(area,System.Drawing.Imaging.PixelFormat.Format32bppArgb))
        using(var frame=new SightFrame(new Bitmap(slice,area.Width*2,area.Height*2),area.Width,area.Height)){
            return frame.Find(phrase).GetAwaiter().GetResult().Select(r=>Rectangle.FromLTRB(
                area.X+r.Left/2,area.Y+r.Top/2,area.X+(r.Right+1)/2,area.Y+(r.Bottom+1)/2)).ToArray();
        }
    }
    [MTAThread] static int Main(){
        Console.InputEncoding=new UTF8Encoding(false);
        try {
            var codec=new JavaScriptSerializer();
            var request=codec.Deserialize<Request>(Console.ReadLine());
            using(var stream=new MemoryStream(Convert.FromBase64String(request.jpeg)))
            using(var source=new Bitmap(stream)){
                if(source.Width>640||source.Height>400||request.text.Length>32)return 2;
                var hits=Match(source,new Rectangle(Point.Empty,source.Size),request.text).ToList();
                if(hits.Count==0){
                    // OCR can combine separate lines on a sparse page. Overlap the strips
                    // and count the same word once if its center lies in both strips.
                    int h=source.Height*3/5;
                    foreach(int y in new[]{0,source.Height-h}){
                        foreach(var hit in Match(source,new Rectangle(0,y,source.Width,h),request.text)){
                            if(!hits.Any(r=>r.Contains(hit.X+hit.Width/2,hit.Y+hit.Height/2)))hits.Add(hit);
                        }
                    }
                }
                var rows=hits.Take(2).Select(r=>new[]{r.Left,r.Top,r.Right,r.Bottom}).ToArray();
                Console.WriteLine(codec.Serialize(rows));return 0;
            }
        } catch(Exception){return 1;}
    }
}
