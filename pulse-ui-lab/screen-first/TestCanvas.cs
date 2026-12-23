using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

// This executable accepts no handle, file name, external input device or target.
// Its only possible effect is to mark its own in-memory canvas once per round.
sealed class TestCanvas : Form {
    readonly JavaScriptSerializer json=new JavaScriptSerializer();
    int version,marks,count,instance,round,inputs;bool revoked,noReceipt,ackLost,flag;
    Bitmap image;string receipt;Rectangle expected;
    protected override bool ShowWithoutActivation{get{return true;}}
    TestCanvas(){
        FormBorderStyle=FormBorderStyle.None;ClientSize=new Size(480,288);Text="Pulse Fixture";ShowInTaskbar=false;
        StartPosition=FormStartPosition.Manual;Location=new Point(8,8);AutoScaleMode=AutoScaleMode.None;DoubleBuffered=true;
        KeyDown+=(s,e)=>inputs++;MouseDown+=(s,e)=>inputs++;
    }
    protected override void OnPaint(PaintEventArgs e){
        if(image==null){e.Graphics.Clear(Color.Black);return;}
        e.Graphics.DrawImageUnscaled(image,0,0);
        if(flag)e.Graphics.FillRectangle(Brushes.Lime,448,252,18,18);
    }
    void LoadFrame(Dictionary<string,object> msg){
        using(var src=new MemoryStream(Convert.FromBase64String((string)msg["jpeg"])))using(var raw=new Bitmap(src)){
            if(raw.Width!=480||raw.Height!=288)throw new InvalidDataException();
            if(image!=null)image.Dispose();image=new Bitmap(raw);
        }
        version++;Refresh();
    }
    string Pixels(){
        using(var picture=new Bitmap(480,288))using(var output=new MemoryStream()){
            DrawToBitmap(picture,new Rectangle(0,0,480,288));picture.Save(output,ImageFormat.Png);
            return Convert.ToBase64String(output.GetBuffer(),0,(int)output.Length);
        }
    }
    object Step(Dictionary<string,object> msg){
        var op=(string)msg["op"];
        if(op=="start"){
            round++;version=0;marks=0;count=0;instance=round*2;flag=revoked=noReceipt=ackLost=false;receipt=null;
            LoadFrame(msg);return new{round,instance,version};
        }
        if(op=="show"){
            LoadFrame(msg);expected=new Rectangle((int)msg["x"],(int)msg["y"],(int)msg["w"],(int)msg["h"]);
            return new{version,instance,frame=Pixels()};
        }
        if(op=="fault"){
            string kind=(string)msg["kind"];if(kind=="changed")instance++;if(kind=="stop")revoked=true;
            if(kind=="wrong-frame")version++;if(kind=="missing")noReceipt=true;if(kind=="lost-ack")ackLost=true;
            return new{instance,version,revoked};
        }
        if(op=="mark"){
            if(revoked||instance!=(int)msg["instance"]||version!=(int)msg["version"]||marks!=0||
               !expected.Contains((int)msg["x"],(int)msg["y"]))return new{status="rejected"};
            marks++;count++;version++;flag=true;Refresh();if(!noReceipt)receipt=(string)msg["intent"];
            return new{status=ackLost?"lost":"ack"};
        }
        if(op=="read")return new{round,version,instance,marks,count,receipt,revoked,inputs,controls=Controls.Count,frame=Pixels()};
        throw new InvalidOperationException();
    }
    async void Serve(){
        for(int k=0;k<2000;k++){
            var raw=await Task.Run(()=>Console.ReadLine());if(raw==null||raw=="quit")break;
            var answer=Step(json.Deserialize<Dictionary<string,object>>(raw));Console.WriteLine(json.Serialize(answer));Console.Out.Flush();
        }Close();
    }
    [STAThread] static void Main(){
        Application.SetUnhandledExceptionMode(UnhandledExceptionMode.ThrowException);Application.EnableVisualStyles();
        using(var safety=new System.Threading.Timer(o=>Environment.Exit(3),null,55000,Timeout.Infinite))
        using(var f=new TestCanvas()){f.Shown+=(s,e)=>f.BeginInvoke((Action)f.Serve);Application.Run(f);}
    }
}
