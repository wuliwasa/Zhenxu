const path=require('node:path'),fs=require('node:fs')
/** End-to-end real product footage study. Original sources and foley from
 * this workstation, staged in a separate area. No existing project touched. */
module.exports=async({w,bench,scope,size,assert,init,invoke,shot,importFixtures,args})=>{
 const mediaRoot=path.resolve('../studio')
 const videoDir=path.join(mediaRoot,'源素材'),audioDir=path.join(mediaRoot,'音效')
 const still=path.join(mediaRoot,'take'+Date.now())
 fs.mkdirSync(still)
 console.log('样例工作目录',still)
 const get=async()=>(await init()).snapshot.project
 const seq=p=>p.sequences.find(v=>v.id===p.active)
 const ops=async(label,ops)=>{
   const p=await get()
   await invoke('edit',{label,ops,id:p.id,revision:p.revision})
   return get()
 }
 const wait=async id=>{
   for(let i=0;i<1800;i++){
     const t=(await invoke('tasks')).find(t=>t.id===id)
     if(t&&!['paused','queued','running'].includes(t.state)){
       console.log(t.state,t.kind,t.detail,t.result?.notes||t.logs)
       assert.equal(t.state,'done',t.detail);return t.result
     }
     if(i%140===8)console.log(t?.detail)
     await w.waitForTimeout(230)
   }
   throw Error('交付超时')
 }
 const task=async req=>{
    const plan=await invoke('agent-plan',req)
    console.log('指令核对',plan.modeLabel,plan.summary)
    const result=await wait(await invoke('agent',req))
    if(req.export){
       assert(fs.existsSync(result.files[0])&&fs.existsSync(result.snapshot))
       console.log('本机交付',result.report?.issues)
    }
    return result
 }
 await size(1600,970)
 let p=await get()
 const empty=p.active
 const example='拾光'
 await ops('选材说明',[
     {op:'project',patch:{name:example,brief:'一条 15 秒的虚构定焦镜头产品片。黑色铝合金外壳、铜色识别环。由暗部轮廓到转动齿轮的精密结构，突出光圈的开合，最后停在右侧的整支镜头。避免平铺多段类似特写。'}},
     {op:'sequence',patch:{w:1920,h:1080,fps:30}}
 ])
 const videos=fs.readdirSync(videoDir).filter(x=>x.endsWith('.mp4')).sort().map(x=>path.join(videoDir,x))
 const sources=fs.readdirSync(audioDir).filter(x=>x.endsWith('.wav')).sort().map(x=>path.join(audioDir,x))
 assert.equal(videos.length,9);assert.equal(sources.length,7)
 await importFixtures(videos)
 p=await get()
 const V=videos.map(f=>p.media.find(q=>path.resolve(q.path)===f))
 assert(V.every(x=>x.kind==='video'&&x.w===1920&&x.h===1080))
 const IDs=V.map(x=>x.id)
 const notes=['先从暗处看到整体外轮廓，灯光渐亮。','转动对焦环，白色距离刻度变化。','下方光圈控制环转动并停下。','正面超近景，机械叶片逐步合拢。','金色前环，编号与焦距标识。','黑色齿圈接缝微距。','机身全景，运镜展示整体造型。','印有型号的镜头正面，光圈打开。','收尾全貌，左侧留白，右侧主体。']
 await ops('标注原片',V.map((v,i)=>({op:'tag',id:v.id,patch:{notes:notes[i]}})))
 const prompt='导演剪辑 · 商品展示，分段占比=14/17/25/25/19，建议镜长=2/2/1.25/1.4/3，运动偏好=31/66/49/95/21，剪成 15 秒，选 8 个镜头，先展示暗部轮廓，突出光圈叶片的变化，收尾用整体远景。硬切，无声版，不用字幕，复检并导出。'
 const cut=await task({prompt,ids:IDs,mode:'auto',useAI:true,faceCheck:false,captions:false,export:true})
 fs.copyFileSync(cut.files[0],path.join(still,'初剪.mp4'))
 p=await get()
 const c1=seq(p).tracks.find(t=>t.type==='video'&&t.clips.length).clips
 console.log('导演实际镜头',c1.map(c=>[c.name,c.start,c.len,c.note]))
 assert.equal(c1.length,8)
 assert.equal(c1.at(-1).start+c1.at(-1).len,450)
 assert.equal(c1[0].asset,IDs[0]);assert.equal(c1.at(-1).asset,IDs[8])
 assert(cut.notes.some(text=>text.includes('画面归类')))
 await ops('留存自动剪辑版',[{op:'sequence',patch:{name:'01 · 本机导演初剪'}},{op:'dropSequence',id:empty},{op:'newSequence',name:'02 · 拾光'}])
 await importFixtures(sources)
 p=await get()
 const A=sources.map(f=>p.media.find(q=>path.resolve(q.path)===f))
 assert(A.every(q=>q.audio))
 await ops('片名、技术标注和多层拟音',[
    {op:'newTrack',type:'text',name:'片名'},
    {op:'newTrack',type:'text',name:'制式'},
    {op:'newTrack',type:'audio',name:'移动气流'},
    {op:'newTrack',type:'audio',name:'机械卡扣'}
 ])
 p=await get()
 const now=seq(p)
 const T=now.tracks.filter(x=>x.type==='text').map(t=>t.id),S=now.tracks.filter(x=>x.type==='audio').map(t=>t.id),main=now.tracks.filter(x=>x.type==='video').at(-1)
 const set=[]
 for(const [idx,track] of T.entries())set.push({op:'track',track,patch:{name:['铭牌','标题','说明'][idx]}})
 for(const [idx,track] of S.entries())set.push({op:'track',track,patch:{name:['环境与低频','镜环转动','气流','机械卡扣'][idx]}})
 set.push({op:'track',track:main.id,patch:{name:'产品镜头'}})
 const shots=[
  [1,9,66,'轮廓亮起'],[5,18,44,'前框'],[2,19,50,'对焦'],[6,30,32,'齿圈'],[3,18,40,'光圈环'],
  [4,23,58,'叶片合拢'],[8,22,38,'铭牌'],[7,37,42,'环绕'],[9,37,80,'定版']
 ]
 let start=0
 for(const [j,offset,len,title] of shots){
    set.push({op:'add',track:main.id,asset:V[j-1].id,start,len,offset:offset/30,
        patch:{name:title,muted:true,note:notes[j-1],fadeIn:j===1?8:0,fadeOut:j===9?12:0}})
    start+=len
 }
 assert.equal(start,450)
 const style=(size,fill,font,spacing,bold=false)=>({size,fill,font,spacing,bold,stroke:0,outline:'#111111',bg:'#080808',box:0,align:'center'})
 const ink=(enter,exit,delay,mod={})=>{
   const layer=(driver,length,extra)=>({driver,unit:'letter',order:'forward',ramp:'soft',start:0,length,delay,seed:7,range:[0,100],amount:100,opacity:0,dx:0,dy:0,sx:100,sy:100,turn:0,skew:0,pitch:0,yaw:0,tracking:0,blur:0,mix:0,color:'#ffd6ac',origin:[50,50],...extra})
   return {version:1,line:1.22,paint:'flat',top:'#ffffff',bottom:'#e8d5b9',angle:90,cycle:52,rim:'#f6ba7d',glow:0,shadow:0,depth:0,side:'#04060a',direction:45,
     stack:[layer('enter',enter,{tracking:.18,dy:.12,blur:.078,...mod}),layer('leave',exit,{delay:2,order:'reverse',tracking:.08,blur:.04})]}
 }
 const text=(idx,name,txt,start,len,x,y,spec,kinetic)=>set.push({op:'text',track:T[idx],text:txt,start,len,patch:{name,x,y,style:spec,kinetic}})
 const snow='#f7f6f0',copper='#ffc186'
 text(0,'镜头系列','Z H E N X U    /    O P T I C S',4,59,.228,.368,style(.019,copper,'Segoe UI',.01,true),ink(10,9,10,{tracking:.03}))
 text(1,'拾光','拾光',3,61,.228,.485,style(.101,snow,'SimSun',.2,true),ink(16,10,6,{blur:.14,order:'middle'}))
 text(2,'标识','C I N E     S T U D Y      0 1',10,54,.228,.61,style(.0174,snow,'Segoe UI',.014),ink(10,7,9,{tracking:.03}))
 text(0,'镜头组别','C I N E     P R I M E',373,73,.238,.361,style(.022,copper,'Segoe UI',.021,true),ink(12,9,6,{tracking:.04}))
 text(1,'焦距','ZX   50',372,75,.238,.479,style(.108,snow,'Segoe UI Light',.012),ink(13,10,8,{tracking:.06,dy:.07,blur:.12}))
 text(2,'定焦','定焦镜头   /   T 1.4',379,66,.238,.611,style(.025,snow,'Microsoft YaHei',.12),ink(11,8,7,{tracking:.06}))
 const sound=(tr,idx,at,len,offset,db,fi,fo,name,speed=1)=>set.push({op:'add',track:S[tr],asset:A[idx-1].id,start:at,len,offset,patch:{name,db,audioIn:fi,audioOut:fo},speed})
 sound(0,1,0,330,.15,3,5,18,'空气渐起')
 sound(0,6,330,120,0,3,2,23,'落幅余响')
 sound(1,3,108,54,0,-1,2,3,'对焦环')
 sound(1,4,191,35,0,-5,3,2,'光圈环')
 sound(1,4,239,49,0,1,3,3,'叶片',.844)
 sound(1,3,295,24,.32,-9,3,4,'镜片',1.24)
 sound(2,5,43,31,0,-5,3,4,'推近')
 sound(2,5,170,28,0,-3,2,2,'横移',1.075)
 sound(2,5,266,29,0,-4,3,2,'焦点',.94)
 sound(2,5,347,29,0,-2,3,2,'拉开')
 sound(3,2,9,23,0,-1,1,5,'上锁')
 sound(3,7,63,20,0,-3,1,4,'刻度')
 sound(3,7,105,15,0,-4,1,3,'转环')
 sound(3,2,155,20,0,-5,1,3,'对焦')
 for(let k=0;k<4;k++)sound(3,k%2?2:7,197+k*9,8,.045,-9+k,1,2,'机械止挡 '+(k+1),.97+k*.05)
 sound(3,7,279,21,0,-2,1,3,'收合')
 sound(3,2,368,24,0,2,1,5,'定焦')
 p=await ops('拾光 · 九镜精剪与混音',set)
 await w.waitForTimeout(550)
 await shot('zx50-edit')
 const report=await task({mode:'auto',prompt:'直接导出当前时间线，复检成片，保留全部音轨，不加对白字幕。',ids:p.media.map(a=>a.id),useAI:false,export:true,captions:false,faceCheck:false})
 fs.copyFileSync(report.files[0],path.join(still,'拾光.mp4'))
 const packed=await wait(await invoke('duplicate',{name:example,pack:true,dir:still}))
 await invoke('open',{path:packed.file})
 const final=await get()
 assert(final.media.length===16&&final.media.every(a=>!a.offline&&!a.changed))
 assert(seq(final).tracks.filter(t=>t.type==='audio'&&t.clips.length).length===4)
 assert(seq(final).tracks.flatMap(t=>t.clips).filter(c=>c.kinetic).length===6)
 console.log('交付样例',packed.file,final.sequences.map(x=>x.name))
 fs.writeFileSync(path.join(still,'study.json'),JSON.stringify({report:report.report,rough:cut.notes,manual:shots,packed:packed.file},null,2))
}
