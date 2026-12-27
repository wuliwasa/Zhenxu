
using System;
using System.IO;
using System.Diagnostics;
using System.Text;
using System.Text.RegularExpressions;
class AgentBridge {
    static string Quote(string value) {
        return "\""+Regex.Replace(Regex.Replace(value,@"(\\*)""","$1$1\\\""),@"(\\+)$","$1$1")+"\"";
    }
    static int Main(string[] args) {
        var dir=AppDomain.CurrentDomain.BaseDirectory;
        var start=new ProcessStartInfo(Path.Combine(dir,"帧序.exe"));
        start.WorkingDirectory=dir;start.UseShellExecute=false;start.CreateNoWindow=true;
        start.RedirectStandardInput=true;start.RedirectStandardOutput=true;start.RedirectStandardError=true;
        start.StandardOutputEncoding=new UTF8Encoding(false);start.StandardErrorEncoding=new UTF8Encoding(false);
        start.EnvironmentVariables["ELECTRON_RUN_AS_NODE"]="1";
        start.EnvironmentVariables.Remove("NODE_OPTIONS");
        start.EnvironmentVariables.Remove("NODE_PATH");
        start.Arguments=Quote(Path.Combine(dir,"resources","bridge.cjs"));
        foreach (var arg in args)start.Arguments+=" "+Quote(arg);
        using(var p=Process.Start(start)){
            var o=p.StandardOutput.BaseStream.CopyToAsync(Console.OpenStandardOutput());
            var e=p.StandardError.BaseStream.CopyToAsync(Console.OpenStandardError());
            var stdin=Console.OpenStandardInput().CopyToAsync(p.StandardInput.BaseStream).ContinueWith(t=>{try{p.StandardInput.Close();}catch{}});
            p.WaitForExit();o.Wait();e.Wait();return p.ExitCode;
        }
    }
}
