using System;

// The baseline lives only in this one user-selected crop and never leaves the panel.
internal sealed class PatchDelta {
    readonly int percent;
    byte[] baseline;
    internal PatchDelta(int changePct){
        if(changePct<1||changePct>80)throw new ArgumentOutOfRangeException("changePct");
        percent=changePct;
    }
    internal string Measure(byte[] pixels){
        if(baseline==null){baseline=(byte[])pixels.Clone();return "absent";}
        if(baseline.Length!=pixels.Length)throw new InvalidOperationException("geometry");
        int changed=0;
        for(int i=0;i<pixels.Length;i+=4){
            if(Math.Abs(pixels[i]-baseline[i])>=40||Math.Abs(pixels[i+1]-baseline[i+1])>=40||
               Math.Abs(pixels[i+2]-baseline[i+2])>=40)changed++;
        }
        return changed*100>=(pixels.Length/4)*percent?"present":"absent";
    }
}
