using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

// All coordinates stay in the preview. There is no approval or execution path.
sealed partial class Sight : Form {
    readonly ComboBox windows=new ComboBox { DropDownStyle=ComboBoxStyle.DropDownList };
    readonly PictureBox image=new PictureBox { SizeMode=PictureBoxSizeMode.Zoom,BackColor=Color.FromArgb(21,31,45) };
    readonly TextBox query=new TextBox { MaxLength=240 };
    readonly Button sendImage=new Button { Enabled=false };
    readonly Label message=new Label { AutoEllipsis=true };
    readonly Timer timer=new Timer { Interval=145 };
    readonly Stopwatch clock=Stopwatch.StartNew();
    readonly JavaScriptSerializer json=new JavaScriptSerializer();
    readonly bool hosted;
    SightWindow source;
    SightFrame shown;
    Rectangle marker;
    long deadline;
    int epoch;
    bool waiting, watching, closing;
    string stage;

    void Put(Control c,int x,int y,int width,int height,string text){
        c.SetBounds(x,y,width,height);c.Text=text;Controls.Add(c);
    }
    internal Sight(bool host){
        hosted=host;Text="Pulse · 纯视觉定位（只读）";Font=new Font("Microsoft YaHei UI",10);
        ClientSize=new Size(820,626);FormBorderStyle=FormBorderStyle.FixedSingle;MaximizeBox=false;KeyPreview=true;
        Put(windows,16,16,454,32,"");
        var list=new Button();Put(list,480,14,106,34,"列出窗口");
        list.Click+=(s,e)=>{ResetView();windows.Items.Clear();foreach(var w in SightWindow.List())windows.Items.Add(w);
            Status("select","选择一个窗口，再取画面。只读取所选窗口的客户区。");};
        windows.SelectedIndexChanged+=(s,e)=>{ResetView();source=windows.SelectedItem as SightWindow;
            Status("select","已换窗，请重新取画面。");};
        var capture=new Button();Put(capture,592,14,104,34,"取画面");
        capture.Click+=async(s,e)=>await Inspect(false);
        var stop=new Button();Put(stop,702,14,102,34,"停止 Esc");stop.Click+=(s,e)=>Stop();
        KeyDown+=(s,e)=>{if(e.KeyCode==Keys.Escape){e.SuppressKeyPress=true;Stop();}};
        Put(image,16,58,788,390,"");image.Paint+=(s,e)=>DrawMarker(e.Graphics);
        DragEvents();
        Put(new Label(),16,460,785,24,"在预览图上拖框跟踪图形，无需文字。也可查字或让视觉模型找目标。只画标记，不操作窗口。");
        Put(query,16,488,407,34,"");query.TextChanged+=(s,e)=>{Cut();Status("idle","取画面后拖框；输入描述可单次发图，回车只做本地查字。");};
        var local=new Button();Put(local,431,485,135,34,"本地查字");
        local.Click+=async(s,e)=>await Inspect(true);AcceptButton=local;
        Put(sendImage,574,485,230,34,"单次发送整幅画面＋描述");
        sendImage.Click+=async(s,e)=>await Share();
        Put(new Label(),16,528,788,42,host?"发送时 DSH 会保存并发送整个窗口客户区预览和描述，可能计费。Esc 只停止跟踪，不能撤回已保存或发送的内容。":"离线模式：拖框使用本地 Python 和 OpenCV，不需要 UIA 或文字。查字可选，不发送画面。");
        Put(message,16,572,788,45,"先列出窗口并选择，或按 Esc 停止。");message.ForeColor=Color.FromArgb(10,90,83);
        timer.Tick+=async(s,e)=>await Watch();
        Shown+=(s,e)=>{timer.Start();if(hosted){Send(new {kind="ready"});Task.Run((Action)Pipe);}};
        FormClosing+=(s,e)=>{closing=true;timer.Stop();epoch++;ForgetAnchor();Drop();};
        FormClosed+=(s,e)=>timer.Dispose();
    }

    void DrawMarker(Graphics g){
        if(shown==null || marker.IsEmpty)return;
        var b=shown.Image;
        float k=Math.Min(image.ClientSize.Width/(float)b.Width,image.ClientSize.Height/(float)b.Height);
        float cx=(image.ClientSize.Width-b.Width*k)/2+(marker.X+marker.Width/2f)*k;
        float cy=(image.ClientSize.Height-b.Height*k)/2+(marker.Y+marker.Height/2f)*k;
        float w=marker.Width*k,h=marker.Height*k;
        using(var pen=new Pen(Color.OrangeRed,2))g.DrawRectangle(pen,cx-w/2,cy-h/2,w,h);
        if(dragStart.HasValue)message.Text="框选 "+marker.Width+" × "+marker.Height+" 像素 · 松开后仅在本地跟踪。";
    }
    void Drop(){
        image.Image=null;sendImage.Enabled=false;
        if(shown!=null){shown.Dispose();shown=null;}
    }
    void Cut(){
        epoch++;waiting=false;deadline=0;marker=Rectangle.Empty;image.Invalidate();
        ForgetAnchor();sendImage.Enabled=hosted && shown!=null;
        Send(new {kind="cut",id=epoch});
    }
    void ResetView(){Cut();Drop();source=null;query.Clear();}
    void Stop(){Cut();Drop();query.Clear();Status("stopped","已停止并清除本地预览和描述。");}
    void Status(string name,string text){
        stage=name;message.Text=text;Send(new {kind="state",mode="vision",stage,mic=false});
    }
    void Pause(string reason,string text){Cut();Drop();Status(reason,text);}
    void Send(object value){if(hosted && !closing)Console.WriteLine(json.Serialize(value));}
    bool Live(int id){return !closing && id==epoch;}

    async Task Inspect(bool local){
        Cut();Drop();
        var window=source;string text=query.Text.Trim();
        if(window==null || (local && text.Length==0)){Status("missing","请选择窗口；本地查字还需要目标文字。");return;}
        int id=epoch;deadline=clock.ElapsedMilliseconds+5000;
        Status("reading",local?"正在本地查字…":"正在取画面…");
        try{
            // Discard the first backing store after selection or resize. Only the second
            // frame may be shown or explicitly shared. A size change aborts the read.
            string geometry;
            using(var probe=await Task.Run(()=>window.Capture()))geometry=probe.Geometry;
            if(!Live(id))return;
            await Task.Delay(50);
            if(!Live(id))return;
            var frame=await Task.Run(()=>window.Capture());
            if(!Live(id)){frame.Dispose();return;}
            if(frame.Geometry!=geometry || clock.ElapsedMilliseconds>deadline){
                frame.Dispose();Pause("stale","窗口尺寸已变或画面已过期，请重新取图。");return;
            }
            if(!frame.Usable){frame.Dispose();Pause("blank","画面空白或对比度不足。请检查窗口采集。");return;}
            shown=frame;image.Image=frame.Image;sendImage.Enabled=hosted;
            if(!local){deadline=0;Status("snapshot","拖框选中图形开始本地跟踪，或输入描述后单次发图。");return;}
            var hits=await Task.Run(()=>frame.Find(text));
            if(!Live(id))return;
            if(hits.Length!=1){
                deadline=0;
                Status(hits.Length==0?"absent":"ambiguous",hits.Length==0?"本地未识别到目标文字。可核对截图或描述图形。":"识别到多处相同文字，未标记。请使用更完整的文字。");
                return;
            }
            await Publish(id,hits[0]);
        }catch(Exception){if(Live(id))Pause("unavailable","读取或识别失败。请检查选窗和本地 OCR 语言。");}
    }

    async Task<bool> Same(int id){
        if(!Live(id) || source==null || shown==null)return false;
        var window=source;var revision=shown.Revision;
        try{
            using(var fresh=await Task.Run(()=>window.Capture())){
                if(!Live(id))return false;
                if(fresh.Usable && revision==fresh.Revision && clock.ElapsedMilliseconds<=deadline)return true;
            }
        }catch(Exception){if(!Live(id))return false;}
        Pause("stale","窗口、尺寸或画面已变化，或请求已过期。已撤销旧标记，请重新定位。");return false;
    }
    async Task Publish(int id,Rectangle box){
        if(!await Same(id))return;
        if(box.Width<1 || box.Height<1 || !new Rectangle(Point.Empty,shown.Image.Size).Contains(box)){
            Pause("invalid","位置超出了当前画面。");return;
        }
        marker=box;image.Invalidate();deadline=clock.ElapsedMilliseconds+5000;
        Status("local-candidate","本地 OCR 唯一文字候选。请核对红框，未执行操作。");
    }
    async Task Watch(){
        if(deadline==0 || closing)return;
        if(clock.ElapsedMilliseconds>deadline){Pause("expired","本次定位已过期，请重新取画面。");return;}
        if(tracker!=null){
            if(observation!=0 && clock.ElapsedMilliseconds-observation>750){
                Pause("expired","未能及时复核，已撤掉旧标记。");return;
            }
            await Follow();return;
        }
        if(watching || (!waiting && marker.IsEmpty))return;
        watching=true;try{await Same(epoch);}finally{watching=false;}
    }
    async Task Share(){
        if(!hosted || shown==null || query.Text.Trim().Length==0){Status("missing","请先取画面并输入描述。");return;}
        Cut();int id=++epoch;deadline=clock.ElapsedMilliseconds+20000;
        if(!await Same(id))return;
        try{
            var jpeg=shown.Jpeg();
            if(jpeg.Length>2400000){Pause("large","画面过大，请缩小窗口。");return;}
            waiting=true;sendImage.Enabled=false;
            Status("planning","已请求模型定位。Esc 可撤销待返回的建议。");
            Send(new {kind="sight",id,text=query.Text.Trim(),jpeg});
        }catch(Exception){if(Live(id))Pause("unavailable","图像编码失败。");}
    }
    async void Accept(Dictionary<string,object> packet){
        try{
            var kind=(string)packet["kind"];
            if(kind=="stop"){Stop();return;}
            if(!waiting || !Live((int)packet["id"]))return;
            waiting=false;
            if(kind!="candidate"){Pause("uncertain","模型未返回唯一可靠位置，或当前模型不支持看图。");return;}
            int l=(int)packet["left"],t=(int)packet["top"],r=(int)packet["right"],b=(int)packet["bottom"];
            if(l<0 || t<0 || r>999 || b>999 || r<=l || b<=t){Pause("invalid","模型框无效。");return;}
            int id=epoch;if(!await Same(id))return;
            var box=Rectangle.FromLTRB(l*shown.Width/1000,t*shown.Height/1000,
                ((r+1)*shown.Width+999)/1000,((b+1)*shown.Height+999)/1000);
            await StartAnchor(box,true);
        }catch(Exception){if(!closing)Pause("invalid","响应无效，已撤销建议。");}
    }
    void Pipe(){
        try{
            string line;var parser=new JavaScriptSerializer();
            while((line=Console.ReadLine())!=null){
                var packet=parser.Deserialize<Dictionary<string,object>>(line);
                BeginInvoke(new Action(()=>Accept(packet)));
            }
        }catch(Exception){}
        if(!closing && IsHandleCreated)try{BeginInvoke(new Action(Close));}catch(InvalidOperationException){}
    }
    [STAThread] static void Main(string[] args){
        Console.InputEncoding=Console.OutputEncoding=new UTF8Encoding(false);
        SightWindow.SetProcessDPIAware();Application.EnableVisualStyles();
        using(var form=new Sight(args.Length==1 && args[0]=="host"))Application.Run(form);
    }
}
