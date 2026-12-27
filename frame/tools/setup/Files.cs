using System;
using System.IO;
using System.Text;
using System.Linq;
using System.Diagnostics;
using System.Collections.Generic;
using System.Security.Cryptography;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using Microsoft.Win32.SafeHandles;

// Every mutable path is derived from a hash-pinned manifest. User data is
// deliberately outside it. Never delete the old installation or copy by glob.
internal sealed class Files {
    internal const string ListName = "安装文件校验.json";
    internal volatile bool Stop;
    internal Action<int,string,bool> Progress = delegate {};
    internal string Backup;
    internal int Published;
    internal int Checked;
    internal string Location;
    readonly byte[] block = new byte[1024*1024];
    static readonly StringComparer Equal = StringComparer.OrdinalIgnoreCase;
    static readonly string[] Protected = {"工程", "数据", "缓存", "音乐库", ListName};
    readonly HashSet<string> made = new HashSet<string>(Equal);
    bool committing;
    int last = -1;
    string label = "";
    sealed class Entry {
        public string Name, Hash, Prior, Destination, Temp, Original, FileId;
        public long Size, Offset;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct HandleInfo {
        public uint Attributes;
        public System.Runtime.InteropServices.ComTypes.FILETIME Created, Accessed, Written;
        public uint Volume, High, Low, Links, IdHigh, IdLow;
    }
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool GetFileInformationByHandle(SafeFileHandle file,out HandleInfo info);
    static string Identity(FileStream file) {
        HandleInfo info;
        Require(GetFileInformationByHandle(file.SafeFileHandle,out info) && info.Links==1 &&
            (info.Attributes&(uint)FileAttributes.ReparsePoint)==0,"目标含硬链接或重定向文件，请换用普通文件夹。");
        return info.Volume+"-"+info.IdHigh+"-"+info.IdLow;
    }
    static void Require(bool ok,string text) { if(!ok)throw new IOException(text); }
    static void Part(string name) {
        Require(!String.IsNullOrEmpty(name) && name.IndexOfAny(Path.GetInvalidFileNameChars())<0 &&
            name.TrimEnd(' ','.')==name && !Regex.IsMatch(name,@"^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$)(\.|$)",RegexOptions.IgnoreCase),
            "目录名称无效，请换用简短路径。");
    }
    static FileAttributes? Attributes(string name) {
        try {
            var a=File.GetAttributes(name);
            Require((a & FileAttributes.ReparsePoint)==0,"不允许重定向或链接路径。请检查 "+name);
            return a;
        } catch(FileNotFoundException) {return null;} catch(DirectoryNotFoundException) {return null;}
    }
    static bool Folder(string full) {
        string dir=Path.GetPathRoot(full);
        foreach(string part in full.Substring(dir.Length).Split(new[]{'\\'},StringSplitOptions.RemoveEmptyEntries)) {
            dir=Path.Combine(dir,part);
            var a=Attributes(dir);
            if(!a.HasValue)return false;
            Require((a.Value & FileAttributes.Directory)!=0,"文件占用了安装目录 "+dir);
        }
        return true;
    }
    internal static bool FileAt(string file) {
        if(!Folder(Path.GetDirectoryName(file)))return false;
        var a=Attributes(file);
        Require(!a.HasValue || (a.Value & FileAttributes.Directory)==0,"目标位置已有同名目录 "+file);
        return a.HasValue;
    }
    static bool Under(string root,string path) {
        return path.StartsWith(root+"\\",StringComparison.OrdinalIgnoreCase);
    }
    static string Target(string dir,bool test) {
        dir=dir.Trim().Replace('/','\\').TrimEnd('\\');
        Require(Regex.IsMatch(dir,@"^[a-zA-Z]:\\.+")&&dir.Length<220,"请指定本地磁盘内的文件夹。");
        var parts=dir.Substring(3).Split('\\');
        foreach(var part in parts)Part(part);
        Require(Equal.Equals(dir,Path.GetFullPath(dir))&&!Protected.Contains(parts.Last(),Equal),"不能安装到素材或数据目录。");
        var drive=new DriveInfo(Path.GetPathRoot(dir));
        Require(drive.IsReady&&(drive.DriveType==DriveType.Fixed||drive.DriveType==DriveType.Removable),"请选择可用的本地磁盘。");
        if(test)Require(parts.Take(parts.Length-1).Contains("帧序安装验收",Equal)&&
            String.Equals(Path.GetPathRoot(dir),Path.GetPathRoot(AppDomain.CurrentDomain.BaseDirectory),StringComparison.OrdinalIgnoreCase),
            "静默验收仅能写入同一磁盘「帧序安装验收」的测试子目录。");
        Folder(dir);
        for(string up=Path.GetDirectoryName(dir);!String.IsNullOrEmpty(up);up=Path.GetDirectoryName(up))
            Require(!FileAt(Path.Combine(up,ListName)),"请勿将新版装进原安装目录的子文件夹。");
        return dir;
    }
    void EnsureFolder(string dir) {
        if(Folder(dir))return;
        string parent=Path.GetDirectoryName(dir);
        Require(parent!=null,"无法创建目录 "+dir);
        EnsureFolder(parent);
        Directory.CreateDirectory(dir);
        Require(Folder(dir),"无法创建目录 "+dir);
        if(Equal.Equals(dir,Location)||Under(Location,dir))made.Add(dir);
    }
    static string Hex(byte[] sum) {return BitConverter.ToString(sum).Replace("-","").ToLowerInvariant();}
    static string Digest(byte[] data) {using(var sha=new SHA256CryptoServiceProvider())return Hex(sha.ComputeHash(data));}
    void Check(){if(Stop&&!committing)throw new OperationCanceledException();}
    void Tick(int value,string text) {
        Check();
        value=Math.Max(value,last);
        if(last==value&&label==text)return;
        last=value;label=text;Progress(value,text,!committing);
    }
    string Pump(Stream stream,long size,Stream dest,Action<long> progress) {
        using(var sha=new SHA256CryptoServiceProvider()){
            long total=0;
            while(total<size){
                Check();
                int n=stream.Read(block,0,(int)Math.Min(block.Length,size-total));
                Require(n>0,"文件不完整。请重新复制安装包。");
                sha.TransformBlock(block,0,n,null,0);
                if(dest!=null)dest.Write(block,0,n);
                total+=n;
                if(progress!=null)progress(total);
            }
            sha.TransformFinalBlock(block,0,0);
            return Hex(sha.Hash);
        }
    }
    static FileStream Read(string file) {
        Require(FileAt(file),"找不到 "+file+"，请检查文件是否已移动。");
        return new FileStream(file,FileMode.Open,FileAccess.Read,FileShare.Read,65536,FileOptions.SequentialScan);
    }
    string Existing(string file,Action<long> progress=null) {
        using(var stream=Read(file)){
            Identity(stream);
            return Pump(stream,stream.Length,null,progress);
        }
    }
    static List<Entry> Parse(byte[] bytes,bool incoming) {
        var parser=new JavaScriptSerializer{MaxJsonLength=64*1024*1024,RecursionLimit=10};
        var doc=(Dictionary<string,object>)parser.DeserializeObject(Encoding.UTF8.GetString(bytes).TrimStart('\uFEFF'));
        Require((string)doc["name"]=="帧序"&&(!incoming||(string)doc["version"]==Release.Version),"清单版本不一致。");
        var all=new List<Entry>();var seen=new HashSet<string>(Equal);
        long offset=4+bytes.LongLength;
        foreach(object[] row in (object[])doc["sha256"]){
            string key=(string)row[0],sum=(string)row[2];
            long length=Convert.ToInt64(row[1]);
            string[] parts=key.Split('\\');
            foreach(var part in parts)Part(part);
            Require(!Protected.Contains(parts[0],Equal)&&seen.Add(key)&&length>=0&&Regex.IsMatch(sum,"^[a-f0-9]{64}$"),"清单路径、长度或校验码有误。");
            all.Add(new Entry{Name=key,Size=length,Hash=sum,Offset=offset});
            checked {offset+=length;}
        }
        Require(seen.Contains("帧序.exe")&&seen.Contains("zx-agent.exe")&&seen.Contains("resources\\app.asar")&&
            offset==Convert.ToInt64(doc["size"])+4+bytes.LongLength&&(!incoming||offset==Release.Bytes),"清单缺少程序组件。");
        return all;
    }
    static void ClosedApp(string dir) {
        foreach(string name in new[]{"帧序","zx-agent"})
            foreach(var proc in Process.GetProcessesByName(name))using(proc){
                string exe;
                try{exe=proc.MainModule.FileName;}catch{continue;}
                Require(!Under(dir,exe),"请先退出帧序和正在使用的外部 Agent 连接程序，再继续安装。");
            }
    }
    static long Sum(IEnumerable<Entry> rows){return Math.Max(1L,rows.Sum(x=>x.Size));}
    static int Scale(int begin,int span,long count,long total){return begin+(int)Math.Min(span,count*(double)span/total);}
    List<Entry> Plan(List<Entry> all,byte[] manifest) {
        var prior=new Dictionary<string,Entry>(Equal);
        var checkpoint=Path.Combine(Location,ListName);
        if(FileAt(checkpoint)){
            string old=Existing(checkpoint);
            Require(old==Release.Manifest||Release.Trusted.Split(',').Contains(old),"无法识别原安装清单。请保留原目录并选择另一空文件夹。");
            byte[] data=File.ReadAllBytes(checkpoint);
            Require(Digest(data)==old,"原安装清单已更改。");
            foreach(var row in Parse(data,false))prior.Add(row.Name,row);
            prior.Add(ListName,new Entry{Hash=old,Size=data.LongLength,Name=ListName});
            ClosedApp(Location);
        } else if(Folder(Location)){
            Require(!Directory.EnumerateFileSystemEntries(Location).Any(),"这个目录已有其他文件。请选空文件夹或原版帧序安装目录。");
        }
        // An identical developer release has extra tracked sources. Preserve
        // its own manifest while checking and repairing the common runtime.
        if(!prior.ContainsKey(ListName)||prior[ListName].Hash!=Release.Developer)
            all.Add(new Entry{Name=ListName,Offset=4,Hash=Release.Manifest,Size=manifest.LongLength});
        long total=Sum(all),done=0;
        var work=new List<Entry>();
        foreach(var row in all) {
            Check();
            var file=Path.Combine(Location,row.Name);
            Require(Under(Location,file)&&file.Length<255,"安装路径太长，请选择靠近盘符根目录的位置。");
            row.Destination=file;
            if(FileAt(file)) {
                string current=Existing(file,n=>Tick(24+Scale(0,20,done+n,total),"核对安装位置"));
                if(current!=row.Hash){
                    Entry before;
                    Require(prior.TryGetValue(row.Name,out before)&&current==before.Hash,"保留本机改动，未覆盖 "+row.Name+"。请另选空文件夹安装。");
                    row.Prior=current;work.Add(row);
                }
            } else work.Add(row);
            done+=row.Size;
            Tick(Scale(24,20,done,total),"核对安装位置");
        }
        Checked=all.Count-1;
        // The executable and manifest become visible only after all dependencies.
        return work.OrderBy(r=>r.Name==ListName?2:r.Name=="帧序.exe"?1:0).ToList();
    }
    void Extract(List<Entry> work,FileStream package,string staging) {
        long total=Sum(work),done=0;
        EnsureFolder(staging);
        int i=0;
        foreach(var row in work) {
            Check();
            row.Temp=Path.Combine(staging,(i++)+".part");
            if(row.Prior!=null){
                row.Original=Path.Combine(Backup,row.Name);
                Require(row.Original.Length<255,"目录过长，无法备份旧文件。请选择较短的安装位置。");
            }
            package.Position=row.Offset;
            Require(Folder(staging),"临时目录不可用。");
            using(var temp=new FileStream(row.Temp,FileMode.CreateNew,FileAccess.ReadWrite,FileShare.None,65536)){
                row.FileId=Identity(temp);
                string sum=Pump(package,row.Size,temp,n=>Tick(Scale(44,28,done+n,total),"正在准备程序文件"));
                Require(sum==row.Hash,"文件校验未通过 "+row.Name);
                temp.Flush();
            }
            done+=row.Size;
        }
    }
    static void Own(Entry row,string path) {
        using(var file=Read(path))Require(Identity(file)==row.FileId,"临时文件被更改。");
    }
    void Publish(List<Entry> work){
        var finished=new List<Entry>();
        Check();committing=true;
        Tick(72,"正在写入程序文件");
        try {
            foreach(var row in work){
                EnsureFolder(Path.GetDirectoryName(row.Destination));
                Own(row,row.Temp);
                if(row.Prior==null){
                    Require(!FileAt(row.Destination),"安装期间出现同名文件，请检查 "+row.Name);
                    File.Move(row.Temp,row.Destination);
                }else{
                    EnsureFolder(Path.GetDirectoryName(row.Original));
                    Require(!FileAt(row.Original)&&Existing(row.Destination)==row.Prior,"安装期间文件发生更改。请检查 "+row.Name);
                    File.Replace(row.Temp,row.Destination,row.Original,true);
                }
                finished.Add(row);
                Tick(Scale(72,9,finished.Count,work.Count),"正在写入程序文件");
            }
            long total=Sum(work),done=0;
            foreach(var row in work){
                Require(Existing(row.Destination,n=>Tick(Scale(81,19,done+n,total),"复核已安装文件"))==row.Hash,"安装后校验失败 "+row.Name);
                if(row.Prior!=null)Require(Existing(row.Original)==row.Prior,"备份校验失败 "+row.Name);
                done+=row.Size;
            }
            Published=finished.Count;
        } catch(Exception failed){
            Tick(last,"正在恢复安装前的文件");
            bool incomplete=false;
            finished.Reverse();
            foreach(var row in finished)try{
                Own(row,row.Destination);
                Require(Existing(row.Destination)==row.Hash&&!FileAt(row.Temp)&&Folder(Path.GetDirectoryName(row.Temp)),"安装文件有变动。");
                if(row.Prior==null)File.Move(row.Destination,row.Temp);
                else{
                    Require(Existing(row.Original)==row.Prior,"备份文件有变动。");
                    File.Replace(row.Original,row.Destination,row.Temp,true);
                }
            }catch{incomplete=true;}
            if(incomplete)throw new IOException("恢复未全部完成，请保留目录和备份 "+(Backup??Location)+"。"+failed.Message);
            throw new IOException("安装未完成，已撤销本次写入。"+failed.Message);
        }
    }
    void Clean(List<Entry> work){
        // Never recursively erase a folder. Remove only our own temporary handles
        // and directories which we created and which remain empty.
        foreach(var row in work)try{
            if(row.FileId!=null&&FileAt(row.Temp)){Own(row,row.Temp);File.Delete(row.Temp);}
        }catch{}
        foreach(var dir in made.OrderByDescending(s=>s.Length))try{
            if(Folder(dir)&&!Directory.EnumerateFileSystemEntries(dir).Any())Directory.Delete(dir,false);
        }catch{}
    }
    internal void Run(string dir,bool test){
        Location=Target(dir,test);
        string slot=Digest(Encoding.UTF8.GetBytes(Location.ToUpperInvariant()));
        using(var gate=new System.Threading.Mutex(false,@"Local\ZhenxuInstaller-"+slot)){
            try{Require(gate.WaitOne(0),"已有安装程序正在使用此文件夹。");}
            catch(System.Threading.AbandonedMutexException){}
            try{Install();}
            finally{gate.ReleaseMutex();}
        }
    }
    void Install(){
        if(FileAt(Path.Combine(Location,ListName)))ClosedApp(Location);
        string source=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,Release.Payload);
        Require(FileAt(source),"请将「"+Release.Payload+"」和安装程序放在同一文件夹。");
        using(var package=Read(source)){
            Tick(0,"检查完整安装包");
            Require(package.Length==Release.Bytes&&Pump(package,package.Length,null,n=>Tick(Scale(0,24,n,Release.Bytes),"检查完整安装包"))==Release.Hash,
                "数据包损坏或版本不匹配，请重新复制完整的两份安装文件。");
            package.Position=0;
            var input=new BinaryReader(package);
            int length=input.ReadInt32();
            Require(length>0&&length<64*1024*1024,"安装清单长度有误。");
            byte[] manifest=input.ReadBytes(length);
            Require(Digest(manifest)==Release.Manifest,"安装清单校验失败。");
            var work=Plan(Parse(manifest,true),manifest);
            if(work.Count>0){
                var drive=new DriveInfo(Path.GetPathRoot(Location));
                Require(drive.AvailableFreeSpace>Sum(work)+256*1024*1024,"安装位置剩余空间不足，请更换磁盘。");
                string nonce=Guid.NewGuid().ToString("N").Substring(0,12);
                string staging=Path.Combine(Location,".zx-install-"+nonce);
                if(work.Any(x=>x.Prior!=null))Backup=Path.Combine(Location,"更新前-"+DateTime.Now.ToString("yyyyMMdd-HHmmss")+"-"+nonce);
                Require(!Folder(staging)&&(Backup==null||!Folder(Backup)),"临时目录冲突，请重试。");
                try{
                    Extract(work,package,staging);
                    if(Backup!=null)ClosedApp(Location);
                    Publish(work);
                }finally{Clean(work);}
            }
            Tick(100,"安装完成");
        }
    }
}
