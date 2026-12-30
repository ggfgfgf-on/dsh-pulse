using System;
using System.Linq;
using System.Text;

// Recognition evidence can silence playback or cancel a turn, never grant a command.
sealed class TurnGate {
    string candidate="";long started=-1,last=-1;
    internal void Reset(){candidate="";started=last=-1;}
    static string Canonical(string raw){
        if(String.IsNullOrWhiteSpace(raw)||raw.Length>360)return "";
        return new string(raw.Normalize(NormalizationForm.FormKC).Where(Char.IsLetterOrDigit).ToArray()).ToLowerInvariant();
    }
    internal string Check(string raw,double confidence,bool final,string playing,long now){
        if(Studio.Interrupt(raw??"")){Reset();return "stop";}
        if(now<0||now<last||Double.IsNaN(confidence)||confidence<0||confidence>1){Reset();return "hold";}
        string words=Canonical(raw);
        if(words.Length<2||Canonical(playing).Contains(words)){Reset();return "echo";}
        if(final){Reset();return confidence>=.55?"interrupt":"hold";}
        if(confidence<.55){Reset();return "hold";}
        if(started<0||now-last>450||!(words.StartsWith(candidate,StringComparison.Ordinal)||candidate.StartsWith(words,StringComparison.Ordinal))){
            candidate=words;started=last=now;return "hold";
        }
        last=now;candidate=words;
        if(now-started>=65){Reset();return "interrupt";}
        return "hold";
    }
}

// Speech callbacks are posted to the form. A late event belongs to its original
// recognizer and utterance, including utterances that started in the echo guard.
sealed class RecognitionWindow {
    int current;long previous,detectedTicks;bool playback;
    internal void Cancel(){current=0;previous=detectedTicks=0;playback=false;}
    internal string Begin(int token,long detected,long delivered,bool speaking,long quietUntil,long audioTicks=0){
        Cancel();
        if(token<=0||audioTicks<0||detected<0||delivered<detected||delivered-detected>500)return "stale";
        if(!speaking&&detected<quietUntil)return "echo";
        current=token;previous=detected;detectedTicks=audioTicks;playback=speaking;
        return speaking?"playback":"listening";
    }
    // Callbacks may finish after the next SpeechDetected. Only discard an
    // old result if its whole audio interval predates the current utterance.
    internal bool Earlier(int token,System.Speech.Recognition.RecognitionResult result){
        if(token!=current||current<=0||result==null)return false;
        try{
            var audio=result.Audio;if(audio==null)return false;
            long start=audio.AudioPosition.Ticks,length=audio.Duration.Ticks;
            return start>=0&&length>0&&start<=detectedTicks&&length<=detectedTicks-start;
        }catch(InvalidOperationException){return false;}catch(NotSupportedException){return false;}
    }
    // Recognition positions are relative to the input stream, not the form stopwatch.
    internal bool SameUtterance(int token,long audioStart,long duration){
        return current>0&&current==token&&audioStart>=0&&duration>0&&audioStart<=long.MaxValue-duration&&
            audioStart+duration>detectedTicks;
    }
    internal bool Accept(int token,long observed,long delivered,bool speaking,bool final){
        if(current==0||token!=current)return false;
        bool valid=delivered>=observed&&delivered-observed<=500&&observed>=previous&&speaking==playback;
        if(!valid||final)Cancel();else previous=observed;
        return valid;
    }
    internal bool Reject(int token){
        if(current==0||token!=current)return false;
        Cancel();return true;
    }
}
