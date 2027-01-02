using System;
using System.Drawing;
using System.Windows.Forms;

// Standalone receiver for SDK integration checks. Observes only messages that
// reached this fixture; neither the SDK delivery flag nor a hover is a click.
sealed class WindowSessionCheck : Form {
    int down,up;bool over,changed;
    readonly Rectangle zone=new Rectangle(40,40,130,85);
    WindowSessionCheck(){
        Text="Pulse session receiver";ShowInTaskbar=true;TopMost=true;StartPosition=FormStartPosition.CenterScreen;
        FormBorderStyle=FormBorderStyle.FixedSingle;AutoScaleMode=AutoScaleMode.None;ClientSize=new Size(360,210);
        DoubleBuffered=true;BackColor=Color.FromArgb(30,35,40);
        var timer=new Timer{Interval=40000};timer.Tick+=(a,b)=>Close();timer.Start();
        Shown+=(a,b)=>{
            Activate();Console.WriteLine(Handle.ToInt64());Console.Out.Flush();
            var checkFocus=new Timer{Interval=40};
            checkFocus.Tick+=(s,e)=>{
                if(Form.ActiveForm!=this)return;
                checkFocus.Stop();checkFocus.Dispose();Console.WriteLine("focused");Console.Out.Flush();
            };
            checkFocus.Start();
        };
        MouseMove+=(a,b)=>{over=zone.Contains(b.Location);Invalidate();};
        MouseDown+=(a,b)=>{if(b.Button==MouseButtons.Left&&zone.Contains(b.Location)){down++;Note("down");}};
        MouseUp+=(a,b)=>{if(b.Button==MouseButtons.Left&&down>up){up++;changed=true;Note("up");Invalidate();}};
        FormClosed+=(a,b)=>{timer.Dispose();Note("closed");};
    }
    void Note(string stage){Console.WriteLine(stage+":"+down+":"+up);Console.Out.Flush();}
    protected override void OnPaint(PaintEventArgs e){
        base.OnPaint(e);e.Graphics.FillRectangle(over?Brushes.Gold:Brushes.Crimson,zone);
        e.Graphics.FillRectangle(changed?Brushes.Lime:Brushes.Gray,230,60,64,64);
    }
    [STAThread] static void Main(){
        Surface.SetProcessDPIAware();Application.EnableVisualStyles();
        using(var form=new WindowSessionCheck()){
            var reader=new System.Threading.Thread(()=>{if(Console.ReadLine()!=null&&form.IsHandleCreated)form.BeginInvoke((Action)form.Close);}){IsBackground=true};
            reader.Start();Application.Run(form);
        }
    }
}
