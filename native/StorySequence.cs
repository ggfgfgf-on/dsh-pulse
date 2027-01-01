using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading.Tasks;

sealed partial class StoryClip {
    internal const int PageCells=16, SinglePageMs=12000;
    internal const long SafeInteger=9007199254740991L;
    internal readonly PageStore sequence;
    internal volatile bool finishing;

    // Partition a finite budget over the whole recording. An open-ended capture
    // repeats the same plan every eight seconds. No virtual list of future pages.
    internal struct Span {
        internal long start,end;internal int limit;
        internal static Span At(long time,long duration,long cells){
            long cycle=duration==0?8000:duration;
            long offset=duration==0?time/8000*8000:0;
            long count=Math.Min(cells,cycle/Period);
            long pages=Math.Max((count+PageCells-1)/PageCells,Math.Min(count,(cycle+7999)/8000));
            long index=(long)Math.Floor((decimal)(time-offset)*pages/cycle);
            // Decimal arithmetic keeps millisecond boundaries exact for long timelines.
            return new Span{
                start=offset+(long)Math.Ceiling((decimal)index*cycle/pages),
                end=offset+(long)Math.Ceiling((decimal)(index+1)*cycle/pages),
                limit=(int)((long)((decimal)(index+1)*count/pages)-(long)((decimal)index*count/pages))
            };
        }
    }

    // Only selected JPEGs go to the private seekable spool. Sheets are rendered
    // on demand, never streamed to the model simply because capture is running.
    internal sealed class PageStore:IDisposable {
        readonly List<long> offsets=new List<long>();
        FileStream file;bool closed;long cells;
        internal int Count{get{lock(offsets)return offsets.Count;}}
        internal object Append(StoryClip clip,Span span,Overview pool,int width,int height,long count,double gap){
            var selected=SelectWide(pool.frames,span.limit);clip.Check();
            lock(offsets){
                if(closed)throw new OperationCanceledException();
                if(file==null)file=new FileStream(Path.Combine(Path.GetTempPath(),"pulse-story-"+Guid.NewGuid().ToString("N")),
                    FileMode.CreateNew,FileAccess.ReadWrite,FileShare.None,65536,FileOptions.DeleteOnClose);
                long position=file.Seek(0,SeekOrigin.End),offset=cells;
                using(var writer=new BinaryWriter(file,System.Text.Encoding.UTF8,true)){
                    writer.Write(offset);writer.Write(width);writer.Write(height);writer.Write(selected.Length);
                    foreach(var frame in selected){
                        writer.Write(frame.at);writer.Write(frame.extra);
                        writer.Write(frame.image.Length);writer.Write(frame.image);
                    }
                }
                offsets.Add(position);cells+=selected.Length;
                return new{kind="story-page",id=clip.epoch,source=clip.token,page=offsets.Count,offset,width,height,
                    startMs=span.start,endMs=span.end,cellLimit=span.limit,count,reusedFrames=pool.reused,candidates=pool.frames.Count,
                    firstMs=Math.Round(pool.frames[0].at,2),lastMs=Math.Round(pool.frames.Last().at,2),maxGapMs=Math.Round(gap,2),
                    cells=selected.Select((s,i)=>new{cell=offset+i+1,atMs=Math.Round(s.at,2),readyMs=Math.Round(s.ready,2),
                        s.changeRegion,role=s.extra?"change":"context"}).ToArray()};
            }
        }
        internal byte[] Image(int page,int cell){
            Shot[] list=null;int w,h;long offset;
            try{
                lock(offsets){
                    if(closed||page<1||page>offsets.Count)throw new ArgumentOutOfRangeException();
                    file.Position=offsets[page-1];
                    using(var reader=new BinaryReader(file,System.Text.Encoding.UTF8,true)){
                        offset=reader.ReadInt64();w=reader.ReadInt32();h=reader.ReadInt32();
                        int count=reader.ReadInt32();if(cell<0||cell>count)throw new ArgumentOutOfRangeException();
                        list=new Shot[count];
                        for(int i=0;i<count;i++){
                            double at=reader.ReadDouble();bool extra=reader.ReadBoolean();int bytes=reader.ReadInt32();
                            if(cell>0 && cell!=i+1){file.Seek(bytes,SeekOrigin.Current);continue;}
                            var data=reader.ReadBytes(bytes);if(data.Length!=bytes)throw new EndOfStreamException();
                            if(cell>0)return data;
                            list[i]=new Shot{at=at,extra=extra,image=data};
                        }
                    }
                }
                return ComposeWide(list,w,h,page,offset);
            }finally{if(list!=null)foreach(var frame in list)if(frame!=null)frame.Release();}
        }
        public void Dispose(){
            lock(offsets){closed=true;offsets.Clear();if(file!=null){file.Dispose();file=null;}}
        }
    }

    // At most one completed pool is processed alongside the next acquisition.
    // Frames are timed against the first capture, including any real gaps.
    internal void RecordPages(Action<object> send){
        if(sequence==null)throw new InvalidOperationException();
        var span=Span.At(0,durationMs,cellLimit);var pool=new Overview(new List<Shot>());
        long count=0;double nextProgress=1500,gap=0,previous=-1;int width=0,height=0;
        Task job=Task.CompletedTask;
        Action flush=()=>{
            if(count==0)return;
            job.GetAwaiter().GetResult();Check();
            var batch=pool;var range=span;long captured=count;double maxGap=gap;int w=width,h=height;
            pool=new Overview(new List<Shot>());count=0;gap=0;
            job=Task.Run(()=>{
                try{
                    Check();var notice=sequence.Append(this,range,batch,w,h,captured,maxGap);
                    Check();send(notice);
                }finally{foreach(var s in batch.frames)s.Release();}
            });
        };
        try{
            Capture((shot,w,h)=>{
                width=w;height=h;
                if(shot.at>=span.end){flush();span=Span.At((long)shot.at,durationMs,cellLimit);}
                if(previous>=0)gap=Math.Max(gap,shot.at-previous);
                previous=shot.at;pool.Add(shot);count++;
                if(shot.at>=nextProgress){
                    nextProgress=shot.at+1500;send(new{kind="story-progress",id=epoch,source=token,atMs=Math.Round(shot.at,2)});
                }
                return true;
            });
            if(finishing)span.end=Math.Min(span.end,(long)Math.Ceiling(Now()-origin));
            flush();job.GetAwaiter().GetResult();Check();
            if(sequence.Count==0)throw new InvalidOperationException("empty");
        }finally{
            foreach(var s in pool.frames)s.Release();
            job.GetAwaiter().GetResult();
        }
    }
}
