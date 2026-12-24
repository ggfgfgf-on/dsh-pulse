using System;
using System.Web.Script.Serialization;
class TurnCheck {
    static void Main(){
        var gate=new TurnGate();int checkedCount=0;
        Action<string,string> expect=(a,b)=>{if(a!=b)throw new InvalidOperationException(a+" != "+b);checkedCount++;};
        string speech="正在检查第二条记录，请稍候。";
        expect(gate.Check("正在检查",.95,false,speech,100),"echo");
        expect(gate.Check("第二条，记录",.96,true,speech,160),"echo");
        expect(gate.Check("换成",.8,false,speech,200),"hold");
        expect(gate.Check("换成另一个",.8,false,speech,220),"hold");
        expect(gate.Check("换成另一个",.8,false,speech,275),"interrupt");
        expect(gate.Check("暂停。",0,false,"暂停",276),"stop");
        expect(gate.Check("取消填写",0,true,"取消填写",278),"stop");
        expect(gate.Check("打开文档",.1,true,speech,300),"hold");
        expect(gate.Check("更改目标",.9,true,speech,500),"interrupt");
        expect(gate.Check("更改",.8,false,speech,700),"hold");
        expect(gate.Check("更改目标",.8,false,speech,660),"hold");
        expect(gate.Check("更改目标",.8,false,speech,1450),"hold");
        gate.Reset();expect(gate.Check("更改目标",.8,false,speech,1550),"hold");
        Console.WriteLine(new JavaScriptSerializer().Serialize(new{checkedCount,transcriptsOnly=true,modelCalls=0,authorized=0}));
    }
}
