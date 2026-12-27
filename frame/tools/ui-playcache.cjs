module.exports=async({w,size,invoke,init,shot,assert,assets,importFixtures,click})=>{
 const press=k=>w.keyboard.press(k),wait=ms=>w.waitForTimeout(ms)
 await size(1320,760)
 await importFixtures([assets[0],assets[1],assets[2]])
 const get=async()=>(await init()).snapshot.project
 const edit=async ops=>{const p=await get();await invoke('edit',{id:p.id,revision:p.revision,ops,label:'叠层验收'})}
 const initial=await get(),s=initial.sequences[0],v=s.tracks.filter(t=>t.type==='video'),tx=s.tracks.find(t=>t.type==='text')
 await edit([{op:'sequence',patch:{in:0,out:221,w:1280,h:720}},
    {op:'add',asset:initial.media[0].id,track:v[1].id,start:0,len:222,patch:{brightness:1.03,effects:[{kind:'fringe',amount:.22},{kind:'sharpen',amount:.34}]}},
    {op:'add',asset:initial.media[1].id,track:v[0].id,start:14,len:145,patch:{scale:.65,x:.31,y:.53,rotation:12,opacity:.79,fit:'contain',effects:[{kind:'fringe',amount:.3}]}},
    {op:'text',track:tx.id,start:200,len:20,text:'第二段视觉测试',caption:true}])
 await wait(380)
 await press('Control+Shift+Enter')
 const waitCache=async(exclude)=>{
   let task
   for(let i=0;i<800;i++){
     task=(await invoke('tasks')).find(t=>t.kind==='playcache'&&t.id!==exclude)
     if(task&&['done','error','cancelled'].includes(task.state))break
     await wait(100)
   }
   if(!task)throw Error('后台任务未生成')
   console.log(task.detail,task.updated-task.when)
   assert.equal(task.state,'done')
   return task
 }
 const t=await waitCache()
 assert.equal(t.result.frames,221)
 const bars=w.locator('.cached-bar')
 const check=async n=>{for(let i=0;i<45&&await bars.count()!==n;i++)await wait(80);assert.equal(await bars.count(),n)}
 await check(2)
 await press('Home')
 await wait(510)
 await press('Space')
 await wait(1250)
 assert.equal(await w.locator('.output-canvas').getAttribute('data-cached'),'1')
 await shot('playcache')
 await press('Space')
 await wait(200)
 assert.equal(await w.locator('.output-canvas').getAttribute('data-cached'),'0')
 const tracks=(await get()).sequences[0].tracks,clip=tracks.find(k=>k.id===v[1].id).clips[0],title=tracks.find(k=>k.id===tx.id).clips[0]
 await edit([{op:'set',id:clip.id,patch:{db:-10}}]);await wait(220);await check(2)
 await edit([{op:'set',id:title.id,patch:{text:'新版'}}]);await wait(220);await check(1)
 await press('Control+Enter')
 await click('缓存到时间线')
 const next=await waitCache(t.id)
 assert.equal(next.result.reused,1);assert.equal(next.result.built,1)
 await check(2)
 await press('Control+Enter')
 await w.locator('dialog .switch').filter({hasText:'使用时间线缓存'}).click()
 await press('Escape')
 await check(0)
 await press('Control+Enter')
 await w.locator('dialog .switch').filter({hasText:'使用时间线缓存'}).click()
 await press('Escape')
 await check(2)
 const file=(await init()).snapshot.file
 await invoke('close');await invoke('open',{path:file});await check(2)
 await shot('playcache-reopen')
}
