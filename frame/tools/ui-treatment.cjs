const path=require('node:path')
module.exports=async({w,size,bench,assert,importFixtures,shot,click,init})=>{
 await size(1280,720)
 await importFixtures([path.join(bench,'选区与遮挡.mkv')],true)
 const p=async()=>(await init()).snapshot.project
 const clip=proj=>proj.sequences[0].tracks.flatMap(x=>x.clips)[0]
 const before=await p(),id=clip(before).id
 const d=w.locator('dialog.sb-dlg'),plate=d.locator('.sb-photo'),wait=t=>w.waitForTimeout(t)
 const ready=async()=>{await d.locator('.sb-raw').waitFor();await wait(100);await d.locator('.sb-wait').waitFor({state:'hidden',timeout:35000})}
 const at=async n=>{
   const field=d.getByLabel('抠像帧号')
   await field.fill(String(n));await field.press('Enter');await ready()
 }
 const btn=title=>d.getByRole('button',{name:title,exact:true})
 const start=async()=>{
   await w.locator('[data-clip="'+id+'"]').click({button:'right'})
   await w.getByText('物体抠像',{exact:true}).last().click()
   await ready()
 }
 const pick=async(x,y)=>{
   const r=await plate.boundingBox()
   await w.mouse.click(r.x+x*r.width/512,r.y+y*r.height/288);await ready()
 }
 const select=async op=>{
   await d.getByLabel('选区用途').selectOption(op)
   await ready()
 }
 const shotPixel=async(x,y)=>d.locator('.sb-raw').evaluate(async(img,{x,y})=>{
   await img.decode();const c=document.createElement('canvas');c.width=512;c.height=288
   const g=c.getContext('2d')
   g.drawImage(img,0,0,512,288);return [...g.getImageData(x,y,1,1).data]
 },{x,y})
 const noOverflow=async()=>{
   const box=await d.locator('.sb-left,.sb-play,.sb-controls,.sb-tools,.sb-head,.sb-tip,footer,.sb-treatment').evaluateAll(ns=>ns.filter(n=>n.scrollWidth>n.clientWidth+2).map(n=>[n.className,n.scrollWidth,n.clientWidth]))
   assert.deepEqual(box,[])
 }
 const task=async()=>{
   await w.locator('.tasks-modal').waitFor()
   for(let i=0;i<400;i++){
      const job=(await init()).tasks.find(t=>t.kind==='portrait')
      if(job?.state==='error')throw Error(job.detail)
      if(job?.state==='done')return job.result
      await wait(100)
   }
   throw Error('提交超时')
 }
 await start();await at(15);await pick(172,120)
 await d.locator('.sb-candidates button').nth(2).waitFor()
 await select('neon')
 await shot('treatment-neon')
 const rgb=await shotPixel(172,120)
 assert(rgb[0]>205)
 await select('color')
 const green=await shotPixel(172,120)
 console.log('原色、覆盖',rgb,green)
 assert(green[0]<96&&green[1]>200&&green[2]>150)
 await d.getByLabel('物体跟踪方式').selectOption('flow')
 await select('repair')
 await btn('试跟踪').click();await btn('停止试算').waitFor()
 await wait(300);await btn('停止试算').click()
 assert.equal((await p()).revision,before.revision)
 const t=performance.now()
 await btn('试跟踪').click()
 await btn('暂停试播').waitFor({timeout:40000})
 const got=performance.now()
 const frame=()=>d.getByLabel('抠像帧号').inputValue()
 // The repair test has a flat background. Consecutive filled pictures
 // can be byte-identical. Measure the known moving target in original view.
 await btn('原片').click()
 await wait(65)
 const playback=await d.evaluate(async dialog=>{
   const img=dialog.querySelector('img.sb-raw'),idx=dialog.querySelector('input[aria-label="抠像帧号"]')
   const start=performance.now(),frames=[],painted=[],changes=[],drift=[]
   const canvas=document.createElement('canvas')
   canvas.width=512;canvas.height=288
   const ctx=canvas.getContext('2d',{willReadFrequently:true})
   let prev='',at=-1,maxGap=0,last=start
   await new Promise(resolve=>{
     function read(){
       const now=performance.now(),t=now-start,i=+idx.value
       if(i!==at){frames.push(i);at=i}
       if(img.complete&&img.naturalWidth>0&&img.currentSrc!==prev){
          prev=img.currentSrc;painted.push(i);changes.push(Math.round(t));maxGap=Math.max(now-last,maxGap);last=now
          if(i>1&&i<43){
            ctx.drawImage(img,0,0)
            const row=ctx.getImageData(0,130,512,1).data
            let x0=512,x1=0
            for(let x=0;x<512;x++)if(row[x*4]>171&&row[x*4+1]>100){x0=Math.min(x0,x);x1=x}
            drift.push((.5*(x0+x1)-97)/5-i)
          }
       }
       if(t<750)requestAnimationFrame(read);else resolve()
     }
     read()
   })
   return {frames,painted,changes,drift,maxGap:Math.round(maxGap),elapsed:Math.round(performance.now()-start)}
 })
 console.log('试播实测',JSON.stringify(playback))
 const forward=playback.frames.slice(1).map((n,i)=>(60+n-playback.frames[i])%60)
 const delta=forward.reduce((n,x)=>n+x,0)
 assert(forward.length>=16&&Math.max(...forward)<=3,'试播帧推进过快、乱序或掉帧过多')
 assert(Math.abs(delta-playback.elapsed*.03)<=2.5,'试播未按 30fps 取帧')
 assert(new Set(playback.painted).size>=15&&playback.maxGap<150,'试播画面长时间未刷新')
 assert(playback.drift.length>=5&&playback.drift.every(x=>Math.abs(x)<1.4),'原片画面与帧号相差超过一帧')
 await btn('暂停试播').click()
 await btn('效果').click()
 console.log('试算耗时 ms',Math.round(got-t),'帧',await frame())
 await at(15)
 await noOverflow()
 const bg=await shotPixel(172,120)
 console.log('试算背景值',bg)
 assert(bg[0]<45&&bg[2]>60)
 await shot('treatment-loop')
 await size(1080,710);await wait(200);await noOverflow()
 assert.equal((await p()).revision,before.revision)
 await at(58)
 await btn('退出试跟踪').click();await ready()
 await at(71)
 await pick(257,130+Math.trunc(14*Math.sin(71*.27)))
 await d.locator('.sb-candidates button').first().waitFor()
 await select('mosaic')
 const val=d.getByLabel('局部效果强度');await val.fill('85');await val.press('Enter');await ready()
 await noOverflow()
 await shot('treatment-mosaic')
 await btn('跟踪并应用').click()
 const done=await task()
 const after=await p(),out=after.media.find(a=>a.id===clip(after).asset)
 assert.equal(out.portrait.subject.treatment.op,'mosaic')
 assert.equal(out.portrait.subject.treatment.power,85)
 assert.equal(out.portrait.matte,true)
 await w.getByRole('button',{name:/复核物体抠像/}).click()
 await ready()
 await at(28);await btn('效果').click()
 await d.getByText('上次跟踪结果').waitFor()
 const recovered=await shotPixel(237,142)
 console.log('重新打开已存效果',recovered,done.message)
 assert(recovered[0]>195)
 await shot('treatment-result')
 await w.keyboard.press('Escape')
 await w.locator('.right-panel>.tabs').getByText('审片',{exact:true}).click()
 await click('工程检查')
 await w.locator('.issue').filter({hasText:'物体跟踪待复核'}).first().getByText('检查选区',{exact:true}).click()
 await ready()
 const position=await d.getByLabel('抠像帧号').inputValue()
 console.log('从工程检查直接跳入选区',position)
 assert.equal(+position,out.portrait.weak[0].f)
 await btn('恢复原片').click();await task()
 assert.equal(clip(await p()).asset,clip(before).asset)
}
