module.exports=async({w,assert,init,invoke,size,assets,importFixtures,btn})=>{
 await size(1520,915)
 await importFixtures([assets[0]],true)
 const old=(await init()).snapshot.project,s=old.sequences.find(q=>q.id===old.active)
 const len=Math.round(s.fps*2)
 await invoke('edit',{id:old.id,revision:old.revision,label:'文字测试',ops:[{op:'text',text:'测试松手帧',start:len,len,caption:true}]})
 const get=async()=>{
   const p=(await init()).snapshot.project
   const clip=p.sequences.find(t=>t.id===p.active).tracks.flatMap(t=>t.clips).find(c=>c.text==='测试松手帧')
   return {start:clip?.start,len:clip?.len}
 }
 const wait=async(start,length)=>{
   let actual
   for(let i=0;i<24;i++){
      actual=await get()
      if(actual.start===start&&actual.len===length)return
      await w.waitForTimeout(85)
   }
   assert.deepEqual(actual,{start,len:length})
 }
 const clip=w.locator('.clip.caption').first()
 await clip.waitFor()
 if(await w.locator('[title="磁吸对齐  N"].active').count())await btn('磁吸对齐  N').click()
 const box=await clip.boundingBox(),step=Math.round((box.width+1)/2)
 // Physical mouse sequence checks hit testing and release on the window.
 await w.mouse.move(box.x+20,box.y+12)
 await w.mouse.down()
 await w.keyboard.down('Shift')
 await w.mouse.move(box.x+20+step,box.y+12,{steps:4})
 await w.mouse.up()
 await w.keyboard.up('Shift')
 await wait(len+s.fps,len)
 const handle=await clip.locator('.handle.right').boundingBox()
 await w.mouse.move(handle.x+2,handle.y+9)
 await w.mouse.down()
 await w.keyboard.down('Shift')
 await w.mouse.move(handle.x+2-step,handle.y+9)
 await w.mouse.up()
 await w.keyboard.up('Shift')
 await wait(len+s.fps,len-s.fps)
 for(const start of [len+s.fps,len]){
   await w.keyboard.press('Control+z')
   await wait(start,len)
 }
 // A coalesced pointermove, an unrelated pointer and a different final position, all within one frame.
 const drag=async(cancel)=>clip.evaluate((t,{step,cancel})=>{
    const r=t.getBoundingClientRect()
    const fire=(el,type,dx,pointerId=14)=>el.dispatchEvent(new PointerEvent(type,{clientX:r.x+20+dx,clientY:r.y+12,button:0,pointerId,bubbles:true,cancelable:true,shiftKey:type!=='pointerdown'}))
    fire(t,'pointerdown',0)
    fire(window,'pointermove',10)
    fire(window,'pointerup',step*2,19)
    if(cancel)window.dispatchEvent(new Event('blur'))
    fire(window,'pointerup',step)
 },{step,cancel})
 await drag(true)
 await w.waitForTimeout(320)
 await wait(len,len)
 await drag(false)
 await wait(len+s.fps,len)
 assert.equal(await w.locator('.move-box').count(),0)
 console.log('鼠标移动与裁切、快速松手帧、多指隔离、失焦取消和连续撤销通过',s.fps,step)
}
