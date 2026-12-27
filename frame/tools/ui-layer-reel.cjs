/** Record the isolated sample window, never the desktop. Frame timestamps come from Electron. */
const fs=require('node:fs'),path=require('node:path')
module.exports=({app,w,invoke,assert,bench})=>{
 const folder=path.join(bench,'分层实录-'+Date.now())
 fs.mkdirSync(folder)
 const frames=path.join(folder,'屏幕')
 fs.mkdirSync(frames)
 console.log('reel',folder)
 const wait=async id=>{
   for(let i=0;i<2400;i++){
     const task=(await invoke('tasks')).find(x=>x.id===id)
     if(['done','error','cancelled'].includes(task?.state)){
       assert.equal(task.state,'done',task.detail)
       return task.result
     }
     await w.waitForTimeout(150)
   }
   throw Error('示例任务超时')
 }
 const baseline=async()=>{
   const result=await wait(await invoke('export',{name:'拾光 · 原剪辑',format:'mp4',height:1080,codec:'auto',quality:'high',qc:true,subs:true}))
   assert.equal(result.report.frames,450)
   fs.copyFileSync(result.file,path.join(folder,'原剪辑.mp4'))
 }
 const start=()=>app.evaluate(({BrowserWindow},dir)=>{
   if(process.env.ZX_DESKTOP_TEST!=='1'||!process.env.ZX_WORKSPACE)throw Error('需要独立的验收窗口')
   const io=process.getBuiltinModule('node:fs'),path=process.getBuiltinModule('node:path')
   const win=BrowserWindow.getAllWindows()[0]
   if(!win.webContents.isAudioMuted())throw Error('请使用隔离测试窗口')
   const st=globalThis.__zxRecorder={base:Date.now(),events:[],list:[],last:-100,counter:0}
   win.webContents.beginFrameSubscription(false,img=>{
      const time=Date.now()-st.base
      if(time-st.last<23||img.isEmpty()||time>90000)return
      const file='v'+String(st.list.length).padStart(5,'0')+'.jpg'
      io.writeFileSync(path.join(dir,file),img.toJPEG(96),{flag:'wx'})
      st.list.push({file,time})
      st.last=time
   })
   win.webContents.invalidate()
 },frames)
 const label=async name=>app.evaluate((_,name)=>{
   const st=globalThis.__zxRecorder
   st.events.push({name,time:Date.now()-st.base})
 },name)
 const finish=async (after,id)=>{
   const rec=await app.evaluate(({BrowserWindow})=>{
      BrowserWindow.getAllWindows()[0].webContents.endFrameSubscription()
      const result=globalThis.__zxRecorder;delete globalThis.__zxRecorder
      return result
   })
   console.log('录制',rec.list.length,'帧',rec.events)
   fs.writeFileSync(path.join(folder,'窗口时间.json'),JSON.stringify(rec,null,2))
   fs.copyFileSync(after,path.join(folder,'分层精剪.mp4'))
   const done=await wait(await invoke('duplicate',{dir:folder,name:'拾光 · 分层对照',pack:true,includeRecords:true}))
   assert(fs.existsSync(done.file)&&fs.existsSync(path.join(path.dirname(done.file),'.帧序过程')))
   fs.writeFileSync(path.join(folder,'记录编号.txt'),id)
   assert(rec.list.length>=220,'实际窗口帧数不足')
 }
 return {baseline,start,label,finish,folder}
}
