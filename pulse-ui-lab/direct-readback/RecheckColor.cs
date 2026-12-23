using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Diagnostics;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Web.Script.Serialization;

internal static class RecheckColor {
    static readonly Color[] palette={Color.Crimson,Color.DarkOrange,Color.Yellow,Color.LimeGreen,Color.Cyan,Color.RoyalBlue,Color.BlueViolet,Color.HotPink};
    static readonly string[] names={"red","orange","yellow","green","cyan","blue","purple","pink"};
    static byte[] Draw(int i,int n,int kind,out int w,out int h){
        var random=new Random(296900+1000*i+37*n+kind);w=352+32*(n%3);h=208+32*(n%2);
        using(var image=new Bitmap(w,h,PixelFormat.Format32bppRgb)){
            using(var g=Graphics.FromImage(image))using(var a=new SolidBrush(palette[i]))using(var other=new SolidBrush(palette[(i+3)%8])){
                var size=16+random.Next(48);g.Clear(Color.FromArgb(16+n,24,34));
                g.FillEllipse(other,148,25,58,58);
                if(kind==0)for(int j=0;j<n+4;j++)g.FillRectangle(a,random.Next(4,w-4),random.Next(5,h-5),1,1);
                if(kind==1||kind==2)g.FillEllipse(a,30,50,size,size);
                if(kind==2)g.FillEllipse(a,242,64,size,size);
                if(kind==3)g.FillRectangle(a,40,70,size,size);
                if(kind==4)for(int q=0;q<120;q++)g.FillRectangle(a,random.Next(w-2),random.Next(h-2),1,1);
                if(kind==5)g.FillRectangle(a,34,76,13,13);
            }
            byte[] bytes=new byte[w*h*4];var m=image.LockBits(new Rectangle(0,0,w,h),ImageLockMode.ReadOnly,PixelFormat.Format32bppRgb);
            try{Marshal.Copy(m.Scan0,bytes,0,bytes.Length);}finally{image.UnlockBits(m);}return bytes;
        }
    }
    static double Us(long before){return (Stopwatch.GetTimestamp()-before)*1e6/Stopwatch.Frequency;}
    static void Main(){
        var rows=new List<object>();
        for(int i=0;i<names.Length;i++)for(int n=0;n<10;n++)for(int k=0;k<6;k++){
            int w,h;var data=Draw(i,n,k,out w,out h);string[] colors={names[i]},shapes={"circle"};
            var first=new PreviousColors(colors,shapes,true);var next=new FastColors(colors,shapes,true);
            PreviousColors.Item[] a=null;FastColors.Item[] b=null;double[] p=new double[8],q=new double[8];
            for(int pass=0;pass<=8;pass++)for(int j=0;j<2;j++){
                long begin=Stopwatch.GetTimestamp();
                if((pass+i+n+j)%2==0){var why=first.Analyze(data,w,h,pass,out a);if(why!=null)throw new Exception(why);if(pass>0)p[pass-1]=Us(begin);}
                else{var why=next.Analyze(data,w,h,pass,out b);if(why!=null)throw new Exception(why);if(pass>0)q[pass-1]=Us(begin);}
            }
            string expected=k==1?"present":k==2?"ambiguous":"absent";
            if(a[0].state!=b[0].state)throw new InvalidOperationException("state mismatch");
            if(b[0].region!=null&&String.Join(",",a[0].region)!=String.Join(",",b[0].region))throw new InvalidOperationException("region mismatch");
            Array.Sort(p);Array.Sort(q);rows.Add(new{color=names[i],seed=n,kind=k,expected,actual=b[0].state,screened=next.Screened,old=(p[3]+p[4])/2,current=(q[3]+q[4])/2});
        }
        Console.WriteLine(new JavaScriptSerializer{MaxJsonLength=2000000}.Serialize(rows));
    }
}
