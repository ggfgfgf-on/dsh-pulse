using System;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Speech.Recognition;
using System.Speech.Synthesis;
using System.Speech.AudioFormat;
using System.Diagnostics;
using System.Collections.Generic;
using System.Web.Script.Serialization;
using System.Text;

sealed class LocalSpeech {
    static readonly JavaScriptSerializer Json=new JavaScriptSerializer();
    static readonly SpeechAudioFormatInfo format=new SpeechAudioFormatInfo(16000,AudioBitsPerSample.Sixteen,AudioChannel.Mono);
    static byte[] Synth(SpeechSynthesizer engine,string text,int rate){
        using(var target=new MemoryStream()){
            engine.Rate=rate;engine.SetOutputToAudioStream(target,format);engine.Speak(text);engine.SetOutputToNull();return target.ToArray();
        }
    }
    static SpeechRecognitionEngine Reader(){
        var engine=new SpeechRecognitionEngine(new CultureInfo("zh-CN"));
        try{
            var grammar=new GrammarBuilder{Culture=engine.RecognizerInfo.Culture};
            grammar.Append(new Choices("停止","暂停","停","开始","绿色","橙色","换橙色","换绿色","追绿色","追橙色","跟踪绿色","跟踪橙色","慢一点","快一点","点击","连续上翻","连续下翻","向上滚动","向下滚动"));
            engine.LoadGrammar(new Grammar(grammar){Name="commands",Priority=5});
            engine.EndSilenceTimeout=TimeSpan.FromMilliseconds(180);
            engine.EndSilenceTimeoutAmbiguous=TimeSpan.FromMilliseconds(350);
            return engine;
        }catch{engine.Dispose();throw;}
    }
    static void Emit(object obj){Console.WriteLine(Json.Serialize(obj));Console.Out.Flush();}
    [STAThread] static int Main(){
        Console.OutputEncoding=new UTF8Encoding(false);Console.InputEncoding=Encoding.UTF8;
        using(var voice=new SpeechSynthesizer()){
            var zh=voice.GetInstalledVoices().First(v=>v.Enabled&&v.VoiceInfo.Culture.Name=="zh-CN");voice.SelectVoice(zh.VoiceInfo.Name);
            foreach(var rate in new[]{-3,-1,1,3})foreach(var phrase in new[]{"停止","暂停","开始","绿色","慢一点","连续下翻","接下来我将继续核对两份表格，请稍候。"})
                Emit(new{phrase,rate,wave=Convert.ToBase64String(Synth(voice,phrase,rate))});
        }
        using(var reader=Reader()){
            Emit(new{ready=true,recognizer=reader.RecognizerInfo.Id});string command;int count=0;
            while((command=Console.ReadLine())!=null&&command!="stop"){
                if(++count>400||command.Length>650000)throw new InvalidDataException();
                using(var sound=new MemoryStream(Convert.FromBase64String(command))){
                    reader.SetInputToAudioStream(sound,format);var clock=Stopwatch.StartNew();var result=reader.Recognize(TimeSpan.FromSeconds(6));
                    Emit(new{label=result==null?"":result.Text,confidence=result==null?0:result.Confidence,elapsed=clock.Elapsed.TotalMilliseconds});reader.SetInputToNull();
                }
            }
        }return 0;
    }
}
