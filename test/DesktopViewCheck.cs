using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;

// Synthetic displays only: this test must never read the real desktop.
static class DesktopViewCheck {
    static KeyValuePair<long,Rectangle> Monitor(long id,int x,int y,int w,int h){
        return new KeyValuePair<long,Rectangle>(id,new Rectangle(x,y,w,h));
    }
    static void Expect(bool ok){if(!ok)throw new Exception("desktop scope invariant");}
    static void Denied(Action read){
        try{read();}catch(OperationCanceledException){return;}catch(InvalidOperationException){return;}
        throw new Exception("unexpected read");
    }
    public static void Main(){
        var left=Monitor(1,-800,0,800,600);var right=Monitor(2,0,-100,1600,900);
        var pair=new[]{left,right};int copies=0;
        Func<DesktopView> layout=()=>new DesktopView(pair,null,null);
        Func<Rectangle,Bitmap> copy=rect=>{
            Expect(rect==new Rectangle(-800,-100,2400,900));copies++;
            var image=new Bitmap(rect.Width,rect.Height,PixelFormat.Format32bppRgb);
            using(var g=Graphics.FromImage(image)){g.Clear(Color.Red);g.FillRectangle(Brushes.Blue,800,0,1600,900);}
            return image;
        };
        var view=new DesktopView(pair,layout,copy);
        Denied(()=>view.Read(()=>false));Expect(copies==0);
        Array.Reverse(pair);var frame=view.Read(()=>true);
        Expect(frame.Width==1280&&frame.Height==480&&frame.ClientWidth==2400&&frame.ClientHeight==900);
        Expect((frame.ColorData[60*frame.Width+10]&0xffffff)==0xff0000);
        Expect((frame.ColorData[60*frame.Width+1100]&0xffffff)==0xff);
        Expect(Convert.FromBase64String(frame.Jpeg()).Length>32);
        pair[0]=Monitor(3,0,-100,1600,900);Denied(()=>view.Read(()=>true));Expect(copies==1);
        pair[0]=right;bool active=true;
        var canceled=new DesktopView(pair,layout,r=>{active=false;return copy(r);});
        Denied(()=>canceled.Read(()=>active));Expect(copies==2);
        var changed=new DesktopView(pair,layout,r=>{pair[0]=Monitor(2,0,0,1600,900);return copy(r);});
        Denied(()=>changed.Read(()=>true));Expect(copies==3);
        Denied(()=>new DesktopView(new KeyValuePair<long,Rectangle>[0],null,null));
        Denied(()=>new DesktopView(new[]{Monitor(1,0,0,19000,19000)},null,null));
        Console.WriteLine("desktop fixture ok");
    }
}
