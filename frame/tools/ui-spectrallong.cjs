const path=require('node:path')
module.exports=async({w,app,assert,size,init,invoke,click,shot,assets,importFixtures,screen,bench})=>{
 await size(1370,840)
 const file=path.join(bench,'长段修音.wav')
 const cp=require('node:child_process'),fs=require('node:fs')
 const ff=path.resolve('../deps/media/ffmpeg-9.1-essentials_build/bin/ffmpeg.exe')
 cp.execFileSync(ff,['-v','error','-y','-stream_loop','5','-i',assets[3],'-c:a','pcm_s24le',file],{windowsHide:true})
 await importFixtures([file],true)
 const project=async()=>(await init()).snapshot.project
 const p=await project(),c=p.sequences[0].tracks.flatMap(t=>t.clips).find(c=>c.type==='audio')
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
 assert(c&&c.len>2100)
 await open(c.id)
 await fit()
 assert(await dlg.getByLabel('试听频谱与新操作声道').isDisabled())
 await press('采底噪')
 await pen(.1,.41,.17,.3)
 const page=async f=>{
   const track=dlg.locator('.sp-rail'),b=await track.boundingBox()
   await w.mouse.click(b.x+b.width*f,b.y+b.height*.5)
   await ready()
 }
 await page(.998)
 await pen(.14,.49,.39,.65)
 await press('底噪消减');await ready()
 await press('电流声');await ready()
 const hit=async(x,y)=>{
   const b=await plot.boundingBox()
   await w.mouse.click(b.x+x*b.width,b.y+y*b.height)
   await wait(64)
 }
 await hit(.29,.57)
 const cur=async()=>+(await dlg.getByLabel('选区开始秒').inputValue())
 const at=await cur()
 console.log('最后一页，选择小区域优先',at)
 assert(at>65&&at<67)
 await press('差值');await shot('spectral-last')
 await page(.01)
 await press('频谱笔');await pen(.42,.52,.58,.7)
 await press('框选');await hit(.5,.6)
 assert(await dlg.getByLabel('笔触半径').count())
 await page(.998);await hit(.29,.57)
 assert.equal(await cur(),at)
 await press('应用修音')
 await w.locator('.tasks-modal').waitFor()
 let next
 for(let i=0;i<210;i++){
   const task=(await invoke('tasks')).find(t=>t.kind==='spectral')
   if(task?.state==='error')throw Error(task.detail)
   if(task?.state==='done'){next=await project();console.log(task.detail,task.result.stats);break}
   await wait(120)
 }
 assert(next)
 const out=next.media.find(a=>a.restored)
 assert(out&&out.restored.plan.zones.length===4)
 const plan=out.restored.plan
 assert(Math.abs(plan.zones[0].a/48000-at)<.00001&&plan.zones[1].op==='clean'&&plan.zones[2].op==='hum')
 assert(plan.print.a<48000&&plan.print.b<96000&&!plan.print.auto)
 assert.equal(out.streams[0].channels,1);assert.equal(out.rate,48000)
 await key('Escape');await wait(220)
 await open(c.id)
 await page(.99);await hit(.29,.57)
 assert.equal(await cur(),at)
 console.log('72 秒单声道反复翻页、跨窗口底噪样本、选区优先级、应用、重开与原始时间通过')
}
