const path=require('node:path')
module.exports=async({w,app,assert,size,init,invoke,click,shot,assets,importFixtures,screen,bench})=>{
 await size(1280,720)
 await importFixtures([path.join(bench,'内嵌音轨.mov')],true)
 const project=async()=>(await init()).snapshot.project
 const p=await project(),c=p.sequences[0].tracks[2].clips[0]
 await w.locator('[data-clip="'+c.id+'"]').click({button:'right'})
 await w.getByText('音轨与声道',{exact:true}).last().click()
 await click('拆分声道');await w.locator('.ch-item .icon').first().click()
 await w.getByLabel('停止试听').waitFor()
 await w.waitForTimeout(530)
 await w.getByLabel('停止试听').click()
 assert.equal(await w.locator('.ch-item').count(),3)
 await w.getByLabel('音轨名称 0-0').fill('领夹麦 · 左')
 await w.getByLabel('音轨用途 0-0').selectOption('voice')
 await w.getByLabel('音轨用途 1--1').selectOption('foley')
 await w.getByText('启用',{exact:true}).last().click()
 await shot('channels')
 await click('添加独立音轨')
 for(let i=0;i<130;i++){
  const p=await project(),s=p.sequences[0]
  if(s.tracks.length===8){
   assert.equal(s.tracks[5].name,'领夹麦 · 左')
   assert.equal(s.tracks[5].mix.pan,-1);assert.equal(s.tracks[6].mix.pan,1)
   assert.equal(s.tracks[5].mix.role,'voice');assert.equal(s.tracks[7].mix.role,'foley')
   assert(s.tracks[7].muted)
   assert(s.tracks[2].clips[0].muted)
   await w.keyboard.press('Escape');await w.waitForTimeout(510)
   await shot('channels-mix')
   assert.equal(await w.getByRole('button',{name:'混音',exact:true}).getAttribute('aria-pressed'),'true')
   console.log('试听、分离、声道与混音台验证通过');return
  }
  await w.waitForTimeout(100)
 }
 throw Error(JSON.stringify((await invoke('tasks')).slice(0,1)))
}
