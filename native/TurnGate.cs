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
        if(started<0||now-last>450||!(words.StartsWith(candidate,StringComparison.Ordinal)||candidate.StartsWith(words,StringComparison.Ordinal))){
            candidate=words;started=last=now;return "hold";
        }
        last=now;candidate=words;
        if(now-started>=65){Reset();return "interrupt";}
        return "hold";
    }
}
