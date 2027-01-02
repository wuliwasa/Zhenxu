// node tools/ui-test.cjs scrubedge — a disposable, synthetic two-minute sequence.
const path=require('node:path')

module.exports=async({w,assert,size,init,invoke,click,scope,bench,bundle})=>{
 assert(!bundle&&path.dirname(scope)===bench&&/^窗口scrubedge\d+$/.test(path.basename(scope)),'仅允许隔离测试窗口')
 const {file,project:p}=(await init()).snapshot,s=p.sequences.find(v=>v.id===p.active)
 assert(path.resolve(file).startsWith(scope+path.sep)&&!p.media.length&&s.tracks.every(t=>!t.clips.length),'需要空白测试工程')
 const errors=[];w.on('pageerror',err=>errors.push(err.message))
 const fps=Math.round(s.fps),length=fps*120,mouse=w.mouse
 const scroll=w.locator('.timeline-scroll'),seek=w.locator('.monitor .seek-mini')
 await size(1440,900)
 await invoke('edit',{id:p.id,revision:p.revision,label:'两分钟拖动测试',ops:[
   {op:'text',track:s.tracks.find(t=>t.type==='text').id,start:0,len:length,text:'播放头跟随测试'}
 ]})
 await w.locator('.monitor .seek-mini[aria-valuemax="'+length+'"]').waitFor()
 const revision=(await init()).snapshot.project.revision
 for(let i=0;i<6;i++)await click('放大时间线  ＋')
 await scroll.evaluate((el,fps)=>{el.scrollLeft=28*fps*Number(el.querySelector('.lane-grid').dataset.px)},fps)
 const read=()=>scroll.evaluate((el,fps)=>{
   const grid=el.querySelector('.lane-grid'),r=el.getBoundingClientRect(),corner=el.querySelector('.lane-corner').getBoundingClientRect()
   const [h,m,s,f]=document.querySelector('.monitor-time .tc').textContent.split(':').map(Number)
   return {scroll:el.scrollLeft,left:corner.right,right:r.left+el.clientWidth,pad:Number(grid.dataset.pad),px:Number(grid.dataset.px),
     frame:((h*60+m)*60+s)*fps+f,x:el.querySelector('.playhead').getBoundingClientRect().left,
     marquee:el.classList.contains('marquee-active'),rulerY:corner.top+10}
 },fps)
 function check(v,pointer){
   assert(!v.marquee&&v.x>=v.left&&v.x<v.right,JSON.stringify(v))
   assert(Math.abs(v.x-(v.left+v.pad+v.frame*v.px-v.scroll))<1,JSON.stringify(v))
   if(pointer!==undefined)assert(Math.abs(v.x-pointer)<v.px+1,JSON.stringify({v,pointer}))
 }
 const begin=async(x,y,selector)=>{
   assert(await w.evaluate(([x,y,selector])=>!!document.elementFromPoint(x,y)?.closest(selector),[x,y,selector]),selector)
   await mouse.move(x,y);await mouse.down()
 }
 const v=await read(),center=Math.round((v.left+v.right)/2)
 assert(Math.abs(v.scroll/v.px/fps-28)<.1&&(v.right-v.left)/v.px/fps<15,JSON.stringify(v))
 await mouse.click(center,v.rulerY)
 const knob=await w.locator('.playhead>button').boundingBox(),blank=await w.locator('.lane.video').first().boundingBox()
 const starts=[
   ['播放头',knob.x+6,knob.y+6,'.playhead>button'],
   ['标尺',center-90,v.rulerY,'.ruler'],
   ['空白轨道',center,blank.y+blank.height/2,'.lane.video']
 ]
 // Two separate advances without another pointermove distinguish a sustained
 // pan from a single nudge issued by the drag handler.
 async function advance(from,dir,x){
   await w.waitForFunction(([before,dir])=>dir*(document.querySelector('.timeline-scroll').scrollLeft-before)>60,
     [from.scroll,dir],{timeout:3000})
   const next=await read()
   check(next,x)
   assert(dir*(next.frame-from.frame)>0,JSON.stringify({from,next}))
   return next
 }
 async function stationary(){
   const before=await read()
   await w.waitForTimeout(180)
   assert.deepEqual(await read(),before)
   return before
 }
 for(const [name,x,y,selector] of starts){
   await begin(x,y,selector)
   let current=await read();check(current,x)
   for(const dir of [1,-1]){
     const edge=dir>0?v.right-2:v.left+2
     await mouse.move(edge,y)
     const first=await advance(current,dir,edge)
     const second=await advance(first,dir,edge)
     console.log(name,dir>0?'右':'左','滚动',current.scroll,first.scroll,second.scroll,'帧',first.frame,second.frame)
     current=second
   }
   if(name==='空白轨道'){
     await w.keyboard.press('Escape')
     const stopped=await stationary()
     await mouse.move(center,v.rulerY);await mouse.up()
     assert.deepEqual(await read(),stopped)
   }else{
     await mouse.up()
     check(await stationary(),v.left+2)
   }
 }
 // The timeline must already show the new position before pointerup, which
 // independently dispatches a frame-show event on the monitor.
 const bar=await seek.boundingBox(),y=bar.y+bar.height/2
 await begin(bar.x+bar.width*.05,y,'.seek-mini')
 for(const ratio of [.95,.12]){
   const x=Math.round(bar.x+bar.width*ratio)
   await mouse.move(x,y)
   const expected=Math.round((x-bar.x)/bar.width*(length-1))
   await w.waitForFunction(expected=>{
     const point=parseFloat(document.querySelector('.monitor .seek-mini').style.getPropertyValue('--point'))
     return Math.abs(point-expected)<.1
   },expected*100/(length-1),{timeout:3000})
   const now=await read();check(now)
   assert(Math.abs(now.frame-expected)<=1,JSON.stringify({expected,now}))
   console.log('监看进度条松手前',now.frame,'帧，时间线已滚动到',now.scroll)
 }
 await mouse.up()
 assert.equal((await init()).snapshot.project.revision,revision)
 assert.deepEqual(errors,[])
}
