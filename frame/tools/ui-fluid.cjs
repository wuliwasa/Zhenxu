// node tools/ui-test.cjs fluid. Only the bundled example in ui-test's disposable profile.
module.exports=async({w,assert,init,shot,size,click,btn})=>{
 const mouse=w.mouse,errors=[]
 w.on('pageerror',e=>errors.push(e.message))
 await size(1920,1032)
 await click('返回首页');await btn('打开示例').waitFor();await click('打开示例')
 await w.locator('.editor').waitFor()
 const project=(await init()).snapshot.project,sequence=project.sequences.find(s=>s.id===project.active)
 const clip=sequence.tracks.flatMap(t=>t.clips).find(c=>c.name==='前框')
 const tile=w.locator('[data-clip="'+clip.id+'"]'),tab=id=>w.locator('button[data-tab="'+id+'"]').first()
 await tile.click();await tab('impact').click();await w.locator('.impact-panel').waitFor()
 await w.locator('.toast').first().waitFor({state:'hidden',timeout:9000})
 await w.waitForTimeout(1200)
 const center=async locator=>{const b=await locator.boundingBox();assert(b);return [Math.round(b.x+b.width/2),Math.round(b.y+b.height/2)]}
 const media=await center(tab('media')),impact=await center(tab('impact'))
 await w.evaluate(()=>{
   const stats=xs=>{
     const sorted=xs.slice().sort((a,b)=>a-b),pct=f=>sorted.length?+sorted[Math.ceil(f*sorted.length)-1].toFixed(2):null
     return {n:xs.length,p50:pct(.5),p95:pct(.95),max:pct(1)}
   }
   window.measureFluid=mode=>{
     const ac=new AbortController(),signal=ac.signal
     const tasks=[],gaps=[],response=[],ghostRows=new Set()
     const collect=list=>tasks.push(...list.map(e=>({at:e.startTime,d:e.duration})))
     const observer=new PerformanceObserver(entries=>collect(entries.getEntries()))
     observer.observe({type:'longtask'})
     const grid=document.querySelector('.lane-grid'),line=grid.querySelector('.playhead')
     const px=Number(grid.dataset.px),zero=grid.querySelector('.ruler').getBoundingClientRect().left+Number(grid.dataset.pad)
     let last=0,first=0,end=0,id,inputs=0,latest=0
     const onFrame=()=>{
       const now=performance.now()
       if(last&&first)gaps.push({at:now,d:now-last})
       if(mode==='clip'){
         const ghost=grid.querySelector('.move-box')
         if(ghost)ghostRows.add(ghost.style.top)
       }
       last=now;id=requestAnimationFrame(onFrame)
     }
     onFrame()
     function event(e){
       const start=performance.now()
       if(!first)first=start
       end=start;inputs++
       const wanted=e.target.closest('[data-tab]')?.dataset.tab
       const x=zero+Math.round((e.clientX-zero)/px)*px
       const index=++latest
       // Probe only after the editor has registered its own move-frame callback.
       // A newer pointer sample supersedes the preceding target in the same frame.
       function ready(){
         if(signal.aborted||index!==latest)return
         const updated=mode==='tabs'?document.querySelector('[data-tab="'+wanted+'"][aria-pressed="true"]'):
           Math.abs(line.getBoundingClientRect().left-x)<1
         if(updated)response.push(performance.now()-start)
         else if(performance.now()-start<500)requestAnimationFrame(ready)
       }
       if(mode!=='clip')requestAnimationFrame(ready)
     }
     if(mode==='tabs')window.addEventListener('click',event,{capture:true,signal})
     else window.addEventListener('pointerdown',e=>{
       event(e)
       setTimeout(()=>window.addEventListener('pointermove',event,{signal}),0)
     },{once:true,capture:true,signal})
     window.finishFluid=async()=>{
       await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
       ac.abort();cancelAnimationFrame(id);collect(observer.takeRecords());observer.disconnect()
       const frames=gaps.filter(e=>e.at-e.d<=end).map(e=>e.d)
       const busy=tasks.filter(e=>e.at<=end&&e.at+e.d>=first).map(e=>e.d)
       return {mode,visibility:document.visibilityState,inputs,spanMs:Math.round(end-first),rafMs:stats(frames),
         over25ms:frames.filter(n=>n>25).length,longTaskMs:stats(busy),...(mode==='clip'?{ghostRows:ghostRows.size}:{inputToFrameMs:stats(response)})}
     }
   }
 })
 const start=mode=>w.evaluate(mode=>window.measureFluid(mode),mode)
 const stop=async()=>{
   const report=await w.evaluate(()=>window.finishFluid())
   console.log('fluid',JSON.stringify(report))
   assert(report.rafMs.n>0&&report.inputs>0)
   if(report.mode==='clip')assert(report.ghostRows>=2)
   else assert(report.inputToFrameMs.n>0)
 }
 await start('tabs')
 for(let i=0;i<10;i++){
   await mouse.click(...media);await w.waitForTimeout(65)
   await mouse.click(...impact);await w.waitForTimeout(65)
 }
 await stop();await w.locator('.impact-panel').waitFor();await w.waitForTimeout(450)
 const [x,y]=await center(tile),tileBox=await tile.boundingBox(),overlay=tileBox.y-24
 await mouse.move(x,y);await start('clip');await mouse.down()
 for(let i=0;i<3;i++){
   await mouse.move(x+460,overlay,{steps:25})
   await mouse.move(x,y,{steps:25})
 }
 await stop();await mouse.up();await w.waitForTimeout(300)
 assert.equal((await init()).snapshot.project.revision,project.revision)
 assert(await w.evaluate(([x,y])=>document.elementFromPoint(x,y).classList.contains('lane'),[x,overlay]))
 await mouse.move(x,overlay);await start('seek');await mouse.down()
 for(let i=0;i<2;i++){
   await mouse.move(x+1020,y,{steps:45})
   await mouse.move(x,overlay,{steps:45})
 }
 await stop();await mouse.up()
 await w.locator('.impact-panel').waitFor()
 await shot('流畅度-剪辑特效')
 assert.equal((await init()).snapshot.project.revision,project.revision)
 assert.deepEqual(errors,[])
}
