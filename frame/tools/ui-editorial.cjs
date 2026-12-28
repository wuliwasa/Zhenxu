// Drive the same buttons as a user. No model service, live projects or user settings.
module.exports=async({w,assert,size,init,invoke,shot,assets,importFixtures,click,btn,args})=>{
 await size(1360,764)
 await importFixtures([assets[0],assets[1]],true)
 const read=async()=>(await init()).snapshot.project
 const live=p=>p.sequences.find(x=>x.id===p.active)
 const open=async()=>w.locator('.right-panel>.tabs').getByText('审片',{exact:true}).click()
 const p=await read(),t=live(p).tracks[0].id
 await open()
 await btn('只修字幕').waitFor()
 assert(await btn('只修字幕').isDisabled())
 await invoke('edit',{id:p.id,revision:p.revision,label:'字幕断句测试',ops:[
   {op:'text',track:t,text:'旧书里的《西城小记》',caption:true,start:10,len:62},
   {op:'text',track:t,text:'怎么记？',caption:true,start:72,len:33},
   {op:'text',track:t,text:'桥呢？',caption:true,start:120,len:40}
 ]})
 const before=await read(),src=live(before)
 const media=s=>s.tracks.filter(t=>t.type!=='text').map(t=>({name:t.name,muted:t.muted,db:t.db,clips:t.clips.map(({id,...c})=>c)}))
 const lines=s=>s.tracks.flatMap(t=>t.clips.filter(c=>c.caption).map(c=>c.text))
 await click('工程检查')
 await w.getByRole('button',{name:'回看前后帧',exact:true}).first().click()
 await w.locator('dialog.film-enlarged .film-current').waitFor({timeout:30000})
 assert.match(await w.locator('dialog.film-enlarged .film-problem').innerText(),/半句/)
 await w.keyboard.press('Escape')
 await w.locator('dialog.film-enlarged').waitFor({state:'detached'})
 await w.locator('.film-toggle').click()
 const gallery=w.locator('.film-proof'),tiles=gallery.locator('button')
 await gallery.waitFor({timeout:30000})
 assert(await gallery.locator('img').evaluate(x=>x.naturalWidth>300))
 await w.locator('.film-words button').first().click()
 await click('播放头附近')
 await gallery.waitFor({timeout:30000})
 assert.equal(await tiles.count(),9)
 await shot('editorial-nine')
 await click('放大逐镜对照')
 const wide=w.locator('dialog.film-enlarged')
 await wide.locator('.film-current').waitFor({timeout:30000})
 await wide.locator('.film-current').click()
 await shot('editorial-zoom')
 await w.keyboard.press('Escape')
 await wide.waitFor({state:'detached'})
 await click('返回整镜')
 await click('下一镜')
 await gallery.waitFor({timeout:30000})
 assert(await btn('下一镜').isDisabled())
 await click('上一镜')
 await gallery.waitFor({timeout:30000})
 await size(1180,694)
 await shot('editorial-compact')
 assert(await w.locator('.film-review').evaluate(e=>e.scrollWidth<=e.clientWidth+1))
 const run=async(name)=>{
   const prev=new Set((await invoke('tasks')).map(x=>x.id))
   await click(name)
   for(let n=0;n<1000;n++){
     await w.waitForTimeout(180)
     const q=(await invoke('tasks')).find(t=>t.kind==='agent'&&!prev.has(t.id))
     if(!q||['paused','running','queued'].includes(q.state))continue
     console.log(name,q.state,q.detail,q.result?.report?.checks,q.result?.notes,q.result?.report?.issues.map(x=>x.detail))
     assert.equal(q.state,'done')
     await w.waitForTimeout(500)
     await w.keyboard.press('Escape')
     return q
   }
   throw Error(name+'超时')
 }
 await run('只修字幕')
 const after=await read()
 assert.deepEqual(after.sequences.find(x=>x.id===src.id),src)
 assert.notEqual(after.active,src.id)
 assert.deepEqual(lines(live(after)),['旧书里的《西城小记》怎么记？','桥呢？'])
 assert.deepEqual(media(live(after)),media(src))
 await open()
 await shot('editorial-revised')
 assert.equal(await w.locator("dialog.film-enlarged").count(),0)
 if(args.includes('model')){
   const result=await run('精剪复审'),next=await read()
   assert.equal(next.sequences.length,3)
   assert.deepEqual(next.sequences.find(x=>x.id===src.id),src)
   assert.deepEqual(next.sequences.find(x=>x.id===after.active),live(after))
   assert(result.result?.report?.checks.some(s=>/本机视觉模型抽检 \d+\/\d+ 镜/.test(s)))
   await open()
   await shot('editorial-model')
 }
}
