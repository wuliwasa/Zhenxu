using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;

[assembly: AssemblyTitle("帧序安装")]
[assembly: AssemblyCompany("帧序")]
[assembly: AssemblyProduct("帧序")]
[assembly: AssemblyDescription("帧序 · 离线安装程序")]
[assembly: AssemblyVersion(Release.Version)]
[assembly: AssemblyFileVersion(Release.Version)]

internal static class Program {
    [STAThread]
    static int Main(string[] args) {
        if(args.Length!=0){
            // Noninteractive acceptance runs never launch the editor, register
            // file associations, create shortcuts or touch a normal install path.
            if(args.Length!=2 || args[0]!="--test-install")return 2;
            try{
                var job=new Files();
                job.Run(args[1],true);
                Console.WriteLine("帧序 "+Release.Version+"  已校验 "+job.Checked+" 项，写入 "+job.Published+" 项。");
                return 0;
            }catch(Exception e){Console.Error.WriteLine(e.Message);return 1;}
        }
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new Wizard());
        return 0;
    }
}
internal sealed class Wizard : Form {
    static readonly Color Base=Color.FromArgb(19,22,25), Line=Color.FromArgb(48,54,60), Mint=Color.FromArgb(108,225,195),
        Muted=Color.FromArgb(169,181,191), Ink=Color.FromArgb(239,244,246);
    readonly TextBox target=new TextBox();
    readonly CheckBox link=new CheckBox();
    readonly Panel edit=new Panel(),track=new Panel(),fill=new Panel();
    readonly Button browse,primary,cancel;
    readonly Label title,note,step,percent,footer;
    Files job;
    bool busy,done,canStop;

    Label L(string text,int x,int y,int w,int h,float size,Color color,bool strong=false) {
        var box=new Label{Text=text,Bounds=new Rectangle(x,y,w,h),Font=new Font("Microsoft YaHei UI",size,strong?FontStyle.Bold:FontStyle.Regular),
            ForeColor=color,AutoEllipsis=true,UseMnemonic=false,TextAlign=ContentAlignment.MiddleLeft};
        Controls.Add(box);return box;
    }
    Button B(string text,int x,int y,int w,int h,bool green=false) {
        var b=new Button{Text=text,FlatStyle=FlatStyle.Flat,Bounds=new Rectangle(x,y,w,h),
            Font=new Font("Microsoft YaHei UI",10,green?FontStyle.Bold:FontStyle.Regular),
            BackColor=green?Mint:Line,ForeColor=green?Base:Ink,Cursor=Cursors.Hand};
        b.FlatAppearance.BorderSize=0;
        b.FlatAppearance.MouseOverBackColor=green?Color.FromArgb(135,235,209):Color.FromArgb(62,69,78);
        b.FlatAppearance.MouseDownBackColor=green?Color.FromArgb(77,195,165):Color.FromArgb(40,45,50);
        Controls.Add(b);return b;
    }
    public Wizard() {
        SuspendLayout();
        AutoScaleDimensions=new SizeF(96F,96F);
        AutoScaleMode=AutoScaleMode.Dpi;
        ClientSize=new Size(616,386);
        Text=Release.Lite?"帧序轻量版安装":"帧序安装";
        BackColor=Base;ForeColor=Ink;
        Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        FormBorderStyle=FormBorderStyle.FixedSingle;
        StartPosition=FormStartPosition.CenterScreen;MaximizeBox=false;
        var mark=new Panel{Bounds=new Rectangle(32,27,29,27)};
        mark.Paint+=(s,e)=>{
            float w=mark.Width,h=mark.Height;
            using(var brush=new SolidBrush(Mint))for(int i=0;i<3;i++)
                e.Graphics.FillPolygon(brush,new[]{new PointF(0,i*h*.37f),new PointF(w,i*h*.37f),
                    new PointF(w*.8f,(i*.37f+.22f)*h),new PointF(0,(i*.37f+.22f)*h)});
            using(var pen=new Pen(Base,w*.16f))e.Graphics.DrawLine(pen,w*.82f,0,w*.2f,h);
        };
        Controls.Add(mark);
        L(Release.Lite?"帧序轻量版":"帧序",70,19,242,41,14,Ink,true);
        L(Release.Version+"   ·   Windows  x64",333,20,251,39,9,Muted).TextAlign=ContentAlignment.MiddleRight;
        Controls.Add(new Panel{Bounds=new Rectangle(32,75,552,1),BackColor=Line});
        title=L("选择安装位置",30,91,550,47,17,Ink,true);
        note=L(Release.Lite?"不含本地模型，不会自动下载。请选空文件夹或原轻量版目录。":"含本地模型。请选空文件夹或原完整版目录。更新保留工程和曲库。",32,139,552,48,10,Muted);
        edit.Bounds=new Rectangle(32,200,450,39);edit.BackColor=Line;
        target.BorderStyle=BorderStyle.None;target.Bounds=new Rectangle(11,8,428,25);
        target.Font=new Font("Microsoft YaHei UI",10.5f);target.ForeColor=Ink;target.BackColor=Line;
        string disk=Directory.Exists(@"D:\")?@"D:\":Path.GetPathRoot(Environment.SystemDirectory);
        target.Text=Path.Combine(disk,Release.Lite?"帧序轻量版":"帧序");
        edit.Controls.Add(target);Controls.Add(edit);
        browse=B("浏览…",492,200,92,39);
        browse.Click+=Choose;
        link.Text="创建桌面快捷方式";link.Bounds=new Rectangle(32,251,235,32);
        link.Font=new Font("Microsoft YaHei UI",10);link.Cursor=Cursors.Hand;
        Controls.Add(link);
        step=L("",32,196,470,32,10,Ink);step.Visible=false;
        percent=L("0%",514,196,70,32,10,Mint,true);
        percent.TextAlign=ContentAlignment.MiddleRight;percent.Visible=false;
        track.Bounds=new Rectangle(32,239,552,6);track.BackColor=Line;track.Visible=false;
        fill.Bounds=new Rectangle(0,0,0,6);fill.BackColor=Mint;track.Controls.Add(fill);Controls.Add(track);
        Controls.Add(new Panel{Bounds=new Rectangle(32,305,552,1),BackColor=Line});
        footer=L((Release.Lite?"轻量安装约 ":"完整安装约 ")+Release.BytesLabel,32,324,300,39,9,Muted);
        cancel=B("取消",339,324,93,39);primary=B("开始安装",442,324,142,39,true);
        AcceptButton=primary;CancelButton=cancel;
        cancel.Click+=(s,e)=>{if(busy)Stop();else Close();};
        primary.Click+=(s,e)=>{if(done)Close();else if(!busy)Install();};
        FormClosing+=(s,e)=>{if(busy){e.Cancel=true;Stop();}};
        ResumeLayout(true);
    }
    void Choose(object sender,EventArgs e){
        using(var dialog=new FolderBrowserDialog{Description="选择帧序安装文件夹",ShowNewFolderButton=true}){
            if(Directory.Exists(target.Text))dialog.SelectedPath=target.Text;
            if(dialog.ShowDialog(this)==DialogResult.OK){
                string dir=dialog.SelectedPath;
                target.Text=dir==Path.GetPathRoot(dir)?Path.Combine(dir,Release.Lite?"帧序轻量版":"帧序"):dir;
            }
        }
    }
    void Stop(){
        if(!canStop)return;
        job.Stop=true;
        cancel.Enabled=false;footer.Text="正在取消…";
    }
    void Display(int p,string text,bool allow){
        canStop=allow;
        percent.Text=p+"%";fill.Width=track.Width*p/100;
        step.Text=text;cancel.Enabled=allow&&!job.Stop;
        if(!allow)footer.Text="正在提交，请勿关闭窗口。";
    }
    static void Shortcut(string root){
        string desk=Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
        if(String.IsNullOrEmpty(desk))throw new IOException();
        string file=Path.Combine(desk,Release.Lite?"帧序轻量版.lnk":"帧序.lnk"),exe=Path.Combine(root,"帧序.exe");
        if(Files.FileAt(file))throw new IOException();
        string temp=Path.Combine(desk,".zx-"+Guid.NewGuid().ToString("N")+".lnk");
        dynamic shell=Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell",true));
        try{
            dynamic item=shell.CreateShortcut(temp);
            try{
                item.TargetPath=exe;item.WorkingDirectory=root;item.IconLocation=exe+",0";
                item.Description="帧序 · 本地剪辑工作台";item.Save();
            }finally{Marshal.FinalReleaseComObject(item);}
            if(!Files.FileAt(temp))throw new IOException();
            File.Move(temp,file);
        }finally{Marshal.FinalReleaseComObject(shell);}
    }
    async void Install(){
        busy=true;canStop=true;job=new Files();
        string folder=target.Text;
        primary.Visible=edit.Visible=browse.Visible=link.Visible=false;
        track.Visible=step.Visible=percent.Visible=true;
        cancel.Left=primary.Right-cancel.Width;
        title.Text="正在安装帧序";note.Text=folder;
        footer.Text="本机校验与安装，无需联网。";
        job.Progress=(p,text,allow)=>Invoke(new Action(()=>Display(p,text,allow)));
        try{
            await Task.Run(()=>job.Run(folder,false));
            done=true;
            if(link.Checked)try{Shortcut(job.Location);}catch{
                MessageBox.Show(this,"安装已完成。桌面上已有同名快捷方式或桌面不可写，未覆盖原有文件。","帧序",MessageBoxButtons.OK,MessageBoxIcon.Information);
            }
            title.Text=job.Published==0?"帧序已是当前版本":"帧序已安装";
            note.Text=Path.Combine(job.Location,"帧序.exe");
            step.Text=job.Checked.ToString("N0")+" 个程序文件校验通过";
            footer.Text=job.Backup==null?"可以从安装目录打开帧序。":"旧文件已备份至安装目录。";
            cancel.Visible=false;primary.Text="完成";primary.Visible=true;
        }catch(Exception ex){
            if(!(ex is OperationCanceledException))
                MessageBox.Show(this,ex.Message,"安装未完成",MessageBoxButtons.OK,MessageBoxIcon.Warning);
            track.Visible=step.Visible=percent.Visible=false;
            primary.Visible=edit.Visible=browse.Visible=link.Visible=true;
            cancel.Enabled=true;cancel.Left=primary.Left-cancel.Width-10;
            title.Text="选择安装位置";
            note.Text=ex is OperationCanceledException?"已取消安装。":"请检查目录、可用空间和安装文件，然后重试。";
            footer.Text="完整安装约 "+Release.BytesLabel;
        }finally{busy=false;canStop=false;}
    }
}
