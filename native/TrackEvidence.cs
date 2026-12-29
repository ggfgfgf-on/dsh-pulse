using System;
using System.Collections.Generic;
using System.Drawing;
using System.Linq;
using System.Windows.Automation;

sealed partial class Surface {
    // Read only explicit direct-child markers on the selected window. The
    // sender gets no strings, element IDs, UIA rectangles or pixel data here.
    internal sealed class TrackBook {
        internal string Root;internal int Width,Height;
        internal readonly Dictionary<string,int> Keys=new Dictionary<string,int>(StringComparer.Ordinal);
    }
    internal sealed class TrackPair {
        internal Dictionary<int,int[]> Before,After;
        static int Overlap(Dictionary<int,int[]> items,int[] box){
            int match=0;
            foreach(var pair in items){
                double ratio=Intersection(pair.Value,box);
                if(ratio<.18)continue;
                if(match!=0||ratio<.60)return 0;
                match=pair.Key;
            }
            return match;
        }
        internal int[] Join(List<FastColors.Blob> blobs){
            int[] matches=new int[blobs.Count];
            for(int i=0;i<matches.Length;i++){
                var b=blobs[i].box;int id=Overlap(Before,b);
                if(id==0||id!=Overlap(After,b)||Intersection(Before[id],After[id])<.55)continue;
                if(blobs.Where((other,j)=>i!=j).Any(o=>Intersection(Before[id],o.box)>=.18||Intersection(After[id],o.box)>=.18))continue;
                matches[i]=id;
            }
            return matches;
        }
    }
    internal Dictionary<int,int[]> TrackSnapshot(TrackBook book,string birth){
        Check();CountFollowUia();
        using(var proc=System.Diagnostics.Process.GetProcessById(pid))
            if(proc.StartTime.ToUniversalTime().Ticks.ToString()!=birth)throw new RecordPause("binding");
        Rect size;var origin=new ScreenPoint();
        if(!GetClientRect(hwnd,out size)||size.w<20||size.h<20||!ClientToScreen(hwnd,ref origin))throw new RecordPause("geometry");
        var cache=new CacheRequest{TreeScope=TreeScope.Element|TreeScope.Children,AutomationElementMode=AutomationElementMode.None};
        foreach(var prop in new[]{AutomationElement.RuntimeIdProperty,AutomationElement.ControlTypeProperty,AutomationElement.ProcessIdProperty,
            AutomationElement.HelpTextProperty,AutomationElement.IsEnabledProperty,AutomationElement.IsOffscreenProperty,
            AutomationElement.IsPasswordProperty,AutomationElement.BoundingRectangleProperty})cache.Add(prop);
        AutomationElement root;using(cache.Activate())root=AutomationElement.FromHandle(hwnd);
        var header=RecordHeader.Match(root.Cached.HelpText??"");
        if(!header.Success||root.Cached.ProcessId!=pid||root.Cached.IsPassword)throw new RecordPause(book.Root==null?"trackMarkers":"binding");
        int total=Int32.Parse(header.Groups[2].Value);
        var key=String.Join(".",(int[])root.GetCachedPropertyValue(AutomationElement.RuntimeIdProperty));
        if(key.Length==0||total>48||root.CachedChildren==null||root.CachedChildren.Count>96)throw new RecordPause("trackMarkers");
        string identity=key+"/"+header.Value;bool first=book.Root==null;
        if(!first&&(identity!=book.Root||size.w!=book.Width||size.h!=book.Height))throw new RecordPause("binding");
        var labels=new HashSet<string>(StringComparer.Ordinal);var ids=new HashSet<string>(StringComparer.Ordinal);
        var result=new Dictionary<int,int[]>();
        foreach(AutomationElement element in root.CachedChildren){
            var c=element.Cached;string tag=c.HelpText??"";
            if(!tag.StartsWith("dsh.record",StringComparison.Ordinal))continue;
            if(!RecordMarker.IsMatch(tag)||!labels.Add(tag)||c.ProcessId!=pid||c.IsPassword)throw new RecordPause("binding");
            string runtime=String.Join(".",(int[])element.GetCachedPropertyValue(AutomationElement.RuntimeIdProperty));
            if(runtime.Length==0||!ids.Add(runtime))throw new RecordPause("binding");
            string record=runtime+"/"+tag+"/"+c.ControlType.Id;int local;
            if(first){local=book.Keys.Count+1;book.Keys.Add(record,local);}
            else if(!book.Keys.TryGetValue(record,out local))throw new RecordPause("binding");
            if(c.IsOffscreen||!c.IsEnabled)continue;
            var rect=FollowBox(element,size,origin);
            if(rect.Any(v=>v<0||v>1000)||rect[2]<=rect[0]||rect[3]<=rect[1])continue;
            result.Add(local,rect);
        }
        if(labels.Count!=total||book.Keys.Count!=total)throw new RecordPause("binding");
        Rect end;var atEnd=new ScreenPoint();Check();
        if(!GetClientRect(hwnd,out end)||end.w!=size.w||end.h!=size.h||!ClientToScreen(hwnd,ref atEnd)||atEnd.x!=origin.x||atEnd.y!=origin.y)
            throw new RecordPause("geometry");
        if(first){book.Root=identity;book.Width=size.w;book.Height=size.h;}
        return result;
    }
}

sealed partial class Studio {
    Bitmap CaptureWithTracks(Surface window,FollowLease lease,double acquired){
        if(lease==null||lease.book==null)return window.Grab();
        Bitmap frame=null;
        try{
            if(closing||follow!=lease||lease.target!=window)return null;
            var first=window.TrackSnapshot(lease.book,lease.pin.processBirth);
            if(closing||follow!=lease||ClockMs()-acquired>=lease.expiry)throw new Surface.RecordPause("stale");
            frame=window.Grab();
            if(closing||follow!=lease||ClockMs()-acquired>=lease.expiry)throw new Surface.RecordPause("stale");
            var second=window.TrackSnapshot(lease.book,lease.pin.processBirth);
            if(closing||follow!=lease||ClockMs()-acquired>=lease.expiry)throw new Surface.RecordPause("stale");
            lease.pair=new Surface.TrackPair{Before=first,After=second};return frame;
        }catch(Surface.RecordPause e){
            lease.evidenceFailure=e.Message=="trackMarkers"||e.Message=="geometry"||e.Message=="stale"?e.Message:"binding";
        }catch{lease.evidenceFailure="trackMarkers";}
        if(frame!=null)frame.Dispose();return null;
    }
}
