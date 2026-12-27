'use strict'
/** Run via tools/ui-test.cjs focus [model] [render]. Only the harness workspace is used. */
const fs=require('node:fs')
module.exports=async({app,scope,w,assert,size,shot,click,btn,init,invoke,args})=>{
 const errors=[]
 w.on('pageerror',e=>errors.push(e.message))
 const project=async()=>(await init()).snapshot.project
 const active=p=>p.sequences.find(s=>s.id===p.active)
 const workspace=w.locator('main.ai-focus')
 const button=name=>workspace.getByRole('button',{name,exact:true})
 const compact=async()=>{
   await workspace.waitFor()
   assert.equal(await w.locator('.editor,.timeline,.workspace-bar,.right-panel,.journal-pointers').count(),0)
   assert.equal(await workspace.locator('.monitor-head').isVisible(),false)
   const sizes=await workspace.evaluate(el=>{
      const stage=el.querySelector('.focus-stage').getBoundingClientRect()
      const controls=[...el.querySelectorAll('.focus-dock,.focus-tools button,.focus-popover,.focus-entry textarea')]
        .map(n=>n.getBoundingClientRect()).filter(r=>r.width)
      return {preview:stage.height/innerHeight,inside:controls.every(r=>r.left>=-1&&r.top>=-1&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1),
        overflow:document.documentElement.scrollWidth>innerWidth+1||el.scrollWidth>el.clientWidth+1}
   })
   assert(sizes.preview>.54&&sizes.inside&&!sizes.overflow,JSON.stringify(sizes))
 }
 const enter=async()=>{await click('AI 剪辑');await compact()}
 const leave=async()=>{
   await click('专业编辑')
   await w.locator('.editor .timeline').waitFor()
   assert.equal(await workspace.count(),0)
 }

 // Verify an empty project, and check the public display without touching the system clipboard.
 await size(1440,900)
 await enter()
 await button('导入素材').waitFor()
 await button('导入剧本').waitFor()
 assert(await button('开始剪辑').isDisabled())
 await shot('focus-empty')
 await leave()
 await click('偏好设置')
 const settings=w.locator('dialog.settings-box')
 await settings.locator('[data-tab=about]').click()
 const contact=settings.locator('.pref-row').filter({hasText:'联系作者'})
 await contact.getByRole('button',{name:'复制微信号',exact:true}).waitFor()
 assert.match(await contact.innerText(),/微信\s*changqueque/)
 await shot('focus-about')
 await settings.locator('[data-tab=agent]').click()
 const fold=settings.locator('details').filter({hasText:'本机模型和剪辑回放'})
 await fold.locator('summary').click()
 await fold.getByLabel('默认分析方式',{exact:true}).selectOption(args.includes('model')?'local':'fast')
 const journal=fold.getByRole('checkbox',{name:'留存 Agent 剪辑过程'})
 if(!await journal.isChecked())await journal.check({force:true})
 await settings.locator('footer').getByRole('button',{name:'保存',exact:true}).click()
 await settings.waitFor({state:'hidden'})
 await click('返回首页')
 await btn('打开示例').waitFor()
 await click('打开示例')
 await w.locator('.editor').waitFor()
 const before=await project()
 assert(before.media.length>=9&&!((await init()).permission.on))
 await enter()
 await workspace.locator('.output-canvas').waitFor()
 assert.equal(await workspace.locator('.focus-popover').count(),0)
 // Selecting, splitting or removing a clip must be impossible with the edit UI unmounted.
 await workspace.locator('.seek-mini').click({position:{x:365,y:6}})
 for(const key of ['Control+a','Control+b','Delete'])await w.keyboard.press(key)
 await w.waitForTimeout(280)
 assert.equal((await project()).revision,before.revision)
 await shot('focus-preview')
 await size(1080,660)
 await compact()
 await shot('focus-narrow')
 await button('剪辑选项').click()
 await workspace.getByLabel('分层精剪',{exact:true}).selectOption('detail')
 const render=args.includes('render')
 if(!render)await workspace.locator('label.switch').filter({hasText:'导出成片'}).click()
 await compact()
 await shot('focus-options')
 await w.keyboard.press('Escape')
 await workspace.locator('.focus-popover').waitFor({state:'detached'})
 const input=workspace.getByLabel('剪辑要求',{exact:true})
 assert.match(await input.getAttribute('placeholder'),/在当前时间线上分层精剪/)
 await size(1536,900)
 if(args.includes('record')){
   const folder=require('node:path').join(scope,'focus-capture')
   fs.mkdirSync(folder)
   await app.evaluate(({BrowserWindow},folder)=>{
     const win=BrowserWindow.getAllWindows()[0]
     if(!win.webContents.isAudioMuted()||!process.env.ZX_WORKSPACE||process.env.ZX_DESKTOP_TEST!=='1')throw Error('仅限静音测试窗口')
     const fs=process.getBuiltinModule('node:fs'),path=process.getBuiltinModule('node:path')
     const start=Date.now()
     let last=-50
     win.webContents.beginFrameSubscription(false,img=>{
       const at=Date.now()-start
       if(at-last<26||at>60000||img.isEmpty())return
       last=at
       fs.writeFileSync(path.join(folder,at+'.jpg'),img.toJPEG(92),{flag:'wx'})
     })
     win.webContents.invalidate()
   },folder)
 }
 await w.evaluate(()=>{
   const audit=window.focusAudit={views:[],progress:false,peak:0,tracks:0,drags:0,trail:false}
   const observer=new MutationObserver(()=>{
      const shot=document.querySelector('.ai-focus .working-view')
      if(shot&&!audit.views.includes(shot.className))audit.views.push(shot.className)
      if(document.querySelector('.ai-focus .focus-progress progress'))audit.progress=true
      const live=document.querySelectorAll('.ai-focus .ai-nib[data-motion=drag]')
      audit.peak=Math.max(audit.peak,document.querySelectorAll('.ai-focus .ai-nib').length)
      audit.tracks=Math.max(audit.tracks,document.querySelectorAll('.action-track').length)
      audit.drags=Math.max(audit.drags,[...live].filter(x=>x.style.opacity==='1').length)
      if(document.querySelector('.ai-focus .ai-streak'))audit.trail=true
   })
   observer.observe(document.querySelector('.ai-focus'),{childList:true,subtree:true,attributeFilter:['class','data-motion','data-role']})
   window.stopAudit=()=>observer.disconnect()
 })
 await button('开始剪辑').click()
 await w.waitForFunction(()=>window.focusAudit.progress)
 if(await workspace.locator('.focus-progress').isVisible())await shot('focus-running')
 let job
 for(let t=0;t<2200;t++){
   job=(await invoke('tasks')).find(x=>x.kind==='agent')
   if(job&&['done','cancelled','error'].includes(job.state))break
   if(t%80===40)console.log('focus',job?.detail)
   await w.waitForTimeout(160)
 }
 assert.equal(job?.state,'done',job?.detail||'未完成分层剪辑')
 await w.waitForFunction(()=>window.focusAudit.drags>=2,null,{timeout:4800})
 await shot('focus-trajectory')
 await w.waitForTimeout(args.includes('record')?5250:380)
 if(args.includes('record'))await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.endFrameSubscription())
 const audit=await w.evaluate(()=>{window.stopAudit();return window.focusAudit})
 console.log('focus stages',audit)
 assert(audit.peak<=10&&audit.tracks>=2&&audit.trail)
 assert.equal(await workspace.locator('.live-pointers').evaluate(el=>getComputedStyle(el).pointerEvents),'none')
 await button('回看过程').waitFor()
 const done=await project(),cut=active(done)
 assert.notEqual(done.active,before.active)
 assert.deepEqual(done.sequences.find(s=>s.id===before.active),active(before))
 assert.match(cut.name,/分层精剪/)
 assert(cut.tracks.some(t=>t.name==='细节特写'&&t.clips.length))
 const split=cut.tracks.find(t=>t.name==='分屏特写')?.clips[0]
 assert(split)
 if(render){
   assert(job.result.files?.length>0&&fs.statSync(job.result.files[0]).size>0)
   await button('定位成片').waitFor()
 }else{
   assert.equal(job.result.files?.length,0)
   assert.equal(await button('定位成片').count(),0,'审片报告不能标为成片')
 }
 const history=await invoke('process-detail',{id:job.result.record})
 assert(history.steps.length>=2)
 await workspace.locator('.main-play').click()
 await w.waitForFunction(()=>document.querySelector('.ai-focus .main-play')?.title.includes('暂停'))
 await workspace.locator('.main-play').click()
 const at=split.start+Math.floor(split.len*.5)
 const end=Math.max(...cut.tracks.flatMap(t=>t.clips.map(c=>c.start+c.len)))
 const seek=workspace.locator('.seek-mini'),bounds=await seek.boundingBox()
 await seek.click({position:{x:Math.floor(bounds.width*at/(end-1)),y:6}})
 await w.waitForTimeout(570)
 await compact()
 await shot('focus-finished')
 await button('回看过程').click()
 const dlg=w.locator('dialog.jr-modal')
 await dlg.locator('.jr-monitor canvas:visible').first().waitFor({timeout:20000})
 await shot('focus-journal')
 await w.keyboard.press('Escape')
 await dlg.waitFor({state:'detached'})
 await leave()
 await w.locator('.editor .monitor .output-canvas').waitFor()
 const restored=await project()
 assert.equal(restored.active,done.active)
 assert.equal(restored.revision,done.revision)
 await shot('focus-professional')
 assert.deepEqual(errors,[])
 console.log('focus verified',cut.name,'tracks',cut.tracks.length,'journal',history.steps.length,'files',job.result.files.length)
}
