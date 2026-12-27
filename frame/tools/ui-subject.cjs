const path=require('node:path'),fs=require('node:fs'),cp=require('node:child_process')
module.exports=async({w,assert,size,init,shot,importFixtures,click,bench,bundle})=>{
 await size(1280,720)
 await importFixtures([path.join(bench,'选区与遮挡.mkv')],true)
 const proj=async()=>(await init()).snapshot.project
 const clip=p=>p.sequences[0].tracks.flatMap(t=>t.clips)[0]
 const p=await proj(),c=clip(p)
 const d=w.locator('dialog.sb-dlg'),photo=d.locator('.sb-photo')
 const at=async n=>{const input=d.getByLabel('抠像帧号',{exact:true});await input.fill(String(n));await input.press('Enter');await ready()}
 const wait=t=>w.waitForTimeout(t),key=k=>w.keyboard.press(k)
 const ready=async()=>{await d.locator('.sb-raw').waitFor();await wait(85);await d.locator('.sb-wait').waitFor({state:'hidden',timeout:23000})}
 const draw=async(x,y,u,v)=>{
   const box=await photo.boundingBox()
   const move=(x,y,steps)=>w.mouse.move(box.x+x*box.width/512,box.y+y*box.height/288,{steps})
   await move(x,y,1);await w.mouse.down();await move(u,v,12);await w.mouse.up()
 }
 const point=async (x,y,right=false)=>{
   const box=await photo.boundingBox()
   await w.mouse.click(box.x+x*box.width/512,box.y+y*box.height/288,{button:right?'right':'left'})
 }
 const open=async()=>{
   await w.locator('[data-clip="'+c.id+'"]').click({button:'right'})
   await w.getByText('物体抠像',{exact:true}).last().click()
   await ready()
 }
 const task=async()=>{
   await w.locator('.tasks-modal').waitFor()
   for(let i=0;i<250;i++){
     const job=(await init()).tasks.find(t=>t.kind==='portrait')
     if(job?.state==='done')return job.result
     if(job?.state==='error')throw Error(job.detail)
     await wait(100)
   }
   throw Error('物体跟踪等待超时')
 }
 await open()
 await at(15)
 await d.evaluate(el=>{
    const box=window.maskStats={};let phase=0,busy=false
    const marker=()=>{phase++;box['p'+phase]=performance.now()}
    el.addEventListener('pointerdown',marker,{capture:true})
    const obs=new MutationObserver(()=>{
       const k='d'+phase
       if(el.querySelector('.sb-wait')){busy=true;return}
       if(!busy||!phase||box[k]||!el.querySelector('.sb-candidates button'))return
       busy=false
       if(phase<=2)box[k]=Math.round(performance.now()-box['p'+phase])
       if(phase===2)obs.disconnect()
    })
    obs.observe(el,{attributes:true,childList:true,subtree:true})
 })
 const t=performance.now()
 await point(172,120)
 await d.locator('.sb-candidates button').nth(2).waitFor()
 console.log('点选到候选出现',Math.round(performance.now()-t))
 const t2=performance.now()
 await point(237,95,true)
 await d.locator('.sb-wait').waitFor()
 await d.locator('.sb-wait').waitFor({state:'hidden'})
 console.log('修订到候选出现',Math.round(performance.now()-t2))
 console.log('窗口计时',await w.evaluate(()=>window.maskStats))
 assert.equal(await d.locator('.sb-spot').count(),2)
 await shot('subject')
 await click('擦除笔')
 await draw(161,115,182,121)
 await ready()
 assert.equal(await d.locator('.sb-current').getByText(/笔画/).count(),1)
 await key('Control+z');await ready()
 assert.equal(await d.locator('.sb-current').getByText(/笔画/).count(),0)
 await click('透明')
 await click('放大原片');await wait(120)
 const rect=await photo.boundingBox()
 assert(rect.width>900)
 await shot('subject-cut');await d.locator('.sb-ratio').click()
 await click('黑白');await ready()
 await at(35)
 await click('选框')
 await draw(221,81,322,181)
 await ready()
 await d.locator('.sb-candidates button').nth(2).waitFor()
 await shot('subject-box')
 await at(71)
 await click('保留点')
 const pt=[97+32*5,130+Math.trunc(14*Math.sin(71*.27))]
 await point(...pt)
 await ready()
 assert.equal(await d.locator('.sb-keylist>div').count(),3)
 await d.getByLabel('物体跟踪方式').selectOption('flow')
 await d.getByRole('button',{name:'选区',exact:true}).click()
 await click('上一个参考帧');await ready()
 assert.equal(await d.getByLabel('抠像帧号').inputValue(),'35')
 const overflow=await d.locator('.sb-left,.sb-controls,.sb-head,.sb-tip,.sb-play,.sb-field,.sb-tools,footer').evaluateAll(nodes=>nodes.filter(e=>e.scrollWidth>e.clientWidth+2).map(e=>[e.className,e.scrollWidth,e.clientWidth]))
 assert.equal(overflow.length,0,'溢出 '+JSON.stringify(overflow))
 const shown=await d.locator('.sb-raw').getAttribute('src')
 assert.ok(shown.startsWith('data:image/jpeg'))
 const read=async()=>{
   await click('黑白');await ready()
   return d.locator('.sb-raw').evaluate(async img=>{
      await img.decode()
      const canvas=document.createElement('canvas');canvas.width=512;canvas.height=288
      const g=canvas.getContext('2d')
      g.drawImage(img,0,0,512,288)
      const pixels=g.getImageData(0,0,512,288).data
      return [...new Uint8Array(512*288).map((_,i)=>pixels[i*4])]
   })
 }
 const mask=await read()
 assert(mask[130*512+270]>230&&mask[130*512+400]<5)
 await click('跟踪并抠像')
 const report=await task()
 console.log('任务',report)
 const out=await proj(),asset=out.media.find(a=>a.id===clip(out).asset)
 const anchors=asset.portrait.subject.anchors
 assert.deepEqual(anchors.map(e=>Math.round(e.time*30)),[15,35,71])
 assert.equal(anchors[0].points.length,2);assert.equal(anchors[0].strokes.length,0)
 assert(anchors[1].box[2]>.17)
 const base=path.join(__dirname,'../../deps/media')
 const ff=bundle?path.join(bundle,'resources','engines','ffmpeg.exe'):path.join(base,fs.readdirSync(base)[0],'bin','ffmpeg.exe')
 const output=cp.execFileSync(ff,['-v','error','-i',asset.path,'-vf','select=eq(n\\,35),format=rgba,alphaextract','-frames:v','1','-an','-threads','1','-pix_fmt','gray','-f','rawvideo','pipe:1'],{windowsHide:true})
 let diff=0,worst=0
 for(let i=0;i<mask.length;i++){const delta=Math.abs(output[i]-mask[i]);diff+=delta;worst=Math.max(worst,delta)}
 console.log('人工参考帧遮罩对照',diff/mask.length,worst)
 assert(diff/mask.length<.2&&worst<=3)
 await w.getByRole('button',{name:/复核物体抠像/}).click()
 await ready();await at(61);await click('黑白')
 await d.getByText('上次跟踪结果').waitFor()
 await shot('subject-alert')
 const previous=await read()
 assert(previous.filter(x=>x>127).length<512*288*.008)
 await key('Escape')
 await click('返回首页');await wait(250)
 await w.locator('.recent-main').first().click();await wait(380)
 await open()
 assert.equal(await d.locator('.sb-keylist>div').count(),3)
 await click('恢复原片');await task()
 assert.equal(clip(await proj()).asset,c.asset)
 console.log('重开、物体选区与恢复通过')
}
