/** Record a real local A/B redo on the built-in lens tutorial. Only the
 * disposable, muted Electron test window can be captured here. */
const fs=require('node:fs'),path=require('node:path')
module.exports=async({app,w,invoke,assert,bench,btn,click,size,shot,init})=>{
 const folder=path.join(bench,'重剪实录-'+Date.now()),frames=path.join(folder,'屏幕')
 fs.mkdirSync(folder);fs.mkdirSync(frames)
 console.log('reel',folder)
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

 const pause=ms=>w.waitForTimeout(ms)
 const project=async()=>(await init()).snapshot.project
 const active=p=>p.sequences.find(a=>a.id===p.active)
 const errors=[];w.on('pageerror',e=>errors.push(e.message))
 await size(1536,864)
 await click('返回首页');await btn('打开示例').waitFor();await click('打开示例')
 await w.locator('.editor').waitFor()
 const base=await project(),s=active(base)
 await invoke('settings',{...(await init()).prefs,engine:'fast',saveFrames:false})
 const track=s.tracks.find(t=>t.type==='text')
 await invoke('edit',{id:base.id,revision:base.revision,label:'添加待改的演示字幕与光效',ops:[
   {op:'text',caption:true,track:track.id,start:120,len:70,text:'轻转光全环'},
   {op:'adjustment',start:122,len:72,patch:{name:'高光',brightness:1.38}}
 ]})
 await pause(700)
 const p=await project(),ruler=await w.locator('.ruler').boundingBox(),px=+await w.locator('.lane-grid').getAttribute('data-px')
 const x=f=>ruler.x+10+f*px
 const y=ruler.y+12,mouse=w.mouse
 await mouse.click(x(152),y);await pause(540)
 await start()
 try{
   await pause(590);await label('选范围');await click('选范围')
   await pause(280)
   await mouse.move(x(98),y+64);await mouse.down()
   for(let i=0;i<=32;i++){const t=i/32;await mouse.move(x(98+124*t),y+64+65*t);await pause(15)}
   await mouse.up();await w.locator('.recut-band:not(.live)').waitFor()
   await pause(590);await label('AI 重剪');await click('AI 重剪')
   const dialog=w.locator('.rc-dialog'),input=dialog.getByLabel('重剪要求')
   await dialog.waitFor();await pause(560)
   await input.click()
   for(const text of ['把','「光全」','改成','「光圈」']){await w.keyboard.insertText(text);await pause(165)}
   await pause(230);await click('节奏更紧凑');await pause(425);await click('减少特效')
   assert.equal(await input.inputValue(),'把「光全」改成「光圈」，节奏更紧凑，减少特效')
   await pause(740);await label('本机分析');await click('重剪这段')
   await w.locator('.rc-result,.rc-error').first().waitFor({timeout:32000})
   if(await w.locator('.rc-error').count())throw Error(await w.locator('.rc-error').first().textContent())
   await label('三轨对比');await pause(480);await shot('recut-walk')
   assert.equal(await w.locator('.rc-change').count(),3)
   assert.equal((await project()).revision,p.revision)
   await pause(930)
   await w.locator('.rc-change button').filter({hasText:'修改字幕'}).first().click()
   await label('原版');await click('A 原版');await pause(1330);await shot('recut-walk-a')
   await label('重剪版');await click('B 重剪 1');await pause(1180);await shot('recut-walk-b')
   await label('播放选段');await click('从选区开头播放');await pause(3550)
   await dialog.getByTitle('暂停',{exact:true}).click();await pause(300)
   await label('采用');await click('采用重剪版')
   await dialog.waitFor({state:'hidden'});await pause(900);await shot('recut-walk-adopt')
   const after=await project(),seq=active(after)
   assert.equal(after.revision,p.revision+1)
   assert(seq.tracks.some(t=>t.clips.some(c=>c.text==='轻转光圈环')))
   assert.deepEqual(after.sequences.find(t=>t.id===p.active),active(p))
   await pause(1300);assert.deepEqual(errors,[])
 }finally{
   const rec=await app.evaluate(({BrowserWindow})=>{
      BrowserWindow.getAllWindows()[0].webContents.endFrameSubscription()
      const result=globalThis.__zxRecorder;delete globalThis.__zxRecorder
      return result
   })
   console.log('录制',rec.list.length,'帧',rec.events)
   fs.writeFileSync(path.join(folder,'窗口时间.json'),JSON.stringify(rec,null,2))

 }
}
