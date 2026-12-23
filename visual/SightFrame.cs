using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using Windows.Storage.Streams;
using System.Security.Cryptography;
using System.Threading.Tasks;
using Windows.Graphics.Imaging;
using Windows.Media.Ocr;

// The only recognition inputs are the captured pixels and an exact visible phrase.
internal sealed class SightFrame : IDisposable {
    internal readonly Bitmap Image;
    internal readonly string Revision;
    internal readonly bool Usable;
    readonly byte[] pixels;
    internal readonly int Width,Height;
    internal readonly string Geometry;
    internal void Write(Stream stream,Rectangle seed){
        using(var wire=new BinaryWriter(stream,System.Text.Encoding.UTF8,true)){
            wire.Write(Width);wire.Write(Height);wire.Write(seed.X);wire.Write(seed.Y);
            wire.Write(seed.Width);wire.Write(seed.Height);wire.Write(pixels);wire.Flush();
        }
    }

    internal SightFrame(Bitmap image,int originalWidth,int originalHeight){
        Image=image;Width=image.Width;Height=image.Height;
        Geometry=originalWidth+"x"+originalHeight+"/"+Width+"x"+Height;
        var data=image.LockBits(new Rectangle(Point.Empty,image.Size),ImageLockMode.ReadOnly,PixelFormat.Format32bppArgb);
        try{
            pixels=new byte[image.Width*4*image.Height];
            for(int y=0;y<image.Height;y++)Marshal.Copy(IntPtr.Add(data.Scan0,y*data.Stride),pixels,y*image.Width*4,image.Width*4);
        }finally{image.UnlockBits(data);}
        int lo=255,hi=0;
        for(int i=0;i<pixels.Length;i+=4){
            int light=(pixels[i]+2*pixels[i+1]+pixels[i+2])/4;
            lo=Math.Min(lo,light);hi=Math.Max(hi,light);pixels[i+3]=255;
        }
        Usable=hi-lo>=24;
        using(var hash=SHA256.Create())Revision=Geometry+":"+Convert.ToBase64String(hash.ComputeHash(pixels));
    }

    internal string Jpeg(){
        using(var buffer=new MemoryStream()){Image.Save(buffer,ImageFormat.Jpeg);return Convert.ToBase64String(buffer.ToArray());}
    }

    static bool Han(char c){return c>=0x3400 && c<=0x9fff;}
    static string Normalize(string s){
        var result=new System.Text.StringBuilder();
        foreach(char c in s.Trim()){
            if(Char.IsWhiteSpace(c)){if(result.Length>0 && result[result.Length-1]!=' ')result.Append(' ');continue;}
            if(Han(c) && result.Length>=2 && result[result.Length-1]==' ' && Han(result[result.Length-2]))result.Length--;
            result.Append(c);
        }
        return result.ToString();
    }

    internal async Task<Rectangle[]> Find(string text){
        if(!Usable || String.IsNullOrWhiteSpace(text))return new Rectangle[0];
        string query=Normalize(text);
        var engine=OcrEngine.TryCreateFromUserProfileLanguages();
        if(engine==null)throw new InvalidOperationException("No Windows OCR language available");
        using(var writer=new DataWriter()){
            writer.WriteBytes(pixels);
            using(var bitmap=SoftwareBitmap.CreateCopyFromBuffer(writer.DetachBuffer(),BitmapPixelFormat.Bgra8,
                Width,Height,BitmapAlphaMode.Ignore)){
                var work=engine.RecognizeAsync(bitmap);
                var done=new TaskCompletionSource<OcrResult>(TaskCreationOptions.RunContinuationsAsynchronously);
                work.Completed=(op,status)=>{
                    try{done.TrySetResult(op.GetResults());}
                    catch(Exception error){done.TrySetException(error);}
                };
                var result=await done.Task.ConfigureAwait(false);
                var hits=new List<Rectangle>();
                foreach(var line in result.Lines){
                    var words=line.Words;
                    for(int i=0;i<words.Count;i++){
                        string phrase="";Rectangle box=Rectangle.Empty;
                        for(int j=i;j<words.Count;j++){
                            var w=words[j];var b=w.BoundingRect;
                            var rect=Rectangle.FromLTRB((int)b.Left,(int)b.Top,(int)Math.Ceiling(b.Right),(int)Math.Ceiling(b.Bottom));
                            if(j!=i && rect.Left-box.Right>Math.Max(12,rect.Height))break;
                            phrase=Normalize(phrase+" "+w.Text);
                            box=j==i?rect:Rectangle.Union(box,rect);
                            if(String.Equals(phrase,query,StringComparison.OrdinalIgnoreCase)){hits.Add(box);break;}
                            if(phrase.Length>=query.Length)break;
                        }
                    }
                }
                return hits.ToArray();
            }
        }
    }
    public void Dispose(){Image.Dispose();}
}
