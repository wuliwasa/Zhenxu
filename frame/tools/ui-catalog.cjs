
module.exports=async({w,app,assert,size,init,invoke,btn,shot,assets,importFixtures,click})=>{
 const wait=ms=>w.waitForTimeout(ms)
 await size(1480,908)
 await importFixtures([assets[0],assets[1],assets[5]])
 await click('检索')
 await click('建立索引')
 for(let i=0;i<240;i++){
  const t=(await invoke('tasks')).find(x=>x.kind==='index')
  if(t&&['done','error'].includes(t.state)){assert.equal(t.state,'done',t.detail);console.log(t.detail);break}
  await wait(350)
 }
 await w.locator('.idx-image img').first().waitFor()
 await wait(700);await shot('catalog')
 await w.getByLabel('检索素材',{exact:true}).fill('country')
 await wait(350);await w.locator('.idx-clip').first().click()
 await wait(400);await shot('catalog-words')
 await w.locator('.idx-check').last().click()
 await w.locator('.idx-check').first().click()
 await click('按选择顺序追加')
 await wait(500)
 const p=(await init()).snapshot.project
 const clips=p.sequences[0].tracks.flatMap(t=>t.clips)
 assert.equal(clips.length,2)
 assert(clips[0].offset>clips[1].offset)
 assert.equal(clips[1].start,clips[0].len)
 console.log('catalog ordered',clips.map(c=>[c.start,c.offset,c.len]))
 await size(1080,654);await wait(300);await shot('catalog-small')
}
