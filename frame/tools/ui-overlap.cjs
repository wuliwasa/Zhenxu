// node tools/ui-test.cjs overlap [source] [full]  or  node tools/ui-overlap.cjs
const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process')

function fixtures(scope){
 const media=path.resolve(__dirname,'../../deps/media')
 const ff=fs.readdirSync(media).map(x=>path.join(media,x,'bin','ffmpeg.exe')).find(x=>fs.existsSync(x))
 if(!ff)throw Error('缺少工程自带的 FFmpeg')
 // A binary frame number at the top of each video allows a held picture
 // during a seek, but catches a preview that never reaches the requested frame.
 const stamp=Array.from({length:8},(_,b)=>
   `drawbox=c=white:x=iw*${b}/8:y=0:w=iw/8:h=ih*.12:t=fill:enable='eq(mod(floor(n/${1<<b}),2),1)'`).join(',')
 return ['blue','lime'].map(color=>{
   const file=path.join(scope,color+'.mp4')
   execFileSync(ff,['-v','error','-nostdin','-n','-f','lavfi','-i',`color=c=${color}:s=1280x720:r=30:d=7`,
     '-f','lavfi','-i','anullsrc=r=48000:cl=stereo:d=7','-vf',stamp,'-c:v','libx264','-preset','veryfast',
     '-threads','4','-g','60','-bf','3','-pix_fmt','yuv420p','-c:a','aac',file],{windowsHide:true})
   return file
 })
}

module.exports=async({w,size,init,invoke,importFixtures,assert,args,scope,bench,bundle})=>{
 assert(!bundle&&path.dirname(scope)===bench&&/^窗口overlap\d+$/.test(path.basename(scope)),'仅允许隔离测试工程')
 const snapshot=(await init()).snapshot
 assert(path.resolve(snapshot.file).startsWith(scope+path.sep)&&!snapshot.project.media.length,'需要空白测试工程')
 await size(1440,880)
 const source=args.includes('source'),scale=args.includes('full')?1:.75
 await w.locator('.quality select').selectOption(source?'0':'-1')
 const files=fixtures(scope)
 await importFixtures(files)
 const p=(await init()).snapshot.project,s=p.sequences.find(x=>x.id===p.active)
 const [top,base]=s.tracks.filter(x=>x.type==='video'),text=s.tracks.find(x=>x.type==='text')
 const [blue,green]=files.map(file=>p.media.find(x=>x.name===path.basename(file)||x.path===file))
 assert(blue?.audio&&green?.audio&&blue.hash!==green.hash,'两路合成视频未导入')
 const total=210,start=15,span=36,offsets=[22,111,56,142,5]
 const ops=[{op:'sequence',patch:{w:1280,h:720,fps:30}},
   {op:'add',asset:blue.id,track:base.id,start:0,len:total}]
 offsets.forEach((offset,i)=>{
   const at=start+i*span
   ops.push({op:'add',asset:green.id,track:top.id,start:at,len:span,offset:offset/30,patch:{muted:true,scale}},
     {op:'text',track:text.id,start:at,len:span,caption:true,text:'叠层字幕测试 '+(i+1)})
 })
 await invoke('edit',{id:p.id,revision:p.revision,label:'静音叠层及字幕预览',ops})
 const tracks=(await init()).snapshot.project.sequences.find(x=>x.id===s.id).tracks
 const clips=tracks.find(t=>t.id===top.id).clips
 assert(clips.length===offsets.length&&clips.every(c=>c.muted))
 await w.locator('.seek-mini[aria-valuemax="'+total+'"]').waitFor()
 const config={total,start,span,offsets,scale,source}
 const {samples,landings}=await w.evaluate(async({total,start,span,offsets,scale})=>{
   const canvas=document.querySelector('.output-canvas'),tc=document.querySelector('.monitor-time .tc')
   const play=document.querySelector('.main-play'),bar=document.querySelector('.seek-mini')
   const sm=document.createElement('canvas')
   sm.width=96;sm.height=12
   const g=sm.getContext('2d',{willReadFrequently:true})
   g.imageSmoothingEnabled=false
   const samples=[],landings=[],origin=performance.now(),inset=(1-scale)/2
   const refresh=()=>new Promise(resolve=>requestAnimationFrame(resolve))
   function sample(phase){
     const [h,m,s,n]=tc.textContent.split(':').map(Number),f=((h*60+m)*60+s)*30+n
     const W=canvas.width,H=canvas.height
     // Read the final compositor surface once per refresh, including repeats
     // of the same timecode, so a temporary clear before decode is visible.
     g.drawImage(canvas,0,H*.5,W,1,0,0,5,1)
     g.drawImage(canvas,0,H*.05,W,1,0,1,8,1)
     g.drawImage(canvas,W*inset,H*(inset+.05*scale),W*scale,1,0,2,8,1)
     g.drawImage(canvas,W*.35,H*.84,W*.3,H*.06,0,3,96,9)
     const d=g.getImageData(0,0,96,12).data
     const color=i=>d[i+2]>160&&d[i+1]<80?'blue':d[i+1]>160&&d[i+2]<80?'green':
       Math.max(d[i],d[i+1],d[i+2])<42?'black':'other'
     const stamp=row=>{
       let num=0
       for(let b=0;b<8;b++)if(d[4*(row*96+b)]>160)num+=1<<b
       return num
     }
     let white=0
     for(let i=4*96*3;i<d.length;i+=4)if(Math.min(d[i],d[i+1],d[i+2])>180)white++
     const i=Math.floor((f-start)/span),expected=offsets[i]+(f-start)%span
     const row={phase,ms:Math.round(performance.now()-origin),f,center:color(8),base:color(0),white,
       frame:stamp(2),expected,main:stamp(1)}
     if(phase)samples.push(row)
     return row
   }
   const exact=x=>x.center==='green'&&x.white>0&&x.frame===x.expected&&(scale===1||x.main===x.f)
   async function settle(phase,target){
     const t=performance.now()
     let x,ready=0
     do{
       await refresh()
       x=sample(phase)
       ready=exact(x)&&Math.abs(x.f-target)<=1?ready+1:0
     }while(ready<3&&performance.now()-t<3500)
     landings.push({target,actual:x.f,ready:ready===3,ms:Math.round(performance.now()-t)})
   }
   const boot=performance.now()
   while(sample(null).center!=='blue'){
     if(performance.now()-boot>6000)throw Error('主轨首帧未就绪')
     await refresh()
   }
   const t=performance.now()
   play.click()
   let x
   do{await refresh();x=sample('play')}while(x.f<178&&performance.now()-t<10000)
   play.click()
   await settle('pause',x.f)
   const rect=bar.getBoundingClientRect()
   function point(type,f){
     const down=type==='pointerdown'
     ;(down?bar:window).dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:7,pointerType:'mouse',
       buttons:type==='pointerup'?0:1,button:0,clientX:rect.x+rect.width*f/(total-1),clientY:rect.y+3}))
   }
   // Stay inside the overlay throughout the drag. A previous complete
   // frame is acceptable while decoding. A bare blue or black frame is not.
   let from=x.f
   for(const to of [32,169,54,126]){
     point('pointerdown',from)
     for(let i=1;i<=32;i++){
       point('pointermove',Math.round(from+(to-from)*i/32))
       await refresh()
       sample('drag')
     }
     point('pointerup',to)
     await settle('release',to)
     from=to
   }
   return {samples,landings}
 },config)
 const active=samples.filter(x=>x.f>=start&&x.f<start+span*offsets.length)
 const summary={}
 for(const phase of ['play','pause','drag','release']){
   const rows=active.filter(x=>x.phase===phase)
   summary[phase]={samples:rows.length,positions:new Set(rows.map(x=>x.f)).size,
     exposed:rows.filter(x=>x.center==='blue').length,black:rows.filter(x=>x.center==='black').length,
     other:rows.filter(x=>x.center==='other').length,missingBase:rows.filter(x=>scale<1&&x.base!=='blue').length,
     missingCaption:rows.filter(x=>!x.white).length,exactOverlay:rows.filter(x=>x.center==='green'&&x.frame===x.expected).length}
 }
 const bad=active.filter(x=>x.center!=='green'||scale<1&&x.base!=='blue'||!x.white)
 const report=path.join(scope,'overlap.json')
 fs.writeFileSync(report,JSON.stringify({config,summary,landings,samples},null,2))
 console.log('OVERLAP',JSON.stringify({summary,landings,firstErrors:bad.slice(0,3),report}))
 assert(summary.play.positions>=100&&summary.play.exactOverlay>=80&&summary.drag.positions>=50,'播放或拖动覆盖不足')
 assert(landings.every(x=>x.ready),'暂停或松手后未稳定到目标帧')
 assert.equal(bad.length,0,'观察到叠层闪底、黑帧或字幕丢失')
}

if(require.main===module){
 process.chdir(path.resolve(__dirname,'..'))
 delete process.env.ZX_PACKED
 process.argv.splice(2,0,'overlap')
 require('./ui-test.cjs')
}
