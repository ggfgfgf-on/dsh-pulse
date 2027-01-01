using System;
using System.Linq;
using System.Drawing;

sealed partial class Surface {
    internal static readonly string[] ProgramPairs={"ArrowUp+ArrowLeft","ArrowUp+ArrowRight","ArrowDown+ArrowLeft","ArrowDown+ArrowRight","ArrowLeft+Space","ArrowRight+Space","ArrowUp+Space","ArrowDown+Space","ArrowUp+ArrowLeft+Space","ArrowUp+ArrowRight+Space","ArrowDown+ArrowLeft+Space","ArrowDown+ArrowRight+Space"};
    // These are messages to one verified child, never system keyboard state.
    void SendPair(ProgramMachine.Input input,IntPtr expected,Func<bool> live,Action mark){
        int owner;var thread=GetWindowThreadProcessId(expected,out owner);
        string[] parts=input.Gesture.Split('+');
        if(thread==0||owner!=pid||!ProgramPairs.Contains(input.Gesture)||parts.Length<2||parts.Length>3||input.WhileHeld==null)throw new OperationCanceledException();
        var keys=parts.Select(k=>LocalKeys[k]).ToArray();var signatures=new int[parts.Length];
        for(int i=0;i<keys.Length;i++){
            uint code=MapVirtualKeyW((uint)keys[i],0);if(code==0)throw new OperationCanceledException();
            signatures[i]=(int)((code&255)<<16)|1|(keys[i]==32?0:1<<24);
        }
        Func<bool> valid=()=>live()&&parts.All(k=>SameInput(expected,thread,k,false));
        int owed=0;IntPtr reply;
        try{
            for(int i=0;i<keys.Length;i++){
                if(input.Image.Age>320||!valid()||SignalTarget(input.Image,input.Box)!=expected||!valid())throw new OperationCanceledException();
                if(i==0)mark();
                bool last=i==keys.Length-1;
                if(last)input.ArmHold();
                owed++;
                uint timeout=last?(uint)Math.Min(input.Hold,75):75u;
                if(CanvasMessage(expected,0x100,new IntPtr(keys[i]),new IntPtr(signatures[i]),0x22,timeout,out reply)==IntPtr.Zero){
                    // Do not add any more keys after a missing acknowledgement.
                    // Only a fully issued chord owes the remaining hold time.
                    if(last)input.WhileHeld(valid);
                    throw new OperationCanceledException();
                }
            }
            input.WhileHeld(valid);
        }finally{
            bool released=true;
            while(owed>0){
                int i=--owed;
                if(GetWindowThreadProcessId(expected,out owner)!=thread||owner!=pid||RootOf(expected,2)!=hwnd||
                   CanvasMessage(expected,0x101,new IntPtr(keys[i]),new IntPtr(signatures[i]|unchecked((int)0xC0000000)),0x22,150,out reply)==IntPtr.Zero)released=false;
            }
            if(!released)throw new SignalIssue("drive-release","请检查原窗口的按键状态，松开消息未经确认。");
        }
    }
}
