
module.exports=async({w,app,assert,size,init,invoke,btn,shot,assets,importFixtures,click})=>{
 const press=k=>w.keyboard.press(k),wait=ms=>w.waitForTimeout(ms)
 await size(1540,926)
 await importFixtures([assets[0],assets[1],assets[2],assets[4]])
 await wait(1300)
 const text=w.locator('.prompt-box textarea')
 await text.fill('剪成 6 秒的横屏短片。主题是显示设备校准，先看色彩测试，再看静态色条，保留原声。不要字幕。')
 await shot('delegate')
 await click('开始剪辑')
 const task=async(last)=>{
  let detail=''
  for(let i=0;i<550;i++){
   const t=(await invoke('tasks')).find(t=>t.kind==='agent'&&t.id!==last)
   if(!t){await wait(100);continue}
   if(i===8)await shot('working')
   if(detail!==t.detail){console.log(((t.updated-t.when)/1000).toFixed(2),t.state,t.detail);detail=t.detail}
   if(!['running','queued','paused'].includes(t.state)){
    console.log('job-summary',t.state,t.result?.report?.checks,t.result?.notes,t.result?.report?.frames)
    assert.equal(t.state,'done');return t
   }
   await wait(510)
  }
  throw Error('task timeout')
 }
 const t=await task()
 await wait(1200);await shot('agent-done')
 const p=(await init()).snapshot.project
 const s=p.sequences.find(x=>x.id===p.active)
 console.log('cut',s.name,s.tracks.map(t=>t.clips.map(c=>[c.name,c.start,c.len])))
 assert.equal(p.sequences.length,2);assert.equal(t.result.report.frames,180)
 await click('查看审片');await shot('agent-review')
 const input=w.locator('[data-clip]').first()
 await input.click()
 await w.locator('.right-panel>.tabs').getByText('剪辑助手').click()
 await w.locator('.prompt-box textarea').fill('将选中片段画面放大到115%，淡入0.4秒，音量降低3dB。')
 await click('开始剪辑')
 const newtask=await task(t.id)
 const newp=(await init()).snapshot.project
 assert.equal(newp.sequences.length,3)
 console.log('re-edit',newp.sequences.at(-1).tracks.flatMap(t=>t.clips.map(c=>[c.name,c.start,c.len,c.scale,c.fadeIn,c.db])))
 await shot('agent-edited')
 await click('任务中心')
 await shot('agent-jobs')
}
