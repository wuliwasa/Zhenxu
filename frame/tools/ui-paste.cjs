module.exports=async({w,assert,size,init,invoke,click,shot,assets,importFixtures})=>{
 const wait=ms=>w.waitForTimeout(ms),press=k=>w.keyboard.press(k)
 await size(1360,850)
 await importFixtures(assets.slice(0,2))
 const proj=async()=>(await init()).snapshot.project,p=await proj()
 const {ids}=await invoke('edit',{id:p.id,revision:p.revision,label:'粘贴',ops:[
 {op:'add',asset:p.media[0].id,len:100,start:0,patch:{brightness:1.26,scale:.7,opacity:.4}},
 {op:'add',asset:p.media[1].id,len:60,start:100}
 ]})
 await wait(280)
 await w.locator('[data-clip="'+ids[0]+'"]').click()
 await press('Control+c')
 await w.locator('[data-clip="'+ids[1]+'"]').click()
 await press('Control+Shift+v')
 await w.getByText('位置、缩放、旋转与不透明度').click()
 await shot('paste')
 await click('应用属性');await wait(240)
 const v=async()=>(await proj()).sequences[0].tracks[2].clips
 const c=(await v())[1]
 assert.equal(c.scale,.7);assert.equal(c.brightness,1.26);assert.equal(c.len,60);assert.equal(c.asset,p.media[1].id)
 await press('Control+x');await wait(250);assert.equal((await v()).length,1)
 await press('Control+v');await wait(250);assert.equal((await v()).length,2)
 console.log('按属性粘贴、剪切及重新粘贴通过')
}
