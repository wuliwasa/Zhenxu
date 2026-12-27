
module.exports=async({w,assert,size,init,invoke,shot,assets,importFixtures,click})=>{
 const wait=ms=>w.waitForTimeout(ms),press=k=>w.keyboard.press(k)
 await size(1460,880)
 await importFixtures(assets.slice(0,3))
 const snapshot=async()=>(await init()).snapshot.project
 const edit=async ops=>{const p=await snapshot();const r=await invoke('edit',{id:p.id,revision:p.revision,ops,label:'合成测试'});await wait(200);return r}
 const p=await snapshot()
 const {ids}=await edit([{op:'sequence',patch:{w:640,h:360,bg:'#214371'}},{op:'add',asset:p.media[0].id,start:0,offset:.5,len:60,patch:{scale:.63}},{op:'text',start:0,len:45,text:'文字 A',patch:{y:.86}}])
 await w.locator('[data-clip="'+ids[0]+'"]').click()
 await w.locator('[data-clip="'+ids[1]+'"]').click({modifiers:['Shift']})
 await press('Control+Shift+c')
 await w.getByLabel('复合片段名称').fill('测试合成')
 await shot('compound')
 await click('创建复合片段')
 const done=async(prev)=>{
  for(let i=0;i<300;i++){
   const t=(await invoke('tasks')).find(t=>t.id!==prev&&t.kind==='compound')
   if(t&&['done','error'].includes(t.state)){console.log(t.detail);assert.equal(t.state,'done');await press('Escape');await wait(850);return t}
   await wait(120)
  }
  throw Error('timeout')
 }
 const first=await done()
 assert.equal((await snapshot()).sequences[1].tracks.length,2)
 await shot('compound-after')
 await click('进入子时间线');await wait(350)
 const c=(await snapshot()).sequences[1].tracks[0].clips[0]
 await edit([{op:'set',id:c.id,patch:{text:'版本 B'}}])
 await size(1080,654);await wait(400);await shot('compound-inner')
 await click('更新复合片段')
 await click('更新并返回')
 await done(first.id)
 assert.equal((await snapshot()).active,p.active)
 await size(1440,862);await shot('compound-new')
 await w.locator('.sub-controls').getByText('展开',{exact:true}).click()
 await click('展开原轨道')
 await wait(280)
 assert((await snapshot()).sequences[0].tracks.some(t=>t.clips.some(c=>c.text==='版本 B')))
 console.log('展开通过')
}
