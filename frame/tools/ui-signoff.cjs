
module.exports=async({w,app,assert,size,init,invoke,btn,shot,assets,importFixtures,click})=>{
 const wait=n=>w.waitForTimeout(n)
 await size(1280,720)
 await importFixtures([assets[0],assets[1],assets[2],assets[3]])
 const p=(await init()).snapshot.project
 const id=await invoke('agent',{ids:p.media.slice(1,3).map(a=>a.id),mode:'mix',useAI:false,captions:false,export:true,ratio:'pair',prompt:'将视频和图片剪成 4 秒短片，横竖版各一份，不要字幕。'})
 let t
 for(let i=0;i<600;i++){
   t=(await invoke('tasks')).find(t=>t.id===id)
   if(t&&['done','cancelled','error'].includes(t.state))break
   await wait(125)
 }
 assert.equal(t.state,'done',t.detail);assert(t.result.snapshot)
 await click('验收成片')
 const v=w.locator('dialog.signoff video')
 await v.waitFor()
 await w.waitForFunction(()=>document.querySelector('dialog.signoff video')?.readyState>=2)
 await shot('signoff-small')
 await w.getByLabel('交付版本').selectOption('1')
 await w.waitForFunction(()=>document.querySelector('dialog.signoff video')?.videoHeight>document.querySelector('dialog.signoff video')?.videoWidth)
 await v.evaluate(el=>{el.pause();el.currentTime=1.43})
 await wait(180)
 await w.getByLabel('审核人').fill('监制')
 await w.getByLabel('验收意见').fill('选中画面放大到 108%，加一点暗角。')
 await click('退回修改')
 await w.getByText('带到助手修改').waitFor()
 await size(1480,892)
 await shot('signoff-portrait')
 const st=await invoke('review-info',{task:t.id,index:1})
 console.log(st)
 assert(st.live&&st.decisions[0].frame===Math.floor(1.43*30))
 await click('带到助手修改')
 await w.locator('dialog.signoff').waitFor({state:'detached'})
 await w.locator('.prompt-box textarea').waitFor()
 assert((await w.locator('.prompt-box textarea').inputValue()).includes('108%'))
 assert.equal((await init()).snapshot.project.active,t.result.sequences[1])
 await invoke('reload')
 await wait(500)
 await click('任务中心')
 await w.locator('.tasks-modal').getByText('验收成片',{exact:true}).click()
 await v.waitFor();await w.waitForFunction(()=>document.querySelector('dialog.signoff video')?.readyState>=2)
 await click('验收通过')
 await w.getByText('查看验收单').waitFor()
 await shot('signoff-ok')
 assert((await invoke('review-info',{task:t.id,index:0})).decisions[0].type==='accepted')
 await w.getByLabel('验收意见').fill('选中画面放大到 108%，加一点暗角。')
 await click('退回并返工')
 await w.locator('dialog.signoff').waitFor({state:'detached'})
 let retry
 for(let i=0;i<600;i++){
   retry=(await invoke('tasks')).find(v=>v.kind==='agent'&&v.id!==t.id)
   if(retry&&['done','error','cancelled'].includes(retry.state))break
   await wait(250)
 }
 assert.equal(retry?.state,'done',retry?.detail)
 const current=(await init()).snapshot.project
 const changed=current.sequences.find(x=>x.id===current.active)
 const revised=changed.tracks.flatMap(q=>q.clips).some(c=>c.scale===1.08&&c.effects?.[0]?.kind==='vignette')
 assert(revised&&retry.result.snapshot&&retry.result.files[0]!==t.result.files[0])
 console.log('按验收意见独立重剪导出通过')

 console.log('多版验收、播放定位、带回助手、重载、归档恢复、通过记录均正常')
}
