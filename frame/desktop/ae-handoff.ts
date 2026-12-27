import type {HandoffData} from '../core/handoff'

// Serialize a fixed data shape into one ExtendScript literal. Never compile
// user text as an expression, a file directive or a separate script.
export function aeScript(data:HandoffData){
 const literal=JSON.stringify(data).replace(/[\u007f-\uffff#]/g,x=>'\\u'+x.charCodeAt(0).toString(16).padStart(4,'0'))
 return '\uFEFF'+String.raw`// 帧序 · 在 After Effects 的「文件 → 脚本 → 运行脚本文件」中打开。
// 仅向当前项目新增文件夹、素材与合成。不会清空项目、写入磁盘或访问网络。
(function () {
 var data = ${literal};
 var root = new File($.fileName).parent, project=app.project, group, cache={}, missing=[];
 function pathOf(name){return root.fsName + "/" + name;}
 function media(name){
    var key="a:"+name;
    if(cache[key])return cache[key];
    var file=new File(name);
    if(!file.exists)throw new Error("找不到素材 "+file.fsName);
    var opts=new ImportOptions(file);
    opts.sequence=false;
    var item=project.importFile(opts);
    item.parentFolder=group;
    cache[key]=item;
    return item;
 }
 function rgb(hex){
    return [parseInt(hex.substr(1,2),16)/255,parseInt(hex.substr(3,2),16)/255,parseInt(hex.substr(5,2),16)/255];
 }
 function composition(name){
    var c=project.items.addComp(name+" · "+data.name,data.w,data.h,1,data.len/data.fps,data.fps);
    c.parentFolder=group;
    if(c.markerProperty)for(var i=0;i<data.markers.length;i++){
       var m=data.markers[i];
       c.markerProperty.setValueAtTime(m.frame/data.fps,new MarkerValue(m.text));
    }
    return c;
 }
 function trim(layer,q){
    layer.inPoint=q.start/data.fps;
    layer.outPoint=q.stop/data.fps;
 }
 function animate(layer,q,sx,sy){
    var tr=layer.property("ADBE Transform Group");
    var sec;
    function put(name,v){
       var prop=tr.property(name);
       if(q.pose.length===1)prop.setValue(v);
       else prop.setValueAtTime(sec,v);
    }
    for(var i=0;i<q.pose.length;i++){
       var p=q.pose[i];
       sec=p.at/data.fps;
       put("ADBE Position",[p.x,p.y]);
       put("ADBE Scale",[sx*p.scale,sy*p.scale]);
       put("ADBE Rotate Z",p.turn);
       put("ADBE Opacity",Math.max(0,Math.min(100,p.alpha)));
    }
 }
 function audio(c){
    for(var i=data.stems.length-1;i>=0;i--){
       var s=data.stems[i],layer=c.layers.add(media(pathOf(s.file)));
       layer.name=s.name;
       layer.startTime=0;
       layer.inPoint=0;
       layer.outPoint=c.duration;
    }
 }
 function titles(c,all){
    for(var i=data.text.length-1;i>=0;i--){
       var q=data.text[i];
       if(!all&&!q.caption)continue;
       var layer=c.layers.addText(q.text.replace(/\r?\n/g,"\r"));
       var prop=layer.property("ADBE Text Properties").property("ADBE Text Document"),doc=prop.value;
       doc.fontSize=Math.max(1,Math.min(1296,q.size));
       doc.applyFill=true;
       doc.fillColor=rgb(q.fill);
       doc.applyStroke=q.stroke>0;
       if(q.stroke>0){doc.strokeWidth=Math.min(70,q.stroke);doc.strokeColor=rgb(q.outline);doc.strokeOverFill=false;}
       doc.justification=q.align==="left"?ParagraphJustification.LEFT_JUSTIFY:q.align==="right"?ParagraphJustification.RIGHT_JUSTIFY:ParagraphJustification.CENTER_JUSTIFY;
       try {doc.font=q.bold?"MicrosoftYaHei-Bold":"MicrosoftYaHei";}catch(ignore){}
       prop.setValue(doc);
       layer.comment="帧序字体 · "+q.font;
       layer.startTime=0;
       trim(layer,q);
       var box=layer.sourceRectAtTime(q.start/data.fps,false);
       var anchor=q.align==="left"?box.left:q.align==="right"?box.left+box.width:box.left+box.width/2;
       layer.property("ADBE Transform Group").property("ADBE Anchor Point").setValue([anchor,box.top+box.height/2]);
       animate(layer,q,1,1);
    }
 }
 function rawComp(){
    var c=composition("02 原片重剪");
    audio(c);
    for(var i=data.original.length-1;i>=0;i--){
       var q=data.original[i];
       try{
          var item=media(q.file),layer=c.layers.add(item);
          layer.name=q.name;
          if(item.hasAudio)layer.audioEnabled=false;
          if(q.freeze&&!q.still){
             layer.timeRemapEnabled=true;
             var remap=layer.property("ADBE Time Remapping");
             while(remap.numKeys>1)remap.removeKey(remap.numKeys);
             remap.setValueAtKey(1,q.offset);
             layer.startTime=q.start/data.fps;
          }else{
             if(!q.still)layer.stretch=100/q.speed;
             layer.startTime=q.start/data.fps-(q.still?0:q.offset/q.speed);
          }
          trim(layer,q);
          var x=data.w/item.width,y=data.h/item.height;
          if(q.fit!=="stretch")x=y=q.fit==="cover"?Math.max(x,y):Math.min(x,y);
          animate(layer,q,q.flipX?-x:x,q.flipY?-y:y);
       }catch(err){missing.push(q.name+" · "+String(err));}
    }
    titles(c,true);
 }
 if(!project){alert("请先新建或打开一个 After Effects 项目。");return;}
 if(data.fps>99||data.len/data.fps>10800){alert("时间线超出 AE 脚本合成范围，请在帧序降低帧率或分段导出。");return;}
 app.beginUndoGroup("导入帧序剪辑");
 try{
    group=project.items.addFolder("帧序 · "+data.name);
    var clip=media(pathOf(data.picture)),main=composition("01 成片重剪");
    audio(main);
    for(var i=data.cuts.length-1;i>=0;i--){
       var q=data.cuts[i],layer=main.layers.add(clip);
       layer.name=(i+1)+" · "+q.name;
       layer.startTime=0;
       if(clip.hasAudio)layer.audioEnabled=false;
       trim(layer,q);
    }
    titles(main,false);
    if(data.original.length)rawComp();
    main.openInViewer();
    if(missing.length)alert("成片重剪合成已创建。原片重剪有 "+missing.length+" 项需要复核。\n"+missing.slice(0,6).join("\n"));
 }catch(e){
    alert("导入未完成。请保持交接目录完整，必要时撤销本次导入。\n"+String(e));
 }finally{app.endUndoGroup();}
})();
`
}
