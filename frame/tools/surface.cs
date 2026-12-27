// 帧序 · lossless 16 bit mesh pass. One private job directory, two raw streams.
// The only geometry input is a validated frame table in that directory.
using System;
using System.IO;
using System.Collections.Generic;
using System.Threading.Tasks;
using System.Runtime.CompilerServices;
using System.Reflection;
[assembly: AssemblyTitle("帧序 · 网格变形")]
[assembly: AssemblyProduct("帧序")]
[assembly: AssemblyDescription("局部变形与透明图层合成")]
namespace Zhenxu {
 sealed class MeshPass {
  const int Strip = 16;
  int width, height, count, vertices;
  float[] original, posed;
  ushort[] order;
  ushort[] src, dst;
  byte[] raw, coords;
  List<Triangle>[] rows;
  readonly ParallelOptions parallel = new ParallelOptions { MaxDegreeOfParallelism=Math.Max(1,Math.Min(10,Environment.ProcessorCount-2)) };

  struct Edge {
    public double x, y, bottom, slope;
    public Edge(double x0,double y0,double x1,double y1){
      if(y0<=y1){x=x0;y=y0;bottom=y1;}else{x=x1;y=y1;bottom=y0;}
      slope=bottom>y?(y0<=y1?x1-x0:x0-x1)/(bottom-y):0.0;
    }
    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    public void Intersect(int scan, ref double left, ref double right) {
      if(scan<y||scan>=bottom)return;
      double p=x+(scan-y)*slope;
      if(p<left)left=p;
      if(p>right)right=p;
    }
  }
  struct Triangle {
    public Edge e0,e1,e2;
    public int start,stop;
    public double ox,oy,tx,ty,ux,vx,uy,vy;
  }
  [MethodImpl(MethodImplOptions.AggressiveInlining)]
  static ushort Packed(double x) {return (ushort)(x>=65534.5?65535:x+.5);}
  // Use the same pixel centres as the live hardware preview. Coverage
  // follows the half-open top/left rule even when the winding reverses.
  void Scan(int index){
    int start=index*Strip,stop=Math.Min(height,start+Strip),w=width,h=height;
    ushort[] a=src,b=dst;
    foreach(Triangle t in rows[index]){
      int first=Math.Max(start,t.start),last=Math.Min(stop,t.stop);
      for(int y=first;y<last;y++){
        double left=double.MaxValue,right=double.MinValue;
        t.e0.Intersect(y,ref left,ref right);
        t.e1.Intersect(y,ref left,ref right);
        t.e2.Intersect(y,ref left,ref right);
        if(right<=left||right<=0||left>=w)continue;
        int x=Math.Max(0,(int)Math.Ceiling(left)),end=Math.Min(w,(int)Math.Ceiling(right));
        double u=t.ox+(x-t.tx)*t.ux+(y-t.ty)*t.uy,v=t.oy+(x-t.tx)*t.vx+(y-t.ty)*t.vy;
        for(int at=(y*w+x)*4;x<end;x++,at+=4,u+=t.ux,v+=t.vx){
          double X=u<0?0:u>w-1?w-1:u,Y=v<0?0:v>h-1?h-1:v;
          int i=(int)X,j=(int)Y;
          int l=(j*w+i)*4,r=i+1<w?l+4:l;
          int bl=j+1<h?l+4*w:l,br=j+1<h?r+4*w:r;
          double f=X-i,g=Y-j;
          double q0=(1-f)*(1-g),q1=f*(1-g),q2=(1-f)*g,q3=f*g;
          if((a[l+3]&a[r+3]&a[bl+3]&a[br+3])==65535){
             b[at+3]=65535;
          }else{
             // Interpolate premultiplied colour, then return straight alpha.
             // Hidden RGB in transparent pixels must never create a halo.
             q0*=a[l+3];q1*=a[r+3];q2*=a[bl+3];q3*=a[br+3];
             double sum=q0+q1+q2+q3;
             if(sum<.5){
                b[at]=b[at+1]=b[at+2]=b[at+3]=0;
                continue;
             }
             b[at+3]=Packed(sum);
             double inv=1/sum;
             q0*=inv;q1*=inv;q2*=inv;q3*=inv;
          }
          b[at]=Packed(q0*a[l]+q1*a[r]+q2*a[bl]+q3*a[br]);
          b[at+1]=Packed(q0*a[l+1]+q1*a[r+1]+q2*a[bl+1]+q3*a[br+1]);
          b[at+2]=Packed(q0*a[l+2]+q1*a[r+2]+q2*a[bl+2]+q3*a[br+2]);
        }
      }
    }
  }
  void Add(int a,int b,int c) {
    a*=2;b*=2;c*=2;
    double x0=posed[a]*(double)width-.5, y0=posed[a+1]*(double)height-.5;
    double x1=posed[b]*(double)width-.5, y1=posed[b+1]*(double)height-.5;
    double x2=posed[c]*(double)width-.5, y2=posed[c+1]*(double)height-.5;
    double i=x1-x0,j=x2-x0,k=y1-y0,l=y2-y0;
    double det=i*l-j*k;
    if(Math.Abs(det)<1e-10)return;
    Triangle t;
    t.start=Math.Max(0,(int)Math.Ceiling(Math.Min(y0,Math.Min(y1,y2))));
    t.stop=Math.Min(height,(int)Math.Ceiling(Math.Max(y0,Math.Max(y1,y2))));
    if(t.stop<=t.start)return;
    t.e0=new Edge(x0,y0,x1,y1);t.e1=new Edge(x1,y1,x2,y2);t.e2=new Edge(x2,y2,x0,y0);
    t.tx=x0;t.ty=y0;t.ox=original[a]*(double)width-.5;t.oy=original[a+1]*(double)height-.5;
    double u=(original[b]-(double)original[a])*width,v=(original[c]-(double)original[a])*width;
    double f=(original[b+1]-(double)original[a+1])*height,g=(original[c+1]-(double)original[a+1])*height;
    t.ux=(u*l-v*k)/det;t.uy=(v*i-u*j)/det;
    t.vx=(f*l-g*k)/det;t.vy=(g*i-f*j)/det;
    // Preserve exactly mapped pixels for whole/half-pixel translations.
    // Normalized float vertices can have up to one ulp of readback error.
    double xx=Math.Round(2*(t.ox-t.tx))/2,yy=Math.Round(2*(t.oy-t.ty))/2;
    if(Math.Abs(t.ox-t.tx-xx)<width*1.2e-7&&Math.Abs(t.oy-t.ty-yy)<height*1.2e-7&&
       Math.Abs(i-u)<width*1.2e-7&&Math.Abs(j-v)<width*1.2e-7&&
       Math.Abs(k-f)<height*1.2e-7&&Math.Abs(l-g)<height*1.2e-7){
        t.ox=t.tx+xx;t.oy=t.ty+yy;
        t.ux=t.vy=1.0;t.uy=t.vx=0;
    }
    for(int row=t.start/Strip;row<=(t.stop-1)/Strip;row++)rows[row].Add(t);
  }
  static void Read(Stream stream,byte[] buf){
    int i=0;
    while(i<buf.Length){
      int n=stream.Read(buf,i,buf.Length-i);
      if(n<=0)throw new EndOfStreamException("Raw frame ended early.");
      i+=n;
    }
  }
  static int Limit(int v,int min,int max){
     if(v<min||v>max)throw new InvalidDataException("Invalid frame table.");
     return v;
  }
  static void Check(float[] points){
    foreach(float f in points)if(!(f>=-64&&f<=65))throw new InvalidDataException("Invalid vertex.");
  }
  void Render(Stream map,Stream input,Stream output,bool still){
    BinaryReader reader=new BinaryReader(map);
    if(reader.ReadInt32()!=0x4D57585A)throw new InvalidDataException("Unknown geometry.");
    width=Limit(reader.ReadInt32(),1,16384);height=Limit(reader.ReadInt32(),1,16384);
    Limit(width*height,1,40000000);
    count=Limit(reader.ReadInt32(),1,4000000);vertices=Limit(reader.ReadInt32(),4,2304);
    int n=Limit(reader.ReadInt32(),3,13200);
    if(n%3!=0||map.Length!=24L+n*2+8L*vertices*(count+1))throw new InvalidDataException("Unexpected geometry length.");
    coords=new byte[8*vertices];posed=new float[2*vertices];original=new float[2*vertices];
    order=new ushort[n];
    for(int i=0;i<n;i++)order[i]=(ushort)Limit(reader.ReadUInt16(),0,vertices-1);
    Read(map,coords);Buffer.BlockCopy(coords,0,original,0,coords.Length);Check(original);
    raw=new byte[width*height*8];src=new ushort[width*height*4];dst=new ushort[src.Length];
    rows=new List<Triangle>[(height+Strip-1)/Strip];
    for(int i=0;i<rows.Length;i++)rows[i]=new List<Triangle>(96);
    for(int f=0;f<count;f++){
      Read(map,coords);Buffer.BlockCopy(coords,0,posed,0,coords.Length);Check(posed);
      if(!still||f==0){
        Read(input,raw);
        Buffer.BlockCopy(raw,0,src,0,raw.Length);
      }
      Array.Clear(dst,0,dst.Length);
      foreach(var row in rows)row.Clear();
      for(int i=0;i<n;i+=3)Add(order[i],order[i+1],order[i+2]);
      Parallel.For(0,rows.Length,parallel,Scan);
      Buffer.BlockCopy(dst,0,raw,0,raw.Length);
      output.Write(raw,0,raw.Length);
    }
    output.Flush();
  }
  public static int Main(string[] args){
     try {
       using(var map=File.OpenRead("pose.zxm"))
       using(var input=Console.OpenStandardInput())
       using(var output=Console.OpenStandardOutput())new MeshPass().Render(map,input,output,args.Length==1&&args[0]=="--still");
       return 0;
     }catch(Exception e){Console.Error.WriteLine(e.Message);return 2;}
  }
 }
}
