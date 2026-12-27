const path=require('node:path')
module.exports=async({w,app,assert,size,init,invoke,click,shot,assets,importFixtures,bench})=>{
 const wait=n=>w.waitForTimeout(n)
 await size(1280,720)
 await importFixtures([path.join(bench,'镜头拆分测试.mp4')],true)
 const project=async()=>(await init()).snapshot.project
 const rows=async()=>(await project()).sequences[0].tracks[2].clips
 const id=(await rows())[0].id
 const dlg=w.locator('.sc-modal')
 const set=async(label,v)=>{
   const q=dlg.getByLabel(label,{exact:true})
   await q.fill(String(v));await q.press('Enter');await wait(90)
 }
 const open=async()=>{
   await w.locator('[data-clip="'+id+'"]').click({button:'right'})
   await w.getByText('镜头检测',{exact:true}).last().click()
   await dlg.waitFor()
   await dlg.locator('.sc-list').waitFor()
   await set('最短镜头',5)
   await dlg.getByText('切点 · 6 / 6',{exact:true}).waitFor()
   await wait(230)
 }
 const leave=async label=>{await click(label);await dlg.waitFor({state:'hidden'});await wait(140)}
 await open();await shot('scenes')
 const overflow=await dlg.locator('.modal-body,.sc-form,.sc-grid,.sc-bar,.sc-line,.sc-pick').evaluateAll(nodes=>nodes.map(e=>[e.scrollWidth-e.clientWidth,e.scrollHeight-e.clientHeight]))
 console.log('边界',overflow)
 assert(overflow.every(a=>a[0]<2&&a[1]<2))
 const pic=await dlg.locator('.sc-pair canvas').evaluateAll(cvs=>cvs.map(cv=>{
   const ctx=cv.getContext('2d')
   return [cv.width,cv.height,Array.from(ctx.getImageData(0,0,1,1).data)]
 }))
 console.log('前后帧',pic)
 assert(pic[0][2][1]>pic[0][2][0]&&pic[1][2][0]>pic[1][2][1])
 await click('下一切点')
 await click('切点向后一帧')
 assert.equal(+await dlg.getByLabel('定位帧',{exact:true}).inputValue(),90)
 await click('忽略切点')
 await click('只做标记')
 await leave('保存标记')
 const marks=async()=>(await project()).sequences[0].marks.map(x=>x.frame)
 assert.deepEqual(await marks(),[40,110,135,143,181])
 await w.keyboard.press('Control+z');await wait(180)
 assert.equal((await marks()).length,0)
 await open();await click('原片选段')
 await set('定位帧',52)
 await click('增加切点');await leave('保存选段')
 const selects=(await project()).media[0].selects
 console.log('原片选段',selects.map(x=>[x.start,x.end]))
 assert.equal(selects.length,8)
 assert.equal(selects[2].start,52/30)
 await open()
 await dlg.getByText('包含叠化和淡黑',{exact:true}).click()
 await dlg.getByText('切点 · 4 / 4',{exact:true}).waitFor()
 await leave('拆分镜头')
 const cp=(await rows())
 assert.deepEqual(cp.map(c=>c.start),[0,40,110,135,143])
 const audio=(await project()).sequences[0].tracks.find(t=>t.type==='audio'&&t.clips.length)
 assert.equal(audio.clips[0].len,240)
 assert(cp.every(c=>c.muted))
 await shot('scenes-result')
 const {file}=(await init()).snapshot
 await invoke('close');await invoke('open',{path:file})
 assert.deepEqual(await rows(),cp)
 assert.deepEqual((await project()).media[0].selects,selects)
 await w.keyboard.press('Control+z');await wait(250)
 assert.equal((await rows()).length,1)
 console.log('标记与撤销、选段、拆分、连续原声、重开、撤销通过')
}
