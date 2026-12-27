
const fs=require('node:fs'),path=require('node:path')
module.exports=async({w,app,assert,size,init,invoke,btn,shot,assets,importFixtures,click,screen})=>{
 await size(1500,900)
 const t=performance.now()
 await importFixtures([assets[4],assets[7],assets[0],assets[6]])
 const data={importMs:Math.round(performance.now()-t)}
 const snapshot=async()=>(await init()).snapshot.project
 let p=await snapshot()
 const s=()=>p.sequences.find(s=>s.id===p.active)
 const edit=async ops=>{
    const t=performance.now()
    await invoke('edit',{id:p.id,revision:p.revision,label:'性能测试',ops})
    p=await snapshot();return Math.round(performance.now()-t)
 }
 const wait=ms=>w.waitForTimeout(ms)
 const refresh=async()=>w.evaluate(async()=>{const list=[];return new Promise(res=>{let prev=performance.now();const start=prev;function tick(t){if(t-start>1100){list.sort((a,b)=>a-b);res([list.length,list[Math.floor(list.length*.95)],list.at(-1)])}else {list.push(t-prev);prev=t;requestAnimationFrame(tick)}}requestAnimationFrame(tick)})})
 data.raf=await refresh()
 const [heavy,hour,standard,vfr]=p.media
 const poll=async fn=>{for(let i=0;i<300;i++){if(await fn())return;await wait(30)}throw Error('超时')}
 await poll(async()=> (await init()).info[heavy.hash]?.proxy)
 data.readyProxy=+((performance.now()-t)/1000).toFixed(2)
 data.add4kMs=await edit([{op:'add',asset:heavy.id}])
 await wait(350)
 const record=async ms=>{
   const t=await w.evaluate(async ms=>{
     const tc=document.querySelector('.monitor-time .tc')
     const times=[]
     const frame=()=>{const [h,m,s,f]=tc.textContent.split(':').map(Number);return ((h*60+m)*60+s)*30+f}
     const ctx=document.querySelector('.output-canvas').getContext('2d')
     let draw=0,blank=0,skips=0,last=frame(),lastTime=performance.now(),active=0,max=0
     const t0=performance.now()
     const orig=ctx.drawImage
     ctx.drawImage=function(...a){draw++;return orig.apply(this,a)}
     document.querySelector('.main-play').click()
     return await new Promise(resolve=>{
       function tick(){
       const n=frame(),t=performance.now()
       if(n!==last){
        const gap=n-last
        if(gap>1)skips+=gap-1
        if(t-lastTime>max)max=t-lastTime
        if(!draw)blank++
        times.push(t-lastTime)
        draw=0;last=n;lastTime=t;active++
       }
       if(t-t0<ms)requestAnimationFrame(tick)
       else{
        document.querySelector('.main-play').click()
        ctx.drawImage=orig
        times.sort((a,b)=>a-b)
        resolve({seconds:+((t-t0)/1000).toFixed(3),updates:active,frame:n,skips,blank,maxGap:+max.toFixed(1),p95:+times[Math.floor(active*.95)]?.toFixed(1)})
       }
      }
      requestAnimationFrame(tick)
     })
   },ms)
   console.log('play',t)
   return t
 }
 data.play4k=await record(4000)
 assert.ok(data.play4k.updates>100,'4K代理播放未达到预期')
 data.playStarts=await w.evaluate(async()=>{
   const btn=document.querySelector('.main-play'),tc=document.querySelector('.monitor-time .tc')
   let good=0
   for(let i=0;i<25;i++){
     document.querySelector('[title^="到入点"]').click()
     btn.click()
     await new Promise(r=>setTimeout(r,82))
     if(btn.title.includes('暂停')&&tc.textContent!=='00:00:00:00')good++
     if(btn.title.includes('暂停'))btn.click()
     await new Promise(r=>setTimeout(r,20))
   }
   return good
 })
 console.log('starts',data.playStarts);assert.equal(data.playStarts,25)
 data.hourOpen=await edit([{op:'newSequence',name:'一小时长片'}, {op:'add',asset:hour.id}])
 await wait(500)
 data.hourSeek=await w.evaluate(async()=>{
  const bar=document.querySelector('.seek-mini')
  const ctx=document.querySelector('.output-canvas').getContext('2d')
  const orig=ctx.drawImage
  const samples=[],rect=bar.getBoundingClientRect()
  for(const position of [.02,.46,.15,.82,.99,.28,.06,.65,.85,.36,.9,.54]){
   const t=performance.now()
   let end
   const finished=new Promise((resolve,reject)=>{end=resolve;setTimeout(()=>resolve(4000),4000)})
   const expected=position*(3600-1/30)
   ctx.drawImage=function(...args){
     const v=args[0]
     if(v instanceof HTMLVideoElement&&!v.seeking&&Math.abs(v.currentTime-expected)<1||v instanceof VideoFrame&&Math.abs(v.timestamp/1e6-expected)<1)end(performance.now()-t)
     return orig.apply(this,args)
   }
   const coords={clientX:rect.x+rect.width*position,clientY:rect.top+4,button:0,bubbles:true,pointerId:3}
   bar.dispatchEvent(new PointerEvent('pointerdown',coords))
   window.dispatchEvent(new PointerEvent('pointerup',coords))
   const ms=await finished
   samples.push(Math.round(ms))
   await new Promise(r=>setTimeout(r,40))
  }
  ctx.drawImage=orig
  return samples
 })
 console.log('1h seeks',data.hourSeek)
 await shot('long')
 const many=Array.from({length:600},(_,i)=>({op:'add',asset:i%3===2?vfr.id:standard.id,len:9,offset:(i%6)*.8,start:i*9}))
 data.cuts=await edit([{op:'newSequence',name:'六百剪点'},...many])
 await wait(1800)
 data.playHard=await record(5500)
 await shot('six-hundred')
 data.stat=await app.evaluate(({app})=>app.getAppMetrics().map(r=>[r.type,Math.round(r.memory.workingSetSize/1024),Math.round(r.cpu.percentCPUUsage*100)/100]))
 console.log('PERF',JSON.stringify(data))
 fs.writeFileSync(path.join(screen,'performance-'+Date.now()+'.json'),JSON.stringify(data,null,2))
}
