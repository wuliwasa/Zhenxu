const path=require('node:path')
module.exports=async({w,app,assert,size,init,invoke,click,shot,assets,importFixtures,screen,bench})=>{
 await size(1370,840)
 await importFixtures([path.join(bench,'内嵌音轨.mov')],true)
 const project=async()=>(await init()).snapshot.project
 const p=await project(),c=p.sequences[0].tracks[2].clips[0]
 const dlg=w.locator('dialog.sp-dlg'),plot=dlg.locator('.sp-plot')
 const wait=ms=>w.waitForTimeout(ms)
 const key=k=>w.keyboard.press(k)
 const press=x=>dlg.getByRole('button',{name:x,exact:true}).click()
 const ready=async()=>{
   await wait(68)
   await dlg.locator('.sp-heat').waitFor({timeout:16000})
   await dlg.locator('.sp-loading').waitFor({state:'hidden',timeout:16000})
   assert.equal(await dlg.locator('.sp-msg').count(),0)
 }
 const open=async id=>{
   await w.locator('[data-clip="'+id+'"]').click({button:'right'})
   const start=performance.now()
   await w.getByText('频谱修音',{exact:true}).last().click()
   await ready()
   console.log('首次频谱',Math.round(performance.now()-start),'ms')
 }
 const pen=async(x,y,u,v,target=plot)=>{
   const box=await target.boundingBox()
   const move=(x,y,n)=>w.mouse.move(box.x+x*box.width,box.y+y*box.height,{steps:n})
   await move(x,y,1);await w.mouse.down();await move(u,v,14);await w.mouse.up()
   await ready()
 }
 const fit=async()=>{
   const data=await dlg.evaluate(x=>[x.scrollWidth-x.clientWidth,x.querySelector('.sp-panel').scrollWidth-x.querySelector('.sp-panel').clientWidth,x.querySelector('.sp-main').scrollWidth-x.querySelector('.sp-main').clientWidth,x.querySelector('footer').getBoundingClientRect().bottom,innerHeight])
   console.log('窗口',data)
   assert(data[0]<3&&data[1]<3&&data[2]<3&&data[3]<=data[4])
 }
 await open(c.id)
 await fit()
 await shot('spectral')
 await pen(.14,.25,.34,.59)
 await dlg.getByLabel('当前处理声道').selectOption('left')
 await ready()
 const intensity=dlg.getByLabel('增益',{exact:true})
 await intensity.fill('-23');await intensity.press('Enter');await ready()
 assert.equal(await dlg.locator('.sp-log .row').count(),1)
 await press('频谱笔')
 await pen(.44,.45,.69,.37)
 assert.equal(await dlg.locator('.sp-log .row').count(),2)
 await key('Control+z');await ready()
 assert.equal(await dlg.locator('.sp-log .row').count(),1)
 await key('Control+y');await ready()
 await press('采底噪');await pen(.03,.72,.11,.65)
 await press('底噪消减');await ready()
 assert.equal(await dlg.locator('.sp-log .row').count(),3)
 await shot('spectral-edits')
 await press('循环当前选区')
 await dlg.locator('.sp-play').click()
 await wait(210)
 const pos=async()=>+(await dlg.locator('.sp-pos').evaluate(x=>parseFloat(x.style.left)))
 const a=await pos()
 await press('差值');await wait(180)
 const b=await pos()
 await press('原声');await wait(160)
 const d=await pos()
 console.log('切换试听的百分比',a,b,d);assert(a<b&&b<d)
 await dlg.locator('.sp-play').click();await press('修音')
 await size(1080,710);await fit()
 await pen(.41,.4,.77,.46,dlg.locator('.sp-wave-hit'))
 await press('减轻齿音');await ready()
 await press('放大时间');await ready()
 await shot('spectral-small')
 await press('应用修音')
 await w.locator('.tasks-modal').waitFor()
 let next,id
 for(let i=0;i<200;i++){
    next=await project()
    const task=(await invoke('tasks')).find(t=>t.kind==='spectral')
    if(task?.state==='error')throw Error(task.detail)
    if(task?.state==='done'){id=task.result.ids[0];console.log(task.detail);break}
    await wait(100)
 }
 assert(id)
 const after=next.media.find(a=>a.restored)
 assert(after&&after.restored.plan.zones.length===4)
 assert.equal(after.restored.plan.zones[0].side,'left')
 assert.equal(after.restored.plan.zones[0].db,-23)
 assert.equal(after.restored.plan.print.auto,false)
 assert(after.restored.plan.zones[1].brush.line.length>=5)
 assert(next.sequences[0].tracks[2].clips[0].muted)
 await key('Escape');await wait(280)
 await size(1400,832)
 await open(c.id)
 assert.equal(await dlg.locator('.sp-log .row').count(),4)
 await press('恢复原声');await press('确认恢复原声')
 await w.locator('.tasks-modal').waitFor()
 for(let i=0;i<60;i++){
   next=await project()
   if(next.sequences[0].tracks.flatMap(t=>t.clips).find(z=>z.id===id)?.asset===c.asset){
      console.log('从视频选段打开，声音差值、噪声样本、框选、画笔、回退和恢复都通过')
      return
   }
   await wait(100)
 }
 throw Error('恢复原声未提交')
}
