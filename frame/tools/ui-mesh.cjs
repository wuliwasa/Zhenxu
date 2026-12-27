const path=require('node:path'),fs=require('node:fs'),cp=require('node:child_process')
module.exports=async({w,assert,size,init,shot,importFixtures,click,bench,assets,args,bundle})=>{
 const motion=args.includes('movie')
 await size(1280,720)
 await importFixtures([motion?path.join(bench,'内嵌音轨.mov'):assets[2]],true)
 const proj=async()=>(await init()).snapshot.project
 const clip=p=>p.sequences[0].tracks.flatMap(t=>t.clips).find(c=>c.type==='video')
 const p=await proj(),c=clip(p)
 const d=w.locator('dialog.mx-dialog'),photo=d.locator('.mx-area')
 const wait=t=>w.waitForTimeout(t),key=k=>w.keyboard.press(k)
 const label=k=>d.getByLabel(k,{exact:true})
 const act=k=>d.getByRole('button',{name:k,exact:true}).click()
 const field=async(k,v)=>{const input=label(k);await input.fill(String(v));await input.press('Enter')}
 const ready=async()=>{await d.waitFor();await wait(120);await d.locator('.mx-hint').waitFor({state:'hidden',timeout:6000})}
 const at=async n=>{await field('片段帧',n);await ready()}
 const move=async(x,y,u,v)=>{
   const r=await photo.boundingBox()
   await w.mouse.move(r.x+r.width*x,r.y+r.height*y)
   await w.mouse.down()
   if(u!=null)await w.mouse.move(r.x+r.width*u,r.y+r.height*v,{steps:9})
   await w.mouse.up();await wait(55)
 }
 const open=async()=>{
   await w.locator('[data-clip="'+c.id+'"]').first().click({button:'right'})
   await w.getByText('网格变形',{exact:true}).last().click()
   await ready()
 }
 const task=async()=>{
   await w.locator('.tasks-modal').waitFor()
   for(let i=0;i<500;i++){
     const job=(await init()).tasks.find(t=>t.kind==='deform')
     if(job?.state==='done')return job.result
     if(job?.state==='error')throw Error(job.detail)
     await wait(100)
   }
   throw Error('等待渲染超时')
 }
 const pixels=async()=>d.locator('.mx-artwork').evaluate(canvas=>{
    const c=document.createElement('canvas')
    c.width=216;c.height=120
    const ctx=c.getContext('2d',{willReadFrequently:true})
    ctx.drawImage(canvas,0,0,c.width,c.height)
    return Array.from(ctx.getImageData(0,0,c.width,c.height).data)
 })
 const diff=(x,y)=>x.reduce((n,v,i)=>n+Math.abs(v-y[i]),0)/x.length
 const layout=async()=>{
    const z=await d.evaluate(d=>[d.scrollWidth-d.clientWidth,d.scrollHeight-d.clientHeight,...['.mx-top','.mx-bar','.mx-side','.mx-left','.modal-body'].map(s=>{const e=d.querySelector(s);return e.scrollWidth-e.clientWidth})])
    console.log('窗口溢出量',z);assert(Math.max(...z)<3)
 }
 await open()
 await layout()
 await move(.31,.74);await move(.68,.7);await move(.49,.34)
 assert.equal(await d.locator('.mx-list button').count(),3)
 await act('加硬工具');await move(.42,.42,.46,.51);await act('前置工具');await move(.08,.08,.17,.17)
 await act('后置工具');await move(.21,.13,.3,.13)
 await act('裁除工具');await move(.93,.83,.93,.71)
 await shot('mesh-paint')
 await act('姿势工具')
 await at(15)
 const original=await pixels()
 console.log('初始亮度',Math.max(...original),await d.locator('.mx-badge').innerText())
 assert(Math.max(...original)>200)
 await move(.49,.34,.54,.385)
 const x=Number(await label('姿势 X').inputValue())
 await field('控制点旋转',12);await field('控制点缩放',105)
 assert.equal(+await label('控制点影响半径').inputValue(),13)
 const gpu=await pixels()
 const originalSize=await d.locator('.mx-artwork').evaluate(c=>[c.width,c.height])
 console.log('姿势移动',x,diff(original,gpu));assert(diff(original,gpu)>.04)
 await shot(motion?'mesh-movie':'mesh')
 await act('撤销网格修改');assert.equal(+await label('控制点缩放').inputValue(),100)
 await act('重做网格修改');assert.equal(+await label('控制点缩放').inputValue(),105)
 await label('网格预览模式').selectOption('cpu')
 await ready()
 const cpu=await pixels()
 console.log('显卡与兼容预览的平均通道差',diff(gpu,cpu))
 assert(diff(gpu,cpu)<2.5)
 await label('网格预览模式').selectOption('gpu');await ready()
 await size(1060,680);await layout();await shot('mesh-small')
 await size(1530,920);await layout()
 await at(30);await act('当前帧回到原位')
 await act('上一关键帧');await ready()
 assert.equal(+await label('片段帧').inputValue(),15)
 await act('播放网格动画')
 await wait(530);await act('暂停网格动画')
 assert(+await label('片段帧').inputValue()>21)
 await at(15)
 await shot('mesh-large')
 await act('应用网格动画');console.log('渲染',await task())
 const after=await proj(),out=after.media.find(a=>a.id===clip(after).asset)
 assert(out.deform&&out.kind==='video'&&out.alpha&&out.deform.mesh.pins.length===3)
 const mediaPath=path.join(__dirname,'../../deps/media')
 const ff=bundle?path.join(bundle,'resources','engines','ffmpeg.exe'):path.join(mediaPath,fs.readdirSync(mediaPath)[0],'bin','ffmpeg.exe')
 const n=Math.round(15*out.deform.fps/p.sequences[0].fps)
 const png=cp.execFileSync(ff,['-v','error','-i',out.path,'-vf','select=eq(n\\,'+n+'),format=rgba','-frames:v','1','-an','-threads','2','-c:v','png','-f','image2pipe','pipe:1'],{windowsHide:true,maxBuffer:64*1024**2})
 const rendered=await w.evaluate(async([data,[w,h]])=>{
    const image=new Image()
    image.src='data:image/png;base64,'+data
    await image.decode()
    const source=document.createElement('canvas')
    source.width=w;source.height=h
    source.getContext('2d').drawImage(image,0,0,w,h)
    const c=document.createElement('canvas');c.width=216;c.height=120
    const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(source,0,0,c.width,c.height)
    return Array.from(ctx.getImageData(0,0,c.width,c.height).data)
 },[png.toString('base64'),originalSize])
 const error=diff(rendered,gpu)
 console.log('预览和渲染对照',originalSize, '帧',n,'平均通道差',error)
 assert(error<2.9&&error<diff(original,gpu)*.45)
 const pins=out.deform.mesh.pins
 assert.equal(pins[2].keys.length,3);assert.equal(pins[2].keys[1].turn,12);assert.equal(pins[2].keys[1].scale,1.05)
 if(motion)assert.equal(out.streams.length,2)
 await click('检查控制点');await ready()
 await at(15);assert.equal(await d.locator('.mx-list button').count(),3)
 await key('Escape')
 await click('返回首页');await wait(250)
 await w.locator('.recent-main').first().click();await wait(360)
 await open();await d.locator('.mx-list button').last().click()
 await at(15)
 assert.equal(+await label('控制点旋转').inputValue(),12)
 await act('撤下网格');await task()
 assert.equal(clip(await proj()).asset,c.asset)
 console.log('布点、姿势、画笔、GPU 预览、兼容切换、撤销和重开通过')
}
