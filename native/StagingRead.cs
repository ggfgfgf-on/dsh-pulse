#if WAKE_CAPTURE
using System;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Threading;
using Windows.Graphics.DirectX.Direct3D11;

// One bounded staging texture and one client-space rectangle per capture lease.
// The .NET Framework panel uses the published D3D11 COM ABI without a helper DLL.
internal sealed class StagingRead : IDisposable {
    [StructLayout(LayoutKind.Sequential)] struct Description {
        internal uint width,height,mips,layers,format,samples,quality,usage,bind,cpu,flags;
    }
    [StructLayout(LayoutKind.Sequential)] struct Area {internal uint left,top,front,right,bottom,back;}
    [StructLayout(LayoutKind.Sequential)] struct Data {internal IntPtr pixels;internal uint pitch,depth;}
    delegate int SurfaceTexture(IntPtr obj,ref Guid iid,out IntPtr texture);
    delegate void Describe(IntPtr texture,out Description desc);
    delegate int CreateTexture(IntPtr device,ref Description desc,IntPtr initial,out IntPtr texture);
    delegate void CopyRegion(IntPtr context,IntPtr to,uint dst,uint x,uint y,uint z,IntPtr from,uint src,ref Area area);
    delegate int MapRead(IntPtr context,IntPtr texture,uint sub,uint mode,uint flags,out Data mapped);
    delegate void UnmapRead(IntPtr context,IntPtr texture,uint sub);
    delegate void Submit(IntPtr context);
    static readonly Guid Access=new Guid("A9B3D012-3DF2-4EE3-B8D1-8695F457D3C1");
    static readonly Guid Texture=new Guid("6f15aaf2-d208-4e89-9ab4-489535d34f9c");
    const int StillDrawing=unchecked((int)0x887A000A);
    const uint BGRA8=87,Staging=3,ReadCPU=0x20000,Read=1,DoNotWait=0x100000;
    IntPtr device,context,staging;
    readonly CreateTexture create;readonly CopyRegion copy;readonly MapRead map;readonly UnmapRead unmap;readonly Submit flush;
    byte[] data;int width,height;
    static T Method<T>(IntPtr obj,int slot) where T:class {
        var address=Marshal.ReadIntPtr(Marshal.ReadIntPtr(obj),slot*IntPtr.Size);
        return (T)(object)Marshal.GetDelegateForFunctionPointer(address,typeof(T));
    }
    internal StagingRead(IntPtr d,IntPtr ctx){
        if(d==IntPtr.Zero||ctx==IntPtr.Zero)throw new ArgumentException();
        // ID3D11Device::CreateTexture2D and ID3D11DeviceContext::{Map,Unmap,CopySubresourceRegion,Flush}.
        create=Method<CreateTexture>(d,5);map=Method<MapRead>(ctx,14);unmap=Method<UnmapRead>(ctx,15);
        copy=Method<CopyRegion>(ctx,46);flush=Method<Submit>(ctx,111);
        Marshal.AddRef(d);Marshal.AddRef(ctx);device=d;context=ctx;
    }
    void Prepare(IntPtr src,Rectangle clip){
        Description v;Method<Describe>(src,10)(src,out v);
        if(v.format!=BGRA8||v.samples!=1||v.mips!=1||v.layers!=1||clip.X<0||clip.Y<0||clip.Width<20||clip.Height<20||
           clip.Right>v.width||clip.Bottom>v.height||clip.Width>8192||clip.Height>8192||(long)clip.Width*clip.Height>18000000)
            throw new InvalidOperationException("geometry");
        if(staging!=IntPtr.Zero){
            if(width!=clip.Width||height!=clip.Height)throw new InvalidOperationException("geometry");
            return;
        }
        width=clip.Width;height=clip.Height;
        var target=new Description{width=(uint)width,height=(uint)height,mips=1,layers=1,format=BGRA8,samples=1,usage=Staging,cpu=ReadCPU};
        Marshal.ThrowExceptionForHR(create(device,ref target,IntPtr.Zero,out staging));
    }
    internal byte[] Copy(IDirect3DSurface surface,Rectangle clip,double deadline,CancellationToken token,bool bounded){
        return (byte[])ReadRegion(surface,clip,deadline,token,bounded,false);
    }
    internal Array ReadRegion(IDirect3DSurface surface,Rectangle clip,double deadline,CancellationToken token,bool bounded,bool ownPixels){
        token.ThrowIfCancellationRequested();
        if(device==IntPtr.Zero)throw new ObjectDisposedException("StagingRead");
        var unk=Marshal.GetIUnknownForObject(surface);IntPtr access=IntPtr.Zero,tex=IntPtr.Zero;
        try{
            var ia=Access;var iid=Texture;
            Marshal.ThrowExceptionForHR(Marshal.QueryInterface(unk,ref ia,out access));
            Marshal.ThrowExceptionForHR(Method<SurfaceTexture>(access,3)(access,ref iid,out tex));
            Prepare(tex,clip);token.ThrowIfCancellationRequested();
            if(FlashCamera.Clock()>=deadline)return null;
            var box=new Area{left=(uint)clip.X,top=(uint)clip.Y,right=(uint)clip.Right,bottom=(uint)clip.Bottom,back=1};
            copy(context,staging,0,0,0,0,tex,0,ref box);
            if(bounded)flush(context);
            Data mapped;double until=Math.Min(deadline,FlashCamera.Clock()+4);
            for(;;){
                token.ThrowIfCancellationRequested();
                int hr=map(context,staging,0,Read,bounded?DoNotWait:0,out mapped);
                if(!bounded||hr!=StillDrawing){Marshal.ThrowExceptionForHR(hr);break;}
                if(FlashCamera.Clock()>=until)return null;
                Thread.Yield();
            }
            try{
                token.ThrowIfCancellationRequested();if(FlashCamera.Clock()>=deadline)return null;
                if(mapped.pixels==IntPtr.Zero||mapped.pitch<width*4||mapped.pitch>1048576)throw new InvalidOperationException("geometry");
                if(ownPixels){
                    var owned=new int[checked(width*height)];
                    if(mapped.pitch==width*4)Marshal.Copy(mapped.pixels,owned,0,owned.Length);
                    else for(int y=0;y<height;y++)Marshal.Copy(IntPtr.Add(mapped.pixels,checked(y*(int)mapped.pitch)),owned,width*y,width);
                    return owned;
                }
                if(data==null)data=new byte[checked(width*height*4)];
                if(mapped.pitch==width*4)Marshal.Copy(mapped.pixels,data,0,data.Length);
                else for(int y=0;y<height;y++)Marshal.Copy(IntPtr.Add(mapped.pixels,checked(y*(int)mapped.pitch)),data,4*width*y,4*width);
                return data;
            }finally{unmap(context,staging,0);}
        }finally{
            if(tex!=IntPtr.Zero)Marshal.Release(tex);if(access!=IntPtr.Zero)Marshal.Release(access);Marshal.Release(unk);
        }
    }
    public void Dispose(){
        if(staging!=IntPtr.Zero){Marshal.Release(staging);staging=IntPtr.Zero;}
        if(context!=IntPtr.Zero){Marshal.Release(context);context=IntPtr.Zero;}
        if(device!=IntPtr.Zero){Marshal.Release(device);device=IntPtr.Zero;}
        data=null;
    }
}
#endif
