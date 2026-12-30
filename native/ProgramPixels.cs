using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Text;
using System.Web.Script.Serialization;
using Map=System.Collections.Generic.Dictionary<string,object>;

// Both browser and frame-only workers receive exactly the same byte protocol.
// A reference can only denote the immediately preceding full image in one stage.
sealed class ProgramPixels {
    readonly JavaScriptSerializer json=new JavaScriptSerializer{MaxJsonLength=8*1024*1024,RecursionLimit=64};
    readonly BinaryReader input=new BinaryReader(Console.OpenStandardInput());
    readonly UTF8Encoding utf8=new UTF8Encoding(false,true);
    CanvasPixels previous;int previousIndex=-1;bool previousRaw;
    internal long Bytes;internal int Pictures,Identical;
    // Only the encoded PNG is transient. CanvasPixels owns the decoded
    // pixels before the next packet is read; old observations stay immutable.
    byte[] pngBuffer;int validPngBytes,bufferGrows,bufferHits;long bufferedBytes;
    readonly ProgramMachine.Durations packetRead=new ProgramMachine.Durations();
    internal void Write(object value){Console.WriteLine(json.Serialize(value));Console.Out.Flush();}
    internal Map Read(int turn,bool image,out byte[] bytes){
        int hn=input.ReadInt32(),count=input.ReadInt32();
        if(hn<2||hn>128000||count<0||count>4194304||!image&&count!=0)throw new InvalidDataException();
        var header=input.ReadBytes(hn);if(header.Length!=hn)throw new EndOfStreamException();
        var msg=json.Deserialize<Map>(utf8.GetString(header));
        if((int)msg["turn"]!=turn)throw new InvalidDataException();
        validPngBytes=0;
        if(count==0){bytes=Array.Empty<byte>();return msg;}
        long at=System.Diagnostics.Stopwatch.GetTimestamp();
        if(!msg.ContainsKey("bgrx")&&count>=32768){
            if(pngBuffer==null||pngBuffer.Length<count){
                int capacity=32768;while(capacity<count)capacity*=2;
                pngBuffer=new byte[capacity];bufferGrows++;
            }else bufferHits++;
            int got=0;
            while(got<count){
                int n=input.Read(pngBuffer,got,count-got);if(n<=0)throw new EndOfStreamException();
                got+=n;
            }
            bytes=pngBuffer;validPngBytes=count;bufferedBytes+=count;
        }else{
            bytes=input.ReadBytes(count);if(bytes.Length!=count)throw new EndOfStreamException();
        }
        packetRead.Note((int)Math.Min(int.MaxValue,(System.Diagnostics.Stopwatch.GetTimestamp()-at)*1000000.0/System.Diagnostics.Stopwatch.Frequency));
        Bytes+=count;return msg;
    }
    readonly ProgramMachine.Durations decoded=new ProgramMachine.Durations(),reused=new ProgramMachine.Durations();
    internal object Timing(){return new{decodeUs=decoded.Describe(),reuseUs=reused.Describe(),packetReadUs=packetRead.Describe(),
        pngBuffer=new{capacity=pngBuffer==null?0:pngBuffer.Length,grows=bufferGrows,hits=bufferHits,bytes=bufferedBytes}};}
    internal CanvasPixels Decode(Map msg,byte[] bytes,int index,bool patch){
        long at=System.Diagnostics.Stopwatch.GetTimestamp();
        var image=DecodeImage(msg,bytes,index,patch);
        long ticks=System.Diagnostics.Stopwatch.GetTimestamp()-at;
        (bytes.Length==0?reused:decoded).Note((int)Math.Min(int.MaxValue,ticks*1000000.0/System.Diagnostics.Stopwatch.Frequency));
        return image;
    }
    CanvasPixels DecodeImage(Map msg,byte[] bytes,int index,bool patch){
        int width=(int)msg["width"],height=(int)msg["height"];object same;
        if(width<20||height<20||width>2560||height>1600)throw new ProgramMachine.Fault("resize");
        if((msg.ContainsKey("offset")||msg.ContainsKey("ranges"))&&(!msg.ContainsKey("bgrx")||bytes.Length==0))throw new InvalidDataException();
        if(bytes.Length==0){
            if(patch||!msg.TryGetValue("same",out same)||!true.Equals(same)||previous==null||previousIndex!=index||
               previous.ClientWidth!=width||previous.ClientHeight!=height)throw new ProgramMachine.Fault("frame-reference");
            Identical++;Pictures++;return new CanvasPixels(previous);
        }
        if(bytes.Length<33||msg.ContainsKey("same"))throw new InvalidDataException();
        if(msg.ContainsKey("bgrx")){
            if(!true.Equals(msg["bgrx"])||patch||width>1280||height>900)throw new InvalidDataException();
            object offset,ranges;
            if(msg.TryGetValue("ranges",out ranges)){
                var list=ranges as System.Collections.IList;
                if(list==null||list.Count<4||list.Count>height*2||list.Count%2!=0||msg.ContainsKey("offset")||
                    !previousRaw||previous==null||previousIndex!=index||previous.Width!=width||previous.Height!=height)
                    throw new InvalidDataException();
                int end=0,total=0,stride=width*4;var edits=new int[list.Count];
                for(int i=0;i<list.Count;i+=2){
                    if(!(list[i] is int)||!(list[i+1] is int))throw new InvalidDataException();
                    int start=(int)list[i],size=(int)list[i+1];
                    if(start<end||start%stride!=0||size<=0||size%stride!=0||size>bytes.Length-total||
                        start>stride*height-size)throw new InvalidDataException();
                    edits[i]=start;edits[i+1]=size;end=start+size;total+=size;
                }
                if(total!=bytes.Length)throw new InvalidDataException();
                previous=new CanvasPixels(previous,bytes,edits);
            }else if(msg.TryGetValue("offset",out offset)){
                if(!previousRaw||previous==null||previousIndex!=index||previous.Width!=width||previous.Height!=height||
                    !(offset is int)||(int)offset<0||(int)offset%(4*width)!=0||bytes.Length%(4*width)!=0||
                    (int)offset>4*width*height-bytes.Length)throw new InvalidDataException();
                // Never overwrite observations still held by a guard or a pending action.
                previous=new CanvasPixels(previous,bytes,(int)offset);
            }else previous=new CanvasPixels(bytes,width,height);
            Pictures++;previousIndex=index;previousRaw=true;return previous;
        }
        int length=Object.ReferenceEquals(bytes,pngBuffer)?validPngBytes:bytes.Length;
        if(length<33||length>bytes.Length)throw new InvalidDataException();
        using(var src=new MemoryStream(bytes,0,length,false))using(var bitmap=new Bitmap(src)){
            if(bitmap.Width!=width||bitmap.Height!=height||bitmap.RawFormat.Guid!=ImageFormat.Png.Guid)throw new ProgramMachine.Fault("png");
            var frame=new CanvasPixels(bitmap);Pictures++;
            if(!patch){previous=frame;previousIndex=index;previousRaw=false;}
            return frame;
        }
    }
}
