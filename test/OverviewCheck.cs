using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Web.Script.Serialization;

static class OverviewCheck {
    static void Require(bool ok,string why){if(!ok)throw new Exception(why);}
    static byte[] jpeg;
    static StoryClip.Shot Frame(int at,int tone,bool local=false){
        var grid=Enumerable.Repeat(Color.FromArgb(tone,tone,tone).ToArgb(),64*36).ToArray();
        if(local)for(int i=0;i<4;i++)for(int j=0;j<4;j++)grid[(8+i)*64+20+j]=Color.Gold.ToArgb();
        return new StoryClip.Shot{at=at,ready=at+1,grid=grid,image=(byte[])jpeg.Clone()};
    }
    static void Main(){
        using(var image=new Bitmap(256,144))using(var stream=new MemoryStream()){
            image.Save(stream,ImageFormat.Jpeg);jpeg=stream.ToArray();
        }
        var frames=Enumerable.Range(0,750).Select(i=>Frame(16*i,32)).ToList();
        Require(StoryClip.SelectWide(frames,16).Length==1,"static view repeated");
        var pool=new StoryClip.Overview(new List<StoryClip.Shot>());
        for(int i=0;i<750;i++){
            var f=Frame(i*16,i<300?37:110,i==125||i==528);pool.Add(f);
            Require(pool.frames.Count<=240 && pool.bytes<=32*1024*1024,"unbounded");
        }
        var selected=StoryClip.SelectWide(pool.frames,12);
        Require(selected[0].at==0 && selected.Last().at==11984,"endpoints lost");
        Require(selected.Any(s=>s.at==2000)&&selected.Any(s=>s.at==8448),"short local changes lost");
        var repeated=new[]{0,1,0,1}.Select((n,i)=>Frame(1000*i,32+160*n)).ToList();
        Require(StoryClip.SelectWide(repeated,4).Length==4,"return transition lost");
        var jump=new StoryClip.Overview(new List<StoryClip.Shot>());
        for(int i=0;i<90;i++)jump.Add(Frame(i*40,i<45?25:217));
        var edges=StoryClip.SelectWide(jump.frames,8);
        Require(edges.Any(s=>s.at==1760) && edges.Any(s=>s.at==1800),"both sides of a jump");
        // A timestamp can advance before the new picture arrives.
        var held=new[]{Frame(0,77),Frame(200,65),Frame(500,35),Frame(1490,35),Frame(1500,215),Frame(1750,215)}.ToList();
        var preserved=StoryClip.SelectWide(held,4);
        Require(preserved.Any(s=>s.at==500) && preserved.Any(s=>s.at==1500),"stable before and after");
        var pressure=new StoryClip.Overview(new List<StoryClip.Shot>());
        for(int i=0;i<250;i++)pressure.Add(Frame(i*24,i==170?180:i<145?34:75,i==56));
        var cases=StoryClip.SelectWide(pressure.frames,8);
        Require(cases.Any(c=>c.at==56*24)&&cases.Any(c=>c.at==170*24),"missed sparse flash at a jump");
        var bursts=new StoryClip.Overview(new List<StoryClip.Shot>());
        for(int i=0;i<240;i++)bursts.Add(Frame(33*i,i==33||i==182?240:i<120?28:80));
        var sparse=StoryClip.SelectWide(bursts.frames,4);
        Require(sparse.Length==4 && sparse[1].at==33*33 && sparse[2].at==182*33,"flash vs. stable transition");
        var motion=new StoryClip.Overview(new List<StoryClip.Shot>());
        for(int i=0;i<500;i++){var f=Frame(i*16,(i*37)%255);motion.Add(f);}
        var movie=StoryClip.SelectWide(motion.frames,16);
        Require(movie.Length<=16 && movie.First().at==0 && movie.Last().at==7984,"motion cap");
        Require(movie.Zip(movie.Skip(1),(a,b)=>a.at<b.at).All(x=>x),"timestamps must increase");
        var big=new StoryClip.Overview(new List<StoryClip.Shot>());
        for(int i=0;i<54;i++){var f=Frame(i*16,i*31%255);f.image=new byte[760000];big.Add(f);}
        Require(big.bytes<=32*1024*1024 && big.frames.Last().at==848 && big.frames.First().at==0,"byte pressure lost tail");
        var page=new[]{0,1120,2400,3560,3700,3800,3900,4050,4170,4300,4500,4680,4890,6110,7190,7980}.Select(t=>Frame(t,60)).ToArray();
        foreach(int count in Enumerable.Range(1,16))foreach(var size in new[]{new Size(1024,576),new Size(380,720),new Size(720,720)}){
            var cells=page.Take(count).ToArray();var layout=StoryClip.LayoutWide(cells,size.Width,size.Height);
            Require(layout.Length==count && layout.All(r=>r.Left>=0 && r.Top>=50 && r.Right<=1440 && r.Bottom<=990),"layout off page");
            for(int i=1;i<count;i++)Require(layout[i].Top>layout[i-1].Bottom+26 || (layout[i].Top==layout[i-1].Top && layout[i].Left>layout[i-1].Right),"overlap");
        }
        var png=StoryClip.ComposeWide(page,1024,576);using(var stream=new MemoryStream(png))using(var img=Image.FromStream(stream))
            Require(img.Width<=1440 && img.Height<=1000,"large PNG");
        var clip=new StoryClip(4,"self",null,false,false,false,false,false,false,12000,16);
        Require(clip.wide && clip.durationMs==12000 && clip.cellLimit==16,"profile");
        long to=0;int total=0,pages=0;
        while(to<95000){var s=StoryClip.Span.At(to,95000,137);
            Require(s.start==to && s.end>to && s.limit>0 && s.limit<=16,"span boundary");
            total+=s.limit;pages++;to=s.end;
        }
        Require(to==95000 && total==137 && pages>=9,"lost requested budget");
        var future=StoryClip.Span.At(86400000,0,29);
        Require(future.start==86400000 && future.end>future.start && future.limit<=16,"continuous rollover");
        Require(StoryClip.SelectWide(held,1).Single()==held.Last(),"single snapshot");
        var streaming=new StoryClip(9,"paged",null,false,false,false,false,false,false,0,24,true);
        var store=streaming.sequence;
        using(store){
            var overview=new StoryClip.Overview(new List<StoryClip.Shot>());
            foreach(var shot in page)overview.Add(shot);
            var span=new StoryClip.Span{start=0,end=8000,limit=16};
            for(int p=0;p<3;p++)store.Append(streaming,span,overview,256,144,16,90);
            Require(store.Count==3,"lost page");
            Require(store.Image(3,0)[0]==137 && store.Image(1,1).SequenceEqual(page[0].image),"rewind");
            try{store.Image(4,1);throw new Exception("read unpublished page");}catch(ArgumentOutOfRangeException){}
        }
        Require(store.Count==0,"history retained");
        try{store.Image(1,1);throw new Exception("read after clear");}catch(ArgumentOutOfRangeException){}
        foreach(int[] p in new[]{new[]{-1000,12},new[]{0,8},new[]{2200,6},new[]{3000,0}}){
            try{new StoryClip(4,"self",null,false,false,false,false,false,false,p[0],p[1]);throw new Exception("accepted invalid profile");}catch(ArgumentException){}
        }
        try{new StoryClip(4,"self",null,true,false,false,false,false,false,8000,12);throw new Exception("detail conflict");}catch(ArgumentException){}
        Console.WriteLine(new JavaScriptSerializer().Serialize(new{ok=true,candidates=pool.frames.Count,events=selected.Length}));
    }
}
