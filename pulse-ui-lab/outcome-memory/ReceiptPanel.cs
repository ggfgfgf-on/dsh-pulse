using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.Globalization;
using System.IO;
using System.Text;
using System.Windows.Forms;
using System.Web.Script.Serialization;

sealed partial class Surface {
    public static Surface OnlyHere(ReceiptPanel f){
        return new Surface(f.Handle,Process.GetCurrentProcess().Id,f.Text);
    }
}

// No other application can be targeted. Only the exact synthetic form is captured.
sealed class ReceiptPanel:Form {
    string line;int seq,shift;Surface live;
    readonly JavaScriptSerializer json=new JavaScriptSerializer();
    readonly Font face=new Font("Segoe UI",11,FontStyle.Bold,GraphicsUnit.Pixel);
    protected override bool ShowWithoutActivation{get{return true;}}
    ReceiptPanel(){
        Text="Pulse · Synthetic requests";AutoScaleMode=AutoScaleMode.None;DoubleBuffered=true;
        ShowInTaskbar=false;FormBorderStyle=FormBorderStyle.None;ClientSize=new Size(384,300);
        StartPosition=FormStartPosition.Manual;Location=new Point(12,12);
    }
    void DrawFlag(Graphics g,int x,int y,int code){
        Color[] palette={Color.FromArgb(99,116,133),Color.FromArgb(241,175,53),Color.FromArgb(69,146,204),Color.FromArgb(30,191,161)};
        using(var ink=new SolidBrush(palette[code]))g.FillRectangle(ink,x,y,16,13);
    }
    protected override void OnPaint(PaintEventArgs e){
        var g=e.Graphics;g.Clear(Color.FromArgb(14,34,52));if(line==null)return;
        g.DrawString("REQUESTS",face,Brushes.White,10,8);g.FillRectangle(Brushes.White,204,9,8,8);
        for(int k=0;k<14;k++)g.FillRectangle((seq&(1<<k))>0?Brushes.White:Brushes.DimGray,218+11*k,9,7,8);
        var words=new[]{"no signal","updating","unchanged","matches"};
        var replies=new[]{"no reply","refused","applied"};
        for(int i=0;i<8;i++){
            int row=shift==0?i:7-i;int y=36+row*32;
            int state=line[i*2]-48;int reply=line[i*2+1]-48;
            g.DrawString("JOB 0"+(i+1),face,Brushes.Gainsboro,8,y+1);
            for(int k=0;k<4;k++)g.FillRectangle(((i+1)&(1<<k))!=0?Brushes.White:Brushes.DimGray,61+5*k,y+5,3,6);
            int x1=shift==0?96:232,x2=shift==0?232:96;
            DrawFlag(g,x1,y,state);DrawFlag(g,x2,y,reply==2?3:reply);
            g.DrawString(words[state],face,Brushes.White,x1+22,y);
            g.DrawString(replies[reply],face,Brushes.White,x2+22,y);
            g.DrawLine(Pens.DarkSlateGray,8,y+22,374,y+22);
        }
    }
    void ReadOnce(){
        var sw=Stopwatch.StartNew();Refresh();
        for(int attempt=0;attempt<12;attempt++){
            using(var view=live.Grab())using(var stream=new MemoryStream()){
                if(view.Size!=ClientSize)throw new Exception("geometry");
                int n=0;for(int k=0;k<14;k++)if(view.GetPixel(220+11*k,12).R>200)n|=1<<k;
                if(n!=seq || view.GetPixel(206,12).R<200){Refresh();continue;}
                view.Save(stream,ImageFormat.Png);
                Console.WriteLine(json.Serialize(new{seq,attempt,ms=sw.Elapsed.TotalMilliseconds,png=Convert.ToBase64String(stream.ToArray())}));
                return;
            }
        }
        throw new Exception("stale paint");
    }
    void Run(){
        live=Surface.OnlyHere(this);
        for(;;){
            var item=Console.ReadLine();if(item==null)return;
            if(item.Length!=17 || seq>=9999)throw new Exception("input");
            shift=item[0]-48;line=item.Substring(1);seq++;ReadOnce();
            if(seq%10==0)Application.DoEvents();
        }
    }
    [STAThread] static void Main(){
        CultureInfo.DefaultThreadCurrentCulture=CultureInfo.InvariantCulture;
        Surface.SetProcessDPIAware();Application.EnableVisualStyles();
        using(var f=new ReceiptPanel()){
            f.Shown+=(s,e)=>f.BeginInvoke((Action)delegate{
                try{f.Run();}catch(Exception e1){Console.Error.WriteLine(e1);Environment.ExitCode=1;}
                finally{f.face.Dispose();f.Close();}
            });Application.Run(f);
        }
    }
}
