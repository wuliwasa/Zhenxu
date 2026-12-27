// 帧序 | headless RGBA16 pipeline. Program text is baked in at build time.
// Only finite, fixed-size numeric uniforms and media pixels are sent by a job.
using System;
using System.IO;
using System.Text;
using System.Collections.Generic;
using System.Threading.Tasks;
using System.Runtime.InteropServices;
using System.Reflection;
using Ptr=System.IntPtr;
[assembly: AssemblyTitle("帧序 · 光效合成")]
[assembly: AssemblyProduct("帧序")]
namespace Zhenxu {
 sealed class LightPass {
  const string GL="libGLESv2.dll", EGL="libEGL.dll";
  const int None=0x3038,Target=0x0de1,Fbo=0x8d40,Unit=0x84c0,RGBA=0x1908,U16=0x1403;
  const int K=32;
  [DllImport("kernel32.dll",ExactSpelling=true)] static extern bool SetDefaultDllDirectories(int flags);
  [DllImport("kernel32.dll",CharSet=CharSet.Unicode, SetLastError=true)] static extern Ptr LoadLibraryEx(string name,Ptr file,int flags);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate Ptr GetPlatform(int kind, Ptr value,int[] attrs);
  [DllImport(EGL,ExactSpelling=true)] static extern Ptr eglGetDisplay(Ptr display);
  [DllImport(EGL,ExactSpelling=true)] static extern Ptr eglGetProcAddress(string s);
  [DllImport(EGL,ExactSpelling=true)] static extern int eglInitialize(Ptr d,out int major,out int minor);
  [DllImport(EGL,ExactSpelling=true)] static extern int eglGetError();
  [DllImport(EGL,ExactSpelling=true)] static extern int eglChooseConfig(Ptr d,int[] a,out Ptr cfg,int max,out int size);
  [DllImport(EGL,ExactSpelling=true)] static extern Ptr eglCreateContext(Ptr d,Ptr config,Ptr parent,int[] a);
  [DllImport(EGL,ExactSpelling=true)] static extern Ptr eglCreatePbufferSurface(Ptr d,Ptr config,int[] a);
  [DllImport(EGL,ExactSpelling=true)] static extern int eglMakeCurrent(Ptr d,Ptr r,Ptr w,Ptr ctx);
  [DllImport(EGL,ExactSpelling=true)] static extern int eglDestroyContext(Ptr d,Ptr ctx);
  [DllImport(EGL,ExactSpelling=true)] static extern int eglDestroySurface(Ptr d,Ptr s);
  [DllImport(EGL,ExactSpelling=true)] static extern int eglTerminate(Ptr d);
  [DllImport(GL,ExactSpelling=true)] static extern Ptr glGetString(int name);
  [DllImport(GL,ExactSpelling=true)] static extern int glGetError();
  [DllImport(GL,ExactSpelling=true)] static extern void glGetIntegerv(int key,out int val);
  [DllImport(GL,ExactSpelling=true)] static extern void glDisable(int cap);
  [DllImport(GL,ExactSpelling=true)] static extern int glCreateShader(int type);
  [DllImport(GL,ExactSpelling=true)] static extern void glShaderSource(int sh,int n,string[] source,Ptr sizes);
  [DllImport(GL,ExactSpelling=true)] static extern void glCompileShader(int sh);
  [DllImport(GL,ExactSpelling=true)] static extern void glGetShaderiv(int sh,int name,out int value);
  [DllImport(GL,ExactSpelling=true)] static extern void glGetShaderInfoLog(int sh,int max,Ptr written,StringBuilder message);
  [DllImport(GL,ExactSpelling=true)] static extern int glCreateProgram();
  [DllImport(GL,ExactSpelling=true)] static extern void glAttachShader(int pr,int sh);
  [DllImport(GL,ExactSpelling=true)] static extern void glDeleteShader(int sh);
  [DllImport(GL,ExactSpelling=true)] static extern void glLinkProgram(int pr);
  [DllImport(GL,ExactSpelling=true)] static extern void glGetProgramiv(int pr,int name,out int value);
  [DllImport(GL,ExactSpelling=true)] static extern void glGetProgramInfoLog(int pr,int max,Ptr written,StringBuilder message);
  [DllImport(GL,ExactSpelling=true)] static extern void glUseProgram(int pr);
  [DllImport(GL,ExactSpelling=true)] static extern void glDeleteProgram(int pr);
  [DllImport(GL,ExactSpelling=true)] static extern int glGetUniformLocation(int pr,string name);
  [DllImport(GL,ExactSpelling=true)] static extern void glUniform1i(int loc,int x);
  [DllImport(GL,ExactSpelling=true)] static extern void glUniform4fv(int loc,int n,Ptr v);
  [DllImport(GL,ExactSpelling=true)] static extern void glViewport(int x,int y,int w,int h);
  [DllImport(GL,ExactSpelling=true)] static extern void glGenTextures(int n,out int obj);
  [DllImport(GL,ExactSpelling=true)] static extern void glDeleteTextures(int n,ref int obj);
  [DllImport(GL,ExactSpelling=true)] static extern void glActiveTexture(int index);
  [DllImport(GL,ExactSpelling=true)] static extern void glBindTexture(int target,int obj);
  [DllImport(GL,ExactSpelling=true)] static extern void glTexParameteri(int target,int name,int val);
  [DllImport(GL,ExactSpelling=true)] static extern void glTexStorage2D(int target,int levels,int fmt,int width,int height);
  [DllImport(GL,ExactSpelling=true)] static extern void glTexSubImage2D(int target,int level,int x,int y,int w,int h,int fmt,int kind,Ptr data);
  [DllImport(GL,ExactSpelling=true)] static extern void glGenerateMipmap(int target);
  [DllImport(GL,ExactSpelling=true)] static extern void glGenFramebuffers(int n,out int obj);
  [DllImport(GL,ExactSpelling=true)] static extern void glDeleteFramebuffers(int n,ref int obj);
  [DllImport(GL,ExactSpelling=true)] static extern void glBindFramebuffer(int target,int fb);
  [DllImport(GL,ExactSpelling=true)] static extern void glFramebufferTexture2D(int target,int attach,int src,int tex,int level);
  [DllImport(GL,ExactSpelling=true)] static extern int glCheckFramebufferStatus(int target);
  [DllImport(GL,ExactSpelling=true)] static extern void glDrawArrays(int mode,int first,int n);
  [DllImport(GL,ExactSpelling=true)] static extern void glReadPixels(int x,int y,int w,int h,int fmt,int kind,Ptr buffer);
  Ptr d=Ptr.Zero,ctx=Ptr.Zero,s=Ptr.Zero;
  int width,height,levels;
  int[] textures=new int[4],buffers=new int[4];
  Dictionary<int,int> programs=new Dictionary<int,int>();
  static void Ensure(bool test,string message){if(!test)throw new InvalidDataException(message);}
  static void E(bool state){if(!state)throw new IOException("EGL 0x"+eglGetError().ToString("X"));}
  static void Check(string phase){int error=glGetError();if(error!=0)throw new IOException(phase+" GL 0x"+error.ToString("X"));}
  static void Library(string root){
    string dir=Path.GetFullPath(root);
    Ensure(SetDefaultDllDirectories(0x800),"Windows 运行环境不支持安全加载");
    foreach(string file in new[]{GL,EGL}){
       string name=Path.Combine(dir,file);
       Ensure(File.Exists(name)&&LoadLibraryEx(name,Ptr.Zero,0x900)!=Ptr.Zero,"无法读取图形运行库 "+file);
    }
  }
  void Device(bool cpu){
    if(cpu){
       Ptr fn=eglGetProcAddress("eglGetPlatformDisplayEXT");
       Ensure(fn!=Ptr.Zero,"软件图形接口不可用");
       var platform=(GetPlatform)Marshal.GetDelegateForFunctionPointer(fn,typeof(GetPlatform));
       d=platform(0x3202,Ptr.Zero,new int[]{0x3203,0x3208,0x3209,0x320B,None});
    }else d=eglGetDisplay(Ptr.Zero);
    E(d!=Ptr.Zero);
    int major,minor,n;
    E(eglInitialize(d,out major,out minor)!=0);
    Ptr config;
    E(eglChooseConfig(d,new int[]{0x3033,1,0x3040,64,0x3024,8,0x3023,8,0x3022,8,0x3021,8,None},out config,1,out n)!=0&&n>0);
    ctx=eglCreateContext(d,config,Ptr.Zero,new int[]{0x3098,3,None});E(ctx!=Ptr.Zero);
    s=eglCreatePbufferSurface(d,config,new int[]{0x3057,1,0x3056,1,None});E(s!=Ptr.Zero);
    E(eglMakeCurrent(d,s,s,ctx)!=0);
    string renderer=Marshal.PtrToStringAnsi(glGetString(0x1F01));
    string extensions=Marshal.PtrToStringAnsi(glGetString(0x1F03));
    Console.Error.WriteLine("DEVICE "+renderer);
    Ensure(extensions.Contains("GL_EXT_texture_norm16"),"图形设备不支持 16 位纹理");
    glDisable(0x0bd0);
    glViewport(0,0,width,height);
    Check("设备");
  }
  void Close(){
   if(ctx!=Ptr.Zero){
     if(s!=Ptr.Zero){
       foreach(int pr in programs.Values)glDeleteProgram(pr);
       for(int i=0;i<4;i++){
         if(buffers[i]!=0)glDeleteFramebuffers(1,ref buffers[i]);
         if(textures[i]!=0)glDeleteTextures(1,ref textures[i]);
         buffers[i]=textures[i]=0;
       }
       eglMakeCurrent(d,Ptr.Zero,Ptr.Zero,Ptr.Zero);
       eglDestroySurface(d,s);
     }
     eglDestroyContext(d,ctx);
   }
   if(d!=Ptr.Zero)eglTerminate(d);
   ctx=s=d=Ptr.Zero;
  }
  int Shader(string text,int type){
    int code,sh=glCreateShader(type);
    glShaderSource(sh,1,new string[]{text},Ptr.Zero);
    glCompileShader(sh);
    glGetShaderiv(sh,0x8B81,out code);
    if(code==0){
       var msg=new StringBuilder(2560);
       glGetShaderInfoLog(sh,msg.Capacity,Ptr.Zero,msg);
       throw new IOException("无法编译光效 "+msg.ToString());
    }
    return sh;
  }
  int Program(string[] lib,int id){
    int pr;
    if(programs.TryGetValue(id,out pr))return pr;
    Ensure(id>=0&&id+1<lib.Length,"光效编号无效");
    pr=glCreateProgram();
    int vs=Shader(lib[0],0x8b31),fs=Shader(lib[id+1],0x8b30);
    glAttachShader(pr,vs);glAttachShader(pr,fs);
    glLinkProgram(pr);glDeleteShader(vs);glDeleteShader(fs);
    int ok;glGetProgramiv(pr,0x8b82,out ok);
    if(ok==0){
       var msg=new StringBuilder(2048);
       glGetProgramInfoLog(pr,msg.Capacity,Ptr.Zero,msg);
       throw new IOException(msg.ToString());
    }
    programs.Add(id,pr);
    glUseProgram(pr);
    glUniform1i(glGetUniformLocation(pr,"image"),0);
    glUniform1i(glGetUniformLocation(pr,"prior"),1);
    Check("程序 "+id);
    return pr;
  }

  void Surface(int index){
    if(textures[index]!=0)return;
    glGenTextures(1,out textures[index]);
    glBindTexture(Target,textures[index]);
    glTexStorage2D(Target,levels,0x805B,width,height);
    glTexParameteri(Target,0x2801,0x2601);glTexParameteri(Target,0x2800,0x2601);
    glTexParameteri(Target,0x2802,0x812F);glTexParameteri(Target,0x2803,0x812F);
    glGenFramebuffers(1,out buffers[index]);
    glBindFramebuffer(Fbo,buffers[index]);
    glFramebufferTexture2D(Fbo,0x8ce0,Target,textures[index],0);
    Ensure(glCheckFramebufferStatus(Fbo)==0x8cd5,"无法分配 16 位光效缓冲区");
    int fmt,kind;
    glGetIntegerv(0x8b9b,out fmt);glGetIntegerv(0x8b9a,out kind);
    Ensure(fmt==RGBA&&kind==U16,"当前图形驱动不支持 16 位回读");
    Check("帧缓冲");
  }
  string[] ReadBank(){
    using(var bank=new BinaryReader(Assembly.GetExecutingAssembly().GetManifestResourceStream("Programs"))){
      int count=bank.ReadInt32();
      string[] text=new string[count];
      for(int i=0;i<count;i++)text[i]=Encoding.UTF8.GetString(bank.ReadBytes(bank.ReadInt32()));
      return text;
    }
  }
  [DllImport("kernel32.dll",ExactSpelling=true)] static extern Ptr GetStdHandle(int number);
  [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)] static extern bool WriteFile(Ptr dest,Ptr buf,int size,out int count,Ptr asyncPtr);
  // ConsoleStream silently ignores a broken pipe on Windows. A partial frame
  // must reject the render even when the downstream process exits with code 0.
  unsafe static void Send(Ptr dest,byte[] data){
    fixed(byte* start=data){
      for(int i=0;i<data.Length;){
        int written;
        if(!WriteFile(dest,(Ptr)(start+i),Math.Min(2097152,data.Length-i),out written,Ptr.Zero)||written<=0)
          throw new IOException("下游合成管道未接收完整画面 "+Marshal.GetLastWin32Error());
        i+=written;
      }
    }
  }
  static void Fill(Stream source,byte[] data){
    for(int n=0;n<data.Length;){
      int m=source.Read(data,n,data.Length-n);
      if(m<=0)throw new EndOfStreamException("上游画面不足");
      n+=m;
    }
  }
  unsafe void Work(bool cpu){
    var reader=new BinaryReader(Console.OpenStandardInput(65536));
    var dst=GetStdHandle(-11);
    Ensure(reader.ReadInt32()==0x3146585a,"光效配置错误");
    width=reader.ReadInt32();height=reader.ReadInt32();
    int count=reader.ReadInt32(),hold=reader.ReadInt32(),size=reader.ReadInt32();
    bool paired=hold==2;
    Ensure(width>0&&height>0&&width<=16384&&height<=16384&&((long)width)*height<=41943040&&count>0&&count<=1000000&&size>=1&&size<=48&&(hold==0||hold==1||paired),"光效处理范围错误");
    string[] bank=ReadBank();
    int[] flags=new int[size],codes=new int[size],program=new int[size],loc=new int[size];
    int longest=Math.Max(width,height); levels=1;
    for(int i=0;i<size;i++){
      codes[i]=reader.ReadInt32();
      flags[i]=reader.ReadInt32();
      Ensure(flags[i]>=0&&flags[i]<4,"通道标记错误");
      if((flags[i]&2)!=0&&levels==1)for(int v=longest;v>1;v>>=1)levels++;
    }
    int npar=checked(count*size*K*4);
    Ensure(npar<=128*1024*1024,"光效分段过长");
    byte[] parameters=reader.ReadBytes(npar);
    Ensure(parameters.Length==npar,"光效参数不完整");
    try{Device(cpu);}catch{if(cpu)throw;Close();Device(true);}
    for(int i=0;i<size;i++){
       program[i]=Program(bank,codes[i]);
       loc[i]=glGetUniformLocation(program[i],"u[0]");
    }
    glActiveTexture(Unit);Surface(0);
    byte[] raw=new byte[checked(width*height*8)];
    byte[][] result={new byte[raw.Length],new byte[raw.Length]};
    byte[] reserve=paired?new byte[raw.Length]:null;
    Task flushing=null,reading=null;
    fixed(byte* table=parameters){
     for(int f=0;f<count;f++){
       glActiveTexture(Unit);
       if(hold!=1||f==0){
         if(reading!=null)reading.GetAwaiter().GetResult();
         else Fill(reader.BaseStream,raw);
         glBindTexture(Target,textures[0]);
         fixed(byte* src=raw)glTexSubImage2D(Target,0,0,0,width,height,RGBA,U16,(Ptr)src);
         Check("上传");
         // The texture stores a complete copy. Fill the next frame while the
         // GPU draws this one, without another frame-sized staging allocation.
         if(!paired&&hold==0&&f+1<count)reading=Task.Run(()=>Fill(reader.BaseStream,raw));
       }
       int current=0,prior=0;
       for(int i=0;i<size;i++){
          if((flags[i]&1)!=0)prior=current;
          int next=1;
          while(next==prior||next==current)next++;
          Surface(next);
          glActiveTexture(Unit+1);glBindTexture(Target,textures[prior]);
          glActiveTexture(Unit);glBindTexture(Target,textures[current]);
          if((flags[i]&2)!=0){
             glTexParameteri(Target,0x2801,0x2703);
             glGenerateMipmap(Target);
          }else glTexParameteri(Target,0x2801,0x2601);
          glBindFramebuffer(Fbo,buffers[next]);
          glUseProgram(program[i]);
          glUniform4fv(loc[i],K/4,(Ptr)(table+(f*size+i)*K*4));
          glDrawArrays(4,0,3);
          Check("光效 "+codes[i]);
          current=next;
       }
       byte[] pixels=result[f&1];
       fixed(byte* mem=pixels)glReadPixels(0,0,width,height,RGBA,U16,(Ptr)mem);
       Check("回读");
       if(flushing!=null)flushing.Wait();
       byte[] original=raw;
       if(paired){raw=reserve;reserve=original;}
       flushing=Task.Run(()=>{
          if(paired)Send(dst,original);
          Send(dst,pixels);
       });
     }
    }
    if(flushing!=null)flushing.Wait();

  }
  static int Main(string[] args){
    LightPass pass=new LightPass();
    Console.OutputEncoding=new UTF8Encoding(false);
    try{
      Ensure(args.Length==2,"需要本机运行库与绘制方式");
      Library(args[0]);
      pass.Work(args[1]=="cpu");
      return 0;
    }catch(Exception error){
      Console.Error.WriteLine("光效合成失败 · "+error.GetBaseException().Message);
      return 1;
    }finally{pass.Close();}
  }
 }
}
