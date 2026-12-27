
using System;
using System.Text;
using System.Globalization;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.Web.Script.Serialization;

/* Outline only the short title supplied by the application. Never open
   font files or accept file paths. Small curves remain in em units. */
sealed class GlyphSource {
 static void Main(string[] args) {
  System.Threading.Thread.CurrentThread.CurrentCulture=CultureInfo.InvariantCulture;
  Console.OutputEncoding=new UTF8Encoding(false); Console.InputEncoding=new UTF8Encoding(false);
  try{
   var json=new JavaScriptSerializer{MaxJsonLength=12*1024*1024,RecursionLimit=24};
   if(args.Length==1&&args[0]=="--list"){
     using(var fonts=new InstalledFontCollection()){
       var collection=new SortedSet<string>();
       foreach(FontFamily face in fonts.Families){
         using(face){if(!face.Name.StartsWith("@"))collection.Add(face.Name);}
       }
       Console.WriteLine(json.Serialize(collection));return;
     }
   }
   bool flow=args.Length==1&&args[0]=="--pipe";
   do{
   var text=flow?Console.ReadLine():Console.In.ReadToEnd();
   if(text==null)break;
   try{
   var opts=json.Deserialize<Spec[]>(text.TrimStart('\ufeff'));
   if(opts==null||opts.Length>36)throw new ArgumentException();
   var entries=new List<object>();
   foreach(var q in opts)entries.Add(Build(q));
   Console.WriteLine(json.Serialize(entries));
   }catch(Exception e){
      if(!flow)throw;
      Console.WriteLine(json.Serialize(new {error=e.Message}));
   }
   Console.Out.Flush();
   }while(flow);
  }catch(Exception e){Console.Error.WriteLine(e.Message);Environment.ExitCode=1;}
 }
 public class Spec {
  public string family{get;set;}
  public string text{get;set;}
  public bool bold{get;set;}
  public bool italic{get;set;}
 }
 static FontFamily Face(string name){
   try{return new FontFamily(name);}catch{
     try{return new FontFamily("Microsoft YaHei");}catch{return FontFamily.GenericSansSerif;}
   }
 }
 static object Build(Spec q){
   if(q==null||q.family==null||q.family.Length>128||String.IsNullOrWhiteSpace(q.text)||q.text.Length>180)throw new ArgumentException("请检查三维文字的内容和长度");
   using(var family=Face(q.family))
   using(var format=(StringFormat)StringFormat.GenericTypographic.Clone()){
     format.FormatFlags=StringFormatFlags.NoWrap|StringFormatFlags.NoClip|StringFormatFlags.MeasureTrailingSpaces;
     var flags=(q.bold?FontStyle.Bold:FontStyle.Regular)|(q.italic?FontStyle.Italic:0);
     if(!family.IsStyleAvailable(flags))flags=family.IsStyleAvailable(FontStyle.Regular)?FontStyle.Regular:FontStyle.Bold;
     var outLines=new List<object>();
     foreach(var line in q.text.Replace("\r","").Split('\n')){
       using(var path=new GraphicsPath(FillMode.Alternate)){
         path.AddString(line,family,(int)flags,512,new PointF(0,0),format);
         var rings=new List<int[]>();
         if(path.PointCount>0){
           path.Flatten(null,.59f);
           var points=path.PathPoints;var types=path.PathTypes;
           var tmp=new List<int>();
           for(int i=0;i<points.Length;i++){
             var x=(int)Math.Round(points[i].X*8);var y=(int)Math.Round(-points[i].Y*8);
             if(tmp.Count==0||tmp[tmp.Count-2]!=x||tmp[tmp.Count-1]!=y){tmp.Add(x);tmp.Add(y);}
             if((types[i]&128)!=0||i+1==points.Length||(types[i+1]&7)==0){
                if(tmp.Count>=8&&tmp[tmp.Count-2]==tmp[0]&&tmp[tmp.Count-1]==tmp[1])tmp.RemoveRange(tmp.Count-2,2);
                if(tmp.Count>=6)rings.Add(tmp.ToArray());
                tmp.Clear();
             }
           }
         }
         outLines.Add(rings);
       }
     }
     return new {family=family.Name,lines=outLines};
   }
 }
}
